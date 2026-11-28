#!/usr/bin/env node
// Inspect a live agentic website: node tools/inspect.mjs https://example.com/
import { inspectSite, summarizeReport } from "../site/agentify/core/inspect.js";

const url = process.argv[2];
if (!url) { console.error("Usage: node tools/inspect.mjs <site, network or manifest URL>"); process.exit(2); }
const loadJson = async (u, { optional } = {}) => {
  const res = await fetch(u, { headers: { accept: "application/json", "user-agent": "agentify-inspector/1.0" } });
  if (optional && res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
const report = await inspectSite(url, loadJson);
console.log(summarizeReport(report));
process.exit(report.ok ? 0 : 1);
