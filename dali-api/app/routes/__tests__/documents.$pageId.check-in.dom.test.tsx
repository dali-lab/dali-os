// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoutesStub, useNavigate, type NavigateFunction } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.doMock("~/calendar/lib/meeting-roster.server", () => ({}));
vi.doMock("~/calendar/lib/attendance-access.server", () => ({}));
vi.doMock("~/calendar/lib/attendance-panel.server", () => ({}));
vi.doMock("~/calendar/lib/note-meeting-info.server", () => ({}));
vi.doMock("~/calendar/lib/meeting-recording.server", () => ({}));
vi.doMock("~/calendar/lib/notebooks.server", () => ({}));
vi.doMock("~/calendar/lib/notebook-series.server", () => ({}));
vi.doMock("~/lib/auth", () => ({}));
vi.doMock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: {} }));
vi.doMock("~/lib/user-pages.server", () => ({}));
vi.doMock("~/components/DocumentEditor", () => ({ DocumentEditor: () => null }));
vi.doMock("~/components/doc", async () => ({ EnhanceReviewContext: (await import("react")).createContext(null) }));
vi.doMock("~/components/meeting-recorder/RecordingMount", () => ({ RecordingMount: (p: { children: (rec: null) => ReactNode }) => p.children(null) }));
vi.doMock("~/components/meeting-recorder/use-recording-editor", () => ({ useRecordingEditor: () => ({ editorRef: { current: null }, onEditorReady: () => {}, hookProps: {} }) }));
vi.doMock("~/components/meeting/attendance/AttendancePromptMount", () => ({ AttendancePromptMount: () => null }));

const { default: DocumentRoute } = await import("../documents.$pageId");

const start = new Date(Date.now() - 60_000).toISOString();
const end = new Date(Date.now() + 3_600_000).toISOString();
const note = (pageId: string, meetingId: string, viewerPresent: boolean) => ({
  pageId, title: pageId, workspaceType: "Lab", workspaceId: null, tags: [], allTags: [], canEdit: false, canComment: false, userName: "Ada", currentUserId: "u1", backlinks: [],
  attendance: {
    meetingId, meetingLabel: meetingId, occurrenceStart: start, windowEndIso: end, selfCheckIn: true, viewerInvited: true, viewerPresent, recordingPolicy: "Disabled",
    checkInUrl: null, checkInQrSvg: null, canMark: false, whiteboardPageId: null,
    panel: { meetingId, startIso: start, endIso: end, rows: [], optionalUserIds: [], requests: [], names: {}, viewerId: "u1", canChangeNow: false },
  },
});

it("offers check-in on the next note after checking in on one", async () => {
  let go!: NavigateFunction;
  const Stub = createRoutesStub([
    {
      path: "/documents/:pageId",
      loader: ({ params }) => (params.pageId === "a" ? note("a", "m1", true) : note("b", "m2", false)),
      Component: () => {
        go = useNavigate();
        return <DocumentRoute />;
      },
    },
  ]);
  const { container } = renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={["/documents/a"]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(getButton(container, "Checked in").disabled).toBe(true);
  });
  await act(async () => void (await go("/documents/b")));
  expect(getButton(container, "Check in").disabled).toBe(false);
});
