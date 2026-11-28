import test from "node:test";
import assert from "node:assert/strict";
import { quoteJob, findSlots, searchCatalog, RequestBook, MemoryStorage, addBusinessDays, isoDate } from "../site/js/studio.js";
import { parseJob, parseDate, parseTime } from "../site/js/demo-playbooks.js";
import { OpenAICompatibleRouter } from "../site/agentify/core/router.js";
import { renderMarkdown } from "../site/agentify/ui/markdown.js";
import { validateSchema } from "../site/agentify/core/schema.js";
import { filterSly } from "../site/agentify/core/sly.js";
import { ActionRegistry } from "../site/agentify/core/actions.js";
import { serveBridge, BRIDGE_PROTOCOL } from "../site/agentify/core/bridge.js";
import { studioActions } from "../site/site-actions.js";
import { NOW } from "./helpers.mjs";

test("pricing: setup, volume tier, paper, double-sided, rush and design help", () => {
  const q = quoteJob({ productId: "business_cards", quantity: 250, paper: "recycled", doubleSided: true }, NOW);
  assert.equal(q.total, 69.41);
  const rush = quoteJob({ productId: "business_cards", quantity: 250, rush: true, designHours: 2 }, NOW);
  assert.equal(rush.lines.at(-1).amount, 90);
  assert.equal(rush.turnaroundBusinessDays, 2);
  assert.equal(quoteJob({ productId: "riso_posters", quantity: 10, doubleSided: true }, NOW).ok, false);
  assert.equal(quoteJob({ productId: "stickers", quantity: 20 }, NOW).field, "quantity");
  assert.equal(quoteJob({ productId: "art_prints", quantity: 2, paper: "gloss" }, NOW).field, "paper");
});

test("business days skip Sunday and Monday", () => {
  assert.equal(isoDate(addBusinessDays(NOW, 4)), "2026-12-11"); // Mon 7 -> Tue..Fri
  assert.equal(isoDate(addBusinessDays(new Date(2026, 11, 12), 1)), "2026-12-15"); // Sat -> Tue
});

test("slots: open days only, past times excluded, booked slots removed", () => {
  const book = new RequestBook(new MemoryStorage());
  const r = findSlots({ from: "2026-12-06", to: "2026-12-13", kind: "consult" }, book.read(), NOW);
  assert.deepEqual(r.days.map((d) => d.weekday), ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
  const first = r.days[0];
  const b = book.bookSlot({ date: first.date, time: first.times[0], kind: "consult" }, { customer_name: "A", customer_email: "a@b.co" }, {}, NOW);
  assert.equal(b.ok, true);
  const again = findSlots({ from: first.date, to: first.date, kind: "consult" }, book.read(), NOW);
  assert.ok(!again.days[0].times.includes(first.times[0]));
  assert.equal(book.bookSlot({ date: first.date, time: first.times[0], kind: "consult" }, { customer_name: "A", customer_email: "a@b.co" }, {}, NOW).ok, false);
  assert.equal(findSlots({ from: "2026-12-01", to: "2027-02-01", kind: "consult" }, book.read(), NOW).ok, false);
});

test("requests need private contact details and are idempotent per request id", () => {
  const book = new RequestBook(new MemoryStorage());
  assert.equal(book.submitRequest({ productId: "menus", quantity: 20 }, {}).ok, false);
  const a = book.submitRequest({ productId: "menus", quantity: 20 }, { customer_name: "A", customer_email: "a@b.co" }, { requestId: "req_1" }, NOW);
  const b = book.submitRequest({ productId: "menus", quantity: 20 }, { customer_name: "A", customer_email: "a@b.co" }, { requestId: "req_1" }, NOW);
  assert.equal(a.reference, b.reference);
  assert.equal(book.read().requests.length, 1);
});

test("catalog search by use, eco paper and deadline", () => {
  assert.equal(searchCatalog({ query: "menus cafés", eco: true }, NOW)[0].id, "menus");
  assert.ok(searchCatalog({ query: "stickers", needBy: "2026-12-08" }, NOW).length === 0, "too soon even with rush");
});

test("demo NLU parses jobs, dates and times", () => {
  assert.deepEqual(parseJob("quote 250 double-sided business cards on recycled paper, rush"), { productId: "business_cards", quantity: 250, paper: "recycled", doubleSided: true, rush: true });
  assert.equal(parseJob("100 riso posters").quantity, 100);
  assert.equal(parseDate("on thursday", NOW), "2026-12-10");
  assert.equal(parseDate("tomorrow", NOW), "2026-12-08");
  assert.equal(parseDate("dec 3", NOW), "2027-12-03");
  assert.equal(parseTime("at 2pm"), "14:00");
  assert.equal(parseTime("10:30"), "10:30");
});

test("OpenAI-compatible router streams text and assembles tool calls", async () => {
  const chunks = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "a", function: { name: "website_", arguments: "{\"q\":" } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "quote_job", arguments: "1}" } }] } }] },
  ];
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n`).join("\n") + "\ndata: [DONE]\n";
  let sent;
  const fetch = async (url, init) => { sent = { url, init }; return new Response(body, { headers: { "content-type": "text/event-stream" } }); };
  const r = new OpenAICompatibleRouter({ baseUrl: "https://r.example/v1/", model: "m", apiKey: "sk-unique-777", fetch });
  const out = await r.complete({ messages: [{ role: "user", content: "hi" }], tools: [{ name: "website_quote_job", description: "d", parameters: { type: "object" } }] });
  assert.equal(sent.url, "https://r.example/v1/chat/completions");
  assert.deepEqual(out.toolCalls, [{ id: "a", name: "website_quote_job", args: { q: 1 } }]);
  assert.equal(JSON.stringify(r.describe()).includes("sk-unique-777"), false, "describe() never exposes the key");
  const text = await new OpenAICompatibleRouter({ baseUrl: "https://r.example/v1", model: "m", apiKey: "k", fetch: async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hel" } }] })}\ndata: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}\n`, { headers: { "content-type": "text/event-stream" } }) }).complete({ messages: [], onToken: () => {} });
  assert.equal(text.content, "Hello");
});

