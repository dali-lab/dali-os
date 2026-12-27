import { describe, expect, it } from "vitest";
import { appFilesWithText } from "./lib/source";

const OWN_LOOK = /^(generated\/|email\/lib|components\/(slides|alumni-|home\/landing|ui\/(Skeleton|SaveStatus|SaveBar|Button)))/;
const FILES = appFilesWithText(/\.tsx$/, OWN_LOOK);
const having = (re: RegExp) => FILES.filter(({ src }) => re.test(src)).map(({ f }) => f);

describe("saving", () => {
  it("unsaved changes are the SaveBar's to say", () => {
    expect(having(/>\s*Unsaved changes\s*</)).toEqual(["forms/components/ResponseEditor.tsx"]);
  });

  it("autosave speaks through SaveStatus", () => {
    expect(having(/"(Autosaved|Save error|Couldn't save)"/)).toEqual([]);
  });
});

describe("loading", () => {
  it("placeholders are the one Skeleton", () => {
    expect(having(/animate-pulse[^"]*(rounded-(md|lg)|h-\d+ w-)/)).toEqual([]);
  });
});
