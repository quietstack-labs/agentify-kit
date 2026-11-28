import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { AgentRuntime } from "../site/agentify/core/runtime.js";
import { ActionRegistry } from "../site/agentify/core/actions.js";
import { DemoRouter } from "../site/agentify/core/demo-router.js";
import { studioActions } from "../site/site-actions.js";
import { RequestBook, MemoryStorage } from "../site/js/studio.js";
import { createStudioPlaybooks } from "../site/js/demo-playbooks.js";

export const SITE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
export const PAGES = "https://quietstack-labs.github.io/agentify-kit/";
export const RAW = "https://raw.githubusercontent.com/quietstack-labs/agentify-kit/main/site/";
export const MANIFEST = PAGES + "agent-manifest.json";
// A fixed Monday so slot and date logic is deterministic.
export const NOW = new Date(2026, 11, 7, 9, 0, 0);

export function readJson(rel) {
  return JSON.parse(readFileSync(path.join(SITE_DIR, rel), "utf8"));
}

/** Recording fetch that serves site/ as two origins, plus optional overrides. */
export function mockFetch(overrides = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || "GET", headers: { ...(init.headers || {}) }, body: init.body, credentials: init.credentials });
    if (overrides[u]) return typeof overrides[u] === "function" ? overrides[u](init) : overrides[u].clone();
    let rel = null;
    if (u.startsWith(PAGES)) rel = u.slice(PAGES.length);
    else if (u.startsWith(RAW)) rel = u.slice(RAW.length);
    if (rel !== null) {
      const file = path.join(SITE_DIR, rel || "index.html");
      if (existsSync(file)) return new Response(readFileSync(file, "utf8"), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("not found", { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

/** Build a runtime wired like the browser page, with scripted consent and confirmation. */
export async function makeRuntime({ consent = "allow", confirm = true, router, fetch, limits, storage } = {}) {
  const events = [];
  const prompts = { consent: [], confirm: [] };
  const book = new RequestBook(storage || new MemoryStorage());
  const actions = new ActionRegistry({ origin: new URL(PAGES).origin });
  for (const def of studioActions({ book, now: () => NOW })) actions.register(def);
  const f = fetch || mockFetch();
  const rt = new AgentRuntime({
    fetch: f,
    router: router || new DemoRouter({ playbooks: createStudioPlaybooks({ now: () => NOW }), tokenDelayMs: 0 }),
    actions,
    consent: async (info) => { prompts.consent.push(info); return typeof consent === "function" ? consent(info) : consent; },
    confirm: async (p) => { prompts.confirm.push(p); return typeof confirm === "function" ? confirm(p) : confirm; },
    onEvent: (e) => events.push(e),
    limits,
  });
  await rt.loadSite(MANIFEST);
  return { rt, events, prompts, book, fetch: f };
}

export const DETAILS = { customer_name: "Test Visitor", customer_email: "visitor@example.com", delivery_postcode: "97214" };
