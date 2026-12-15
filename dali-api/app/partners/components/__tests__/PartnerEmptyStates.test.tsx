import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PartnerDirectoryEmpty, ReferralsEmpty } from "../PartnerEmptyStates";

describe("partner empty states", () => {
  it("draws buildings for an empty directory and search for a filtered one", () => {
    const empty = renderToStaticMarkup(<PartnerDirectoryEmpty filtered={false} />);
    expect(empty).toContain('data-empty-state-art="buildings"');
    expect(empty).toContain("No partners yet");
    const filtered = renderToStaticMarkup(<PartnerDirectoryEmpty filtered />);
    expect(filtered).toContain('data-empty-state-art="search"');
    expect(filtered).toContain("No partners match this search");
  });

  it("draws referral art for no referrals and search for a filtered list", () => {
    const empty = renderToStaticMarkup(<ReferralsEmpty filtered={false} />);
    expect(empty).toContain('data-empty-state-art="referral"');
    expect(empty).toContain("No referrals yet");
    const filtered = renderToStaticMarkup(<ReferralsEmpty filtered />);
    expect(filtered).toContain('data-empty-state-art="search"');
    expect(filtered).toContain("No referrals match this search");
  });
});
