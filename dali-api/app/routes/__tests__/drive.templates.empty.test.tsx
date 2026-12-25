import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/lab-viewer.server", () => ({ requireLabViewer: vi.fn() }));
vi.mock("~/drive/lib/drive-templates.server", () => ({ loadTemplates: vi.fn() }));

vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/drive/lib/space-data.server", () => ({ loadSpacesColumn: vi.fn() }));

import { EmptyTemplates } from "../drive.templates";

describe("EmptyTemplates", () => {
  it("pictures the copy and says where templates come from", () => {
    const out = renderToStaticMarkup(<EmptyTemplates />);
    expect(out).toContain('data-empty-state-art="template-copy"');
    expect(out).toContain("No templates yet");
    expect(out).toContain("Documents and projects saved as templates show up here.");
  });
});
