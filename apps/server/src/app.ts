import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildMcp } from './mcp.ts';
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

export function createApp(now: () => Date = () => new Date()) {
  const store = loadStore();
  const tokens = new Map<string, { userId: string; expires: number }>();
  const hits = new Map<string, number[]>();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10kb' }));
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
