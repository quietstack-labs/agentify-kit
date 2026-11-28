// Demo-mode playbooks for the Larkspur networks. They stand in for an LLM when no key
// is set: they read the request, choose tools exactly as a model would, and write the
// answer only from tool results. Prices, slots and references always come from site code.

import { isoDate } from "./studio.js";

const PRODUCT_WORDS = [
  ["business_cards", /business cards?|\bcards?\b/],
  ["riso_posters", /posters?|risograph|\briso\b/],
  ["stickers", /stickers?|labels?/],
  ["zines", /zines?|booklets?|catalogues?/],
  ["menus", /menus?/],
  ["art_prints", /art prints?|gicl[eé]e|prints? of my (art|photos?)|photo prints?/],
];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const money = (n) => `$${Number(n).toFixed(2)}`;

export function parseJob(lower) {
  const job = {};
  for (const [id, re] of PRODUCT_WORDS) if (re.test(lower)) { job.productId = id; break; }
  const qtyNear = lower.match(/(\d[\d,]*)\s*(?:x\s*)?(?:double[- ]sided\s+|single[- ]sided\s+|recycled\s+|cotton\s+|glossy?\s+|vinyl\s+|die[- ]cut\s+|a3\s+|a4\s+|a5\s+|laminated\s+|riso(?:graph)?\s+|art\s+)*(business cards?|cards?|posters?|stickers?|labels?|zines?|booklets?|menus?|prints?|copies)/);
  if (qtyNear) job.quantity = Number(qtyNear[1].replace(/,/g, ""));
  if (/recycled|\beco\b|sustainab/.test(lower)) job.paper = "recycled";
  else if (/cotton|letterpress/.test(lower)) job.paper = "cotton";
  else if (/gloss|silk/.test(lower)) job.paper = "gloss";
  if (/double[- ]sided|both sides|two[- ]sided/.test(lower)) job.doubleSided = true;
  if (/\brush\b|urgent|asap|as soon as possible/.test(lower)) job.rush = true;
  const design = lower.match(/(\d+(?:\.\d+)?)\s*h(?:ours?)? of design/);
  if (design) job.designHours = Number(design[1]);
  else if (/design help|need (?:a |the )?design|make (?:the |my )?artwork/.test(lower)) job.designHours = 1;
  return job;
}

/** Resolve a date mentioned in text, relative to today. */
export function parseDate(lower, today) {
  const iso = lower.match(/\b(20\d\d-\d\d-\d\d)\b/);
  if (iso) return iso[1];
  if (/\btoday\b/.test(lower)) return isoDate(today);
  if (/\btomorrow\b/.test(lower)) { const d = new Date(today); d.setDate(d.getDate() + 1); return isoDate(d); }
  const md = lower.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/);
  if (md) {
    const d = new Date(today.getFullYear(), MONTHS.indexOf(md[1]), Number(md[2]));
    if (d < new Date(today.getFullYear(), today.getMonth(), today.getDate())) d.setFullYear(d.getFullYear() + 1);
    return isoDate(d);
  }
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}\\b`).test(lower)) {
      const d = new Date(today);
      let delta = (i - d.getDay() + 7) % 7;
      if (delta === 0) delta = 7;
      if (new RegExp(`next\\s+${WEEKDAYS[i]}`).test(lower) && delta < 7 && /next week/.test(lower)) delta += 7;
      d.setDate(d.getDate() + delta);
      return isoDate(d);
    }
  }
  return null;
}

export function parseTime(lower) {
  const m = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) || lower.match(/\b(\d{1,2}):(\d{2})\b/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] || "00";
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${min}`;
}

export function intents(lower) {
  return {
    inspect: /https?:\/\/\S+/.test(lower) && /inspect|check|trust|verify|audit|conform|agentic|capabilit|safe|what can/.test(lower),
    delivery: /deliver|courier|\bship|send (?:it|them) to/.test(lower),
    slots: /slot|appointment|consult|availab|pick ?up|collect|when can i (?:come|drop)/.test(lower),
    book: /\bbook\b|reserve|\bhold\b|schedule/.test(lower),
    order: /\border\b|submit|send (?:the |a |my )?request|go ahead|place (?:it|the)/.test(lower),
    fill: /\bform\b|\bfill\b|quote builder|put (?:it|that|this)|set (?:it )?up/.test(lower),
    quote: /quote|price|cost|how much|estimate|budget|\$/.test(lower),
    catalog: /what (?:do|can) you (?:print|make|do)|products|catalog|options|recommend|which paper|papers|eco|show me|suggest|best for/.test(lower),
  };
}

