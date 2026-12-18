// <agentify-panel>: the visitor's interface to a site's agent network.
// Chat with streaming, consent cards for third-party contact, confirmation cards
// for writes, an activity trace, BYOK settings and private "Your details" fields.
// Shadow DOM keeps its styles from leaking into the host site.

import { renderMarkdown } from "./markdown.js";
import { ROUTER_PRESETS } from "../core/router.js";

const CSS = `
:host { --a-primary: #3f3d8f; --a-accent: #e2603f; --a-bg: #ffffff; --a-fg: #1d1b2e; --a-muted: #6b6880; --a-line: #e6e3ef; --a-soft: #f5f3fb; --a-ok: #1f7a4d; --a-warn: #9a5b00; --a-bad: #b3261e;
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--a-fg); }
@media (prefers-color-scheme: dark) { :host { --a-bg: #17161f; --a-fg: #ecebf5; --a-muted: #a5a2ba; --a-line: #2e2c3d; --a-soft: #211f2d; } }
* { box-sizing: border-box; }
button { font: inherit; cursor: pointer; }
.launcher { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; border: 0; border-radius: 999px; padding: 12px 18px; background: var(--a-primary); color: #fff; font-weight: 600; box-shadow: 0 8px 24px rgba(30,20,80,.3); display: flex; gap: 8px; align-items: center; }
.launcher[hidden] { display: none; }
.drawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(440px, 100vw); z-index: 2147483001; background: var(--a-bg); border-left: 1px solid var(--a-line); display: flex; flex-direction: column; box-shadow: -12px 0 40px rgba(20,10,60,.12); transform: translateX(105%); transition: transform .25s ease; }
.drawer.open { transform: none; }
header { padding: 14px 16px 10px; border-bottom: 1px solid var(--a-line); display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; align-items: center; }
.brand { font-weight: 700; font-size: 15px; }
.badge { font-size: 12px; color: var(--a-muted); display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--a-ok); display: inline-block; }
.dot.byok { background: var(--a-accent); }
.x { border: 0; background: transparent; font-size: 20px; color: var(--a-muted); grid-row: 1 / span 2; grid-column: 2; padding: 4px 8px; }
nav { display: flex; gap: 2px; padding: 6px 10px 0; border-bottom: 1px solid var(--a-line); }
nav button { border: 0; background: transparent; padding: 8px 10px; color: var(--a-muted); border-bottom: 2px solid transparent; }
nav button[aria-selected="true"] { color: var(--a-fg); border-bottom-color: var(--a-primary); font-weight: 600; }
nav .count { background: var(--a-soft); border-radius: 999px; padding: 0 6px; font-size: 11px; margin-left: 4px; }
section { flex: 1; overflow: auto; padding: 14px 16px; display: none; }
section.on { display: block; }
.log { display: flex; flex-direction: column; gap: 10px; }
.msg { max-width: 92%; padding: 9px 12px; border-radius: 14px; overflow-wrap: anywhere; }
.msg.user { align-self: flex-end; background: var(--a-primary); color: #fff; border-bottom-right-radius: 4px; }
.msg.agent { align-self: flex-start; background: var(--a-soft); border-bottom-left-radius: 4px; }
.msg.agent p { margin: 0 0 6px; } .msg.agent p:last-child { margin: 0; }
.msg.agent ul { margin: 4px 0 6px; padding-left: 18px; }
.msg.agent table { border-collapse: collapse; margin: 6px 0; font-size: 13px; width: 100%; }
.msg.agent th, .msg.agent td { border-bottom: 1px solid var(--a-line); padding: 3px 6px; }
.msg.agent td[style*="right"], .msg.agent th[style*="right"] { white-space: nowrap; }
.msg.agent a { color: var(--a-primary); }
.msg.err { align-self: stretch; background: #fdecea; color: var(--a-bad); border: 1px solid #f5c2bd; }
@media (prefers-color-scheme: dark) { .msg.err { background: #3a1714; border-color: #6b2620; color: #ffb4ab; } .msg.agent a { color: #b9b5ff; } }
.status { font-size: 12px; color: var(--a-muted); display: flex; gap: 6px; align-items: center; }
.spin { width: 10px; height: 10px; border: 2px solid var(--a-line); border-top-color: var(--a-primary); border-radius: 50%; animation: s 0.8s linear infinite; }
@keyframes s { to { transform: rotate(360deg); } }
.card { border: 1px solid var(--a-line); border-radius: 12px; padding: 12px; background: var(--a-bg); box-shadow: 0 2px 10px rgba(20,10,60,.06); }
.card.consent { border-left: 4px solid var(--a-accent); }
.card.confirm { border-left: 4px solid var(--a-primary); }
.card h4 { margin: 0 0 6px; font-size: 14px; }
.card .kv { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; font-size: 12.5px; margin: 6px 0; }
.card .kv dt { color: var(--a-muted); } .card .kv dd { margin: 0; overflow-wrap: anywhere; }
.card .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.btn { border: 1px solid var(--a-line); background: var(--a-bg); color: var(--a-fg); border-radius: 8px; padding: 6px 12px; }
.btn.primary { background: var(--a-primary); border-color: var(--a-primary); color: #fff; }
.btn.ghost { color: var(--a-muted); }
.card.done { opacity: .75; } .card .verdict { font-size: 12px; font-weight: 600; margin-top: 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 12px; }
.chip { border: 1px solid var(--a-line); background: var(--a-bg); border-radius: 999px; padding: 5px 10px; font-size: 12.5px; color: var(--a-fg); text-align: left; }
.chip:hover { border-color: var(--a-primary); }
.intro { color: var(--a-muted); font-size: 13px; margin: 0 0 8px; }
form.ask { border-top: 1px solid var(--a-line); padding: 10px 12px; display: flex; gap: 8px; }
form.ask textarea { flex: 1; resize: none; border: 1px solid var(--a-line); border-radius: 10px; padding: 8px 10px; font: inherit; background: var(--a-bg); color: var(--a-fg); min-height: 40px; max-height: 120px; }
form.ask button { border: 0; border-radius: 10px; padding: 0 14px; background: var(--a-primary); color: #fff; font-weight: 600; }
form.ask button.stop { background: var(--a-bad); }
.trace { font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; display: flex; flex-direction: column; gap: 4px; }
.ev { padding: 4px 6px; border-radius: 6px; background: var(--a-soft); overflow-wrap: anywhere; }
.ev b { font-weight: 700; } .ev.error, .ev.budget { color: var(--a-bad); } .ev.consent, .ev.confirmation { color: var(--a-warn); } .ev.sly_boundary { color: var(--a-ok); }
label { display: block; font-size: 12.5px; color: var(--a-muted); margin: 10px 0 4px; }
input, select { width: 100%; border: 1px solid var(--a-line); border-radius: 8px; padding: 7px 9px; font: inherit; background: var(--a-bg); color: var(--a-fg); }
.seg { display: flex; border: 1px solid var(--a-line); border-radius: 10px; overflow: hidden; }
.seg button { flex: 1; border: 0; padding: 8px; background: var(--a-bg); color: var(--a-muted); }
.seg button[aria-pressed="true"] { background: var(--a-primary); color: #fff; }
.note { font-size: 12.5px; color: var(--a-muted); background: var(--a-soft); border-radius: 8px; padding: 8px 10px; margin: 10px 0; }
.saved { color: var(--a-ok); font-size: 12.5px; min-height: 18px; margin-top: 6px; }
.check { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--a-fg); }
.check input { width: auto; }
`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function describeEvent(e) {
  switch (e.type) {
    case "router": return `<b>router</b> ${esc(e.router.label)} · ${esc(e.router.model)} @ ${esc(e.router.baseUrl)}`;
    case "site": return `<b>site</b> loaded manifest "${esc(e.brand)}": ${esc(e.networks.join(", "))}`;
    case "network_loaded": return `<b>validated</b> network ${esc(e.network)} from ${esc(e.origin)} (${e.agents.length} agents${e.isTop ? "" : ", peer"})`;
    case "request_start": return `<b>request</b> to ${esc(e.network)} on ${esc(e.router.label)}; private fields held: [${esc(e.slyKeys.join(", "))}] (values never shown to models)`;
    case "agent_start": return `${"&nbsp;".repeat(e.depth * 2)}<b>agent</b> ${esc(e.network)}/${esc(e.agent)}${e.peer ? ` @ ${esc(e.origin)}` : ""}`;
    case "tool_call": return `<b>call</b> ${esc(e.agent)} → ${esc(e.tool)} <i>(${esc(e.kind)})</i> ${esc(JSON.stringify(e.args)).slice(0, 220)}`;
    case "tool_result": return `<b>result</b> ${esc(e.tool)}: ${esc(e.status)}${e.error ? " · " + esc(e.error) : ""}${e.receipt?.requestId ? ` · receipt ${esc(e.receipt.requestId)} (${esc(e.receipt.outcome)}, args #${esc(e.receipt.argsDigest)})` : ""}`;
    case "consent": return `<b>consent</b> ${esc(e.origin)}: ${esc(e.decision)}`;
    case "confirmation": return `<b>confirmation</b> ${esc(e.action)} ${esc(e.requestId)}: ${esc(e.decision)}`;
    case "sly_boundary": return `<b>private context ${e.direction === "to_peer" ? "→" : "←"} ${esc(e.network)}</b> passed [${esc(e.passed.join(", "))}] withheld [${esc(e.withheld.join(", "))}]`;
    case "note": return `<b>note</b> ${esc(e.message)}`;
    case "budget": return `<b>limit</b> ${esc(e.message)}`;
    case "error": return `<b>stopped</b> ${esc(e.message)}`;
    case "request_end": return `<b>done</b> in ${e.ms} ms · ${e.invocations} agent runs · ${e.remote} remote contacts`;
    default: return null;
  }
}

export class AgentifyPanel extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    this.handlers = {};
    this.events = 0;
  }

  /** @param {{brand:string, samples:string[], intro:string, settings:object, details:object, fields:object[]}} cfg */
  setup(cfg, handlers) {
    this.cfg = cfg;
    this.handlers = handlers;
    const r = this.root;
    r.innerHTML = `<style>${CSS}</style>
      <button class="launcher" part="launcher" aria-label="Open the site assistant">✦ ${esc(cfg.launcherLabel || "Ask our agents")}</button>
      <div class="drawer" role="complementary" aria-label="${esc(cfg.brand)}">
        <header><div class="brand">${esc(cfg.brand)}</div><button class="x" aria-label="Close">×</button>
          <div class="badge"><span class="dot"></span><span class="router"></span></div></header>
        <nav role="tablist">
          <button role="tab" data-tab="chat" aria-selected="true">Chat</button>
          <button role="tab" data-tab="trace" aria-selected="false">Activity<span class="count">0</span></button>
          <button role="tab" data-tab="details" aria-selected="false">Your details</button>
          <button role="tab" data-tab="settings" aria-selected="false">Model</button>
        </nav>
        <section data-pane="chat" class="on"><p class="intro">${esc(cfg.intro)}</p><div class="chips"></div><div class="log" aria-live="polite"></div></section>
        <section data-pane="trace"><p class="intro">Everything the runtime did: validation, agents, tool calls, consent, confirmations, private-context boundaries and receipts. Keys are never logged.</p><div class="trace"></div></section>
        <section data-pane="details"></section>
        <section data-pane="settings"></section>
        <form class="ask"><textarea rows="1" data-agent-check="input" placeholder="Ask about prints, prices, slots…" aria-label="Message"></textarea><button type="submit" data-agent-check="send">Send</button></form>
      </div>`;
    this.$ = (s) => r.querySelector(s);
    this.drawer = this.$(".drawer");
    this.log = this.$(".log");
    this.$(".launcher").addEventListener("click", () => this.open());
    this.$(".x").addEventListener("click", () => this.close());
    r.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => this.tab(b.dataset.tab)));
    const chips = this.$(".chips");
    for (const q of cfg.samples || []) {
      const c = document.createElement("button");
      c.className = "chip";
      c.textContent = q;
      c.addEventListener("click", () => this.submit(q));
      chips.appendChild(c);
    }
    const form = this.$("form.ask");
    const ta = form.querySelector("textarea");
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (this.busy) return this.handlers.stop?.();
      const text = ta.value.trim();
      if (text) { ta.value = ""; this.submit(text); }
    });
    this.renderDetails();
    this.renderSettings();
    if (this.hasAttribute("open")) this.open();
  }

  open() { this.drawer.classList.add("open"); this.$(".launcher").hidden = true; this.dispatchEvent(new CustomEvent("agentify-toggle", { detail: { open: true }, bubbles: true })); setTimeout(() => this.$("textarea")?.focus(), 50); }
  close() { this.drawer.classList.remove("open"); this.$(".launcher").hidden = false; this.dispatchEvent(new CustomEvent("agentify-toggle", { detail: { open: false }, bubbles: true })); }
  tab(name) {
    this.root.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    this.root.querySelectorAll("section").forEach((s) => s.classList.toggle("on", s.dataset.pane === name));
    if (name === "trace") { const t = this.$('section[data-pane="trace"]'); t.scrollTop = t.scrollHeight; }
    this.$("form.ask").style.display = name === "chat" ? "" : "none";
  }

  setRouter(desc) {
    this.$(".router").textContent = `${desc.label} · ${desc.model}`;
    this.$(".dot").classList.toggle("byok", desc.kind !== "demo");
  }

  setBusy(busy) {
    this.busy = busy;
    const b = this.$("form.ask button");
    b.textContent = busy ? "Stop" : "Send";
    b.classList.toggle("stop", busy);
  }

  scroll() { const pane = this.$('section[data-pane="chat"]'); pane.scrollTop = pane.scrollHeight; }

  add(cls, html) {
    const el = document.createElement("div");
    el.className = cls;
    el.innerHTML = html;
    this.log.appendChild(el);
    this.scroll();
    return el;
  }

  async submit(text) {
    if (this.busy) return;
    this.open();
    this.tab("chat");
    this.add("msg user", esc(text));
    const status = this.add("status", `<span class="spin"></span><span>Agents are working…</span>`);
    const bubble = this.add("msg agent", "");
    bubble.hidden = true;
    let streamed = "";
    this.onToken = (t) => { streamed += t; bubble.hidden = false; bubble.innerHTML = renderMarkdown(streamed); this.scroll(); };
    this.onActivity = (label) => { status.lastChild.textContent = label; };
    this.setBusy(true);
    try {
      const out = await this.handlers.ask(text);
      if (out.ok) {
        bubble.hidden = false;
        bubble.innerHTML = renderMarkdown(out.answer || streamed || "(no answer)");
      } else {
        bubble.remove();
        this.add("msg err", `<strong>Stopped.</strong> ${esc(out.error)}`);
      }
    } finally {
      status.remove();
      this.onToken = null;
      this.setBusy(false);
      this.log.appendChild(bubble.isConnected ? bubble : document.createTextNode(""));
      this.scroll();
    }
  }

  token(t) { this.onToken?.(t); }

  trace(e) {
    const html = describeEvent(e);
    if (e.type === "agent_start") this.onActivity?.(`${e.agent.replace(/_/g, " ")} is working${e.peer ? ` (partner site ${e.origin})` : ""}…`);
    if (e.type === "tool_call" && e.kind?.startsWith("website")) this.onActivity?.(`Using ${e.tool.replace(/^website_/, "").replace(/_/g, " ")}…`);
    if (!html) return;
    const el = document.createElement("div");
    el.className = `ev ${e.type}`;
    el.innerHTML = `<span style="color:var(--a-muted)">${new Date(e.at).toLocaleTimeString("en-GB")}</span> ${html}`;
    this.$(".trace").appendChild(el);
    const pane = this.$('section[data-pane="trace"]');
    pane.scrollTop = pane.scrollHeight;
    this.$("nav .count").textContent = String(++this.events);
  }

  /** Consent card for third-party contact. Resolves "allow" | "always" | "decline". */
  consent(info) {
    this.open();
    this.tab("chat");
    const kind = { peer: "Load a partner's agents", fetch: "Read another site's public files", "mcp-discover": "Discover MCP tools", mcp: "Call an MCP tool", redirect: "Follow a redirect" }[info.kind] || "Contact another site";
    const card = this.add("card consent", `
      <h4>${esc(kind)}?</h4>
      <dl class="kv"><dt>Destination</dt><dd><strong>${esc(info.origin)}</strong></dd>
      <dt>Purpose</dt><dd>${esc(info.purpose)}</dd>
      ${info.requestText ? `<dt>Request</dt><dd>${esc(info.requestText)}</dd>` : ""}
      ${info.slyFields ? `<dt>Private fields sent</dt><dd>${esc(info.slyFields.join(", ") || "none")}${info.withheld?.length ? ` (withheld: ${esc(info.withheld.join(", "))})` : ""}</dd>` : ""}
      ${info.kind === "peer" ? `<dt>Your model key</dt><dd>never sent to this site</dd>` : ""}</dl>
      <div class="row"><button class="btn primary" data-v="allow">Allow once</button><button class="btn" data-v="always">Allow this site for this session</button><button class="btn ghost" data-v="decline">Decline</button></div>`);
    return this.waitFor(card, { allow: "Allowed once", always: "Allowed for this session", decline: "Declined: nothing was sent" });
  }

  /** Confirmation card for writes. Resolves true/false. */
  async confirm(p) {
    this.open();
    this.tab("chat");
    const rows = Object.entries(p.args).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</dd>`).join("");
    const irreversible = p.effect === "irreversible";
    const card = this.add("card confirm", `
      <h4>${irreversible ? "Confirm" : "Allow"}: ${esc(p.action.replace(/_/g, " "))}</h4>
      <div style="font-size:12.5px;color:var(--a-muted)">${esc(p.description)}</div>
      <dl class="kv"><dt>Runs on</dt><dd>${esc(p.origin)} (this site)</dd>${rows}<dt>Request id</dt><dd>${esc(p.requestId)} · args #${esc(p.argsDigest)}</dd></dl>
      <div class="row"><button class="btn primary" data-v="yes">${irreversible ? "Confirm" : "Allow"}</button>${irreversible ? "" : `<button class="btn" data-v="always">Allow form changes this session</button>`}<button class="btn ghost" data-v="no">Decline</button></div>`);
    const v = await this.waitFor(card, { yes: "Approved", always: "Approved; form changes allowed for this session", no: "Declined: nothing changed" });
    if (v === "always") this.handlers.rememberWrites?.();
    return v === "yes" || v === "always";
  }

  waitFor(card, labels) {
    return new Promise((resolve) => {
      card.querySelectorAll("button[data-v]").forEach((b) => b.addEventListener("click", () => {
        card.querySelector(".row").remove();
        card.classList.add("done");
        const v = document.createElement("div");
        v.className = "verdict";
        v.textContent = labels[b.dataset.v];
        card.appendChild(v);
        resolve(b.dataset.v);
      }, { once: true }));
      card.querySelector("button.primary")?.focus();
    });
  }

  renderDetails() {
    const pane = this.$('section[data-pane="details"]');
    const d = this.cfg.details || {};
    pane.innerHTML = `<p class="intro">Private context (<code>sly_data</code>). These values are never put in a model prompt. Only this site's booking and request code reads them, and a partner network gets only fields the published network explicitly allows.</p>
      ${(this.cfg.fields || []).map((f) => `<label for="f_${f.key}">${esc(f.label)}</label><input id="f_${f.key}" data-key="${f.key}" type="${f.type || "text"}" autocomplete="${f.autocomplete || "off"}" value="${esc(d[f.key] || "")}" placeholder="${esc(f.placeholder || "")}">`).join("")}
      <label class="check"><input type="checkbox" class="remember" ${d.__remember ? "checked" : ""}> Remember on this device</label>
      <div class="row" style="display:flex;gap:8px;margin-top:10px"><button class="btn primary save" data-agent-check="key-save">Save</button><button class="btn ghost clear">Clear</button></div><div class="saved"></div>`;
    const collect = () => Object.fromEntries([...pane.querySelectorAll("input[data-key]")].map((i) => [i.dataset.key, i.value.trim()]));
    pane.querySelector(".save").addEventListener("click", () => { this.handlers.saveDetails(collect(), pane.querySelector(".remember").checked); pane.querySelector(".saved").textContent = "Saved. Agents still can't see these values."; });
    pane.querySelector(".clear").addEventListener("click", () => { pane.querySelectorAll("input[data-key]").forEach((i) => (i.value = "")); this.handlers.saveDetails({}, false); pane.querySelector(".saved").textContent = "Cleared."; });
  }

  renderSettings() {
    const pane = this.$('section[data-pane="settings"]');
    const s = this.cfg.settings || {};
    pane.innerHTML = `<p class="intro">Choose who runs the agents. The agent network stays the same; only inference changes.</p>
      <div class="seg" role="group"><button data-mode="demo">Demo (no key)</button><button data-mode="byok">Your model (BYOK)</button></div>
      <div class="demo-note note">Demo mode uses a scripted, deterministic stand-in for an LLM that runs in your browser. It calls the same tools through the same runtime, so validation, consent, confirmations and receipts are all real.</div>
      <div class="byok">
        <label for="preset">Router</label><select id="preset">${ROUTER_PRESETS.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}<option value="custom">Custom OpenAI-compatible URL</option></select>
        <label for="base">Base URL</label><input id="base" placeholder="https://openrouter.ai/api/v1" value="${esc(s.baseUrl || "")}">
        <label for="model">Model</label><input id="model" value="${esc(s.model || "")}">
        <label for="key">API key</label><input id="key" data-agent-check="key" type="password" autocomplete="off" value="${esc(s.apiKey || "")}" placeholder="sk-…">
        <div class="note">Your key stays in this browser (localStorage for this site only). It is sent only to the router above, never to this site's host, partner sites, prompts or the activity log. Anyone who can run scripts on this page could read it, so use a key with a spending limit.</div>
      </div>
      <div class="row" style="display:flex;gap:8px;margin-top:10px"><button class="btn primary save">Save</button><button class="btn ghost del">Delete stored profile</button></div><div class="saved"></div>
      <div class="note">Remembered site approvals: <button class="btn ghost reset" style="padding:2px 8px">Forget</button></div>`;
    let mode = s.mode === "byok" ? "byok" : "demo";
    const paint = () => {
      pane.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
      pane.querySelector(".byok").style.display = mode === "byok" ? "" : "none";
      pane.querySelector(".demo-note").style.display = mode === "demo" ? "" : "none";
    };
    pane.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; paint(); }));
    pane.querySelector("#key").addEventListener("input", (e) => { if (e.target.value.trim()) { mode = "byok"; paint(); } });
    const preset = pane.querySelector("#preset");
    const match = ROUTER_PRESETS.find((p) => p.baseUrl === s.baseUrl);
    preset.value = match ? match.id : s.baseUrl ? "custom" : "openrouter";
    if (!s.baseUrl) { pane.querySelector("#base").value = ROUTER_PRESETS[0].baseUrl; pane.querySelector("#model").value = ROUTER_PRESETS[0].model; }
    preset.addEventListener("change", () => {
      const p = ROUTER_PRESETS.find((x) => x.id === preset.value);
      if (p) { pane.querySelector("#base").value = p.baseUrl; pane.querySelector("#model").value = p.model; }
    });
    pane.querySelector(".save").addEventListener("click", () => {
      const msg = this.handlers.saveSettings({ mode, baseUrl: pane.querySelector("#base").value.trim(), model: pane.querySelector("#model").value.trim(), apiKey: pane.querySelector("#key").value.trim() });
      pane.querySelector(".saved").textContent = msg || "Saved.";
    });
    pane.querySelector(".del").addEventListener("click", () => {
      this.handlers.deleteSettings();
      pane.querySelector("#key").value = "";
      mode = "demo"; paint();
      pane.querySelector(".saved").textContent = "Stored profile deleted. Back to Demo mode.";
    });
    pane.querySelector(".reset").addEventListener("click", () => { this.handlers.resetApprovals(); pane.querySelector(".saved").textContent = "Site approvals forgotten."; });
    paint();
  }
}

if (typeof customElements !== "undefined" && !customElements.get("agentify-panel")) customElements.define("agentify-panel", AgentifyPanel);
