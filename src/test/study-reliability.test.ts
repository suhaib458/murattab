import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { PNG } from "pngjs";
import { z } from "zod";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/server/push/supabase-rest", () => ({ supabaseRest: rpc }));
import { readStudyDocument } from "@/server/ai/study-documents";
import { analyzeStudySource } from "@/server/ai/study-service";
import { estimateIntelligenceReservation, generateIntelligence, intelligenceUsage } from "@/server/ai/intelligence-gateway";
import { StudyQuestionSchema, type StudyResult } from "@/domain/intelligence";

const question = { type: "matching" as const, topic: "Synthetic topic", question: "Match A", choices: ["B", "C"], answer: "B", explanation: "A is B", source: "Slide 1" };
const result: StudyResult = { title: "Synthetic fixture", summary: "A is B", sections: [], concepts: [], questions: [question], flashcards: [], limitations: [] };
const options = { task: "summary" as const, language: "ar" as const, detail: "standard" as const, difficulty: "medium" as const, count: 5 };
const reply = (body: unknown, incoming = 100, outgoing = 200) => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(body) } }], usage: { prompt_tokens: incoming, completion_tokens: outgoing } });
beforeEach(() => {
  vi.stubEnv("MURATTAB_INTELLIGENCE_ENABLED", "true");
  vi.stubEnv("MURATTAB_CAPACITY_ENABLED", "false");
  vi.stubEnv("XKIRO_API_KEY", "test-only");
  vi.stubEnv("XKIRO_MODEL", "qwen/qwen3.8-omni-flash:free");
  vi.stubEnv("AI_PRIMARY_PROVIDER", "xkiro");
  vi.stubEnv("AI_FALLBACK_PROVIDER", "none");
  vi.stubEnv("XKIRO_TEXT_MODEL", "");
  vi.stubEnv("XKIRO_TEXT_FALLBACK_MODELS", "");
  rpc.mockReset().mockResolvedValue(0);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("bounded study validation repair", () => {
  it("regenerates an empty matching answer once, retaining the source and strict schema", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ ...result, questions: [{ ...question, answer: "" }] }, 500, 600)).mockResolvedValueOnce(reply(result));
    vi.stubGlobal("fetch", fetchFn);
    expect((await analyzeStudySource({ text: "[Slide 1] A is B", images: [], limitations: [], labels: ["Slide 1"] }, options, AbortSignal.timeout(10000))).result).toEqual(result);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const bodies = fetchFn.mock.calls.map(call => JSON.parse(String(call[1]?.body)));
    expect(bodies[1].messages[0].content).toContain("questions.0.answer");
    expect(bodies[1].messages[1]).toEqual(bodies[0].messages[1]);
    expect(bodies[1].max_tokens).toBe(5000);
    expect(intelligenceUsage().slice(-2).map(entry => [entry.outcome, entry.inputTokens, entry.outputTokens])).toEqual([["failed", 500, 600], ["success", 100, 200]]);
  });
  it("never fills answers or accepts multi-pair matching objects after repair fails", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => reply({ ...result, questions: [{ ...question, answer: "", choices: [{ left: "A", right: "B" }], pairs: [] }] }));
    vi.stubGlobal("fetch", fetchFn);
    await expect(analyzeStudySource({ text: "A is B", images: [], limitations: [] }, options, AbortSignal.timeout(10000))).rejects.toThrow("UNAVAILABLE");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it("retains Gemini fallback after the bounded Qwen repair is exhausted", async () => {
    vi.stubEnv("AI_FALLBACK_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "test-only");
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply({})).mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(result) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 200, totalTokenCount: 350 } }));
    vi.stubGlobal("fetch", fetchFn);
    expect((await analyzeStudySource({ text: "A is B", images: [], labels: ["Slide 1"], limitations: [] }, options, AbortSignal.timeout(10000))).provider).toBe("gemini");
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(intelligenceUsage().at(-1)).toMatchObject({ totalTokens: 350 });
  });
  it("rejects invented source labels and wrong exam counts", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => reply({ ...result, questions: [{ ...question, source: "Item 1" }] }));
    vi.stubGlobal("fetch", fetchFn);
    await expect(analyzeStudySource({ text: "A is B", images: [], labels: ["Slide 1"], limitations: [] }, options, AbortSignal.timeout(10000))).rejects.toThrow();
    fetchFn.mockClear().mockImplementation(async () => reply(result));
    await expect(analyzeStudySource({ text: "A is B", images: [], labels: ["Slide 1"], limitations: [] }, { ...options, task: "exam" }, AbortSignal.timeout(10000))).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it("repairs malformed JSON with the complete original source", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "stop", message: { content: "{" } }], usage: { prompt_tokens: 10, completion_tokens: 10 } })).mockResolvedValueOnce(reply(result));
    vi.stubGlobal("fetch", fetchFn);
    await expect(analyzeStudySource({ text: "A is B", images: [], labels: ["Slide 1"], limitations: [] }, options, AbortSignal.timeout(10000))).resolves.toBeDefined();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it("honors cancellation without another provider attempt", async () => {
    const abort = new AbortController();
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => { abort.abort(); return reply({}); });
    vi.stubGlobal("fetch", fetchFn);
    await expect(analyzeStudySource({ text: "A", images: [], limitations: [] }, options, abort.signal)).rejects.toThrow("CANCELLED");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("keeps choice types strict including whitespace-only answers", () => {
    expect(StudyQuestionSchema.safeParse({ ...question, answer: "   " }).success).toBe(false);
    expect(StudyQuestionSchema.safeParse({ ...question, type: "short_answer" }).success).toBe(false);
    expect(StudyQuestionSchema.safeParse({ ...question, type: "true_false", choices: ["A", "B", "C"] }).success).toBe(false);
  });
});

