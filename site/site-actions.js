// Larkspur Print Studio site actions.
// agent-manifest.json names this module in actions.module; only the names in
// actions.agentTools become model tools (website_<name>).
// Reads marked availability "bridge" are also shared, read-only, with partner sites
// through bridge.html. Writes and irreversible actions stay on this origin.

import { STUDIO, PAPERS, PRODUCTS, SLOT_KINDS, quoteJob, searchCatalog, summarizeProduct, findSlots, isoDate } from "./js/studio.js";
import { inspectSite } from "./agentify/core/inspect.js";

const productIds = PRODUCTS.map((p) => p.id);
const paperIds = PAPERS.map((p) => p.id);

const jobProperties = {
  productId: { type: "string", enum: productIds, description: "Product id from website_get_studio_info." },
  quantity: { type: "integer", minimum: 1, maximum: 10000, description: "How many items." },
  paper: { type: "string", enum: paperIds, description: "Paper id. Leave out for the product's default." },
  doubleSided: { type: "boolean", description: "Print both sides (cards and menus only)." },
  rush: { type: "boolean", description: "Rush job: half the turnaround for 30% more." },
  designHours: { type: "number", minimum: 0, maximum: 10, description: "Hours of design help, if the visitor needs artwork made." },
};

/**
 * @param {object} deps
 * @param {import("./js/studio.js").RequestBook} deps.book
 * @param {() => Date} [deps.now]
 * @param {object} [deps.page]  DOM controller: showProduct(id), fillQuoteForm(job), refresh()
 * @returns {object[]} action definitions
 */
