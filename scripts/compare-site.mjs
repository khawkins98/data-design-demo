import { chromium } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CANARY_IDS, WATCHED_PROPERTIES, diffSnapshots } from "../packages/test-harness/src/canaries.ts";
import { VIEWPORTS } from "../packages/test-harness/src/screenshots.ts";
import { checkDemos, checkViewParity } from "./lib/demo-assets.mjs";

const [, , baseline, candidate = "_site"] = process.argv;
if (!baseline || resolve(baseline) === resolve(candidate)) {
  throw new Error("Usage: pnpm site:compare <baseline-site> [candidate-site] (distinct directories)");
}
const prefix = (process.env.BASE_PREFIX ?? "").replace(/\/+$/, "");
checkViewParity(baseline, candidate);
const entries = checkDemos(candidate, prefix);
checkDemos(baseline, prefix);
const origin = "https://site.test";

async function capture(browser, site, entry, viewport) {
  const page = await browser.newPage({ viewport, locale: "en-GB", timezoneId: "UTC", reducedMotion: "reduce" });
  try {
    const errors = [];
    page.setDefaultTimeout(90000);
    page.on("pageerror", (error) => errors.push(error.message));
    // Resolve only files from this build. Never fall back to a dev server or network.
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      try {
        if (!url.pathname.startsWith(prefix + "/")) throw new Error("wrong prefix");
        await route.fulfill({ path: join(site, url.pathname.slice(prefix.length)) });
      } catch (error) {
        errors.push(`${url.pathname}: ${error.message}`);
        await route.abort();
      }
    });
    await page.clock.setFixedTime(new Date("2026-06-15T09:30:00Z"));
    await page.goto(`${origin}${prefix}/${entry}`);
    const pin = await page.locator("[data-mg-preview-access]").getAttribute("data-mg-preview-pin");
    await page.getByLabel("Access PIN").fill(pin);
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await page.locator("[data-candidate-root] > :visible").first().waitFor();
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const image = await page.screenshot({ fullPage: true, animations: "disabled" });
    const styles = await page.evaluate(({ ids, props }) => Object.fromEntries(ids.map((id) => {
      const el = document.querySelector(`[data-canary="${id}"]`);
      if (!el) throw new Error(`Missing host canary ${id}`);
      const css = getComputedStyle(el);
      return [id, Object.fromEntries(props.map((key) => [key, css.getPropertyValue(key)]))];
    })), { ids: CANARY_IDS, props: WATCHED_PROPERTIES });
    if (errors.length) throw new Error(errors.join("\n"));
    return { image, styles };
  } finally {
    await page.close();
  }
}

// Keep the raster path consistent between captures of rounded edges.
const browser = await chromium.launch({ args: ["--disable-skia-runtime-opts", "--disable-partial-raster"] });
try {
  for (const entry of entries) {
    for (const { name, width, height } of VIEWPORTS) {
      console.log(`${entry} ${name}`);
      const before = await capture(browser, baseline, entry, { width, height });
      const after = await capture(browser, candidate, entry, { width, height });
      const changes = diffSnapshots(before.styles, after.styles);
      if (changes.length || !before.image.equals(after.image)) {
        const dir = mkdtempSync(join(tmpdir(), "demo-diff-"));
        writeFileSync(join(dir, "before.png"), before.image);
        writeFileSync(join(dir, "after.png"), after.image);
        console.error(`Rendering changed, see ${dir}`, changes);
        process.exitCode = 1;
      }
    }
  }
} finally {
  await browser.close();
}
