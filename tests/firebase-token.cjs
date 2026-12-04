const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const code=ts.transpileModule(fs.readFileSync('lib/firebase-token.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
function setup(fetchImpl){
 const module={exports:{}};
 const context={exports:module.exports, crypto:globalThis.crypto, atob, Uint8Array, TextEncoder, Response, Date, AbortSignal, fetch:fetchImpl || (async()=>{throw Error('invalid claims must not fetch')})};
 vm.runInNewContext(code,context);
 return module.exports.verifyFirebase;
}
const jwt=claims=>[Buffer.from(JSON.stringify({alg:'RS256',kid:'x'})).toString('base64url'),Buffer.from(JSON.stringify(claims)).toString('base64url'),'a'].join('.');
test('Firebase rejects missing, malformed, expired and cross-project claims before network',async()=>{
 const verify=setup(); const now=Date.now()/1000;
 const base={aud:'kapanigpt',iss:'https://securetoken.google.com/kapanigpt',sub:'user',exp:now+300,iat:now-30,firebase:{sign_in_provider:'password'}};
 for(const patch of [{exp:undefined},{iat:undefined},{exp:'9999999999'},{exp:now-1},{aud:'other'},{sub:{}},{firebase:{sign_in_provider:'anonymous'}}])
  await assert.rejects(verify(jwt({...base,...patch})),/Firebase|регистрация/);
 await assert.rejects(verify('invalid'));
});

test('Firebase verifies real RS256 signatures, caches public keys and rejects a forged signature',async()=>{
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='signed-key';let calls=0;
 const verify=setup(async()=>{calls++;return new Response(JSON.stringify({keys:[jwk]}),{headers:{'cache-control':'max-age=3600'}});});
 const now=Date.now()/1000;
 const input=[{alg:'RS256',kid:jwk.kid},{aud:'kapanigpt',iss:'https://securetoken.google.com/kapanigpt',sub:'actual-user',iat:now-1,exp:now+300,firebase:{sign_in_provider:'password'}}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
 const signature=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(input)));
 const token=input+'.'+signature.toString('base64url');
 assert.equal(await verify(token),'fb:actual-user');assert.equal(await verify(token),'fb:actual-user');assert.equal(calls,1);
 signature[0]^=255;await assert.rejects(verify(input+'.'+signature.toString('base64url')),/Неподлинная/);
});
