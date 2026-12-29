import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

vi.mock("~/collab/auth", () => ({ verifyCollabToken: async (token: string) => ({ sub: token, impersonated: false }) }));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: async () => ({ allowed: true, readOnly: false }) }));
vi.mock("~/lib/env.server", async (original) => {
  const real = await original<typeof import("~/lib/env.server")>();
  return { ...real, getEnv: () => ({ ...real.getEnv(), COLLAB_PORT: "39127", REDIS_URL: undefined }) };
});

import { prisma } from "~/lib/db.server";
import { startCollabServer } from "~/collab/server";
import { restoreCollabVersion } from "~/collab/versions.server";
import { replaceCollabDocContent } from "~/collab/write";
import type { AiEditStep } from "~/collab/version-sources";

const NAME = "doc:page1:body";
const para = (id: string, text: string) =>
  ({ id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] }) as never;

let server: ReturnType<typeof startCollabServer>;
const providers: HocuspocusProvider[] = [];

beforeAll(() => {
  server = startCollabServer();
  return async () => void (await server.destroy());
});
afterEach(() => providers.splice(0).forEach((p) => p.destroy()));

async function join(userId: string) {
  const provider = new HocuspocusProvider({ url: "ws://127.0.0.1:39127", name: NAME, token: userId, document: new Y.Doc() });
  providers.push(provider);
  await vi.waitFor(() => expect(provider.isSynced).toBe(true), { timeout: 10_000 });
  return {
    type(text: string) {
      const p = new Y.XmlElement("paragraph");
      p.insert(0, [new Y.XmlText(text)]);
      const container = new Y.XmlElement("blockContainer");
      container.setAttribute("id", text);
      container.insert(0, [p]);
      const fragment = provider.document.getXmlFragment("blocknote");
      provider.document.transact(() => {
        if (fragment.length === 0) fragment.insert(0, [new Y.XmlElement("blockGroup")]);
        const group = fragment.get(0) as Y.XmlElement;
        group.insert(group.length, [container]);
      });
    },
    signal: (step: AiEditStep) => provider.sendStateless(JSON.stringify({ type: "ai-edit", step, source: "ask-ai" })),
  };
}

const versions = async () =>
  (await prisma.collabDocumentVersion.findMany({ where: { name: NAME }, orderBy: { createdAt: "asc" } })).map((v) => ({
    text: v.plainText.split(/\s+/).filter(Boolean).join(" "),
    by: v.authorIds,
    sources: v.sources,
    label: v.label,
  }));

it("credits typing, an Ask AI edit, an agent edit and a restore apart, over a real socket", async () => {
  await prisma.collabDocument.create({ data: { name: NAME, state: Y.encodeStateAsUpdate(new Y.Doc()) as Uint8Array<ArrayBuffer> } });
  const grace = await join("grace");
  const ada = await join("ada");

  grace.type("typed");
  await vi.waitFor(() => expect(server.hocuspocus.documents.get(NAME)!.getXmlFragment("blocknote").toString()).toContain("typed"));
  ada.signal("start");
  ada.type("ai");
  ada.signal("done");
  await vi.waitFor(async () => expect(await versions()).toHaveLength(2), { timeout: 10_000 });

  const typed = { text: "typed", by: ["grace"], sources: [], label: null };
  const byAi = { text: "typed ai", by: ["ada"], sources: ["ask-ai"], label: null };
  expect(await versions()).toEqual([typed, byAi]);

  await replaceCollabDocContent(NAME, [para("x", "agent")], "ben", "agent");
  const byAgent = { text: "agent", by: ["ben"], sources: ["agent"], label: null };
  expect(await versions()).toEqual([typed, byAi, byAgent]);

  const first = await prisma.collabDocumentVersion.findFirstOrThrow({ where: { name: NAME }, orderBy: { createdAt: "asc" } });
  await restoreCollabVersion({ server, versionId: first.id, documentName: NAME, actorId: "ada" });
  expect(await versions()).toEqual([
    typed,
    byAi,
    byAgent,
    { ...byAgent, sources: [], label: "Before restore" },
    { text: "typed", by: ["ada"], sources: ["restore"], label: null },
  ]);
});
