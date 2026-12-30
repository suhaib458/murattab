export function StudyIcon({ kind = "document" }: { kind?: "document" | "question" | "layers" | "chart" | "upload" | "folder" | "shield" }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "upload" ? <><path d="M7 17H5a4 4 0 0 1-1-8 7 7 0 0 1 13-2 5 5 0 0 1 2 10h-2M12 22V11m-4 4 4-4 4 4" /></> :
      kind === "folder" ? <path d="M3 7V5h7l2 2h9v13H3V7h18" /> :
      kind === "question" ? <><circle cx="12" cy="12" r="9" /><path d="M9 9a3 3 0 1 1 4 3c-1 1-1 1-1 2m0 3h.01" /></> :
      kind === "layers" ? <path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5" /> :
      kind === "chart" ? <path d="M4 20v-5h3v5m4 0V9h3v11m4 0V3h3v17" /> :
      kind === "shield" ? <path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Zm-4 10 3 3 5-6" /> :
      <><path d="M14 2H5v20h14V7l-5-5v5h5M8 12h8M8 16h8" /></>}
  </svg>;
}

export function StudyHero() {
  return <header className="study-hero"><div><h1>أدوات الدراسة الذكية</h1><p>حل، لخّص، حلّل، وأنشئ اختبارات من ملفاتك أو أسئلتك باستخدام الذكاء الاصطناعي</p></div>
    <svg className="study-art" viewBox="0 0 360 220" role="img" aria-label="كتب وقبعة تخرج وشريحة ذكاء اصطناعي">
      <defs><linearGradient id="study-book" x2="1" y2="1"><stop stopColor="var(--study-art-light)" /><stop offset="1" stopColor="var(--study-art-dark)" /></linearGradient><linearGradient id="study-chip"><stop stopColor="var(--study-art-glow)" /><stop offset="1" stopColor="var(--study-art-dark)" /></linearGradient><filter id="study-shadow"><feDropShadow dx="0" dy="10" stdDeviation="7" floodOpacity=".22" /></filter></defs>
      <g filter="url(#study-shadow)"><path d="m36 163 179-34 88 30-176 42-91-27Z" fill="url(#study-book)"/><path d="m47 161 80 25 157-36v14l-157 36-80-24Z" fill="var(--study-art-paper)"/><path d="m44 129 166-30 83 26-167 40-82-25Z" fill="url(#study-book)"/><path d="m54 130 73 23 145-34v12l-145 35-73-23Z" fill="var(--study-art-paper)"/><path d="m95 65 118-20 49 33-115 29-52-19Z" fill="url(#study-book)"/><path d="M116 69v39q48 33 113-6V50Z" fill="url(#study-book)"/><path d="m65 51 139-43 114 39-142 45Z" fill="url(#study-book)" stroke="var(--study-art-light)"/><path d="m181 48-65 20v62m-5 0h10l5 22h-21Z" stroke="var(--study-art-gold)" strokeWidth="5" fill="var(--study-art-gold)"/>
      <g transform="translate(234 92) rotate(-8)"><path d="M-8 8h105M-8 28h105M-8 48h105M-8 68h105M8-8v105M28-8v105M48-8v105M68-8v105" stroke="var(--study-art-glow)" strokeWidth="5"/><rect width="88" height="88" rx="16" fill="url(#study-chip)" stroke="var(--study-art-light)" strokeWidth="4"/><rect x="10" y="10" width="68" height="68" rx="10" fill="url(#study-book)" stroke="var(--study-art-light)"/><text x="44" y="58" textAnchor="middle" fontSize="38" fontWeight="700" fill="var(--study-art-paper)">AI</text></g></g>
    </svg>
  </header>;
}
