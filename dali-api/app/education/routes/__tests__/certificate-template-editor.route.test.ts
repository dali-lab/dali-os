import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), forbidden: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/education/lib/certificate-templates.server", () => ({
  getCertificateTemplate: vi.fn(),
  getCertificateTemplateBackground: vi.fn(),
  renameCertificateTemplate: vi.fn(),
  saveCertificateTemplateFields: vi.fn(),
}));
vi.mock("~/education/components/CertificateTemplateEditor", () => ({ CertificateTemplateEditor: () => null }));

import type { ShouldRevalidateFunctionArgs } from "react-router";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { getCertificateTemplate, getCertificateTemplateBackground } from "~/education/lib/certificate-templates.server";
import { loader, shouldRevalidate } from "../education.certificate-templates.$templateId";

const args = (intent: string | null, defaultShouldRevalidate = true) => {
  const formData = intent === null ? undefined : new FormData();
  if (formData && intent) formData.set("intent", intent);
  return { formData, defaultShouldRevalidate } as unknown as ShouldRevalidateFunctionArgs;
};

describe("certificate template editor shouldRevalidate", () => {
  it("skips reloading the template after an autosave", () => {
    expect(shouldRevalidate(args("save-fields"))).toBe(false);
  });

  it("reloads as usual after a rename", () => {
    expect(shouldRevalidate(args("rename"))).toBe(true);
  });

  it("follows the default for navigations", () => {
    expect(shouldRevalidate(args(null, false))).toBe(false);
    expect(shouldRevalidate(args(null, true))).toBe(true);
  });
});

describe("certificate template editor loader", () => {
  const load = () => loader({ request: new Request("http://x/"), params: { templateId: "t1" } } as never);

  beforeEach(() => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(isCore).mockResolvedValue(true);
  });

  it("opens a template whose background is gone", async () => {
    vi.mocked(getCertificateTemplate).mockResolvedValue({ id: "t1", backgroundFileId: "f1" } as never);
    vi.mocked(getCertificateTemplateBackground).mockResolvedValue(null);
    expect(await load()).toMatchObject({ template: { id: "t1" }, bgUrl: null, bgIssue: "missing" });
  });

  it("is a 404 only when the template itself is gone", async () => {
    vi.mocked(getCertificateTemplate).mockResolvedValue(null as never);
    await expect(load()).rejects.toMatchObject({ status: 404 });
  });
});
