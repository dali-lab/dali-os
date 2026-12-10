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
});
