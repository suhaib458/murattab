import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { z } from "zod";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/server/push/supabase-rest", () => ({ supabaseRest: rpc }));
import { generateIntelligence } from "@/server/ai/intelligence-gateway";
const input = { system: "Synthetic test", text: "A triangle has three sides", schema: z.object({ summary: z.string() }), allowGroq: true };
const reply = () => Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"summary":"Synthetic"}' } }], usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 } });
beforeEach(() => {
  for (const [key, value] of Object.entries({ MURATTAB_INTELLIGENCE_ENABLED: "true", MURATTAB_CAPACITY_ENABLED: "true", MURATTAB_GROQ_ENABLED: "true", GROQ_API_KEY: "test-only", XKIRO_API_KEY: "test-only", XKIRO_MODEL: "qwen/qwen3.8-omni-flash:free", AI_PRIMARY_PROVIDER: "xkiro", AI_FALLBACK_PROVIDER: "none", XKIRO_TEXT_MODEL: "", XKIRO_TEXT_FALLBACK_MODELS: "" })) vi.stubEnv(key, value);
  rpc.mockReset().mockResolvedValue(0);
});
afterEach(() => vi.unstubAllEnvs());
it("uses the separate Groq quota only after explicit versioned consent", async () => {
  const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => reply());
  expect((await generateIntelligence({ ...input, fetchFn })).provider).toBe("groq");
  expect(rpc.mock.calls[0][0]).toBe("rpc/groq_capacity");
  const body = JSON.parse(String(fetchFn.mock.calls[0][1]?.body));
  expect(body.model).toBe("openai/gpt-oss-120b");
  expect(body.max_completion_tokens).toBe(4000);
  rpc.mockClear(); fetchFn.mockClear();
  expect((await generateIntelligence({ ...input, allowGroq: false, fetchFn })).provider).toBe("xkiro");
  expect(rpc.mock.calls[0][0]).toBe("rpc/intelligence_capacity");
});
it("never sends image-bearing or oversized sources to text-only Groq", async () => {
  const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => reply());
  await generateIntelligence({ ...input, images: [{ mimeType: "image/png", data: "fixture", label: "Page 1" }], fetchFn });
  await generateIntelligence({ ...input, text: "x".repeat(16000), fetchFn });
  expect(fetchFn.mock.calls.every(call => String(call[0]).startsWith("https://api.xkiro.com/"))).toBe(true);
});
it("falls back without retrying a provider quota 429", async () => {
  const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValueOnce(reply());
  expect((await generateIntelligence({ ...input, fetchFn })).provider).toBe("xkiro");
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls.map(call => call[0])).toEqual(["rpc/groq_capacity", "rpc/groq_capacity", "rpc/groq_capacity", "rpc/intelligence_capacity", "rpc/intelligence_capacity", "rpc/intelligence_capacity"]);
});
it("falls back when the Groq pool is full or daily exhausted", async () => {
  rpc.mockImplementation(async (path, request) => path === "rpc/groq_capacity" && JSON.parse(request.body).p_action === "reserve" ? 3 : 0);
  const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => reply());
  expect((await generateIntelligence({ ...input, fetchFn })).provider).toBe("xkiro");
  expect(fetchFn).toHaveBeenCalledTimes(1);
});
it("fails closed when the independent budget or rollout flag is disabled", async () => {
  vi.stubEnv("MURATTAB_GROQ_ENABLED", "false");
  const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => reply());
  expect((await generateIntelligence({ ...input, fetchFn })).provider).toBe("xkiro");
  expect(fetchFn).toHaveBeenCalledTimes(1);
});
