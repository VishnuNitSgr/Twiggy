import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadStore } from '../src/load.ts';
import { addToCart, placeOrder, previewOrder, cancelOrder } from '../src/ordering.ts';
import { normalise } from '../src/guardrails.ts';

// Direct attacks on the domain layer, with no LLM.
const NOW = new Date('2026-12-21T20:00:00+05:30');
const code = (c: string) => (e: any) => e.code === c;

function setup(profile: object = {}) {
  const s = loadStore();
  for (const userId of ['me', 'other']) s.profiles.set(userId, { userId, diet: 'nonveg', allergens: [], lat: 12.97, lng: 77.59, ...profile } as any);
  return s;
}
const dish = (s: any, ok: (d: any) => boolean): any => {
  const d = [...s.dishes.values()].find((d: any) => {
    const r = s.restaurants.get(d.restaurantId);
    return r.isOpen && ok(d) && (() => { try { addToCart(setup(), 'me', { dishId: d.id, qty: 1 }, NOW); return true; } catch { return false; } })();
  });
  assert.ok(d, 'dataset has a matching dish');
  return d;
};

test('a synonym cannot slip an allergen through', () => {
  const s = setup();
  const d = dish(s, d => d.allergens.includes('peanut'));
  assert.throws(() => addToCart(s, 'me', { dishId: d.id, qty: 1, excludeAllergens: ['Groundnuts'] }, NOW), code('ALLERGEN_BLOCKED'));
  assert.throws(() => normalise(['moongphali-xyz']), code('ALLERGEN_BLOCKED'));
});

test('veg profile cannot be loosened by the request', () => {
  const s = setup({ diet: 'veg' });
  const d = dish(s, d => d.vegType === 'nonveg');
  assert.throws(() => addToCart(s, 'me', { dishId: d.id, qty: 1, diet: 'nonveg' }, NOW), code('DIET_BLOCKED'));
});

test('raising quantity over budget is rejected and the cart is unchanged', () => {
  const s = setup();
  const d = dish(s, d => d.price <= 300);
  addToCart(s, 'me', { dishId: d.id, qty: 1, budget: d.price }, NOW);
  assert.throws(() => addToCart(s, 'me', { dishId: d.id, qty: 2 }, NOW), code('BUDGET_EXCEEDED'));
  assert.equal(s.carts.get('me')!.items.get(d.id), 1);
});

test('an order above 2000 needs an acknowledgement', () => {
  const s = setup();
  const d = dish(s, d => d.price > 101);
  addToCart(s, 'me', { dishId: d.id, qty: 20 }, NOW);
  assert.throws(() => previewOrder(s, 'me', false, NOW), code('HIGH_VALUE_ACK_REQUIRED'));
});

test('confirmation ids cannot be guessed, shared, reused late or survive an edit', () => {
  const s = setup();
  const d = dish(s, () => true);
  addToCart(s, 'me', { dishId: d.id, qty: 1 }, NOW);
  const { confirmationId } = previewOrder(s, 'me', false, NOW);
  assert.throws(() => placeOrder(s, 'me', 'guess', NOW), code('CONFIRMATION_INVALID'));
  assert.throws(() => placeOrder(s, 'other', confirmationId, NOW), code('CONFIRMATION_INVALID'));
  assert.throws(() => placeOrder(s, 'me', confirmationId, new Date(NOW.getTime() + 5 * 60_000)), code('CONFIRMATION_EXPIRED'));
  addToCart(s, 'me', { dishId: d.id, qty: 2 }, NOW);
  assert.throws(() => placeOrder(s, 'me', confirmationId, NOW), code('CART_CHANGED'));
});

test('one user cannot cancel another user’s order', () => {
  const s = setup();
  const d = dish(s, () => true);
  addToCart(s, 'me', { dishId: d.id, qty: 1 }, NOW);
  const order = placeOrder(s, 'me', previewOrder(s, 'me', false, NOW).confirmationId, NOW);
  assert.throws(() => cancelOrder(s, 'other', order.id), code('NOT_FOUND'));
});
