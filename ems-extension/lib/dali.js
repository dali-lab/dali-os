const SOURCE = "education";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const isBookable = (d) =>
  isObject(d) && isObject(d.me) && Array.isArray(d.items) && d.items.every((i) => isObject(i) && typeof i.id === "string");

const isOffering = (d) =>
  isObject(d) &&
  typeof d.id === "string" &&
  typeof d.headcount === "number" &&
  Array.isArray(d.sessions) &&
  d.sessions.every((s) => isObject(s) && typeof s.sessionId === "string" && typeof s.date === "string");

const isSaveResult = (d) => isObject(d) && Array.isArray(d.saved) && Array.isArray(d.skipped);

export function createDaliClient(base, fetchImpl = fetch) {
  const root = `${base}/api/ems/sources/${SOURCE}`;

  async function call(path, init, isValid) {
    let res;
    try {
      res = await fetchImpl(`${root}${path}`, {
        credentials: "include",
        ...init,
        headers: { Accept: "application/json", ...(init?.headers ?? {}) },
      });
    } catch {
      return { ok: false, base, error: "Couldn't reach DALI OS. Check your connection and try again." };
    }
    if (res.status === 401) return { ok: false, base, signedOut: true, error: "You're not signed in to DALI OS." };
    if (res.status === 403) {
      return { ok: false, base, forbidden: true, error: "Only Core and Admin can book rooms from DALI OS." };
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const message = isObject(data) && typeof data.error === "string" ? data.error : `DALI OS returned an error (${res.status}).`;
      return { ok: false, base, status: res.status, error: message };
    }
    if (!isValid(data)) {
      return { ok: false, base, error: "DALI OS sent a response this version of the extension can't read. Update the extension." };
    }
    return { ok: true, base, data };
  }

  return {
    list: () => call("", { method: "GET" }, isBookable),
    get: (id) => call(`/${encodeURIComponent(id)}`, { method: "GET" }, isOffering),
    save: (id, body) =>
      call(
        `/${encodeURIComponent(id)}/bookings`,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
        isSaveResult,
      ),
  };
}

export async function handleDaliMessage(msg, client) {
  switch (msg?.op) {
    case "list":
      return client.list();
    case "get":
      return typeof msg.id === "string" ? client.get(msg.id) : { ok: false, error: "Missing offering id." };
    case "save":
      return typeof msg.id === "string" && isObject(msg.body)
        ? client.save(msg.id, msg.body)
        : { ok: false, error: "Missing offering id or bookings." };
    default:
      return { ok: false, error: "Unknown request." };
  }
}
