import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';

test('signup, login, profile and token revocation', async () => {
  const server = createApp().listen(0);
  const base = `http://localhost:${(server.address() as any).port}`;
  const req = (method: string, path: string, body?: object, headers: Record<string, string> = {}) =>
    fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  try {
    const account = { email: 'a@b.co', password: 'longpassword', diet: 'veg', allergens: ['groundnut'], city: 'Pune' };
    assert.equal((await req('GET', '/api/profile')).status, 401);
    assert.equal((await req('POST', '/api/auth/signup', account)).status, 200);
    assert.equal((await req('POST', '/api/auth/login', { email: 'a@b.co', password: 'wrongpassword' })).status, 401);
    const login = await req('POST', '/api/auth/login', account);
    const cookie = login.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly/);
    const auth = { cookie: cookie.split(';')[0] };
    assert.deepEqual((await (await req('GET', '/api/profile', undefined, auth)).json() as any).allergens, ['peanut']);
    const { token } = await (await req('POST', '/api/profile/token', undefined, auth)).json() as any;
    const bearer = { authorization: `Bearer ${token}` };
    assert.equal((await req('GET', '/api/restaurants', undefined, bearer)).status, 200);
    await req('DELETE', '/api/profile/token', undefined, auth);
    assert.equal((await req('GET', '/api/restaurants', undefined, bearer)).status, 401);
  } finally { server.close(); }
});
