/** Synthetic live integration check. Start the local build with approved server credentials first. */
import { chromium, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { StudyResultSchema, StudyGradingResultSchema } from "../src/domain/intelligence";

if (!process.argv.includes("--live")) throw new Error("Explicit --live is required.");
const base = new URL(process.env.INTELLIGENCE_TEST_BASE_URL || "http://localhost:3107");
if (base.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw new Error("Only a local test build is allowed. Never target Production.");
}
const report: Record<string, unknown> = { timestamp: new Date().toISOString(), fixture: "Synthetic educational content only", environment: "local production build with real Qwen and configured shared quota", passed: false };
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const termId = "4649c262-4d89-4dec-ae0b-ad8f3426d0ed";
    localStorage.setItem("murattab-fallback-v1", JSON.stringify({
      profile: { id: "2a497d24-559d-4b46-b686-5406faf9ce56", name: "طالب تجريبي", universityId: "ttu", facultyId: "198b8f50-8932-5eea-b267-0b48dfde70fd", majorId: "4d3811d3-7773-5c46-bdb4-373f2deb7222", createdAt: "2026-10-01T00:00:00.000Z" },
      settings: { id: "settings", theme: "light", onboardingComplete: true, splashShown: true, activeTermId: termId, guideSeen: true, completedGuideVersion: 1, schemaVersion: 1 },
      terms: [{ id: termId, name: "الفصل التجريبي", startsOn: "2026-10-11", endsOn: "2027-01-14", isCurrent: true }], courses: [], sessions: []
    }));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => {
      sessionStorage.setItem("integration-mic-requested", "true");
      return Promise.reject(new Error("Unexpected microphone request"));
    } } });
  });
  await page.goto(new URL("/lectures", base).href);
  const workbench = page.getByRole("region", { name: "أدوات الدراسة الذكية", exact: true });
  await expect(workbench.getByRole("button", { name: "إنشاء مواد الدراسة" })).toBeEnabled({ timeout: 15000 });
  report.openingDoesNotRequestMicrophone = await page.evaluate(() => sessionStorage.getItem("integration-mic-requested") === null);
  const availability = await context.request.get(new URL("/api/intelligence/analyze", base).href);
  report.availability = await availability.json();
  const noConsent = await context.request.post(new URL("/api/intelligence/analyze", base).href, {
    headers: { origin: base.origin, "x-murattab-client": "web" }, multipart: { task: "summary", text: "Synthetic source" }
  });
  expect(noConsent.status()).toBe(400);
  report.missingConsentStatus = noConsent.status();
  const foreign = await context.request.post(new URL("/api/intelligence/analyze", base).href, {
    headers: { origin: "https://other.example", "x-murattab-client": "web" }, multipart: { consent: "true" }
  });
  expect(foreign.status()).toBe(403);
  report.foreignOriginStatus = foreign.status();
  await workbench.getByRole("button", { name: "أو أدخل المحتوى أو السؤال مباشرة", exact: true }).click();
  await workbench.locator('textarea[name="text"]').fill("الخوارزمية سلسلة خطوات منتهية لحل مسألة. المتغير يخزن قيمة. الدالة تجمع تعليمات قابلة لإعادة الاستخدام. المكدس يزيل آخر عنصر أضيف أولاً (LIFO). الطابور يزيل أقدم عنصر أضيف أولاً (FIFO). البحث الثنائي يتطلب بيانات مرتبة. الرسم البياني الموجه له حواف ذات اتجاه. عند x=2 وy=3 يكون x+y=5. تعقيد الترتيب بالإدراج في أسوأ حالة O(n²). المصفوفة تتيح الوصول إلى عنصر باستخدام فهرسه.");
  await workbench.locator('select[name="task"]').selectOption("exam");
  await workbench.locator('input[name="count"]').fill("5");
  await workbench.locator('input[name="consent"]').check();
  console.log("Live exam integration started");
  const start = Date.now();
  const generated = page.waitForResponse(r => r.url().endsWith("/api/intelligence/analyze") && r.request().method() === "POST", { timeout: 250000 });
  await workbench.getByRole("button", { name: "إنشاء مواد الدراسة" }).click();
  const response = await generated;
  report.analysisStatus = response.status();
  report.analysisDurationMs = Date.now() - start;
  expect(response.ok()).toBe(true);
  const output = await response.json();
  const result = StudyResultSchema.parse(output.result);
  expect(output.provider).toBe("xkiro");
  expect(result.questions).toHaveLength(5);
  expect(new Set(result.questions.map(q => q.type)).size).toBe(5);
  const results = page.getByRole("region", { name: "نتائج الدراسة", exact: true });
  await expect(results).toBeVisible();
  report.provider = output.provider;
  report.questions = result.questions.length;
  report.questionTypes = [...new Set(result.questions.map(q => q.type))];
  report.flashcards = result.flashcards.length;
  expect(result.flashcards.length).toBeGreaterThan(0);
  for (const [index, question] of result.questions.entries()) {
    const group = results.locator("fieldset").nth(index);
    if (question.choices.length) await group.getByRole("radio", { name: question.answer, exact: true }).check();
    else await group.getByRole("textbox").fill(question.answer);
  }
  await results.getByRole("button", { name: "إنهاء الامتحان وعرض النتائج" }).click();
  await expect(results.getByText(/النتيجة —/)).toBeVisible();
  await results.locator("details summary").first().click();
  expect(await results.locator("details").first().getAttribute("open")).not.toBeNull();
  console.log("Live answer grading integration started");
  const gradingStart = Date.now();
  const graded = page.waitForResponse(r => r.url().endsWith("/api/intelligence/analyze") && r.request().method() === "POST", { timeout: 250000 });
  await results.getByRole("button", { name: "إرسال الإجابات للتقييم الآلي والتدريب الإضافي" }).click();
  const grading = await graded;
  report.gradingStatus = grading.status();
  report.gradingDurationMs = Date.now() - gradingStart;
  expect(grading.ok()).toBe(true);
  const evaluations = StudyGradingResultSchema.parse((await grading.json()).result);
  expect(evaluations.evaluations).toHaveLength(5);
  await expect(results.getByText(/تدريب إضافي —/).first()).toBeVisible();
  report.gradedQuestions = evaluations.evaluations.length;
  report.horizontalOverflowAt320px = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(report.horizontalOverflowAt320px).toBe(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  report.horizontalOverflowAt1440px = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(report.horizontalOverflowAt1440px).toBe(false);
  report.passed = true;
} catch {
  report.failure = "Integration assertion or request failed; no source contents or credentials recorded.";
  process.exitCode = 1;
} finally {
  await browser.close();
  let attempts: Record<string, unknown>[] = [];
  try {
    const previous = JSON.parse(await readFile("docs/intelligence-integration-results.json", "utf8"));
    attempts = Array.isArray(previous.attempts) ? previous.attempts : [previous];
  } catch { /* No earlier local report. */ }
  await writeFile("docs/intelligence-integration-results.json", JSON.stringify({ ...report, attempts: [...attempts, report].slice(-10) }, null, 2) + "\n");
  console.log(JSON.stringify(report));
}
