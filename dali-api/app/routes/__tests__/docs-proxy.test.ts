import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/lab-viewer.server", () => ({ requireLabViewer: vi.fn() }));
vi.mock("~/lib/docs-proxy.server", () => ({ proxyDocsRequest: vi.fn() }));

import { DEVELOPER_ACCESS } from "~/lib/developer-access";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import { proxyDocsRequest } from "~/lib/docs-proxy.server";
import { action, loader } from "~/routes/docs-proxy";

const args = (request: Request) => ({ request, params: {}, context: {} }) as never;

beforeEach(() => {
  vi.mocked(requireLabViewer).mockReset();
  vi.mocked(proxyDocsRequest).mockReset().mockResolvedValue(new Response("ok"));
});

describe("docs proxy route", () => {
  it("lets members and alumni through to the docs", async () => {
    vi.mocked(requireLabViewer).mockResolvedValue({} as never);
    const request = new Request("https://os.example/docs");
    await loader(args(request));
    expect(requireLabViewer).toHaveBeenCalledWith(request, DEVELOPER_ACCESS);
    expect(proxyDocsRequest).toHaveBeenCalledWith(request);
    expect(DEVELOPER_ACCESS.allow({ isLabMemberOrAlum: true })).toBe(true);
    expect(DEVELOPER_ACCESS.allow({ isLabMemberOrAlum: false })).toBe(false);
  });

  it("never proxies for someone who can't create keys", async () => {
    vi.mocked(requireLabViewer).mockRejectedValue(new Response("Not found", { status: 404 }));
    await expect(loader(args(new Request("https://os.example/docs")))).rejects.toMatchObject({ status: 404 });
    await expect(
      action(args(new Request("https://os.example/_mintlify/api/event", { method: "POST" }))),
    ).rejects.toMatchObject({ status: 404 });
    expect(proxyDocsRequest).not.toHaveBeenCalled();
  });
});
