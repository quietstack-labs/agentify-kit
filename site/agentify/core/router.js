// LLM routers. A router turns {messages, tools} into either text or tool calls.
// Interface: complete({messages, tools, signal, onToken, meta}) -> {content, toolCalls:[{id,name,args}]}
// describe() -> public, secret-free description for traces and the UI.

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i;

export const ROUTER_PRESETS = [
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { id: "otari", label: "Mozilla Otari", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b" },
];

export class RouterSetupError extends Error {}

/** OpenAI-compatible chat completions router with streaming and tool calls (BYOK). */
export class OpenAICompatibleRouter {
  constructor({ baseUrl, model, apiKey = "", fetch: fetchImpl = globalThis.fetch, temperature = 0.2 }) {
    this.baseUrl = String(baseUrl || "").replace(/\/+$/, "");
    this.model = model;
    this.temperature = temperature;
    this.fetch = (...args) => fetchImpl(...args); // plain call: a browser fetch throws "Illegal invocation" when called as a method
    // The key lives only in this closure; it is never placed on a public property.
    const key = String(apiKey || "");
    this.authHeader = () => (key ? { authorization: `Bearer ${key}` } : {});
    this.hasKey = () => key.length > 0;
  }

  describe() {
    return { kind: "byok", label: "Your router", baseUrl: this.baseUrl, model: this.model, keyStored: this.hasKey() };
  }

  async complete({ messages, tools, signal, onToken }) {
    if (!/^https?:\/\//.test(this.baseUrl + "/")) throw new RouterSetupError("Set a router base URL in Settings.");
    if (!this.hasKey() && !LOOPBACK.test(this.baseUrl + "/")) {
      throw new RouterSetupError("This router needs an API key. Add one in Settings, or switch back to Demo mode.");
    }
    if (!this.model) throw new RouterSetupError("Choose a model in Settings.");
    const body = {
      model: this.model,
      messages: messages.map(toWire),
      temperature: this.temperature,
      stream: true,
    };
    if (tools?.length) {
      body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
      body.tool_choice = "auto";
    }
    const res = await this.fetch(this.baseUrl + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", ...this.authHeader() },
      body: JSON.stringify(body),
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
      if (res.status === 401 || res.status === 403) throw new RouterSetupError(`The router rejected the key (HTTP ${res.status}). Check it in Settings.`);
      throw new Error(`Router error HTTP ${res.status}${detail ? ": " + detail : ""}`);
    }
    const type = res.headers.get("content-type") || "";
    if (!type.includes("text/event-stream") || !res.body) {
      const json = await res.json();
      return fromChoice(json.choices?.[0]?.message || {}, onToken);
    }
    return readStream(res.body, onToken);
  }
}

function toWire(m) {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  if (m.role === "assistant" && m.toolCalls?.length) {
    return {
      role: "assistant",
      content: m.content || null,
      tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })),
    };
  }
  return { role: m.role, content: m.content };
}

function parseArgs(text) {
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { __unparsable: text }; }
}

function fromChoice(msg, onToken) {
  if (msg.content && onToken) onToken(msg.content);
  return {
    content: msg.content || "",
    toolCalls: (msg.tool_calls || []).map((c, i) => ({ id: c.id || `call_${i}`, name: c.function?.name, args: parseArgs(c.function?.arguments) })),
  };
}

async function readStream(body, onToken) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  const calls = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      let chunk;
      try { chunk = JSON.parse(data); } catch { continue; }
      const delta = chunk.choices?.[0]?.delta || {};
      if (delta.content) {
        content += delta.content;
        onToken?.(delta.content);
      }
      for (const tc of delta.tool_calls || []) {
        const i = tc.index ?? calls.length;
        calls[i] ||= { id: tc.id || `call_${i}`, name: "", argText: "" };
        if (tc.id) calls[i].id = tc.id;
        if (tc.function?.name) calls[i].name += tc.function.name;
        if (tc.function?.arguments) calls[i].argText += tc.function.arguments;
      }
    }
  }
  return { content, toolCalls: calls.filter(Boolean).map((c) => ({ id: c.id, name: c.name, args: parseArgs(c.argText) })) };
}
