import { beforeEach, expect, it, vi } from "vitest";

vi.mock("../journeys.server", () => ({}));
vi.mock("../studio.server", () => ({}));
vi.mock("../lab-site.server", () => ({ saveMyLabSite: vi.fn() }));

import { saveMyLabSite } from "../lab-site.server";
import { progressAction } from "../progress-action.server";

const viewer = { id: "u1", isCore: false, isInstructor: false, leadDomainIds: [] };
const post = (files: string) =>
  progressAction(
    new Request("http://localhost/x", { method: "POST", body: new URLSearchParams({ intent: "lab-files-save", moduleId: "m1", files }) }),
    viewer,
    "j1",
  );

beforeEach(() => vi.mocked(saveMyLabSite).mockReset());

it("saves valid files", async () => {
  vi.mocked(saveMyLabSite).mockResolvedValue({ ok: true, siteId: "s1" });
  expect(await post('{"index.html":"hi"}')).toEqual({ ok: true, siteId: "s1" });
  expect(saveMyLabSite).toHaveBeenCalledWith(viewer, "j1", "m1", { "index.html": "hi" });
});

it.each(["not json", "[]", '{"a.js": 1}', JSON.stringify(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`f${i}`, ""])))])(
  "rejects files it can't read",
  async (files) => {
    expect(await post(files)).toMatchObject({ init: { status: 400 } });
    expect(saveMyLabSite).not.toHaveBeenCalled();
  },
);
