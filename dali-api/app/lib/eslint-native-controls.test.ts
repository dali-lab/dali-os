import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function rules(code: string, filePath = "app/example/Thing.tsx") {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === "no-restricted-syntax");
}

const wrap = (jsx: string) => `export const A = () => (${jsx});`;

describe("native form control ban", () => {
  it.each([
    ["select", `<select><option>a</option></select>`, "Select"],
    ["checkbox", `<input type="checkbox" />`, "Checkbox"],
    ["radio", `<input type="radio" name="a" />`, "Radio"],
    ["date", `<input type="date" />`, "DateField"],
    ["datetime-local", `<input type="datetime-local" />`, "DateField"],
    ["month", `<input type="month" />`, "DateField"],
    ["week", `<input type="week" />`, "DateField"],
    ["time", `<input type="time" />`, "TimeField"],
    ["text input", `<input type="text" />`, "TextInput"],
    ["untyped input", `<input name="a" />`, "TextInput"],
    ["email input", `<input type="email" />`, "TextInput"],
    ["number input", `<input type="number" />`, "TextInput"],
    ["dynamic-type input", `<input type={kind} />`, "TextInput"],
    ["textarea", `<textarea />`, "TextArea"],
  ])("rejects %s", async (_n, jsx, replacement) => {
    const found = await rules(wrap(jsx));
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain(replacement);
  });

  it.each(["confirm", "alert", "prompt"])("rejects window.%s()", async (fn) => {
    const found = await rules(`export function f() { return window.${fn}("x"); }`);
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("useDialog");
  });

  it.each([
    ["bare confirm from useDialog", `export function f(confirm: (o: unknown) => unknown) { return confirm({}); }`],
    ["hidden input", wrap(`<input type="hidden" name="a" />`)],
    ["file input", wrap(`<input type="file" />`)],
    ["range input", wrap(`<input type="range" />`)],
    ["color input", wrap(`<input type="color" />`)],
  ])("allows %s", async (_n, code) => {
    expect(await rules(code)).toHaveLength(0);
  });

  it("exempts app/components/ui", async () => {
    expect(await rules(wrap(`<input type="checkbox" />`), "app/components/ui/Checkbox.tsx")).toHaveLength(0);
    expect(await rules(wrap(`<select />`), "app/components/ui/floating/Select.tsx")).toHaveLength(0);
  });

  it("keeps native text fields in editor node views but still bans other controls there", async () => {
    for (const path of ["app/components/doc/components/editors/Field.tsx", "app/components/slides/collab/ContentInspector.tsx", "app/journeys/components/studio/canvas/CanvasNodes.tsx", "app/journeys/components/lab/CodeEditor.tsx", "app/components/MentionTextInput.tsx"]) {
      expect(await rules(wrap(`<input type="text" />`), path)).toHaveLength(0);
      expect(await rules(wrap(`<textarea />`), path)).toHaveLength(0);
      expect(await rules(wrap(`<select />`), path)).toHaveLength(1);
    }
  });

  it("exempts test files", async () => {
    expect(await rules(wrap(`<select />`), "app/example/Thing.test.tsx")).toHaveLength(0);
  });

  it("honors a disable comment", async () => {
    const code = wrap(`<input\n// eslint-disable-next-line no-restricted-syntax -- reason\ntype="radio" />`);
    expect(await rules(code)).toHaveLength(0);
  });
});
