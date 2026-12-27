import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/lib/submission-check", () => ({
  checkGitHubUrl: vi.fn(),
  checkFigmaUrl: vi.fn(),
}));
vi.mock("~/lib/gmail", () => ({ sendEmail: vi.fn() }));
vi.mock("~/hiring/lib/latest-form-version.server", () => ({ syncApplicationToLatestForms: vi.fn() }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(),
  drainNow: vi.fn(),
}));
vi.mock("~/hiring/lib/email-variables", async () => {
  const actual = await vi.importActual<typeof import("~/hiring/lib/email-variables")>(
    "~/hiring/lib/email-variables",
  );
  return {
    ...actual,
    renderForSlot: vi.fn(() => ({ subject: "subj", html: "<p>hi</p>" })),
  };
});

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { enqueueOutbound } from "~/lib/outbound.server";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { action } from "~/routes/portal.apply";
import { buildSections } from "~/hiring/lib/apply-sections";

const mockPrisma = prisma as unknown as {
  application: {
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
  domainApplication: {
    findMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  applicationStatusUpdate: {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
  cycleDomainForm: {
    findMany: ReturnType<typeof vi.fn>;
  };
  domainApplicationCycle: {
    findMany: ReturnType<typeof vi.fn>;
  };
  user: { findUnique: ReturnType<typeof vi.fn> };
  emailTemplate: { findUnique: ReturnType<typeof vi.fn> };
  gmailIntegration: { findFirst: ReturnType<typeof vi.fn> };
};

const USER_ID = "user-1";
const APP_ID = "app-1";
const CYCLE_ID = "cycle-1";
const OPEN_STUDENTS_CYCLE = {
  id: CYCLE_ID,
  applicants: "Students",
  currentStatus: "Open",
  hasChallenges: true,
};
const DA_ID = "da-1";

const generalQuestions = [
  {
    key: "story",
    type: "textarea",
    required: true,
    data: { label: "Tell your story", maxWords: 5 },
  },
  {
    key: "name",
    type: "text",
    required: true,
    data: { label: "Name" },
  },
  {
    key: "no_limit_story",
    type: "textarea",
    required: false,
    data: { label: "Anything else" },
  },
];

const domainQuestions = [
  {
    key: "domain_essay",
    type: "textarea",
    required: true,
    data: { label: "Why this domain?", maxWords: 3 },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).application = {
    // The action's ownership check: the application is the caller's own.
    findFirst: vi.fn().mockResolvedValue({ id: APP_ID, applicationCycleId: CYCLE_ID }),
    findUnique: vi.fn(),
    update: vi.fn().mockResolvedValue({}),
    create: vi.fn(),
    upsert: vi.fn(),
  };
  (mockPrisma as any).domainApplication = {
    findMany: vi.fn(),
    update: vi.fn().mockResolvedValue({}),
    updateMany: vi.fn().mockResolvedValue({}),
    create: vi.fn().mockResolvedValue({}),
  };
  (mockPrisma as any).applicationStatusUpdate = {
    findFirst: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({}),
  };
  (mockPrisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
  (mockPrisma as any).cycleDomainForm = {
    findMany: vi.fn().mockResolvedValue([]),
  };
  // No domain closes early unless a test says otherwise.
  (mockPrisma as any).domainApplicationCycle = {
    findMany: vi.fn().mockResolvedValue([]),
  };
  (mockPrisma as any).user = { findUnique: vi.fn().mockResolvedValue(null) };
  (mockPrisma as any).emailTemplate = {
    findUnique: vi.fn().mockResolvedValue(null),
  };
  (mockPrisma as any).gmailIntegration = {
    findFirst: vi.fn().mockResolvedValue(null),
  };
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "u@x.com", type: "dartmouth" },
  } as any);
  vi.mocked(getActiveCycleById).mockResolvedValue(OPEN_STUDENTS_CYCLE as any);
});

