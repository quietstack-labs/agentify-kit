// Page controller for the Larkspur storefront. The manual UI and the agents share
// one set of rules (js/studio.js) and one request book.

import { PRODUCTS, PAPERS, quoteJob, findSlots, isoDate, RequestBook, MemoryStorage, findProduct } from "./studio.js";
import { createStudioPlaybooks } from "./demo-playbooks.js";
import { mountAgentify } from "../agentify/agentify.js";

let storage;
try { storage = window.localStorage; storage.getItem("probe"); } catch { storage = new MemoryStorage(); }
const book = new RequestBook(storage);
const $ = (s) => document.querySelector(s);
const money = (n) => `$${Number(n).toFixed(2)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let slotKind = "consult";
let agent = null;

const HUES = { business_cards: "#3f3d8f", riso_posters: "#e2603f", stickers: "#2f8f6b", zines: "#c99a2e", menus: "#8a4fa3", art_prints: "#2c6e9e" };

function renderProducts() {
  $("#products").innerHTML = PRODUCTS.map((p) => {
    const q = quoteJob({ productId: p.id, quantity: p.min });
    return `<article class="product" id="p-${p.id}" style="--hue:${HUES[p.id]}">
      <div class="swatch" aria-hidden="true"><span></span><span></span><span></span></div>
      <h3>${esc(p.name)}</h3><p>${esc(p.blurb)}</p>
      <dl><dt>From</dt><dd>${money(q.total)} for ${p.min}</dd><dt>Ready in</dt><dd>${p.turnaroundDays} business days</dd></dl>
      <button class="btn small" data-quote="${p.id}">Quote this</button></article>`;
  }).join("");
  document.querySelectorAll("[data-quote]").forEach((b) => b.addEventListener("click", () => {
    const p = findProduct(b.dataset.quote);
    fillQuoteForm({ productId: p.id, quantity: Math.max(p.min, Math.min(250, p.max)) });
    $("#quote").scrollIntoView({ behavior: "smooth" });
  }));
}

function paperOptions(productId) {
  const p = findProduct(productId);
  $("#q-paper").innerHTML = p.papers.map((id) => `<option value="${id}">${esc(PAPERS.find((x) => x.id === id).name)}</option>`).join("");
  $("#q-double").disabled = p.doubleSided === null;
  if (p.doubleSided === null) $("#q-double").checked = false;
}

function readForm() {
  return {
    productId: $("#q-product").value,
    quantity: Number($("#q-qty").value),
    paper: $("#q-paper").value,
    doubleSided: $("#q-double").checked,
    rush: $("#q-rush").checked,
    designHours: Number($("#q-design").value) || 0,
  };
}

function renderQuote() {
  const q = quoteJob(readForm());
  const out = $("#quote-out");
  if (!q.ok) { out.innerHTML = `<h3>Quote</h3><p class="warn">${esc(q.reason)}</p>`; return; }
  out.innerHTML = `<h3>${esc(q.product)}</h3>
    <table>${q.lines.map((l) => `<tr><td>${esc(l.label)}</td><td>${money(l.amount)}</td></tr>`).join("")}
    <tr class="total"><td>Total</td><td>${money(q.total)}</td></tr></table>
    <p>${money(q.perUnit)} each · ready by <strong>${q.readyBy}</strong>${q.ecoPaper ? ' · <span class="eco">eco paper</span>' : ""}</p>`;
}

function fillQuoteForm(job) {
  $("#q-product").value = job.productId;
  paperOptions(job.productId);
  $("#q-qty").value = job.quantity;
  if (job.paper) $("#q-paper").value = job.paper;
  $("#q-double").checked = !!job.doubleSided;
  $("#q-rush").checked = !!job.rush;
  $("#q-design").value = job.designHours || 0;
  renderQuote();
  flash($("#quote-form"));
}

function flash(el) {
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}

function renderSlots() {
  const today = new Date();
  const end = new Date(today);
  end.setDate(end.getDate() + 9);
  const r = findSlots({ from: isoDate(today), to: isoDate(end), kind: slotKind }, book.read());
  $("#slots").innerHTML = r.days.slice(0, 5).map((d) => `<div class="day"><strong>${d.weekday.slice(0, 3)} ${d.date.slice(5)}</strong><div>${d.times.slice(0, 8).map((t) => `<span class="time">${t}</span>`).join("")}</div></div>`).join("") || "<p>No free slots in the next days.</p>";
}

function renderRequests() {
  const data = book.read();
  const items = [
    ...data.requests.map((r) => ({ at: r.createdAt, html: `<strong>${esc(r.reference)}</strong> ${esc(r.product)} × ${r.job.quantity} · ${money(r.total)} · ready by ${esc(r.readyBy)} <span class="pill">${esc(r.status)}</span>` })),
    ...data.bookings.map((b) => ({ at: b.createdAt, html: `<strong>${esc(b.reference)}</strong> ${b.kind === "consult" ? "Consultation" : "Pickup"} · ${esc(b.slot.replace("T", " at "))} <span class="pill">${esc(b.status)}</span>` })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  $("#requests").innerHTML = items.map((i) => `<li>${i.html}</li>`).join("") || `<li class="empty">Nothing yet. Send a request or ask the agents to book a visit.</li>`;
}

// Published for site-actions.js: the agents operate this page through it.
const page = {
  showProduct(id) {
    const el = document.getElementById(`p-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    flash(el);
  },
  fillQuoteForm,
  refresh() { renderRequests(); renderSlots(); },
};
globalThis.larkspurPage = page;
globalThis.larkspurBook = book;

