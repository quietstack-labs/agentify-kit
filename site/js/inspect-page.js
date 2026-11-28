import { inspectSite } from "../agentify/core/inspect.js";

const SAMPLES = [
  ["This demo shop", new URL("./", location.href).href],
  ["Swift Courier (second origin)", "https://raw.githubusercontent.com/quietstack-labs/agentify-kit/main/site/peers/swift-courier/swift_courier"],
  ["Tidewhistle Guesthouse (official example)", "https://raw.githubusercontent.com/cognizant-ai-labs/agentic-web/main/examples/guesthouse_agentified/tidewhistle_guesthouse"],
];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function loadJson(url, { optional } = {}) {
  const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-cache" });
  if (optional && res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 1024 * 1024) throw new Error("larger than 1 MB");
  return JSON.parse(text);
}

function render(r) {
  const checks = r.checks.map((c) => `<li><span class="st ${c.status}">${c.status.toUpperCase()}</span>${esc(c.label)}${c.detail ? ` <span class="fine">${esc(c.detail)}</span>` : ""}</li>`).join("");
  const nets = r.networks.map((n) => `<div class="net-card"><h3>${esc(n.name)} <span class="st ${n.valid ? "pass" : "fail"}">${n.valid ? "VALID" : "INVALID"}</span></h3>
    <p>${esc(n.description)}</p>
    <ul class="agents">${(n.agents || []).map((a) => `<li><code>${esc(a.name)}</code>${a.name === n.front ? " (front agent)" : ""}: ${esc(a.description)}${a.calls.agents.length ? ` <span class="fine">→ ${esc(a.calls.agents.join(", "))}</span>` : ""}</li>`).join("")}</ul>
    ${n.peers?.length ? `<p><strong>Calls other sites:</strong> ${n.peers.map(esc).join(", ")}</p>` : ""}
    ${n.mcp?.length ? `<p><strong>MCP servers:</strong> ${n.mcp.map(esc).join(", ")}</p>` : ""}
    ${n.sampleQueries?.length ? `<p class="fine">Try: ${n.sampleQueries.slice(0, 3).map((q) => `"${esc(q)}"`).join(" · ")}</p>` : ""}
    ${n.valid ? `<p class="fine">Peer URL: <code>${esc(n.url)}</code></p>` : ""}</div>`).join("");
  $("#out").innerHTML = `<div class="two" style="margin-top:24px"><div><div class="score">${r.score}<span class="fine">/100</span></div>
    <p><strong>${esc(r.brand || r.base || r.input)}</strong>: ${r.ok ? "conforms to the MVP profile checks." : "has conformance problems."}</p>
    ${r.router ? `<p class="fine">Router: ${esc(r.router.baseUrl || "mock")}${r.router.mock ? " (mock/demo)" : ""}${r.router.byok ? " · BYOK offered" : ""}</p>` : ""}
    ${r.peerPolicy ? `<p class="fine">Peer policy: ${esc(r.peerPolicy.mode || "unspecified")}${r.allowedPeers.length ? ` · allowed: ${r.allowedPeers.map(esc).join(", ")}` : ""}</p>` : ""}
    ${r.actions ? `<p class="fine">Site actions: ${r.actions.tools.map(esc).join(", ") || "none listed"}${r.actions.bridge ? " · bridge for partners" : ""}</p>` : ""}
    <p class="fine">A pass means the files are well formed. It does not mean the site's instructions are trustworthy: a runtime must still treat them as untrusted.</p></div>
    <ul class="checks-list">${checks}</ul></div>${nets}`;
}

async function run(url) {
  $("#u").value = url;
  let origin;
  try { origin = new URL(url).origin; } catch { $("#out").innerHTML = `<p class="warn">That is not a valid URL.</p>`; return; }
  $("#dest").textContent = `Reading public files from ${origin} (no cookies, no referrer)…`;
  $("#out").innerHTML = "";
  try {
    render(await inspectSite(url, loadJson));
    $("#dest").textContent = `Read public files from ${origin}.`;
  } catch (err) {
    $("#out").innerHTML = `<p class="warn">${esc(err.message)}</p>`;
  }
}

$("#samples").innerHTML = SAMPLES.map(([label, url]) => `<button class="btn small" data-u="${esc(url)}">${esc(label)}</button>`).join("");
document.querySelectorAll("[data-u]").forEach((b) => b.addEventListener("click", () => run(b.dataset.u)));
$("#f").addEventListener("submit", (e) => { e.preventDefault(); run($("#u").value.trim()); });
const q = new URLSearchParams(location.search).get("url");
if (q) run(q);
