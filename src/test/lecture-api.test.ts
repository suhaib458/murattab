import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAiUsageGuardForTests } from "@/server/ai/usage-guard";

const provider = vi.hoisted(() => ({ transcribe: vi.fn(async () => "نص المقطع"), analyze: vi.fn(async () => ({ transcript: "نص", summary: "ملخص", concepts: [], questions: [], flashcards: [] })) }));
vi.mock("@/server/ai/lecture-provider", () => ({ LectureProvider: class { transcribe = provider.transcribe; analyze = provider.analyze; } }));
import { POST } from "@/app/api/lecture/analyze/route";

function makeRequest(form: FormData, headers: Record<string, string> = {}) {
  return new Request("https://example.test/api/lecture/analyze", { method: "POST", headers: { "x-murattab-client": "web", origin: "https://example.test", ...headers }, body: form });
}

describe("lecture API privacy and guards", () => {
  beforeEach(() => { vi.stubEnv("LECTURE_AI_ENABLED", "true"); vi.stubEnv("GEMINI_API_KEY", "test-only"); vi.stubEnv("GEMINI_LECTURE_MODEL", "test-model"); resetAiUsageGuardForTests(); vi.clearAllMocks(); });
  afterEach(() => vi.unstubAllEnvs());
  it("rejects cross-origin and missing consent before provider invocation", async () => {
    const form = new FormData(); form.set("action", "analyze"); form.set("transcript", "نص");
    expect((await POST(makeRequest(form, { origin: "https://other.test" }))).status).toBe(403);
    expect((await POST(makeRequest(form))).status).toBe(400);
    expect(provider.analyze).not.toHaveBeenCalled();
  });
  it("rejects invalid audio and oversized requests", async () => {
    const form = new FormData(); form.set("action", "transcribe"); form.set("consent", "true"); form.set("audio", new Blob(["bad"], { type: "text/plain" }));
    expect((await POST(makeRequest(form))).status).toBe(400);
    expect((await POST(makeRequest(form, { "content-length": "4000000" }))).status).toBe(413);
    expect(provider.transcribe).not.toHaveBeenCalled();
  });
  it("requires explicit feature configuration and returns non-cacheable analysis", async () => {
    const form = new FormData(); form.set("action", "analyze"); form.set("consent", "true"); form.set("transcript", "نص");
    vi.stubEnv("LECTURE_AI_ENABLED", "false");
    expect((await POST(makeRequest(form))).status).toBe(503);
    vi.stubEnv("LECTURE_AI_ENABLED", "true");
    const response = await POST(makeRequest(form));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(provider.analyze).toHaveBeenCalledWith("نص");
  });
});
