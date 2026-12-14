import { SERVERS, serverKey } from "./lib/servers.js";

const select = document.getElementById("server");
const saved = document.getElementById("saved");

for (const [key, { label }] of Object.entries(SERVERS)) {
  const option = document.createElement("option");
  option.value = key;
  option.textContent = label;
  select.append(option);
}

chrome.storage.sync.get("server").then(({ server }) => {
  select.value = serverKey(server);
});

select.addEventListener("change", async () => {
  await chrome.storage.sync.set({ server: select.value });
  saved.textContent = `Using ${SERVERS[select.value].label}. Reopen the panel in EMS.`;
});
