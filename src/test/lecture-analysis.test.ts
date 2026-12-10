import { describe, expect, it } from "vitest";
import { LectureAnalysisSchema, MAX_INLINE_LECTURE_BYTES, validateLectureUpload } from "@/domain/lecture-analysis";

describe("lecture privacy and output contract", () => {
  it("requires explicit consent, supported audio, and a bounded nonempty file", () => {
    const valid = { consent: true, mimeType: "audio/webm;codecs=opus", size: 500 };
    expect(validateLectureUpload(valid)).toBe(true);
    expect(validateLectureUpload({ ...valid, consent: false })).toBe(false);
    expect(validateLectureUpload({ ...valid, mimeType: "text/html" })).toBe(false);
    expect(validateLectureUpload({ ...valid, size: 0 })).toBe(false);
    expect(validateLectureUpload({ ...valid, size: MAX_INLINE_LECTURE_BYTES + 1 })).toBe(false);
  });
  it("rejects incomplete or malformed AI output rather than inventing a result", () => {
    const valid = { transcript: "نص المحاضرة", summary: "ملخص", concepts: ["مفهوم"], questions: [{ question: "سؤال؟", answer: "الإجابة" }], flashcards: [{ front: "وجه", back: "ظهر" }] };
    expect(LectureAnalysisSchema.safeParse(valid).success).toBe(true);
    expect(LectureAnalysisSchema.safeParse({ ...valid, transcript: "" }).success).toBe(false);
    expect(LectureAnalysisSchema.safeParse({ ...valid, questions: [{ question: "سؤال" }] }).success).toBe(false);
    expect(LectureAnalysisSchema.safeParse({ ...valid, extra: "unexpected" }).success).toBe(false);
  });
});
