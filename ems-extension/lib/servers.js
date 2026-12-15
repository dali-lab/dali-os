export const SERVERS = {
  production: { label: "Production", base: "https://os.dali.dartmouth.edu" },
  staging: { label: "Staging", base: "https://os-staging.dali.dartmouth.edu" },
  local: { label: "Local (localhost:3001)", base: "http://localhost:3001" },
};

export const DEFAULT_SERVER = "production";

export function serverKey(value) {
  return typeof value === "string" && Object.hasOwn(SERVERS, value) ? value : DEFAULT_SERVER;
}

export function baseFor(value) {
  return SERVERS[serverKey(value)].base;
}
