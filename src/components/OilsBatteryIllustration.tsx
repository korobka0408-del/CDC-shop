/**
 * Studio-lit architectural vector composition for the 6th category card
 * (Мастила, автохімія та акумулятори) matching the #E6EAEE studio backdrop
 * of the 5 generated category photographs.
 */
export function OilsBatteryIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 300"
      className={`w-full h-full object-cover ${className}`}
      role="img"
      aria-label="Моторна олива, антифриз та автомобільний акумулятор"
    >
      <defs>
        <linearGradient id="studioBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ECEFF3" />
          <stop offset="100%" stopColor="#DFE5EC" />
        </linearGradient>
        <linearGradient id="canBody" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#262C36" />
          <stop offset="35%" stopColor="#3B4454" />
          <stop offset="100%" stopColor="#1B2028" />
        </linearGradient>
        <linearGradient id="canLabel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
        <linearGradient id="battTop" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#2C333F" />
          <stop offset="100%" stopColor="#181C23" />
        </linearGradient>
        <linearGradient id="metalPost" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#94A3B8" />
          <stop offset="50%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#64748B" />
        </linearGradient>
        <radialGradient id="dropShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0F172A" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="400" height="300" fill="url(#studioBg)" />

      {/* Ground contact shadows */}
      <ellipse cx="138" cy="236" rx="68" ry="11" fill="url(#dropShadow)" />
      <ellipse cx="268" cy="236" rx="84" ry="12" fill="url(#dropShadow)" />

      {/* Motor oil canister (left) */}
      <g transform="translate(86, 62)">
        {/* Cap */}
        <rect x="18" y="0" width="24" height="14" rx="2" fill="#1D4ED8" />
        <rect x="16" y="10" width="28" height="4" rx="1" fill="#1E40AF" />
        {/* Main body */}
        <path
          d="M12 22 L48 22 L88 22 C96 22 102 28 102 36 L102 162 C102 170 96 174 88 174 L14 174 C6 174 2 168 2 160 L2 36 C2 28 6 22 12 22 Z"
          fill="url(#canBody)"
        />
        {/* Molded handle cutout */}
        <rect x="64" y="38" width="20" height="48" rx="8" fill="#E3E8EE" />
        {/* Subtle side ribs */}
        <rect x="10" y="36" width="44" height="6" rx="2" fill="#1B2028" opacity="0.55" />
        <rect x="10" y="156" width="84" height="4" rx="2" fill="#475569" opacity="0.45" />
        {/* Label */}
        <rect x="12" y="68" width="46" height="72" rx="3" fill="#F8FAFC" />
        <rect x="12" y="68" width="46" height="18" rx="3" fill="url(#canLabel)" />
        <text x="35" y="81" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="700" fontFamily="monospace">
          5W-30
        </text>
        <rect x="18" y="96" width="34" height="3" rx="1.5" fill="#94A3B8" />
        <rect x="18" y="104" width="26" height="3" rx="1.5" fill="#CBD5E1" />
        <circle cx="35" cy="124" r="9" fill="#E2E8F0" />
        <path d="M35 117 C35 117 40 123 40 126 A5 5 0 0 1 30 126 C30 123 35 117 35 117 Z" fill="#1D4ED8" />
      </g>

      {/* AGM Battery (right) */}
      <g transform="translate(202, 114)">
        {/* Terminals */}
        <rect x="20" y="0" width="16" height="14" rx="2" fill="url(#metalPost)" />
        <rect x="98" y="0" width="16" height="14" rx="2" fill="url(#metalPost)" />
        <rect x="17" y="10" width="22" height="5" rx="1" fill="#334155" />
        <rect x="95" y="10" width="22" height="5" rx="1" fill="#B91C1C" />
        {/* Lid */}
        <rect x="0" y="14" width="134" height="22" rx="3" fill="url(#battTop)" />
        <rect x="44" y="20" width="46" height="7" rx="2" fill="#475569" opacity="0.55" />
        {/* Case */}
        <rect x="3" y="34" width="128" height="88" rx="3" fill="#252B35" />
        {/* Front technical plate */}
        <rect x="14" y="50" width="106" height="56" rx="3" fill="#F1F5F9" />
        <rect x="14" y="50" width="106" height="14" rx="2" fill="#111827" />
        <text x="67" y="60.5" textAnchor="middle" fill="#FFFFFF" fontSize="8" fontWeight="700" fontFamily="monospace">
          60Ah · 540A
        </text>
        <text x="24" y="84" fill="#0F172A" fontSize="14" fontWeight="800" fontFamily="sans-serif">
          12V
        </text>
        <rect x="64" y="75" width="46" height="4" rx="1.5" fill="#94A3B8" />
        <rect x="64" y="83" width="34" height="4" rx="1.5" fill="#CBD5E1" />
        <text x="24" y="99" fill="#1D4ED8" fontSize="8" fontWeight="700" fontFamily="monospace">
          AGM · R+
        </text>
      </g>
    </svg>
  );
}
