"use client";

import { useState } from "react";
import Link from "next/link";
import type { AppSnapshot } from "@/repositories/schedule-repository";
import { getSessionsOnAcademicDate } from "@/domain/calendar";
import { formatArabicTime, sortSessions } from "@/domain/schedule";
import { NavIcon } from "@/components/shared/nav-icon";
import { useMurattab } from "@/components/murattab-context";

function dateKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function DesktopHomeOverview({ data, now }: { data: AppSnapshot; now: Date }) {
  const { openCourse } = useMurattab();
  const [weekOffset, setWeekOffset] = useState(now.getDay() === 5 ? 1 : 0);
  const [selectedOffset, setSelectedOffset] = useState(now.getDay() === 5 ? 0 : now.getDay());
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + weekOffset * 7);
  const dates = Array.from({ length: 7 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
  const days = dates.map(date => ({ date, sessions: sortSessions(getSessionsOnAcademicDate(data.sessions, data.courses, data.terms, dateKey(date))) }));
  const weeklyCount = days.reduce((total, day) => total + day.sessions.length, 0);
  const selected = days[selectedOffset];
  const first = selected.sessions[0];
  const course = data.courses.find(item => item.id === first?.courseId);
  const month = new Intl.DateTimeFormat("ar-JO", { month: "long", year: "numeric", numberingSystem: "latn" }).format(start);

  return (
    <div className="desktop-home-overview">
      <div className="desktop-home-stats" aria-label="ملخص الأسبوع المحدد">
        <div><span className="desktop-stat-icon"><NavIcon name="calendar" /></span><strong>{weeklyCount}</strong><span>محاضرات الأسبوع المحدد</span></div>
        <div><span className="desktop-stat-icon"><NavIcon name="schedule" /></span><strong>{data.courses.filter(item => item.termId === data.settings.activeTermId).length}</strong><span>مواد الفصل الحالي</span></div>
        <div><span className="desktop-stat-icon"><NavIcon name="home" /></span><strong>{days.filter(day => day.sessions.length > 0).length}</strong><span>أيام دراسية في الأسبوع</span></div>
      </div>
      <section className="desktop-home-week" aria-label="أسبوعك الدراسي">
        <div className="desktop-week-heading">
          <button type="button" aria-label="الأسبوع السابق" onClick={() => { setWeekOffset(value => value - 1); setSelectedOffset(0); }}>→</button>
          <strong><NavIcon name="calendar" />{month}</strong>
          <button type="button" aria-label="الأسبوع التالي" onClick={() => { setWeekOffset(value => value + 1); setSelectedOffset(0); }}>←</button>
        </div>
        <div className="desktop-week-days">
          {days.map(({ date }, index) => (
            <button key={dateKey(date)} type="button" aria-pressed={selectedOffset === index} onClick={() => setSelectedOffset(index)}>
              <span>{new Intl.DateTimeFormat("ar-JO", { weekday: "short" }).format(date)}</span>
              <strong>{date.getDate()}</strong>
            </button>
          ))}
        </div>
      </section>
      <section className="desktop-home-day" aria-label="تفاصيل اليوم المحدد">
        <div className="desktop-home-day-heading">
          <span className="desktop-day-icon"><NavIcon name="calendar" /></span>
          <div><p>اليوم الجامعي المحدد</p><h2>{new Intl.DateTimeFormat("ar-JO", { weekday: "long" }).format(selected.date)}</h2></div>
          <span className="badge subtle">{selected.sessions.length} محاضرات</span>
        </div>
        <div className="desktop-home-day-details">
          <span className="desktop-day-icon"><NavIcon name="schedule" /></span>
          {first && course ? <div><h3>أول محاضرة: {course.name} - {formatArabicTime(first.startsAt)}</h3><p>القاعة: {first.room.label} ({first.kind === "lab" ? "عملي" : first.kind === "lecture" ? "نظري" : "غير محدد"})</p></div>
            : <div><h3>لا توجد محاضرات في هذا اليوم</h3><p>استمتع بوقتك، أو تصفّح بقية أيام الأسبوع.</p></div>}
        </div>
      </section>
      <div className="desktop-home-actions">
        <Link href="/lectures"><NavIcon name="microphone" />تسجيل محاضرة</Link>
        <button type="button" onClick={() => openCourse()}><span className="desktop-action-plus" aria-hidden="true">+</span>إضافة مادة</button>
        <Link href="/lectures"><NavIcon name="schedule" />تلخيص المحاضرة</Link>
        <Link href="/calendar"><NavIcon name="calendar" />التقويم الأكاديمي</Link>
        <Link href="/schedule" className="desktop-full-schedule"><NavIcon name="schedule" />عرض جدولي الكامل<span aria-hidden="true">←</span></Link>
      </div>
    </div>
  );
}
