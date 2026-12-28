import type { ScheduleExtractor } from "@/domain/models";
import { RawExtractionResponseSchema } from "@/domain/ai/extraction-schema";
import { normalizeExtractionResult } from "@/domain/ai/normalizer";
import { SCHEDULE_EXTRACTION_SYSTEM_PROMPT, SCHEDULE_EXTRACTION_USER_PROMPT } from "@/domain/ai/prompt";
import { generateIntelligence } from "./intelligence-gateway";
import { readStudyDocument } from "./study-documents";

export class IntelligenceScheduleExtractor implements ScheduleExtractor {
  async extract(input: { fileName: string; bytes: Uint8Array; mimeType?: string }) {
    const deadline = Date.now() + 50_000;
    const signal = AbortSignal.timeout(50_000);
    const extension = input.mimeType === "application/pdf" ? "pdf" : input.mimeType === "image/png" ? "png" : input.mimeType === "image/webp" ? "webp" : "jpg";
    const source = await readStudyDocument(new File([input.bytes as Uint8Array<ArrayBuffer>], `schedule.${extension}`), signal, 4 * 1024 * 1024);
    const output = await generateIntelligence({
      system: SCHEDULE_EXTRACTION_SYSTEM_PROMPT,
      text: SCHEDULE_EXTRACTION_USER_PROMPT,
      images: source.images, schema: RawExtractionResponseSchema,
      signal, budgetMs: Math.max(1, deadline - Date.now()),
      geminiModel: process.env.GEMINI_MODEL,
      validate: result => Object.hasOwn(result, "courses")
    });
    return normalizeExtractionResult(output.result);
  }
}