function urlIn(text) {
  const m = text.match(/https?:\/\/[^\s)>"']+/);
  return m ? m[0].replace(/[.,;]+$/, "") : null;
}

function quoteTable(q) {
  const rows = q.lines.map((l) => `| ${l.label} | ${money(l.amount)} |`).join("\n");
  return `| Item | Amount |\n| --- | ---: |\n${rows}\n| **Total** | **${money(q.total)}** |`;
}

function statusLine(c, what) {
  if (!c) return "";
  if (c.status === "cancelled") return `You declined ${what}, so nothing changed.`;
  if (c.status === "unknown") return `I can't tell whether ${what} went through (${c.error}). Please check "Your requests" on the page before trying again.`;
  if (c.status === "error") return `${what} did not run: ${c.error}`;
  if (c.result?.ok === false) return `The studio refused ${what}: ${c.result.reason}`;
  return "";
}

export function createStudioPlaybooks({ now = () => new Date() } = {}) {
  return {
    studio_concierge(st) {
      const it = intents(st.lower);
      if (st.step === 0) {
        const calls = [];
        const job = parseJob(st.lower);
        if (it.inspect) calls.push({ name: "trust_inspector", args: { request: st.text } });
        if (it.quote || it.fill || it.order || (job.productId && job.quantity)) calls.push({ name: "quote_builder", args: { request: st.text } });
        if (it.slots || (it.book && !it.order)) calls.push({ name: "scheduler", args: { request: st.text } });
        if (it.delivery) {
          const zip = st.text.match(/\b(\d{5})\b(?!\s*(?:cards?|posters?|stickers?))/);
          const speed = /same[- ]day|today|urgent|asap/.test(st.lower) ? "same-day" : "next-day";
          const size = job.quantity && job.quantity > 500 ? "medium box" : "small parcel";
          calls.push({ name: "swift_courier", args: { request: `Quote a ${speed} delivery of one ${size} from postcode 97209 to postcode ${zip ? zip[1] : "unknown"}.` } });
        }
        if ((it.catalog || !calls.length) && !it.inspect) calls.unshift({ name: "catalog_guide", args: { request: st.text } });
        return { calls };
      }
      const parts = [];
      for (const c of st.calls) {
        if (c.status === "succeeded" && c.result?.answer) {
          parts.push(c.name === "swift_courier" ? `**From our delivery partner, Swift Courier** (a separate agentic site, run here with your approval):\n\n${c.result.answer}` : c.result.answer);
        } else if (c.status === "cancelled") parts.push(c.name === "swift_courier" ? "You chose not to contact Swift Courier, so I didn't ask for a delivery quote. Pickup at the studio is always free." : `${c.name} was skipped.`);
        else parts.push(`${c.name.replace(/_/g, " ")} was unavailable: ${c.error}`);
      }
      return { text: parts.join("\n\n") };
    },

    catalog_guide(st) {
      const job = parseJob(st.lower);
      const it = intents(st.lower);
      if (st.step === 0) {
        const keywords = [];
        if (/caf[eé]|restaurant|brunch|bar\b/.test(st.lower)) keywords.push("menus", "cafés");
        if (/gig|event|market|concert|show\b/.test(st.lower)) keywords.push("posters", "events");
        if (/packag|merch|laptop|brand/.test(st.lower)) keywords.push("stickers", "packaging", "branding");
        if (/photo|artist|gallery|gift/.test(st.lower)) keywords.push("art", "photography");
        if (/portfolio|zine|catalog/.test(st.lower)) keywords.push("booklets");
        if (job.productId && !keywords.length) keywords.push(job.productId.replace(/_/g, " "));
        const needBy = parseDate(st.lower, now());
        if (!keywords.length && !it.catalog) return { calls: [{ name: "website_get_studio_info", args: {} }] };
        if (!keywords.length) return { calls: [{ name: "website_get_studio_info", args: {} }] };
        const args = { query: keywords.join(" ") };
        if (/recycled|\beco\b|sustainab|cotton/.test(st.lower)) args.eco = true;
        if (needBy && /by|before|need/.test(st.lower)) args.needBy = needBy;
        return { calls: [{ name: "website_search_catalog", args }] };
      }
      const search = st.called("website_search_catalog");
      const info = st.called("website_get_studio_info");
      const shown = st.called("website_show_product");
      const list = search?.result?.matches || info?.result?.products || [];
      if (st.step === 1 && list.length && !shown && st.tools.has("website_show_product")) {
        return { calls: [{ name: "website_show_product", args: { productId: list[0].id } }] };
      }
      if (!list.length) return { text: "Nothing in the studio's catalog matches that. We print business cards, riso posters, stickers, zines, café menus and art prints; tell me what it's for and I'll suggest one." };
      const lines = list.slice(0, 6).map((p) => `- **${p.name}**: ${p.blurb} From ${money(p.fromPrice)} for ${p.fromQuantity}, ready in ${p.turnaroundBusinessDays} business days.`);
      const lead = search ? "Here's what fits:" : "Here's what Larkspur prints:";
      const tail = shown ? `\n\nI've highlighted **${list[0].name}** on the page. Ask me for a quote with a quantity, e.g. "quote 250 of them on recycled paper".` : "";
      return { text: `${lead}\n${lines.join("\n")}${tail}` };
    },

    quote_builder(st) {
      const it = intents(st.lower);
      const job = parseJob(st.lower);
      const quote = st.called("website_quote_job");
      const fill = st.called("website_fill_quote_form");
      const submit = st.called("website_submit_print_request");
      if (st.step === 0) {
        if (!job.productId) return { text: "Which product should I price: business cards, posters, stickers, zines, menus or art prints? Include a quantity too." };
        if (!job.quantity) return { calls: [{ name: "website_search_catalog", args: { query: job.productId.replace(/_/g, " ") } }] };
        return { calls: [{ name: "website_quote_job", args: job }] };
      }
      if (!quote) {
        const p = st.called("website_search_catalog")?.result?.matches?.[0];
        return { text: p ? `How many ${p.name.toLowerCase()} do you need? They come in ${p.minQuantity} to ${p.maxQuantity}, from ${money(p.fromPrice)} for ${p.minQuantity}.` : "How many do you need?" };
      }
      if (quote.status !== "succeeded" || quote.result?.ok === false) return { text: statusLine(quote, "the quote") || "I couldn't price that." };
      const q = quote.result;
      if ((it.fill || it.order) && !fill) return { calls: [{ name: "website_fill_quote_form", args: q.job }] };
      if (it.order && fill?.status === "succeeded" && !submit) {
        const notes = /notes?:\s*(.+)$/i.exec(st.text)?.[1]?.slice(0, 200) || "Requested through the studio assistant.";
        return { calls: [{ name: "website_submit_print_request", args: { ...q.job, notes } }] };
      }
      const out = [`**${q.product}**, ${q.job.quantity} pcs: ${money(q.total)} (${money(q.perUnit)} each), ready by **${q.readyBy}** (${q.turnaroundBusinessDays} business days).`, "", quoteTable(q)];
      if (q.ecoPaper) out.push("", "This paper is recycled or cotton: a lower-impact choice.");
      if (fill) out.push("", statusLine(fill, "filling the quote builder") || "I've put this job in the quote builder on the page, so you can tweak it there.");
      if (submit) {
        const s = submit.result;
        const line = statusLine(submit, "sending the request");
        out.push("", line || `Request sent. Your reference is **${s.reference}** (status: ${s.status}). ${s.next}${submit.receipt?.outcome === "verified" ? " I checked: it's in the studio's request book." : ""}`);
      } else if (!it.order) {
        out.push("", "Say \"order it\" when you're happy and I'll send the request (you'll confirm in the browser first).");
      }
      return { text: out.join("\n") };
    },

    scheduler(st) {
      const it = intents(st.lower);
      const today = now();
      const kind = /pick ?up|collect/.test(st.lower) ? "pickup" : "consult";
      const date = parseDate(st.lower, today);
      const time = parseTime(st.lower);
      const slots = st.called("website_find_slots");
      const booking = st.called("website_book_slot");
      if (st.step === 0) {
        const from = date || isoDate(today);
        const end = new Date(date ? new Date(date + "T00:00:00") : today);
        end.setDate(end.getDate() + (date ? 0 : 7));
        return { calls: [{ name: "website_find_slots", args: { from, to: isoDate(end), kind } }] };
      }
      if (slots.status !== "succeeded" || slots.result?.ok === false) return { text: statusLine(slots, "the slot search") };
      const days = slots.result.days;
      if (!days.length) return { text: `No free ${kind === "consult" ? "consultation" : "pickup"} slots ${date ? `on ${date}` : "in the next week"}. The studio is open ${slots.result.hours}.` };
      if (it.book && !booking) {
        const day = days[0];
        const chosen = time && day.times.includes(time) ? time : day.times[0];
        return { calls: [{ name: "website_book_slot", args: { date: day.date, time: chosen, kind } }] };
      }
      if (booking) {
        const line = statusLine(booking, "the booking");
        if (line) return { text: line };
        const b = booking.result;
        const note = time && b.time !== time ? ` (${time} was taken, so I picked the nearest free time)` : "";
        return { text: `Booked: **${b.kind}** on **${b.date} at ${b.time}**${note}. Reference **${b.reference}**, at ${b.where}.${booking.receipt?.outcome === "verified" ? " Confirmed in the studio's calendar." : ""}` };
      }
      const list = days.slice(0, 4).map((d) => `- **${d.weekday} ${d.date}**: ${d.times.slice(0, 6).join(", ")}${d.times.length > 6 ? ", ..." : ""}`);
      return { text: `Free ${slots.result.label.toLowerCase()} slots:\n${list.join("\n")}\n\nTell me which one and say "book it".` };
    },

    trust_inspector(st) {
      const url = urlIn(st.text);
      const done = st.called("website_inspect_agentic_site");
      if (st.step === 0) {
        if (!url) return { text: "Give me the address of an agentic website and I'll check its public agent files." };
        return { calls: [{ name: "website_inspect_agentic_site", args: { url } }] };
      }
      if (done.status === "cancelled") return { text: "You declined contacting that site, so I didn't check it." };
      if (done.status !== "succeeded") return { text: `I couldn't check it: ${done.error}` };
      const r = done.result;
      const passed = r.checks.filter((c) => c.status === "pass").length;
      const failed = r.checks.filter((c) => c.status === "fail");
      const out = [`**${r.brand || r.base || url}**: ${r.ok ? "conforms to the MVP spec" : "has conformance problems"} (${passed}/${r.checks.length} checks pass, score ${r.score}).`];
      if (failed.length) out.push(...failed.map((c) => `- Fails: ${c.label}. ${c.detail}`));
      for (const n of r.networks) {
        out.push(`- Network **${n.name}** (${n.valid ? "valid" : "invalid"}): ${n.description || "no description"}`);
        if (n.agents?.length) out.push(`  Agents: ${n.agents.map((a) => a.name).join(", ")}.`);
        if (n.peers?.length) out.push(`  Calls other sites: ${n.peers.join(", ")}.`);
      }
      if (r.actions?.tools?.length) out.push(`- Site actions: ${r.actions.tools.join(", ")}${r.actions.bridge ? " (some shared with partners via a bridge)" : ""}.`);
      if (r.callableBy?.length) out.push(`- Other agentic sites can call it at: ${r.callableBy.join(", ")}`);
      return { text: out.join("\n") };
    },

    // Front agent of the Swift Courier peer network. In demo mode it reads the rate card
    // from its own published instructions (the system message), as a model would.
    courier_dispatch(st) {
      const zones = [...st.system.matchAll(/Zone (\w) \(postcodes starting ([\d, ]+)\): same-day \$(\d+(?:\.\d+)?), next-day \$(\d+(?:\.\d+)?)/g)]
        .map((m) => ({ zone: m[1], prefixes: m[2].split(/,\s*/).map((s) => s.trim()), same: Number(m[3]), next: Number(m[4]) }));
      const to = st.text.match(/to postcode (\d{5})/)?.[1] || st.text.match(/\b(\d{5})\b(?![\s\S]*\b\d{5}\b)/)?.[1];
      if (!to || to === "97209") return { text: "Swift Courier needs a destination postcode to quote. Pickup from the studio is free." };
      const z = zones.find((x) => x.prefixes.some((p) => to.startsWith(p)));
      if (!z) return { text: `Swift Courier doesn't deliver to ${to}; we cover postcodes starting ${zones.flatMap((x) => x.prefixes).join(", ")}.` };
      const box = /medium box/.test(st.text) ? 1.5 : 1;
      const same = (z.same * box).toFixed(2);
      const next = (z.next * box).toFixed(2);
      return { text: `Zone ${z.zone} (${to}): same-day **$${same}** (book before 13:00) or next-day **$${next}**${box > 1 ? " for a medium box" : ""}. Book on the Swift Courier site; we never need your name until you book there.` };
    },
  };
}
