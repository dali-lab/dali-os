import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { InboxEmpty } from "../EmailEmptyStates";

describe("InboxEmpty", () => {
  it("asks to connect an inbox when none is connected", () => {
    const html = renderToStaticMarkup(<InboxEmpty hasInbox={false} />);
    expect(html).toContain('data-empty-state-art="inbox-tray"');
    expect(html).toContain("No inbox connected");
  });

  it("says the folder is empty when an inbox is connected", () => {
    const html = renderToStaticMarkup(<InboxEmpty hasInbox />);
    expect(html).toContain('data-empty-state-art="inbox-tray"');
    expect(html).toContain("Nothing here");
  });

  it("offers to clear a search that found nothing", () => {
    const html = renderToStaticMarkup(<InboxEmpty hasInbox onClearSearch={() => {}} />);
    expect(html).toContain("No mail matches your search");
    expect(html).toContain("Clear filters");
    expect(html).not.toContain("no mail in this folder");
  });
});
