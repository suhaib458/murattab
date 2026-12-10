import Image from "next/image";
import { LectureRecorder } from "@/features/lecture-recorder/components/lecture-recorder";

export default function LecturesPage() {
  return (
    <section className="settings-shell lectures-page">
      <div className="lectures-hero">
        <h1>محاضراتي</h1>
        <Image src="/brand/lecture-recorder.webp" alt="" width={720} height={480} unoptimized />
      </div>
      <LectureRecorder />
    </section>
  );
}
