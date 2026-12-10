import { test, expect } from "@playwright/test";

test.use({
  launchOptions: async ({ browserName }, applyOptions) => {
    await applyOptions(browserName === "chromium" ? {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]
    } : {});
  }
});

test.beforeEach(async ({ page, browserName }) => {
  // The local production build runs over HTTP. Leave all other CSP directives intact.
  if (browserName === "webkit") await page.route("**/*", async route => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    const headers = response.headers();
    if (headers["content-security-policy"]) {
      headers["content-security-policy"] = headers["content-security-policy"].replace(/;\s*upgrade-insecure-requests/g, "");
    }
    await route.fulfill({ response, headers });
  });
  await page.addInitScript(() => {
    const termId = "4649c262-4d89-4dec-ae0b-ad8f3426d0ed";
    localStorage.setItem("murattab-fallback-v1", JSON.stringify({
      profile: { id: "2a497d24-559d-4b46-b686-5406faf9ce56", name: "طالب", universityId: "ttu", facultyId: "198b8f50-8932-5eea-b267-0b48dfde70fd", majorId: "4d3811d3-7773-5c46-bdb4-373f2deb7222", createdAt: "2026-10-01T00:00:00.000Z" },
      settings: { id: "settings", theme: "light", onboardingComplete: true, splashShown: true, activeTermId: termId, guideSeen: true, completedGuideVersion: 1, schemaVersion: 1 },
      terms: [{ id: termId, name: "الفصل", startsOn: "2026-10-11", endsOn: "2027-01-14", isCurrent: true }], courses: [], sessions: []
    }));
  });
});

test("يطلب الموافقة قبل طلب الميكروفون ويعرض الرفض", async ({ page }) => {
  await page.addInitScript(() => {
    // Desktop WebKit can omit capture on HTTP. This test covers permission rejection.
    if (typeof MediaRecorder === "undefined") Object.defineProperty(window, "MediaRecorder", { value: class {} });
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

test.describe("recording and analysis", () => {
  test("records in the browser and uploads only after separate consent", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium fake microphone is used for this test.");
    const actions: string[] = [];
    await page.route("**/api/lecture/analyze", async route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { available: true } });
      const body = route.request().postDataBuffer();
      expect(body).not.toBeNull();
      const form = await new Request("https://example.test", {
        method: "POST",
        headers: { "Content-Type": route.request().headers()["content-type"] },
        body: Uint8Array.from(body!)
      }).formData();
      expect(form.get("consent")).toBe("true");
      actions.push(String(form.get("action")));
      if (form.get("action") === "transcribe") {
        const audio = form.get("audio");
        expect(audio).toBeInstanceOf(Blob);
        const data = Buffer.from(await (audio as Blob).arrayBuffer());
        expect(data.subarray(0, 4).toString()).toBe("RIFF");
        expect(data.readUInt32LE(40)).toBeGreaterThan(0);
        return route.fulfill({ json: { result: "تستخدم الدالة لجمع الأعداد." } });
      }
      expect(form.get("transcript")).toBe("تستخدم الدالة لجمع الأعداد.");
      return route.fulfill({ json: { result: {
        transcript: "تستخدم الدالة لجمع الأعداد.", summary: "مثال على الجمع",
        concepts: ["الدالة"], questions: [{ question: "ماذا تفعل الدالة؟", answer: "تجمع الأعداد." }],
        flashcards: [{ front: "الدالة", back: "الجمع" }]
      } } });
    });
    const response = await page.goto("/settings");
    expect(response?.headers()["permissions-policy"]).toContain("microphone=(self)");
    await page.getByRole("checkbox", { name: /أؤكد أنني حصلت على موافقة/ }).check();
    await page.getByRole("button", { name: "بدء التسجيل" }).click();
    await expect(page.getByText("جارٍ التسجيل", { exact: true })).toBeVisible();
    await page.waitForTimeout(1250); // Give MediaRecorder one timeslice from the fake microphone.
    await page.getByRole("button", { name: "إيقاف التسجيل" }).click();
    await expect(page.getByRole("link", { name: "حفظ التسجيل" })).toBeVisible();
    const analyze = page.getByRole("button", { name: "حلّل التسجيل" });
    await expect(analyze).toBeDisabled();
    expect(actions).toEqual([]);
    await page.getByRole("checkbox", { name: /أوافق على الإرسال إلى Google/ }).check();
    await analyze.click();
    const result = page.getByRole("region", { name: "نتائج المحاضرة" });
    await expect(result).toContainText("مثال على الجمع");
    await expect(result).toContainText("ماذا تفعل الدالة؟");
    await expect(result).toContainText("بطاقات المراجعة");
    expect(actions).toEqual(["transcribe", "analyze"]);
    await page.getByRole("button", { name: "حذف التسجيل المؤقت" }).click();
    await expect(result).toHaveCount(0);
    await expect(page.getByRole("button", { name: "بدء التسجيل" })).toBeDisabled();
  });
});
