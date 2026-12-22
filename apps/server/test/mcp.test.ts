import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../src/app.ts';

test('MCP client can order once, and only once', async () => {
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30')).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  const client = new Client({ name: 'test', version: '1' });
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    assert.equal((await client.listTools()).tools.length, 8);
    const call = async (name: string, args: any = {}) => (await client.callTool({ name, arguments: args })) as any;
    const found = (await call('search_restaurants')).structuredContent.restaurants.find((r: any) => r.is_open);
    await call('add_to_cart', { dish_id: found.dishes[0].id, qty: 1 });
    const id = (await call('preview_order')).structuredContent.confirmation_id;
    assert.equal((await call('place_order', { confirmation_id: id })).structuredContent.status, 'PLACED');
    assert.match((await call('place_order', { confirmation_id: id })).content[0].text, /CONFIRMATION_USED/);
    assert.equal((await call('track_order')).structuredContent.status, 'PLACED');
  } finally { await client.close(); server.close(); }
});
