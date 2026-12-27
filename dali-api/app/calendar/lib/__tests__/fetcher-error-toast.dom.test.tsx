// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Activity } from "react";
import { renderDom } from "~/test-utils/render";

const error = vi.fn();
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error }) }));

import { useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";

function Probe({ data }: { data?: unknown }) {
  useFetcherErrorToast({ state: "idle", data });
  return null;
}
const tab = (data: unknown, mode: "visible" | "hidden" = "visible") => (
  <Activity mode={mode}>
    <Probe data={data} />
  </Activity>
);

beforeEach(() => error.mockReset());

describe("useFetcherErrorToast", () => {
  it("says an error once, not again when a kept tab is shown", () => {
    const refused = { error: "Not allowed" };
    const view = renderDom(tab(refused));
    view.rerender(tab(refused, "hidden"));
    view.rerender(tab(refused));
    expect(error.mock.calls).toEqual([["Not allowed"]]);
  });

  it("says the same error again for a second refusal", () => {
    const view = renderDom(tab(undefined));
    view.rerender(tab({ error: "Not allowed" }));
    view.rerender(tab({ error: "Not allowed" }));
    expect(error).toHaveBeenCalledTimes(2);
  });
});
