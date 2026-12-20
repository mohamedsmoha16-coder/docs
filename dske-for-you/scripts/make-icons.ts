// Regenerates every app icon from the R4 geometry (components/dske/brand-geometry.ts) and theme tokens.
// Usage: pnpm icons   (needs Playwright's Chromium: `npx playwright install chromium` if it is missing)
// Output is committed, so building the app never needs this script.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { r4Svg } from "../components/dske/brand-geometry";

const require = createRequire(__filename);
const { themeColors: c } = require("../theme.config.js") as typeof import("../theme.config");
// Playwright is a machine-level tool here, not a project dependency: type only what this script uses.
type Page = { setContent(html: string): Promise<void>; locator(sel: string): { screenshot(o: { path: string; omitBackground: boolean }): Promise<unknown> }; close(): Promise<void> };
type Browser = { newPage(o: { viewport: { width: number; height: number } }): Promise<Page>; close(): Promise<void> };
const { chromium } = require("playwright") as { chromium: { launch(): Promise<Browser> } };

const out = path.join(__dirname, "..", "assets", "images");
const brand = { bg: c.brand.light, bgDeep: c.brandDeep.light, copper: c.primary.light, copperLight: c.copperLight.light };
const white = { copper: "#FFFFFF", copperLight: "#FFFFFF" };
// Android adaptive icons are masked to ~66% of the canvas: pad the mark into that safe zone.
const SAFE_PAD = 20;

const jobs: { file: string; size: number; svg: string }[] = [
  ...variantJobs(),
  { file: "icon.png", size: 1024, svg: r4Svg({ size: 1024, ...brand, rounded: false, frame: true }) },
  { file: "dske-logo.png", size: 1024, svg: r4Svg({ size: 1024, ...brand, rounded: true, frame: true }) },
  { file: "favicon.png", size: 64, svg: r4Svg({ size: 64, ...brand, rounded: true, frame: false }) },
  { file: "splash-icon.png", size: 1024, svg: r4Svg({ size: 1024, ...brand, bg: "transparent", rounded: false, frame: true, padding: 8 }) },
  { file: "android-icon-foreground.png", size: 512, svg: r4Svg({ size: 512, ...brand, bg: "transparent", rounded: false, frame: false, padding: SAFE_PAD }) },
  { file: "android-icon-monochrome.png", size: 432, svg: r4Svg({ size: 432, ...brand, ...white, bg: "transparent", rounded: false, frame: false, padding: SAFE_PAD }) },
  {
    file: "android-icon-background.png",
    size: 512,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${brand.bg}"/><stop offset="1" stop-color="${brand.bgDeep}"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/></svg>`,
  },
];

/** Staff apps: same R4 geometry, their own colours so the three icons are told apart at a glance. */
function variantJobs() {
  const palettes = {
    desk: { bg: c.primary.light, bgDeep: c.primaryDeep.light, copper: c.brand.light, copperLight: "#2A3947" }, // copper tile, navy mark
    owner: { bg: c.brandDeep.light, bgDeep: "#000000", copper: c.copperLight.light, copperLight: c.background.light }, // black tile, gold-ivory mark
    dev: { bg: c.success.light, bgDeep: "#103327", copper: c.background.light, copperLight: c.copperLight.light }, // green tile, ivory mark
  };
  return Object.entries(palettes).flatMap(([name, p]) => [
    { file: `variants/${name}/icon.png`, size: 1024, svg: r4Svg({ size: 1024, ...p, rounded: false, frame: true }) },
    { file: `variants/${name}/splash-icon.png`, size: 1024, svg: r4Svg({ size: 1024, ...p, bg: "transparent", rounded: false, frame: true, padding: 8 }) },
    { file: `variants/${name}/android-icon-foreground.png`, size: 512, svg: r4Svg({ size: 512, ...p, bg: "transparent", rounded: false, frame: false, padding: SAFE_PAD }) },
    {
      file: `variants/${name}/android-icon-background.png`,
      size: 512,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.bg}"/><stop offset="1" stop-color="${p.bgDeep}"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/></svg>`,
    },
  ]);
}

/** `pnpm icons` renders every icon; `pnpm icons variants/dev` only the files under that folder (the others stay byte-identical). */
async function main() {
  const only = process.argv[2];
  const browser = await chromium.launch();
  for (const job of jobs.filter((j) => !only || j.file.startsWith(only))) {
    fs.mkdirSync(path.dirname(path.join(out, job.file)), { recursive: true });
    const page = await browser.newPage({ viewport: { width: job.size, height: job.size } });
    await page.setContent(`<html><body style="margin:0;background:transparent">${job.svg}</body></html>`);
    await page.locator("svg").screenshot({ path: path.join(out, job.file), omitBackground: true });
    await page.close();
    console.log(`wrote assets/images/${job.file} (${job.size}px)`);
  }
  await browser.close();
  if (only) return;
  fs.writeFileSync(path.join(out, "r4-mark.svg"), r4Svg({ size: 512, ...brand, rounded: true, frame: true }));
  console.log("wrote assets/images/r4-mark.svg");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
