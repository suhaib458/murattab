"use client";

import { useEffect, useRef, useState } from "react";
import { analyzeRecording } from "@/features/lecture-recorder/analyze-recording";
import type { LectureAnalysis } from "@/domain/lecture-analysis";

const MAX_RECORDING_BYTES = 50_000_000;

export function LectureRecorder() {
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "requesting" | "recording" | "stopping" | "ready">("idle");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [mime, setMime] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [analysisConsent, setAnalysisConsent] = useState(false);
  const [analysisAvailable, setAnalysisAvailable] = useState<boolean | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState("");
  const [analysis, setAnalysis] = useState<LectureAnalysis | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const parts = useRef<Blob[]>([]);
  const bytes = useRef(0);
  const alive = useRef(true);
  const audioUrlRef = useRef<string | null>(null);
  const recording = useRef<Blob | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    alive.current = true;
    const availability = new AbortController();
    void fetch("/api/lecture/analyze", { cache: "no-store", signal: availability.signal })
      .then(async response => response.ok && (await response.json()).available === true)
      .then(available => { if (!availability.signal.aborted) setAnalysisAvailable(available); })
      .catch(() => { if (!availability.signal.aborted) setAnalysisAvailable(false); });
    return () => {
      alive.current = false;
      availability.abort();
      abort.current?.abort();
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      parts.current = [];
      recording.current = null;
    };
  }, []);

  async function start() {
    if (!consent || status !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("هذا المتصفح لا يدعم التسجيل. جرّب متصفحًا يدعم الميكروفون عبر اتصال آمن.");
      return;
    }
    setStatus("requesting");
    setNotice(null);
    try {
      const captured = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { captured.getTracks().forEach(track => track.stop()); return; }
      stream.current = captured;
      const instance = new MediaRecorder(captured);
      recorder.current = instance;
      parts.current = [];
      bytes.current = 0;
      instance.ondataavailable = event => {
        if (!alive.current || event.data.size === 0) return;
        parts.current.push(event.data);
        bytes.current += event.data.size;
        if (bytes.current >= MAX_RECORDING_BYTES && instance.state === "recording") {
          setNotice("توقف التسجيل عند الحد المحلي للحجم. احفظ المقطع قبل المتابعة.");
          setStatus("stopping");
          instance.stop();
        }
      };
      instance.onerror = () => { if (alive.current) setNotice("حدث خطأ أثناء التسجيل؛ تحقق من الميكروفون وجرّب مجددًا."); };
      instance.onstop = () => {
        captured.getTracks().forEach(track => track.stop());
        stream.current = null;
        recorder.current = null;
        if (!alive.current) return;
        const blob = new Blob(parts.current, { type: instance.mimeType || "audio/webm" });
        parts.current = [];
        if (!blob.size) { setStatus("idle"); setNotice("لم يُحفظ صوت. تحقق من الميكروفون وجرّب مجددًا."); return; }
        recording.current = blob;
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        setAudioUrl(url);
        setMime(blob.type);
        setStatus("ready");
      };
      instance.start(1000);
      setStatus("recording");
    } catch {
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
      if (alive.current) { setStatus("idle"); setNotice("تعذّر تشغيل الميكروفون. تحقق من الإذن وإعدادات الجهاز."); }
    }
  }

  function stop() {
    if (recorder.current?.state === "recording") { setStatus("stopping"); recorder.current.stop(); }
  }

  function discard() {
    abort.current?.abort();
    recording.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    setAudioUrl(null);
    setMime("");
    setNotice(null);
    setConsent(false);
    setAnalysisConsent(false);
    setAnalysis(null);
    setProgress("");
    setStatus("idle");
  }

  async function analyze() {
    if (!analysisAvailable || !analysisConsent || !recording.current || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setAnalyzing(true); setAnalysis(null); setNotice(null); setProgress("جارٍ تجهيز الصوت…");
    try {
      const result = await analyzeRecording(recording.current, analysisConsent, controller.signal, (completed, total) => {
        if (alive.current) setProgress(`تم تفريغ ${completed} من ${total} مقطع`);
      });
      if (alive.current && !controller.signal.aborted) { setAnalysis(result); setProgress(""); }
    } catch (error) {
      if (alive.current) { setProgress(""); setNotice(controller.signal.aborted ? "أُلغي التحليل." : error instanceof Error ? error.message : "تعذّر تحليل التسجيل."); }
    } finally {
      if (alive.current) setAnalyzing(false);
      abort.current = null;
    }
  }

  return <section className="settings-group" aria-label="تسجيل المحاضرة">
    <h3>تسجيل المحاضرة</h3>
    <p>قبل التسجيل، تأكد من موافقة المحاضر وكل الأشخاص المعنيين. التسجيل يبقى على جهازك ما لم توافق على إرساله للتحليل.</p>
    <p className="muted">احفظ الملف قبل مغادرة الصفحة؛ مغادرتها توقف التسجيل وتحذف النسخة المؤقتة.</p>
    {status === "idle" && <>
      <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> أؤكد أنني حصلت على موافقة الأطراف المعنية لتسجيل هذه المحاضرة.</label>
      <div className="actions"><button className="button" type="button" disabled={!consent} onClick={() => void start()}>بدء التسجيل</button></div>
    </>}
    {status === "requesting" && <p role="status">بانتظار إذن الميكروفون…</p>}
    {status === "recording" && <div className="actions"><span role="status">جارٍ التسجيل</span><button className="button" type="button" onClick={stop}>إيقاف التسجيل</button></div>}
    {status === "stopping" && <p role="status">جارٍ تجهيز التسجيل…</p>}
    {status === "ready" && audioUrl && <>
      <audio controls src={audioUrl} aria-label="معاينة تسجيل المحاضرة" />
      <div className="actions"><a className="button secondary" href={audioUrl} download={mime.includes("mp4") ? "lecture.m4a" : "lecture.webm"}>حفظ التسجيل</a><button className="button ghost" type="button" disabled={analyzing} onClick={discard}>حذف التسجيل المؤقت</button></div>
      {analysisAvailable ? <>
        <p className="muted">التحليل التجريبي حتى 3 دقائق. سيُرسل الصوت والنص إلى Google Gemini. قد تستخدم Google المحتوى لتحسين منتجاتها. استخدم أمثلة تعليمية خالية من المعلومات الشخصية أو الحساسة أو السرية.</p>
        <label><input type="checkbox" checked={analysisConsent} disabled={analyzing} onChange={event => setAnalysisConsent(event.target.checked)} /> أوافق على الإرسال إلى Google وأؤكد أن عمري 18 عامًا أو أكثر، وأن المتحدثين وافقوا على المعالجة وأن التسجيل يخلو من المعلومات الشخصية أو الحساسة أو السرية.</label>
        <div className="actions">{analyzing ? <button className="button ghost" type="button" onClick={() => abort.current?.abort()}>إلغاء التحليل</button> : <button className="button" type="button" disabled={!analysisConsent} onClick={() => void analyze()}>حلّل التسجيل</button>}</div>
      </> : <p className="muted">{analysisAvailable === null ? "جارٍ التحقق من توفر التحليل…" : "التحليل غير متاح حاليًا. يمكنك حفظ التسجيل على جهازك."}</p>}
      {progress && <p role="status">{progress}</p>}
      {analysis && <section aria-label="نتائج المحاضرة">
        <h4>النص المفرّغ</h4><p>{analysis.transcript}</p><h4>الملخص</h4><p>{analysis.summary}</p>
        <h4>المفاهيم</h4><ul>{analysis.concepts.map((item, index) => <li key={index}>{item}</li>)}</ul>
        <h4>أسئلة للمراجعة</h4>{analysis.questions.map((item, index) => <div key={index}><p>{item.question}</p><p>{item.answer}</p></div>)}
        <h4>بطاقات المراجعة</h4>{analysis.flashcards.map((item, index) => <div key={index}><p>{item.front}</p><p>{item.back}</p></div>)}
        <p className="muted">نتائج آلية قد تتضمن أخطاء؛ راجعها مع المحاضرة الأصلية.</p>
      </section>}
    </>}
    {notice && <p role="alert">{notice}</p>}
  </section>;
}
