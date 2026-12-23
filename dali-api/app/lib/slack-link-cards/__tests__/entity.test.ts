import { describe, expect, it } from "vitest";
import { buildEntity } from "../entity";

const target = { kind: "document", id: "d1" } as const;
const origin = "https://os.example.edu";
const at = new Date("2026-12-22T17:00:00Z");

describe("buildEntity", () => {
  it("puts only the title, date and project on a card, tied to the exact URL that was posted", () => {
    const entity = buildEntity({
      target,
      card: { title: "Winter scope", date: { label: "Meeting", at }, project: "Lanternfish" },
      origin,
      postedUrl: `${origin}/documents/d1/public`,
    });
    expect(entity).toMatchObject({
      external_ref: { id: "document:d1", type: "document" },
      url: `${origin}/documents/d1`,
      app_unfurl_url: `${origin}/documents/d1/public`,
      entity_payload: { attributes: { title: { text: "Winter scope" }, display_type: "Document" } },
    });
    expect(entity.entity_payload.custom_fields).toEqual([
      { key: "date", label: "Meeting", type: "slack#/types/timestamp", value: at.getTime() / 1000 },
      { key: "project", label: "Project", type: "string", value: "Lanternfish" },
    ]);
  });

  it("adds the panel's fields in order and leaves out empty ones", () => {
    const { custom_fields, display_order } = buildEntity({
      target,
      card: { title: "T" },
      details: {
        facts: [{ label: "Assigned to", value: "Ada" }, { label: "Location", value: null }],
        summary: "x".repeat(2000),
        decisions: ["Ship it", "Drop search"],
        tasks: [],
      },
      origin,
    }).entity_payload;
    expect(display_order).toEqual(["assigned_to", "summary", "decisions"]);
    expect(custom_fields?.map((f) => f.key)).toEqual(display_order);
    expect(String(custom_fields?.[1].value)).toHaveLength(1500);
    expect(custom_fields?.[2]).toMatchObject({ value: "• Ship it\n• Drop search", long: true });
  });
});
