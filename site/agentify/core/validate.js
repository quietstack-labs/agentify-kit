// Conformance checks for the public artifacts of MVP Profile 0.3:
// the resolved network definition, agent-manifest.json and links.json.
// Used by the browser runtime (before any model call), the node tests and the CLI.

import { classifyRef, isValidAgentName, isAllowedScheme } from "./refs.js";

const RESERVED_EXECUTABLE_KEYS = ["class", "toolbox", "command"];
const LIMIT_KEYS = ["max_steps", "max_iterations", "max_execution_seconds", "max_message_history", "max_attempts", "request_timeout_seconds"];

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function findUnresolved(value, path, out) {
  if (typeof value === "string") {
    if (/\$\{[^}]*\}/.test(value)) out.push(`${path}: unresolved HOCON substitution`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => findUnresolved(v, `${path}[${i}]`, out));
  } else if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (k === "include" || k.startsWith("include ")) out.push(`${path}.${k}: unresolved HOCON include`);
      findUnresolved(v, `${path}.${k}`, out);
    }
  }
}

function checkSlyRule(rule, path, errors) {
  if (rule === undefined) return;
  if (Array.isArray(rule)) {
    if (!rule.every((k) => typeof k === "string")) errors.push(`${path}: list entries must be field names`);
  } else if (isPlainObject(rule)) {
    for (const [k, v] of Object.entries(rule)) {
      if (typeof v !== "boolean" && typeof v !== "string") errors.push(`${path}.${k}: must be true, false or a new key name`);
    }
  } else {
    errors.push(`${path}: must be a list of field names or a dictionary`);
  }
}

/**
 * Validate a resolved (JSON) network definition.
 * @param {object} def
 * @param {{links?:object, supportsCodedTools?:boolean}} [options]
 *   links: the network's entry from links.json, used to resolve symbolic references
 * @returns {{ok:boolean, errors:string[], warnings:string[], frontAgent?:string}}
 */
export function validateNetwork(def, options = {}) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(def)) return { ok: false, errors: ["network definition must be a JSON object"], warnings };
  if (!Array.isArray(def.tools) || def.tools.length === 0) {
    return { ok: false, errors: ["network must have a non-empty 'tools' list of agents"], warnings };
  }
  findUnresolved(def, "$", errors);

  const names = new Set();
  def.tools.forEach((agent, i) => {
    if (!isPlainObject(agent)) { errors.push(`tools[${i}]: agent must be an object`); return; }
    if (!isValidAgentName(agent.name)) errors.push(`tools[${i}]: invalid or missing agent name ${JSON.stringify(agent.name)}`);
    else if (names.has(agent.name)) errors.push(`tools[${i}]: duplicate agent name "${agent.name}"`);
    else names.add(agent.name);
  });

  const links = options.links || {};
  def.tools.forEach((agent, i) => {
    if (!isPlainObject(agent)) return;
    const where = `agent "${agent.name ?? i}"`;
    for (const key of RESERVED_EXECUTABLE_KEYS) {
      if (agent[key] !== undefined && !options.supportsCodedTools) {
        errors.push(`${where}: '${key}' is an executable definition this runtime does not support`);
      }
    }
    const fn = agent.function;
    const description = (isPlainObject(fn) && fn.description) || agent.description;
    if (typeof description !== "string" || !description.trim()) errors.push(`${where}: needs a function description`);
    if (fn !== undefined && !isPlainObject(fn)) errors.push(`${where}: 'function' must be an object`);
    if (isPlainObject(fn) && fn.parameters !== undefined) {
      const p = fn.parameters;
      if (!isPlainObject(p) || p.type !== "object" || (p.properties !== undefined && !isPlainObject(p.properties))) {
        errors.push(`${where}: function.parameters must be a JSON Schema of type object`);
      } else if (p.required !== undefined && !(Array.isArray(p.required) && p.required.every((r) => typeof r === "string" && p.properties && r in p.properties))) {
        errors.push(`${where}: function.parameters.required must name declared properties`);
      }
    }
    if (!agent.class && !agent.toolbox && (typeof agent.instructions !== "string" || !agent.instructions.trim())) {
      errors.push(`${where}: an LLM agent needs instructions`);
    }
    if (agent.tools !== undefined && !Array.isArray(agent.tools)) errors.push(`${where}: 'tools' must be a list`);
    for (const ref of Array.isArray(agent.tools) ? agent.tools : []) {
      const c = classifyRef(ref, names);
      if (c.kind === "invalid") errors.push(`${where}: ${c.reason}`);
      else if (c.kind === "link" && !(c.ref in links)) errors.push(`${where}: missing agent reference "${c.ref}" (not in this network or links.json)`);
      else if (c.kind === "agent" && c.ref === agent.name) warnings.push(`${where}: lists itself as a tool`);
      else if ((c.kind === "remote" || c.kind === "mcp") && !isAllowedScheme(typeof ref === "string" ? ref : ref.url)) {
        errors.push(`${where}: external reference must use HTTPS (loopback HTTP only for development)`);
      }
    }
    if (agent.allow !== undefined) {
      if (!isPlainObject(agent.allow)) errors.push(`${where}: 'allow' must be an object`);
      else {
        checkSlyRule(agent.allow.to_downstream?.sly_data, `${where}.allow.to_downstream.sly_data`, errors);
        checkSlyRule(agent.allow.from_downstream?.sly_data, `${where}.allow.from_downstream.sly_data`, errors);
        checkSlyRule(agent.allow.to_upstream?.sly_data, `${where}.allow.to_upstream.sly_data`, errors);
      }
    }
    for (const key of LIMIT_KEYS) {
      if (agent[key] !== undefined && !(Number.isFinite(agent[key]) && agent[key] > 0)) errors.push(`${where}: ${key} must be a positive number`);
    }
  });

  for (const key of LIMIT_KEYS) {
    if (def[key] !== undefined && !(Number.isFinite(def[key]) && def[key] > 0)) errors.push(`network: ${key} must be a positive number`);
  }
  const rs = def.commondefs?.replacement_strings;
  if (rs !== undefined && (!isPlainObject(rs) || !Object.values(rs).every((v) => typeof v === "string"))) {
    errors.push("commondefs.replacement_strings must map names to strings");
  }
  if (!def.metadata?.description) warnings.push("metadata.description is recommended");

  return { ok: errors.length === 0, errors, warnings, frontAgent: def.tools[0]?.name };
}

