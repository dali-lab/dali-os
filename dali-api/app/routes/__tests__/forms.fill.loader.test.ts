import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({
  redirectToLogin: vi.fn(() => new Response(null, { status: 302, headers: { Location: "/login" } })),
}));
vi.mock("~/lib/roles", () => ({ findMemberRecord: vi.fn() }));
vi.mock("~/forms/lib/public-form", () => ({
  closedFormMeta: vi.fn(),
  formAccessMeta: vi.fn(),
  formFillAccess: vi.fn(),
  loadPublicForm: vi.fn(),
  ordinaryFillBlock: vi.fn(),
}));
vi.mock("~/forms/lib/form-usages.server", () => ({ applicantFillRedirect: vi.fn() }));
vi.mock("~/forms/lib/form-response.server", () => ({
  loadEditableResponse: vi.fn(),
  loadResponseForEditing: vi.fn(),
}));
vi.mock("~/education/lib/feedback.server", () => ({ canFillEducationForm: vi.fn(), educationFillBlock: vi.fn() }));
vi.mock("~/forms/lib/form-access.server", () => ({ canBuildForm: vi.fn() }));
vi.mock("~/forms/components/MemberFormFillView", () => ({
  MemberFormFillView: () => null,
  MemberFormShell: () => null,
}));
vi.mock("~/components/ui/Button", () => ({ buttonClasses: () => "" }));
vi.mock("~/lib/os-shell", () => ({ useOsShellRoot: () => {} }));

import { requireAuth } from "~/lib/auth";
import { findMemberRecord } from "~/lib/roles";
import {
  closedFormMeta,
  formAccessMeta,
  formFillAccess,
  loadPublicForm,
  ordinaryFillBlock,
} from "~/forms/lib/public-form";
import { applicantFillRedirect } from "~/forms/lib/form-usages.server";
import { canFillEducationForm, educationFillBlock } from "~/education/lib/feedback.server";
import { canBuildForm } from "~/forms/lib/form-access.server";
import { loadEditableResponse, loadResponseForEditing } from "~/forms/lib/form-response.server";
import { loader, meta } from "~/routes/forms.fill.$token";

vi.setSystemTime(new Date("2027-01-02T16:00:00Z"));

const FORM = { formId: "f1", name: "Feedback", questions: [], versionId: "v1" };

function run(url: string) {
  return loader({
    request: new Request(url),
    params: { token: "tok" },
  } as never) as Promise<any>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(formAccessMeta).mockResolvedValue({ id: "f1", name: "Feedback" });
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(findMemberRecord).mockResolvedValue({ id: "u1" } as never);
  vi.mocked(loadPublicForm).mockResolvedValue(FORM as never);
  vi.mocked(ordinaryFillBlock).mockResolvedValue(null);
  vi.mocked(applicantFillRedirect).mockResolvedValue(null as never);
  vi.mocked(formFillAccess).mockResolvedValue("ok");
});

describe("forms.fill loader edit-form link", () => {
  it("links someone who can edit the form to its editor", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    const data = await run("http://os.test/forms/fill/tok");
    expect(canBuildForm).toHaveBeenCalledWith("u1", "f1", expect.any(Request));
    expect(data.editFormHref).toBe("/forms/edit/f1");
  });

  it("gives a respondent without edit access no link", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(false);
    expect((await run("http://os.test/forms/fill/tok")).editFormHref).toBeNull();
  });

  it("gives an anonymous filler of a public form no link, without checking access", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect((await run("http://os.test/forms/fill/tok")).editFormHref).toBeNull();
    expect(canBuildForm).not.toHaveBeenCalled();
  });

  it("does not check or reveal edit access when the form is denied", async () => {
    vi.mocked(formFillAccess).mockResolvedValue("denied");
    const data = await run("http://os.test/forms/fill/tok");
    expect(data).toEqual({ accessDenied: true, name: "Feedback" });
    expect(canBuildForm).not.toHaveBeenCalled();
  });

  it("keeps the link on the already-submitted screen", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(ordinaryFillBlock).mockResolvedValue({ at: new Date("2026-11-20T15:00:00Z") } as never);
    vi.mocked(loadEditableResponse).mockResolvedValue({ error: "closed" } as never);
    const data = await run("http://os.test/forms/fill/tok");
    expect(data.alreadySubmitted).toEqual({ at: "2026-11-20T15:00:00.000Z" });
    expect(data.editFormHref).toBe("/forms/edit/f1");
  });

  it("keeps the link while editing your own response", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    vi.mocked(loadResponseForEditing).mockResolvedValue({ form: FORM, answers: { q1: "a" } } as never);
    const data = await run("http://os.test/forms/fill/tok?edit=1");
    expect(data.editingAnswers).toEqual({ q1: "a" });
    expect(data.editFormHref).toBe("/forms/edit/f1");
  });
});

