import { describe, expect, it, vi } from "vitest";
import { transcribeLectureChunks } from "@/domain/lecture-batch";
import { MAX_INLINE_LECTURE_BYTES } from "@/domain/lecture-analysis";

describe("lecture transcription batches", () => {
  it("requires processing consent before calling the provider", async () => {
    const transcribe = vi.fn();
    await expect(transcribeLectureChunks({ consent: false, chunks: [new Uint8Array(1)], transcribe })).rejects.toThrow("PROCESSING_CONSENT_REQUIRED");
    expect(transcribe).not.toHaveBeenCalled();
  });
  it("preserves chunk order and reports progress", async () => {
    const progress = vi.fn();
    const transcribe = vi.fn(async (_chunk: Uint8Array, index: number) => `جزء ${index + 1}`);
    const result = await transcribeLectureChunks({ consent: true, chunks: [new Uint8Array(1), new Uint8Array(1)], transcribe, onProgress: progress });
    expect(result).toBe("جزء 1\n\nجزء 2");
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]]);
  });
  it("stops on cancellation, oversized audio, and failed output", async () => {
    const controller = new AbortController();
    const transcribe = vi.fn(async () => { controller.abort(); return "نص"; });
    await expect(transcribeLectureChunks({ consent: true, chunks: [new Uint8Array(1), new Uint8Array(1)], transcribe, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(transcribe).toHaveBeenCalledTimes(1);
    await expect(transcribeLectureChunks({ consent: true, chunks: [new Uint8Array(MAX_INLINE_LECTURE_BYTES + 1)], transcribe })).rejects.toThrow("INVALID_AUDIO_CHUNKS");
    await expect(transcribeLectureChunks({ consent: true, chunks: [new Uint8Array(1)], transcribe: async () => " " })).rejects.toThrow("EMPTY_TRANSCRIPTION");
  });
});
