// Larkspur Print Studio: catalog, pricing rules, calendar and request book.
// Pure business logic shared by the page UI, the site actions and the tests.
// The agents never compute prices themselves: they call these rules through site actions.

export const STUDIO = Object.freeze({
  name: "Larkspur Print Studio",
  tagline: "Small-batch printing for makers, cafés and small businesses.",
  address: "418 Alder Street (demo address)",
  phone: "(555) 010-4418",
  email: "hello@larkspur.example",
  hours: "Tuesday to Saturday, 10:00 to 17:00",
  currency: "USD",
  notes: [
    "Demo storefront: requests and bookings are stored only in this browser.",
    "No online payment: the studio confirms every request and invoices on pickup.",
    "Artwork can be sent after the request; design help is billed by the hour.",
  ],
  designHelpPerHour: 45,
  rushMultiplier: 1.3,
});

export const PAPERS = Object.freeze([
  { id: "standard", name: "Standard 300gsm matte", multiplier: 1.0, eco: false },
  { id: "recycled", name: "100% recycled 350gsm", multiplier: 1.12, eco: true },
  { id: "cotton", name: "Cotton rag 600gsm (letterpress feel)", multiplier: 1.45, eco: true },
  { id: "gloss", name: "Silk gloss 250gsm", multiplier: 1.06, eco: false },
]);

export const PRODUCTS = Object.freeze([
  {
    id: "business_cards", name: "Business cards", unit: "card", min: 50, max: 5000,
    setup: 18, unitPrice: 0.16, doubleSided: 0.35, turnaroundDays: 4,
    papers: ["standard", "recycled", "cotton", "gloss"],
    tiers: [{ min: 250, discount: 0.15 }, { min: 1000, discount: 0.3 }],
    blurb: "Crisp 3.5 x 2 in cards, square or rounded corners.", tags: ["cards", "branding", "networking"],
  },
  {
    id: "riso_posters", name: "Risograph posters (A3)", unit: "poster", min: 10, max: 500,
    setup: 30, unitPrice: 2.4, doubleSided: null, turnaroundDays: 5,
    papers: ["standard", "recycled"],
    tiers: [{ min: 50, discount: 0.12 }, { min: 200, discount: 0.25 }],
    blurb: "Two-colour riso prints with that grainy, vivid look. Great for gigs and markets.", tags: ["posters", "events", "art"],
  },
  {
    id: "stickers", name: "Die-cut vinyl stickers (3 in)", unit: "sticker", min: 50, max: 10000,
    setup: 20, unitPrice: 0.38, doubleSided: null, turnaroundDays: 6,
    papers: ["standard", "gloss"],
    tiers: [{ min: 500, discount: 0.2 }, { min: 2000, discount: 0.35 }],
    blurb: "Waterproof, dishwasher-safe stickers for packaging and laptops.", tags: ["stickers", "packaging", "merch"],
  },
  {
    id: "zines", name: "Stapled zines (A5, 24 pages)", unit: "copy", min: 25, max: 1000,
    setup: 40, unitPrice: 3.1, doubleSided: null, turnaroundDays: 7,
    papers: ["standard", "recycled"],
    tiers: [{ min: 100, discount: 0.15 }, { min: 300, discount: 0.25 }],
    blurb: "Saddle-stitched booklets for menus, portfolios and small catalogues.", tags: ["booklets", "menus", "catalogues"],
  },
  {
    id: "menus", name: "Café menus (A4, laminated)", unit: "menu", min: 10, max: 300,
    setup: 15, unitPrice: 1.9, doubleSided: 0.6, turnaroundDays: 3,
    papers: ["standard", "recycled", "gloss"],
    tiers: [{ min: 50, discount: 0.1 }],
    blurb: "Wipe-clean menus that survive a busy brunch service.", tags: ["menus", "restaurants", "cafés"],
  },
  {
    id: "art_prints", name: "Giclée art prints (8 x 10 in)", unit: "print", min: 1, max: 200,
    setup: 0, unitPrice: 14, doubleSided: null, turnaroundDays: 4,
    papers: ["cotton"],
    tiers: [{ min: 10, discount: 0.1 }, { min: 50, discount: 0.2 }],
    blurb: "Archival pigment prints on cotton rag for artists and photographers.", tags: ["art", "photography", "gifts"],
  },
]);

const OPEN_WEEKDAYS = [2, 3, 4, 5, 6]; // Tue..Sat (0 = Sunday)
const SLOT_TIMES = ["10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30"];

export const SLOT_KINDS = Object.freeze({
  consult: { label: "Design consultation (30 min, free)", minutes: 30 },
  pickup: { label: "Order pickup window (30 min)", minutes: 30 },
});

const round2 = (n) => Math.round(n * 100) / 100;

export function findProduct(id) {
  return PRODUCTS.find((p) => p.id === id) || null;
}
export function findPaper(id) {
  return PAPERS.find((p) => p.id === id) || null;
}