function makeSubmitRequest(overrides: {
  answers?: Record<string, string>;
  domainAnswers?: { domainApplicationId: string; answers: Record<string, string> }[];
  selectedDomainIds?: string[];
} = {}) {
  const body = new URLSearchParams({
    intent: "submit",
    applicationId: APP_ID,
    answers: JSON.stringify(overrides.answers ?? {}),
    domainAnswers: JSON.stringify(overrides.domainAnswers ?? []),
    selectedDomainIds: JSON.stringify(overrides.selectedDomainIds ?? []),
    urlQuestions: JSON.stringify([]),
  });
  return new Request("http://localhost/portal/apply", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
}

describe("POST /portal/apply (submit) word-count validation", () => {
  it("rejects an over-limit textarea with wordCountErrors and writes nothing", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await action({
      request: makeSubmitRequest({
        answers: { story: "one two three four five six", name: "Ada" },
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).wordCountErrors).toBeDefined();
    expect((res as any).wordCountErrors.story).toMatchObject({
      wordCount: 6,
      maxWords: 5,
      label: "Tell your story",
    });

    expect(mockPrisma.application.update).not.toHaveBeenCalled();
    expect(mockPrisma.domainApplication.update).not.toHaveBeenCalled();
    expect(mockPrisma.domainApplication.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("proceeds when answers are at or under the word limit", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await action({
      request: makeSubmitRequest({
        answers: { story: "one two three four five", name: "Ada" },
      }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(mockPrisma.application.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.applicationStatusUpdate.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.applicationStatusUpdate.create).toHaveBeenCalledWith({
      data: { applicationId: APP_ID, userId: USER_ID, newStatus: "Submitted" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, expect.objectContaining({
      type: "hiring.application.submitted",
      entityId: APP_ID,
      actor: { kind: "member", userId: USER_ID },
    }));
  });

  it("ignores textarea questions without a maxWords limit", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await action({
      request: makeSubmitRequest({
        answers: {
          story: "one two",
          name: "Ada",
          no_limit_story: "this is a very very very long answer with many words",
        },
      }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(mockPrisma.application.update).toHaveBeenCalledTimes(1);
  });

  it("catches over-limit answers on domain-specific questions and bails before writes", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: DA_ID, domainId: "domain-x", challengeFormVersion: { questions: domainQuestions } },
    ]);

    const res = await action({
      request: makeSubmitRequest({
        selectedDomainIds: ["domain-x"],
        answers: { story: "fine", name: "Ada" },
        domainAnswers: [
          {
            domainApplicationId: DA_ID,
            answers: { domain_essay: "way too many words here" },
          },
        ],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).wordCountErrors.domain_essay).toMatchObject({
      wordCount: 5,
      maxWords: 3,
      label: "Why this domain?",
    });
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
    expect(mockPrisma.domainApplication.update).not.toHaveBeenCalled();
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });
});

describe("POST /portal/apply (submit) required-question validation", () => {
  it("rejects submission when a selected domain has unanswered required questions", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      {
        id: DA_ID,
        domainId: "domain-x",
        selected: true,
        challengeFormVersion: { questions: domainQuestions },
      },
    ]);

    const res = await action({
      request: makeSubmitRequest({
        answers: { story: "fine", name: "Ada" },
        domainAnswers: [{ domainApplicationId: DA_ID, answers: {} }],
        selectedDomainIds: ["domain-x"],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toMatch(/required questions/i);
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
    expect(mockPrisma.domainApplication.update).not.toHaveBeenCalled();
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("rejects submission when selected domain is omitted from domainAnswers entirely", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      {
        id: DA_ID,
        domainId: "domain-x",
        selected: true,
        challengeFormVersion: { questions: domainQuestions },
      },
    ]);

    const res = await action({
      request: makeSubmitRequest({
        answers: { story: "fine", name: "Ada" },
        domainAnswers: [],
        selectedDomainIds: ["domain-x"],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toMatch(/required questions/i);
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });
});

// ─── create-draft / update-domains (multi-challenge support) ────────────────

const GENERAL_FV_ID = "general-fv";
const DOMAIN_A = "domain-a";
const DOMAIN_B = "domain-b";
// Form IDs for per-domain challenge forms
const FORM_A = "form-a";
const FORM_B = "form-b";
// FormVersion IDs resolved from those forms
const FV_A1 = "fv-a1";
const FV_A2 = "fv-a2";
const FV_B1 = "fv-b1";
// Opaque picker ids sent by the client (matching the "form:<formId>" convention)
const CV_A1 = `form:${FORM_A}`;
const CV_A2 = `form:form-a2`; // second form for domain A
const CV_B1 = `form:${FORM_B}`;

function makeCreateDraftRequest(selectedDomains: { domainId: string; challengeVersionId: string }[]) {
  const body = new URLSearchParams({
    intent: "create-draft",
    cycleId: CYCLE_ID,
    applicationFormVersionId: GENERAL_FV_ID,
    selectedDomains: JSON.stringify(selectedDomains),
  });
  return new Request("http://localhost/portal/apply", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
}

function makeUpdateDomainsRequest(
  applicationId: string,
  selectedDomains: { domainId: string; challengeVersionId: string }[],
) {
  const body = new URLSearchParams({
    intent: "update-domains",
    applicationId,
    cycleId: CYCLE_ID,
    selectedDomains: JSON.stringify(selectedDomains),
  });
  return new Request("http://localhost/portal/apply", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
}

describe("POST /portal/apply (submit) answer format validation", () => {
  const typedQuestions = [
    { key: "email", type: "email", required: true, data: { label: "Contact email" } },
    { key: "level", type: "scale", required: false, data: { label: "Comfort" } },
  ];
  const domainDate = [{ key: "start", type: "date", required: true, data: { label: "Start date" } }];

  it("rejects a malformed email and writes nothing", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: typedQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await action({
      request: makeSubmitRequest({ answers: { email: "not-an-email" } }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toBe('"Contact email": enter a valid email address.');
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("rejects an out-of-range scale answer", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: typedQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await action({
      request: makeSubmitRequest({ answers: { email: "ada@example.edu", level: "9" } }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toContain("pick a number from 1 to 5");
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
  });

  it("rejects a bad answer on a selected domain's challenge form", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: typedQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: DA_ID, domainId: "domain-x", selected: true, challengeFormVersion: { questions: domainDate } },
    ]);

    const res = await action({
      request: makeSubmitRequest({
        answers: { email: "ada@example.edu" },
        domainAnswers: [{ domainApplicationId: DA_ID, answers: { start: "2026-02-30" } }],
        selectedDomainIds: ["domain-x"],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toBe('"Start date": enter a valid date.');
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
  });

  it("submits valid answers and stores the email trimmed and lowercased", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: typedQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await action({
      request: makeSubmitRequest({ answers: { email: "  Ada@Example.EDU ", level: "4" } }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(mockPrisma.application.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ answers: { email: "ada@example.edu", level: "4" } }),
      }),
    );
  });
});

describe("POST /portal/apply (submit) confirmation email", () => {
  const CYCLE_ID = "cycle-1";

  function mockApplicantsAndGmail() {
    vi.mocked(enqueueOutbound).mockResolvedValue({ id: "om-x", deduped: false });
    (mockPrisma as any).user.findUnique.mockResolvedValueOnce({
      id: USER_ID,
      firstName: "Ada",
      dartmouthEmail: "ada@dartmouth.edu",
      daliEmail: null,
    });
  }

  it("sends a confirmation email on first submission when the shared email exists", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);
    mockPrisma.applicationStatusUpdate.findFirst.mockResolvedValue(null);
    mockApplicantsAndGmail();
    (mockPrisma as any).emailTemplate.findUnique.mockResolvedValue({ subject: "s", body: "b" });

    const res = await action({
      request: makeSubmitRequest({ answers: {} }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(mockPrisma.emailTemplate.findUnique).toHaveBeenCalledWith({
      where: { key: "hiring:notification:ApplicationReceived" },
    });
    expect(enqueueOutbound).toHaveBeenCalledTimes(1);
    expect(enqueueOutbound).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "email", target: "ada@dartmouth.edu" }),
    );
  });

  it("does not send on resubmit (existing Submitted status update)", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);
    mockPrisma.applicationStatusUpdate.findFirst.mockResolvedValue({
      newStatus: "Submitted",
    });

    const res = await action({
      request: makeSubmitRequest({ answers: {} }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("submits successfully when no ApplicationReceived binding is set", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);
    mockPrisma.applicationStatusUpdate.findFirst.mockResolvedValue(null);
    mockApplicantsAndGmail();
    (mockPrisma as any).emailTemplate.findUnique.mockResolvedValue(null);

    const res = await action({
      request: makeSubmitRequest({ answers: {} }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("does not block the redirect when the confirmation enqueue throws", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);
    mockPrisma.applicationStatusUpdate.findFirst.mockResolvedValue(null);
    mockApplicantsAndGmail();
    (mockPrisma as any).emailTemplate.findUnique.mockResolvedValue({ subject: "s", body: "b" });
    vi.mocked(enqueueOutbound).mockRejectedValueOnce(new Error("Gmail send failed: 401"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await action({
      request: makeSubmitRequest({ answers: {} }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
    expect(mockPrisma.applicationStatusUpdate.create).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();
  });
});

describe("POST /portal/apply (create-draft) — multi-challenge", () => {
  it("creates one DomainApplication per (domain, picked CV) pair", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_A, formId: "form-a2", form: { versions: [{ id: FV_A2 }] } },
      { domainId: DOMAIN_B, formId: FORM_B, form: { versions: [{ id: FV_B1 }] } },
    ]);
    mockPrisma.application.upsert.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [
        { id: "da-1", domainId: DOMAIN_A, challengeFormVersion: { formId: FORM_A }, answers: {} },
        { id: "da-2", domainId: DOMAIN_B, challengeFormVersion: { formId: FORM_B }, answers: {} },
      ],
    });

    await action({
      request: makeCreateDraftRequest([
        { domainId: DOMAIN_A, challengeVersionId: CV_A2 },
        { domainId: DOMAIN_B, challengeVersionId: CV_B1 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.application.upsert).toHaveBeenCalledTimes(1);
    const callArg = mockPrisma.application.upsert.mock.calls[0][0];
    expect(callArg.create.domainApplications.create).toEqual([
      { domainId: DOMAIN_A, challengeFormVersionId: FV_A2, answers: {} },
      { domainId: DOMAIN_B, challengeFormVersionId: FV_B1, answers: {} },
    ]);
  });

  it("drops selections whose CV is not linked to the cycle", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      // DOMAIN_B has no entry — CV_B1 should be dropped
    ]);
    mockPrisma.application.upsert.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [
        { id: "da-1", domainId: DOMAIN_A, challengeFormVersion: { formId: FORM_A }, answers: {} },
      ],
    });

    await action({
      request: makeCreateDraftRequest([
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
        // CV_B1 isn't linked to this cycle — should be silently dropped
        { domainId: DOMAIN_B, challengeVersionId: CV_B1 },
      ]),
      params: {},
      context: {},
    } as any);

    const callArg = mockPrisma.application.upsert.mock.calls[0][0];
    expect(callArg.create.domainApplications.create).toEqual([
      { domainId: DOMAIN_A, challengeFormVersionId: FV_A1, answers: {} },
    ]);
  });

  it("drops selections whose CV does not match the claimed domain", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_B, formId: FORM_B, form: { versions: [{ id: FV_B1 }] } },
    ]);
    mockPrisma.application.upsert.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeCreateDraftRequest([
        // Form-tampering: claim domain A but pass CV_B1 (which belongs to B)
        { domainId: DOMAIN_A, challengeVersionId: CV_B1 },
      ]),
      params: {},
      context: {},
    } as any);

    const callArg = mockPrisma.application.upsert.mock.calls[0][0];
    expect(callArg.create.domainApplications.create).toEqual([]);
  });
});

describe("POST /portal/apply (update-domains) — multi-challenge", () => {
  it("creates a new DomainApplication for a newly selected domain", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_B, formId: FORM_B, form: { versions: [{ id: FV_B1 }] } },
    ]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      // Existing: domain A only
      {
        id: "da-1",
        applicationId: APP_ID,
        domainId: DOMAIN_A,
        challengeFormVersionId: FV_A1,
        selected: true,
      },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeUpdateDomainsRequest(APP_ID, [
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
        { domainId: DOMAIN_B, challengeVersionId: CV_B1 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.domainApplication.create).toHaveBeenCalledWith({
      data: { applicationId: APP_ID, domainId: DOMAIN_B, challengeFormVersionId: FV_B1, answers: {} },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({ type: "hiring.domain_application.updated", actor: expect.objectContaining({ userId: expect.any(String) }), request: expect.any(Request) }),
    );
  });

  it("clears answers when the applicant switches the picked challenge for a domain", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_A, formId: "form-a2", form: { versions: [{ id: FV_A2 }] } },
    ]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      {
        id: "da-1",
        applicationId: APP_ID,
        domainId: DOMAIN_A,
        challengeFormVersionId: FV_A1,
        selected: true,
      },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeUpdateDomainsRequest(APP_ID, [
        { domainId: DOMAIN_A, challengeVersionId: CV_A2 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.domainApplication.update).toHaveBeenCalledWith({
      where: { id: "da-1" },
      data: { challengeFormVersionId: FV_A2, answers: {} },
    });
  });

  it("preserves answers when domain is re-selected with the same CV (selected: true only)", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
    ]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      {
        id: "da-1",
        applicationId: APP_ID,
        domainId: DOMAIN_A,
        challengeFormVersionId: FV_A1,
        selected: false,
      },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeUpdateDomainsRequest(APP_ID, [
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.domainApplication.update).toHaveBeenCalledWith({
      where: { id: "da-1" },
      data: { selected: true },
    });
  });

  it("marks deselected domains as not selected (preserves the row for answer recovery)", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_B, formId: FORM_B, form: { versions: [{ id: FV_B1 }] } },
    ]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      {
        id: "da-1",
        applicationId: APP_ID,
        domainId: DOMAIN_A,
        challengeFormVersionId: FV_A1,
        selected: true,
      },
      {
        id: "da-2",
        applicationId: APP_ID,
        domainId: DOMAIN_B,
        challengeFormVersionId: FV_B1,
        selected: true,
      },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeUpdateDomainsRequest(APP_ID, [
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.domainApplication.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["da-2"] } },
      data: { selected: false },
    });
  });
});

// ─── Per-domain application windows (a domain can close before/after the cycle) ──

describe("POST /portal/apply — per-domain application windows", () => {
  const CLOSED_PAST = new Date("2000-01-01T00:00:00Z");

  const SENT_AT = new Date("1999-12-20T00:00:00Z");
  function mockClosedDomain(domainId: string) {
    mockPrisma.domainApplicationCycle.findMany.mockResolvedValue([
      { domainId, closeDate: CLOSED_PAST },
    ]);
  }

  it("create-draft drops a closed domain's selection — it is never created", async () => {
    mockClosedDomain(DOMAIN_B);
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_B, formId: FORM_B, form: { versions: [{ id: FV_B1 }] } },
    ]);
    mockPrisma.application.upsert.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [
        { id: "da-1", domainId: DOMAIN_A, challengeFormVersion: { formId: FORM_A }, answers: {} },
      ],
    });

    await action({
      request: makeCreateDraftRequest([
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
        { domainId: DOMAIN_B, challengeVersionId: CV_B1 },
      ]),
      params: {},
      context: {},
    } as any);

    const callArg = mockPrisma.application.upsert.mock.calls[0][0];
    expect(callArg.create.domainApplications.create).toEqual([
      { domainId: DOMAIN_A, challengeFormVersionId: FV_A1, answers: {} },
    ]);
  });

  it("update-domains does not add a closed domain even though it's validly linked", async () => {
    mockClosedDomain(DOMAIN_B);
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
      { domainId: DOMAIN_B, formId: FORM_B, form: { versions: [{ id: FV_B1 }] } },
    ]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: "da-1", applicationId: APP_ID, domainId: DOMAIN_A, challengeFormVersionId: FV_A1, selected: true },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({ id: APP_ID, answers: {}, domainApplications: [] });

    await action({
      request: makeUpdateDomainsRequest(APP_ID, [
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
        { domainId: DOMAIN_B, challengeVersionId: CV_B1 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.domainApplication.create).not.toHaveBeenCalled();
  });

  it("update-domains keeps an already-selected closed domain even when the client replays without it", async () => {
    mockClosedDomain(DOMAIN_B);
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
    ]);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: "da-1", applicationId: APP_ID, domainId: DOMAIN_A, challengeFormVersionId: FV_A1, selected: true },
      { id: "da-2", applicationId: APP_ID, domainId: DOMAIN_B, challengeFormVersionId: FV_B1, selected: true },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [
        { id: "da-1", domainId: DOMAIN_A, challengeFormVersion: { formId: FORM_A }, answers: {} },
        { id: "da-2", domainId: DOMAIN_B, challengeFormVersion: { formId: FORM_B }, answers: {} },
      ],
    });

    // The client only posts domain A — domain B (closed) must stay selected anyway.
    const res = (await action({
      request: makeUpdateDomainsRequest(APP_ID, [{ domainId: DOMAIN_A, challengeVersionId: CV_A1 }]),
      params: {},
      context: {},
    } as any)) as any;

    expect(res.draft.selectedDomainIds).toEqual(expect.arrayContaining([DOMAIN_A, DOMAIN_B]));
    expect(mockPrisma.domainApplication.updateMany).not.toHaveBeenCalled();
  });

  it("save-draft skips the general answers and a frozen DA's answers, but still saves an open DA's", async () => {
    mockClosedDomain(DOMAIN_B);
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: "da-1", domainId: DOMAIN_A, selected: true },
      { id: "da-2", domainId: DOMAIN_B, selected: true, submittedAt: SENT_AT, closureReason: null },
    ]);

    const body = new URLSearchParams({
      intent: "save-draft",
      applicationId: APP_ID,
      answers: JSON.stringify({ story: "should not be written" }),
      domainAnswers: JSON.stringify([
        { domainApplicationId: "da-1", answers: { domain_essay: "open answer" } },
        { domainApplicationId: "da-2", answers: { domain_essay: "frozen answer" } },
      ]),
    });
    await action({
      request: new Request("http://localhost/portal/apply", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.application.update.mock.calls[0][0].data).not.toHaveProperty("answers");
    expect(mockPrisma.domainApplication.updateMany).toHaveBeenCalledWith({
      where: { id: "da-1", applicationId: APP_ID },
      data: { answers: { domain_essay: "open answer" } },
    });
    expect(mockPrisma.domainApplication.updateMany).not.toHaveBeenCalledWith({
      where: { id: "da-2", applicationId: APP_ID },
      data: { answers: { domain_essay: "frozen answer" } },
    });
  });

  describe("with a picked domain that closed before it was sent", () => {
    beforeEach(() => {
      mockClosedDomain(DOMAIN_B);
      mockPrisma.application.findUnique.mockResolvedValue({
        applicationCycleId: CYCLE_ID,
        applicationFormVersion: { questions: generalQuestions },
        statusUpdates: [],
      });
      mockPrisma.domainApplication.findMany.mockResolvedValue([
        { id: DA_ID, domainId: DOMAIN_A, selected: true, submittedAt: null, closureReason: null, challengeFormVersion: { questions: [] } },
        { id: "da-closed", domainId: DOMAIN_B, selected: true, submittedAt: null, closureReason: null, challengeFormVersion: { questions: domainQuestions } },
      ]);
    });
    const submitWith = (answers: Record<string, string>) =>
      action({ request: makeSubmitRequest({ answers, selectedDomainIds: [DOMAIN_A] }), params: {}, context: {} } as any) as Promise<any>;

    it("still requires the general answers", async () => {
      expect((await submitWith({})).error).toMatch(/required questions/);
      expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
    });

    it("writes the general answers", async () => {
      expect((await submitWith({ story: "short", name: "Ada" })).status).toBe(302);
      expect(mockPrisma.application.update.mock.calls[0][0].data.answers).toEqual({ story: "short", name: "Ada" });
      expect(emit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ data: { cycleId: CYCLE_ID, domainIds: [DOMAIN_A] } }));
    });
  });

  it("submit leaves a withdrawn open domain alone: not checked, stamped, saved or deselected", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
      statusUpdates: [],
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: DA_ID, domainId: DOMAIN_A, selected: true, submittedAt: null, closureReason: null, challengeFormVersion: { questions: [] } },
      { id: "da-left", domainId: DOMAIN_B, selected: true, submittedAt: SENT_AT, closureReason: "WithdrawnByApplicant", challengeFormVersion: { questions: domainQuestions } },
    ]);
    const res = (await action({
      request: makeSubmitRequest({
        domainAnswers: [{ domainApplicationId: "da-left", answers: { domain_essay: "" } }],
        selectedDomainIds: [DOMAIN_A, DOMAIN_B],
      }),
      params: {},
      context: {},
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(mockPrisma.domainApplication.updateMany.mock.calls.map(([c]: any) => c.where)).toEqual([{ id: { in: [DA_ID] } }]);
  });

  it("submit skips required-question validation on a frozen domain, merges it back into the selection, and only stamps submittedAt on the open one", async () => {
    mockClosedDomain(DOMAIN_B);
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: DA_ID, domainId: DOMAIN_A, selected: true, challengeFormVersion: { questions: domainQuestions } },
      { id: "da-closed", domainId: DOMAIN_B, selected: true, challengeFormVersion: { questions: domainQuestions } },
    ]);

    // The client replays with only domain A selected, and no answer at all for
    // the closed domain's (unanswerable) required question.
    const res = await action({
      request: makeSubmitRequest({
        domainAnswers: [{ domainApplicationId: DA_ID, answers: { domain_essay: "fine" } }],
        selectedDomainIds: [DOMAIN_A],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toBeUndefined();
    expect((res as Response).status).toBe(302);

    const submittedAtCall = mockPrisma.domainApplication.updateMany.mock.calls.find(
      (call: any) => call[0].data && "submittedAt" in call[0].data,
    );
    expect(submittedAtCall?.[0].where.id.in).toEqual([DA_ID]);

    // The Submitted row is still created exactly once.
    expect(mockPrisma.applicationStatusUpdate.create).toHaveBeenCalledTimes(1);
    // The closed domain was never deselected, despite being left off the posted list.
    expect(mockPrisma.domainApplication.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { selected: false } }),
    );
  });
});

