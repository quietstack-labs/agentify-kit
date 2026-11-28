// Classifies the entries of an agent's `tools` list and parses peer-network URLs,
// following the Neuro SAN HOCON reference and MVP Profile 0.3 section 3.2.

const NAME_RE = /^[A-Za-z0-9]+([-_][A-Za-z0-9]+)*$/;

export function isValidAgentName(name) {
  return typeof name === "string" && NAME_RE.test(name);
}

function parseHttpUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.host || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

/** MCP canonical server URL: http(s), a host, no fragment, and "mcp" as a host label or path segment. */
export function isMcpUrl(value) {
  const url = parseHttpUrl(value);
  if (!url || url.hash || value.includes("#")) return false;
  if (url.hostname.split(".").includes("mcp")) return true;
  return url.pathname.split("/").includes("mcp");
}

/**
 * Classify one tools entry.
 * @returns {{kind:"agent"|"remote"|"mcp"|"link"|"invalid", ref:any, reason?:string}}
 *   agent  - another agent in the same network
 *   remote - a peer agent-network URL (base + final path component = network name)
 *   mcp    - an MCP server (URL string or {url, tools} descriptor)
 *   link   - a symbolic name resolved through links.json
 */
export function classifyRef(ref, agentNames) {
  if (ref && typeof ref === "object" && !Array.isArray(ref)) {
    if (typeof ref.url === "string" && parseHttpUrl(ref.url) && !ref.url.includes("#")) {
      if (ref.tools !== undefined && !(Array.isArray(ref.tools) && ref.tools.every((t) => typeof t === "string"))) {
        return { kind: "invalid", ref, reason: "MCP descriptor 'tools' must be a list of tool names" };
      }
      return { kind: "mcp", ref };
    }
    return { kind: "invalid", ref, reason: "object tool references must be MCP descriptors with an http(s) url" };
  }
  if (typeof ref !== "string" || !ref) return { kind: "invalid", ref, reason: "tool reference must be a string or an MCP descriptor" };
  if (agentNames.has(ref)) return { kind: "agent", ref };
  if (/^https?:\/\//i.test(ref)) {
    if (isMcpUrl(ref)) return { kind: "mcp", ref };
    const parsed = parsePeerUrl(ref);
    if (!parsed) return { kind: "invalid", ref, reason: "peer-network URL must end with the network name" };
    return { kind: "remote", ref };
  }
  if (ref.startsWith("/") && isValidAgentName(ref.slice(1))) return { kind: "link", ref: ref.slice(1) };
  if (isValidAgentName(ref)) return { kind: "link", ref };
  return { kind: "invalid", ref, reason: `"${ref}" is not an agent name, URL or MCP descriptor` };
}

/**
 * Split a peer-network URL into its site base and requested network name.
 * https://peer.example/agents/transit -> base https://peer.example/agents/, name transit
 */
export function parsePeerUrl(value) {
  const url = parseHttpUrl(value);
  if (!url || url.hash || url.search) return null;
  const parts = url.pathname.split("/");
  const name = parts.pop();
  if (!isValidAgentName(name)) return null;
  const base = new URL(parts.join("/") + "/", url.origin);
  return {
    url: url.href,
    origin: url.origin,
    base: base.href,
    name,
    manifestUrl: new URL("agent-manifest.json", base).href,
  };
}

/** True when a URL may be used outside local development (HTTPS, or loopback HTTP). */
export function isAllowedScheme(value) {
  const url = parseHttpUrl(value);
  if (!url) return false;
  if (url.protocol === "https:") return true;
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}
