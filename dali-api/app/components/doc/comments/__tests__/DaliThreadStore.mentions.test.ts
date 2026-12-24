// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockNoteEditor, BlockNoteSchema, defaultInlineContentSpecs, createInlineContentSpec } from "@blocknote/core";
import { DaliThreadStore, apiCommentsToThreadMap, blockBodyToSegments, bodyToPlainText } from "../DaliThreadStore";
import { mentionConfig } from "../../schema/configs";

const mention = (id: string, label: string) => ({ type: "mention", props: { id, label } });
const text = (t: string) => ({ type: "text", text: t, styles: {} });
const paragraph = (...content: unknown[]) => [{ type: "paragraph", content }] as never;

const onlyMentions = paragraph(mention("u-ada", "ada"), text(" "), mention("u-grace", "grace"), text(" "));

const row = (over: object) => ({
  id: "c1",
  parentId: null,
  author: "Ada Lovelace",
  authorId: "u-ada",
  body: "",
  anchor: { kind: "blocknote" },
  createdAt: "2026-11-09T12:00:00.000Z",
  ...over,
});
const loadedBody = (over: object) => apiCommentsToThreadMap([row(over)]).get("c1")!.comments[0].body;

describe("bodyToPlainText with mentions", () => {
  it("writes mentions as handles", () => {
    expect(bodyToPlainText(onlyMentions)).toBe("@ada @grace");
    expect(bodyToPlainText(paragraph(text("ask "), mention("u-ada", "ada"), text(" today")))).toBe("ask @ada today");
  });

  it("keeps link text", () => {
    expect(bodyToPlainText(paragraph({ type: "link", href: "https://example.com", content: [text("spec")] }))).toBe("spec");
  });
});

describe("saving a comment that is only mentions", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const store = () => new DaliThreadStore({ pageId: "p1", canComment: true, canModerate: false, currentUserId: "u-ada" });
  const posted = () => JSON.parse(fetchMock.mock.calls.find(([, init]) => init?.method === "POST")![1].body);
  const expected = {
    body: "@ada @grace",
    bodyJson: [
      { type: "mention", userId: "u-ada", label: "ada" },
      { type: "text", text: " " },
      { type: "mention", userId: "u-grace", label: "grace" },
    ],
  };

  beforeEach(() => {
    fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? Response.json({ id: "new" }) : Response.json({ comments: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends a non-empty body for a new thread", async () => {
    await store().createThread({ initialComment: { body: onlyMentions } });
    expect(posted()).toMatchObject(expected);
  });

  it("sends a non-empty body for a reply", async () => {
    await store().addComment({ threadId: "root", comment: { body: onlyMentions } });
    expect(posted()).toMatchObject({ ...expected, parentId: "root" });
  });

  it("sends a non-empty body for an edit", async () => {
    await store().updateComment({ threadId: "root", commentId: "c1", comment: { body: onlyMentions } });
    expect(posted()).toMatchObject({ ...expected, intent: "edit" });
  });

  it("rejects when an edit is refused", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 400 }));
    await expect(
      store().updateComment({ threadId: "root", commentId: "c1", comment: { body: onlyMentions } }),
    ).rejects.toThrow("400");
  });
});

describe("loading a comment with mentions", () => {
  const segments = [
    { type: "text" as const, text: "ask " },
    { type: "mention" as const, userId: "u-ada", label: "ada" },
    { type: "text" as const, text: " today\nor tomorrow" },
  ];

  it("shows the mentions even when the stored text lost them", () => {
    expect(blockBodyToSegments(loadedBody({ body: "ask  today", bodyJson: segments }))).toEqual(segments);
  });

  it("falls back to the text when there are no segments", () => {
    for (const bodyJson of [null, undefined, []]) {
      expect(bodyToPlainText(loadedBody({ body: "older comment", bodyJson }))).toBe("older comment");
    }
  });

  it("keeps the mentions after the comment editor opens it for an edit", () => {
    const schema = BlockNoteSchema.create({
      inlineContentSpecs: {
        ...defaultInlineContentSpecs,
        mention: createInlineContentSpec(mentionConfig, { render: () => ({ dom: document.createElement("span") }) }),
      },
    });
    const editor = BlockNoteEditor.create({
      schema,
      trailingBlock: false,
      initialContent: loadedBody({ body: "ask  today", bodyJson: segments }),
    });
    expect(blockBodyToSegments(editor.document)).toEqual(segments);
  });
});
