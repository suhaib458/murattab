import Image from "next/image";
import { LectureRecorder } from "@/features/lecture-recorder/components/lecture-recorder";
import { NavIcon } from "@/components/shared/nav-icon";
import { StudyWorkbench } from "@/features/lecture-recorder/components/study-workbench";
import { intelligenceEnabled } from "@/server/ai/intelligence-gateway";

export const dynamic = "force-dynamic";

export default function LecturesPage() {
  if (intelligenceEnabled()) return <section className="settings-shell lectures-page study-page"><StudyWorkbench /><details className="study-recorder-access"><summary><NavIcon name="microphone" />مسجّل المحاضرات</summary><LectureRecorder intelligence /></details></section>;
  return (
    <section className="settings-shell lectures-page">
      <div className="lectures-hero">
        <h1>محاضراتي</h1>
        <Image src="/brand/lecture-recorder.webp" alt="" width={720} height={480} unoptimized />
      </div>
      <header className="desktop-lectures-intro">
        <h1><NavIcon name="microphone" />محاضراتي</h1>
        <p>سجّل محاضراتك، وأرسلها للتفريغ والتلخيص بعد الموافقة على المعالجة.</p>
        <div className="desktop-lecture-features" aria-label="أدوات المحاضرة">
          <div><NavIcon name="microphone" /><span>تسجيل صوتي</span></div>
          <div><span className="lecture-text-icon" aria-hidden="true">Aa</span><span>تحويل إلى نص</span></div>
          <div><NavIcon name="calendar" /><span>ملخّص ذكي</span></div>
          <div><NavIcon name="schedule" /><span>بطاقات مراجعة</span></div>
        </div>
      </header>
      <LectureRecorder intelligence={intelligenceEnabled()} />
      {intelligenceEnabled() && <StudyWorkbench />}
      <section className="desktop-lecture-storage" aria-label="حفظ محاضراتك">
        <h2><NavIcon name="schedule" />حفظ محاضراتك</h2>
        <p>بعد إيقاف التسجيل، يمكنك معاينته وحفظ الملف على جهازك. التسجيلات المؤقتة ونتائج التحليل متاحة أثناء وجودك في هذه الصفحة.</p>
      </section>
    </section>
  );
}
