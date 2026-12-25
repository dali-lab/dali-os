// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { getButton, renderDom } from "~/test-utils/render";
import { DomainsField } from "../application/PropertyRail";

it("asks before removing a domain with its team size", async () => {
  const fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  const onChanged = vi.fn();
  const domains = [{ id: "pd1", domainId: "d1", domainName: "Design", expectedMembers: 3, expectedChallenges: 1 }] as never;
  const { container } = renderDom(
    <MemoryRouter><DialogProvider><DomainsField applicationId="a1" domains={domains} availableDomains={[]} canEdit onChanged={onChanged} /></DialogProvider></MemoryRouter>,
  );
  const ask = () => act(async () => container.querySelector<HTMLElement>('[aria-label="Remove Design"]')!.click());
  const answer = (label: string) => act(async () => getButton(document.querySelector("[role=dialog]")!, label).click());
  await ask();
  await answer("Cancel");
  expect(fetchMock).not.toHaveBeenCalled();
  await ask();
  await answer("Remove");
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/partner-application-domains/pd1", expect.objectContaining({ method: "DELETE" }));
  expect(onChanged).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});
