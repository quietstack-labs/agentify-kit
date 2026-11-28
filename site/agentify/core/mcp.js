// Minimal MCP client over Streamable HTTP (JSON-RPC 2.0). Browser and Node.
// The runtime asks the visitor before discovery and before each third-party call.

const PROTOCOL_VERSION = "2025-06-18";

async function parseResponse(res) {
  const type = res.headers.get("content-type") || "";
  const text = await res.text();
  if (type.includes("text/event-stream")) {
    // Take the last JSON-RPC message carried in a data: line.
    let last = null;
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        try { last = JSON.parse(line.slice(5).trim()); } catch { /* skip keep-alives */ }
      }
    }
    return last;
  }
  return text ? JSON.parse(text) : null;
}

export class McpClient {
  /**
   * @param {string} url  server endpoint
   * @param {{fetch?:Function, allowTools?:string[], timeoutMs?:number}} options
   */
  constructor(url, { fetch: fetchImpl = globalThis.fetch, allowTools, timeoutMs = 15000 } = {}) {
    this.url = url;
    this.fetch = fetchImpl;
    this.allowTools = Array.isArray(allowTools) ? new Set(allowTools) : null;
    this.timeoutMs = timeoutMs;
    this.sessionId = null;
    this.nextId = 1;
    this.ready = null;
  }

  async rpc(method, params, { notify = false, signal } = {}) {
    const body = { jsonrpc: "2.0", method, ...(params ? { params } : {}) };
    if (!notify) body.id = this.nextId++;
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    if (this.sessionId) headers["mcp-session-id"] = this.sessionId;
    if (this.ready && method !== "initialize") headers["mcp-protocol-version"] = PROTOCOL_VERSION;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    signal?.addEventListener?.("abort", () => ctrl.abort(), { once: true });
    try {
      const res = await this.fetch(this.url, {
        method: "POST", headers, body: JSON.stringify(body), signal: ctrl.signal,
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
      });
      const sid = res.headers.get("mcp-session-id");
      if (sid) this.sessionId = sid;
      if (notify) return null;
      if (!res.ok) throw new Error(`MCP server answered HTTP ${res.status}`);
      const msg = await parseResponse(res);
      if (!msg) throw new Error("MCP server sent an empty response");
      if (msg.error) throw new Error(`MCP error ${msg.error.code}: ${msg.error.message}`);
      return msg.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async init(signal) {
    if (!this.ready) {
      this.ready = (async () => {
        const result = await this.rpc("initialize", {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "agentify-kit", version: "1.0.0" },
        }, { signal });
        await this.rpc("notifications/initialized", null, { notify: true, signal });
        return result;
      })();
      this.ready.catch(() => { this.ready = null; });
    }
    return this.ready;
  }

  /** List tools, filtered by the descriptor's allow list. */
  async listTools(signal) {
    await this.init(signal);
    const result = await this.rpc("tools/list", {}, { signal });
    const tools = Array.isArray(result?.tools) ? result.tools : [];
    return tools.filter((t) => t && typeof t.name === "string" && (!this.allowTools || this.allowTools.has(t.name)));
  }

  async callTool(name, args, signal) {
    if (this.allowTools && !this.allowTools.has(name)) throw new Error(`MCP tool ${name} is not allowed by this network`);
    await this.init(signal);
    const result = await this.rpc("tools/call", { name, arguments: args || {} }, { signal });
    const text = (result?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    return { isError: !!result?.isError, text, structured: result?.structuredContent ?? null };
  }
}
