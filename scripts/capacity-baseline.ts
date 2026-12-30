/** Local-only repeatable benchmark. No AI calls, student contents or Production traffic. */
import { writeFile, stat } from "node:fs/promises";
import { performance } from "node:perf_hooks";

const base = new URL(process.env.CAPACITY_TEST_URL || "http://localhost:3110");
if (base.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("This benchmark is local-only.");
const routes = ["/", "/schedule", "/calendar", "/lectures"];
const journeys = 2000;
const concurrency = 10;
const timings: Record<string, number[]> = Object.fromEntries(routes.map(route => [route, []]));
const failures: Record<string, number> = {};
let next = 0;
let bytes = 0;
let completed = 0;
const percentile = (values: number[], p: number) => [...values].sort((a,b) => a-b)[Math.min(values.length - 1, Math.floor(values.length * p))];
// Warm each route; this is a warm-render baseline, not a cold-start benchmark.
for (const route of routes) {
  const response = await fetch(new URL(route, base), { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Warm-up failed: ${route}`);
  await response.arrayBuffer();
}
const start = performance.now();
console.log("Starting 2000 synthetic HTTP journeys, four page documents each, ten workers.");
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (true) {
    const index = next++;
    if (index >= journeys) return;
    for (const route of routes) {
      const began = performance.now();
      try {
        const response = await fetch(new URL(route, base), { signal: AbortSignal.timeout(15000) });
        bytes += (await response.arrayBuffer()).byteLength;
        if (!response.ok) failures[String(response.status)] = (failures[String(response.status)] || 0) + 1;
      } catch { failures.network = (failures.network || 0) + 1; }
      timings[route].push(performance.now() - began);
    }
    completed++;
    if (completed % 500 === 0) console.log(`${completed} journeys completed`);
  }
}));
const durationMs = performance.now() - start;
const videoBytes = (await stat("public/brand/splash.mp4")).size;
const report = {
  timestamp: new Date().toISOString(), environment: "local Next.js production build; warm routes; loopback network",
  target: { dailyStudents: 2000, dailyAiRequests: 200, assumedPagesPerJourney: routes.length },
  actualTest: { journeys, concurrency, pageRequests: journeys * routes.length, completed, durationMs: Math.round(durationMs), failures, documentBytes: bytes },
  routes: Object.fromEntries(routes.map(route => [route, { requests: timings[route].length, medianMs: Math.round(percentile(timings[route], .5)), p95Ms: Math.round(percentile(timings[route], .95)), p99Ms: Math.round(percentile(timings[route], .99)) }])),
  trafficScenario: { videoBytes, dailyVideoBytesIf2000FullUncachedDownloads: videoBytes * 2000, thirtyDayVideoBytesInSameScenario: videoBytes * 2000 * 30 },
  aiPlanning: { nominalDailyTokenBudget: 900000, targetRequests: 200, averageTokensAvailablePerRequest: 4500, includesRetriesAndFailures: true, audioTranscriptionQuota: "Separate legacy Gemini quota; not expanded by this test." },
  passed: Object.keys(failures).length === 0,
  limitations: ["2000 compressed synthetic HTTP journeys are not 2000 simultaneous browsers or a real daily population.", "No JavaScript, assets, video, service workers, device database, AI, CDN, internet latency or provider limits are exercised by the HTTP journey loop.", "The video traffic calculation is a cold-download scenario, not measured Vercel bandwidth.", "No Production capacity guarantee or 200 completed AI analyses/day guarantee follows from this result."]
};
await writeFile("docs/capacity-2000-baseline.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
if (!report.passed) process.exitCode = 1;
