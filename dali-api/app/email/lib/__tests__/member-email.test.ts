import { describe, expect, it } from "vitest";

import { renderMemberEmailDocument, type MemberEmailArgs } from "~/email/lib/member-email";

const BASE = "https://os.dali.dartmouth.edu";

const ARGS: MemberEmailArgs = {
  title: "Task assigned: ship the thing",
  body: "You were assigned a task.\n\nIt is due Friday.",
  link: `${BASE}/projects/1/tasks/2`,
  linkLabel: "Open the task",
  baseUrl: BASE,
};

function links(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*href="([^"]*)"/gi)].map((m) => m[1]).sort();
}

function words(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

describe("renderMemberEmailDocument content", () => {
  it("links the CTA and the notification settings", () => {
    expect(links(renderMemberEmailDocument(ARGS).html)).toEqual([
      `${BASE}/projects/1/tasks/2`,
      `${BASE}/settings/notifications`,
    ]);
  });

  it("carries the headline and body text, with no greeting", () => {
    const document = words(renderMemberEmailDocument({ ...ARGS, firstName: "Ada" }).html);
    expect(document).not.toContain("Hi Ada");
    for (const phrase of [
      "Task assigned: ship the thing",
      "You were assigned a task.",
      "It is due Friday.",
      "Open the task",
    ]) {
      expect(document).toContain(phrase);
    }
  });

  it("drops the in-body title when the caller asks", () => {
    const document = renderMemberEmailDocument({ ...ARGS, titleInBody: false }).html;
    // Still the subject, just not repeated as a heading.
    expect(document).not.toContain("<h1");
  });

  it("omits the CTA when there is no link", () => {
    expect(links(renderMemberEmailDocument({ ...ARGS, link: null }).html)).toEqual([
      `${BASE}/settings/notifications`,
    ]);
  });
});

describe("renderMemberEmailDocument escaping", () => {
  // The fragment interpolated these raw. Names and titles come from the DB and
  // carry whatever a member or partner typed.
  it("escapes the title", () => {
    const { html } = renderMemberEmailDocument({
      ...ARGS,
      title: "<script>alert(1)</script>",
    });
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("still sanitizes a rich body", () => {
    const { html } = renderMemberEmailDocument({
      ...ARGS,
      body: null,
      bodyHtml: '<p>ok</p><script>alert(1)</script><a href="javascript:x">bad</a>',
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("ok");
  });
});

describe("renderMemberEmailDocument text part", () => {
  it("includes the CTA as a bare URL, because text has no button", () => {
    const { text } = renderMemberEmailDocument(ARGS);
    expect(text).toContain(`Open the task: ${BASE}/projects/1/tasks/2`);
  });

  it("includes the title and body, with no greeting", () => {
    const { text } = renderMemberEmailDocument({ ...ARGS, firstName: "Ada" });
    expect(text).not.toContain("Hi Ada");
    expect(text).toContain("Task assigned: ship the thing");
    expect(text).toContain("You were assigned a task.");
  });

  it("carries no markup", () => {
    const { text } = renderMemberEmailDocument({
      ...ARGS,
      body: null,
      bodyHtml: "<p>Rich <strong>body</strong> with a <em>link</em>.</p>",
    });
    expect(text).not.toMatch(/<[a-z]/i);
    expect(text).toContain("Rich body with a link.");
  });

  it("is never empty, so no send ships a blank alternative", () => {
    const { text } = renderMemberEmailDocument({
      title: "Something happened",
      baseUrl: BASE,
    });
    expect(text.trim().length).toBeGreaterThan(0);
  });
});

describe("renderMemberEmailDocument frame", () => {
  it("opens on the dali.os wordmark, then the headline in an h1", () => {
    const { html } = renderMemberEmailDocument(ARGS);
    const card = html.indexOf('class="mf-card"');
    expect(words(html.slice(html.indexOf(">", card) + 1))).toMatch(
      /^dali\.os Task assigned: ship the thing/,
    );
    expect(html).toMatch(/<h1[^>]*>Task assigned: ship the thing<\/h1>/);
  });

  it("lightens the wordmark in dark mode", () => {
    const { html } = renderMemberEmailDocument(ARGS);
    expect(html).toContain('.mf-accent:not([class^="x_"]) { color:#8fb6f2 !important; }');
    expect(html).toMatch(/class="mf-pad mf-accent"[^>]*>dali\.os</);
    expect(html).toContain('.mf-body:not([class^="x_"]) p a, .mf-body:not([class^="x_"]) li a { color:#8fb6f2 !important; }');
  });

  it("has no top bar divider, area label or eyebrow above the headline", () => {
    const { html } = renderMemberEmailDocument(ARGS);
    const card = html.indexOf('class="mf-card"');
    const top = html.slice(html.indexOf(">", card) + 1, html.indexOf("<h1"));
    expect(top).not.toContain("border-bottom");
    expect(top).not.toContain("text-transform:uppercase");
    expect(top).not.toContain("<img");
    expect(words(top)).toBe("dali.os");
  });

  it("renders the primary button with the link and label", () => {
    const { html } = renderMemberEmailDocument(ARGS);
    expect(html).toMatch(
      /<a href="https:\/\/os\.dali\.dartmouth\.edu\/projects\/1\/tasks\/2"[^>]*>Open the task<\/a>/,
    );
    expect(html).toContain("#2f5fb5");
  });

  it("falls back to the default button label", () => {
    const { html } = renderMemberEmailDocument({ title: "Hi", link: `${BASE}/x`, baseUrl: BASE });
    expect(html).toContain(">Open in DALI OS</a>");
  });

  it("ends with the footer and a settings link honouring settingsPath", () => {
    const { html } = renderMemberEmailDocument({ ...ARGS, settingsPath: "/portal/settings" });
    expect(html).toContain("Dartmouth College &middot; Hanover, NH");
    expect(html).toContain(`<a href="${BASE}/portal/settings"`);
    expect(words(html)).toContain("Notification settings");
  });

  it("omits the headline when titleInBody is false", () => {
    expect(renderMemberEmailDocument({ ...ARGS, titleInBody: false }).html).not.toContain("<h1");
  });

  it("renders none of the opt-in blocks by default", () => {
    const { html, text } = renderMemberEmailDocument(ARGS);
    expect(html).not.toContain("#00adab");
    expect(html).not.toContain("width=\"56\"");
    expect(html.match(/<img\b/g)).toHaveLength(1);
    expect(links(html)).toHaveLength(2);
    expect(text).not.toContain("wrote");
  });
});

describe("renderMemberEmailDocument opt-in blocks", () => {
  it("renders details rows and escapes them", () => {
    const { html, text } = renderMemberEmailDocument({
      ...ARGS,
      details: [
        { label: "When", value: "Mon 3pm" },
        { label: "With", value: "<script>x</script>" },
      ],
    });
    expect(html).toContain('width="56"');
    expect(words(html)).toContain("When Mon 3pm");
    expect(html).not.toContain("<script>");
    expect(text).toContain("When: Mon 3pm");
  });

  it("skips an empty details list", () => {
    expect(renderMemberEmailDocument({ ...ARGS, details: [] }).html).not.toContain('width="56"');
  });

  it("renders a quote with who wrote it and escapes the text", () => {
    const { html, text } = renderMemberEmailDocument({
      ...ARGS,
      quote: { text: "Looks <b>good</b>", by: "Bo" },
    });
    expect(html).toContain("border-left:3px solid #00adab");
    expect(words(html)).toContain("Bo wrote");
    expect(html).not.toContain("text-transform:uppercase");
    expect(html).not.toContain("<b>good");
    expect(text).toContain('Bo wrote:\n"Looks <b>good</b>"');
  });

  it("uses a given quote label over the author", () => {
    const { html } = renderMemberEmailDocument({
      ...ARGS,
      quote: { text: "Hi", by: "Bo", label: "Reply" },
    });
    expect(words(html)).toContain("Reply");
    expect(words(html)).not.toContain("Bo wrote");
  });

  it("renders a secondary button as an outlined link", () => {
    const { html, text } = renderMemberEmailDocument({
      ...ARGS,
      secondaryLink: { href: `${BASE}/rsvp/no`, label: "Not going" },
    });
    expect(links(html)).toContain(`${BASE}/rsvp/no`);
    expect(html).toContain("mf-outline");
    expect(text).toContain(`Not going: ${BASE}/rsvp/no`);
  });
});
