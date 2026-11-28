// Inspect another agentic website: find its agent-manifest.json, validate every
// published network against MVP Profile 0.3 and summarise what its agents can do.
// Works with any JSON loader, so the browser (consented, CORS) and Node (CLI) share it.

import { validateManifest, validateNetwork, validateLinks } from "./validate.js";
import { classifyRef, parsePeerUrl } from "./refs.js";

/** Candidate manifest URLs for a site URL, network URL or manifest URL. */
export function manifestCandidates(input) {
  const url = new URL(input);
  url.hash = "";
  url.search = "";
  const out = [];
  if (url.pathname.endsWith("/agent-manifest.json")) return [url.href];
  if (url.pathname.endsWith(".json")) out.push(new URL("agent-manifest.json", url).href);
  else if (url.pathname.endsWith("/")) out.push(new URL("agent-manifest.json", url).href);
  else {
    const peer = parsePeerUrl(url.href);
    if (peer) out.push(peer.manifestUrl);
    out.push(new URL("agent-manifest.json", url.href + "/").href);
  }
  return [...new Set(out)];
}

function check(list, id, label, status, detail = "") {
  list.push({ id, label, status, detail });
}

function describeAgent(agent, names) {
  const calls = { agents: [], peers: [], mcp: [], links: [] };
  for (const ref of agent.tools || []) {
    const c = classifyRef(ref, names);
    if (c.kind === "agent") calls.agents.push(c.ref);
    else if (c.kind === "remote") calls.peers.push(c.ref);
    else if (c.kind === "mcp") calls.mcp.push(typeof ref === "string" ? ref : ref.url);
    else if (c.kind === "link") calls.links.push(c.ref);
  }
  return {
    name: agent.name,
    description: agent.function?.description || agent.description || "",
    calls,
    allowsDownstream: agent.allow?.to_downstream?.sly_data ?? null,
  };
}

/**
 * @param {string} input  site, network or manifest URL
 * @param {(url:string, opts?:object)=>Promise<any>} loadJson  resolves parsed JSON, null on 404, throws otherwise
 */
