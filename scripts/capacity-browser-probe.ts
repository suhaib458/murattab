import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
const base = new URL(process.env.CAPACITY_TEST_URL || "http://localhost:3110");
if (base.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Local-only browser probe.");
const browser = await chromium.launch();
const observations: Record<string, unknown>[] = [];
const headerChecks: Record<string, unknown>[] = [];
if (process.argv.includes("--after")) {
  const manifest = JSON.parse(await readFile("src/generated/brand-assets.json", "utf8"));
  for (const version of ["", "incorrect-version", manifest.splashVersion]) {
    const url = new URL("/brand/splash.mp4", base);
    if (version) url.searchParams.set("v", version);
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10000) });
    const cache = response.headers.get("cache-control") || "";
    const expectedImmutable = version === manifest.splashVersion;
    if (!response.ok || cache.includes("immutable") !== expectedImmutable) throw new Error("Version-scoped media cache validation failed");
    headerChecks.push({ version: version || "unversioned", status: response.status, cache });
  }
}
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  // Reuse the reviewed synthetic profile fixture; no student database or account is used.
  const fixture = await readFile("playwright/lecture-recorder.spec.ts", "utf8");
  const start = fixture.indexOf("    const termId");
  const end = fixture.indexOf("\n  });", start);
  if (start < 0 || end < 0) throw new Error("Synthetic fixture not found");
  await context.addInitScript({ content: fixture.slice(start, end) });
  for (const visit of ["cold-browser-cache", "warm-browser-cache"]) {
    const page = await context.newPage();
    const media: Record<string, unknown>[] = [];
    page.on("response", response => {
      if (new URL(response.url()).pathname.endsWith(".mp4")) media.push({ status: response.status(), cacheControl: response.headers()["cache-control"], contentLength: response.headers()["content-length"] });
    });
    await page.goto(base.href);
    await page.locator('[data-murattab-splash="true"]').waitFor({ state: "hidden", timeout: 15000 });
    await page.getByRole("navigation").first().waitFor({ timeout: 15000 });
    const resources = await page.evaluate(() => performance.getEntriesByType("resource").map(entry => {
      const resource = entry as PerformanceResourceTiming;
      return { path: new URL(resource.name).pathname, initiator: resource.initiatorType, transferSize: resource.transferSize, encodedBodySize: resource.encodedBodySize };
    }));
    observations.push({ visit, media, measuredResourceTransferBytes: resources.reduce((sum, r) => sum + r.transferSize, 0), resources });
    await page.close();
  }
} finally { await browser.close(); }
const report = { timestamp: new Date().toISOString(), environment: "Local Chromium at mobile viewport; synthetic returning profile; service worker blocked; no request interception", headerChecks, observations, limitations: ["Resource Timing may omit or incompletely report media range downloads.", "Local browser caching is not a Vercel CDN/bandwidth measurement, iPhone test or mobile network benchmark."] };
await writeFile(process.argv.includes("--after") ? "docs/capacity-browser-probe-after.json" : "docs/capacity-browser-probe-before.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ observations: observations.map(({ resources: _resources, ...summary }) => summary) }));
