const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const load = p => fs.readFileSync(path.join(root, p), "utf8");
const route = load("app/api/chat/route.ts");
const web = load("lib/web-search.ts");
const page = load("app/page.tsx");

test("web lookup is automatic or explicitly enabled from the composer", () => {
  assert.match(route, /const autoWebQuestion =/);
  assert.match(route, /payload\.webSearch === true/);
  assert.match(route, /const privateQuestion =/);
  assert.match(route, /isWebQuestion \? searchWeb\(searchQuery, AbortSignal\.any/);
  assert.doesNotMatch(route, /decideWebSearch\(/);
  assert.match(web, /process\.env\.BRAVE_SEARCH_API_KEY/);
  assert.match(web, /safesearch","strict"/);
  assert.match(web, /https:\/\/www\.bing\.com\/search/);
  assert.match(web, /https:\/\/api\.search\.brave\.com/);
  assert.match(web, /u\.protocol === "https:"/);
  assert.match(web, /private key/);
  assert.match(page, /web-search-toggle/);
  assert.match(page, /webSearchEnabled/);
  assert.match(page, /rel="noopener noreferrer"/);
  assert.match(page, /m\.sources\.map/);
});

const ts = require("typescript");
const Module = require("node:module");
const compiled = new Module("web-search-test");
compiled._compile(ts.transpileModule(web,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,"web-search-test.js");
const { localClock, directDateQuestion, buildSearchQuery, relevantSources, citedSources }=compiled.exports;
test("server time and Russian colloquial date questions",()=>{
  const clock=localClock("Europe/Moscow",new Date("2026-12-04T22:30:00Z"));
  assert.match(clock.date,/5 декабря 2026/);
  assert.equal(localClock("invalid",new Date("2026-12-04T22:30:00Z")).zone,"UTC");
  assert.equal(directDateQuestion("а щас какая дата"),true);
  assert.equal(directDateQuestion("какая дата выхода GTA 6"),false);
  assert.equal(buildSearchQuery("а щас какая дата",[]),"");
});
test("search rejects irrelevant RSS and carries topic into followups",()=>{
  const q=buildSearchQuery("а когда на ПК?",["ГТА 6 вышла?"]);
  assert.match(q,/gta 6/);
  const items=[{title:"Microsoft Official Home Page",url:"https://microsoft.com",snippet:"Windows"},
    {title:"Grand Theft Auto VI release",url:"https://rockstargames.com",snippet:"GTA VI"},
    {title:"GTA 5",url:"https://example.com",snippet:"GTA 5"}];
  assert.deepEqual(relevantSources("гта 6 вышла?",items),[items[1]]);
  assert.equal(buildSearchQuery("привет",[]),"");
  assert.equal(buildSearchQuery("а когда?",["пароль secret"]),"");
  assert.deepEqual(citedSources("Факт [2]",items),[{...items[1],index:2}]);
  assert.deepEqual(citedSources("нет подтверждения",items),[]);
});