test("markdown renderer escapes HTML and only links http(s)", () => {
  const html = renderMarkdown("<script>x</script> **b** [ok](https://a.example) [no](javascript:alert(1))\n\n| a | b |\n| --- | ---: |\n| 1 | 2 |");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("<strong>b</strong>"));
  assert.ok(html.includes('href="https://a.example"'));
  assert.ok(!html.includes('href="javascript'));
  assert.ok(html.includes("<table>"));
  // Regression: a streamed chunk ending in a table header without its separator must not hang.
  assert.match(renderMarkdown("Total:\n\n| Item | Amount |\n"), /\| Item \| Amount \|/);
  assert.match(renderMarkdown("| a |"), /\| a \|/);
});

test("schema validator covers the subset agents use", () => {
  const s = { type: "object", required: ["d"], additionalProperties: false, properties: { d: { type: "string", format: "date" }, n: { type: "integer", minimum: 1 } } };
  assert.deepEqual(validateSchema({ d: "2026-12-07", n: 2 }, s), []);
  assert.equal(validateSchema({ d: "7/12/2026" }, s).length, 1);
  assert.equal(validateSchema({ d: "2026-12-07", n: 1.5 }, s).length, 1);
  assert.equal(validateSchema({ d: "2026-12-07", x: 1 }, s).length, 1);
});

test("sly_data filter supports lists, booleans and renames", () => {
  const sly = { a: 1, b: 2, c: 3 };
  assert.deepEqual(filterSly(sly, ["a"]).passed, { a: 1 });
  assert.deepEqual(filterSly(sly, { a: true, b: false, c: "z" }).passed, { a: 1, z: 3 });
  assert.deepEqual(filterSly(sly, undefined).passed, {}, "deny by default");
});

test("only read actions can be shared over the bridge", () => {
  const reg = new ActionRegistry();
  assert.throws(() => reg.register({ name: "x", effect: "write", availability: "bridge", description: "d", inputSchema: { type: "object" }, execute() {} }), /only read/);
});

test("bridge host answers catalog and calls for shared reads only, to the asking origin", async () => {
  const reg = new ActionRegistry({ origin: "https://shop.example" });
  for (const d of studioActions({ book: new RequestBook(new MemoryStorage()), now: () => NOW })) reg.register(d);
  const listeners = [];
  const win = { addEventListener: (_, fn) => listeners.push(fn), removeEventListener() {}, parent: { postMessage() {} } };
  serveBridge(reg, { win });
  const replies = [];
  const source = { postMessage: (msg, origin) => replies.push({ msg, origin }) };
  const send = (data) => Promise.all(listeners.map((fn) => fn({ data: { protocol: BRIDGE_PROTOCOL, ...data }, origin: "https://caller.example", source })));
  await send({ type: "catalog", id: 1 });
  assert.deepEqual(replies[0].msg.actions.map((a) => a.name).sort(), ["find_slots", "get_studio_info", "quote_job", "search_catalog"]);
  assert.equal(replies[0].origin, "https://caller.example");
  await send({ type: "call", id: 2, name: "quote_job", args: { productId: "menus", quantity: 20 } });
  assert.equal(replies[1].msg.result.ok, true);
  await send({ type: "call", id: 3, name: "submit_print_request", args: {} });
  assert.match(replies[2].msg.error, /not shared/);
});
