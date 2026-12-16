export const SERVERS = {
  production: { label: "Production", base: "https://os.dali.dartmouth.edu" },
  staging: { label: "Staging", base: "https://os-staging.dali.dartmouth.edu" },
  local: { label: "Local (localhost:3001)", base: "http://localhost:3001" },
};

export const DEFAULT_SERVER = "production";

function hostPattern(base) {
  const { protocol, hostname } = new URL(base);
  return `${protocol}//${hostname}/*`;
}

export function availableServers(hostPermissions = []) {
  const keys = Object.keys(SERVERS).filter((key) => hostPermissions.includes(hostPattern(SERVERS[key].base)));
  return keys.includes(DEFAULT_SERVER) ? keys : [DEFAULT_SERVER, ...keys];
}

export function serverKey(value, available = Object.keys(SERVERS)) {
  return typeof value === "string" && Object.hasOwn(SERVERS, value) && available.includes(value) ? value : DEFAULT_SERVER;
}

export function baseFor(value, available) {
  return SERVERS[serverKey(value, available)].base;
}