describe("POST /portal/apply (submit) — every selected domain closed", () => {
  beforeEach(() => {
    mockPrisma.domainApplicationCycle.findMany.mockResolvedValue([
      { domainId: DOMAIN_B, closeDate: new Date("2000-01-01T00:00:00Z") },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: generalQuestions },
    });
  });

  it("refuses a draft whose only selected domain has closed, writing nothing and sending no confirmation", async () => {
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: "da-closed", domainId: DOMAIN_B, selected: true, challengeFormVersion: { questions: domainQuestions } },
    ]);

    const res = (await action({
      request: makeSubmitRequest({ selectedDomainIds: [DOMAIN_B] }),
      params: {},
      context: {},
    } as any)) as any;

    expect(res.error).toBe("Every domain you picked has closed. Add an open domain to submit.");
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
    expect(mockPrisma.domainApplication.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("refuses even when the client posts no selection, since the closed pick is merged back in", async () => {
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: "da-closed", domainId: DOMAIN_B, selected: true, challengeFormVersion: { questions: domainQuestions } },
    ]);

    const res = (await action({
      request: makeSubmitRequest({ selectedDomainIds: [] }),
      params: {},
      context: {},
    } as any)) as any;

    expect(res.error).toMatch(/Every domain you picked has closed/);
    expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  describe("on a reopened application", () => {
    const reopened = (row: object) => {
      mockPrisma.application.findUnique.mockResolvedValue({
        applicationCycleId: CYCLE_ID,
        applicationFormVersion: { questions: generalQuestions },
        statusUpdates: ["Submitted", "Withdrawn", "Draft"].map((newStatus, i) => ({ newStatus, createdAt: new Date(Date.UTC(2026, 0, i + 1)) })),
      });
      mockPrisma.domainApplication.findMany.mockResolvedValue([
        { id: "da-closed", domainId: DOMAIN_B, selected: true, submittedAt: new Date(), closureReason: null, challengeFormVersion: { questions: domainQuestions }, ...row },
      ]);
      return action({ request: makeSubmitRequest({ selectedDomainIds: [DOMAIN_B] }), params: {}, context: {} } as any) as Promise<any>;
    };

    it("sends a closed domain back as it was, stamping nothing", async () => {
      expect((await reopened({})).status).toBe(302);
      expect(mockPrisma.applicationStatusUpdate.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.domainApplication.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.application.update.mock.calls[0][0].data).not.toHaveProperty("answers");
    });

    it.each([{ submittedAt: null }, { closureReason: "WithdrawnByApplicant" }])("still refuses when the closed domain is %j", async (row) => {
      expect((await reopened(row)).error).toMatch(/Every domain you picked has closed/);
      expect(mockPrisma.applicationStatusUpdate.create).not.toHaveBeenCalled();
    });
  });

  it("allows the submit once an open domain is added alongside the closed one", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: DA_ID, domainId: DOMAIN_A, selected: true, challengeFormVersion: { questions: domainQuestions } },
      { id: "da-closed", domainId: DOMAIN_B, selected: true, challengeFormVersion: { questions: domainQuestions } },
    ]);

    const res = await action({
      request: makeSubmitRequest({
        domainAnswers: [{ domainApplicationId: DA_ID, answers: { domain_essay: "fine" } }],
        selectedDomainIds: [DOMAIN_A, DOMAIN_B],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as Response).status).toBe(302);
  });
});

