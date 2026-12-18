// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { BulkModal, type BulkModalKind } from "~/members/components/MembersBulkModals";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function submitAs(kind: BulkModalKind) {
  const posted: FormData[] = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(
          ToastProvider,
          null,
          createElement(BulkModal, {
            kind,
            memberIds: ["m1", "m2"],
            groups: [{ id: "g1", name: "Design", memberCount: 3 }],
            domains: [{ id: "d1", name: "Engineering" }],
            onClose: () => undefined,
            onDone: () => undefined,
          }),
        ),
    },
    {
      path: "/members/bulk",
      action: async ({ request }) => {
        posted.push(await request.formData());
        return { ok: true };
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  await act(async () => {
    document.querySelector("form")!.requestSubmit();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return posted;
}

describe("BulkModal", () => {
  it.each([
    ["group", "add-to-group"],
    ["status", "set-status"],
    ["domain-lead", "domain-lead"],
  ] as const)("posts the %s action with the intent the route expects", async (kind, intent) => {
    const posted = await submitAs(kind);
    expect(posted).toHaveLength(1);
    expect(posted[0].get("intent")).toBe(intent);
    expect(JSON.parse(String(posted[0].get("memberIds")))).toEqual(["m1", "m2"]);
  });
});
