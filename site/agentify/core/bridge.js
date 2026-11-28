// agentify-bridge/v1: lets a partner site's runtime call this site's shared READ actions.
// The bridge page runs on the owning origin inside a hidden iframe. Messages are
// origin-checked on both sides. Writes and irreversible actions are never shared.

export const BRIDGE_PROTOCOL = "agentify-bridge/v1";

/**
 * Host side (runs in bridge.html on the owning origin).
 * @param {import("./actions.js").ActionRegistry} registry
 * @param {{win?:Window, allowOrigin?:(origin:string)=>boolean}} [o]
 */
export function serveBridge(registry, { win = globalThis.window, allowOrigin = () => true } = {}) {
  const shared = () => registry.catalog().filter((a) => a.availability === "bridge" && a.effect === "read");
  const handler = async (event) => {
    const msg = event.data;
    if (!msg || msg.protocol !== BRIDGE_PROTOCOL || !event.source) return;
    if (!allowOrigin(event.origin)) return;
    const reply = (body) => event.source.postMessage({ protocol: BRIDGE_PROTOCOL, id: msg.id, ...body }, event.origin);
    if (msg.type === "catalog") return reply({ type: "catalog", actions: shared() });
    if (msg.type === "call") {
      const action = shared().find((a) => a.name === msg.name);
      if (!action) return reply({ type: "error", error: `Action ${msg.name} is not shared with partner sites.` });
      const out = await registry.invoke(msg.name, msg.args, { slyData: {} });
      if (out.status === "succeeded") return reply({ type: "result", result: out.result });
      return reply({ type: "error", error: out.error || out.status });
    }
  };
  win.addEventListener("message", handler);
  win.parent?.postMessage({ protocol: BRIDGE_PROTOCOL, type: "ready" }, "*");
  return () => win.removeEventListener("message", handler);
}

/**
 * Client side: open a partner's bridge in a hidden iframe.
 * @param {string} bridgeUrl
 * @param {{doc?:Document, timeoutMs?:number}} [o]
 */
export function openBridge(bridgeUrl, { doc = globalThis.document, timeoutMs = 8000 } = {}) {
  const origin = new URL(bridgeUrl).origin;
  const frame = doc.createElement("iframe");
  frame.hidden = true;
  frame.title = "Partner action bridge";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.referrerPolicy = "no-referrer";
  frame.src = bridgeUrl;
  const pending = new Map();
  let seq = 0;
  let readyResolve;
  const ready = new Promise((resolve, reject) => {
    readyResolve = resolve;
    setTimeout(() => reject(new Error("partner bridge did not answer")), timeoutMs);
  });
  const onMessage = (event) => {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    const msg = event.data;
    if (!msg || msg.protocol !== BRIDGE_PROTOCOL) return;
    if (msg.type === "ready") return readyResolve();
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.type === "error") p.reject(new Error(msg.error));
    else p.resolve(msg.type === "catalog" ? msg.actions : msg.result);
  };
  doc.defaultView.addEventListener("message", onMessage);
  doc.body.appendChild(frame);
  const send = async (body) => {
    await ready;
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      setTimeout(() => { if (pending.delete(id)) reject(new Error("partner action timed out")); }, timeoutMs);
      frame.contentWindow.postMessage({ protocol: BRIDGE_PROTOCOL, id, ...body }, origin);
    });
  };
  return {
    catalog: () => send({ type: "catalog" }),
    call: (name, args) => send({ type: "call", name, args }),
    close: () => { doc.defaultView.removeEventListener("message", onMessage); frame.remove(); },
  };
}
