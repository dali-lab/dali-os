import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApplicationViewer, answerEntries, answerShown, isWrittenAnswer } from "../ApplicationViewer";
import { HIDDEN_ANSWER } from "~/hiring/lib/blind-answers";
import { DialogProvider } from "~/components/ui/dialog";
import type { Question } from "~/types";

// AnnotatableField confirms before removing a highlight, so the viewer needs
// the DialogProvider the app mounts in root.tsx.
function Viewer(props: Parameters<typeof ApplicationViewer>[0]) {
  return createElement(DialogProvider, null, createElement(ApplicationViewer, props));
}

const fileQ: Question = {
  key: "resume",
  type: "file",
  required: false,
  data: { label: "Resume" },
};
const ghQ: Question = {
  key: "gh",
  type: "github_url",
  required: false,
  data: { label: "GitHub" },
};
const essayQ: Question = {
  key: "essay",
  type: "textarea",
  required: false,
  data: { label: "Why DALI?" },
};

const presignedUrl =
  "https://s3.example.com/applications/resume/abc-Resume.pdf?X-Amz-Signature=xyz";

describe("ApplicationViewer file/url rendering", () => {
  it("renders file-type general answers as a download link, not an annotatable text field", () => {
    const application = {
      answers: { resume: presignedUrl, essay: "I love building things." },
      generalChallengeVersion: { questions: [fileQ, essayQ] },
      domainApplications: [],
    };

    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application,
        questionLabels: { resume: "Resume", essay: "Why DALI?" },
      }),
    );

    // The file answer renders as an anchor pointing at the presigned URL,
    // not as an AnnotatableField text node containing the raw key.
    expect(html).toContain(`href="${presignedUrl}"`);
    // AnnotatableField wraps its value in a `select-text cursor-text` div;
    // the file answer should NOT render through that path.
    const fileSection = html.split("Why DALI?")[0];
    expect(fileSection).not.toContain("select-text cursor-text");
    // The textarea answer is still rendered as text via AnnotatableField.
    expect(html).toContain("I love building things.");
  });

  it("renders file-type domain answers as a download link inside the challenge section", () => {
    const application = {
      answers: {},
      generalChallengeVersion: { questions: [] },
      domainApplications: [
        {
          id: "da-1",
          answers: { resume: presignedUrl },
          challengeVersion: {
            questions: [fileQ],
            domain: { name: "Design" },
            challenge: { name: "Design Challenge" },
          },
        },
      ],
    };

    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application,
        questionLabels: { resume: "Resume" },
      }),
    );

    expect(html).toContain("Design Challenge".replace(" Challenge", "")); // "Design"
    expect(html).toContain(`href="${presignedUrl}"`);
  });

  it("names the challenge section from the DA's domain when the challenge version carries none", () => {
    const application = {
      answers: {},
      generalChallengeVersion: { questions: [] },
      domainApplications: [
        {
          id: "da-1",
          answers: { essay: "Pixels all day." },
          challengeVersion: { questions: [essayQ] },
          domain: { name: "design", displayName: "Design" },
        },
      ],
    };

    const html = renderToStaticMarkup(
      createElement(Viewer, { application, questionLabels: { essay: "Why DALI?" } }),
    );

    expect(html).toContain("Design");
    expect(html).toContain("Pixels all day.");
  });

  it("renders github_url answers as an external link without annotation", () => {
    const application = {
      answers: { gh: "https://github.com/carol/x" },
      generalChallengeVersion: { questions: [ghQ] },
      domainApplications: [],
    };

    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application,
        questionLabels: { gh: "GitHub" },
      }),
    );

    expect(html).toContain('href="https://github.com/carol/x"');
  });

  it("falls back to AnnotatableField when no question metadata is available for a key", () => {
    // Plain text answers without matching question types should still render
    // (as annotatable text), so reviewers don't lose access to the answer.
    const application = {
      answers: { stray: "some freeform answer" },
      generalChallengeVersion: { questions: [] },
      domainApplications: [],
    };

    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application,
        questionLabels: { stray: "Stray" },
      }),
    );

    expect(html).toContain("some freeform answer");
    expect(html).toContain("Stray");
  });

  it("lists unanswered questions with a dash so a draft shows the whole form", () => {
    const infoQ: Question = { key: "note", type: "info", required: false, data: { label: "Read me" } };
    const application = {
      answers: {},
      generalChallengeVersion: { questions: [infoQ, essayQ, fileQ] },
      domainApplications: [],
    };

    const html = renderToStaticMarkup(
      createElement(Viewer, { application, questionLabels: {} }),
    );

    expect(html).toContain("Why DALI?");
    expect(html).toContain("Resume");
    expect(html.match(/—/g)).toHaveLength(2);
    expect(html).not.toContain("Read me");
  });
});


