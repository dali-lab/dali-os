import { act, type ReactNode } from "react";
import { createRoutesStub } from "react-router";
import { vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { renderDom } from "~/test-utils/render";

export const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

export async function mountPage(ui: ReactNode, opts: { flags?: Record<string, boolean>; path?: string } = {}) {
  const path = opts.path ?? "/calendar/booking-links";
  const Stub = createRoutesStub([
    { path, Component: () => <>{ui}</> },
    { path: "/calendar/booking-links/new", Component: () => <div>new editor</div> },
    { path: "/calendar/booking-links/:id", Component: () => <div>link editor</div> },
    { path: "/calendar/booking-links", Component: () => <div>links list</div> },
  ]);
  const view = renderDom(
    <FeatureFlagsProvider flags={opts.flags ?? { "booking-links": true }}>
      <ToastProvider>
        <DialogProvider>
          <Stub initialEntries={[path]} />
        </DialogProvider>
      </ToastProvider>
    </FeatureFlagsProvider>,
  );
  await flush();
  return view;
}

export function mockFetch() {
  const fn = vi.fn();
  vi.stubGlobal("fetch", fn);
  const reply = (status: number, body: unknown) => fn.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  const last = () => {
    const [url, init] = fn.mock.calls.at(-1)!;
    return { url: url as string, method: init?.method as string, body: init?.body ? JSON.parse(init.body) : undefined };
  };
  return { fn, reply, last };
}

export function mockClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

export const clickText = async (root: ParentNode, text: string, selector = "button, [role='menuitem'], a") => {
  const el = [...root.querySelectorAll<HTMLElement>(selector)].find((n) => n.textContent?.trim() === text);
  if (!el) throw new Error(`"${text}" not found`);
  act(() => el.click());
  await flush();
  return el;
};

export const bodyText = () => document.body.textContent ?? "";
