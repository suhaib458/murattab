"use client";

import { useEffect, useRef, useState } from "react";
import { gradeStudyExam, StudyResultSchema, StudyGradingResultSchema, type StudyResult } from "@/domain/intelligence";
import type { z } from "zod";

export function StudyWorkbench() {
  const [result, setResult] = useState<StudyResult | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [evaluation, setEvaluation] = useState<z.infer<typeof StudyGradingResultSchema> | null>(null);
  const sourceForm = useRef<FormData | null>(null);
  const formElement = useRef<HTMLFormElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const check = new AbortController();
    void fetch("/api/intelligence/analyze", { cache: "no-store", signal: check.signal })
      .then(response => response.json())
      .then(body => { if (!check.signal.aborted) setAvailable(body.available === true); })
      .catch(() => { if (!check.signal.aborted) setAvailable(false); });
    return () => check.abort();
  }, []);
  const [selfGrades, setSelfGrades] = useState<Record<number, boolean>>({});
  const graded = result ? gradeStudyExam(result.questions, answers) : [];
  const reviewed = graded.map((question, index) => question.correct ?? evaluation?.evaluations[index]?.correct ?? selfGrades[index]);
  const correct = reviewed.filter(value => value === true).length;
  const marked = reviewed.filter(value => typeof value === "boolean").length;
  const weakTopics = [...new Set(graded.filter((_, index) => reviewed[index] === false).map(question => question.topic))];

  async function analyze(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current || !available) return;
    const form = new FormData(event.currentTarget);
    if (form.get("consent") !== "true") return;
    const file = form.get("file");
    if (file instanceof File && file.size === 0) form.delete("file");
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true); setMessage("جارٍ قراءة المصدر وإعداد مواد الدراسة…");
    try {
      const response = await fetch("/api/intelligence/analyze", {
        method: "POST", body: form, headers: { "x-murattab-client": "web" }, signal: abort.signal, cache: "no-store"
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "تعذّر تحليل المحتوى.");
      const parsed = StudyResultSchema.safeParse(body.result);
      if (!parsed.success) throw new Error("تعذّرت قراءة النتيجة. أعد المحاولة.");
      sourceForm.current = form;
      setResult(parsed.data); setAnswers([]); setSubmitted(false); setSelfGrades({}); setEvaluation(null);
      setMessage("اكتملت المعالجة. راجع النتائج مع المصدر الأصلي.");
    } catch (error) {
      setMessage(abort.signal.aborted ? "أُلغي التحليل. المصدر ما زال في النموذج." : error instanceof Error ? error.message : "تعذّر التحليل.");
    } finally { controller.current = null; setBusy(false); }
  }

  async function evaluateAnswers() {
    if (!result || !sourceForm.current || controller.current) return;
    if (new FormData(formElement.current!).get("consent") !== "true") { setMessage("الموافقة على المعالجة مطلوبة لتقييم الإجابات."); return; }
    const form = new FormData();
    sourceForm.current.forEach((value, key) => form.append(key, value));
    form.set("task", "grade");
    form.set("grading", JSON.stringify(result.questions.map((question, index) => ({ question, submitted: answers[index] ?? "" }))));
    const abort = new AbortController(); controller.current = abort; setBusy(true); setMessage("جارٍ تقييم الإجابات وفق المصدر…");
    try {
      const response = await fetch("/api/intelligence/analyze", { method: "POST", headers: { "x-murattab-client": "web" }, body: form, signal: abort.signal, cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "تعذّر التقييم.");
      const validated = StudyGradingResultSchema.safeParse(body.result);
      if (!validated.success || validated.data.evaluations.length !== result.questions.length || validated.data.evaluations.some((entry, index) => entry.index !== index)) throw new Error("تعذّرت قراءة التقييم.");
      setEvaluation(validated.data); setMessage("اكتمل التقييم الآلي. راجع التعليل والمصدر للتحقق منه.");
    } catch (error) { setMessage(abort.signal.aborted ? "أُلغي التقييم." : error instanceof Error ? error.message : "تعذّر التقييم."); }
    finally { controller.current = null; setBusy(false); }
  }

  return <section className="settings-group study-workbench" aria-labelledby="study-heading">
    <h2 id="study-heading">أدوات الدراسة الذكية</h2>
    <form ref={formElement} onSubmit={event => void analyze(event)}>
      <fieldset disabled={busy}>
        <legend>المصدر وإعدادات الدراسة</legend>
        <label>ملف المحاضرة أو صورة السؤال
          <input name="file" type="file" accept=".pdf,.pptx,.docx,.txt,.png,.jpg,.jpeg,.webp" />
        </label>
        <p className="muted">حتى 3 ميجابايت، PDF حتى 5 صفحات، وPPTX حتى 30 سلايد. صور Office المضمّنة مدعومة، وقد يختلف تخطيط الرسوم. PDF أنسب عند أهمية التخطيط.</p>
        <label>أو أدخل المحتوى أو السؤال
          <textarea name="text" rows={5} maxLength={100000} />
        </label>
        <p className="muted">عند اختيار ملف، يُستخدم الملف كمصدر التحليل.</p>
        <div className="study-options">
          <label>المهمة<select name="task"><option value="summary">تلخيص المحاضرة</option><option value="exam">امتحان تفاعلي</option><option value="question">شرح سؤال</option><option value="flashcards">بطاقات مراجعة</option></select></label>
          <label>اللغة<select name="language"><option value="ar">العربية</option><option value="en">English</option></select></label>
          <label>تفصيل الملخّص<select name="detail"><option value="standard">متوسط</option><option value="brief">مختصر</option><option value="detailed">مفصل</option></select></label>
          <label>الصعوبة<select name="difficulty"><option value="medium">متوسط</option><option value="easy">سهل</option><option value="hard">صعب</option></select></label>
          <label>عدد أسئلة الامتحان<input name="count" type="number" min={1} max={30} defaultValue={10} required /></label>
        </div>
        <p>يُرسل المصدر إلى xKiro/Qwen، وقد يُرسل إلى Google عند الحاجة. يحتفظ xKiro ببيانات الاستخدام وقد يحتفظ بالطلبات الفاشلة حتى 12 ساعة للتشخيص. قد تستخدم Google المحتوى لتحسين منتجاتها.</p>
        <label className="study-consent"><input name="consent" type="checkbox" value="true" required />أوافق على إرسال المصدر ومعالجته لدى xKiro وGoogle، وأؤكد أنني أبلغ 18 عامًا وأن لدي إذن استخدام المحتوى وموافقة الأطراف المعنية، وأنه يخلو من المعلومات الشخصية أو الحساسة أو السرية.</label>
        <button className="button" type="submit" disabled={!available}>إنشاء مواد الدراسة</button>
        {available !== true && <p role="status">{available === null ? "جارٍ التحقق من توفر أدوات الدراسة…" : "أدوات الدراسة غير متاحة في هذه البيئة حاليًا."}</p>}
      </fieldset>
      {busy && <button className="button ghost" type="button" onClick={() => controller.current?.abort()}>إلغاء المعالجة</button>}
      {message && <p role="status">{message}</p>}
    </form>
    {result && <section className="study-results" aria-label="نتائج الدراسة">
      <h2>{result.title}</h2>
      {result.limitations.length > 0 && <ul className="muted">{result.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul>}
      <h3>الملخّص</h3><p className="lecture-transcript">{result.summary}</p>
      {result.sections.map((section, index) => <section key={index}><h3>{section.heading}</h3><p className="lecture-transcript">{section.content}</p>{section.source && <small>{section.source}</small>}</section>)}
      <h3>المفاهيم الرئيسية</h3><dl>{result.concepts.map((item, index) => <div key={index}><dt>{item.term}</dt><dd>{item.definition} {item.source && <small>({item.source})</small>}</dd></div>)}</dl>
      {result.questions.length > 0 && <section aria-label="الامتحان">
        <h3>اختبر معلوماتك</h3>
        <p className="muted">تُراجع الإجابات القصيرة ذاتيًا وفق نموذج الإجابة بعد التسليم.</p>
        {result.questions.map((question, index) => <fieldset key={index}>
          <legend>{index + 1}. {question.question}</legend>
          {question.choices.length ? question.choices.map(choice => <label className="study-answer" key={choice}>
            <input type="radio" name={`question-${index}`} value={choice} disabled={submitted} checked={answers[index] === choice} onChange={() => setAnswers(values => { const next = [...values]; next[index] = choice; return next; })} />{choice}
          </label>) : <label>إجابتك<input value={answers[index] ?? ""} disabled={submitted} onChange={event => setAnswers(values => { const next = [...values]; next[index] = event.target.value; return next; })} /></label>}
          {submitted && <div><p>الإجابة النموذجية — {question.answer}</p><p>{question.explanation}</p>{question.source && <small>{question.source}</small>}
            {evaluation?.evaluations[index] && <div><p>{evaluation.evaluations[index].explanation}</p><p>تدريب إضافي — {evaluation.evaluations[index].practice}</p></div>}
            {question.type === "short_answer" ? <div className="actions"><button type="button" className="button secondary" aria-pressed={selfGrades[index] === true} onClick={() => setSelfGrades(values => ({ ...values, [index]: true }))}>إجابتي صحيحة</button><button type="button" className="button secondary" aria-pressed={selfGrades[index] === false} onClick={() => setSelfGrades(values => ({ ...values, [index]: false }))}>أحتاج مراجعة</button></div> : <strong>{graded[index].correct ? "إجابة صحيحة" : "إجابة تحتاج مراجعة"}</strong>}
          </div>}
        </fieldset>)}
        {!submitted ? <button className="button" type="button" onClick={() => setSubmitted(true)}>إنهاء الامتحان وعرض النتائج</button> : <div role="status">
          <p>النتيجة — {correct} من {marked} إجابات مراجعة ({marked ? Math.round(correct / marked * 100) : 0}٪). تمت مراجعة {marked} من {graded.length} أسئلة.</p>
          {marked === graded.length && <p>{correct / marked >= .8 ? "إتقان جيد للمحتوى الذي اختبرته." : "راجع الإجابات والمفاهيم التي أخطأت فيها."}</p>}
          {weakTopics.length > 0 && <p>مواضيع تحتاج مراجعة — {weakTopics.join("، ")}. أنشئ امتحانًا إضافيًا بعد مراجعتها.</p>}
          <button className="button secondary" type="button" disabled={busy} onClick={() => void evaluateAnswers()}>إرسال الإجابات للتقييم الآلي والتدريب الإضافي</button>
          <button className="button secondary" type="button" disabled={busy} onClick={() => { setSubmitted(false); setAnswers([]); setSelfGrades({}); setEvaluation(null); }}>إعادة الامتحان</button>
        </div>}
      </section>}
      <h3>بطاقات المراجعة</h3>
      {result.flashcards.map((card, index) => <details key={index}><summary>{card.front}</summary><p>{card.back}</p>{card.source && <small>{card.source}</small>}</details>)}
      <p className="muted">راجع النتائج الآلية مع المصدر. تبقى النتائج في هذه الصفحة حتى مغادرتها.</p>
    </section>}
  </section>;
}
