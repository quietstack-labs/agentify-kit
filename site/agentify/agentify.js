// Agentify Kit: drop-in runtime for open agentic websites (MVP Profile 0.3).
//
//   <script type="module">
//     import { mountAgentify } from "./agentify/agentify.js";
//     mountAgentify({ manifest: "./agent-manifest.json", network: "my_site" });
//   </script>
//
// Loads the manifest, validates the network before any model call, imports the site's
// action module (manifest actions.module), and mounts <agentify-panel>.

import { AgentRuntime } from "./core/runtime.js";
import { ActionRegistry } from "./core/actions.js";
import { DemoRouter } from "./core/demo-router.js";
import { OpenAICompatibleRouter } from "./core/router.js";
import { openBridge } from "./core/bridge.js";
import "./ui/panel.js";

export { AgentRuntime, ActionRegistry, DemoRouter, OpenAICompatibleRouter };
export { validateNetwork, validateManifest, validateLinks } from "./core/validate.js";
export { inspectSite, summarizeReport } from "./core/inspect.js";

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

/**
 * @param {object} o
 * @param {string} o.manifest            URL of agent-manifest.json
 * @param {string} o.network             network name to run
 * @param {(registry:ActionRegistry)=>void|Promise<void>} [o.registerActions]  register site actions
 *        (default: import manifest actions.module and call its registerActions(registry))
 * @param {object} [o.playbooks]         demo-mode playbooks per agent name
 * @param {object[]} [o.privateFields]   [{key,label,type,placeholder}] for "Your details"
 * @param {string} [o.intro]
 * @param {boolean} [o.open]
 * @returns {Promise<{runtime:AgentRuntime, panel:HTMLElement, ask:(text:string)=>Promise<object>}>}
 */
export async function mountAgentify(o) {
  const manifestUrl = new URL(o.manifest, location.href).href;
  const ns = `agentify:${new URL(manifestUrl).pathname}`;
  const panel = document.createElement("agentify-panel");
  if (o.open) panel.setAttribute("open", "");
  document.body.appendChild(panel);

  let settings = store.get(`${ns}:router`) || { mode: "demo" };
  let details = store.get(`${ns}:details`) || {};
  const remembered = !!details.__remember;
  delete details.__remember;
  let writesRemembered = false;
  let ready = false;
  const early = [];
  const demo = new DemoRouter({ playbooks: o.playbooks || {} });
  const makeRouter = () => (settings.mode === "byok"
    ? new OpenAICompatibleRouter({ baseUrl: settings.baseUrl, model: settings.model, apiKey: settings.apiKey })
    : demo);

  const actions = new ActionRegistry({ origin: location.origin });
  const runtime = new AgentRuntime({
    router: makeRouter(),
    actions,
    consent: (info) => panel.consent(info),
    confirm: (p) => panel.confirm(p),
    onEvent: (e) => {
      if (!ready) return early.push(e);
      if (e.type === "token") panel.token(e.text);
      else panel.trace(e);
    },
    bridgeFactory: async (url) => openBridge(url),
    autoApproveWrites: () => writesRemembered,
  });

  const site = await runtime.loadSite(manifestUrl);
  if (o.registerActions) await o.registerActions(actions);
  else if (site.manifest.actions?.module) {
    const mod = await import(new URL(site.manifest.actions.module, manifestUrl).href);
    await mod.registerActions?.(actions);
  }
  const net = await runtime.loadNetwork(o.network);
  const entry = site.manifest.networks.find((n) => n.name === o.network);
  let history = [];
  let ctrl = null;

  const ask = async (text) => {
    ctrl = new AbortController();
    const out = await runtime.ask(o.network, text, { slyData: { ...details }, history, signal: ctrl.signal });
    ctrl = null;
    if (out.ok) history = [...history, { role: "user", content: text }, { role: "assistant", content: out.answer }].slice(-12);
    return out;
  };

  panel.setup({
    brand: site.manifest.brand || o.network,
    launcherLabel: o.launcherLabel,
    intro: o.intro || net.def.metadata?.description || "",
    samples: entry.sample_queries || net.def.metadata?.sample_queries || [],
    settings,
    details: { ...details, __remember: remembered },
    fields: o.privateFields || [],
  }, {
    ask,
    stop: () => ctrl?.abort(),
    rememberWrites: () => { writesRemembered = true; },
    saveDetails: (d, remember) => {
      details = Object.fromEntries(Object.entries(d).filter(([, v]) => v));
      if (remember) store.set(`${ns}:details`, { ...details, __remember: true });
      else store.del(`${ns}:details`);
    },
    saveSettings: (s) => {
      if (s.mode === "byok" && !/^https?:\/\//.test(s.baseUrl)) return "Enter a router base URL that starts with https://";
      settings = s;
      store.set(`${ns}:router`, s);
      runtime.setRouter(makeRouter());
      panel.setRouter(runtime.router.describe());
      return s.mode === "byok" ? `Saved. Agents now run on ${s.model} via ${new URL(s.baseUrl).host}.` : "Saved. Demo mode.";
    },
    deleteSettings: () => {
      settings = { mode: "demo" };
      store.del(`${ns}:router`);
      runtime.setRouter(makeRouter());
      panel.setRouter(runtime.router.describe());
    },
    resetApprovals: () => { runtime.resetApprovals(); writesRemembered = false; },
  });
  panel.setRouter(runtime.router.describe());
  ready = true;
  early.splice(0).forEach((e) => e.type !== "token" && panel.trace(e));
  return { runtime, panel, ask: (text) => panel.submit(text) };
}
