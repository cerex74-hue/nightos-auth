import React, { useState } from 'react'
import { Eye, EyeOff, KeyRound, ShieldCheck, ArrowRight, Globe, MessageSquare, Code2, Youtube, CheckCircle2, AlertCircle } from 'lucide-react'
import { API_BASE, formatLicenseKey, NightWhiteLogo } from '../components/Shared.jsx'

// Simulated client HWID SHA-256 for browser demo (Desktop client calls C++ nightos_guard::CollectHwidHash)
async function getDemoHwidHash() {
  const raw = 'NIGHTOS_HWID_SALT_V2_9F4C::' + (navigator.userAgent + screen.width + 'x' + screen.height)
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export default function LoginPage({ navigate }) {
  const [licenseKey, setLicenseKey] = useState('')
  const [showKey, setShowKey] = useState(true)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (licenseKey.length < 19) {
      setResult({ ok: false, msg: 'กรุณากรอก License Key ให้ครบรูปแบบ XXXX-XXXX-XXXX-XXXX' })
      return
    }
    setLoading(true)
    setResult(null)
    try {
      const hwidHash = await getDemoHwidHash()
      const res = await fetch(`${API_BASE}/api/v1/auth/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey, hwidHash }),
      })
      const data = await res.json()
      if (data.ok) {
        setResult({
          ok: true,
          msg: `เข้าสู่ระบบสำเร็จ (${data.serverConfig?.tier}) • ได้รับ Ed25519 Session Token และ Server Config แล้ว`,
          token: data.sessionToken,
        })
      } else {
        setResult({ ok: false, msg: data.error || 'การยืนยันคีย์ล้มเหลว', code: data.code })
      }
    } catch {
      setResult({ ok: false, msg: 'ไม่สามารถเชื่อมต่อ NightOS Auth Server (ตรวจสอบว่าเปิด server.js ที่พอร์ต 8788 แล้ว)' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative z-10 mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-6 py-8 lg:px-12">
      {/* Top Bar */}
      <div className="flex items-center justify-between">
        <NightWhiteLogo />
        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={() => navigate('/reset')}
            className="rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 font-medium text-slate-300 transition hover:border-white/30 hover:text-white"
          >
            รีเซ็ต HWID
          </button>
          <button
            onClick={() => navigate('/admin')}
            className="rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 font-medium text-slate-300 transition hover:border-white/30 hover:text-white"
          >
            Admin
          </button>
        </div>
      </div>

      {/* Main Split 2 Columns */}
      <div className="my-10 grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
        {/* Left Column */}
        <div className="lg:col-span-6">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-300">
            <ShieldCheck size={13} className="text-sky-400" /> HWID LOCKED • ED25519 SIGNED
          </div>
          <h1 className="text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
            WELCOME !
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
            ระบบยืนยันตัวตน NightOS แบบ 1 คีย์ 1 เครื่อง ตรวจสอบสิทธิ์ผ่าน HTTPS Server พร้อมการเข้ารหัส AES-256-GCM และส่งค่าคอนฟิกเฉพาะเครื่องที่ได้รับอนุญาตเท่านั้น
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/reset')}
              className="btn-night-capsule inline-flex items-center gap-2 rounded-full px-7 py-3 text-sm font-bold text-white transition active:scale-95"
            >
              Learn more <ArrowRight size={15} />
            </button>
            <span className="text-xs text-slate-500">คีย์ทดสอบ: NITE-FREE-0000-NEW1</span>
          </div>
        </div>

        {/* Right Column: Frosted Glass Sign In Card */}
        <div className="lg:col-span-6 lg:flex lg:justify-end">
          <div className="frosted-card w-full max-w-[430px] rounded-[28px] p-7 sm:p-9">
            <h2 className="text-2xl font-bold tracking-tight text-white">Sign in</h2>
            <p className="mt-1 text-xs text-slate-400">กรอก License Key ของคุณเพื่อเริ่มใช้งาน NightOS</p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-5">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  License Key
                </label>
                <div className="relative flex items-center">
                  <KeyRound size={16} className="pointer-events-none absolute left-4 text-slate-400" />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={licenseKey}
                    onChange={(e) => setLicenseKey(formatLicenseKey(e.target.value))}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-12 w-full rounded-full border border-white/15 bg-black/50 pl-11 pr-12 font-mono text-sm tracking-[0.15em] text-white outline-none transition placeholder:tracking-normal placeholder:text-slate-500 focus:border-sky-400/70 focus:shadow-[0_0_20px_rgba(56,189,248,0.2)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? 'ซ่อน License Key' : 'แสดง License Key'}
                    className="absolute right-3.5 grid h-8 w-8 place-items-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
                  >
                    {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-night-capsule h-12 w-full rounded-full text-sm font-bold tracking-wide text-white transition active:scale-[0.99] disabled:opacity-50"
              >
                {loading ? 'กำลังตรวจสอบคีย์ผ่าน Server...' : 'Submit'}
              </button>

              {result && (
                <div
                  className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs ${
                    result.ok
                      ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  {result.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <div>{result.msg}</div>
                    {result.token && (
                      <div className="mt-1.5 truncate font-mono text-[10px] text-emerald-300/80">
                        Token: {result.token.slice(0, 44)}…
                      </div>
                    )}
                  </div>
                </div>
              )}
            </form>

            <div className="mt-6 flex items-center justify-center border-t border-white/10 pt-5">
              <button
                type="button"
                onClick={() => navigate('/reset')}
                className="text-xs font-medium text-slate-400 underline-offset-4 transition hover:text-white hover:underline"
              >
                รีเซ็ต HWID ผ่านเว็บ
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Social Icons */}
      <div className="flex flex-wrap items-center justify-between gap-4 text-slate-400">
        <div className="flex items-center gap-3">
          {[MessageSquare, Code2, Youtube, Globe].map((Icon, i) => (
            <button
              key={i}
              type="button"
              className="grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-white/[0.04] transition hover:border-white/40 hover:text-white"
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500">NightOS Security Platform • Online-Only Verification</span>
      </div>
    </div>
  )
}
