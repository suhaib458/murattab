import { describe, expect, it, vi } from "vitest";
import { LectureProvider } from "@/server/ai/lecture-provider";
import { encodeWavChunks } from "@/domain/audio-chunks";

function providerResponse(text: string) {
  return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
}

describe("lecture provider", () => {
  it("transcribes a validated WAV without putting the key in the URL", async () => {
    const fetchFn = vi.fn(async () => providerResponse("نص مسموع"));
    const provider = new LectureProvider({ apiKey: "test-key", model: "test-model", fetchFn: fetchFn as typeof fetch });
    const audio = encodeWavChunks([new Float32Array([0.5])], 8000)[0];
    expect(await provider.transcribe(audio)).toBe("نص مسموع");
    const call = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).not.toContain("test-key");
    expect(call[1].cache).toBe("no-store");
    const body = JSON.parse(String(call[1].body));
    expect(body.contents[0].parts[1].inlineData.mimeType).toBe("audio/wav");
    expect(body.systemInstruction).toBeUndefined();
  });
  it("validates structured study material and preserves the original transcript", async () => {
    const output = JSON.stringify({ summary: "ملخص", concepts: ["مفهوم"], questions: [{ question: "س؟", answer: "ج" }], flashcards: [{ front: "أ", back: "ب" }] });
    const provider = new LectureProvider({ apiKey: "test-key", model: "test-model", fetchFn: (async () => providerResponse(output)) as typeof fetch });
    expect((await provider.analyze("نص"))).toMatchObject({ transcript: "نص", summary: "ملخص" });
    const broken = new LectureProvider({ apiKey: "test-key", model: "test-model", fetchFn: (async () => providerResponse("{}")) as typeof fetch });
    await expect(broken.analyze("نص")).rejects.toThrow("LECTURE_PROVIDER_INVALID_RESPONSE");
  });
  it("rejects malformed audio before contacting the provider and handles quota errors", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 429 }));
    const provider = new LectureProvider({ apiKey: "test-key", model: "test-model", fetchFn: fetchFn as typeof fetch });
    await expect(provider.transcribe(new Uint8Array(44))).rejects.toThrow("INVALID_AUDIO_CHUNK");
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(provider.analyze("نص")).rejects.toThrow("LECTURE_PROVIDER_RATE_LIMIT");
  });
});
