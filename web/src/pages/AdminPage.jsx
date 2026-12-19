import React, { useEffect, useState } from 'react'
import { Search, Plus, RefreshCw, Ban, CheckCircle2, History, Webhook, ArrowLeft, X, Shield, Trash2, UploadCloud } from 'lucide-react'
import { API_BASE, NightWhiteLogo } from '../components/Shared.jsx'

export default function AdminPage({ navigate }) {
  const [csrf, setCsrf] = useState('')
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [authErr, setAuthErr] = useState('')

  const [licenses, setLicenses] = useState([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [dcClientId, setDcClientId] = useState('')
  const [dcClientSecret, setDcClientSecret] = useState('')
  const defaultRedirect = `${window.location.origin}/api/v1/discord/oauth/callback`
  const [dcRedirectUri, setDcRedirectUri] = useState(defaultRedirect)
  const [dcHasSecret, setDcHasSecret] = useState(false)
  const [relVersion, setRelVersion] = useState('2.0.0')
  const [relUrl, setRelUrl] = useState('')
  const [relSha256, setRelSha256] = useState('')
  const [relChangelog, setRelChangelog] = useState('')
  const [relMandatory, setRelMandatory] = useState(false)
  const [onlineClients, setOnlineClients] = useState(0)
  const [toast, setToast] = useState('')
  const [logsModal, setLogsModal] = useState(null)

  const notify = (m) => {
    setToast(m)
    setTimeout(() => setToast(''), 3000)
  }

  const loadLicenses = async (q = search, st = statusFilter) => {
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses?q=${encodeURIComponent(q)}&status=${st}`, {
      credentials: 'include',
    })
    const data = await res.json()
    if (data.ok) setLicenses(data.licenses)
  }

  const login = async (e) => {
    e.preventDefault()
    setAuthErr('')
    try {
      const res = await fetch(`${API_BASE}/api/v1/admin/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, totpCode }),
      })
      const data = await res.json()
      if (data.ok) {
        setCsrf(data.csrfToken)
        setWebhookUrl(data.webhookUrl || '')
        if (data.discordOAuth) {
          setDcClientId(data.discordOAuth.clientId || '')
          setDcHasSecret(Boolean(data.discordOAuth.hasSecret))
          const srvUri = data.discordOAuth.redirectUri || ''
          const isCloud = !window.location.hostname.includes('127.0.0.1') && !window.location.hostname.includes('localhost')
          setDcRedirectUri(isCloud && (!srvUri || srvUri.includes('127.0.0.1')) ? defaultRedirect : (srvUri || defaultRedirect))
        }
        if (data.release) {
          setRelVersion(data.release.version || '2.0.0')
          setRelUrl(data.release.downloadUrl || '')
          setRelSha256(data.release.sha256 || '')
          setRelChangelog(data.release.changelog || '')
          setRelMandatory(Boolean(data.release.mandatory))
        }
        setOnlineClients(Number(data.onlineClients || 0))
        loadLicenses('', 'all')
      } else {
        setAuthErr(data.error)
      }
    } catch {
      setAuthErr('เชื่อมต่อ Auth Server ไม่ได้')
    }
  }

  useEffect(() => {
    if (csrf) loadLicenses(search, statusFilter)
  }, [search, statusFilter])

  const createKey = async () => {
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ tier: 'Lifetime Pro', maxResets: 3, cooldownHours: 168 }),
    })
    const data = await res.json()
    if (data.ok) {
      notify(`ออกคีย์ใหม่แล้ว: ${data.licenseKey}`)
      loadLicenses()
    }
  }

  const resetHwid = async (lic) => {
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses/${lic.id}/reset-hwid`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ reason: 'Admin bypass-cooldown reset' }),
    })
    const data = await res.json()
    if (data.ok) {
      notify(data.message)
      loadLicenses()
    }
  }

  const toggleBan = async (lic) => {
    const next = lic.rawStatus === 'banned' ? 'active' : 'banned'
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses/${lic.id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ status: next }),
    })
    const data = await res.json()
    if (data.ok) {
      notify(next === 'banned' ? `แบนคีย์ ${lic.licenseKey} แล้ว` : `ปลดแบนคีย์ ${lic.licenseKey} แล้ว`)
      loadLicenses()
    }
  }

  const bumpQuota = async (lic) => {
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses/${lic.id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ maxResets: lic.maxResets + 1 }),
    })
    if ((await res.json()).ok) {
      notify(`เพิ่มโควตารีเซ็ต ${lic.licenseKey} เป็น ${lic.maxResets + 1} ครั้ง`)
      loadLicenses()
    }
  }

  const deleteKey = async (lic) => {
    if (!window.confirm(`ยืนยันการลบคีย์ ${lic.licenseKey} ออกจากระบบถาวร?`)) return
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses/${lic.id}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-CSRF-Token': csrf },
    })
    const data = await res.json()
    if (data.ok) {
      notify(data.message)
      loadLicenses()
    }
  }

  const deleteAllUnused = async () => {
    if (!window.confirm('ยืนยันการลบคีย์ที่ยังไม่ถูกใช้งาน (unbound) ทั้งหมดออกจากระบบ?')) return
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses/unused`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-CSRF-Token': csrf },
    })
    const data = await res.json()
    if (data.ok) {
      notify(data.message)
      loadLicenses()
    }
  }

  const openLogs = async (lic) => {
    const res = await fetch(`${API_BASE}/api/v1/admin/licenses/${lic.id}/logs`, { credentials: 'include' })
    const data = await res.json()
    if (data.ok) setLogsModal({ key: lic.licenseKey, logs: data.logs })
  }

  const saveWebhook = async () => {
    const res = await fetch(`${API_BASE}/api/v1/admin/webhook`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ webhookUrl }),
    })
    if ((await res.json()).ok) notify('บันทึก Discord Webhook URL แล้ว')
  }

  const saveDiscordOAuth = async () => {
    const res = await fetch(`${API_BASE}/api/v1/admin/discord-oauth`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ clientId: dcClientId, clientSecret: dcClientSecret, redirectUri: dcRedirectUri }),
    })
    const data = await res.json()
    if (data.ok) {
      if (dcClientSecret) setDcHasSecret(true)
      setDcClientSecret('')
      notify(data.message)
    }
  }

  const publishRelease = async () => {
    const res = await fetch(`${API_BASE}/api/v1/admin/release`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        version: relVersion,
        downloadUrl: relUrl,
        sha256: relSha256,
        changelog: relChangelog,
        mandatory: relMandatory,
      }),
    })
    const data = await res.json()
    if (data.ok) {
      setOnlineClients(Number(data.pushedTo || 0))
      notify(data.message)
    } else {
      notify(data.error || 'ปล่อยอัปเดตไม่สำเร็จ')
    }
  }

  if (!csrf) {
    return (
      <div className="relative z-10 mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <div className="frosted-card rounded-[28px] p-8">
          <div className="mb-6 flex items-center justify-between">
            <NightWhiteLogo size={32} />
            <button onClick={() => navigate('/')} className="text-xs text-slate-400 hover:text-white">
              <ArrowLeft size={15} />
            </button>
          </div>
          <h1 className="text-xl font-bold text-white">Admin Control Login</h1>
          <p className="mt-1 text-xs text-slate-400">scrypt + CSRF + 2FA TOTP Protected (รหัสทดสอบ: NightOS@Admin2026)</p>

          <form onSubmit={login} className="mt-5 space-y-3.5">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="h-11 w-full rounded-full border border-white/15 bg-black/50 px-4 text-xs text-white outline-none focus:border-sky-400"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-11 w-full rounded-full border border-white/15 bg-black/50 px-4 text-xs text-white outline-none focus:border-sky-400"
            />
            <input
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="2FA TOTP Code (ถ้าเปิดใช้งาน)"
              className="h-11 w-full rounded-full border border-white/15 bg-black/50 px-4 text-xs text-white outline-none focus:border-sky-400"
            />
            <button type="submit" className="btn-night-capsule h-11 w-full rounded-full text-xs font-bold text-white">
              เข้าสู่ระบบแอดมิน
            </button>
            {authErr && <div className="text-center text-xs text-rose-300">{authErr}</div>}
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="relative z-10 mx-auto min-h-screen max-w-6xl px-6 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <NightWhiteLogo size={34} />
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={createKey} className="btn-night-capsule inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-white">
            <Plus size={14} /> ออกคีย์ใหม่
          </button>
          <button
            onClick={deleteAllUnused}
            className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30"
          >
            <Trash2 size={13} /> ลบคีย์ที่ไม่ได้ใช้ทั้งหมด
          </button>
          <button
            onClick={() => navigate('/')}
            className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
          >
            กลับหน้า Login
          </button>
        </div>
      </div>

      {/* Filters + Discord Webhook */}
      <div className="frosted-card mb-5 grid grid-cols-1 gap-4 rounded-2xl p-4 lg:grid-cols-12">
        <div className="relative lg:col-span-5">
          <Search size={14} className="pointer-events-none absolute left-3.5 top-3 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาด้วย License Key..."
            className="h-10 w-full rounded-full border border-white/15 bg-black/50 pl-9 pr-4 font-mono text-xs text-white outline-none focus:border-sky-400"
          />
        </div>
        <div className="flex gap-1.5 lg:col-span-3">
          {['all', 'bound', 'unbound', 'banned'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`flex-1 rounded-full border px-2 text-[11px] font-semibold capitalize transition ${
                statusFilter === st ? 'border-sky-400/60 bg-sky-500/20 text-sky-200' : 'border-white/10 bg-black/40 text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <div className="flex gap-2 lg:col-span-4">
          <input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="Discord Webhook URL..."
            className="h-10 flex-1 rounded-full border border-white/15 bg-black/50 px-3.5 text-xs text-white outline-none focus:border-sky-400"
          />
          <button onClick={saveWebhook} className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-semibold hover:bg-white/20">
            <Webhook size={13} /> Save
          </button>
        </div>
      </div>

      {/* Discord OAuth2 Configuration */}
      <div className="frosted-card mb-5 rounded-2xl p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-indigo-200">ตั้งค่า Discord OAuth2 (สำหรับปุ่มล็อกอิน Discord จริง)</div>
            <div className="text-[11px] text-slate-400">
              นำ Redirect URI นี้ไปใส่ใน Discord Developer Portal → OAuth2 → Redirects:{' '}
              <code className="rounded bg-black/60 px-1.5 py-0.5 font-mono text-sky-300">{dcRedirectUri}</code>
            </div>
          </div>
          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${dcClientId && dcHasSecret ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
            {dcClientId && dcHasSecret ? 'OAuth2 พร้อมใช้งาน' : 'ยังไม่ได้ใส่ Client ID / Secret'}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <input
            value={dcClientId}
            onChange={(e) => setDcClientId(e.target.value)}
            placeholder="Discord Client ID"
            className="h-9 rounded-full border border-white/15 bg-black/55 px-3.5 font-mono text-xs text-white outline-none focus:border-indigo-400 sm:col-span-4"
          />
          <input
            type="password"
            value={dcClientSecret}
            onChange={(e) => setDcClientSecret(e.target.value)}
            placeholder={dcHasSecret ? '•••••••• (บันทึกไว้แล้ว — พิมพ์ใหม่หากต้องการเปลี่ยน)' : 'Discord Client Secret'}
            className="h-9 rounded-full border border-white/15 bg-black/55 px-3.5 font-mono text-xs text-white outline-none focus:border-indigo-400 sm:col-span-5"
          />
          <button
            onClick={saveDiscordOAuth}
            className="h-9 rounded-full bg-[#5865F2] px-4 text-xs font-bold text-white shadow-[0_0_16px_rgba(88,101,242,0.4)] hover:bg-[#4752C4] sm:col-span-3"
          >
            บันทึก Discord OAuth2
          </button>
        </div>
      </div>

      {/* Real-Time Auto-Update Publisher */}
      <div className="frosted-card mb-5 rounded-2xl p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
              <UploadCloud size={15} className="text-sky-400" />
              ระบบอัปเดตโปรแกรมแบบเรียลไทม์ (Real-Time Auto-Update)
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              กรอกเวอร์ชันใหม่และลิงก์ดาวน์โหลดตรงของไฟล์ .exe (เช่น GitHub Releases) เมื่อกดปล่อยอัปเดต โปรแกรมลูกค้าทุกเครื่องที่เปิดอยู่จะเด้งอัปเดตทันที
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            เครื่องที่ออนไลน์รอรับอัปเดต: {onlineClients}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <input
            value={relVersion}
            onChange={(e) => setRelVersion(e.target.value)}
            placeholder="เวอร์ชัน เช่น 2.0.1"
            className="h-9 rounded-full border border-white/15 bg-black/55 px-3.5 font-mono text-xs text-white outline-none focus:border-sky-400 sm:col-span-2"
          />
          <input
            value={relUrl}
            onChange={(e) => setRelUrl(e.target.value)}
            placeholder="ลิงก์ดาวน์โหลดตรง (.exe) เช่น https://github.com/.../releases/download/v2.0.1/NightOS.exe"
            className="h-9 rounded-full border border-white/15 bg-black/55 px-3.5 font-mono text-xs text-white outline-none focus:border-sky-400 sm:col-span-6"
          />
          <input
            value={relSha256}
            onChange={(e) => setRelSha256(e.target.value)}
            placeholder="SHA-256 (ไม่บังคับ)"
            className="h-9 rounded-full border border-white/15 bg-black/55 px-3.5 font-mono text-xs text-white outline-none focus:border-sky-400 sm:col-span-4"
          />
          <input
            value={relChangelog}
            onChange={(e) => setRelChangelog(e.target.value)}
            placeholder="รายละเอียดการอัปเดต (Changelog)"
            className="h-9 rounded-full border border-white/15 bg-black/55 px-3.5 text-xs text-white outline-none focus:border-sky-400 sm:col-span-7"
          />
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-xs text-slate-300 sm:col-span-2">
            <input
              type="checkbox"
              checked={relMandatory}
              onChange={(e) => setRelMandatory(e.target.checked)}
              className="accent-sky-400"
            />
            บังคับอัปเดต
          </label>
          <button
            onClick={publishRelease}
            className="h-9 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 px-4 text-xs font-bold text-white shadow-[0_0_18px_rgba(56,189,248,0.4)] hover:brightness-110 sm:col-span-3"
          >
            ปล่อยอัปเดตทันที
          </button>
        </div>
      </div>

      {/* Per-Key Table */}
      <div className="frosted-card overflow-x-auto rounded-2xl p-4">
        <table className="w-full min-w-[780px] text-left text-xs">
          <thead className="border-b border-white/10 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="py-3 pl-2">License Key</th>
              <th className="py-3">สถานะ</th>
              <th className="py-3">HWID</th>
              <th className="py-3">Discord</th>
              <th className="py-3">โควตารีเซ็ต</th>
              <th className="py-3 text-right pr-2">จัดการเฉพาะคีย์</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.07]">
            {licenses.map((lic) => (
              <tr key={lic.id} className="hover:bg-white/[0.03]">
                <td className="py-3 pl-2">
                  <div className="font-mono font-bold text-white">{lic.licenseKey}</div>
                  <div className="text-[10px] text-slate-400">{lic.tier}</div>
                </td>
                <td className="py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      lic.status === 'banned'
                        ? 'bg-rose-500/20 text-rose-300'
                        : lic.status === 'bound'
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {lic.status}
                  </span>
                </td>
                <td className="py-3 font-mono text-slate-300">{lic.maskedHwid}</td>
                <td className="py-3">
                  {lic.discord ? (
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[#5865F2]/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-200">
                        {lic.discord.username}
                      </span>
                      <button
                        onClick={async () => {
                          await fetch(`${API_BASE}/api/v1/admin/licenses/${lic.id}`, {
                            method: 'PATCH',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                            body: JSON.stringify({ unlinkDiscord: true }),
                          })
                          notify(`ยกเลิกการเชื่อม Discord ของ ${lic.licenseKey} แล้ว`)
                          loadLicenses()
                        }}
                        className="text-[10px] text-slate-400 hover:text-rose-300"
                      >
                        Unlink
                      </button>
                    </div>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                <td className="py-3">
                  <span className="font-semibold text-white">
                    {lic.resetCount} / {lic.maxResets}
                  </span>
                  <button onClick={() => bumpQuota(lic)} className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-white/20">
                    +1
                  </button>
                </td>
                <td className="py-3 pr-2 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      onClick={() => resetHwid(lic)}
                      title="รีเซ็ต HWID ทันที (ข้าม Cooldown)"
                      className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1 font-semibold text-sky-200 hover:bg-sky-500/30"
                    >
                      <RefreshCw size={12} /> Reset HWID
                    </button>
                    <button
                      onClick={() => toggleBan(lic)}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 font-semibold ${
                        lic.rawStatus === 'banned'
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                          : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                      }`}
                    >
                      {lic.rawStatus === 'banned' ? <CheckCircle2 size={12} /> : <Ban size={12} />}
                      {lic.rawStatus === 'banned' ? 'ปลดแบน' : 'แบน'}
                    </button>
                    <button
                      onClick={() => openLogs(lic)}
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-1 text-slate-300 hover:text-white"
                    >
                      <History size={12} /> Logs
                    </button>
                    <button
                      onClick={() => deleteKey(lic)}
                      title="ลบคีย์นี้ออกจากระบบถาวร"
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      <Trash2 size={12} /> ลบ
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Per-Key Reset History Modal */}
      {logsModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="frosted-card w-full max-w-lg rounded-3xl p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-white">
                <Shield size={16} className="text-sky-400" /> ประวัติรีเซ็ตคีย์ {logsModal.key}
              </div>
              <button onClick={() => setLogsModal(null)} className="text-slate-400 hover:text-white">
                <X size={16} />
              </button>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
              {logsModal.logs.length === 0 && <div className="py-6 text-center text-slate-400">ยังไม่มีประวัติการรีเซ็ต</div>}
              {logsModal.logs.map((l) => (
                <div key={l.id} className="rounded-xl border border-white/10 bg-black/50 p-3">
                  <div className="flex justify-between font-semibold text-white">
                    <span>
                      {l.actor_type === 'admin' ? `Admin (${l.actor_id})` : 'Customer Self-Reset'}
                    </span>
                    <span className="text-[10px] text-slate-400">{new Date(l.created_at).toLocaleString()}</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-300">
                    Old HWID: {l.maskedOldHwid} • IP: {l.ip_address}
                  </div>
                  {l.reason && <div className="mt-0.5 text-[11px] text-slate-400">เหตุผล: {l.reason}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 rounded-full border border-sky-400/40 bg-black/90 px-4 py-2 text-xs font-semibold text-sky-200 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
