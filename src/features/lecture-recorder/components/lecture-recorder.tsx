"use client";

import { useEffect, useRef, useState } from "react";
import { analyzeRecording } from "@/features/lecture-recorder/analyze-recording";
import { unsavedRecordingWarning } from "@/features/lecture-recorder/confirm-leaving";
import { NavIcon } from "@/components/shared/nav-icon";
import type { LectureAnalysis } from "@/domain/lecture-analysis";

const MAX_RECORDING_BYTES = 50_000_000;

type HistoryNavigationEvent = Event & {
  navigationType: string;
  destination: { sameDocument: boolean; url: string };
};

export function LectureRecorder({ intelligence = false }: { intelligence?: boolean } = {}) {
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "requesting" | "recording" | "stopping" | "ready">("idle");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [mime, setMime] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [elapsed, setElapsed] = useState(0);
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
  const unsaved = !saved && (status === "recording" || status === "stopping" || status === "ready");

  useEffect(() => {
    if (status !== "recording") return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (!unsaved) return;
    const lectureUrl = window.location.href;
    const lectureHistoryState = window.history.state;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardTraversal = (navigationEvent: Event) => {
      const event = navigationEvent as HistoryNavigationEvent;
      if (event.navigationType !== "traverse" || !event.destination.sameDocument || !event.cancelable || event.destination.url === lectureUrl) return;
      if (!window.confirm(unsavedRecordingWarning)) event.preventDefault();
    };
    const guardHistory = (event: PopStateEvent) => {
      if (window.location.href === lectureUrl || window.confirm(unsavedRecordingWarning)) return;
      // The history entry already changed. Restore the lecture URL before the router processes it.
      event.stopImmediatePropagation();
      window.history.pushState(lectureHistoryState, "", lectureUrl);
    };
    window.addEventListener("beforeunload", warn);
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    if (navigation) navigation.addEventListener("navigate", guardTraversal);
    else window.addEventListener("popstate", guardHistory, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (navigation) navigation.removeEventListener("navigate", guardTraversal);
      else window.removeEventListener("popstate", guardHistory, true);
    };
  }, [unsaved]);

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
    setSaved(false);
    setElapsed(0);
    setStatus("idle");
  }

  async function analyze() {
    if (!analysisAvailable || !analysisConsent || !recording.current || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setAnalyzing(true); setAnalysis(null); setNotice(null); setProgress("جارٍ تجهيز الصوت…");
    try {
      const result = await analyzeRecording(recording.current, analysisConsent, controller.signal, (completed, total) => {
        if (alive.current) setProgress(completed === total ? "جارٍ إعداد الملخّص ومواد المراجعة…" : `تم تفريغ ${completed} من ${total} مقطع`);
      });
      if (alive.current && !controller.signal.aborted) { setAnalysis(result); setProgress(""); }
    } catch (error) {
      if (alive.current) { setProgress(""); setNotice(controller.signal.aborted ? "أُلغي التحليل." : error instanceof Error ? error.message : "تعذّر تحليل التسجيل."); }
    } finally {
      if (alive.current) setAnalyzing(false);
      abort.current = null;
    }
  }

  return <section className="settings-group lecture-recorder" aria-labelledby="lecture-recording-heading" data-recording-state={status} data-unsaved-recording={unsaved}>
    <h2 id="lecture-recording-heading" className="lecture-recording-heading">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M2 11v2m4-5v8m4-12v16m4-18v20m4-15v10m4-6v2" />
      </svg>
      تسجيل المحاضرة
    </h2>
    <p>قبل التسجيل، تأكد من موافقة المحاضر وكل الأشخاص المعنيين. التسجيل يبقى على جهازك ما لم توافق على إرساله للتحليل.</p>
    <p className="lecture-recording-note">
      <span>احفظ الملف قبل مغادرة الصفحة؛ مغادرتها توقف التسجيل وتحذف النسخة المؤقتة.</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22c5-2.5 8-5.8 8-10V5l-8-3-8 3v7c0 4.2 3 7.5 8 10Z" />
        <path d="m8.5 12 2.5 2.5 4.5-5" />
      </svg>
    </p>
    {status === "idle" && <>
      <label className="lecture-recording-consent">
        <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        <span>أؤكد أنني حصلت على موافقة الأطراف المعنية لتسجيل هذه المحاضرة.</span>
      </label>
      <button className="button lecture-recording-start" type="button" disabled={!consent} onClick={() => void start()}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 5 7 7-7 7" />
        </svg>
        <span>ابدأ التسجيل</span>
        <span className="lecture-recording-start-icon" aria-hidden="true"><NavIcon name="microphone" /></span>
      </button>
    </>}
    {status === "requesting" && <p role="status">بانتظار إذن الميكروفون…</p>}
    {status === "recording" && <div className="actions">
      <span role="status">جارٍ التسجيل</span>
      <span role="timer" dir="ltr">{String(Math.floor(elapsed / 60)).padStart(2, "0")}:{String(elapsed % 60).padStart(2, "0")}</span>
      <button className="button" type="button" onClick={stop}>إيقاف التسجيل</button>
    </div>}
    {status === "stopping" && <p role="status">جارٍ تجهيز التسجيل…</p>}
    {status === "ready" && audioUrl && <>
      <audio controls src={audioUrl} aria-label="معاينة تسجيل المحاضرة" />
      <div className="actions"><a className="button secondary" href={audioUrl} download={mime.includes("mp4") ? "lecture.m4a" : "lecture.webm"} onClick={() => setSaved(true)}>حفظ التسجيل</a><button className="button ghost" type="button" disabled={analyzing} onClick={discard}>حذف التسجيل المؤقت</button></div>
      {analysisAvailable ? <>
        <p className="muted">التحليل التجريبي حتى 3 دقائق. {intelligence ? "يُرسل الصوت إلى Google للتفريغ، والنص إلى xKiro/Qwen أو Google للتلخيص. قد يحتفظ xKiro بالطلبات الفاشلة مؤقتًا للتشخيص." : "سيُرسل الصوت والنص إلى Google Gemini."} قد تستخدم Google المحتوى لتحسين منتجاتها. استخدم أمثلة تعليمية خالية من المعلومات الشخصية أو الحساسة أو السرية.</p>
        <label><input type="checkbox" checked={analysisConsent} disabled={analyzing} onChange={event => setAnalysisConsent(event.target.checked)} /> أوافق على الإرسال إلى {intelligence ? "xKiro وGoogle" : "Google"} وأؤكد أن عمري 18 عامًا أو أكثر، وأن المتحدثين وافقوا على المعالجة وأن التسجيل يخلو من المعلومات الشخصية أو الحساسة أو السرية.</label>
        <div className="actions">{analyzing ? <button className="button ghost" type="button" onClick={() => abort.current?.abort()}>إلغاء التحليل</button> : <button className="button" type="button" disabled={!analysisConsent} onClick={() => void analyze()}>إرسال للتلخيص</button>}</div>
      </> : <p className="muted">{analysisAvailable === null ? "جارٍ التحقق من توفر التحليل…" : "التحليل غير متاح حاليًا. يمكنك حفظ التسجيل على جهازك."}</p>}
      {progress && <p role="status">{progress}</p>}
      {analysis && <section className="lecture-results" aria-labelledby="lecture-results-heading">
        <h2 id="lecture-results-heading">نتائج المحاضرة</h2>
        <div><h3>النص المفرّغ</h3><p className="lecture-transcript">{analysis.transcript}</p></div>
        <div><h3>الملخّص</h3><p>{analysis.summary}</p></div>
        <div><h3>المفاهيم الرئيسية</h3><ul>{analysis.concepts.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
        <div><h3>أسئلة المراجعة</h3><ul>{analysis.questions.map((item, index) => <li key={index}><strong>{item.question}</strong><p>{item.answer}</p></li>)}</ul></div>
        <div><h3>بطاقات المراجعة</h3><ul>{analysis.flashcards.map((item, index) => <li key={index}><strong>{item.front}</strong><p>{item.back}</p></li>)}</ul></div>
        <p className="muted">نتائج آلية قد تتضمن أخطاء؛ راجعها مع المحاضرة الأصلية.</p>
      </section>}
    </>}
    {notice && <p role="alert">{notice}</p>}
  </section>;
}
