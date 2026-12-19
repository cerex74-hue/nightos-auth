import React, { useEffect, useState } from 'react'
import { KeyRound, RefreshCw, ShieldAlert, Clock, CheckCircle2, ArrowLeft, Lock } from 'lucide-react'
import { API_BASE, formatLicenseKey, NightWhiteLogo } from '../components/Shared.jsx'

function formatCountdown(ms) {
  if (!ms || ms <= 0) return 'พร้อมรีเซ็ตทันที'
  const totalMin = Math.floor(ms / 60000)
  const days = Math.floor(totalMin / 1440)
  const hrs = Math.floor((totalMin % 1440) / 60)
  const mins = totalMin % 60
  return `รีได้อีกทีใน ${days} วัน ${hrs} ชม. ${mins} นาที`
}

const STATUS_BADGE = {
  bound: { text: 'ผูกเครื่องอยู่', cls: 'border-sky-400/40 bg-sky-500/15 text-sky-200' },
  unbound: { text: 'ว่าง (ยังไม่ผูกเครื่อง)', cls: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' },
  expired: { text: 'หมดอายุ', cls: 'border-amber-400/40 bg-amber-500/15 text-amber-200' },
  banned: { text: 'ถูกแบน', cls: 'border-rose-400/40 bg-rose-500/15 text-rose-200' },
}

export default function ResetPage({ navigate }) {
  const [licenseKey, setLicenseKey] = useState('')
  const [resetPin, setResetPin] = useState('')
  const [captchaInput, setCaptchaInput] = useState('')
  const [captchaNums, setCaptchaNums] = useState(() => [3 + Math.floor(Math.random() * 6), 2 + Math.floor(Math.random() * 7)])
  const [info, setInfo] = useState(null)
  const [remainingMs, setRemainingMs] = useState(0)
  const [msg, setMsg] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showDiscordForm, setShowDiscordForm] = useState(false)
  const [discordIdInput, setDiscordIdInput] = useState('')
  const [discordNameInput, setDiscordNameInput] = useState('')

  useEffect(() => {
    if (!remainingMs || remainingMs <= 0) return
    const id = setInterval(() => setRemainingMs((m) => Math.max(0, m - 1000)), 1000)
    return () => clearInterval(id)
  }, [remainingMs])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const qKey = params.get('key')
    const qDiscord = params.get('discord')
    if (qKey) {
      const formatted = formatLicenseKey(qKey)
      setLicenseKey(formatted)
      fetch(`${API_BASE}/api/v1/reset/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: formatted }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            setInfo(d.license)
            setRemainingMs(d.license.cooldownRemainingMs || 0)
          }
        })
        .catch(() => {})
    }
    if (qDiscord === 'linked') setMsg({ ok: true, text: 'เชื่อมต่อบัญชี Discord ผ่าน OAuth2 สำเร็จแล้ว!' })
    else if (qDiscord === 'token_failed' || qDiscord === 'invalid_state') setMsg({ ok: false, text: 'การล็อกอิน Discord ไม่สำเร็จ กรุณาลองใหม่' })
  }, [])

  const lookup = async (e) => {
    e.preventDefault()
    setLoading(true)
    setMsg(null)
    try {
      const res = await fetch(`${API_BASE}/api/v1/reset/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey }),
      })
      const data = await res.json()
      if (data.ok) {
        setInfo(data.license)
        setRemainingMs(data.license.cooldownRemainingMs || 0)
      } else {
        setInfo(null)
        setMsg({ ok: false, text: data.error })
      }
    } catch {
      setMsg({ ok: false, text: 'เชื่อมต่อ Auth Server ไม่ได้' })
    } finally {
      setLoading(false)
    }
  }

  const executeReset = async () => {
    const captchaOk = Number(captchaInput.trim()) === captchaNums[0] + captchaNums[1]
    if (!captchaOk) {
      setMsg({ ok: false, text: 'กรุณาตอบคำถาม CAPTCHA ให้ถูกต้อง' })
      return
    }
    setLoading(true)
    setMsg(null)
    try {
      const res = await fetch(`${API_BASE}/api/v1/reset/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey, resetPin, captchaVerified: true }),
      })
      const data = await res.json()
      if (data.ok) {
        setMsg({ ok: true, text: data.message })
        setCaptchaInput('')
        setCaptchaNums([2 + Math.floor(Math.random() * 7), 2 + Math.floor(Math.random() * 7)])
        // Refresh key state
        const r2 = await fetch(`${API_BASE}/api/v1/reset/lookup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ licenseKey }),
        })
        const d2 = await r2.json()
        if (d2.ok) {
          setInfo(d2.license)
          setRemainingMs(d2.license.cooldownRemainingMs || 0)
        }
      } else {
        setMsg({ ok: false, text: data.error })
      }
    } finally {
      setLoading(false)
    }
  }

  const badge = info ? STATUS_BADGE[info.status] || STATUS_BADGE.bound : null

  return (
    <div className="relative z-10 mx-auto flex min-h-screen max-w-4xl flex-col px-6 py-8">
      <div className="flex items-center justify-between">
        <NightWhiteLogo />
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-4 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
        >
          <ArrowLeft size={14} /> กลับหน้า Login
        </button>
      </div>

      <div className="my-auto py-8">
        <div className="frosted-card mx-auto max-w-xl rounded-[28px] p-7 sm:p-9">
          <h1 className="text-2xl font-extrabold text-white">รีเซ็ต HWID รายคีย์</h1>
          <p className="mt-1 text-xs text-slate-400">
            ตรวจสอบสถานะคีย์และล้างการผูกเครื่องเฉพาะคีย์นี้เท่านั้น (เครื่องเดิมจะถูกตัดสิทธิ์ทันที)
          </p>

          <form onSubmit={lookup} className="mt-6 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <KeyRound size={15} className="pointer-events-none absolute left-4 top-3.5 text-slate-400" />
              <input
                value={licenseKey}
                onChange={(e) => setLicenseKey(formatLicenseKey(e.target.value))}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                className="h-11 w-full rounded-full border border-white/15 bg-black/50 pl-10 pr-4 font-mono text-sm tracking-wider text-white outline-none focus:border-sky-400/70"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="btn-night-capsule h-11 rounded-full px-6 text-xs font-bold text-white disabled:opacity-50"
            >
              ตรวจสอบคีย์
            </button>
          </form>

          <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-slate-500">
            <span>ตัวอย่างทดสอบ:</span>
            <button type="button" onClick={() => setLicenseKey('NITE-8F2A-91C4-7E3B')} className="text-sky-400 hover:underline">
              NITE-8F2A-91C4-7E3B (PIN 123456)
            </button>
            <span>•</span>
            <button type="button" onClick={() => setLicenseKey('NITE-4D9C-20B7-A5E1')} className="text-amber-400 hover:underline">
              NITE-4D9C-20B7-A5E1 (ติด Cooldown)
            </button>
          </div>

          {info && (
            <div className="mt-6 space-y-4 rounded-2xl border border-white/10 bg-black/45 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-sm font-bold text-white">{info.licenseKey}</div>
                  <div className="text-[11px] text-slate-400">{info.tier}</div>
                </div>
                <span className={`rounded-full border px-3 py-1 text-xs font-bold ${badge.cls}`}>{badge.text}</span>
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-[10px] text-slate-400">HWID ที่ผูกอยู่</div>
                  <div className="mt-1 font-mono font-semibold text-white">{info.maskedHwid}</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-[10px] text-slate-400">โควตาการรีเซ็ต</div>
                  <div className="mt-1 font-bold text-sky-300">
                    {info.resetCount} / {info.maxResets} ครั้ง
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Clock size={11} /> Cooldown
                  </div>
                  <div className="mt-1 font-semibold text-slate-200">{formatCountdown(remainingMs)}</div>
                </div>
              </div>

              {/* Discord Account Link Section */}
              <div className="rounded-xl border border-indigo-400/25 bg-[#5865F2]/10 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-indigo-200">บัญชี Discord ที่เชื่อมต่อ</div>
                    <div className="mt-0.5 text-[11px] text-slate-300">
                      {info.discord ? `${info.discord.username} (ID: ${info.discord.id})` : 'ยังไม่ได้เชื่อมบัญชี Discord'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (info.oauthConfigured) {
                        window.location.href = `${API_BASE}/api/v1/discord/oauth/start?licenseKey=${encodeURIComponent(info.licenseKey)}`
                      } else {
                        setShowDiscordForm((s) => !s)
                      }
                    }}
                    className="rounded-full bg-[#5865F2] px-4 py-1.5 text-xs font-bold text-white shadow-[0_0_16px_rgba(88,101,242,0.45)] transition hover:bg-[#4752C4]"
                  >
                    {info.discord ? 'เปลี่ยนบัญชี Discord' : 'เชื่อมต่อบัญชี Discord'}
                  </button>
                </div>

                {showDiscordForm && (
                  <div className="mt-3 flex flex-col gap-2 border-t border-white/10 pt-3 sm:flex-row">
                    <input
                      value={discordNameInput}
                      onChange={(e) => setDiscordNameInput(e.target.value)}
                      placeholder="ชื่อ Discord (เช่น NightUser)"
                      className="h-9 flex-1 rounded-full border border-white/15 bg-black/60 px-3.5 text-xs text-white outline-none focus:border-indigo-400"
                    />
                    <input
                      value={discordIdInput}
                      onChange={(e) => setDiscordIdInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="Discord ID (17–20 หลัก)"
                      className="h-9 flex-1 rounded-full border border-white/15 bg-black/60 px-3.5 font-mono text-xs text-white outline-none focus:border-indigo-400"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await fetch(`${API_BASE}/api/v1/discord/link`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            licenseKey: info.licenseKey,
                            discordId: discordIdInput,
                            discordUsername: discordNameInput,
                          }),
                        })
                        const d = await r.json()
                        if (d.ok) {
                          setInfo((prev) => ({ ...prev, discord: d.discord }))
                          setShowDiscordForm(false)
                          setMsg({ ok: true, text: d.message })
                        } else {
                          setMsg({ ok: false, text: d.error })
                        }
                      }}
                      className="h-9 rounded-full bg-[#5865F2] px-4 text-xs font-bold text-white hover:bg-[#4752C4]"
                    >
                      บันทึก
                    </button>
                  </div>
                )}
              </div>

              {info.status === 'bound' && (
                <div className="space-y-3 border-t border-white/10 pt-4">
                  {info.hasPin && (
                    <div className="relative">
                      <Lock size={14} className="pointer-events-none absolute left-4 top-3.5 text-slate-400" />
                      <input
                        type="password"
                        value={resetPin}
                        onChange={(e) => setResetPin(e.target.value)}
                        placeholder="กรอก Reset PIN / Order ID"
                        className="h-11 w-full rounded-full border border-white/15 bg-black/50 pl-10 pr-4 text-xs text-white outline-none focus:border-sky-400/70"
                      />
                    </div>
                  )}

                  {/* CAPTCHA Challenge (swap with Cloudflare Turnstile in production) */}
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs">
                    <span className="font-semibold text-slate-300">
                      CAPTCHA: {captchaNums[0]} + {captchaNums[1]} = ?
                    </span>
                    <input
                      value={captchaInput}
                      onChange={(e) => setCaptchaInput(e.target.value)}
                      placeholder="คำตอบ"
                      className="h-8 w-24 rounded-lg border border-white/15 bg-black/60 px-3 text-xs text-white outline-none focus:border-sky-400"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={loading || remainingMs > 0 || info.resetCount >= info.maxResets}
                    onClick={executeReset}
                    className="btn-night-capsule flex h-11 w-full items-center justify-center gap-2 rounded-full text-xs font-bold text-white disabled:opacity-40"
                  >
                    <RefreshCw size={14} /> รีเซ็ต HWID เฉพาะคีย์นี้ทันที
                  </button>
                </div>
              )}
            </div>
          )}

          {msg && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-2xl border p-3.5 text-xs ${
                msg.ok
                  ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
              }`}
            >
              {msg.ok ? <CheckCircle2 size={15} /> : <ShieldAlert size={15} />}
              {msg.text}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
