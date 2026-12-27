// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { link } from "./fixtures";
import { mount, unmount } from "./dom-utils";
import { UnavailablePage } from "../Unavailable";
import { GuestNotFound } from "../GuestNotFound";

afterEach(unmount);

describe("paused link", () => {
  it("explains the pause and offers the booking page and email", () => {
    const el = mount(
      <UnavailablePage link={link} host={{ name: "Ada Lovelace", email: "ada@dali.example.edu", bookingPageUrl: "https://x.test/book/ada" }} />,
    );
    expect(el.textContent).toContain("This link isn't taking bookings right now");
    expect(el.textContent).toContain("Ada has paused General meeting. Times open again when Ada turns it back on.");
    const hrefs = [...el.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("https://x.test/book/ada");
    expect(hrefs).toContain("mailto:ada@dali.example.edu");
    expect(el.textContent).not.toContain("min");
  });
});

describe("not found", () => {
  it("renders a branded message", () => {
    expect(mount(<GuestNotFound />).textContent).toContain("This booking link was not found");
  });
});
