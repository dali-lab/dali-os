import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { featureFlag: { findMany: vi.fn(async () => []) } },
}));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "om-1", deduped: false })),
  drainNow: vi.fn(async () => {}),
}));
vi.mock("~/lib/app-env", () => ({
  getFrontendUrl: vi.fn(() => "https://os.dali.dartmouth.edu"),
  getAppEnv: vi.fn(() => "prod"),
  PARTNERS_FROM_EMAIL: "partners@dali.dartmouth.edu",
}));
vi.mock("~/lib/feature-flags.server", () => ({
  isFeatureEnabledForEveryone: vi.fn(async () => true),
}));
vi.mock("~/lib/api-key-auth.server", () => ({ authenticateApiKey: vi.fn() }));

import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { authenticateApiKey } from "~/lib/api-key-auth.server";
import { apiError } from "~/lib/api-v1.server";
import { handleWebsiteMeetingRequest } from "../public-meeting-request.server";

const mockEnqueue = enqueueOutbound as unknown as ReturnType<typeof vi.fn>;
const mockFlag = isFeatureEnabledForEveryone as unknown as ReturnType<typeof vi.fn>;

const mockAuth = authenticateApiKey as unknown as ReturnType<typeof vi.fn>;
const KEY = "dali_sak_publicsitekey";
const body = {
  name: "Jordan Lee",
  email: "jordan@example.com",
  org: "Geisel",
  project: "Smart Microscope",
  need: "Light, steady upkeep (about 2 hrs/week)",
  plan: "Maintenance",
  payer: "Dartmouth department",
  notes: "Hoping to start in Winter.",
};