describe("how the answers are laid out", () => {
  const view = (questions: Question[], answers: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(Viewer, {
        application: { answers, generalChallengeVersion: { questions }, domainApplications: [] },
        questionLabels: {},
      }),
    );
  const q = (key: string, type: Question["type"], label: string): Question => ({ key, type, required: false, data: { label } });

  it("puts facts under About the applicant and anything written under Written answers", () => {
    const html = view([essayQ, q("major", "text", "Major")], { essay: "Because.", major: "History" });
    const [about, written] = html.split("Written answers");
    expect(about).toContain("About the applicant");
    expect(about).toContain("History");
    expect(written).toContain("Because.");
  });

  it("counts a short-answer question with a long answer as written", () => {
    expect(isWrittenAnswer(q("x", "text", "X"), "a".repeat(81))).toBe(true);
    expect(isWrittenAnswer(q("x", "text", "X"), "a".repeat(80))).toBe(false);
  });

  it("names what blind review hides in one line instead of a row each", () => {
    const html = view([q("n", "text", "Name"), q("p", "text", "Pronouns"), q("major", "text", "Major")], {
      n: HIDDEN_ANSWER,
      p: HIDDEN_ANSWER,
      major: "History",
    });
    expect(html).toContain("Name and Pronouns are hidden while you review.");
    expect(html).not.toContain(HIDDEN_ANSWER);
    expect(html).toContain("History");
  });

  it("shows each skill with its rating", () => {
    const html = view([q("s", "skills_rating", "Skills")], { s: "Git: 4\nSQL: 3" });
    expect(html.replace(/<[^>]+>/g, "|")).toMatch(/Git \|+4\|+SQL \|+3/);
  });
});

describe("answerEntries with rules", () => {
  const questions: Question[] = [
    { key: "returning", type: "select", required: true, data: { label: "Returning?", options: ["Yes", "No"] } },
    {
      key: "why",
      type: "text",
      required: true,
      data: { label: "Why?", showIf: { questionKey: "returning", op: "is", value: "No" } },
    },
  ];

  it("leaves out a question that was not asked, and does not bring it back as an orphan", () => {
    expect(answerEntries(questions, { returning: "Yes", why: "draft" }).map(([k]) => k)).toEqual(["returning"]);
  });

  it("keeps a shown question's blank, and still lists answers whose question is gone", () => {
    expect(answerEntries(questions, { returning: "No", old: "x" })).toEqual([
      ["returning", "No"],
      ["why", undefined],
      ["old", "x"],
    ]);
  });
});

describe("ApplicationViewer reference answers", () => {
  const refQ: Question = {
    key: "project",
    type: "reference",
    required: false,
    data: { label: "Favorite project", referenceSource: "projects:all" },
  };

  it("shows the label for general, challenge and continued interest reference answers", () => {
    const application = {
      answers: { project: "p-general" },
      generalChallengeVersion: { questions: [refQ] },
      domainApplications: [
        {
          id: "da1",
          answers: { project: "p-challenge" },
          challengeVersion: { questions: [refQ] },
          continuedInterest: { fromCycleName: "Fall", questions: [refQ], answers: { project: "p-continued" } },
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application,
        questionLabels: { project: "Favorite project" },
        referenceLabels: { "p-general": "Atlas", "p-challenge": "Beacon", "p-continued": "Cairn" },
      }),
    );
    expect(html).toContain("Atlas");
    expect(html).toContain("Beacon");
    expect(html).toContain("Cairn");
    expect(html).not.toContain("p-general");
  });

  it("falls back to the stored id when no label resolved", () => {
    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application: {
          answers: { project: "p-gone" },
          generalChallengeVersion: { questions: [refQ] },
          domainApplications: [],
        },
        questionLabels: {},
      }),
    );
    expect(html).toContain("p-gone");
  });

  it("names each id of a multi-pick reference answer", () => {
    expect(answerShown(refQ, ["p1", "p2"], { p1: "Atlas", p2: "Beacon" })).toBe("Atlas, Beacon");
  });

  it("doesn't offer highlighting on a reference answer", () => {
    const html = renderToStaticMarkup(
      createElement(Viewer, {
        application: {
          answers: { project: "p1" },
          generalChallengeVersion: { questions: [refQ] },
          domainApplications: [],
        },
        questionLabels: {},
        referenceLabels: { p1: "Atlas" },
        initialAnnotations: [{ id: "a1", fieldKey: "project", start: 0, end: 2, color: "yellow", comment: "old" }],
      }),
    );
    expect(html).toContain("Atlas");
    expect(html).not.toContain("<mark");
    expect(html).not.toContain("data-annotation");
  });
});