export async function inspectSite(input, loadJson) {
  const checks = [];
  const report = { input, checks, networks: [], ok: false };
  let manifest = null;
  let manifestUrl = null;
  let lastError = "";
  for (const candidate of manifestCandidates(input)) {
    try {
      const m = await loadJson(candidate, { optional: true });
      if (m) { manifest = m; manifestUrl = candidate; break; }
      lastError = `${candidate} was not found`;
    } catch (err) {
      lastError = `${candidate}: ${err.message}`;
    }
  }
  if (!manifest) {
    check(checks, "manifest", "agent-manifest.json is publicly readable", "fail",
      `${lastError}. If the file exists, the host may not send CORS headers, so browser peers cannot read it.`);
    report.score = 0;
    return report;
  }
  report.manifestUrl = manifestUrl;
  const base = new URL("./", manifestUrl).href;
  report.base = base;
  check(checks, "manifest", "agent-manifest.json is publicly readable", "pass", manifestUrl);
  check(checks, "https", "Served over HTTPS", manifestUrl.startsWith("https://") ? "pass" : "warn", new URL(manifestUrl).origin);

  const mv = validateManifest(manifest);
  check(checks, "manifest_valid", "Manifest has networks, router and peer policy", mv.ok ? "pass" : "fail", mv.ok ? mv.warnings.join("; ") : mv.errors.join("; "));
  report.brand = manifest.brand || "";
  report.router = manifest.llm_router ? {
    baseUrl: manifest.llm_router.base_url || "", mock: manifest.llm_router.mock === true,
    byok: !!(manifest.llm_router.byok_router || manifest.deployment?.direct_byok),
  } : null;
  report.peerPolicy = manifest.peer_policy || null;
  report.allowedPeers = manifest.allowed_peers || [];
  report.actions = manifest.actions ? { tools: manifest.actions.agentTools || [], bridge: manifest.actions.bridge || null } : null;

  let links = null;
  try {
    links = await loadJson(new URL("links.json", base).href, { optional: true });
  } catch { links = null; }
  if (links) {
    const lv = validateLinks(links);
    check(checks, "links", "links.json peer-link map", lv.ok ? "pass" : "fail", lv.ok ? "" : lv.errors.join("; "));
  } else {
    check(checks, "links", "links.json peer-link map", "warn", "No links.json; named peer references cannot be resolved.");
  }

  for (const entry of Array.isArray(manifest.networks) ? manifest.networks : []) {
    const item = { name: entry.name, front: entry.front_man, description: entry.description || "", url: new URL(entry.name, base).href, sampleQueries: entry.sample_queries || [] };
    report.networks.push(item);
    let def;
    try {
      def = await loadJson(new URL(entry.hocon, base).href);
    } catch (err) {
      item.valid = false;
      item.errors = [`could not fetch ${entry.hocon}: ${err.message}`];
      check(checks, `net_${entry.name}`, `Network "${entry.name}" definition is readable`, "fail", item.errors[0]);
      continue;
    }
    const v = validateNetwork(def, { links: links?.networks?.[entry.name] || {}, supportsCodedTools: true });
    const coded = Array.isArray(def.tools) && def.tools.some((a) => a && (a.class || a.toolbox));
    if (coded) check(checks, `coded_${entry.name}`, `Network "${entry.name}" is pure data`, "warn", "Uses coded tools (optional in MVP 0.3); a data-only runtime cannot run them.");
    const frontOk = v.ok && v.frontAgent === entry.front_man;
    item.valid = v.ok && frontOk;
    item.errors = [...v.errors, ...(v.ok && !frontOk ? [`front_man "${entry.front_man}" is not the first agent "${v.frontAgent}"`] : [])];
    item.description ||= def.metadata?.description || "";
    item.sampleQueries = item.sampleQueries.length ? item.sampleQueries : def.metadata?.sample_queries || [];
    if (Array.isArray(def.tools)) {
      const names = new Set(def.tools.map((a) => a?.name));
      item.agents = def.tools.filter((a) => a && typeof a === "object").map((a) => describeAgent(a, names));
      item.peers = [...new Set(item.agents.flatMap((a) => a.calls.peers))];
      item.mcp = [...new Set(item.agents.flatMap((a) => a.calls.mcp))];
    }
    check(checks, `net_${entry.name}`, `Network "${entry.name}" conforms (Neuro SAN data model)`, item.valid ? "pass" : "fail",
      item.valid ? `${item.agents.length} agents, front agent ${v.frontAgent}` : item.errors.join("; "));
  }

  const passes = checks.filter((c) => c.status === "pass").length;
  report.score = Math.round((passes / checks.length) * 100);
  report.ok = !checks.some((c) => c.status === "fail");
  report.callableBy = report.networks.filter((n) => n.valid).map((n) => n.url);
  return report;
}

/** Plain-text summary for agents and the CLI. */
export function summarizeReport(r) {
  const lines = [];
  lines.push(`${r.brand || r.base || r.input}: ${r.ok ? "conforms" : "does not fully conform"} (score ${r.score}/100).`);
  for (const c of r.checks) lines.push(`[${c.status.toUpperCase()}] ${c.label}${c.detail ? ` - ${c.detail}` : ""}`);
  for (const n of r.networks) {
    lines.push(`Network ${n.name} (${n.valid ? "valid" : "invalid"}): ${n.description}`);
    for (const a of n.agents || []) lines.push(`  - ${a.name}: ${a.description}`);
    if (n.peers?.length) lines.push(`  calls peers: ${n.peers.join(", ")}`);
    if (n.mcp?.length) lines.push(`  uses MCP: ${n.mcp.join(", ")}`);
  }
  if (r.actions) lines.push(`Site actions: ${r.actions.tools.join(", ") || "none listed"}${r.actions.bridge ? " (bridge for partners)" : ""}`);
  return lines.join("\n");
}
