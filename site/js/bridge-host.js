// Runs inside bridge.html on this origin. Shares only read actions marked availability "bridge".
import { ActionRegistry } from "../agentify/core/actions.js";
import { serveBridge } from "../agentify/core/bridge.js";
import { studioActions } from "../site-actions.js";
import { RequestBook, MemoryStorage } from "./studio.js";

let storage;
try { storage = window.localStorage; storage.getItem("probe"); } catch { storage = new MemoryStorage(); }
const registry = new ActionRegistry({ origin: location.origin });
for (const def of studioActions({ book: new RequestBook(storage) })) {
  if (def.availability === "bridge") registry.register(def);
}
serveBridge(registry);