describe("forms.fill loader education context", () => {
  it("keeps a valid education context and skips the audience gate", async () => {
    vi.mocked(canFillEducationForm).mockResolvedValue(true);

    const data = await run("http://os.test/forms/fill/tok?session=sess-1");

    expect(canFillEducationForm).toHaveBeenCalledWith({
      token: "tok",
      userId: "u1",
      sessionId: "sess-1",
      offeringId: null,
    });
    expect(formFillAccess).not.toHaveBeenCalled();
    expect(data.educationSessionId).toBe("sess-1");
  });

  it("shows the already-filled panel when the session already has this member's response", async () => {
    vi.mocked(canFillEducationForm).mockResolvedValue(true);
    vi.mocked(educationFillBlock).mockResolvedValue({ at: new Date("2026-10-01T12:00:00Z") });

    const data = await run("http://os.test/forms/fill/tok?session=sess-1");

    expect(educationFillBlock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", sessionId: "sess-1", offeringId: null }),
    );
    expect(data.alreadySubmitted).toEqual({ at: "2026-10-01T12:00:00.000Z" });
    expect(data.canEdit).toBe(false);
  });

  it("sends a member with a bogus context through the ordinary gate", async () => {
    // The regression: a member could read any published form's questions by
    // appending ?session=x, because the context was only validated for
    // non-members.
    vi.mocked(canFillEducationForm).mockResolvedValue(false);
    vi.mocked(formFillAccess).mockResolvedValue("denied");

    const data = await run("http://os.test/forms/fill/tok?session=bogus");

    expect(formFillAccess).toHaveBeenCalled();
    expect(data).toEqual({ accessDenied: true, name: "Feedback" });
  });

  it("drops the dead context when the member passes the ordinary gate", async () => {
    vi.mocked(canFillEducationForm).mockResolvedValue(false);
    vi.mocked(formFillAccess).mockResolvedValue("ok");

    const data = await run("http://os.test/forms/fill/tok?offering=stale");

    expect(data.educationSessionId).toBeNull();
    expect(data.educationOfferingId).toBeNull();
    expect(data.accessDenied).toBe(false);
  });

  it("still turns away a non-member with a bogus context", async () => {
    vi.mocked(canFillEducationForm).mockResolvedValue(false);
    vi.mocked(findMemberRecord).mockResolvedValue(null as never);

    const res = await run("http://os.test/forms/fill/tok?session=bogus");

    expect(res).toBeInstanceOf(Response);
    expect((res as Response).headers.get("Location")).toBe("/");
  });
});