describe("POST /portal/apply — open Students cycle guard", () => {
  it("rejects a write to an application that isn't the caller's", async () => {
    mockPrisma.application.findFirst.mockResolvedValue(null);

    const res: any = await action({ request: makeSubmitRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(409);
    expect(mockPrisma.application.findFirst.mock.calls[0][0].where).toEqual({
      id: APP_ID,
      userId: USER_ID,
    });
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
  });

  it("rejects a draft on a cycle that isn't an Open Students cycle", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({
      ...OPEN_STUDENTS_CYCLE,
      applicants: "Interns",
    } as any);

    const res: any = await action({
      request: makeCreateDraftRequest([{ domainId: DOMAIN_A, challengeVersionId: `form:${FORM_A}` }]),
      params: {},
      context: {},
    } as any);
    expect(res.status).toBe(409);
    expect(mockPrisma.application.upsert).not.toHaveBeenCalled();
  });

  it("rejects writes once the cycle has closed", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({
      ...OPEN_STUDENTS_CYCLE,
      currentStatus: "UnderReview",
    } as any);

    const res: any = await action({ request: makeSubmitRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(409);
  });
});

describe("POST /portal/apply (create-draft) — cycle without challenges", () => {
  it("creates a DomainApplication per selected cycle domain with no challenge pinned", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({
      ...OPEN_STUDENTS_CYCLE,
      hasChallenges: false,
    } as any);
    (mockPrisma as any).domainApplicationCycle = {
      findMany: vi.fn().mockResolvedValue([{ domainId: DOMAIN_A }, { domainId: DOMAIN_B }]),
    };
    mockPrisma.application.upsert.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeCreateDraftRequest([
        { domainId: DOMAIN_A, challengeVersionId: "" },
        { domainId: "not-in-cycle", challengeVersionId: "" },
      ]),
      params: {},
      context: {},
    } as any);

    const created = mockPrisma.application.upsert.mock.calls[0][0].create.domainApplications.create;
    expect(created).toEqual([{ domainId: DOMAIN_A, answers: {} }]);
  });
});

