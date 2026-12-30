import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page, browserName }) => {
  if (browserName === "webkit") await page.route("**/*", async route => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    const headers = response.headers();
    if (headers["content-security-policy"]) headers["content-security-policy"] = headers["content-security-policy"].replace(/;\s*upgrade-insecure-requests/g, "");
    await route.fulfill({ response, headers });
  });
  await page.addInitScript(() => {
    const termId = "4649c262-4d89-4dec-ae0b-ad8f3426d0ed";
    localStorage.setItem("murattab-fallback-v1", JSON.stringify({
      profile: { id: "2a497d24-559d-4b46-b686-5406faf9ce56", name: "طالب", universityId: "ttu", facultyId: "198b8f50-8932-5eea-b267-0b48dfde70fd", majorId: "4d3811d3-7773-5c46-bdb4-373f2deb7222", createdAt: "2026-10-01T00:00:00.000Z" },
      settings: { id: "settings", theme: "light", onboardingComplete: true, splashShown: true, activeTermId: termId, guideSeen: true, completedGuideVersion: 1, schemaVersion: 1 },
      terms: [{ id: termId, name: "الفصل", startsOn: "2026-10-11", endsOn: "2027-01-14", isCurrent: true }], courses: [], sessions: []
    }));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => { sessionStorage.setItem("study-mic-requested", "yes"); return Promise.reject(new Error("Unexpected microphone request")); } } });
  });
});

test("يحفظ المصدر عند فشل التحليل ويتيح المحاولة بعد الموافقة دون تشغيل الميكروفون", async ({ page, isMobile }) => {
  let submissions = 0;
  await page.route("**/api/intelligence/analyze", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { available: true, maxSlides: 60, maxImages: 24 } });
    submissions++;
    expect(route.request().postData()).toContain("Synthetic study source");
    return route.fulfill(submissions === 1 ? { status: 502, json: { error: "تعذّر إكمال التحليل. احتفظ بالمصدر وأعد المحاولة." } } : { json: { provider: "xkiro", result: { title: "نتيجة تجريبية", summary: "ملخص تجريبي", sections: [], concepts: [], questions: [{ type: "matching", topic: "موضوع", question: "سؤال تجريبي", choices: ["أ", "ب"], answer: "أ", explanation: "تعليل تجريبي", source: "" }], flashcards: [{ front: "بطاقة تجريبية", back: "إجابة تجريبية", source: "" }], limitations: [] } } });
  });
  if (isMobile) await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/lectures");
  const workbench = page.getByRole("region", { name: "أدوات الدراسة الذكية" });
  await expect(workbench).toBeVisible({ timeout: 15000 });
  const toggle = workbench.getByRole("button", { name: "أو أدخل المحتوى أو السؤال مباشرة" });
  if (await toggle.isVisible()) await toggle.click();
  const textarea = workbench.locator("textarea");
  await textarea.fill("Synthetic study source");
  const submit = workbench.getByRole("button", { name: "إنشاء مواد الدراسة" });
  await expect(submit).toBeEnabled();
  await submit.click();
  expect(submissions).toBe(0);
  await workbench.getByRole("checkbox", { name: /أوافق على إرسال المحتوى ومعالجته/ }).check();
  await submit.click();
  await expect(workbench.getByRole("status")).toContainText("احتفظ بالمصدر");
  await expect(textarea).toHaveValue("Synthetic study source");
  await submit.click();
  await expect(workbench.getByRole("heading", { name: "نتيجة تجريبية" })).toBeVisible();
  await expect(workbench.getByRole("radio")).toHaveCount(2);
  await expect(workbench.getByText("بطاقة تجريبية", { exact: true })).toBeVisible();
  expect(submissions).toBe(2);
  expect(await page.evaluate(() => sessionStorage.getItem("study-mic-requested"))).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