/** ISO date (YYYY-MM-DD) in local time. */
export function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addBusinessDays(from, days) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (OPEN_WEEKDAYS.includes(d.getDay())) left--;
  }
  return d;
}

/**
 * Price a print job. Returns {ok:false, reason, field} when a rule refuses it.
 * @param {{productId:string, quantity:number, paper?:string, doubleSided?:boolean, rush?:boolean, designHours?:number}} job
 * @param {Date} today
 */
export function quoteJob(job, today = new Date()) {
  const product = findProduct(job.productId);
  if (!product) return { ok: false, field: "productId", reason: `We don't print "${job.productId}". Choose one of: ${PRODUCTS.map((p) => p.id).join(", ")}.` };
  const qty = Number(job.quantity);
  if (!Number.isInteger(qty) || qty < product.min || qty > product.max) {
    return { ok: false, field: "quantity", reason: `${product.name} come in quantities from ${product.min} to ${product.max}.` };
  }
  const paperId = job.paper || product.papers[0];
  const paper = findPaper(paperId);
  if (!paper || !product.papers.includes(paperId)) {
    return { ok: false, field: "paper", reason: `${product.name} can be printed on: ${product.papers.map((p) => findPaper(p).name).join(", ")}.` };
  }
  if (job.doubleSided && product.doubleSided === null) {
    return { ok: false, field: "doubleSided", reason: `${product.name} are single-sided only.` };
  }
  const hours = job.designHours ? Number(job.designHours) : 0;
  if (!(hours >= 0 && hours <= 10)) return { ok: false, field: "designHours", reason: "Design help can be booked for 0 to 10 hours." };

  const tier = [...product.tiers].reverse().find((t) => qty >= t.min);
  const discount = tier ? tier.discount : 0;
  const unit = product.unitPrice * paper.multiplier * (job.doubleSided ? 1 + product.doubleSided : 1) * (1 - discount);
  const lines = [];
  if (product.setup) lines.push({ label: "Setup and proof", amount: round2(product.setup) });
  lines.push({ label: `${qty} x ${product.unit} on ${paper.name}${job.doubleSided ? ", double-sided" : ""}${discount ? ` (${Math.round(discount * 100)}% volume discount)` : ""}`, amount: round2(unit * qty) });
  let subtotal = lines.reduce((s, l) => s + l.amount, 0);
  if (job.rush) {
    const fee = round2(subtotal * (STUDIO.rushMultiplier - 1));
    lines.push({ label: "Rush (half the turnaround)", amount: fee });
    subtotal += fee;
  }
  if (hours) {
    lines.push({ label: `Design help, ${hours} h`, amount: round2(hours * STUDIO.designHelpPerHour) });
    subtotal += hours * STUDIO.designHelpPerHour;
  }
  const days = job.rush ? Math.max(1, Math.ceil(product.turnaroundDays / 2)) : product.turnaroundDays;
  return {
    ok: true,
    job: { productId: product.id, quantity: qty, paper: paperId, doubleSided: !!job.doubleSided, rush: !!job.rush, designHours: hours },
    product: product.name,
    lines,
    total: round2(subtotal),
    perUnit: round2(subtotal / qty),
    currency: STUDIO.currency,
    turnaroundBusinessDays: days,
    readyBy: isoDate(addBusinessDays(today, days)),
    ecoPaper: paper.eco,
  };
}

/** Search the catalog by free text, budget per unit and deadline. */
export function searchCatalog({ query = "", maxUnitPrice, needBy, eco } = {}, today = new Date()) {
  const words = String(query).toLowerCase().split(/[^a-z0-9é]+/).filter((w) => w.length > 2);
  const scored = PRODUCTS.map((p) => {
    const hay = `${p.id} ${p.name} ${p.blurb} ${p.tags.join(" ")}`.toLowerCase();
    const score = words.length ? words.filter((w) => hay.includes(w) || hay.includes(w.replace(/s$/, ""))).length : 1;
    return { p, score };
  }).filter(({ p, score }) => {
    if (score === 0) return false;
    if (maxUnitPrice !== undefined && p.unitPrice > maxUnitPrice) return false;
    if (eco && !p.papers.some((id) => findPaper(id).eco)) return false;
    if (needBy) {
      const fastest = addBusinessDays(today, Math.max(1, Math.ceil(p.turnaroundDays / 2)));
      if (fastest > parseIsoDate(needBy)) return false;
    }
    return true;
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map(({ p }) => summarizeProduct(p, today));
}

export function summarizeProduct(p, today = new Date()) {
  const from = quoteJob({ productId: p.id, quantity: p.min }, today);
  return {
    id: p.id, name: p.name, blurb: p.blurb, minQuantity: p.min, maxQuantity: p.max,
    papers: p.papers, doubleSidedAvailable: p.doubleSided !== null,
    turnaroundBusinessDays: p.turnaroundDays, fromPrice: from.total, fromQuantity: p.min,
  };
}

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic "already booked by others" slots, so the demo calendar looks lived-in. */
function busyByOthers(dateIso, time) {
  return hash(`${dateIso}T${time}`) % 3 === 0;
}

/**
 * Free slots between two dates (inclusive), Tue-Sat, excluding past times and booked ones.
 * @param {{from:string, to:string, kind:"consult"|"pickup"}} q
 * @param {{bookings:Array}} book
 */
export function findSlots({ from, to, kind = "consult" }, book, now = new Date()) {
  if (!SLOT_KINDS[kind]) return { ok: false, field: "kind", reason: "Slot kind must be consult or pickup." };
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (end < start) return { ok: false, field: "to", reason: "The end date is before the start date." };
  if ((end - start) / 86400000 > 21) return { ok: false, field: "to", reason: "Search at most three weeks at a time." };
  const taken = new Set((book?.bookings || []).filter((b) => b.status !== "cancelled").map((b) => b.slot));
  const days = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (!OPEN_WEEKDAYS.includes(d.getDay())) continue;
    const iso = isoDate(d);
    const times = SLOT_TIMES.filter((t) => {
      const at = new Date(`${iso}T${t}:00`);
      return at > now && !busyByOthers(iso, t) && !taken.has(`${iso}T${t}`);
    });
    if (times.length) days.push({ date: iso, weekday: d.toLocaleDateString("en-US", { weekday: "long" }), times });
  }
  return { ok: true, kind, label: SLOT_KINDS[kind].label, days, hours: STUDIO.hours };
}

function reference(prefix, seed) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let h = hash(seed);
  let out = "";
  for (let i = 0; i < 4; i++) { out += alphabet[h % alphabet.length]; h = Math.floor(h / alphabet.length) + 7919 * (i + 1); }
  return `${prefix}-${out}`;
}

