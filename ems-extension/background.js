// DALI OS calls run here, not in the content script: a content script's fetch
// counts as the EMS page's, so Chrome would drop the SameSite=Lax DALI session
// cookie. The worker runs on the extension's origin with host_permissions for
// DALI, so the cookie goes along and CORS doesn't apply.
import { createDaliClient, handleDaliMessage } from "./lib/dali.js";
import { availableServers, baseFor } from "./lib/servers.js";

const available = availableServers(chrome.runtime.getManifest().host_permissions);

async function client() {
  const { server } = await chrome.storage.sync.get("server");
  return createDaliClient(baseFor(server, available));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !msg || msg.type !== "ems:dali") return false;
  client()
    .then((c) => handleDaliMessage(msg, c))
    .then(sendResponse, () => sendResponse({ ok: false, error: "Something went wrong in the extension." }));
  return true;
});

// For testing from this worker's DevTools console, e.g.
//   await daliDev.save("offering-id", { emsReservationId: 1, sessions: [...] })
self.daliDev = {
  list: async () => (await client()).list(),
  get: async (id) => (await client()).get(id),
  save: async (id, body) => (await client()).save(id, body),
};