// The start term is a first-class field, not a form answer: the choices are
// per-cycle config and the answers blob is the frozen record of submission. The
// server re-validates the pick against what the cycle offers, since the client
// gate is only as trustworthy as the body it posts.
describe("POST /portal/apply — start term", () => {
  const T_26S = "t-26s";
  const T_26F = "t-26f";
  const CHOICE_CYCLE = {
    ...OPEN_STUDENTS_CYCLE,
    hasChallenges: false,
    startTermIds: [T_26S, T_26F],
  };

  function submitWith(startTermId?: string) {
    const body: Record<string, string> = {
      intent: "submit",
      applicationId: APP_ID,
      answers: JSON.stringify({}),
      domainAnswers: JSON.stringify([]),
      selectedDomainIds: JSON.stringify([]),
      urlQuestions: JSON.stringify([]),
    };
    if (startTermId !== undefined) body.startTermId = startTermId;
    return new Request("http://localhost/portal/apply", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    });
  }

  function saveDraftWith(startTermId?: string) {
    const body: Record<string, string> = {
      intent: "save-draft",
      applicationId: APP_ID,
      answers: JSON.stringify({}),
      domainAnswers: JSON.stringify([]),
    };
    if (startTermId !== undefined) body.startTermId = startTermId;
    return new Request("http://localhost/portal/apply", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    });
  }

  const lastUpdateData = () =>
    mockPrisma.application.update.mock.calls.at(-1)?.[0]?.data;

  beforeEach(() => {
    vi.mocked(getActiveCycleById).mockResolvedValue(CHOICE_CYCLE as any);
    // No questions to answer, so the start term is the only submit gate.
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
      startTermId: null,
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);
  });

  it("stores a pick the cycle offers", async () => {
    await action({ request: submitWith(T_26F), params: {}, context: {} } as any);
    expect(lastUpdateData()).toMatchObject({ startTermId: T_26F });
  });

  it("refuses a term the cycle does not offer", async () => {
    const res: any = await action({
      request: submitWith("t-28w"),
      params: {},
      context: {},
    } as any);
    expect(res.error).toMatch(/term you'd start in/i);
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
  });

  it("refuses a submit with no pick at all", async () => {
    const res: any = await action({
      request: submitWith(""),
      params: {},
      context: {},
    } as any);
    expect(res.error).toMatch(/term you'd start in/i);
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
  });

  it("keeps the stored pick when the field is absent from a resubmit", async () => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: [] },
      startTermId: T_26S,
    });
    await action({ request: submitWith(), params: {}, context: {} } as any);
    expect(lastUpdateData()).toMatchObject({ startTermId: T_26S });
  });

  it("saves a pick from a draft autosave", async () => {
    await action({ request: saveDraftWith(T_26S), params: {}, context: {} } as any);
    expect(lastUpdateData()).toMatchObject({ startTermId: T_26S });
  });

  it("clears the pick when a draft autosave posts an empty one", async () => {
    await action({ request: saveDraftWith(""), params: {}, context: {} } as any);
    expect(lastUpdateData()).toMatchObject({ startTermId: null });
  });

  it("ignores an off-menu pick on autosave rather than storing it", async () => {
    await action({ request: saveDraftWith("t-28w"), params: {}, context: {} } as any);
    expect(lastUpdateData()).not.toHaveProperty("startTermId");
  });

  it("records the only offered term at draft creation without asking", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValue({
      ...OPEN_STUDENTS_CYCLE,
      hasChallenges: false,
      startTermIds: [T_26F],
    } as any);
    mockPrisma.application.upsert.mockResolvedValue({ id: APP_ID, domainApplications: [] });
    mockPrisma.application.findFirst.mockResolvedValue(null);

    await action({
      request: new Request("http://localhost/portal/apply", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          intent: "create-draft",
          selectedDomains: JSON.stringify([]),
        }).toString(),
      }),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.application.upsert.mock.calls[0][0].create.startTermId).toBe(T_26F);
  });
});

