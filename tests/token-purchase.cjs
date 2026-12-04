const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('legacy token packs stay disabled while Kapani subscription routes are active', () => {
  const login = read('app/api/kapani/login/route.ts');
  const status = read('app/api/kapani/status/route.ts');
  const purchase = read('app/api/kapani/purchase/route.ts');
  const tokens = read('app/api/kapani/tokens/route.ts');
  const billing = read('app/api/billing/route.ts');
  assert.match(tokens, /status: 410/);
  assert.match(login, /auth\/v1\/token\?grant_type=password/);
  assert.match(status, /verifiedKapaniBank\(token\)/);
  assert.match(purchase, /kapaniRpc<Receipt>\(token, "kp_ai_buy"/);
  assert.match(billing, /status: 410/);
  assert.doesNotMatch(login, /status: 410/);
  assert.doesNotMatch(purchase, /status: 410/);
});
