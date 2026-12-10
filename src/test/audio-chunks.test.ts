import { describe, expect, it } from "vitest";
import { encodeWavChunks } from "@/domain/audio-chunks";

describe("independently decodable WAV chunks", () => {
  it("writes a complete header per chunk, preserves samples and order, and stays under the limit", () => {
    const chunks = encodeWavChunks([new Float32Array([-1, 0, 1, 0.5, -0.5])], 8000, 48);
    expect(chunks.map(chunk => chunk.length)).toEqual([48, 48, 46]);
    expect(chunks.map(chunk => new TextDecoder().decode(chunk.slice(0, 4)))).toEqual(["RIFF", "RIFF", "RIFF"]);
    expect(chunks.map(chunk => new DataView(chunk.buffer).getUint32(40, true))).toEqual([4, 4, 2]);
    expect(chunks.map(chunk => new DataView(chunk.buffer).getInt16(44, true))).toEqual([-32768, 32767, -16384]);
  });
  it("rejects malformed channels and limits", () => {
    expect(() => encodeWavChunks([], 8000)).toThrow();
    expect(() => encodeWavChunks([new Float32Array(2), new Float32Array(1)], 8000)).toThrow();
    expect(() => encodeWavChunks([new Float32Array(1)], 8000, 45)).toThrow();
  });
});
