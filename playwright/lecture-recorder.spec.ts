import { test, expect } from "@playwright/test";

test.use({
  launchOptions: async ({ browserName }, applyOptions) => {
    await applyOptions(browserName === "chromium" ? {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]
    } : {});
  }
});

async function revealRecorder(page: import("@playwright/test").Page) {
  const summary = page.locator(".study-recorder-access > summary");
  if (process.env.MURATTAB_INTELLIGENCE_ENABLED === "true") await summary.waitFor({ timeout: 15000 });
  if (await summary.count() && await page.locator(".study-recorder-access").getAttribute("open") === null) await summary.click();
}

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
  await page.goto("/lectures");
  await revealRecorder(page);
  const start = page.getByRole("button", { name: "ابدأ التسجيل" });
  await expect(start).toBeDisabled({ timeout: 15000 });
  expect(await page.evaluate(() => sessionStorage.getItem("mic-requested"))).toBeNull();
  await page.getByRole("checkbox", { name: /أؤكد أنني حصلت على موافقة/ }).check();
  await start.click();
  await expect(page.getByRole("alert").filter({ hasText: "تعذّر تشغيل الميكروفون" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("mic-requested"))).toBe("yes");
});

test("ترتيب التبويبات على شاشة صغيرة وفتح محاضراتي دون تسجيل", async ({ page, isMobile }) => {
  test.skip(!isMobile, "التنقل السفلي يظهر على الهاتف");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/settings");
  const settingsLink = page.getByRole("link", { name: "محاضراتي افتح مسجّل المحاضرات الذكي.", exact: true });
  await expect(settingsLink).toHaveAttribute("href", "/lectures", { timeout: 15000 });
  const about = page.getByLabel("حول التطبيق");
  for (const network of ["instagram", "linkedin"]) {
    const logo = about.locator(`img[src="/brand/${network}.png"]`);
    await logo.scrollIntoViewIfNeeded();
    await expect.poll(() => logo.evaluate((element: HTMLImageElement) => {
      const { width, height } = element.getBoundingClientRect();
      return element instanceof SVGElement || (element.complete && element.naturalWidth > 0) && width === 18 && height === 18;
    })).toBe(true);
  }
  await expect(page.getByRole("button", { name: "ابدأ التسجيل" })).toHaveCount(0);
  const nav = page.locator(".bottom-nav");
  await expect(nav).toBeVisible({ timeout: 15000 });
  await expect(nav.locator("a")).toHaveText(["الرئيسية", "جدولي", "", "التقويم", "الإعدادات"]);
  const microphone = nav.getByRole("link", { name: "مسجّل المحاضرات" });
  await expect(microphone.locator("svg")).toBeVisible();
  const positions = await nav.locator("a").evaluateAll(links => links.map(link => {
    const bounds = link.getBoundingClientRect();
    const label = link.querySelector("span");
    const content = document.createRange();
    content.selectNodeContents(link);
    const inner = label ? content.getBoundingClientRect() : link.querySelector("svg")!.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, fits: inner.left >= bounds.left && inner.right <= bounds.right };
  }));
  expect(positions.every(({ left, right, fits }, index) => fits && left >= 0 && right <= 320 && (index === 0 || right <= positions[index - 1].left))).toBe(true);
  await microphone.tap();
  await revealRecorder(page);
  await expect(page).toHaveURL(/\/lectures$/);
  await expect(page.getByRole("heading", { name: process.env.MURATTAB_INTELLIGENCE_ENABLED === "true" ? "أدوات الدراسة الذكية" : "محاضراتي" })).toBeVisible();
  await expect.poll(() => page.locator(".lectures-hero img, .study-art").evaluate((element: HTMLImageElement) =>
    element instanceof SVGElement || (element.complete && element.naturalWidth > 0)
  )).toBe(true);
  await expect(microphone).toHaveAttribute("aria-current", "page");
  await expect.poll(async () => nav.evaluate(element => {
    const thumb = element.querySelector(".bottom-nav-glass-thumb")!.getBoundingClientRect();
    const active = element.querySelector('[aria-current="page"]')!.getBoundingClientRect();
    return Math.abs(active.left - thumb.left);
  })).toBeLessThan(2);
  await expect(page.getByRole("button", { name: "ابدأ التسجيل" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("إطار التنقل ثابت بين صفحات اللابتوب", async ({ page, isMobile }) => {
  test.skip(isMobile, "هذا التنسيق خاص بشاشة اللابتوب");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "التنقل الرئيسي", exact: true });
  await expect(navigation).toBeVisible({ timeout: 15000 });
  const initial = await page.locator(".topbar").boundingBox();
  for (const [name, url] of [["جدولي", "/schedule"], ["محاضراتي", "/lectures"], ["التقويم", "/calendar"], ["الإعدادات", "/settings"], ["الرئيسية", "/"]]) {
    await navigation.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url === "/" ? "\\/$" : url + "$"}`));
    const bounds = await page.locator(".topbar").boundingBox();
    expect(bounds?.x).toBeCloseTo(initial!.x, 0);
    expect(bounds?.width).toBeCloseTo(initial!.width, 0);
    expect(bounds?.height).toBeCloseTo(initial!.height, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (url === "/lectures") {
      await revealRecorder(page);
      await expect(page.getByLabel(process.env.MURATTAB_INTELLIGENCE_ENABLED === "true" ? "اختر أداة الدراسة" : "أدوات المحاضرة")).toBeVisible();
      await expect(page.getByRole("button", { name: "ابدأ التسجيل" })).toBeDisabled();
    }
  }
});

test.describe("recording and analysis", () => {
  test("records in the browser and uploads only after separate consent", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium fake microphone is used for this test.");
    const actions: string[] = [];
    let transcribeAttempts = 0;
    let releaseFirstRequest!: () => void;
    const firstRequest = new Promise<void>(resolve => { releaseFirstRequest = resolve; });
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
        transcribeAttempts++;
        if (transcribeAttempts === 1) {
          await firstRequest;
          return route.abort().catch(() => {});
        }
        if (transcribeAttempts === 2) return route.fulfill({ status: 503, json: { error: "تعذّر التحليل" } });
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
    await page.getByRole("link", { name: "محاضراتي افتح مسجّل المحاضرات الذكي.", exact: true }).click({ timeout: 15000 });
    await revealRecorder(page);
    await page.getByRole("checkbox", { name: /أؤكد أنني حصلت على موافقة/ }).check();
    await page.getByRole("button", { name: "ابدأ التسجيل" }).click();
    await expect(page.getByRole("status").filter({ hasText: "جارٍ التسجيل" })).toBeVisible();
    await expect(page.getByRole("timer")).toHaveText("00:01");
    await page.getByRole("button", { name: "إيقاف التسجيل" }).click();
    await expect(page.getByRole("link", { name: "حفظ التسجيل" })).toBeVisible();
    await expect(page.getByLabel("معاينة تسجيل المحاضرة")).toHaveAttribute("src", /^blob:/);
    const verifyLeaveWarning = async () => {
      const dialog = await page.waitForEvent("dialog", { timeout: 5000 });
      await dialog.dismiss();
      expect(dialog.message()).toContain("قد يضيع التسجيل المؤقت");
    };
    await Promise.all([verifyLeaveWarning(), page.evaluate(() => history.back())]);
    await expect(page).toHaveURL(/\/lectures$/);
    await Promise.all([verifyLeaveWarning(), page.getByRole("navigation", { name: "التنقل الرئيسي", exact: true }).getByRole("link", { name: "الإعدادات" }).click()]);
    await expect(page).toHaveURL(/\/lectures$/);
    await expect(page.getByLabel("معاينة تسجيل المحاضرة")).toBeVisible();
    const analyze = page.getByRole("button", { name: "إرسال للتلخيص" });
    await expect(analyze).toBeDisabled();
    expect(actions).toEqual([]);
    await page.getByRole("checkbox", { name: /أوافق على الإرسال إلى (?:xKiro و)?Google/ }).check();
    expect(actions).toEqual([]);
    await analyze.click();
    try {
      await expect.poll(() => actions).toEqual(["transcribe"]);
      await expect(page.getByRole("status").filter({ hasText: "جارٍ تجهيز الصوت" })).toBeVisible();
      await page.getByRole("button", { name: "إلغاء التحليل" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "أُلغي التحليل" })).toBeVisible();
      await expect(page.getByLabel("معاينة تسجيل المحاضرة")).toBeVisible();
    } finally {
      releaseFirstRequest();
    }
    await analyze.click();
    await expect(page.getByRole("alert").filter({ hasText: "تعذّر التحليل" })).toBeVisible();
    await expect(page.getByRole("link", { name: "حفظ التسجيل" })).toBeVisible();
    await analyze.click();
    const result = page.getByRole("region", { name: "نتائج المحاضرة" });
    await expect(result).toContainText("مثال على الجمع");
    await expect(result).toContainText("ماذا تفعل الدالة؟");
    await expect(result.getByRole("heading", { level: 3 })).toHaveText([
      "النص المفرّغ", "الملخّص", "المفاهيم الرئيسية", "أسئلة المراجعة", "بطاقات المراجعة"
    ]);
    expect(actions).toEqual(["transcribe", "transcribe", "transcribe", "analyze"]);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "حفظ التسجيل" }).click()
    ]);
    expect(download.suggestedFilename()).toMatch(/^lecture\.(m4a|webm)$/);
    await page.getByRole("button", { name: "حذف التسجيل المؤقت" }).click();
    await expect(result).toHaveCount(0);
    await expect(page.getByRole("button", { name: "ابدأ التسجيل" })).toBeDisabled();
  });
});

test("أدوات الدراسة تحفظ المصدر عند الفشل وتعرض الامتحان والبطاقات", async ({ page, isMobile }) => {
  test.skip(process.env.MURATTAB_INTELLIGENCE_ENABLED !== "true", "يتطلب بناء المعاينة مع تفعيل بوابة الذكاء");
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
  let fail = true;
  const requests: string[] = [];
  await page.route("**/api/intelligence/analyze", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { available: true } });
    const body = route.request().postDataBuffer()!;
    const form = await new Request("https://example.test", { method: "POST", headers: { "Content-Type": route.request().headers()["content-type"] }, body: Uint8Array.from(body) }).formData();
    expect(form.get("consent")).toBe("true");
    if (form.get("task") === "grade") return route.fulfill({ json: { result: { evaluations: [{ index: 0, correct: true, explanation: "الإجابة متفقة مع المصدر.", practice: "اذكر مثالًا لمتغير." }] } } });
    requests.push(String(form.get("text")));
    if (fail) { fail = false; return route.fulfill({ status: 503, json: { error: "تعذّر التحليل التجريبي" } }); }
    return route.fulfill({ json: { provider: "xkiro", result: {
      title: "المتغيرات", summary: "المتغير يخزن قيمة.", sections: [], concepts: [],
      questions: [{ type: "multiple_choice", topic: "المتغيرات", question: "ماذا يخزن المتغير؟", choices: ["قيمة", "لا شيء"], answer: "قيمة", explanation: "حسب المصدر، يخزن المتغير قيمة.", source: "" }],
      flashcards: [{ front: "ما المتغير؟", back: "مكان يخزن قيمة.", source: "" }], limitations: []
    } } });
  });
  await page.goto("/lectures");
  await revealRecorder(page);
  const workbench = page.getByRole("region", { name: "أدوات الدراسة الذكية" });
  await expect(workbench).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (isMobile) await workbench.getByRole("button", { name: "أو أدخل المحتوى أو السؤال مباشرة", exact: true }).click();
  await workbench.getByLabel("أو أدخل المحتوى أو السؤال").fill("المتغير يخزن قيمة.");
  await workbench.getByRole("checkbox", { name: /أوافق على إرسال (?:المصدر|المحتوى)/ }).check();
  await workbench.getByRole("button", { name: "إنشاء مواد الدراسة" }).click();
  await expect(workbench.getByRole("status")).toContainText("تعذّر التحليل");
  await expect(workbench.getByLabel("أو أدخل المحتوى أو السؤال")).toHaveValue("المتغير يخزن قيمة.");
  await workbench.getByRole("button", { name: "إنشاء مواد الدراسة" }).click();
  const results = workbench.getByRole("region", { name: "نتائج الدراسة" });
  await expect(results).toBeVisible();
  await results.getByRole("radio", { name: "قيمة", exact: true }).check();
  await results.getByRole("button", { name: "إنهاء الامتحان وعرض النتائج" }).click();
  await expect(results.getByRole("status")).toContainText("100");
  await results.getByRole("button", { name: "إرسال الإجابات للتقييم الآلي والتدريب الإضافي" }).click();
  await expect(results.getByText("الإجابة متفقة مع المصدر.")).toBeVisible();
  await results.locator("summary").click();
  await expect(results.getByText("مكان يخزن قيمة.")).toBeVisible();
  expect(requests).toHaveLength(2);
});


test("تصميم أدوات الدراسة يستجيب للمقاس ويحافظ على اختيار الملف", async ({ page, isMobile }) => {
  test.skip(process.env.MURATTAB_INTELLIGENCE_ENABLED !== "true");
  await page.route("**/api/intelligence/analyze", route => route.fulfill({ json: { available: true } }));
  await page.setViewportSize(isMobile ? { width: 375, height: 812 } : { width: 1440, height: 950 });
  await page.goto("/lectures");
  const area = page.getByRole("region", { name: "أدوات الدراسة الذكية", exact: true });
  await expect(area.getByRole("heading", { name: "أدوات الدراسة الذكية" })).toBeVisible();
  await area.getByRole("button", { name: "إنشاء أسئلة", exact: true }).click();
  await expect(area.locator('[name="task"]')).toHaveValue("exam");
  await expect(area.getByRole("button", { name: "إنشاء أسئلة", exact: true })).toHaveAttribute("aria-pressed", "true");
  await area.getByLabel("ملف المحاضرة أو صورة السؤال", { exact: true }).setInputFiles({ name: "test.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic source") });
  await expect(area.locator(".study-file-name")).toContainText("test.txt");
  await area.getByRole("button", { name: "إزالة الملف المحدد" }).click();
  await expect(area.locator(".study-file-name")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await area.getByRole("button", { name: "تلخيص المحاضرة", exact: true }).click();
  await page.screenshot({ path: `test-results/study-${isMobile ? "mobile" : "desktop"}.png`, fullPage: true });
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
