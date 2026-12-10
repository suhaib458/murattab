export const unsavedRecordingWarning = "قد يضيع التسجيل المؤقت إذا غادرت قبل حفظه. هل تريد المغادرة؟";

export function confirmLeavingLectureRecording() {
  return !document.querySelector('[data-unsaved-recording="true"]') ||
    window.confirm(unsavedRecordingWarning);
}
