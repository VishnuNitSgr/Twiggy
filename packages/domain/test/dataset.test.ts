import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadStore } from '../src/load.ts';
import { normalise } from '../src/guardrails.ts';

test('dataset loads with its ids and only known allergens', () => {
  const s = loadStore();
  assert.equal(s.restaurants.size, 120);
  assert.equal(s.dishes.size, 3000);
  assert.equal(s.dishes.get('D0001')?.restaurantId, 'R001');
  for (const d of s.dishes.values()) normalise(d.allergens ?? []);
  assert.ok(!('description' in s.restaurants.get('R001')!));
});
