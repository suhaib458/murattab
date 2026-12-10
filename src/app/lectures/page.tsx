import { LectureRecorder } from "@/features/lecture-recorder/components/lecture-recorder";

export default function LecturesPage() {
  return (
    <section className="settings-shell">
      <div className="section-head"><h1>محاضراتي</h1></div>
      <LectureRecorder />
    </section>
  );
}
