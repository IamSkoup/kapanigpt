const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const {AsyncLocalStorage}=require('node:async_hooks');
const code=ts.transpileModule(fs.readFileSync('db/index.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
function load(){
 const pools=[];
 class Pool {constructor(config){this.config=config;this.ended=false;pools.push(this);} on(){} async end(){this.ended=true;} }
 const exports={};
 vm.runInNewContext(code,{exports,require:name=>name==='node:async_hooks'?{AsyncLocalStorage}:name==='pg'?{Pool}:name==='drizzle-orm/node-postgres'?{drizzle:pool=>({pool})}:{},console,Response,ReadableStream,process});
 return {...exports,pools};
}
test('request databases remain isolated and survive until streamed completion',async()=>{
 const {withRequestDatabase,getDb,pools}=load();const tasks=[];
 const response=await withRequestDatabase('postgres://request-a',async()=>{
  const db=getDb();assert.equal(getDb(),db);
  return new Response(new ReadableStream());
 },p=>tasks.push(p));
 const other=await withRequestDatabase('postgres://request-b',async()=>{assert.equal(getDb().pool.config.connectionString,'postgres://request-b');return new Response(null);},p=>tasks.push(p));
 assert.equal(pools.length,2);assert.equal(pools[0].ended,false);assert.equal(pools[1].ended,true);
 await withRequestDatabase('postgres://request-c',async()=>{await Promise.resolve();assert.equal(getDb().pool.config.connectionString,'postgres://request-c');return new Response(null);},p=>tasks.push(p));
 await response.body.cancel();await Promise.all(tasks);assert.equal(pools[0].ended,true);
 assert.equal(other.status,200);
});
test('database scope stays alive through delayed streaming work and closes on EOF',async()=>{
 const {withRequestDatabase,getDb,pools}=load();const tasks=[];
 const response=await withRequestDatabase('postgres://stream',async()=>new Response(new ReadableStream({start(controller){
  getDb();setTimeout(()=>{try{assert.equal(getDb().pool,pools[0]);controller.enqueue(new Uint8Array([65]));controller.close();}catch(e){controller.error(e);}},10);
 }})),p=>tasks.push(p));
 assert.equal(pools[0].ended,false);assert.equal(await response.text(),'A');await Promise.all(tasks);assert.equal(pools[0].ended,true);
});
test('database pool closes when handler fails',async()=>{
 const {withRequestDatabase,getDb,pools}=load();const tasks=[];
 await assert.rejects(withRequestDatabase('postgres://error',async()=>{getDb();throw Error('failure');},p=>tasks.push(p)),/failure/);
 await Promise.all(tasks);assert.equal(pools[0].ended,true);
});
