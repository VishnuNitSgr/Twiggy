import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApp } from '../src/app.ts';
import { buildMcp } from '../src/mcp.ts';

const now = () => new Date('2026-12-21T13:00:00+05:30');

test('cart and order REST endpoints keep the same safety rules', async () => {
  const server = createApp(now).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  const token = async (budget?: number) => ((await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget }) })).json()) as any).token;
  const api = async (t: string, method: string, path: string, body?: object) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() as any };
  };
  try {
    const t = await token();
    assert.equal((await api(t, 'PUT', '/api/cart/items', { dish_id: 'D0001', qty: 99 })).status, 400);
    assert.equal((await api(t, 'PUT', '/api/cart/items', { dish_id: 'D0001', qty: 1 })).body.items.length, 1);
    assert.equal((await api(t, 'POST', '/api/orders', { confirmation_id: 'guess' })).body.code, 'CONFIRMATION_INVALID');
    const preview = await api(t, 'POST', '/api/orders/preview');
    const placed = await api(t, 'POST', '/api/orders', { confirmation_id: preview.body.confirmation_id });
    assert.equal(placed.body.status, 'PLACED');
    assert.equal((await api(await token(), 'GET', `/api/orders/${placed.body.order_id}`)).status, 404);
    assert.equal((await api(t, 'POST', `/api/orders/${placed.body.order_id}/cancel`)).body.status, 'CANCELLED');
    assert.equal((await api(await token(1), 'PUT', '/api/cart/items', { dish_id: 'D0001', qty: 1 })).body.code, 'BUDGET_EXCEEDED');
  } finally { server.close(); }
});

test('all eight MCP tools return output that matches their typed schema', async () => {
  const store = createApp(now).locals.store;
  const p = { userId: 'u', diet: 'nonveg', allergens: [], city: 'Bengaluru', lat: 12.97, lng: 77.59 };
  store.profiles.set('u', p);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildMcp(store, p, now).connect(b);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(a);
  await client.listTools(); // the client then validates every result against the output schema
  const call = async (name: string, args: object = {}) => {
    const r = await client.callTool({ name, arguments: args as any }) as any;
    assert.ok(!r.isError, name + ': ' + r.content[0].text);
    return r.structuredContent;
  };
  const found = (await call('search_restaurants')).restaurants;
  for (const r of store.restaurants.values()) if ((r as any).city === 'Bengaluru') await call('get_menu', { restaurant_id: r.id });
  await call('add_to_cart', { dish_id: found[0].dishes[0].id, qty: 1 });
  await call('view_cart');
  const preview = await call('preview_order');
  const order = await call('place_order', { confirmation_id: preview.confirmation_id });
  await call('track_order');
  await call('cancel_order', { order_id: order.order_id });
  await client.close();
});
