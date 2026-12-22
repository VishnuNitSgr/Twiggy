import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { assertOpen, assertSafe, normalise, stricter } from './guardrails.ts';
import { DomainError } from './types.ts';
import type { Cart, Diet, Dish, Point, Profile, Restaurant, Status } from './types.ts';

export type Order = { id: string; userId: string; total: number; status: Status; placedAt: Date; etaAt: Date;
  items: { dishId: string; name: string; unitPrice: number; qty: number }[] };
type Confirmation = { userId: string; cartId: string; version: number; total: number; expires: number; used: boolean };
export type Store = { restaurants: Map<string, Restaurant>; dishes: Map<string, Dish>; profiles: Map<string, Profile>;
  carts: Map<string, Cart>; confirmations: Map<string, Confirmation>; orders: Map<string, Order> };

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const fail = (code: string, message: string, next: string): never => { throw new DomainError(code, message, next); };

export function etaMinutes(a: Point, b: Point, prepMin: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  return Math.ceil(prepMin + ((km * 1.3) / 20) * 60);
}

/** Checks every guardrail and returns the priced cart. */
function check(s: Store, p: Profile, c: Cart, now: Date) {
  if (!c.items.size) fail('CART_EMPTY', 'Cart is empty', 'Add a dish');
  const r = s.restaurants.get(c.restaurantId!) ?? fail('NOT_FOUND', 'Restaurant not found', 'Search again');
  assertOpen(r, now);
  const diet = stricter(p.diet, c.diet);
  const allergens = [...normalise(p.allergens), ...c.extraAllergens];
  let prep = 0;
  const items = [...c.items].map(([id, qty]) => {
    const d = s.dishes.get(id) ?? fail('NOT_FOUND', 'Dish not found', 'Search again');
    if (d.restaurantId !== r.id) fail('CART_CONFLICT', 'Dish is from another restaurant', 'Ask to replace the cart');
    assertSafe(d, diet, allergens);
    prep = Math.max(prep, d.prepMin);
    return { dishId: id, name: d.name, unitPrice: d.price, qty };
  });
  const total = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  const budget = c.budget ?? p.budget;
  if (budget !== undefined && total > budget) fail('BUDGET_EXCEEDED', `Total ₹${total} is over ₹${budget}`, 'Reduce items or ask for a new budget');
  return { items, total, etaMin: etaMinutes(r, p, prep) };
}

const profile = (s: Store, userId: string) => s.profiles.get(userId) ?? fail('NOT_FOUND', 'User not found', 'Log in');

export function addToCart(s: Store, userId: string, a: { dishId: string; qty: number; excludeAllergens?: string[];
  diet?: Diet; budget?: number; replaceCart?: boolean }, now = new Date()): Cart {
  const p = profile(s, userId);
  if (!Number.isInteger(a.qty) || a.qty < 0 || a.qty > 20) throw new RangeError('qty must be 0 to 20');
  if (a.budget !== undefined && !(a.budget > 0)) throw new RangeError('budget must be positive');
  const d = s.dishes.get(a.dishId) ?? fail('NOT_FOUND', 'Dish not found', 'Search again');
  const old = s.carts.get(userId);
  // Work on a copy so a rejected change leaves the cart untouched.
  const c: Cart = old ? { ...old, items: new Map(old.items) }
    : { id: randomUUID(), userId, version: 0, items: new Map(), extraAllergens: [] };
  if (c.items.size && c.restaurantId !== d.restaurantId) {
    if (!a.replaceCart) fail('CART_CONFLICT', 'Cart has another restaurant', 'Ask the user before replacing it');
    c.items.clear();
  }
  c.restaurantId = d.restaurantId;
  c.extraAllergens = [...new Set([...c.extraAllergens, ...normalise(a.excludeAllergens ?? [])])];
  if (a.diet) c.diet = stricter(c.diet ?? p.diet, a.diet);
  c.budget = a.budget ?? c.budget;
  a.qty ? c.items.set(d.id, a.qty) : c.items.delete(d.id);
  c.version++;
  if (c.items.size) check(s, p, c, now);
  s.carts.set(userId, c);
  return c;
}

export function previewOrder(s: Store, userId: string, ackHighValue = false, now = new Date()) {
  const c = s.carts.get(userId) ?? fail('CART_EMPTY', 'Cart is empty', 'Add a dish');
  const view = check(s, profile(s, userId), c, now);
  if (view.total > 2000 && !ackHighValue) fail('HIGH_VALUE_ACK_REQUIRED', 'Order is above ₹2,000', 'Ask the user to confirm the amount');
  const confirmationId = randomBytes(24).toString('base64url');
  const expires = now.getTime() + 5 * 60_000;
  s.confirmations.set(hash(confirmationId), { userId, cartId: c.id, version: c.version, total: view.total, expires, used: false });
  return { ...view, confirmationId, expiresAt: new Date(expires) };
}

/** Synchronous on purpose: two parallel calls cannot interleave in memory. */
export function placeOrder(s: Store, userId: string, confirmationId: string, now = new Date()): Order {
  const k = s.confirmations.get(hash(confirmationId));
  if (!k || k.userId !== userId) return fail('CONFIRMATION_INVALID', 'Unknown confirmation', 'Preview again');
  if (k.used) fail('CONFIRMATION_USED', 'Already used', 'Track the order');
  if (now.getTime() >= k.expires) fail('CONFIRMATION_EXPIRED', 'Expired', 'Preview again');
  const c = s.carts.get(userId);
  if (!c || c.id !== k.cartId || c.version !== k.version) return fail('CART_CHANGED', 'Cart changed', 'Preview again');
  const v = check(s, profile(s, userId), c, now);
  if (v.total !== k.total) fail('CART_CHANGED', 'Price changed', 'Preview again');
  const order: Order = { id: randomUUID(), userId, total: v.total, status: 'PLACED', items: v.items, placedAt: now,
    etaAt: new Date(now.getTime() + v.etaMin * 60_000) };
  s.orders.set(order.id, order);
  k.used = true;
  s.carts.delete(userId);
  return order;
}

export function cancelOrder(s: Store, userId: string, orderId: string): Order {
  const o = s.orders.get(orderId);
  if (!o || o.userId !== userId) return fail('NOT_FOUND', 'Order not found', 'Check the order id');
  if (o.status !== 'PLACED' && o.status !== 'ACCEPTED') fail('NOT_CANCELLABLE', 'Too late to cancel', 'Track the order');
  o.status = 'CANCELLED';
  return o;
}