function req(payload: unknown, opts: { key?: string | null; method?: string; raw?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = opts.key === undefined ? KEY : opts.key;
  if (key) headers.Authorization = `Bearer ${key}`;
  return new Request("http://localhost/api/v1/public/partner-meeting-requests", {
    method: opts.method ?? "POST",
    headers,
    body: (opts.method ?? "POST") === "POST" ? (opts.raw ?? JSON.stringify(payload)) : undefined,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFlag.mockResolvedValue(true);
  mockAuth.mockImplementation(async (request: Request) =>
    request.headers.get("Authorization") === `Bearer ${KEY}`
      ? { ok: true }
      : { ok: false, response: apiError(401, "This API key is not valid.") },
  );
});

describe("POST /api/v1/public/partner-meeting-requests", () => {
  it("emails partners@ from the Partners sender with the request details", async () => {
    const res = await handleWebsiteMeetingRequest(req(body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    const mail = mockEnqueue.mock.calls[0][0];
    expect(mail).toMatchObject({
      channel: "email",
      purpose: "Partners",
      target: "partners@dali.dartmouth.edu",
      dedupKey: null,
      eventType: "partner.website_meeting_request",
    });
    expect(mail.subject).toBe("Meeting request: Jordan Lee (Geisel)");
    for (const v of ["jordan@example.com", "Smart Microscope", "Maintenance", "Dartmouth department", "Hoping to start in Winter."]) {
      expect(mail.bodyHtml).toContain(v);
      expect(mail.bodyText).toContain(v);
    }
    expect(mail.bodyHtml).toContain("mailto:jordan%40example.com");
    expect(drainNow).toHaveBeenCalledWith(["om-1"]);
  });

  it("treats a request without wantsMeeting as a meeting request", async () => {
    await handleWebsiteMeetingRequest(req(body));
    const mail = mockEnqueue.mock.calls[0][0];
    expect(mail.subject).toMatch(/^Meeting request:/);
    expect(mail.eventType).toBe("partner.website_meeting_request");
  });

  it("emails partners@ about requests that don't want to meet, marked as support requests", async () => {
    const res = await handleWebsiteMeetingRequest(
      req({ ...body, plan: "Hosting", wantsMeeting: false, billing: "Annually", addons: ["Database Hosting", "Priority Support"] }),
    );
    expect(res.status).toBe(200);
    const mail = mockEnqueue.mock.calls[0][0];
    expect(mail.target).toBe("partners@dali.dartmouth.edu");
    expect(mail.subject).toBe("Support request: Jordan Lee (Geisel)");
    expect(mail.eventType).toBe("partner.website_support_request");
    expect(mail.bodyHtml).toContain("They don't need a call.");
    expect(mail.bodyHtml).toContain("Annually");
    expect(mail.bodyHtml).toContain("Database Hosting, Priority Support");
    expect(mail.bodyHtml).not.toContain("Reply to set up a time");
  });

  it("marks meeting requests and lists billing only when sent", async () => {
    await handleWebsiteMeetingRequest(req({ ...body, wantsMeeting: true }));
    const mail = mockEnqueue.mock.calls[0][0];
    expect(mail.subject).toBe("Meeting request: Jordan Lee (Geisel)");
    expect(mail.bodyHtml).toContain("Reply to set up a time");
    expect(mail.bodyHtml).not.toContain(">Billing<");
    expect(mail.bodyHtml).not.toContain(">Add-ons<");
  });

  it("escapes add-ons", async () => {
    await handleWebsiteMeetingRequest(req({ ...body, wantsMeeting: false, addons: ["<img src=x>"] }));
    const mail = mockEnqueue.mock.calls[0][0];
    expect(mail.bodyHtml).not.toContain("<img src=x>");
    expect(mail.bodyHtml).toContain("&lt;img src=x&gt;");
  });

  it("escapes what the partner typed", async () => {
    await handleWebsiteMeetingRequest(
      req({ ...body, name: "<b>Eve</b>", org: "A & B", notes: "<script>x</script>" }),
    );
    const mail = mockEnqueue.mock.calls[0][0];
    expect(mail.bodyHtml).not.toContain("<b>Eve</b>");
    expect(mail.bodyHtml).not.toContain("<script>");
    expect(mail.bodyHtml).toContain("&lt;b&gt;Eve&lt;/b&gt;");
    expect(mail.bodyHtml).toContain("A &amp; B");
  });

  it("leaves out the notes block when there are no notes", async () => {
    const { notes: _notes, ...noNotes } = body;
    await handleWebsiteMeetingRequest(req(noNotes));
    expect(mockEnqueue.mock.calls[0][0].bodyHtml).not.toContain("white-space:pre-wrap");
  });

  it("rejects a missing or wrong key without sending", async () => {
    expect((await handleWebsiteMeetingRequest(req(body, { key: null }))).status).toBe(401);
    expect((await handleWebsiteMeetingRequest(req(body, { key: "dali_sak_wrong" }))).status).toBe(401);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("asks for a public_site key and ignores the old shared-secret header", async () => {
    const legacy = new Request("http://localhost/api/v1/public/partner-meeting-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-showcase-secret": "anything" },
      body: JSON.stringify(body),
    });
    expect((await handleWebsiteMeetingRequest(legacy)).status).toBe(401);
    expect(mockAuth).toHaveBeenCalledWith(legacy, { surface: "public" });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("returns 404 and sends nothing when the flag is off", async () => {
    mockFlag.mockResolvedValue(false);
    expect((await handleWebsiteMeetingRequest(req(body))).status).toBe(404);
    expect(mockFlag).toHaveBeenCalledWith("website-meeting-requests", expect.any(Request));
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("rejects invalid bodies", async () => {
    for (const bad of [
      { ...body, email: "not-an-email" },
      { ...body, name: "" },
      { ...body, project: "x".repeat(201) },
      { ...body, notes: "x".repeat(4001) },
      { name: "Only a name" },
      { ...body, wantsMeeting: "yes" },
      { ...body, addons: "Database Hosting" },
    ]) {
      expect((await handleWebsiteMeetingRequest(req(bad))).status).toBe(400);
    }
    expect((await handleWebsiteMeetingRequest(req(null, { raw: "{not json" }))).status).toBe(400);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("only accepts POST", async () => {
    expect((await handleWebsiteMeetingRequest(req(null, { method: "GET" }))).status).toBe(405);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});
