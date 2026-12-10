export interface GpaCourse { credits: number; grade: number }
export interface GpaInput { scale: number; currentGpa: number; completedCredits: number; courses: GpaCourse[]; target?: number }

/** Weighted projections only. Repeated courses need the institution's policy applied separately. */
export function simulateGpa(input: GpaInput) {
  const { scale, currentGpa, completedCredits, courses, target } = input;
  if (!Number.isFinite(scale) || scale <= 0 || scale > 100 || !Number.isFinite(currentGpa) || currentGpa < 0 || currentGpa > scale || !Number.isSafeInteger(completedCredits) || completedCredits < 0 || completedCredits > 10000) throw new Error("Invalid previous GPA");
  if (!courses.length || courses.length > 100 || courses.some(c => !Number.isSafeInteger(c.credits) || c.credits <= 0 || c.credits > 100 || !Number.isFinite(c.grade) || c.grade < 0 || c.grade > scale)) throw new Error("Invalid courses");
  if (target !== undefined && (!Number.isFinite(target) || target < 0 || target > scale)) throw new Error("Invalid target");
  const semesterCredits = courses.reduce((sum, c) => sum + c.credits, 0);
  const points = courses.reduce((sum, c) => sum + c.credits * c.grade, 0);
  const semester = points / semesterCredits;
  const cumulative = (currentGpa * completedCredits + points) / (completedCredits + semesterCredits);
  const required = target === undefined ? undefined : (target * (completedCredits + semesterCredits) - currentGpa * completedCredits) / semesterCredits;
  return { semester, cumulative, required, targetPossible: required === undefined ? undefined : required <= scale };
}
