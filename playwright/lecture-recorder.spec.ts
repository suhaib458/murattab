import { test, expect } from "@playwright/test";

test("يطلب الموافقة قبل طلب الميكروفون ويعرض الرفض", async ({ page }) => {
  await page.addInitScript(() => {
    const termId = "4649c262-4d89-4dec-ae0b-ad8f3426d0ed";
    localStorage.setItem("murattab-fallback-v1", JSON.stringify({
      profile: { id: "2a497d24-559d-4b46-b686-5406faf9ce56", name: "طالب", universityId: "ttu", facultyId: "198b8f50-8932-5eea-b267-0b48dfde70fd", majorId: "4d3811d3-7773-5c46-bdb4-373f2deb7222", createdAt: "2026-10-01T00:00:00.000Z" },
      settings: { id: "settings", theme: "light", onboardingComplete: true, splashShown: true, activeTermId: termId, guideSeen: true, completedGuideVersion: 1, schemaVersion: 1 },
      terms: [{ id: termId, name: "الفصل", startsOn: "2026-10-11", endsOn: "2027-01-14", isCurrent: true }], courses: [], sessions: []
    }));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => { sessionStorage.setItem("mic-requested", "yes"); return Promise.reject(new Error("denied")); } } });
  });
  await page.goto("/settings");
  const start = page.getByRole("button", { name: "بدء التسجيل" });
  await expect(start).toBeDisabled({ timeout: 15000 });
  expect(await page.evaluate(() => sessionStorage.getItem("mic-requested"))).toBeNull();
  await page.getByRole("checkbox", { name: /أؤكد أنني حصلت على موافقة/ }).check();
  await start.click();
  await expect(page.getByRole("alert").filter({ hasText: "تعذّر تشغيل الميكروفون" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("mic-requested"))).toBe("yes");
});
