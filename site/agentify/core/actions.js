// Site actions: capabilities a website registers with the runtime.
// Each action has a name, purpose, JSON Schema input, effect and handler.
//   effect "read"         - reads only; runs without a prompt
//   effect "write"        - changes page state; the visitor reviews destination and arguments first
//   effect "irreversible" - commits something; always reviewed, never remembered
// availability "local-only" (default) or "bridge" (also shared, read-only, with partner sites).

import { validateSchema, cloneJson, deepFreeze } from "./schema.js";

const EFFECTS = new Set(["read", "write", "irreversible"]);

function newRequestId() {
  const rnd = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
  return "req_" + rnd.replace(/-/g, "").slice(0, 16);
}

/** Stable short digest of arguments, used to bind a receipt to the reviewed proposal. */
export function digest(value) {
  const text = JSON.stringify(value);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, "0");
}

export class ActionRegistry {
  constructor({ origin = "", timeoutMs = 15000 } = {}) {
    this.origin = origin;
    this.timeoutMs = timeoutMs;
    this.entries = new Map();
  }

  /** Register an action definition. Throws on an invalid definition. */
  register(def) {
    if (!def || !/^[a-z][a-z0-9_]{0,63}$/.test(def.name || "")) throw new Error(`Invalid action name ${JSON.stringify(def?.name)}`);
    if (this.entries.has(def.name)) throw new Error(`Duplicate action ${def.name}`);
    if (!def.description) throw new Error(`Action ${def.name} needs a description`);
    if (!EFFECTS.has(def.effect)) throw new Error(`Action ${def.name} has invalid effect ${def.effect}`);
    if (!def.inputSchema || def.inputSchema.type !== "object") throw new Error(`Action ${def.name} needs an object inputSchema`);
    if (typeof def.execute !== "function") throw new Error(`Action ${def.name} needs an execute handler`);
    const availability = def.availability || "local-only";
    if (availability === "bridge" && def.effect !== "read") throw new Error(`Action ${def.name}: only read actions may be shared over the bridge`);
    this.entries.set(def.name, { ...def, availability });
    return this;
  }

  get(name) {
    return this.entries.get(name);
  }

  /** Public catalog (no handlers). */
  catalog() {
    return [...this.entries.values()].map(({ name, description, effect, inputSchema, availability }) => ({
      name, description, effect, inputSchema, availability,
    }));
  }

  /**
   * Invoke an action with runtime-owned validation and confirmation.
   * @param {string} name
   * @param {object} rawArgs   arguments proposed by the model
   * @param {object} ctx       { confirm, slyData, signal, fetchPublic, trace, autoApproveWrites }
   * @returns {Promise<{status:"succeeded"|"cancelled"|"unknown"|"error", result?:any, error?:string, receipt?:object}>}
   */
  async invoke(name, rawArgs, ctx = {}) {
    const action = this.entries.get(name);
    if (!action) return { status: "error", error: `No site action named ${name}.` };
    let args;
    try {
      args = deepFreeze(cloneJson(rawArgs ?? {}));
    } catch {
      return { status: "error", error: "Arguments must be JSON data." };
    }
    const problems = validateSchema(args, action.inputSchema);
    if (problems.length) return { status: "error", error: `Invalid arguments: ${problems.join("; ")}` };

    const requestId = newRequestId();
    const proposal = deepFreeze({
      requestId,
      action: action.name,
      description: action.description,
      effect: action.effect,
      origin: this.origin,
      args,
      argsDigest: digest(args),
    });

    if (action.effect !== "read") {
      const remembered = action.effect === "write" && ctx.autoApproveWrites?.();
      let approved = remembered;
      if (!approved) {
        if (typeof ctx.confirm !== "function") return { status: "error", error: "This page has no confirmation dialog, so the action cannot run." };
        approved = await ctx.confirm(proposal);
      }
      ctx.trace?.({ type: "confirmation", requestId, action: name, decision: approved ? (remembered ? "approved (remembered for this session)" : "approved") : "declined" });
      if (!approved) return { status: "cancelled", result: { note: "The visitor declined. Nothing changed." } };
    }

    const started = Date.now();
    let timer;
    try {
      const run = Promise.resolve().then(() =>
        action.execute(args, { slyData: ctx.slyData || {}, signal: ctx.signal, requestId, fetchPublic: ctx.fetchPublic }),
      );
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("timed out"), { timeout: true })), action.timeoutMs || this.timeoutMs);
      });
      const result = cloneJson(await Promise.race([run, timeout]));
      let outcome = "reported";
      if (action.effect !== "read" && typeof action.verify === "function" && result && result.ok !== false) {
        outcome = (await action.verify(result, args)) ? "verified" : "unverified";
      }
      const receipt = {
        requestId, action: name, origin: this.origin, effect: action.effect,
        argsDigest: proposal.argsDigest, at: new Date().toISOString(), ms: Date.now() - started, outcome,
      };
      if (result && result.ok === false) receipt.outcome = "refused";
      return { status: "succeeded", result, receipt };
    } catch (err) {
      const isWrite = action.effect !== "read";
      if (isWrite) {
        // Side effects may have begun: report unknown and never retry automatically.
        return {
          status: "unknown",
          error: err?.timeout ? "The action timed out after it started." : `The action failed after it started: ${err?.message || err}`,
          receipt: { requestId, action: name, origin: this.origin, effect: action.effect, argsDigest: proposal.argsDigest, at: new Date().toISOString(), outcome: "unknown" },
        };
      }
      return { status: "error", error: err?.timeout ? "The read timed out." : `The read failed: ${err?.message || err}` };
    } finally {
      clearTimeout(timer);
    }
  }
}
