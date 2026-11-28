import { generateStarter } from "../agentify/core/starter.js";

const $ = (s) => document.querySelector(s);

function run() {
  const actions = $("#g-actions").value.split("\n").map((l) => l.split(",").map((s) => s.trim())).filter((p) => p[0])
    .map(([name, effect, ...rest]) => ({ name, effect, description: rest.join(", ") }));
  const { manifest, network, problems } = generateStarter({
    business: $("#g-name").value.trim(),
    network: $("#g-net").value.trim(),
    description: $("#g-desc").value.trim(),
    actions,
  });
  $("#out-manifest").textContent = JSON.stringify(manifest, null, 2);
  $("#out-net-title").textContent = `${$("#g-net").value.trim()}.network.json${problems.length ? " (fix: " + problems.join("; ") + ")" : ""}`;
  $("#out-net").textContent = JSON.stringify(network, null, 2);
}

$("#gen").addEventListener("submit", (e) => { e.preventDefault(); run(); });
run();
