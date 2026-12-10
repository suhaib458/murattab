import { z } from "zod";

/** The provider must return a grounded result; missing data is not filled in. */
export const LectureAnalysisSchema = z.object({
  transcript: z.string().trim().min(1).max(120_000),
  summary: z.string().trim().min(1).max(20_000),
  concepts: z.array(z.string().trim().min(1).max(1_000)).max(40),
  questions: z.array(z.object({ question: z.string().trim().min(1).max(2_000), answer: z.string().trim().min(1).max(4_000) })).max(40),
  flashcards: z.array(z.object({ front: z.string().trim().min(1).max(2_000), back: z.string().trim().min(1).max(4_000) })).max(60)
}).strict();

export type LectureAnalysis = z.infer<typeof LectureAnalysisSchema>;

/** Conservative inline upload budget; multipart framing stays below the host limit. */
export const MAX_INLINE_LECTURE_BYTES = 3_500_000;
export const SUPPORTED_LECTURE_MIME_TYPES = ["audio/webm", "audio/mp4", "audio/mpeg", "audio/wav", "audio/ogg"] as const;

export function validateLectureUpload(input: { consent: boolean; mimeType: string; size: number }): boolean {
  const mime = input.mimeType.split(";")[0].trim().toLowerCase();
  return input.consent && SUPPORTED_LECTURE_MIME_TYPES.some(type => type === mime) && Number.isSafeInteger(input.size) && input.size > 0 && input.size <= MAX_INLINE_LECTURE_BYTES;
}
