import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToCart, placeOrder, previewOrder } from '../src/ordering.ts';
import type { Store } from '../src/ordering.ts';

const now = new Date('2026-12-21T13:00:00+05:30');
const base = { restaurantId: 'r', vegType: 'veg' as const, prepMin: 15 };
const store = (): Store => ({
  restaurants: new Map([['r', { id: 'r', lat: 26.45, lng: 80.33, openHours: '10:00-23:00', isOpen: true }]]),
  dishes: new Map([
    ['ok', { ...base, id: 'ok', name: 'Paneer', price: 200, allergens: ['dairy'] }],
    ['nut', { ...base, id: 'nut', name: 'Chikki', price: 50, allergens: ['groundnut'] }],
    ['unknown', { ...base, id: 'unknown', name: 'Mystery', price: 50 }],
  ]),
  profiles: new Map(['a', 'b'].map(u => [u, { userId: u, lat: 26.46, lng: 80.34, diet: 'veg' as const, allergens: ['peanuts'], budget: 500 }])),
  carts: new Map(), confirmations: new Map(), orders: new Map(),
});
const code = (c: string) => ({ code: c });

test('guardrails block unsafe adds', () => {
  const s = store();
  for (const dishId of ['nut', 'unknown'])
    assert.throws(() => addToCart(s, 'a', { dishId, qty: 1 }, now), code('ALLERGEN_BLOCKED'));
  assert.throws(() => addToCart(s, 'a', { dishId: 'ok', qty: 3 }, now), code('BUDGET_EXCEEDED'));
  assert.equal(s.carts.size, 0);
});

test('confirmation is owned, versioned, expiring and single use', () => {
  const s = store();
  addToCart(s, 'a', { dishId: 'ok', qty: 1 }, now);
  const first = previewOrder(s, 'a', false, now).confirmationId;
  assert.throws(() => placeOrder(s, 'b', first, now), code('CONFIRMATION_INVALID'));
  addToCart(s, 'a', { dishId: 'ok', qty: 2 }, now);
  assert.throws(() => placeOrder(s, 'a', first, now), code('CART_CHANGED'));
  const id = previewOrder(s, 'a', false, now).confirmationId;
  assert.throws(() => placeOrder(s, 'a', id, new Date(now.getTime() + 300_000)), code('CONFIRMATION_EXPIRED'));
  assert.equal(placeOrder(s, 'a', id, now).total, 400);
  assert.throws(() => placeOrder(s, 'a', id, now), code('CONFIRMATION_USED'));
  assert.equal(s.orders.size, 1);
});
