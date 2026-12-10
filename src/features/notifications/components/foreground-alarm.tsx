"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

const CLASS_REMINDER_TAG = /^[0-9a-f-]{36}:\d{4}-\d{2}-\d{2}(?::\d+)?$/i;

export function ForegroundAlarm() {
  const pathname = usePathname();
  const audio = useRef<AudioContext | null>(null);
  const activeSounds = useRef<OscillatorNode[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = () => {
    for (const oscillator of activeSounds.current) {
      try { oscillator.stop(); } catch { /* It may have already stopped. */ }
    }
    activeSounds.current = [];
    setMessage(null);
  };

  const ring = (context: AudioContext) => {
    if (context.state !== "running") throw new Error("الصوت متوقف في المتصفح. اضغط تفعيل الصوت مجددًا.");
    for (const oscillator of activeSounds.current) { try { oscillator.stop(); } catch { /* Already stopped. */ } }
    activeSounds.current = [];
    const start = context.currentTime;
    for (let i = 0; i < 8; i++) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = i % 2 ? 660 : 880;
      gain.gain.setValueAtTime(0.0001, start + i * 0.5);
      gain.gain.exponentialRampToValueAtTime(0.18, start + i * 0.5 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.5 + 0.35);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + i * 0.5);
      oscillator.stop(start + i * 0.5 + 0.36);
      activeSounds.current.push(oscillator);
    }
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const notification = event.data?.notification;
      if (event.data?.type !== "murattab:push-received" || document.visibilityState !== "visible" || !audio.current || typeof notification?.tag !== "string" || !CLASS_REMINDER_TAG.test(notification.tag)) return;
      setMessage(typeof notification.body === "string" ? notification.body : "حان موعد تذكير المحاضرة.");
      try { ring(audio.current); setError(null); } catch { setError("لم يتمكن المتصفح من تشغيل الرنين تلقائيًا."); }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      activeSounds.current.forEach(sound => { try { sound.stop(); } catch { /* Already stopped. */ } });
      void audio.current?.close();
    };
  }, []);

  const enable = async () => {
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      await context.resume();
      ring(context);
      setEnabled(true);
      setError(null);
    } catch { setError("تعذّر تشغيل الصوت. تحقق من إعدادات الصوت والمتصفح."); }
  };

  if (pathname !== "/settings" && !message && !error) return null;
  return <section className="settings-group" aria-label="رنين المحاضرات">
    <h3>رنين المحاضرات</h3>
    {pathname === "/settings" && <p className="muted">فعّل الصوت لكل مرة تفتح فيها التطبيق. يعمل عند وصول تذكير المحاضرة والتطبيق مفتوح ومرئي؛ عند إغلاقه يعتمد التنبيه على إشعارات النظام وإعداداته.</p>}
    <div className="actions">
      {pathname === "/settings" && <button type="button" className="button secondary" onClick={() => void enable()}>{enabled ? "تجربة الرنين مجددًا" : "تفعيل وتجربة الرنين"}</button>}
      <button type="button" className="button ghost" onClick={stop}>إيقاف الصوت</button>
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
