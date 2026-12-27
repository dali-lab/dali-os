import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { withStyleTables } from "./lib/style-tables";

const guide = resolve(import.meta.dirname, "../../STYLE_GUIDE.md");
const css = resolve(import.meta.dirname, "../app/app.css");
writeFileSync(guide, withStyleTables(readFileSync(guide, "utf8"), readFileSync(css, "utf8")));
