import { expect, it } from "vitest";
import { journeyTrail } from "../journey-trail";
import { journeyPath, previewPath } from "../paths";

const place = { domain: { slug: "eng" }, journey: { id: "j1", title: "J" } };

it("links the journey's name to the preview while previewing, and to the journey otherwise", () => {
  expect(journeyTrail({ ...place, preview: true }, "Module")[1].to).toBe(previewPath("eng", "j1"));
  expect(journeyTrail({ ...place, preview: false }, "Module")[1].to).toBe(journeyPath("eng", "j1"));
});
