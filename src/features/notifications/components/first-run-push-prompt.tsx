"use client";

import { useEffect, useState } from "react";
import type { AppSnapshot } from "@/repositories/schedule-repository";
import {
  enablePushNotifications,
  getPushStatus,
  type PushStatus
} from "@/features/notifications/push-client";

function isIosDevice(): boolean {
  return typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return navigatorWithStandalone.standalone === true
    || window.matchMedia("(display-mode: standalone)").matches;
}

export function FirstRunPushPrompt({
  data,
  onComplete,
  notify
}: {
  data: AppSnapshot;
  onComplete: () => Promise<void>;
  notify: (message: string) => void;
}) {
  const [status, setStatus] = useState<PushStatus>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsIosInstall = isIosDevice() && !isStandaloneApp();
  const canRequestPermission = !needsIosInstall && status !== "unsupported" && status !== "denied";

  useEffect(() => {
    void getPushStatus()
      .then((next) => {
        setStatus(next);
        if (next === "enabled") void onComplete();
      })
      .catch(() => setStatus("unavailable"));
  }, [onComplete]);

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await enablePushNotifications(data);
      notify("تم تفعيل إشعارات مرتب على هذا الجهاز.");
      await onComplete();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذّر تفعيل الإشعارات.");
      setStatus(await getPushStatus().catch((): PushStatus => "unavailable"));
    } finally {
      setBusy(false);
    }
  };

  const continueWithoutNotifications = async () => {
    await onComplete();
  };

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="push-first-run-title">
      <div className="dialog">
        <h2 id="push-first-run-title">فعّل تذكيرات المحاضرات</h2>
        <p>
          اسمح لـ«مرتب» يرسل لك إشعار قبل موعد محاضرتك حتى ما يفوتك وقتها.
        </p>

        {needsIosInstall && (
          <p className="muted">
            على iPhone لازم أولًا تضيف «مرتب» إلى الشاشة الرئيسية وتفتحه من الأيقونة، وبعدها تقدر تسمح بالإشعارات.
          </p>
        )}

        {status === "unavailable" && (
          <p className="muted">
            خدمة الإشعارات غير متاحة حاليًا. يمكنك متابعة استخدام التطبيق وتفعيلها لاحقًا من الإعدادات.
          </p>
        )}

        {status === "denied" && (
          <p style={{ color: "var(--destructive)" }}>
            الإشعارات محظورة على هذا الجهاز. تقدر تفعّلها لاحقًا من إعدادات النظام.
          </p>
        )}

        {error && <p role="alert" style={{ color: "var(--destructive)" }}>{error}</p>}

        <div className="actions">
          {canRequestPermission && (
            <button type="button" className="button" onClick={() => void enable()} disabled={busy || status === "loading"}>
              {busy ? "جارٍ التفعيل…" : status === "loading" ? "جارٍ التحقق…" : "تفعيل الإشعارات"}
            </button>
          )}
          {(needsIosInstall || status === "denied" || status === "unsupported" || status === "unavailable") && (
            <button type="button" className="button ghost" onClick={() => void continueWithoutNotifications()} disabled={busy}>
              {needsIosInstall ? "تابع بعد التثبيت" : "المتابعة بدون إشعارات"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
