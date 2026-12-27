import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { EVENTS } from "../registry";
import { scanEmitSites } from "./emit-scan";

const APP = path.resolve(__dirname, "../../..");
const EVENTS_DIR = path.join(APP, "lib", "events");
const EMIT_IMPORT = /from\s+["'][^"']*events\/emit\.server["']/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "generated" || name === "__tests__" ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [full] : [];
  });
}

function emitters() {
  const byType = new Map<string, Set<string>>();
  const nonLiteral: string[] = [];
  for (const file of sourceFiles(APP)) {
    if (file.startsWith(EVENTS_DIR + path.sep)) continue;
    const rel = path.relative(APP, file);
    const src = readFileSync(file, "utf8");
    if (!EMIT_IMPORT.test(src)) continue;
    for (const site of scanEmitSites(src)) {
      if (site.type === null) nonLiteral.push(rel);
      else byType.set(site.type, (byType.get(site.type) ?? new Set()).add(rel));
    }
  }
  return { byType, nonLiteral };
}

describe("event ownership", () => {
  const { byType, nonLiteral } = emitters();

  it("emits every event with a literal type", () => {
    expect(nonLiteral).toEqual([]);
  });

  it("emits only registered types", () => {
    expect([...byType.keys()].filter((t) => !(t in EVENTS))).toEqual([]);
  });

  it("emits each event type from exactly one file", () => {
    const shared = [...byType].filter(([, files]) => files.size > 1).map(([type, files]) => [type, [...files]]);
    expect(shared).toEqual([]);
  });

  it("has an emitter for every registry entry", () => {
    const missing = Object.keys(EVENTS).filter((t) => !byType.has(t));
    expect(missing).toEqual([]);
  });

  it("emits webhook.test from the webhook subscriptions owner", () => {
    expect([...byType.get("webhook.test")!]).toEqual([path.join("lib", "webhooks", "subscriptions.server.ts")]);
  });

  it("emits task.status.changed from the task status owner", () => {
    expect([...byType.get("task.status.changed")!]).toEqual([path.join("projects", "lib", "task-status.server.ts")]);
  });
});

describe("emit call scanner", () => {
  const types = (src: string) => scanEmitSites(src).map((s) => s.type);

  it("reads a literal type", () => {
    expect(types(`await emit(tx, { type: "a.b", entityId: id, actor, data: { type: "x" } });`)).toEqual(["a.b"]);
  });

  it("reads a generic call and single quotes", () => {
    expect(types(`await emit<"a.b">(tx, { entityId: id, type: 'a.b' });`)).toEqual(["a.b"]);
  });

  it("flags a variable type", () => {
    expect(types(`await emit(tx, { type: kind, entityId: id });`)).toEqual([null]);
  });

  it("flags a shorthand type", () => {
    expect(types(`await emit(tx, { type, entityId: id });`)).toEqual([null]);
  });

  it("flags a template type with interpolation", () => {
    expect(types("await emit(tx, { type: `a.${x}`, entityId: id });")).toEqual([null]);
  });

  it("flags a call it cannot read a type from", () => {
    expect(types(`await emit(tx, args);`)).toEqual([null]);
  });

  it("reads every event in emitMany, including mapped ones", () => {
    expect(types(`await emitMany(tx, [{ type: "a", entityId: "1" }, { type: "b", entityId: "2" }]);`)).toEqual(["a", "b"]);
    expect(types(`await emitMany(tx, rows.map((r) => ({ type: "c", entityId: r.id, data: { n: 1 } })));`)).toEqual(["c"]);
  });

  it("ignores method calls and similar names", () => {
    expect(types(`bus.emit("x"); socket.emit({ type: "y" }); reemit(1); emitter(2);`)).toEqual([]);
  });

  it("is not confused by braces inside strings", () => {
    expect(types(`await emit(tx, { entityId: "}{", type: "a.b", data: { m: "(" } });`)).toEqual(["a.b"]);
  });
});
