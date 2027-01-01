import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, flyPromAuth, getFlyDayByApp, getFlyEgressByApp, getFlyInventory, getFlyMachineHoursByApp, getFlyOrgMemberEmails, listMachines } from "../fly.server";

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const prom = (rows: { app?: string; v: string }[]) =>
  new Response(JSON.stringify({ data: { result: rows.map((r) => ({ metric: { app: r.app }, value: [0, r.v] })) } }));

describe("getFlyMachineHoursByApp", () => {
  it("counts running minutes per app over 24h as hours", async () => {
    fetchMock.mockResolvedValueOnce(prom([{ app: "web", v: "36.5" }, { v: "1" }]));
    expect(await getFlyMachineHoursByApp("tok", "dali")).toEqual([{ appName: "web", machineHours: 36.5 }]);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/prometheus/dali/api/v1/query");
    expect(url.searchParams.get("query")).toBe(
      "sum by (app) (sum_over_time((fly_instance_up == bool 1)[24h:1m])) / 60",
    );
  });

  it("authenticates with the FlyV1 scheme", async () => {
    fetchMock.mockResolvedValueOnce(prom([]));
    await getFlyMachineHoursByApp("fm2_abc", "dali");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toEqual({ Authorization: "FlyV1 fm2_abc" });
  });

  it("throws on a Prometheus error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 401 }));
    await expect(getFlyMachineHoursByApp("tok", "dali")).rejects.toThrow("401");
  });
});

describe("getFlyEgressByApp", () => {
  it("reads 24h edge egress per app", async () => {
    fetchMock.mockResolvedValueOnce(prom([{ app: "web", v: "1024" }]));
    expect(await getFlyEgressByApp("tok", "dali")).toEqual([{ appName: "web", egressBytes: 1024 }]);
    expect(new URL(fetchMock.mock.calls[0][0] as string).searchParams.get("query")).toBe(
      "sum by (app) (increase(fly_edge_data_out[24h]))",
    );
  });
});

describe("flyPromAuth", () => {
  it("prefixes a bare token", () => {
    expect(flyPromAuth("fm2_abc")).toBe("FlyV1 fm2_abc");
  });

  it("keeps a token pasted with its FlyV1 prefix as is", () => {
    expect(flyPromAuth("FlyV1 fm2_abc,fm2_def")).toBe("FlyV1 fm2_abc,fm2_def");
  });

  it("swaps a Bearer prefix and trims whitespace", () => {
    expect(flyPromAuth("  Bearer fo1_abc \n")).toBe("FlyV1 fo1_abc");
  });
});

describe("getFlyDayByApp", () => {
  const day = new Date("2026-10-25T00:00:00Z");
  const queries = () => fetchMock.mock.calls.map((c) => new URL(c[0] as string).searchParams);

  it("reads a whole past day ending at midnight", async () => {
    fetchMock.mockImplementation(async () => prom([]));
    await getFlyDayByApp("tok", "dali", day, new Date("2026-10-27T15:00:00Z"));
    expect(queries().map((q) => q.get("time"))).toEqual(Array(8).fill(String(Date.parse("2026-10-26T00:00:00Z") / 1000)));
    expect(queries().map((q) => q.get("query"))).toEqual([
      "sum by (app) (increase(fly_edge_http_responses_count[86400s]))",
      'sum by (app) (increase(fly_edge_http_responses_count{status=~"5.."}[86400s]))',
      "histogram_quantile(0.95, sum by (app, le) (rate(fly_app_http_response_time_seconds_bucket[86400s]))) * 1000",
      "max by (app) (max_over_time((fly_instance_memory_mem_total - fly_instance_memory_mem_available)[86400s:5m]))",
      "max by (app) (max_over_time(fly_instance_memory_mem_total[86400s:5m]))",
      "sum by (app) (sum_over_time((fly_instance_up == bool 1)[86400s:1m])) / 60",
      'sum by (app) (increase(fly_instance_cpu{mode!~"idle|iowait|steal"}[86400s])) / 100 / (sum by (app) (sum_over_time((fly_instance_up == bool 1)[86400s:1m])) * 60)',
      'max by (app) (max_over_time((sum by (app, instance) (rate(fly_instance_cpu{mode!~"idle|iowait|steal"}[5m])) / 100)[86400s:5m]))',
    ]);
  });

  it("reads today only up to now", async () => {
    fetchMock.mockImplementation(async () => prom([]));
    await getFlyDayByApp("tok", "dali", day, new Date("2026-10-25T06:00:00Z"));
    expect(queries()[0].get("time")).toBe(String(Date.parse("2026-10-25T06:00:00Z") / 1000));
    expect(queries()[0].get("query")).toContain("[21600s]");
  });

  it("reads nothing for a day that hasn't started", async () => {
    expect(await getFlyDayByApp("tok", "dali", day, new Date("2026-10-24T23:00:00Z"))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rounds counts, keeps measurements, and drops a quantile over no requests", async () => {
    fetchMock
      .mockResolvedValueOnce(prom([{ app: "web", v: "1199.6" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "2.4" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "412.5" }, { app: "worker", v: "NaN" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "500000000" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "1000000000" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "23.5" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "0.08" }]))
      .mockResolvedValueOnce(prom([{ app: "web", v: "0.21" }]));
    expect(await getFlyDayByApp("tok", "dali", day, new Date("2026-10-27T00:00:00Z"))).toEqual([
      { appName: "web", metric: "requests", value: 1200 },
      { appName: "web", metric: "errors_5xx", value: 2 },
      { appName: "web", metric: "p95_ms", value: 412.5 },
      { appName: "web", metric: "memory_peak_bytes", value: 5e8 },
      { appName: "web", metric: "memory_total_bytes", value: 1e9 },
      { appName: "web", metric: "machine_hours", value: 23.5 },
      { appName: "web", metric: "cpu_avg_cores", value: 0.08 },
      { appName: "web", metric: "cpu_peak_cores", value: 0.21 },
    ]);
  });
});

describe("createApp", () => {
  it("sends the app name in the `name` field the Machines API expects", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ id: "trails", created_at: 1 }), { status: 201 }));
    await createApp("tok", "dali-lab", "trails");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.machines.dev/v1/apps");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ name: "trails", org_slug: "dali-lab" });
  });

  it("throws when the name is taken", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: "name_taken" }), { status: 422 }));
    await expect(createApp("tok", "dali-lab", "trails")).rejects.toThrow("422");
  });
});

