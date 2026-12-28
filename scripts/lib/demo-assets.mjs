import { globSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";

// Use source entries as the inventory. Walking _site alone misses dropped views.
export function checkDemos(site, prefix, apps = "apps") {
  const entries = [];
  for (const app of readdirSync(apps, { withFileTypes: true })) {
    if (!app.isDirectory()) continue;
    const files = readdirSync(join(apps, app.name)).filter((file) => file.endsWith(".html"));
    if (!files.includes("index.html")) throw new Error(`Missing ${app.name}/index.html`);
    for (const file of files) {
      const entry = `${app.name}/${file}`;
      const html = JSDOM.fragment(readFileSync(join(site, entry), "utf8"));
      const base = `${prefix}/${app.name}/`;
      const required = new Set(["script", "stylesheet", "preview script", "preview stylesheet"]);
      for (const tag of html.querySelectorAll('script[src], link[rel="stylesheet"], link[rel="modulepreload"]')) {
        const ref = tag.getAttribute("src") ?? tag.getAttribute("href");
        if (!ref) throw new Error(`${entry}: missing asset URL`);
        const url = new URL(ref, `https://site.test${base}${file}`);
        const path = url.pathname;
        const kind = tag.localName === "script" ? "script" : tag.rel;
        const shared = (kind === "script" && path === `${prefix}/preview-access.js`) ||
          (kind === "stylesheet" && path === `${prefix}/preview-access.css`);
        if (url.origin !== "https://site.test" || (!path.startsWith(base) && !shared)) {
          throw new Error(`${entry}: wrong base for ${ref}`);
        }
        const target = join(site, path.slice(prefix.length));
        if (!statSync(target, { throwIfNoEntry: false })?.isFile()) {
          throw new Error(`${entry}: missing file for ${ref}`);
        }
        required.delete(shared ? `preview ${kind}` : kind);
      }
      if (required.size) throw new Error(`${entry}: missing demo ${[...required].join(", ")}`);
      entries.push(entry);
    }
  }
  if (!entries.length) throw new Error("No demo entries found");
  return entries;
}

// A removed source view disappears from both source-driven checks. Compare
// the two built inventories too, including a pairing removed in its entirety.
export function checkViewParity(baseline, candidate) {
  const views = (site) => new Set(globSync("*/*.html", { cwd: site }));
  const before = views(baseline);
  const after = views(candidate);
  for (const entry of before) {
    if (!after.has(entry)) throw new Error(`Candidate dropped ${entry}`);
  }
  for (const entry of after) {
    if (!before.has(entry)) throw new Error(`Baseline lacks ${entry}`);
  }
}
