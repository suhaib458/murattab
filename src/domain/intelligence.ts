import { z } from "zod";

export const StudyOptionsSchema = z.object({
  task: z.enum(["summary", "exam", "question", "flashcards", "grade"]),
  language: z.enum(["ar", "en"]).default("ar"),
  detail: z.enum(["brief", "standard", "detailed"]).default("standard"),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  count: z.number().int().min(1).max(30).default(10)
});
export type StudyOptions = z.infer<typeof StudyOptionsSchema>;
export const StudyQuestionSchema = z.object({
  type: z.enum(["multiple_choice", "true_false", "fill_blank", "short_answer", "matching"]),
  topic: z.string().min(1).max(200),
  question: z.string().min(1).max(2000),
  choices: z.array(z.string().min(1).max(1000)).max(10),
  answer: z.string().trim().min(1).max(2000),
  explanation: z.string().min(1).max(3000),
  source: z.string().max(200)
}).strict().superRefine((item, ctx) => {
  if (["multiple_choice", "true_false", "matching"].includes(item.type) &&
    (item.choices.length < 2 || !item.choices.includes(item.answer) || new Set(item.choices).size !== item.choices.length)) {
    ctx.addIssue({ code: "custom", message: "Answer must match a unique choice." });
  }
  if ((item.type === "true_false" && item.choices.length !== 2) ||
    (["fill_blank", "short_answer"].includes(item.type) && item.choices.length !== 0)) {
    ctx.addIssue({ code: "custom", message: "Choices do not match the question type." });
  }
});
export const StudyResultSchema = z.object({
  title: z.string().min(1).max(300),
  summary: z.string().max(30000),
  sections: z.array(z.object({ heading: z.string().max(300), content: z.string().max(6000), source: z.string().max(200) }).strict()).max(40),
  concepts: z.array(z.object({ term: z.string().max(300), definition: z.string().max(2000), source: z.string().max(200) }).strict()).max(50),
  questions: z.array(StudyQuestionSchema).max(30),
  flashcards: z.array(z.object({ front: z.string().min(1).max(2000), back: z.string().min(1).max(3000), source: z.string().max(200) }).strict()).max(60),
  limitations: z.array(z.string().max(1000)).max(15)
}).strict();
export type StudyResult = z.infer<typeof StudyResultSchema>;
export const StudyGradingInputSchema = z.array(z.object({
  question: StudyQuestionSchema,
  submitted: z.string().max(4000)
}).strict()).min(1).max(30);
export const StudyGradingResultSchema = z.object({
  evaluations: z.array(z.object({
    index: z.number().int().min(0).max(29),
    correct: z.boolean(),
    explanation: z.string().min(1).max(2000),
    practice: z.string().min(1).max(2000)
  }).strict()).min(1).max(30)
}).strict();

/** Objective comparisons only. Free responses remain self-assessed against the rubric. */
export function gradeStudyExam(questions: StudyResult["questions"], answers: string[]) {
  const normalize = (value: string) => value.trim().normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ");
  return questions.map((question, index) => ({
    ...question,
    submitted: answers[index] ?? "",
    correct: question.type === "short_answer" ? null : normalize(answers[index] ?? "") === normalize(question.answer)
  }));
}
