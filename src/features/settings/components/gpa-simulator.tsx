"use client";

import { useState } from "react";
import { simulateGpa } from "@/domain/gpa";

type CourseRow = { id: number; credits: string; grade: string };

export function GpaSimulator() {
  const [scale, setScale] = useState("4");
  const [gpa, setGpa] = useState("");
  const [credits, setCredits] = useState("");
  const [target, setTarget] = useState("");
  const [courses, setCourses] = useState<CourseRow[]>([{ id: 0, credits: "", grade: "" }]);
  const [nextId, setNextId] = useState(1);
  const [submitted, setSubmitted] = useState(false);
  const numeric = (value: string) => value.trim() === "" ? NaN : Number(value);
  let result: ReturnType<typeof simulateGpa> | null = null;
  try {
    result = simulateGpa({ scale: numeric(scale), currentGpa: numeric(gpa), completedCredits: numeric(credits), courses: courses.map(c => ({ credits: numeric(c.credits), grade: numeric(c.grade) })), target: target.trim() ? numeric(target) : undefined });
  } catch { /* Display an explanation after submission. */ }
  const updateRow = (id: number, field: "credits" | "grade", value: string) => setCourses(rows => rows.map(row => row.id === id ? { ...row, [field]: value } : row));

  return <details className="settings-group">
    <summary>محاكي المعدل</summary>
    <p className="muted">أدخل الدرجات على نفس مقياس المعدل. الحساب تقديري ولا يطبّق قواعد إعادة المواد أو التحويل بين النسب والرموز تلقائيًا. البيانات هنا لا تُحفظ.</p>
    <form className="form" onSubmit={event => { event.preventDefault(); setSubmitted(true); }}>
      <label className="field">الحد الأعلى للمعدل (مثل 4 أو 100)<input type="number" inputMode="decimal" min="0.01" max="100" step="any" value={scale} onChange={e => setScale(e.target.value)} required /></label>
      <label className="field">المعدل التراكمي الحالي (صفر للفصل الأول)<input type="number" inputMode="decimal" min="0" step="any" value={gpa} onChange={e => setGpa(e.target.value)} required /></label>
      <label className="field">الساعات المحتسبة السابقة<input type="number" inputMode="numeric" min="0" step="1" value={credits} onChange={e => setCredits(e.target.value)} required /></label>
      {courses.map((course, index) => <fieldset className="field" key={course.id}>
        <legend>المادة {index + 1}</legend>
        <label className="field">الساعات<input type="number" inputMode="numeric" min="1" step="1" value={course.credits} onChange={e => updateRow(course.id, "credits", e.target.value)} required /></label>
        <label className="field">الدرجة المتوقعة على مقياس المعدل<input type="number" inputMode="decimal" min="0" step="any" value={course.grade} onChange={e => updateRow(course.id, "grade", e.target.value)} required /></label>
        {courses.length > 1 && <button className="button ghost" type="button" onClick={() => setCourses(rows => rows.filter(row => row.id !== course.id))}>حذف المادة {index + 1}</button>}
      </fieldset>)}
      <button className="button secondary" type="button" onClick={() => { setCourses(rows => [...rows, { id: nextId, credits: "", grade: "" }]); setNextId(id => id + 1); }}>إضافة مادة</button>
      <label className="field">المعدل التراكمي المستهدف (اختياري)<input type="number" inputMode="decimal" min="0" step="any" value={target} onChange={e => setTarget(e.target.value)} /></label>
      <button className="button" type="submit">احسب</button>
      {submitted && <div role="status" aria-live="polite">{result ? <>
        <p>المعدل الفصلي المتوقع: <b>{result.semester.toFixed(2)}</b> من {scale}</p>
        <p>المعدل التراكمي المتوقع: <b>{result.cumulative.toFixed(2)}</b> من {scale}</p>
        {result.required !== undefined && <p>{result.targetPossible ? `المعدل الفصلي المطلوب للهدف تقريبًا: ${Math.max(0, result.required).toFixed(3)} من ${scale}` : "الهدف غير ممكن بهذه الساعات على المقياس المحدد."}</p>}
      </> : <p>تحقق من القيم: أدخل درجات بين صفر والحد الأعلى، وساعات صحيحة موجبة لكل مادة.</p>}</div>}
    </form>
  </details>;
}
