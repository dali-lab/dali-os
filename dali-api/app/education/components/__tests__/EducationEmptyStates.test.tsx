import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CeCreditExemptState,
  CeCreditNoTermState,
  NoCertificateTemplatesState,
  NoTeachingState,
} from "../EducationEmptyStates";

describe("education empty states", () => {
  it("draws the easel art for nothing to teach", () => {
    const html = renderToStaticMarkup(<NoTeachingState />);
    expect(html).toContain('data-empty-state-art="easel"');
    expect(html).toContain("Nothing to teach yet");
  });

  it("draws the certificate art with the upload action, disabled while uploading", () => {
    const html = renderToStaticMarkup(<NoCertificateTemplatesState uploading={false} onUpload={vi.fn()} />);
    expect(html).toContain('data-empty-state-art="certificate"');
    expect(html).toContain("No certificate templates yet");
    expect(html).toContain("Upload background");
    expect(html).not.toContain("disabled=");
    expect(renderToStaticMarkup(<NoCertificateTemplatesState uploading onUpload={vi.fn()} />)).toContain("disabled=");
  });

  it("draws term-calendar for no term and shield-check for exempt", () => {
    const noTerm = renderToStaticMarkup(<CeCreditNoTermState />);
    expect(noTerm).toContain('data-empty-state-art="term-calendar"');
    expect(noTerm).toContain("No term selected");
    const exempt = renderToStaticMarkup(<CeCreditExemptState />);
    expect(exempt).toContain('data-empty-state-art="shield-check"');
    expect(exempt).toContain("exempt");
  });
});