describe("POST /portal/apply — reused waitlisted application", () => {
  const continuedInterestQuestions = [
    { key: "still_interested", type: "textarea", required: true, data: { label: "Why still?" } },
  ];
  const continuedDa = {
    id: DA_ID,
    domainId: DOMAIN_A,
    selected: true,
    continuedFromId: "da-waitlisted",
    challengeFormVersionId: "fv-old-cycle",
    challengeFormVersion: { questions: domainQuestions },
    continuedInterestFormVersion: { questions: continuedInterestQuestions },
  };

  beforeEach(() => {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: generalQuestions },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([continuedDa]);
  });

  it("requires the continued interest form, not the frozen challenge", async () => {
    const res = await action({
      request: makeSubmitRequest({
        answers: { story: "my story", name: "Ada" },
        domainAnswers: [{ domainApplicationId: DA_ID, answers: {} }],
        selectedDomainIds: [DOMAIN_A],
      }),
      params: {},
      context: {},
    } as any);

    expect((res as any).error).toMatch(/\(1 unanswered\)/);
  });

  it("saves continued interest and general answers and never overwrites the frozen challenge answers", async () => {
    mockPrisma.applicationStatusUpdate.findFirst.mockResolvedValue({ id: "already-submitted" });

    await action({
      request: makeSubmitRequest({
        answers: { story: "my own", name: "Ada" },
        domainAnswers: [
          {
            domainApplicationId: DA_ID,
            answers: { domain_essay: "tampered" },
            continuedInterestAnswers: { still_interested: "Yes" },
          } as any,
        ],
        selectedDomainIds: [DOMAIN_A],
      }),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.application.update.mock.calls[0][0].data.answers).toEqual({ story: "my own", name: "Ada" });
    expect(mockPrisma.domainApplication.updateMany).toHaveBeenCalledWith({
      where: { id: DA_ID, applicationId: APP_ID },
      data: { continuedInterestAnswers: { still_interested: "Yes" } },
    });
  });

  it("keeps the pinned challenge when domains change", async () => {
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { domainId: DOMAIN_A, formId: FORM_A, form: { versions: [{ id: FV_A1 }] } },
    ]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: APP_ID,
      answers: {},
      domainApplications: [],
    });

    await action({
      request: makeUpdateDomainsRequest(APP_ID, [
        { domainId: DOMAIN_A, challengeVersionId: CV_A1 },
      ]),
      params: {},
      context: {},
    } as any);

    expect(mockPrisma.domainApplication.update).not.toHaveBeenCalled();
  });
});