function init() {
  $("#q-product").innerHTML = PRODUCTS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
  paperOptions(PRODUCTS[0].id);
  $("#q-product").addEventListener("change", () => { paperOptions($("#q-product").value); renderQuote(); });
  $("#quote-form").addEventListener("input", renderQuote);
  $("#quote-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const notes = $("#q-notes").value;
    const job = readForm();
    const q = quoteJob(job);
    if (!q.ok) return renderQuote();
    // The manual path asks the agents' panel to send it, so the same confirmation and receipt apply.
    agent?.ask(`Order ${job.quantity} ${findProduct(job.productId).name.toLowerCase()}${job.paper !== "standard" ? ` on ${job.paper} paper` : ""}${job.doubleSided ? " double-sided" : ""}${job.rush ? " rush" : ""}. Notes: ${notes || "sent from the quote builder"}`);
  });
  document.querySelectorAll("#visit .seg button").forEach((b) => b.addEventListener("click", () => {
    slotKind = b.dataset.kind;
    document.querySelectorAll("#visit .seg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderSlots();
  }));
  renderProducts();
  renderQuote();
  renderSlots();
  renderRequests();
}

init();

const wide = window.matchMedia("(min-width: 1180px)");
mountAgentify({
  manifest: "./agent-manifest.json",
  network: "larkspur_studio",
  playbooks: createStudioPlaybooks(),
  open: wide.matches,
  launcherLabel: "Ask the studio's agents",
  intro: "Ask in plain words. The agents price jobs and check slots with this page's own rules, fill the form, and ask you before sending anything or contacting another site.",
  privateFields: [
    { key: "customer_name", label: "Name", autocomplete: "name", placeholder: "Ada Lovelace" },
    { key: "customer_email", label: "Email", type: "email", autocomplete: "email", placeholder: "ada@example.com" },
    { key: "delivery_postcode", label: "Delivery postcode (shared with the courier partner only if you approve)", autocomplete: "postal-code", placeholder: "97214" },
  ],
}).then((a) => {
  agent = a;
  $("#ask-agents").addEventListener("click", () => a.panel.open());
}).catch((err) => {
  console.error(err);
  $("#ask-agents").textContent = "Agents unavailable";
  $("#ask-agents").title = err.message;
});

document.addEventListener("agentify-toggle", (e) => document.body.classList.toggle("agent-open", e.detail.open && wide.matches));
