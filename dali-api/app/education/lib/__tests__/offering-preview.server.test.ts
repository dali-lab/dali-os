import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ find: vi.fn(), render: vi.fn(), getObject: vi.fn(), s3: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ getObjectWithMetadata: h.getObject, isS3Configured: h.s3 }));
vi.mock("~/lib/db.server", () => ({ prisma: { educationOffering: { findUnique: h.find } } }));
vi.mock("~/lib/app-env", () => ({ getFrontendUrl: () => "https://os.test" }));
vi.mock("~/lib/preview-image/preview-image.server", async () => ({
  getPreviewImage: h.render,
  previewImageResponse: (png: Buffer | null) => new Response(null, { status: png ? 200 : 503 }),
}));

import { COVER_PATTERNS } from "~/components/cover/CoverPattern";
import { offeringPreviewFor } from "../offering-preview.server";
import { loader } from "../../routes/education.$offeringId.preview-image";

const offering = {
  id: "o1",
  title: "Intro to Figma",
  type: "Workshop",
  status: "Published",
  startsAt: new Date("2027-01-12T17:00:00Z"),
  endsAt: new Date("2027-02-09T17:00:00Z"),
  registrationOpensAt: new Date("2026-12-01T17:00:00Z"),
  registrationClosesAt: new Date("2027-01-08T17:00:00Z"),
  requiresReview: false,
  coverUrl: null as string | null,
  sessions: [
    { datetime: new Date("2027-01-12T22:00:00Z"), location: "Room 101" },
    { datetime: new Date("2027-02-09T22:00:00Z"), location: null },
  ],
};
const image = async () => ((await loader({ params: { offeringId: "o1" } } as never)) as Response).status;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-23T17:00:00Z") });
  h.find.mockResolvedValue(offering);
  h.render.mockResolvedValue(Buffer.from("png"));
  h.s3.mockReturnValue(true);
});
afterEach(() => vi.useRealTimers());

describe("offeringPreviewFor", () => {
  it.each(["/education/o1", "/portal/education/o1", "/portal/education/o1/apply", "/education/o1?ref=mail"])("describes %s", async (next) => {
    expect(await offeringPreviewFor(next)).toMatchObject({
      title: "Intro to Figma",
      description: "Workshop · Jan 12 to Feb 9 · Tuesdays, 5:00 PM · Sign up by Fri, Jan 8",
      image: { url: expect.stringMatching(/^https:\/\/os\.test\/education\/o1\/preview\.png\?v=\w{16}$/) },
    });
    expect(h.find.mock.calls[0][0].where).toEqual({ id: "o1" });
  });

  it.each([null, "/", "/projects/o1", "/education/o1/hub", "/education/manage/o1", "/education/o1/assignments/a1"])(
    "looks nothing up for %s",
    async (next) => {
      expect(await offeringPreviewFor(next)).toBeNull();
      expect(h.find).not.toHaveBeenCalled();
    },
  );

  it("follows the sign-up window, in the words the offering page uses", async () => {
    const text = async (row: object) => {
      h.find.mockResolvedValue({ ...offering, ...row });
      return (await offeringPreviewFor("/education/o1"))?.description;
    };
    expect(await text({ requiresReview: true })).toContain("Apply by Fri, Jan 8");
    expect(await text({ registrationOpensAt: new Date("2027-01-02T17:00:00Z") })).toContain("Opens Sat, Jan 2");
    expect(await text({ sessions: offering.sessions.slice(0, 1) })).toBe("Workshop · Jan 12 · Tuesday, 5:00 PM · Sign up by Fri, Jan 8");
    vi.setSystemTime(new Date("2027-01-09T17:00:00Z"));
    expect(await text({})).toContain("Sign-ups closed");
  });
});

describe("offerings that aren't public", () => {
  it.each([
    ["a draft", { ...offering, status: "Draft" }],
    ["archived", { ...offering, status: "Archived" }],
    ["without a schedule", { ...offering, startsAt: null }],
    ["missing", null],
  ])("show nothing when %s", async (_, row) => {
    h.find.mockResolvedValue(row);
    expect(await offeringPreviewFor("/education/o1")).toBeNull();
    expect(await image()).toBe(404);
    expect(h.render).not.toHaveBeenCalled();
  });
});

describe("the picture", () => {
  const draw = async (row: object) => {
    h.find.mockResolvedValue({ ...offering, ...row });
    expect(await image()).toBe(200);
    const { markup, version, kind } = h.render.mock.lastCall![0];
    expect(kind).toBe("offering");
    return { html: (await markup()) as string, version };
  };

  it("draws the offering's details, escaped, and gets a new address when they change", async () => {
    const before = await draw({});
    const after = await draw({ title: "HTML <& you>" });
    expect(after.html).toContain("HTML &lt;&amp; you&gt;");
    for (const text of ["Jan 12 to Feb 9 · Tuesdays, 5:00 PM", "Sign up by Fri, Jan 8", "Workshop", "2 sessions", "Room 101"]) {
      expect(after.html).toContain(text);
    }
    expect(after.version).not.toBe(before.version);
  });

  it("uses the chosen built-in cover, with every color it needs", async () => {
    const poster = COVER_PATTERNS.find((p) => p.id === "poster")!;
    const { html } = await draw({ coverUrl: "pattern:poster" });
    expect(html).toContain(poster.ground);
    const defined = new Set([...html.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
    for (const [, name] of html.matchAll(/var\((--[\w-]+)\)/g)) expect(defined).toContain(name);
  });

  const photoKey = "uploads/offering-covers/poster.webp";

  it("shows the uploaded cover photo", async () => {
    h.getObject.mockResolvedValue({ body: Buffer.from("photo"), metadata: {} });
    const { html } = await draw({ coverUrl: photoKey });
    expect(h.getObject).toHaveBeenCalledWith(photoKey);
    expect(html).toContain(`<img src="data:image/webp;base64,${Buffer.from("photo").toString("base64")}"`);
  });

  it.each([
    ["the photo is gone", photoKey, true],
    ["storage isn't set up", photoKey, false],
    ["the cover isn't an offering's own image", "uploads/receipts/r1.png", true],
    ["the file isn't an image", "uploads/offering-covers/a.svg", true],
  ])("draws a pattern when %s", async (_, coverUrl, configured) => {
    h.s3.mockReturnValue(configured);
    h.getObject.mockResolvedValue(null);
    const { html } = await draw({ coverUrl });
    expect(COVER_PATTERNS.some((p) => html.includes(p.ground))).toBe(true);
    if (coverUrl !== photoKey || !configured) expect(h.getObject).not.toHaveBeenCalled();
  });

  it("doesn't settle for a pattern when storage fails, so the photo shows next time", async () => {
    h.getObject.mockRejectedValue(new Error("storage down"));
    h.find.mockResolvedValue({ ...offering, coverUrl: photoKey });
    await image();
    await expect(h.render.mock.lastCall![0].markup()).rejects.toThrow("storage down");
  });

  it("answers 503 when it can't be drawn", async () => {
    h.render.mockResolvedValue(null);
    expect(await image()).toBe(503);
  });
});