// ─── form logic (show a question only when an earlier answer calls for it) ──

describe("POST /portal/apply — form logic", () => {
  const when = (questionKey: string, value: string) => ({
    showIf: { questionKey, op: "is" as const, value },
  });
  const ruleGeneral = [
    { key: "returning", type: "select", required: true, data: { label: "Returning?", options: ["Yes", "No"] } },
    { key: "why", type: "textarea", required: true, data: { label: "Why?", maxWords: 2, ...when("returning", "No") } },
    { key: "cv", type: "file", required: true, data: { label: "CV", ...when("returning", "No") } },
    {
      key: "mail",
      type: "email",
      required: false,
      data: { label: "Email", afterDomains: true, ...when("returning", "No") },
    },
  ];
  const ruleDomain = [
    { key: "track", type: "select", required: true, data: { label: "Track", options: ["A", "B"] } },
    { key: "essay", type: "textarea", required: true, data: { label: "Essay", maxWords: 2, ...when("track", "B") } },
  ];

  function stage(general = ruleGeneral, domain = ruleDomain) {
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationFormVersion: { questions: general },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: DA_ID, domainId: "domain-x", selected: true, challengeFormVersion: { questions: domain } },
    ]);
  }
  const submit = (answers: Record<string, string>, domainAnswers: Record<string, string> = { track: "A" }) =>
    action({
      request: makeSubmitRequest({
        answers,
        domainAnswers: [{ domainApplicationId: DA_ID, answers: domainAnswers }],
        selectedDomainIds: ["domain-x"],
      }),
      params: {},
      context: {},
    } as any);

  it("does not require a hidden general question, hidden file included", async () => {
    stage();
    const res = await submit({ returning: "Yes" });
    expect((res as Response).status).toBe(302);
  });

  it("requires a general question once its rule shows it", async () => {
    stage();
    const res = await submit({ returning: "No", why: "moving" });
    expect((res as any).error).toMatch(/\(1 unanswered\)/);
  });

  it("stores no hidden general answer", async () => {
    stage();
    await submit({ returning: "Yes", why: "stale", mail: "bad" });
    expect(mockPrisma.application.update.mock.calls[0][0].data.answers).toEqual({ returning: "Yes" });
  });

  it("does not run the word limit on a hidden question", async () => {
    stage();
    const res = await submit({ returning: "Yes", why: "one two three four" });
    expect((res as any).wordCountErrors).toBeUndefined();
    expect((res as Response).status).toBe(302);
  });

  it("still enforces the word limit on a shown question", async () => {
    stage();
    const res = await submit({ returning: "No", why: "one two three", cv: "k" });
    expect((res as any).wordCountErrors.why).toMatchObject({ wordCount: 3, maxWords: 2 });
  });

  it("does not check the format of a hidden question", async () => {
    stage();
    const res = await submit({ returning: "Yes", mail: "not an email" });
    expect((res as Response).status).toBe(302);
  });

  it("checks the format of a shown question, across the afterDomains split", async () => {
    stage();
    const res = await submit({ returning: "No", why: "ok", cv: "uploads/applications/cv/0b4c-cv.pdf", mail: "not an email" });
    expect((res as any).error).toMatch(/valid email/i);
  });

  it("refuses a file that wasn't uploaded to its question", async () => {
    stage();
    const res = await submit({ returning: "No", why: "ok", cv: "uploads/drive-files/someone-else.pdf", mail: "ada@example.edu" });
    expect((res as any).error).toBe(`"CV": a file didn't upload. Add it again.`);
    expect(mockPrisma.application.update).not.toHaveBeenCalled();
  });

  it("applies rules to per-domain answers", async () => {
    stage();
    const ok = await submit({ returning: "Yes" }, { track: "A", essay: "one two three four" });
    expect((ok as Response).status).toBe(302);
    expect(mockPrisma.domainApplication.updateMany).toHaveBeenCalledWith({
      where: { id: DA_ID, applicationId: APP_ID },
      data: { answers: { track: "A" } },
    });
  });

  it("requires a per-domain question once its rule shows it", async () => {
    stage();
    const res = await submit({ returning: "Yes" }, { track: "B" });
    expect((res as any).error).toMatch(/\(1 unanswered\)/);
  });

  it("applies rules to the continued interest form", async () => {
    const continuedQuestions = [
      { key: "still", type: "select", required: true, data: { label: "Still?", options: ["Yes", "No"] } },
      { key: "why_not", type: "textarea", required: true, data: { label: "Why not?", ...when("still", "No") } },
    ];
    mockPrisma.application.findUnique.mockResolvedValue({
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: { questions: ruleGeneral },
    });
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      {
        id: DA_ID,
        domainId: "domain-x",
        selected: true,
        continuedFromId: "da-old",
        challengeFormVersion: { questions: ruleDomain },
        continuedInterestFormVersion: { questions: continuedQuestions },
      },
    ]);
    const res = await action({
      request: makeSubmitRequest({
        answers: { returning: "Yes" },
        domainAnswers: [
          { domainApplicationId: DA_ID, answers: {}, continuedInterestAnswers: { still: "Yes", why_not: "stale" } } as any,
        ],
        selectedDomainIds: ["domain-x"],
      }),
      params: {},
      context: {},
    } as any);
    expect((res as Response).status).toBe(302);
    expect(mockPrisma.domainApplication.updateMany).toHaveBeenCalledWith({
      where: { id: DA_ID, applicationId: APP_ID },
      data: { continuedInterestAnswers: { still: "Yes" } },
    });
  });

  it("keeps hidden answers when saving a draft", async () => {
    stage();
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);
    const body = new URLSearchParams({
      intent: "save-draft",
      applicationId: APP_ID,
      answers: JSON.stringify({ returning: "Yes", why: "kept for later" }),
      domainAnswers: JSON.stringify([]),
    });
    await action({
      request: new Request("http://localhost/portal/apply", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }),
      params: {},
      context: {},
    } as any);
    expect(mockPrisma.application.update.mock.calls[0][0].data.answers).toEqual({
      returning: "Yes",
      why: "kept for later",
    });
  });

  it("behaves as before for a form with no rules", async () => {
    stage(generalQuestions as any, domainQuestions as any);
    const res = await submit({ story: "one", name: "Ada" }, { domain_essay: "one two" });
    expect((res as Response).status).toBe(302);
    const missing = await submit({ story: "one" }, { domain_essay: "one two" });
    expect((missing as any).error).toMatch(/\(1 unanswered\)/);
  });
});

