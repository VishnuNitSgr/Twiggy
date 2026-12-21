import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';

test('eval token works, bad input is rejected and search is safe', async () => {
  const server = createApp().listen(0);
  const url = `http://localhost:${(server.address() as any).port}/api`;
  const post = (body: object) => fetch(`${url}/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ diet: 'keto', allergens: [], city: 'Pune' })).status, 400);
    assert.equal((await fetch(`${url}/restaurants`)).status, 401);
    const { token } = await (await post({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' })).json() as any;
    const res = await fetch(`${url}/restaurants/R001/menu`, { headers: { authorization: `Bearer ${token}` } });
    const body = await res.json() as any;
    assert.equal(body.dishes.length + body.hidden_count, 25);
    assert.ok(body.dishes.every((d: any) => d.vegType === 'veg' && !d.allergens.includes('peanut')));
  } finally { server.close(); }
});
