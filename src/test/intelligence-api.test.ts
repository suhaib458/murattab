import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const analyze = vi.hoisted(() => vi.fn());
const reserve = vi.hoisted(() => vi.fn());
vi.mock("@/server/ai/study-service", () => ({ analyzeStudySource: analyze }));
vi.mock("@/server/push/supabase-rest", () => ({ supabaseRest: reserve }));
import { GET, POST } from "@/app/api/intelligence/analyze/route";
import { resetAiUsageGuardForTests } from "@/server/ai/usage-guard";

function request(form: FormData, origin = "https://example.test") {
  return new Request("https://example.test/api/intelligence/analyze", {
    method: "POST", headers: { origin, "x-murattab-client": "web" }, body: form
  });
}
beforeEach(() => {
  resetAiUsageGuardForTests();
  vi.stubEnv("MURATTAB_INTELLIGENCE_ENABLED", "true");
  vi.stubEnv("XKIRO_API_KEY", "test-only");
  vi.stubEnv("SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
  reserve.mockReset().mockResolvedValue(0);
  analyze.mockReset();
});
afterEach(() => vi.unstubAllEnvs());
describe("Study endpoint", () => {
  it("keeps old clients on existing providers until the updated consent is submitted", async () => {
    analyze.mockResolvedValue({ result: { limitations: [] }, provider: "xkiro" });
    const form = new FormData();
    Object.entries({ consent: "true", task: "summary", language: "ar", detail: "brief", difficulty: "easy", count: "5", text: "Synthetic source" }).forEach(([key, value]) => form.set(key, value));
    expect((await POST(request(form))).status).toBe(200);
    expect(analyze.mock.calls[0][3]).toBe(false);
    form.set("providerConsent", "groq-v1");
    expect((await POST(request(form))).status).toBe(200);
    expect(analyze.mock.calls[1][3]).toBe(true);
    form.delete("consent");
    expect((await POST(request(form))).status).toBe(400);
    expect(analyze).toHaveBeenCalledTimes(2);
  });
  it("fails closed without the flag or quota service", async () => {
    vi.stubEnv("MURATTAB_INTELLIGENCE_ENABLED", "false");
    expect((await GET().json()).available).toBe(false);
    expect((await POST(request(new FormData()))).status).toBe(503);
    vi.stubEnv("MURATTAB_INTELLIGENCE_ENABLED", "true");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect((await GET().json()).available).toBe(false);
  });
  it("rejects other origins and missing processing consent before invoking providers", async () => {
    expect((await POST(request(new FormData(), "https://other.test"))).status).toBe(403);
    expect((await POST(request(new FormData()))).status).toBe(400);
    expect(reserve).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
  });
  it("never invokes the provider if shared quota verification fails", async () => {
    reserve.mockRejectedValue(new Error("synthetic failure"));
    const form = new FormData();
    Object.entries({ consent: "true", task: "summary", language: "ar", detail: "brief", difficulty: "easy", count: "5", text: "نص تجريبي" }).forEach(([key, value]) => form.set(key, value));
    const response = await POST(request(form));
    expect(response.status).toBe(502);
    expect(analyze).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain("synthetic failure");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});
