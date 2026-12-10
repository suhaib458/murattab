export function LectureTabIcon() {
  return (
    <svg className="lecture-tab-icon" viewBox="0 0 56 56" aria-hidden="true" focusable="false" fill="none">
      <defs>
        <linearGradient id="lecture-tab-gold" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="var(--lecture-tab-metal-light)" />
          <stop offset=".48" stopColor="var(--lecture-tab-metal)" />
          <stop offset=".76" stopColor="var(--lecture-tab-metal-light)" />
          <stop offset="1" stopColor="var(--lecture-tab-metal)" />
        </linearGradient>
        <linearGradient id="lecture-tab-burgundy">
          <stop stopColor="var(--hero-gradient-start)" />
          <stop offset=".3" stopColor="var(--lecture-tab-highlight)" />
          <stop offset=".55" stopColor="var(--hero-gradient-start)" />
          <stop offset="1" stopColor="var(--hero-gradient-end)" />
        </linearGradient>
      </defs>
      <ellipse cx="28" cy="45" rx="10" ry="3" fill="var(--lecture-tab-metal)" opacity=".38" />
      <ellipse cx="28" cy="28" rx="24" ry="9" transform="rotate(-15 28 28)" stroke="url(#lecture-tab-gold)" strokeWidth="1.2" opacity=".85" />
      <path d="M13 14v6m-3-3h6M47 17v5m-2.5-2.5h5M46 34v6m-3-3h6" stroke="var(--lecture-tab-metal-light)" strokeWidth="1" strokeLinecap="round" />
      <circle cx="19" cy="9" r="1" fill="var(--lecture-tab-metal-light)" />
      <circle cx="11" cy="36" r="1.25" fill="var(--lecture-tab-metal-light)" />
      <circle cx="38" cy="10" r="1" fill="var(--lecture-tab-metal)" />
      <path d="M24 44h8m-4-7v7M18 27a10 10 0 0 0 20 0" stroke="var(--hero-gradient-end)" strokeWidth="4" strokeLinecap="round" />
      <path d="M24 44h8m-4-7v7M18 26a10 10 0 0 0 20 0" stroke="url(#lecture-tab-gold)" strokeWidth="2.3" strokeLinecap="round" />
      <rect x="21" y="10" width="14" height="24" rx="7" fill="url(#lecture-tab-burgundy)" stroke="url(#lecture-tab-gold)" strokeWidth="1.5" />
      <path d="M24 18v6" stroke="var(--lecture-tab-metal-light)" strokeWidth="1" strokeLinecap="round" opacity=".72" />
    </svg>
  );
}
