const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("public branding and assistant instructions consistently identify KapaniGPT", () => {
  const files = [
    "app/page.tsx",
    "app/layout.tsx",
    "app/api/chat/route.ts",
    "app/api/kapani/tokens/route.ts",
    "lib/knowledge.ts",
    "lib/master-prompt.md",
    "lib/kapani.ts",
    "lib/usage.ts",
    "db/index.ts",
    "README.md",
  ];
  for (const file of files) {
    const content = read(file);
    assert.doesNotMatch(content, /FedyaGPT|Fedya AI|fedya_reason/i, file + " still contains the old assistant identity");
  }
  assert.match(read("app/page.tsx"), /Kapani<span className="brand-gpt">GPT<\/span>/);
  assert.match(read("lib/knowledge.ts"), /Ты — KapaniGPT/);
  assert.match(read("app/api/chat/route.ts"), /Ты — KapaniGPT/);
});
