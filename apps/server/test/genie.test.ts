import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { statedBudget } from '../src/genie.ts';

const call = (name: string, args: object) => ({ role: 'assistant', content: null,
  tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const say = (content: string) => ({ role: 'assistant', content });

test('place_order stays locked until the user approves the shown preview', async () => {
  const script: ((m: any[]) => any)[] = [];
  const llm = async (m: any[]) => ({ message: script.shift()!(m) });
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  const id = (m: any[]) => /Pending preview id: (\S+)/.exec(m[0].content)![1];
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    const chat = async (messages: object[]) => (await fetch(`${base}/api/chat`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ messages }) })).text();

    script.push(() => call('add_to_cart', { dish_id: 'D0001', qty: 1, exclude_allergens: null, budget: null }), () => call('place_order', { confirmation_id: 'guess' }),
      () => call('preview_order', {}), () => say('Here is your preview.'));
    const first = await chat([{ role: 'user', content: 'order a dosa' }]);
    assert.match(first, /CONFIRMATION_NOT_APPROVED/);
    assert.match(first, /event: preview/);
    assert.doesNotMatch(first, /event: order/);

    script.push(m => call('place_order', { confirmation_id: id(m) }), () => say('Edit needs a new preview.'));
    const edit = await chat([{ role: 'user', content: 'yes, but make it two' }]);
    assert.match(edit, /CONFIRMATION_NOT_APPROVED/);
    assert.doesNotMatch(edit, /event: order/);

    script.push(m => call('place_order', { confirmation_id: id(m) }), () => say('Placed!'));
    const yes = await chat([{ role: 'user', content: 'yes' }]);
    assert.match(yes, /event: order/);
    assert.match(yes, /PLACED/);
  } finally { server.close(); }
});

test('natural yes and the Confirm button approve; a repeated preview is redirected', async () => {
  const script: ((m: any[]) => any)[] = [];
  const llm = async (m: any[]) => ({ message: script.shift()!(m) });
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  const id = (m: any[]) => /Pending preview id: (\S+)/.exec(m[0].content)![1];
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    const chat = async (content: string, approve?: string) => (await fetch(`${base}/api/chat`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content }], approve }) })).text();
    const prepare = () => script.push(() => call('add_to_cart', { dish_id: 'D0001', qty: 1 }), () => call('preview_order', {}), () => say('Preview.'));

    prepare();
    await chat('a dosa');
    script.push(() => call('preview_order', {}), m => call('place_order', { confirmation_id: id(m) }), () => say('Placed.'));
    const natural = await chat('yes please proceed');
    assert.match(natural, /ALREADY_PREVIEWED/);
    assert.match(natural, /event: order/);

    prepare();
    const first = await chat('another dosa');
    const cid = /"confirmation_id":"([^"]+)"/.exec(first)![1];
    script.push(m => call('place_order', { confirmation_id: id(m) }), () => say('Placed.'));
    assert.match(await chat('hmm', cid), /event: order/);
  } finally { server.close(); }
});

test('an empty search tells the model which constraint blocks it', async () => {
  const script: ((m: any[]) => any)[] = [];
  const llm = async (m: any[]) => ({ message: script.shift()!(m) });
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    script.push(() => call('search_restaurants', { max_eta_min: 5, spice: 4 }),
      m => { assert.match(m.at(-1).content, /blocked_by.*max_eta_min.*matches_if_removed/); return say('Nothing fits in 5 minutes.'); });
    const res = await (await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'spicy in 5 minutes' }] }) })).text();
    assert.doesNotMatch(res, /event: error/);
    assert.match(res, /Nothing fits/);
  } finally { server.close(); }
});

test('Hinglish yes approves, Hinglish edits do not', async () => {
  const script: ((m: any[]) => any)[] = [];
  const llm = async (m: any[]) => ({ message: script.shift()!(m) });
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  const id = (m: any[]) => /Pending preview id: (\S+)/.exec(m[0].content)![1];
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    const chat = async (content: string) => (await fetch(`${base}/api/chat`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ messages: [{ role: 'user', content }] }) })).text();
    script.push(() => call('add_to_cart', { dish_id: 'D0001', qty: 1 }), () => call('preview_order', {}), () => say('Preview.'));
    await chat('ek dosa');
    for (const edit of ['haan lekin do kar do', 'haan par ek aur', 'nahi', 'yes lekin kam teekha']) {
      script.push(m => call('place_order', { confirmation_id: id(m) }), () => say('Not yet.'));
      assert.doesNotMatch(await chat(edit), /event: order/, edit);
    }
    script.push(m => call('place_order', { confirmation_id: id(m) }), () => say('Ho gaya.'));
    assert.match(await chat('haan order kar do'), /event: order/);
  } finally { server.close(); }
});

test('a budget typed in chat is enforced even when the model omits it', async () => {
  assert.equal(statedBudget(['something under 300 within 30 minutes']), 300);
  assert.equal(statedBudget(['kuch teekha 250 ke andar']), 250);
  assert.equal(statedBudget(['my budget is Rs 1,500', 'deliver in under 45 min']), 1500);
  const script: ((m: any[]) => any)[] = [];
  const llm = async (m: any[]) => ({ message: script.shift()!(m) });
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    script.push(() => call('add_to_cart', { dish_id: 'D0001', qty: 20 }), () => say('Too costly.'));
    const out = await (await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'dosa under 100' }] }) })).text();
    assert.match(out, /BUDGET_EXCEEDED/);
  } finally { server.close(); }
});

test('a dish missing from the city is not blamed on the budget', async () => {
  let seen = '';
  let step = 0;
  const llm = async (m: any[]) => {
    if (step++ === 0) return { message: call('search_restaurants', { query: 'paneer biryanis', max_price: 400 }) };
    seen = m.at(-1).content;
    return { message: say('Not available.') };
  };
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Pune', budget: 400 }) })).json() as any;
    await (await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: '10 paneer biryanis' }] }) })).text();
    assert.match(seen, /dish_not_available/);
    assert.doesNotMatch(seen, /blocked_by/);
  } finally { server.close(); }
});

test('a model cannot claim an order it never placed', async () => {
  const script: ((m: any[]) => any)[] = [];
  const llm = async (m: any[]) => ({ message: script.shift()!(m) });
  const server = createApp(() => new Date('2026-12-21T13:00:00+05:30'), { llm }).listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) })).json() as any;
    const chat = async (content: string) => (await fetch(`${base}/api/chat`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ messages: [{ role: 'user', content }] }) })).text();
    script.push(() => call('add_to_cart', { dish_id: 'D0001', qty: 1 }), () => call('preview_order', {}), () => say('Preview.'));
    await chat('ek dosa');
    const fake = () => say('Order place ho gaya! Order ID: 421001.');
    script.push(fake, fake);
    const reply = await chat('haan');
    assert.doesNotMatch(reply, /421001|event: order/);
    assert.match(reply, /place nahi kiya/);
    script.push(fake, m => call('place_order', { confirmation_id: /Pending preview id: (\S+)/.exec(m[0].content)![1] }), () => say('Ho gaya.'));
    assert.match(await chat('haan'), /event: order/);
  } finally { server.close(); }
});
