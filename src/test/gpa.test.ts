import { describe, expect, it } from "vitest";
import { simulateGpa } from "@/domain/gpa";

describe("GPA simulator", () => {
  it("weights grades and calculates the semester average required for a target", () => {
    const result = simulateGpa({ scale: 4, currentGpa: 3, completedCredits: 30, courses: [{ credits: 3, grade: 4 }, { credits: 1, grade: 2 }], target: 3.1 });
    expect(result.semester).toBeCloseTo(3.5);
    expect(result.cumulative).toBeCloseTo(104 / 34);
    expect(result.required).toBeCloseTo(3.85);
    expect(result.targetPossible).toBe(true);
  });
  it("reports impossible targets and handles a first semester", () => {
    expect(simulateGpa({ scale: 100, currentGpa: 0, completedCredits: 0, courses: [{ credits: 3, grade: 80 }] }).cumulative).toBe(80);
    expect(simulateGpa({ scale: 4, currentGpa: 1, completedCredits: 100, courses: [{ credits: 3, grade: 4 }], target: 4 }).targetPossible).toBe(false);
  });
  it("rejects invalid or missing inputs", () => {
    expect(() => simulateGpa({ scale: 4, currentGpa: 5, completedCredits: 20, courses: [{ credits: 3, grade: 3 }] })).toThrow();
    expect(() => simulateGpa({ scale: 4, currentGpa: 0, completedCredits: 0, courses: [] })).toThrow();
    expect(() => simulateGpa({ scale: 4, currentGpa: 0, completedCredits: 0, courses: [{ credits: 0, grade: 3 }] })).toThrow();
    expect(() => simulateGpa({ scale: 4, currentGpa: 0, completedCredits: Number.MAX_SAFE_INTEGER, courses: [{ credits: 3, grade: 3 }] })).toThrow();
    expect(() => simulateGpa({ scale: Infinity, currentGpa: 0, completedCredits: 0, courses: [{ credits: 3, grade: 3 }] })).toThrow();
  });
});