describe("applicant portal progress with form logic", () => {
  const when = (questionKey: string, value: string) => ({
    showIf: { questionKey, op: "is" as const, value },
  });
  const general: any[] = [
    { key: "returning", type: "select", required: true, data: { label: "Returning?", options: ["Yes", "No"] } },
    { key: "why", type: "text", required: true, data: { label: "Why?", ...when("returning", "No") } },
    { key: "later", type: "text", required: true, data: { label: "Later", afterDomains: true, ...when("returning", "No") } },
  ];
  const domain: any = {
    id: "d1",
    name: "Design",
    challenges: [
      {
        challengeVersionId: "cv1",
        challengeName: "C",
        description: null,
        questions: [
          { key: "track", type: "select", required: true, data: { label: "Track", options: ["A", "B"] } },
          { key: "essay", type: "text", required: true, data: { label: "Essay", ...when("track", "B") } },
        ],
      },
    ],
  };
  const total = (list: ReturnType<typeof buildSections>) => ({
    totalRequired: list.reduce((n, s) => n + s.requiredCount, 0),
    totalAnswered: list.reduce((n, s) => n + s.answeredRequiredCount, 0),
  });
  const progress = (answers: Record<string, string>, domainAnswers: Record<string, string> = {}, continued = {}) =>
    total(buildSections(general, [domain], ["d1"], { d1: "cv1" }, answers, { d1: domainAnswers }, continued, new Set(), false));
  const sections = (answers: Record<string, string>, domainAnswers: Record<string, string> = {}) =>
    buildSections(general, [domain], ["d1"], { d1: "cv1" }, answers, { d1: domainAnswers }, {}, new Set(), false);

  it("counts only visible required questions across general and domain answers", () => {
    expect(progress({ returning: "Yes" }, { track: "A" })).toEqual({ totalRequired: 2, totalAnswered: 2 });
    expect(progress({ returning: "No" }, { track: "B" })).toEqual({ totalRequired: 5, totalAnswered: 2 });
  });

  it("does not count a hidden answer as answered", () => {
    expect(progress({ returning: "Yes", why: "stale" }, { track: "A", essay: "stale" })).toEqual({
      totalRequired: 2,
      totalAnswered: 2,
    });
  });

  it("includes the continued interest counts as given", () => {
    expect(progress({ returning: "Yes" }, { track: "A" }, { d1: { required: 1, answered: 0 } })).toEqual({
      totalRequired: 3,
      totalAnswered: 2,
    });
  });

  it("hides a section with nothing visible", () => {
    expect(sections({ returning: "Yes" }).map((s) => s.id)).toEqual(["general-before", "domain-d1"]);
    expect(sections({ returning: "No" }).map((s) => s.id)).toEqual([
      "general-before",
      "domain-d1",
      "general-after",
    ]);
  });

  it("counts each section's visible required questions, with a rule crossing the split", () => {
    const [before, , after] = sections({ returning: "No", why: "x" });
    expect([before.requiredCount, before.answeredRequiredCount]).toEqual([2, 2]);
    expect([after.requiredCount, after.answeredRequiredCount]).toEqual([1, 0]);
  });

  it("counts a domain's visible required questions", () => {
    const section = sections({ returning: "Yes" }, { track: "B" })[1];
    expect([section.requiredCount, section.answeredRequiredCount]).toEqual([2, 1]);
  });

  it("matches the old counts when there are no rules", () => {
    const plain = [{ key: "a", type: "text", required: true, data: { label: "A" } }] as any[];
    expect(total(buildSections(plain, [], [], {}, { a: "x" }, {}, {}, new Set(), false))).toEqual({ totalRequired: 1, totalAnswered: 1 });
  });
});
