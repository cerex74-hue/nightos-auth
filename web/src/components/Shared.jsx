import React from 'react'

export const API_BASE =
  typeof window !== 'undefined' && window.location.port === '5175' ? 'http://127.0.0.1:8788' : ''

export function formatLicenseKey(raw) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16)
  return clean.match(/.{1,4}/g)?.join('-') || ''
}

export function NightWhiteLogo({ size = 38 }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className="drop-shadow-[0_0_14px_rgba(255,255,255,0.35)]">
        <rect x="2" y="2" width="44" height="44" rx="12" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.35)" strokeWidth="1.2" />
        <path d="M11 36L17.5 12H23.5L31.5 27.5L26 36L19 22.5L15.8 36H11Z" fill="#FFFFFF" />
        <path d="M27 36L34.5 12H39L32 36H27Z" fill="url(#wBlue)" />
        <defs>
          <linearGradient id="wBlue" x1="27" y1="12" x2="39" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="#EF4444" />
          </linearGradient>
        </defs>
      </svg>
      <div>
        <div className="text-lg font-extrabold tracking-tight text-white">NightOS</div>
        <div className="text-[10px] font-semibold tracking-[0.22em] text-slate-400">SECURE AUTH</div>
      </div>
    </div>
  )
}

/**
 * Pure #000000 backdrop with glossy 3D black glass ribbon waves sweeping horizontally
 * with white, deep crimson (#991B1B / #DC2626), and deep blue (#1D4ED8 / #38BDF8) specular reflections.
 */
export function RibbonBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-black">
      {/* Subtle deep blue & crimson ambient specular blooms */}
      <div className="absolute -left-24 top-1/4 h-[420px] w-[520px] rounded-full bg-blue-900/35 blur-[130px]" />
      <div className="absolute -right-24 bottom-1/4 h-[420px] w-[520px] rounded-full bg-red-900/35 blur-[130px]" />
      <div className="absolute left-1/2 top-1/2 h-[240px] w-[700px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/[0.05] blur-[110px]" />

      {/* 3D Glossy Black Glass Ribbon Waves */}
      <svg viewBox="0 0 1600 900" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="ribbonBody" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#04070F" />
            <stop offset="28%" stopColor="#0F172A" />
            <stop offset="52%" stopColor="#18181B" />
            <stop offset="78%" stopColor="#1E0B12" />
            <stop offset="100%" stopColor="#050507" />
          </linearGradient>
          <linearGradient id="edgeBlueWhite" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.1" />
            <stop offset="25%" stopColor="#3B82F6" stopOpacity="0.85" />
            <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="78%" stopColor="#DC2626" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#7F1D1D" stopOpacity="0.1" />
          </linearGradient>
          <linearGradient id="edgeCrimson" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.2" />
            <stop offset="40%" stopColor="#991B1B" stopOpacity="0.8" />
            <stop offset="70%" stopColor="#FFFFFF" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.3" />
          </linearGradient>
          <filter id="ribbonGlow">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Back glossy ribbon */}
        <path
          d="M-80 560 C 260 260, 580 760, 960 440 C 1220 220, 1440 480, 1680 340 L 1680 540 C 1420 680, 1180 420, 920 620 C 560 890, 260 430, -80 700 Z"
          fill="url(#ribbonBody)"
          opacity="0.92"
        />
        <path
          d="M-80 560 C 260 260, 580 760, 960 440 C 1220 220, 1440 480, 1680 340"
          fill="none"
          stroke="url(#edgeBlueWhite)"
          strokeWidth="3.5"
          filter="url(#ribbonGlow)"
        />
        {/* Secondary twisting specular highlight */}
        <path
          d="M-80 650 C 310 380, 620 820, 1020 510 C 1280 310, 1470 550, 1680 430"
          fill="none"
          stroke="url(#edgeCrimson)"
          strokeWidth="2.2"
          opacity="0.85"
        />
      </svg>
    </div>
  )
}