function contactProblem(contact) {
  if (!contact?.customer_name || !contact?.customer_email) {
    return "Add your name and email under \"Your details\" first. They stay private: the agents never see them, only this site's booking code does.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.customer_email)) return "The email under \"Your details\" does not look valid.";
  return "";
}

/** The request book lives in a storage object (localStorage in the browser, a Map in tests). */
export class RequestBook {
  constructor(storage, key = "larkspur.book.v1") {
    this.storage = storage;
    this.key = key;
  }
  read() {
    try {
      const raw = this.storage.getItem(this.key);
      const data = raw ? JSON.parse(raw) : null;
      return { requests: data?.requests || [], bookings: data?.bookings || [] };
    } catch {
      return { requests: [], bookings: [] };
    }
  }
  write(data) {
    this.storage.setItem(this.key, JSON.stringify(data));
  }

  /** Submit a print request for a quoted job. Irreversible from the agent's point of view. */
  submitRequest(job, contact, { notes = "", requestId = "" } = {}, today = new Date()) {
    const problem = contactProblem(contact);
    if (problem) return { ok: false, field: "contact", reason: problem };
    const quote = quoteJob(job, today);
    if (!quote.ok) return quote;
    const data = this.read();
    if (requestId && data.requests.some((r) => r.requestId === requestId)) {
      const existing = data.requests.find((r) => r.requestId === requestId);
      return { ok: true, duplicate: true, reference: existing.reference, total: existing.total };
    }
    const ref = reference("LPS", `${requestId}|${Date.now()}|${data.requests.length}`);
    const entry = {
      reference: ref, requestId, createdAt: new Date().toISOString(), status: "received",
      job: quote.job, product: quote.product, total: quote.total, readyBy: quote.readyBy,
      contactName: contact.customer_name, notes: String(notes).slice(0, 500),
    };
    data.requests.push(entry);
    this.write(data);
    return { ok: true, reference: ref, product: quote.product, quantity: quote.job.quantity, total: quote.total, readyBy: quote.readyBy, status: "received", next: "The studio confirms by email within one business day and invoices on pickup." };
  }

  /** Book a consultation or pickup slot. */
  bookSlot({ date, time, kind }, contact, { requestId = "" } = {}, now = new Date()) {
    const problem = contactProblem(contact);
    if (problem) return { ok: false, field: "contact", reason: problem };
    const free = findSlots({ from: date, to: date, kind }, this.read(), now);
    if (!free.ok) return free;
    if (!free.days[0]?.times.includes(time)) return { ok: false, field: "time", reason: `${date} ${time} is not free. Ask for free slots first.` };
    const data = this.read();
    const ref = reference(kind === "consult" ? "CON" : "PUP", `${requestId}|${date}|${time}|${data.bookings.length}`);
    const entry = { reference: ref, requestId, slot: `${date}T${time}`, kind, status: "booked", contactName: contact.customer_name, createdAt: new Date().toISOString() };
    data.bookings.push(entry);
    this.write(data);
    return { ok: true, reference: ref, kind: SLOT_KINDS[kind].label, date, time, status: "booked", where: STUDIO.address };
  }

  has(reference) {
    const data = this.read();
    return data.requests.some((r) => r.reference === reference) || data.bookings.some((b) => b.reference === reference);
  }
}

/** A storage that works without localStorage (tests, private windows). */
export class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}
