import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { encodeWavChunks } from "@/domain/audio-chunks";
import { MAX_INLINE_LECTURE_BYTES } from "@/domain/lecture-analysis";

const provider = vi.hoisted(() => ({ transcribe: vi.fn(async () => "نص المقطع"), analyze: vi.fn(async () => ({ transcript: "نص", summary: "ملخص", concepts: [], questions: [], flashcards: [] })) }));
vi.mock("@/server/ai/lecture-provider", () => ({ LectureProvider: class { transcribe = provider.transcribe; analyze = provider.analyze; } }));
const reserve = vi.hoisted(() => vi.fn<() => Promise<number>>());
vi.mock("@/server/push/supabase-rest", () => ({ supabaseRest: reserve }));
import { GET, POST } from "@/app/api/lecture/analyze/route";

function makeRequest(form: FormData, headers: Record<string, string> = {}) {
  return new Request("https://example.test/api/lecture/analyze", { method: "POST", headers: { "x-murattab-client": "web", origin: "https://example.test", ...headers }, body: form });
}

describe("lecture API privacy and guards", () => {
  beforeEach(() => {
    vi.stubEnv("LECTURE_AI_ENABLED", "true");
    vi.stubEnv("LECTURE_GEMINI_API_KEY", "test-only");
    vi.stubEnv("GEMINI_LECTURE_TRANSCRIBE_MODEL", "test-speech-model");
    vi.stubEnv("GEMINI_LECTURE_MODEL", "test-model");
    vi.stubEnv("SUPABASE_URL", "https://example.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
    vi.stubEnv("VERCEL", "");
    vi.clearAllMocks();
    reserve.mockReset().mockResolvedValue(0);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("rejects cross-origin and missing consent before provider invocation", async () => {
    const form = new FormData(); form.set("action", "analyze"); form.set("transcript", "نص");
    expect((await POST(makeRequest(form, { origin: "https://other.test" }))).status).toBe(403);
    expect((await POST(makeRequest(form))).status).toBe(400);
    expect(provider.analyze).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });
  it("rejects invalid audio and oversized requests", async () => {
    const form = new FormData(); form.set("action", "transcribe"); form.set("consent", "true"); form.set("audio", new Blob(["bad"], { type: "text/plain" }));
    expect((await POST(makeRequest(form))).status).toBe(400);
    expect((await POST(makeRequest(form, { "content-length": "4000000" }))).status).toBe(413);
    const streamed = new Request("https://example.test/api/lecture/analyze", {
      method: "POST",
      headers: { "x-murattab-client": "web", "content-type": "multipart/form-data; boundary=oversize" },
      duplex: "half",
      body: new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new Uint8Array(MAX_INLINE_LECTURE_BYTES + 16_385)); controller.close(); }
      })
    } as RequestInit & { duplex: "half" });
    expect((await POST(streamed)).status).toBe(413);
    form.set("audio", new Blob([new Uint8Array(48)], { type: "audio/wav" }));
    expect((await POST(makeRequest(form))).status).toBe(400);
    expect(provider.transcribe).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });
  it("requires explicit feature configuration and returns non-cacheable analysis", async () => {
    const form = new FormData(); form.set("action", "analyze"); form.set("consent", "true"); form.set("transcript", "نص");
    vi.stubEnv("LECTURE_AI_ENABLED", "false");
    expect(await GET(makeRequest(form)).json()).toEqual({ available: false });
    expect((await POST(makeRequest(form))).status).toBe(503);
    vi.stubEnv("LECTURE_AI_ENABLED", "true");
    const response = await POST(makeRequest(form));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(provider.analyze).toHaveBeenCalledWith("نص");
  });
  it("only offers hosted free analysis in Jordan", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("LECTURE_FREE_KEY_SHA256", createHash("sha256").update("test-only").digest("hex"));
    const form = new FormData();
    form.set("action", "analyze");
    form.set("consent", "true");
    form.set("transcript", "نص");
    expect(await GET(makeRequest(form, { "x-vercel-ip-country": "JO" })).json()).toEqual({ available: true });
    expect(await GET(makeRequest(form)).json()).toEqual({ available: false });
    expect((await POST(makeRequest(form, { "x-vercel-ip-country": "GB" }))).status).toBe(403);
    expect(reserve).not.toHaveBeenCalled();
    vi.stubEnv("LECTURE_GEMINI_API_KEY", "different-key");
    expect(await GET(makeRequest(form, { "x-vercel-ip-country": "JO" })).json()).toEqual({ available: false });
  });
  it("reserves the shared quota before sending audio and fails closed when unavailable", async () => {
    const [wav] = encodeWavChunks([new Float32Array([0.5])], 16000);
    const form = new FormData();
    form.set("action", "transcribe");
    form.set("consent", "true");
    form.set("audio", new Blob([Uint8Array.from(wav)], { type: "audio/wav" }));
    reserve.mockRejectedValueOnce(new Error("database unavailable")).mockResolvedValueOnce(44);
    expect((await POST(makeRequest(form))).status).toBe(503);
    const limited = await POST(makeRequest(form));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("44");
    expect(provider.transcribe).not.toHaveBeenCalled();
    expect((await POST(makeRequest(form))).status).toBe(200);
    expect(provider.transcribe).toHaveBeenCalledOnce();
  });
});