describe("forms.fill loader on a closed form", () => {
  const CLOSED_AT = new Date("2026-12-15T04:59:00Z");

  beforeEach(() => {
    vi.mocked(formAccessMeta).mockResolvedValue(null);
    vi.mocked(closedFormMeta).mockResolvedValue({ id: "f1", name: "Bids", closedAt: CLOSED_AT });
  });

  it("shows the closed screen with when it closed, in lab time", async () => {
    const data = await run("http://os.test/forms/fill/tok");
    expect(data).toEqual({
      accessDenied: false,
      closed: true,
      name: "Bids",
      previewText: "This form is closed.",
      closedAt: "Mon, Dec 14, 11:59 PM ET",
      submittedAt: null,
      editFormHref: null,
    });
    expect(loadPublicForm).not.toHaveBeenCalled();
  });

  it("tells a member who already responded that it was received", async () => {
    vi.mocked(ordinaryFillBlock).mockResolvedValue({ at: new Date("2026-12-10T20:00:00Z") });
    const data = await run("http://os.test/forms/fill/tok");
    expect(ordinaryFillBlock).toHaveBeenCalledWith("f1", "u1");
    expect(data.submittedAt).toBe("Thu, Dec 10, 3:00 PM ET");
  });

  it("links someone who can edit the form to its editor, so they can reopen it", async () => {
    vi.mocked(canBuildForm).mockResolvedValue(true);
    expect((await run("http://os.test/forms/fill/tok")).editFormHref).toBe("/forms/edit/f1");
  });

  it("has no close time for a form someone unpublished", async () => {
    vi.mocked(closedFormMeta).mockResolvedValue({ id: "f1", name: "Bids", closedAt: null });
    expect((await run("http://os.test/forms/fill/tok")).closedAt).toBeNull();
  });

  it("shows no access, not the closed screen, to someone outside the audience", async () => {
    vi.mocked(formFillAccess).mockResolvedValue("denied");
    expect(await run("http://os.test/forms/fill/tok")).toEqual({ accessDenied: true, name: "Bids" });
    expect(ordinaryFillBlock).not.toHaveBeenCalled();
  });

  it("sends someone signed out to log in", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    vi.mocked(formFillAccess).mockResolvedValue("login");
    const res = await run("http://os.test/forms/fill/tok");
    expect(res.status).toBe(302);
  });

  it("sends an applicant form link to its own route", async () => {
    vi.mocked(applicantFillRedirect).mockResolvedValue("/apply/x" as never);
    const res = await run("http://os.test/forms/fill/tok");
    expect(res.headers.get("Location")).toBe("/apply/x");
    expect(formFillAccess).not.toHaveBeenCalled();
  });

  it("still 404s a token no form has", async () => {
    vi.mocked(closedFormMeta).mockResolvedValue(null);
    await expect(run("http://os.test/forms/fill/tok")).rejects.toMatchObject({ status: 404 });
  });
});

describe("form link preview", () => {
  const tagsFor = async () =>
    Object.fromEntries(
      (meta({ data: await run("https://os.test/forms/fill/tok") } as never) as Record<string, string>[]).map((t) => [
        t.property ?? t.name ?? "title",
        t.content ?? t.title,
      ]),
    );

  beforeEach(() => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    vi.mocked(formFillAccess).mockResolvedValue("ok");
  });

  it("shows a public form's name, closing date and opening line", async () => {
    vi.mocked(formAccessMeta).mockResolvedValue({ id: "f1", name: "Feedback", closesAt: new Date("2027-01-08T17:00:00Z") });
    vi.mocked(loadPublicForm).mockResolvedValue({
      ...FORM,
      description: [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Tell us how it went.", styles: {} }], children: [] }],
    } as never);
    expect(await tagsFor()).toMatchObject({
      title: "Feedback · DALI OS",
      "og:title": "Feedback",
      "og:description": "Open until Jan 8. Tell us how it went.",
      robots: "noindex",
    });
  });

  it("still says something when the form has no description, or is closed", async () => {
    expect((await tagsFor())["og:description"]).toBe("Fill out this form for DALI Lab.");
    vi.mocked(formAccessMeta).mockResolvedValue(null);
    vi.mocked(closedFormMeta).mockResolvedValue({ id: "f1", name: "Feedback", closedAt: null });
    expect((await tagsFor())["og:description"]).toBe("This form is closed.");
  });

  it("sends a form that needs sign-in to the sign-in page, so its name never shows", async () => {
    vi.mocked(formFillAccess).mockResolvedValue("login");
    expect(((await run("https://os.test/forms/fill/tok")) as Response).headers.get("Location")).toBe("/login");
  });
});