/**
 * Validate agent-manifest.json.
 * @returns {{ok:boolean, errors:string[], warnings:string[]}}
 */
export function validateManifest(m) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(m)) return { ok: false, errors: ["manifest must be a JSON object"], warnings };
  if (!Array.isArray(m.networks) || m.networks.length === 0) errors.push("manifest needs a non-empty 'networks' list");
  const seen = new Set();
  (Array.isArray(m.networks) ? m.networks : []).forEach((n, i) => {
    if (!isPlainObject(n)) { errors.push(`networks[${i}]: must be an object`); return; }
    if (!isValidAgentName(n.name)) errors.push(`networks[${i}]: invalid name ${JSON.stringify(n.name)}`);
    else if (seen.has(n.name)) errors.push(`networks[${i}]: duplicate network name "${n.name}"`);
    else seen.add(n.name);
    if (!isValidAgentName(n.front_man)) errors.push(`networks[${i}]: invalid front_man ${JSON.stringify(n.front_man)}`);
    if (typeof n.hocon !== "string" || !n.hocon) errors.push(`networks[${i}]: 'hocon' must locate the network definition`);
  });
  if (!isPlainObject(m.llm_router)) errors.push("manifest needs top-site 'llm_router' metadata");
  else if (typeof m.llm_router.base_url !== "string" && m.llm_router.mock !== true) errors.push("llm_router needs a base_url (or mock: true)");
  if (!isPlainObject(m.peer_policy)) errors.push("manifest needs 'peer_policy' metadata");
  else if (m.peer_policy.mode !== undefined && !["open", "closed"].includes(m.peer_policy.mode)) errors.push("peer_policy.mode must be 'open' or 'closed'");
  if (m.allowed_peers !== undefined && !(Array.isArray(m.allowed_peers) && m.allowed_peers.every((p) => typeof p === "string"))) {
    errors.push("allowed_peers must be a list of origins");
  }
  if (m.actions !== undefined) {
    if (!isPlainObject(m.actions)) errors.push("'actions' must be an object");
    else if (m.actions.agentTools !== undefined && !(Array.isArray(m.actions.agentTools) && m.actions.agentTools.every((t) => typeof t === "string"))) {
      errors.push("actions.agentTools must be a list of action names");
    }
  }
  if (!m.brand) warnings.push("'brand' is recommended");
  return { ok: errors.length === 0, errors, warnings };
}

/** Validate links.json (peer-network link map). */
export function validateLinks(l) {
  const errors = [];
  if (!isPlainObject(l)) return { ok: false, errors: ["links.json must be a JSON object"] };
  if (l.version !== 1) errors.push("links.json version must be 1");
  if (!isPlainObject(l.networks)) errors.push("links.json needs a 'networks' map");
  else {
    for (const [net, map] of Object.entries(l.networks)) {
      if (!isPlainObject(map)) { errors.push(`networks.${net}: must map names to peer URLs`); continue; }
      for (const [name, url] of Object.entries(map)) {
        if (typeof url !== "string" || !/^https?:\/\//.test(url)) errors.push(`networks.${net}.${name}: must be a peer-network URL`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Expand {name} replacement_strings in instructions, as Neuro SAN commondefs do. */
export function expandReplacements(text, def) {
  const rs = def?.commondefs?.replacement_strings || {};
  return String(text || "").replace(/\{([A-Za-z0-9_]+)\}/g, (all, key) => (key in rs ? rs[key] : all));
}
