import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { checkDemos, checkViewParity } from "../scripts/lib/demo-assets.mjs";

let root;
const markup = `
  <script type="module" src="/repo/demo/app.js?v=1"></script>
  <link rel="stylesheet" href="/repo/demo/app.css">
  <link rel="modulepreload" href="/repo/demo/chunk.js">
  <script type="module" src="../preview-access.js"></script>
  <link rel="stylesheet" href="../preview-access.css">`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "demo-assets-"));
  for (const dir of ["apps/demo", "site/demo"]) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, "apps/demo/index.html"), "");
  for (const file of ["demo/app.js", "demo/app.css", "demo/chunk.js", "preview-access.js", "preview-access.css"]) {
    writeFileSync(join(root, "site", file), "");
  }
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function check(html, prefix = "/repo") {
  writeFileSync(join(root, "site/demo/index.html"), html);
  return checkDemos(join(root, "site"), prefix, join(root, "apps"));
}

test("resolves Pages and local assets, including shared preview files", () => {
  expect(check(markup)).toEqual(["demo/index.html"]);
  expect(check(markup.replaceAll("/repo/", "/"), "")).toEqual(["demo/index.html"]);
});

test("rejects a matching app segment under another repository", () => {
  expect(() => check(markup.replace("/repo/", "/other/"))).toThrow(/wrong base/);
});

test("requires every source view in the assembled site", () => {
  writeFileSync(join(root, "apps/demo/island.html"), "");
  expect(() => check(markup)).toThrow(/island.html/);
});

test.each(["demo/chunk.js", "preview-access.css"])("rejects missing %s", (file) => {
  rmSync(join(root, "site", file));
  expect(() => check(markup)).toThrow(/missing file/);
});

test("preview scripts cannot stand in for the demo bundle", () => {
  expect(() => check(markup.replace(/<script.*app.js.*<\/script>/, ""))).toThrow(/missing demo script/);
});

test("a removed source view cannot silently disappear from the comparison", () => {
  const baseline = join(root, "baseline");
  mkdirSync(join(baseline, "demo"), { recursive: true });
  writeFileSync(join(baseline, "demo/index.html"), markup);
  writeFileSync(join(baseline, "demo/app.html"), markup);
  check(markup);
  expect(() => checkViewParity(baseline, join(root, "site"))).toThrow(/dropped demo\/app.html/);
});
