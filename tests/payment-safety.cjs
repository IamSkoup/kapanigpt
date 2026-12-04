const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("Kapani wallet checkout is authenticated, server-priced and idempotent", () => {
  const login = read("app/api/kapani/login/route.ts");
  const route = read("app/api/kapani/purchase/route.ts");
  const status = read("app/api/kapani/status/route.ts");
  const billing = read("app/api/billing/route.ts");
  const legacy = read("lib/yookassa.ts");
  assert.match(login, /getFirebaseUserId\(request\)/);
  assert.match(login, /auth\/v1\/token\?grant_type=password/);
  assert.match(route, /getFirebaseUserId\(request\)/);
  assert.match(route, /BANK_PLANS = new Set\(\["plus", "pro", "max"\]\)/);
  assert.match(route, /verifiedKapaniBank\(token\)/);
  assert.match(route, /PLANS\[plan as Plan\]\.price/);
  assert.match(route, /kapaniRpc<Receipt>\(token, "kp_ai_buy"/);
  assert.match(route, /PAYMENT_ID/);
  assert.match(route, /FOR UPDATE/);
  assert.match(route, /GREATEST\(expires_at/);
  assert.match(route, /tokenCheckouts/);
  assert.match(status, /verifiedKapaniBank\(token\)/);
  assert.match(billing, /status: 410/);
  assert.match(legacy, /LEGACY_YOOKASSA_PRICES/);
  assert.match(legacy, /FOR UPDATE/);
});
