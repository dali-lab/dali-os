// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { en } from "@blocknote/core/locales";
import { AIExtension } from "@blocknote/xl-ai";
import { locales as multiColumnLocales } from "@blocknote/xl-multi-column";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({ on: true }));
vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlag: (key: string) => key === "blocknote-ai" && flags.on }));

import { EDITOR_PRESETS } from "../../features";
import { buildSchema } from "../../schema/build";
import {
  BLOCKNOTE_AI_ENDPOINT,
  blockNoteAiDictionary,
  blockNoteAiExtension,
  blockNoteAiSlashItems,
  useBlockNoteAi,
} from "../blocknote-ai";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setAiEnv(on: boolean) {
  document.head.querySelector('meta[name="dali-ai-enabled"]')?.remove();
  const meta = document.createElement("meta");
  meta.name = "dali-ai-enabled";
  meta.content = on ? "1" : "0";
  document.head.append(meta);
}

function gate(aiEnabled: boolean | undefined): boolean {
  let result = false;
  function Probe() {
    result = useBlockNoteAi(aiEnabled);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  act(() => root.unmount());
  return result;
}

function editor(withAi: boolean): BlockNoteEditor {
  return BlockNoteEditor.create({
    schema: buildSchema(EDITOR_PRESETS.document),
    dictionary: { ...en, multi_column: multiColumnLocales.en, ai: blockNoteAiDictionary },
    extensions: withAi ? [blockNoteAiExtension()] : [],
  } as never);
}

beforeEach(() => {
  flags.on = true;
  setAiEnv(true);
});
afterEach(() => vi.unstubAllGlobals());

describe("useBlockNoteAi", () => {
  it("is on only when the surface opts in, the server has a key and the flag is on", () => {
    expect(gate(true)).toBe(true);
    expect(gate(false)).toBe(false);
    expect(gate(undefined)).toBe(false);
    setAiEnv(false);
    expect(gate(true)).toBe(false);
    setAiEnv(true);
    flags.on = false;
    expect(gate(true)).toBe(false);
  });
});

describe("blockNoteAiExtension", () => {
  it("sends requests to the BlockNote AI route", async () => {
    const fetch = vi.fn(async () => new Response("", { status: 500 }));
    vi.stubGlobal("fetch", fetch);
    const ai = editor(true).getExtension(AIExtension) as unknown as { options: { state: { transport: unknown } } };
    const transport = ai.options.state.transport;
    await (transport as { sendMessages: (o: unknown) => Promise<unknown> })
      .sendMessages({ chatId: "c", messages: [], trigger: "submit-message", messageId: undefined, abortSignal: undefined })
      .catch(() => {});
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(BLOCKNOTE_AI_ENDPOINT);
  });
});

describe("blockNoteAiSlashItems", () => {
  it("offers one Ask AI item when the editor has the extension", () => {
    const items = blockNoteAiSlashItems(editor(true) as never);
    expect(items.map((i) => i.title)).toEqual(["Ask AI"]);
    expect(items[0]!.icon).toBeTruthy();
  });

  it("offers nothing without the extension", () => {
    expect(blockNoteAiSlashItems(editor(false) as never)).toEqual([]);
  });
});

describe("blockNoteAiDictionary", () => {
  it("uses sentence case for every command and menu action", () => {
    const titles = [
      ...Object.values(blockNoteAiDictionary.ai_default_commands).map((c) => c.title),
      ...Object.values(blockNoteAiDictionary.ai_menu.actions).map((a) => a.title),
    ];
    for (const title of titles) expect(title.slice(1)).toBe(title.slice(1).toLowerCase());
  });

  it("says what to do when something goes wrong", () => {
    expect(blockNoteAiDictionary.ai_menu.status.error).toBe("Something went wrong. Try again.");
  });
});
