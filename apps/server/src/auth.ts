import { createHash, randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import express from 'express';
import { normalise } from '../../../packages/domain/src/guardrails.ts';
import type { Store } from '../../../packages/domain/src/ordering.ts';

type Tokens = Map<string, { userId: string; expires: number }>;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const DIETS = ['nonveg', 'eggetarian', 'veg', 'jain'];
const DAY = 24 * 3600_000;

/** Password accounts with session cookies. In memory, like the rest of the store. */
export function authRoutes(store: Store, tokens: Tokens) {
  const router = express.Router();
  const users = new Map<string, { userId: string; password: string }>();
  const sessions: Tokens = new Map();
  const hits = new Map<string, number[]>();
  const fail = (res: express.Response, status: number, message: string) =>
    void res.status(status).json({ code: 'AUTH', message, next_step: 'Check and try again' });

  const limit: express.RequestHandler = (req, res, next) => {
    const recent = (hits.get(req.ip!) ?? []).filter(t => Date.now() - t < 60_000);
    if (recent.length >= 10) return fail(res, 429, 'Too many attempts, wait a minute');
    hits.set(req.ip!, [...recent, Date.now()]);
    next();
  };

  function toProfile(userId: string, body: any) {
    const { diet, allergens, city, budget } = body ?? {};
    const address = String(body?.address ?? '').trim().slice(0, 200) || undefined;
    const near = [...store.restaurants.values()].filter((r: any) => r.city === city);
    if (!DIETS.includes(diet) || !near.length || !Array.isArray(allergens) || !allergens.every(a => typeof a === 'string')
      || (budget != null && !(typeof budget === 'number' && budget > 0))) return null;
    const mean = (k: 'lat' | 'lng') => near.reduce((sum, r) => sum + r[k], 0) / near.length;
    return { userId, diet, allergens: normalise(allergens), budget: budget ?? undefined, address, city, lat: mean('lat'), lng: mean('lng') } as any;
  }

  function start(req: express.Request, res: express.Response, userId: string) {
    const sid = randomBytes(32).toString('base64url');
    sessions.set(hash(sid), { userId, expires: Date.now() + DAY });
    res.cookie('sid', sid, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: DAY });
    res.json({ ok: true });
  }
  const sid = (req: express.Request) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
  const session: express.RequestHandler = (req, res, next) => {
    const s = sessions.get(hash(sid(req)));
    if (!s || s.expires < Date.now()) return fail(res, 401, 'Log in first');
    res.locals.userId = s.userId;
    next();
  };

  router.post('/api/auth/signup', limit, async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = req.body?.password;
    if (!/^\S+@\S+\.\S+$/.test(email) || typeof password !== 'string' || password.length < 8 || password.length > 128)
      return fail(res, 400, 'Use a valid email and a password of 8 to 128 characters');
    const userId = randomUUID();
    const profile = toProfile(userId, req.body);
    if (!profile) return fail(res, 400, 'Invalid profile');
    const hashed = await argon2.hash(password, { type: argon2.argon2id });
    if (users.has(email)) return fail(res, 409, 'Could not create this account');
    users.set(email, { userId, password: hashed });
    store.profiles.set(userId, profile);
    start(req, res, userId);
  });

  router.post('/api/auth/login', limit, async (req, res) => {
    const user = users.get(String(req.body?.email ?? '').trim().toLowerCase());
    if (!user || !(await argon2.verify(user.password, String(req.body?.password ?? '')))) return fail(res, 401, 'Wrong email or password');
    start(req, res, user.userId);
  });

  router.post('/api/auth/logout', (req, res) => {
    sessions.delete(hash(sid(req)));
    res.clearCookie('sid').json({ ok: true });
  });

  router.get('/api/profile', session, (_req, res) => {
    const { diet, allergens, city, budget, address } = store.profiles.get(res.locals.userId) as any;
    res.json({ diet, allergens, city, budget: budget ?? null, address: address ?? '' });
  });

  router.put('/api/profile', session, (req, res) => {
    const profile = toProfile(res.locals.userId, req.body);
    if (!profile) return fail(res, 400, 'Invalid profile');
    store.profiles.set(res.locals.userId, profile);
    store.carts.delete(res.locals.userId); // the old cart may break the new rules
    res.json({ ok: true });
  });

  router.post('/api/profile/token', session, (_req, res) => {
    const token = randomBytes(32).toString('base64url');
    tokens.set(hash(token), { userId: res.locals.userId, expires: Date.now() + DAY });
    res.json({ token });
  });

  router.delete('/api/profile/token', session, (_req, res) => {
    for (const [k, t] of tokens) if (t.userId === res.locals.userId) tokens.delete(k);
    res.json({ ok: true });
  });

  return router;
}