describe("attempt usage and reservation", () => {
  it("repairs output truncation once but does not re-prompt safety refusals", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "length", message: { content: "{" } }], usage: { prompt_tokens: 5, completion_tokens: 20 } })).mockResolvedValueOnce(reply({ summary: "valid" }));
    await expect(generateIntelligence({ system: "Synthetic", text: "Source", schema: z.object({ summary: z.string() }), repairInvalidResponse: true, fetchFn })).resolves.toBeDefined();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    fetchFn.mockClear().mockResolvedValue(Response.json({ choices: [{ finish_reason: "content_filter", message: { content: "" } }] }));
    await expect(generateIntelligence({ system: "Synthetic", text: "Source", schema: z.object({ summary: z.string() }), repairInvalidResponse: true, fetchFn })).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("sizes a two-page request below the client cap without discarding images", () => {
    const images = Array.from({ length: 2 }, () => ({ data: "fixture", label: "Page", mimeType: "image/png", width: 1200, height: 1700 }));
    const reservation = estimateIntelligenceReservation("system", "source", images, 5000);
    expect(reservation).toBeGreaterThan(10000);
    expect(reservation).toBeLessThan(60000);
    expect(estimateIntelligenceReservation("", "", [{ ...images[0], width: undefined }], 5000)).toBe(30002);
  });
  it("settles a failed attempt before reserving a repair and accounts for both", async () => {
    vi.stubEnv("MURATTAB_CAPACITY_ENABLED", "true");
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({}, 1000, 1200)).mockResolvedValueOnce(reply({ summary: "valid" }, 500, 700));
    await generateIntelligence({ system: "Synthetic", text: "Source", schema: z.object({ summary: z.string() }), fetchFn, repairInvalidResponse: true });
    const calls = rpc.mock.calls.map(call => JSON.parse(call[1].body));
    expect(calls.map(call => call.p_action)).toEqual(["acquire", "reserve", "release", "acquire", "reserve", "release"]);
    expect(calls[1].p_ticket).not.toBe(calls[4].p_ticket);
    expect(calls[1].p_tokens - calls[2].p_tokens).toBe(2200);
    expect(calls[4].p_tokens - calls[5].p_tokens).toBe(1200);
  });
  it("does not refund missing/null usage on a failed provider attempt", async () => {
    vi.stubEnv("MURATTAB_CAPACITY_ENABLED", "true");
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: {}, usage: { prompt_tokens: null, completion_tokens: null } }));
    await expect(generateIntelligence({ system: "Synthetic", text: "Source", schema: z.object({ summary: z.string() }), fetchFn })).rejects.toThrow();
    const calls = rpc.mock.calls.map(call => JSON.parse(call[1].body));
    expect(calls.at(-1)).toMatchObject({ p_action: "release", p_tokens: 0 });
    expect(intelligenceUsage().at(-1)).toMatchObject({ inputTokens: null, outputTokens: null });
  });
});

function presentation(slides: number, imageCount = 0, side = 2) {
  const entries: Record<string, Uint8Array> = {
    "ppt/presentation.xml": strToU8(`<p:presentation><p:sldIdLst>${Array.from({ length: slides }, (_, i) => `<p:sldId r:id="s${i}"/>`).join("")}</p:sldIdLst></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": strToU8(`<Relationships>${Array.from({ length: slides }, (_, i) => `<Relationship Id="s${i}" Target="slides/slide${i}.xml"/>`).join("")}</Relationships>`)
  };
  const png = PNG.sync.write(new PNG({ width: side, height: side }));
  for (let i = 0; i < slides; i++) {
    entries[`ppt/slides/slide${i}.xml`] = strToU8(`<a:p><a:t>Fixture ${i + 1}</a:t></a:p>`);
    if (i < imageCount) {
      entries[`ppt/slides/_rels/slide${i}.xml.rels`] = strToU8(`<Relationships><Relationship Id="img" Target="../media/img${i}.png"/></Relationships>`);
      entries[`ppt/media/img${i}.png`] = png;
    }
  }
  return new File([zipSync(entries) as Uint8Array<ArrayBuffer>], "synthetic.pptx");
}
describe("complete bounded presentation reading", () => {
  it("reads every one of 48 slides and 19 images and labels their original positions", async () => {
    const source = await readStudyDocument(presentation(48, 19), AbortSignal.timeout(10000));
    expect(source.images).toHaveLength(19);
    expect(source.text.match(/\[Slide \d+\]/g)).toHaveLength(48);
    expect(source.text).toContain("Fixture 48");
    expect(source.images[18]).toMatchObject({ label: "Slide 19 — Embedded illustration ppt/media/img18.png", width: 2, height: 2 });
    expect(source.labels).toContain("Slide 48");
  });
  it("rejects over-limit slides/images and cumulative pixels instead of truncating", async () => {
    await expect(readStudyDocument(presentation(61), AbortSignal.timeout(10000))).rejects.toThrow("SLIDE_LIMIT");
    await expect(readStudyDocument(presentation(30, 25), AbortSignal.timeout(10000))).rejects.toThrow("DOCUMENT_TOO_LARGE");
    await expect(readStudyDocument(presentation(19, 19, 1000), AbortSignal.timeout(10000))).rejects.toThrow("DOCUMENT_TOO_LARGE");
  });
  it("stops before reading when cancelled", async () => {
    const abort = new AbortController(); abort.abort();
    await expect(readStudyDocument(presentation(1), abort.signal)).rejects.toBeDefined();
  });
});
