import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildMcp, cartView } from './mcp.ts';
import { z } from 'zod';
import { addToCart, placeOrder, previewOrder } from '../../../packages/domain/src/ordering.ts';
import { cancel } from '../../../packages/domain/src/lifecycle.ts';
import { fileURLToPath } from 'node:url';
import { authRoutes } from './auth.ts';
import { groq, newState, runTurn } from './genie.ts';
import type { LLM, Msg, State } from './genie.ts';
import { track } from '../../../packages/domain/src/lifecycle.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { loadStore } from '../../../packages/domain/src/load.ts';
import { normalise } from '../../../packages/domain/src/guardrails.ts';
import { menu, search } from '../../../packages/domain/src/search.ts';
import { DomainError } from '../../../packages/domain/src/types.ts';

const DIETS = ['nonveg', 'eggetarian', 'veg', 'jain'];
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const bad = (message: string) => new DomainError('BAD_REQUEST', message, 'Fix the request');
const list = (v: unknown) => (typeof v === 'string' && v ? v.split(',') : []);
const num = (v: unknown) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw bad('Invalid number');
  return n;
};

export function createApp(now: () => Date = () => new Date(), opts: { llm?: LLM } = {}) {
  const llm = opts.llm ?? groq;
  const states = new Map<string, State>();
  const chatHits = new Map<string, number[]>();
  const store = loadStore();
  const tokens = new Map<string, { userId: string; expires: number }>();
  const hits = new Map<string, number[]>();
  const app = express();
  app.locals.store = store;
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.get('/health', (_req, res) => void res.json({ ok: true }));

  app.post('/api/eval/token', (req, res) => {
    const recent = (hits.get(req.ip!) ?? []).filter(t => Date.now() - t < 60_000);
    if (recent.length >= 60) return void res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many requests', next_step: 'Wait a minute' });
    hits.set(req.ip!, [...recent, Date.now()]);

    const { diet, allergens, city, budget, ...rest } = req.body ?? {};
    const near = [...store.restaurants.values()].filter((r: any) => r.city === city);
    if (Object.keys(rest).length || !DIETS.includes(diet) || !near.length
      || !Array.isArray(allergens) || !allergens.every(a => typeof a === 'string')
      || (budget !== undefined && !(typeof budget === 'number' && budget > 0))) throw bad('Invalid profile');

    const userId = randomUUID();
    const mean = (k: 'lat' | 'lng') => near.reduce((sum, r) => sum + r[k], 0) / near.length;
    store.profiles.set(userId, { userId, diet, allergens: normalise(allergens), budget, city, lat: mean('lat'), lng: mean('lng') } as any);
    const token = randomBytes(32).toString('base64url');
    tokens.set(hash(token), { userId, expires: Date.now() + 24 * 3600_000 });
    res.json({ token });
  });

  app.use(authRoutes(store, tokens));

  app.use(['/api', '/mcp'], (req, res, next) => {
    const t = tokens.get(hash(req.headers.authorization?.replace(/^Bearer /, '') ?? ''));
    if (!t || t.expires < Date.now()) return void res.status(401).json({ code: 'UNAUTHORIZED', message: 'Missing or invalid token', next_step: 'Get a new token' });
    res.locals.profile = store.profiles.get(t.userId);
    next();
  });

  app.get('/api/restaurants', (req, res) => {
    const q = req.query;
    res.json({ restaurants: search(store, res.locals.profile, {
      cuisine: q.cuisine as string | undefined, query: q.query === undefined ? undefined : String(q.query),
      vegOnly: q.veg_only === 'true', maxPrice: num(q.max_price), minRating: num(q.min_rating),
      maxEtaMin: num(q.max_eta_min), spice: num(q.spice), limit: num(q.limit),
      excludeAllergens: list(q.exclude_allergens),
    }, now()) });
  });

  app.get('/api/restaurants/:id/menu', (req, res) => {
    res.json(menu(store, res.locals.profile, req.params.id, list(req.query.exclude_allergens)));
  });

  const body = <T extends z.ZodRawShape>(shape: T, value: unknown) => {
    const r = z.strictObject(shape).safeParse(value ?? {});
    if (!r.success) throw bad('Invalid request body');
    return r.data as any;
  };
  const speed = () => Number(process.env.SIM_SPEED) || 1;

  app.get('/api/cart', (_req, res) => void res.json(cartView(store, res.locals.profile)));

  app.put('/api/cart/items', (req, res) => {
    const a = body({ dish_id: z.string(), qty: z.number().int().min(0).max(20), exclude_allergens: z.array(z.string()).max(10).optional(),
      diet: z.enum(['nonveg', 'eggetarian', 'veg', 'jain']).optional(), budget: z.number().positive().optional(), replace_cart: z.boolean().optional() }, req.body);
    addToCart(store, res.locals.profile.userId, { dishId: a.dish_id, qty: a.qty, excludeAllergens: a.exclude_allergens, diet: a.diet, budget: a.budget, replaceCart: a.replace_cart }, now());
    res.json(cartView(store, res.locals.profile));
  });

  app.delete('/api/cart', (_req, res) => { store.carts.delete(res.locals.profile.userId); res.json(cartView(store, res.locals.profile)); });

  app.post('/api/orders/preview', (req, res) => {
    const a = body({ acknowledge_high_value: z.boolean().optional() }, req.body);
    const v = previewOrder(store, res.locals.profile.userId, a.acknowledge_high_value, now());
    res.json({ confirmation_id: v.confirmationId, expires_at: v.expiresAt, items: v.items, total: v.total, eta_min: v.etaMin,
      address: res.locals.profile.address ?? `${res.locals.profile.city} city centre` });
  });

  app.post('/api/orders', (req, res) => {
    const a = body({ confirmation_id: z.string() }, req.body);
    const o = placeOrder(store, res.locals.profile.userId, a.confirmation_id, now());
    res.json({ order_id: o.id, status: o.status, eta_at: o.etaAt });
  });

  app.get('/api/orders/:id', (req, res) => void res.json(track(store, res.locals.profile.userId, req.params.id, now(), speed())));

  app.post('/api/orders/:id/cancel', (req, res) => {
    const o = cancel(store, res.locals.profile.userId, req.params.id, now(), speed());
    res.json({ order_id: o.id, status: o.status });
  });

  app.get('/api/order', (_req, res) => {
    try { const t = track(store, res.locals.profile.userId, undefined, now(), Number(process.env.SIM_SPEED) || 1);
      res.json({ order: { status: t.status, eta_at: t.eta_at } }); } catch { res.json({ order: null }); }
  });

  app.post('/api/chat', async (req, res) => {
    const p = res.locals.profile;
    const recent = (chatHits.get(p.userId) ?? []).filter(t => Date.now() - t < 60_000);
    if (recent.length >= 30) return void res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many messages', next_step: 'Wait a minute' });
    chatHits.set(p.userId, [...recent, Date.now()]);
    const raw = req.body?.messages;
    if (!Array.isArray(raw) || !raw.every((m: any) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string'))
      throw bad('Invalid messages');
    const history: Msg[] = raw.slice(-20).map((m: any) => ({ role: m.role, content: m.content.slice(0, 2000) }));
    const st = states.get(p.userId) ?? newState();
    states.set(p.userId, st);
    res.set({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const send = (e: string, d: unknown) => void res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
    try { await runTurn(store, p, now, llm, st, history, send, typeof req.body?.approve === 'string' ? req.body.approve : undefined); }
    catch (e: any) { console.error('chat error:', e?.message); send('error', { message: 'Genie could not respond. Try again.' }); }
    res.end();
  });

  app.post('/mcp', async (req, res) => {
    const server = buildMcp(store, res.locals.profile, now);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all('/mcp', (_req, res) => void res.status(405).end());

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof DomainError) return void res.status(err.code === 'NOT_FOUND' ? 404 : 400)
      .json({ code: err.code, message: err.message, next_step: err.nextStep });
    res.status(err.status ?? 500).json({ code: 'ERROR', message: 'Request failed', next_step: 'Try again' });
  });
  return app;
}
