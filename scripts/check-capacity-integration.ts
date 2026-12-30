/** Real database leases, synthetic provider. Never sends content to an AI provider. */
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { z } from "zod";
import { generateIntelligence } from "../src/server/ai/intelligence-gateway";
import { withIntelligenceClient } from "../src/server/ai/capacity-budget";

if (!process.argv.includes("--live-db") || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Explicit --live-db and approved server quota configuration are required.");
process.env.MURATTAB_INTELLIGENCE_ENABLED = "true";
process.env.MURATTAB_CAPACITY_ENABLED = "true";
process.env.AI_PRIMARY_PROVIDER = "xkiro";
process.env.AI_FALLBACK_PROVIDER = "none";
process.env.XKIRO_API_KEY = "synthetic-provider-not-a-real-key";
process.env.XKIRO_MODEL = "qwen/qwen3.8-omni-flash:free";
delete process.env.XKIRO_TEXT_MODEL;
delete process.env.XKIRO_TEXT_FALLBACK_MODELS;
let active = 0;
let peak = 0;
const fetchFn: typeof fetch = async () => {
  active++;
  peak = Math.max(peak, active);
  try {
    await new Promise(resolve => setTimeout(resolve, 800));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"summary":"Synthetic result"}' } }], usage: { prompt_tokens: 5, completion_tokens: 4 } });
  } finally { active--; }
};
const start = Date.now();
const run = randomUUID();
const results = await Promise.allSettled(Array.from({ length: 5 }, (_, index) => {
  const client = createHash("sha256").update(`${run}-${index}`).digest("hex");
  return withIntelligenceClient(client, () => generateIntelligence({ system: "Synthetic integration fixture", text: "No real source contents", schema: z.object({ summary: z.string() }), fetchFn, signal: AbortSignal.timeout(20000) }));
}));
const passed = results.every(result => result.status === "fulfilled") && peak <= 4 && peak > 1;
const report = { timestamp: new Date().toISOString(), passed, database: "real shared quota RPC", provider: "synthetic local fetch mock; no AI provider calls", operations: results.length, completed: results.filter(result => result.status === "fulfilled").length, peakActiveProviderCalls: peak, durationMs: Date.now() - start, note: "Five-operation integration check, not a 500-user load benchmark." };
await writeFile("docs/capacity-integration-results.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
if (!passed) process.exitCode = 1;