describe("listMachines", () => {
  const machine = (over: Record<string, unknown> = {}) => ({
    id: "m1",
    name: "web-1",
    state: "started",
    region: "iad",
    created_at: "2026-10-01T00:00:00Z",
    config: { guest: { cpu_kind: "shared", cpus: 1, memory_mb: 1024 }, services: [{ autostop: "stop" }] },
    checks: [{ name: "http", status: "passing" }],
    events: [{ timestamp: Date.parse("2026-11-28T00:00:00Z") }, { timestamp: Date.parse("2026-11-30T12:00:00Z") }],
    ...over,
  });

  it("keeps health checks, autostop and the latest event", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([machine()])));
    expect(await listMachines("tok", "web")).toEqual([
      expect.objectContaining({
        checks: [{ name: "http", status: "passing" }],
        autostop: true,
        lastEventAt: "2026-11-30T12:00:00.000Z",
      }),
    ]);
  });

  it.each([[true], ["suspend"]])("reads autostop %j as on", async (autostop) => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([machine({ config: { services: [{ autostop }] } })])));
    expect((await listMachines("tok", "web"))[0].autostop).toBe(true);
  });

  it.each([["off"], [false]])("reads autostop %j as off", async (autostop) => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([machine({ config: { services: [{ autostop }] } })])));
    expect((await listMachines("tok", "web"))[0].autostop).toBe(false);
  });

  it("copes with no checks, services or events", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ id: "m2", state: "stopped" }])));
    expect(await listMachines("tok", "web")).toEqual([
      expect.objectContaining({ checks: [], autostop: false, lastEventAt: null }),
    ]);
  });
});

describe("getFlyOrgMemberEmails", () => {
  const members = (emails: string[]) =>
    new Response(JSON.stringify({ data: { organization: { members: { edges: emails.map((email) => ({ node: { email } })) } } } }));

  it("reads lowercased member emails from the GraphQL API with the org token", async () => {
    fetchMock.mockResolvedValueOnce(members(["Ada@Example.edu", "alan@example.edu"]));
    expect(await getFlyOrgMemberEmails("tok", "trails")).toEqual(["ada@example.edu", "alan@example.edu"]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.fly.io/graphql");
    expect((init.headers as Record<string, string>).Authorization).toBe("FlyV1 tok");
    expect(JSON.parse(init.body as string).variables).toEqual({ slug: "trails" });
  });

  it("throws when Fly answers with an error or no members", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    await expect(getFlyOrgMemberEmails("tok", "trails")).rejects.toThrow("401");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { organization: null }, errors: [{}] })));
    await expect(getFlyOrgMemberEmails("tok", "trails")).rejects.toThrow("no members");
  });
});

describe("getFlyInventory members", () => {
  const route = (graphql: () => Response) =>
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("graphql")) return graphql();
      if (url.includes("/apps?")) return new Response(JSON.stringify({ apps: [{ name: "web", id: "web" }] }));
      return new Response("[]");
    });

  it("stores who is in the org", async () => {
    route(() => new Response(JSON.stringify({ data: { organization: { members: { edges: [{ node: { email: "ada@example.edu" } }] } } } })));
    expect((await getFlyInventory("tok", "trails")).memberEmails).toEqual(["ada@example.edu"]);
  });

  it("logs an app whose machines or volumes can't be read and keeps it with empty lists", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("graphql")) return new Response(JSON.stringify({ data: { organization: { members: { edges: [] } } } }));
      if (url.includes("/apps?")) return new Response(JSON.stringify({ apps: [{ name: "web", id: "web" }] }));
      return new Response("nope", { status: 500 });
    });
    const inv = await getFlyInventory("tok", "trails");
    expect(inv.apps[0]).toMatchObject({ name: "web", machines: [], volumes: [] });
    expect(error.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["infra fly machines read failed", "web"],
      ["infra fly volumes read failed", "web"],
    ]);
    error.mockRestore();
  });

  it("keeps the inventory and marks members unknown when the read fails", async () => {
    route(() => new Response("nope", { status: 500 }));
    const inv = await getFlyInventory("tok", "trails");
    expect(inv.memberEmails).toBeNull();
    expect(inv.apps).toHaveLength(1);
  });
});
