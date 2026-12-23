// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ApplicationsReview } from "../ApplicationsReview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const application = {
  id: "a1",
  status: "Submitted",
  submittedAt: null,
  waitlistRank: null,
  applicant: { id: "u1", firstName: "Ada", lastName: "L", daliEmail: null, dartmouthEmail: null, netId: null },
  formSubmission: null,
  answerRows: [],
  note: null,
};

async function mount(hasCertificates: boolean) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <DialogProvider>
          <ApplicationsReview
            applications={[application]}
            statusChip={(s) => s}
            formatSubmitted={() => ""}
            hasCertificates={hasCertificates}
          />
        </DialogProvider>
      ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<Stub />));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ApplicationsReview feedback label", () => {
  it("mentions the certificate only when the offering gives one", async () => {
    await mount(true);
    expect(container.textContent).toContain("Feedback to student, shared with their certificate");
    act(() => root.unmount());
    container.remove();
    await mount(false);
    expect(container.textContent).toContain("Feedback to student");
    expect(container.textContent).not.toMatch(/certificate/i);
  });
});
