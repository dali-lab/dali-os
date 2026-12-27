import { describe, expect, it } from "vitest";
import { buildCardBlocks, type LinkCard } from "../card-blocks";

const ORIGIN = "https://os.example.edu";
const URL_ = `${ORIGIN}/calendar/meeting/m1`;
const at = new Date("2026-12-22T17:00:00Z");
const build = (over: Partial<LinkCard> = {}) =>
  buildCardBlocks({ kind: "Meeting", title: "Sprint planning", lines: [], ...over }, URL_, ORIGIN);
const body = (over: Partial<LinkCard>) => (build(over)[1] as { text: { text: string } }).text.text;

describe("buildCardBlocks", () => {
  it("says what kind of item it is and links the title", () => {
    const blocks = build();
    expect(blocks).toHaveLength(2);
    expect(JSON.stringify(blocks[0])).toContain("*DALI OS* · Meeting");
    expect(JSON.stringify(blocks[0])).toContain(`${ORIGIN}/icon-blue.png`);
    expect(body({})).toBe(`*<${URL_}|Sprint planning>*`);
  });

  it("joins the parts of a line and leaves out empty parts and lines", () => {
    expect(body({ lines: [["Room 1", null, "Lanternfish"], [null, undefined, ""], ["Map scope"]] })).toBe(
      `*<${URL_}|Sprint planning>*\nRoom 1 · Lanternfish\nMap scope`,
    );
  });

  it("writes times so Slack shows them in the reader's time zone, with an Eastern fallback", () => {
    const end = new Date("2026-12-22T18:00:00Z");
    const s = at.getTime() / 1000;
    expect(body({ lines: [[{ at, end }]] })).toContain(
      `<!date^${s}^{date_short} at {time}|Dec 22, 2026 at 12:00 PM> – <!date^${s + 3600}^{time}|1:00 PM>`,
    );
    expect(body({ lines: [[{ at, dayOnly: true }]] })).toContain(`<!date^${s}^{date_short}|Dec 22, 2026>`);
  });

  it("escapes text so a title can't ping a channel or add a link", () => {
    const text = body({ title: "<!channel> R&D", lines: [["<https://evil.example|hi>"]] });
    expect(text).toContain("|&lt;!channel&gt; R&amp;D>*");
    expect(text).toContain("&lt;https://evil.example|hi&gt;");
  });

  it("shortens long text", () => {
    expect(body({ title: "x", lines: [["a".repeat(500)]] }).split("\n")[1]).toBe(`${"a".repeat(199)}…`);
  });

  it("adds a second link and the picture when there are any", () => {
    expect(body({ link: { text: "Open notes", url: `${ORIGIN}/documents/d1` } })).toMatch(
      /\n\*<https:\/\/os\.example\.edu\/documents\/d1\|Open notes>\*$/,
    );
    expect(build({ imageUrl: `${ORIGIN}/p.png` })[2]).toMatchObject({ type: "image", image_url: `${ORIGIN}/p.png` });
  });
});
