import { SERVERS, availableServers, serverKey } from "./lib/servers.js";

const select = document.getElementById("server");
const saved = document.getElementById("saved");
const available = availableServers(chrome.runtime.getManifest().host_permissions);
if (available.length < 2) select.closest("label").hidden = true;

for (const key of available) {
  const { label } = SERVERS[key];
  const option = document.createElement("option");
  option.value = key;
  option.textContent = label;
  select.append(option);
}

const dryRun = document.getElementById("dryRun");

chrome.storage.sync.get(["server", "dryRun"]).then(({ server, dryRun: dry }) => {
  select.value = serverKey(server, available);
  dryRun.checked = dry !== false;
});

dryRun.addEventListener("change", async () => {
  await chrome.storage.sync.set({ dryRun: dryRun.checked });
  saved.textContent = dryRun.checked ? "Dry run is on. Nothing is sent to EMS." : "Dry run is off. Create reservation books for real.";
});

select.addEventListener("change", async () => {
  await chrome.storage.sync.set({ server: select.value });
  saved.textContent = `Using ${SERVERS[select.value].label}. Reopen the panel in EMS.`;
});
