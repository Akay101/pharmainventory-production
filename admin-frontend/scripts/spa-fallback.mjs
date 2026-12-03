// After `vite build`: every fixed page gets its own copy of index.html, so a
// direct link or a refresh on /crm/leads opens that page even when the host has
// no "everything goes to index.html" rewrite. Links to one record (/users/123)
// are served by 404.html, which is the app too.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES } from "../src/paths.js";

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const index = path.join(dist, "index.html");
const html = fs.readFileSync(index, "utf8");
for (const p of PAGES) {
  const dir = path.join(dist, p);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
}
fs.writeFileSync(path.join(dist, "404.html"), html);
console.log(`spa-fallback: ${PAGES.length} pages`);
