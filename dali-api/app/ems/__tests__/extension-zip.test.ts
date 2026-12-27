import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";

const SOURCE = resolve(process.cwd(), "../ems-extension");
const SHIPPED = ["manifest.json", "background.js", "content.js", "popup.html", "popup.js", "lib", "icons"];
const STALE = "The extension download in DALI OS is out of date. Run `npm run package:dali` in ems-extension/ and commit the zip.";

function sourceFiles(): string[] {
  const walk = (rel: string): string[] =>
    statSync(join(SOURCE, rel)).isDirectory()
      ? readdirSync(join(SOURCE, rel)).filter((n) => !n.startsWith(".")).flatMap((n) => walk(`${rel}/${n}`))
      : [rel];
  return SHIPPED.flatMap(walk).sort();
}

let zip: JSZip;
beforeAll(async () => {
  zip = await JSZip.loadAsync(readFileSync(resolve(process.cwd(), "app/ems/extension/ems-extension.zip")));
});

const zipFiles = () => Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name).sort();

describe("the extension zip DALI OS serves", () => {
  it("has exactly the files the extension ships", () => {
    expect(zipFiles(), STALE).toEqual(sourceFiles());
  });

  it("matches the extension's code", async () => {
    for (const name of sourceFiles().filter((n) => n !== "manifest.json")) {
      const inZip = await zip.file(name)!.async("nodebuffer");
      expect(inZip.equals(readFileSync(join(SOURCE, name))), `${name}: ${STALE}`).toBe(true);
    }
  });

  it("has the extension's manifest, limited to EMS and production DALI OS", async () => {
    const shipped = JSON.parse(await zip.file("manifest.json")!.async("string"));
    const source = JSON.parse(readFileSync(join(SOURCE, "manifest.json"), "utf8"));
    expect(shipped.host_permissions).toEqual(["https://dartmouth.emscloudservice.com/*", "https://os.dali.dartmouth.edu/*"]);
    expect({ ...shipped, host_permissions: null }, STALE).toEqual({ ...source, host_permissions: null });
  });
});