export function studioActions({ book, now = () => new Date(), page = null }) {
  return [
    {
      name: "get_studio_info",
      availability: "bridge",
      effect: "read",
      description: "Read the studio's products (ids, minimum and maximum quantities, papers, turnaround, from-prices), papers, opening hours, contact, policies and today's date. Call it before quoting or booking.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        studio: { name: STUDIO.name, address: STUDIO.address, phone: STUDIO.phone, email: STUDIO.email, hours: STUDIO.hours, notes: STUDIO.notes },
        today: isoDate(now()),
        products: PRODUCTS.map((p) => summarizeProduct(p, now())),
        papers: PAPERS,
        rush: "Rush halves the turnaround for 30% more.",
        designHelp: `${STUDIO.designHelpPerHour} USD per hour`,
        slotKinds: SLOT_KINDS,
      }),
    },
    {
      name: "search_catalog",
      availability: "bridge",
      effect: "read",
      description: "Find products that match what the visitor wants to print, optionally under a price per item, on eco paper, or ready by a date.",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 200, description: "What they want, e.g. 'menus for a cafe'." },
          maxUnitPrice: { type: "number", minimum: 0, description: "Highest base price per item in USD." },
          needBy: { type: "string", format: "date", description: "Date they need it by, YYYY-MM-DD." },
          eco: { type: "boolean", description: "Only products available on recycled or cotton paper." },
        },
      },
      execute: (args) => ({ today: isoDate(now()), matches: searchCatalog(args, now()) }),
    },
    {
      name: "quote_job",
      availability: "bridge",
      effect: "read",
      description: "Price a print job with the studio's own rules: setup, volume discount, paper, double-sided, rush and design help. Returns line items, total and ready-by date, or ok false with the reason. Changes nothing.",
      inputSchema: { type: "object", additionalProperties: false, required: ["productId", "quantity"], properties: jobProperties },
      execute: (args) => quoteJob(args, now()),
    },
    {
      name: "find_slots",
      availability: "bridge",
      effect: "read",
      description: "List free consultation or pickup slots between two dates (at most three weeks). The studio is open Tuesday to Saturday.",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["from", "to", "kind"],
        properties: {
          from: { type: "string", format: "date", description: "First day, YYYY-MM-DD." },
          to: { type: "string", format: "date", description: "Last day, YYYY-MM-DD." },
          kind: { type: "string", enum: Object.keys(SLOT_KINDS), description: "consult or pickup." },
        },
      },
      execute: (args) => findSlots(args, book.read(), now()),
    },
    {
      name: "show_product",
      effect: "read",
      description: "Scroll the page to a product card and highlight it, so the visitor can see it. Changes no data.",
      inputSchema: { type: "object", additionalProperties: false, required: ["productId"], properties: { productId: jobProperties.productId } },
      execute: ({ productId }) => {
        page?.showProduct(productId);
        return { ok: true, shown: productId };
      },
    },
    {
      name: "fill_quote_form",
      effect: "write",
      description: "Put a job into the quote builder on the page so the visitor can see and adjust it. Returns the price the form now shows.",
      inputSchema: { type: "object", additionalProperties: false, required: ["productId", "quantity"], properties: jobProperties },
      execute: (args) => {
        const quote = quoteJob(args, now());
        if (!quote.ok) return quote;
        page?.fillQuoteForm(quote.job);
        return { ok: true, filled: quote.job, total: quote.total, readyBy: quote.readyBy };
      },
    },
    {
      name: "submit_print_request",
      effect: "irreversible",
      description: "Send a print request to the studio for a job. Uses the visitor's private contact details from 'Your details' (you never see them). Returns a request reference. The visitor confirms in the browser first.",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["productId", "quantity"],
        properties: { ...jobProperties, notes: { type: "string", maxLength: 500, description: "Notes for the studio: artwork, colours, deadline. No personal details." } },
      },
      execute: (args, ctx) => {
        const { notes, ...job } = args;
        const r = book.submitRequest(job, ctx.slyData, { notes, requestId: ctx.requestId }, now());
        page?.refresh();
        return r;
      },
      verify: (result) => book.has(result.reference),
    },
    {
      name: "book_slot",
      effect: "irreversible",
      description: "Book a free consultation or pickup slot from website_find_slots. Uses the visitor's private contact details from 'Your details'. The visitor confirms in the browser first.",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["date", "time", "kind"],
        properties: {
          date: { type: "string", format: "date", description: "Slot date, YYYY-MM-DD." },
          time: { type: "string", format: "time", description: "Slot start time, HH:MM." },
          kind: { type: "string", enum: Object.keys(SLOT_KINDS) },
        },
      },
      execute: (args, ctx) => {
        const r = book.bookSlot(args, ctx.slyData, { requestId: ctx.requestId }, now());
        page?.refresh();
        return r;
      },
      verify: (result) => book.has(result.reference),
    },
    {
      name: "inspect_agentic_site",
      effect: "read",
      description: "Read another website's public agent files (agent-manifest.json, network definitions, links.json), check them against the Open Agentic Web MVP spec and report what its agents can do and whether other sites can call them. The visitor approves the contact first.",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["url"],
        properties: { url: { type: "string", format: "uri", maxLength: 500, description: "The site, network or manifest URL." } },
      },
      timeoutMs: 30000,
      execute: async ({ url }, ctx) => {
        if (!ctx.fetchPublic) throw new Error("public fetch unavailable");
        const session = await ctx.fetchPublic(url, "read its public agent files to check them");
        return inspectSite(url, (u, opts) => session.json(u, { ...opts, purpose: "read public agent files" }));
      },
    },
  ];
}

/**
 * Module convention used by agent-manifest.json "actions.module": the runtime imports this
 * file and calls registerActions(registry). The page controller, when present, is
 * published as globalThis.larkspurPage by js/app.js.
 */
export async function registerActions(registry) {
  const { RequestBook, MemoryStorage } = await import("./js/studio.js");
  let storage;
  try { storage = globalThis.localStorage; storage.getItem("probe"); } catch { storage = new MemoryStorage(); }
  const book = globalThis.larkspurBook || new RequestBook(storage || new MemoryStorage());
  for (const def of studioActions({ book, page: globalThis.larkspurPage || null })) registry.register(def);
}
