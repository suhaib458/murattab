"use client";

import { useEffect, useRef, useState } from "react";

const MAX_RECORDING_BYTES = 50_000_000;

/** An intentionally local-only recording surface; it never uploads audio. */
export function LectureRecorder() {
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "requesting" | "recording" | "stopping" | "ready">("idle");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [mime, setMime] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const parts = useRef<Blob[]>([]);
  const bytes = useRef(0);
  const alive = useRef(true);
  const audioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      parts.current = [];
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
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    setAudioUrl(null);
    setMime("");
    setNotice(null);
    setConsent(false);
    setStatus("idle");
  }

  return <section className="settings-group" aria-label="تسجيل المحاضرة">
    <h3>تسجيل المحاضرة</h3>
    <p>قبل التسجيل، تأكد من موافقة المحاضر وكل الأشخاص المعنيين. التسجيل يبقى مؤقتًا على هذا الجهاز ولا يُرسل للتحليل في هذه النسخة.</p>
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
      <div className="actions"><a className="button secondary" href={audioUrl} download={mime.includes("mp4") ? "lecture.m4a" : "lecture.webm"}>حفظ التسجيل</a><button className="button ghost" type="button" onClick={discard}>حذف التسجيل المؤقت</button></div>
    </>}
    {notice && <p role="alert">{notice}</p>}
  </section>;
}
