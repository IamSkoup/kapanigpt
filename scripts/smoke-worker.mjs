import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const child = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)), 'preview', '--host', '127.0.0.1', '--port', '4173'], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', data => { log += data; });
child.stderr.on('data', data => { log += data; });
const origin = 'http://127.0.0.1:4173';
try {
  let ready = false;
  for (let i = 0; i < 90; i++) {
    if (child.exitCode !== null) throw Error(log);
    try { const r = await fetch(origin, {signal: AbortSignal.timeout(1000)}); if (r.ok) { ready = true; break; } } catch {}
    await delay(500);
  }
  assert.ok(ready, log);
  const html = await (await fetch(origin)).text();
  assert.match(html, /FedyaGPT/);
  const asset = html.match(/(?:src|href)="([^" ]+\.js[^" ]*)"/);
  if (asset) assert.equal((await fetch(new URL(asset[1], origin))).status, 200);
  const cases = [
    ['/api/chat', 'POST', 403, {messages:[{role:'user',content:'hello'}]}],
    ['/api/chat', 'GET', 405],
    ['/api/usage', 'GET', 401],
    ['/api/preferences', 'GET', 401],
    ['/api/preferences', 'PUT', 500, {}],
    ['/api/billing', 'GET', 400],
    ['/api/billing', 'POST', 400, {plan:'plus'}],
    ['/api/promo/claim', 'POST', 400, {}],
    ['/api/kapani/login', 'POST', 410],
    ['/api/kapani/status', 'POST', 410],
    ['/api/kapani/purchase', 'POST', 410],
    ['/api/kapani/tokens', 'POST', 410],
    ['/api/image', 'GET', 503],
    ['/api/image', 'POST', 503],
    ['/api/image/file/00000000-0000-4000-8000-000000000000', 'GET', 404],
  ];
  for (const [path,method,status,body] of cases) {
    const response = await fetch(origin+path, {method, ...(body ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})});
    assert.equal(response.status, status, path+' '+method+' '+await response.text());
    console.log('PASS',method,path,status);
  }
  // Real provider probe is opt-in; ordinary CI must not invoke paid/external AI.
  if (process.env.SMOKE_PROVIDER === 'true') {
    const response = await fetch(origin+'/api/provider-health');
    console.log('provider-health',response.status,await response.text());
  }
  console.log('PASS Worker SSR, static JS and API guard/legacy responses. No authenticated integrations claimed.');
} finally { child.kill(); }


