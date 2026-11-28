// Demo router: a deterministic, scripted stand-in for an LLM. No network, no key.
// It speaks the same interface as a real router (tool calls in, tool calls or text out),
// so the runtime, validation, consent, confirmation and sly_data rules all run for real.
// Sites give it "playbooks" per agent name; unknown agents get a generic fallback.

function lastUserIndex(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return i;
  return -1;
}

/** Reconstruct this invocation's state from the message list. */
export function readState(messages, tools, meta) {
  const ui = lastUserIndex(messages);
  const text = ui >= 0 ? String(messages[ui].content || "") : "";
  const calls = [];
  const byId = new Map();
  for (let i = ui + 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === "assistant") for (const c of m.toolCalls || []) { const entry = { name: c.name, args: c.args, status: null, result: null, error: null }; byId.set(c.id, entry); calls.push(entry); }
    if (m.role === "tool") {
      const entry = byId.get(m.toolCallId);
      if (!entry) continue;
      try {
        const parsed = JSON.parse(m.content);
        entry.status = parsed.status;
        entry.result = parsed.result;
        entry.error = parsed.error || null;
      } catch { entry.status = "error"; entry.error = "unreadable result"; }
    }
  }
  const system = messages[0]?.role === "system" ? String(messages[0].content || "") : "";
  return {
    text, lower: text.toLowerCase(), system, calls, meta,
    tools: new Set((tools || []).map((t) => t.name)),
    toolList: tools || [],
    step: meta?.step || 0,
    called: (name) => calls.find((c) => c.name === name),
  };
}

function words(s) {
  return new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
}

/** Generic behaviour for agents without a playbook (for example a peer network in demo mode). */
export function genericPlaybook(st) {
  if (st.step === 0) {
    const want = words(st.text);
    let best = null;
    let bestScore = 0;
    for (const t of st.toolList) {
      const required = t.parameters?.required || [];
      const score = [...words(`${t.name} ${t.description}`)].filter((w) => want.has(w)).length;
      const callable = required.length === 0 || (required.length === 1 && required[0] === "request");
      if (callable && score > bestScore) { best = t; bestScore = score; }
    }
    if (!best) best = st.toolList.find((t) => /state|info|policies|about/.test(t.name) && !(t.parameters?.required || []).length);
    if (best) {
      const args = (best.parameters?.required || []).includes("request") ? { request: st.text } : {};
      return { calls: [{ name: best.name, args }] };
    }
  }
  const parts = [];
  for (const c of st.calls) {
    if (c.status === "succeeded" && typeof c.result?.answer === "string") parts.push(c.result.answer);
    else if (c.status === "succeeded") parts.push(`From ${c.name}: ${JSON.stringify(c.result).slice(0, 600)}`);
    else if (c.status === "cancelled") parts.push(`${c.name} was not used: the visitor declined.`);
    else parts.push(`${c.name} was unavailable: ${c.error || c.status}.`);
  }
  if (!parts.length) {
    const who = st.meta?.isPeer ? `the ${st.meta.network} network from ${st.meta.origin}` : st.meta?.agent;
    parts.push(`Demo mode: ${who} is loaded and validated, but its instructions need a real model to follow. ${st.meta?.description || ""} Connect a model in Settings to run it fully.`);
  }
  return { text: parts.join("\n\n") };
}

// A short pause that still progresses when the browser throttles timers (background or
// headless tabs): whichever of a timer or a MessageChannel poll notices first wins.
function pause(ms) {
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    setTimeout(finish, ms);
    if (typeof MessageChannel === "undefined") return;
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { if (done) return ch.port1.close(); if (Date.now() >= end) { ch.port1.close(); finish(); } else ch.port2.postMessage(0); };
    ch.port2.postMessage(0);
  });
}

export class DemoRouter {
  /**
   * @param {{playbooks?:Object<string,Function>, tokenDelayMs?:number}} [o]
   * A playbook is (state) => {calls:[{name,args}]} | {text}
   */
  constructor({ playbooks = {}, tokenDelayMs = 40 } = {}) {
    this.playbooks = playbooks;
    this.tokenDelayMs = tokenDelayMs;
    this.counter = 0;
  }

  describe() {
    return { kind: "demo", label: "Demo model (scripted, no LLM)", baseUrl: "in-browser", model: "agentify-demo-1", keyStored: false };
  }

  async complete({ messages, tools, signal, onToken, meta }) {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("aborted");
    const st = readState(messages, tools, meta);
    const play = this.playbooks[meta?.agent] || genericPlaybook;
    let out;
    try {
      out = play(st) || genericPlaybook(st);
    } catch (err) {
      out = { text: `Demo model could not plan this request: ${err.message}` };
    }
    if (out.calls?.length) {
      const known = out.calls.filter((c) => st.tools.has(c.name));
      if (known.length) {
        return { content: "", toolCalls: known.map((c) => ({ id: `demo_${++this.counter}`, name: c.name, args: c.args || {} })) };
      }
      out = genericPlaybook({ ...st, step: 1 });
    }
    const text = out.text || "";
    if (onToken) {
      // Stream line by line (Markdown tables stay intact) in at most ~12 chunks.
      const lines = text.split(/(?<=\n)/);
      const per = Math.max(1, Math.ceil(lines.length / 12));
      const chunks = [];
      for (let i = 0; i < lines.length; i += per) chunks.push(lines.slice(i, i + per).join(""));
      for (const chunk of chunks) {
        if (signal?.aborted) break;
        onToken(chunk);
        if (this.tokenDelayMs) await pause(this.tokenDelayMs);
      }
    }
    return { content: text, toolCalls: [] };
  }
}
