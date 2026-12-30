import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/server/push/supabase-rest", () => ({ supabaseRest: rpc }));
import { consumeExtractionRateLimit, resetAiUsageGuardForTests } from "@/server/ai/usage-guard";
import { acquireCapacity, CapacityError, withIntelligenceClient } from "@/server/ai/capacity-budget";

beforeEach(() => { rpc.mockReset().mockResolvedValue(0); });
afterEach(() => vi.useRealTimers());
const calls = () => rpc.mock.calls.map(call => JSON.parse(call[1].body));
describe("distributed capacity lease", () => {
  it("admits 500 distinct clients to distributed guarding without the old instance burst cap", () => {
    resetAiUsageGuardForTests();
    for (let index = 0; index < 500; index++) expect(consumeExtractionRateLimit(`synthetic-${index}`, 1000, { skipGlobal: true }).allowed).toBe(true);
    expect(consumeExtractionRateLimit("synthetic-0", 1000, { skipGlobal: true }).allowed).toBe(true);
    expect(consumeExtractionRateLimit("synthetic-0", 1000, { skipGlobal: true }).allowed).toBe(true);
    expect(consumeExtractionRateLimit("synthetic-0", 1000, { skipGlobal: true }).scope).toBe("client");
    resetAiUsageGuardForTests();
  });
  it("reconciles actual usage and refunds only the unused reservation", async () => {
    const lease = await acquireCapacity(AbortSignal.timeout(10000));
    await lease.reserve(20000);
    await lease.reconcile(20000, 3000);
    await lease.release();
    expect(calls().map(c => [c.p_action,c.p_tokens])).toEqual([["acquire",0],["reserve",20000],["release",17000]]);
  });
  it("charges unmeasured failed attempts and records underestimated usage", async () => {
    const lease = await acquireCapacity(AbortSignal.timeout(10000));
    await lease.reserve(10000); // Unknown failed attempt, no refund.
    await lease.reserve(10000);
    await lease.reconcile(10000, 12000);
    await lease.release();
    expect(calls().map(c => [c.p_action,c.p_tokens])).toContainEqual(["record",2000]);
    expect(calls().at(-1).p_tokens).toBe(0);
  });
  it("rejects exhausted client budgets before a provider can run", async () => {
    const lease = await acquireCapacity(AbortSignal.timeout(10000));
    rpc.mockResolvedValueOnce(4);
    await expect(lease.reserve(20000)).rejects.toMatchObject({ code: "CLIENT_BUDGET" });
    await lease.release();
    expect(calls().at(-1).p_tokens).toBe(0);
  });
  it("cleans a waiting ticket when the browser cancels", async () => {
    vi.useFakeTimers();
    rpc.mockResolvedValueOnce(1).mockResolvedValue(0);
    const controller = new AbortController();
    const pending = acquireCapacity(controller.signal);
    const rejected = expect(pending).rejects.toBeDefined();
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await rejected;
    expect(calls().at(-1).p_action).toBe("release");
  });
  it("bounds the queue and keeps anonymous client contexts isolated", async () => {
    rpc.mockResolvedValueOnce(2).mockResolvedValue(0);
    await expect(acquireCapacity(AbortSignal.timeout(10000))).rejects.toBeInstanceOf(CapacityError);
    await Promise.all(["a".repeat(24),"b".repeat(24)].map(client => withIntelligenceClient(client, async () => {
      const lease = await acquireCapacity(AbortSignal.timeout(10000));
      await lease.release();
    })));
    const clients = new Set(calls().filter(c => c.p_action === "acquire").map(c => c.p_client));
    expect(clients.has("a".repeat(24))).toBe(true);
    expect(clients.has("b".repeat(24))).toBe(true);
  });
});
