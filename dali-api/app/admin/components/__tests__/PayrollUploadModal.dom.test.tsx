// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub, useLoaderData } from "react-router";
import { expect, it, vi } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import { PayrollUploadModal } from "../PayrollUploadModal";

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

it("loads the page once more after an import, then stops", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  let loads = 0;
  const Page = () => {
    useLoaderData();
    return (
      <ToastProvider>
        <DialogProvider>
          <PayrollUploadModal open onClose={() => {}} />
        </DialogProvider>
      </ToastProvider>
    );
  };
  const Stub = createRoutesStub([
    { path: "/", Component: Page, loader: async () => ({ n: ++loads }) },
    {
      path: "/admin/payroll/upload",
      action: async () => ({ ok: true, timesheet: { periods: [], rowErrors: [], invalidPeriods: [] }, notes: null }),
    },
  ]);
  renderDom(<Stub initialEntries={["/"]} />);
  await wait(30);
  expect(loads).toBe(1);

  const input = document.querySelector<HTMLInputElement>("input[name=timesheet]")!;
  Object.defineProperty(input, "files", { value: [new File(["a,b"], "t.csv", { type: "text/csv" })] });
  input.removeAttribute("required");
  await act(async () => input.form!.requestSubmit());
  await wait(30);
  expect(document.body.textContent).toContain("Import complete");
  for (let i = 0; i < 10; i++) await wait(10);
  expect(loads).toBe(2);
});
