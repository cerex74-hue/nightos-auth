import http from 'http'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { loadStore, saveStore } from './store.js'
import {
  ED25519_PUBLIC_PEM,
  signSessionToken,
  verifySessionToken,
  encryptEnvelope,
  decryptEnvelope,
  verifyPassword,
  hashPassword,
  maskHwid,
  generateLicenseKey,
  verifyTotp,
} from './crypto.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_DIST_DIR = path.join(__dirname, '..', 'web', 'dist')
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1')
const PORT = Number(process.env.PORT || 8788)
const WEB_PORT = process.env.PORT ? 0 : Number(process.env.WEB_PORT || 5175)
const DEV_ALLOW_PLAIN = process.env.DEV_ALLOW_PLAIN !== '0'

process.on('uncaughtException', (err) => console.error('[NightOS Auth] Uncaught:', err?.message || err))
process.on('unhandledRejection', (err) => console.error('[NightOS Auth] Unhandled:', err?.message || err))

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
}

function serveWebSpa(pathname, res) {
  if (!fs.existsSync(WEB_DIST_DIR)) return false
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '')
  let filePath = path.join(WEB_DIST_DIR, safePath === '/' || safePath === '\\' ? 'index.html' : safePath)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(WEB_DIST_DIR, 'index.html')
  }
  if (!fs.existsSync(filePath)) return false
  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' })
  fs.createReadStream(filePath).pipe(res)
  return true
}
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || ''
const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || ''
const DISCORD_REDIRECT_URI = process.env.DISCORD_REDIRECT_URI || `http://127.0.0.1:${PORT}/api/v1/discord/oauth/callback`
const WEB_PORTAL_URL = process.env.WEB_PORTAL_URL || 'http://127.0.0.1:5175'
const oauthStates = new Map() // state -> { licenseKey, exp }

// In-memory replay nonce cache & IP rate limiter (use Redis in multi-node production)
const usedNonces = new Map()
const rateBuckets = new Map()
const adminSessions = new Map() // sid -> { adminId, username, csrfToken, exp }
const updateSubscribers = new Set() // live SSE res clients

function getReleaseInfo(db) {
  const r = db?.release || {}
  return {
    version: String(r.version || process.env.LATEST_VERSION || '2.0.0').trim(),
    downloadUrl: String(r.downloadUrl || process.env.LATEST_DOWNLOAD_URL || '').trim(),
    sha256: String(r.sha256 || process.env.LATEST_SHA256 || '').trim().toLowerCase(),
    changelog: String(r.changelog || process.env.LATEST_CHANGELOG || '').trim(),
    mandatory: Boolean(r.mandatory),
    publishedAt: r.publishedAt || new Date().toISOString(),
  }
}

function broadcastRelease(release) {
  const payload = `event: release\ndata: ${JSON.stringify(release)}\n\n`
  for (const client of updateSubscribers) {
    try {
      client.write(payload)
    } catch {
      updateSubscribers.delete(client)
    }
  }
}

setInterval(() => {
  for (const client of updateSubscribers) {
    try {
      client.write(': ping\n\n')
    } catch {
      updateSubscribers.delete(client)
    }
  }
}, 25000).unref()

function checkRateLimit(key, maxReqs, windowMs) {
  const now = Date.now()
  let b = rateBuckets.get(key)
  if (!b || now > b.resetAt) b = { count: 0, resetAt: now + windowMs }
  b.count++
  rateBuckets.set(key, b)
  return b.count <= maxReqs
}

function checkReplay(timestamp, nonce) {
  if (!timestamp || !nonce || String(nonce).length < 16) return false
  const now = Date.now()
  if (Math.abs(now - Number(timestamp)) > 60_000) return false
  if (usedNonces.has(nonce)) return false
  usedNonces.set(nonce, now + 120_000)
  if (usedNonces.size > 5000) {
    for (const [k, exp] of usedNonces) if (now > exp) usedNonces.delete(k)
  }
  return true
}

function getIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1').split(',')[0].trim()
}

function parseCookies(req) {
  const out = {}
  String(req.headers.cookie || '')
    .split(';')
    .forEach((p) => {
      const i = p.indexOf('=')
      if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim())
    })
  return out
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (c) => {
      raw += c
      if (raw.length > 512_000) reject(new Error('Payload too large'))
    })
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        reject(new Error('Invalid JSON'))
      }
    })
  })
}

function send(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj)
  const reqOrigin = res._reqOrigin
  const allowOrigin = reqOrigin && reqOrigin !== 'null' ? reqOrigin : (process.env.CORS_ORIGIN || '*')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': allowOrigin,
    ...(allowOrigin !== '*' ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
    'Access-Control-Allow-Headers': 'Content-Type, X-CSRF-Token, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Private-Network': 'true',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

function computeLicenseState(lic) {
  const now = Date.now()
  const isExpired = lic.expires_at && now > new Date(lic.expires_at).getTime()
  const effectiveStatus = lic.status === 'banned' ? 'banned' : isExpired ? 'expired' : lic.hwid_hash ? 'bound' : 'unbound'
  let nextResetAt = null
  let cooldownRemainingMs = 0
  if (lic.last_reset_at) {
    const next = new Date(lic.last_reset_at).getTime() + lic.cooldown_hours * 3600_000
    if (next > now) {
      nextResetAt = new Date(next).toISOString()
      cooldownRemainingMs = next - now
    }
  }
  return { effectiveStatus, nextResetAt, cooldownRemainingMs }
}

async function notifyDiscord(webhookUrl, { licenseKey, oldHwid, actorType, actorId, ip, reason, resetCount, maxResets, discordId }) {
  if (!webhookUrl) return
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: discordId ? `Linked Discord: <@${discordId}>` : undefined,
        embeds: [
          {
            title: 'NightOS HWID Reset Alert',
            color: actorType === 'admin' ? 0x38bdf8 : 0xe11d48,
            fields: [
              { name: 'License Key', value: `\`${licenseKey}\``, inline: true },
              { name: 'Actor', value: `${actorType} (${actorId})`, inline: true },
              { name: 'Reset Quota', value: `${resetCount} / ${maxResets}`, inline: true },
              { name: 'Old HWID', value: `\`${maskHwid(oldHwid)}\``, inline: true },
              { name: 'IP Address', value: `\`${ip}\``, inline: true },
              { name: 'Reason', value: reason || 'Self-service reset', inline: false },
            ],
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    })
  } catch {}
}

function requireAdmin(req, res, requireCsrf = true) {
  const cookies = parseCookies(req)
  const sess = adminSessions.get(cookies.nightos_admin_sid)
  if (!sess || Date.now() > sess.exp) {
    send(res, 401, { ok: false, error: 'กรุณาเข้าสู่ระบบแอดมิน' })
    return null
  }
  if (requireCsrf && req.headers['x-csrf-token'] !== sess.csrfToken) {
    send(res, 403, { ok: false, error: 'Invalid CSRF token' })
    return null
  }
  return sess
}

function getPublicOrigin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '')
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim()
  if (host) {
    const isLocal = host.startsWith('127.0.0.1') || host.startsWith('localhost')
    const proto = String(req?.headers?.['x-forwarded-proto'] || (isLocal ? 'http' : 'https')).split(',')[0].trim()
    return `${proto}://${host}`
  }
  return `http://127.0.0.1:${PORT}`
}

function getDiscordConfig(db, req) {
  const s = db?.settings || {}
  const origin = req ? getPublicOrigin(req) : ''
  const isCloudHost = origin && !origin.includes('127.0.0.1') && !origin.includes('localhost')
  const savedUri = String(s.discord_redirect_uri || '').trim()
  const envUri = String(process.env.DISCORD_REDIRECT_URI || '').trim()
  let redirectUri = envUri || savedUri || DISCORD_REDIRECT_URI
  if (isCloudHost && (!envUri && (!savedUri || savedUri.includes('127.0.0.1') || savedUri.includes('localhost')))) {
    redirectUri = `${origin}/api/v1/discord/oauth/callback`
  }
  return {
    clientId: String(s.discord_client_id || DISCORD_CLIENT_ID || '').trim(),
    clientSecret: String(s.discord_client_secret || DISCORD_CLIENT_SECRET || '').trim(),
    redirectUri,
  }
}

function getPortalUrl(req) {
  if (process.env.WEB_PORTAL_URL) return process.env.WEB_PORTAL_URL.replace(/\/+$/, '')
  const origin = req ? getPublicOrigin(req) : ''
  if (origin && !origin.includes('127.0.0.1') && !origin.includes('localhost')) return origin
  return WEB_PORTAL_URL
}

const server = http.createServer(async (req, res) => {
  res._reqOrigin = req.headers.origin || ''
  if (req.method === 'OPTIONS') {
    send(res, 204, {})
    return
  }

  const url = new URL(req.url, `http://${req.headers.host}`)
  const pathname = url.pathname
  const ip = getIp(req)

  try {
    // 1. Public Key for Ed25519 client verification
    if (req.method === 'GET' && pathname === '/api/v1/public-key') {
      return send(res, 200, { ok: true, publicKeyPem: ED25519_PUBLIC_PEM })
    }

    // 2. Desktop Client Activate / Login (1 Key = 1 HWID, AES-256-GCM + Replay Protection + Ed25519 Token)
    if (req.method === 'POST' && pathname === '/api/v1/auth/activate') {
      if (!checkRateLimit(`act:${ip}`, 15, 60_000)) return send(res, 429, { ok: false, error: 'Too many requests' })
      const rawBody = await readJson(req)
      const isEncrypted = Boolean(rawBody.iv && rawBody.tag && rawBody.data)
      if (!isEncrypted && !DEV_ALLOW_PLAIN) return send(res, 400, { ok: false, error: 'Encrypted envelope required' })

      const body = isEncrypted ? decryptEnvelope(rawBody) : rawBody
      if (isEncrypted && !checkReplay(body.timestamp, body.nonce)) {
        return send(res, 403, { ok: false, error: 'Replay or expired timestamp rejected' })
      }

      const key = String(body.licenseKey || '').trim().toUpperCase()
      const hwid = String(body.hwidHash || '').trim().toLowerCase()
      if (!/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/.test(key) || !/^[a-f0-9]{64}$/.test(hwid)) {
        return send(res, 400, { ok: false, error: 'รูปแบบ License Key หรือ HWID ไม่ถูกต้อง' })
      }

      const db = loadStore()
      const lic = db.licenses.find((l) => l.license_key === key)
      if (!lic) return send(res, 404, { ok: false, error: 'ไม่พบ License Key นี้ในระบบ' })
      if (lic.status === 'banned') return send(res, 403, { ok: false, error: 'คีย์นี้ถูกระงับการใช้งาน' })
      if (lic.expires_at && Date.now() > new Date(lic.expires_at).getTime()) {
        return send(res, 403, { ok: false, error: 'คีย์นี้หมดอายุแล้ว' })
      }

      // Bind HWID on first activation; reject mismatch
      if (!lic.hwid_hash) {
        lic.hwid_hash = hwid
        lic.hwid_bound_at = new Date().toISOString()
      } else if (lic.hwid_hash !== hwid) {
        return send(res, 403, {
          ok: false,
          code: 'HWID_MISMATCH',
          error: 'คีย์นี้ถูกผูกไว้กับเครื่องอื่นแล้ว กรุณารีเซ็ต HWID ผ่านเว็บ',
        })
      }

      // Create tracked active session (so web HWID reset immediately kicks old device)
      const jti = crypto.randomUUID()
      const exp = Date.now() + 24 * 3600_000
      db.active_sessions.push({
        id: crypto.randomUUID(),
        license_id: lic.id,
        token_jti: jti,
        hwid_hash: hwid,
        ip_address: ip,
        revoked: false,
        expires_at: new Date(exp).toISOString(),
        created_at: new Date().toISOString(),
      })
      saveStore(db)

      const sessionToken = signSessionToken({ jti, sub: lic.id, key: lic.license_key, hwid, tier: lic.tier, iat: Date.now(), exp })
      // Server-delivered sensitive config/logic only after auth passes
      const serverConfig = {
        tier: lic.tier,
        heartbeatIntervalSec: 30,
        features: { fpsBooster: true, fiveMQos: true, advancedTcpQos: true, mouse1to1: true },
        tuningProfile: { dscpValue: 46, tcpAutotuningLevel: 3, timerResolutionUs: 500 },
      }

      const responseObj = {
        ok: true,
        sessionToken,
        serverConfig,
        discord: lic.discord_id
          ? { id: lic.discord_id, username: lic.discord_username, avatar: lic.discord_avatar || '' }
          : null,
        expiresAt: new Date(exp).toISOString(),
      }
      return send(res, 200, isEncrypted ? encryptEnvelope(responseObj) : responseObj)
    }

    // 3. Session Heartbeat (kicks out old machine immediately after HWID reset)
    if (req.method === 'POST' && pathname === '/api/v1/auth/heartbeat') {
      const body = await readJson(req)
      const payload = verifySessionToken(body.sessionToken)
      if (!payload) return send(res, 401, { ok: false, revoked: true, error: 'Invalid or expired token' })
      const db = loadStore()
      const sess = db.active_sessions.find((s) => s.token_jti === payload.jti && !s.revoked)
      const lic = db.licenses.find((l) => l.id === payload.sub && l.status === 'active')
      if (!sess || !lic || lic.hwid_hash !== payload.hwid) {
        return send(res, 401, { ok: false, revoked: true, error: 'Session revoked (HWID reset or banned)' })
      }
      return send(res, 200, {
        ok: true,
        revoked: false,
        serverTime: Date.now(),
        discord: lic.discord_id
          ? { id: lic.discord_id, username: lic.discord_username, avatar: lic.discord_avatar || '' }
          : null,
      })
    }

    // 4. Customer Portal: Lookup single key status (/reset)
    if (req.method === 'POST' && pathname === '/api/v1/reset/lookup') {
      if (!checkRateLimit(`lookup:${ip}`, 20, 60_000)) return send(res, 429, { ok: false, error: 'ยิงคำขอถี่เกินไป กรุณารอสักครู่' })
      const body = await readJson(req)
      const key = String(body.licenseKey || '').trim().toUpperCase()
      const db = loadStore()
      const lic = db.licenses.find((l) => l.license_key === key)
      if (!lic) return send(res, 404, { ok: false, error: 'ไม่พบ License Key นี้ในระบบ' })

      const st = computeLicenseState(lic)
      return send(res, 200, {
        ok: true,
        license: {
          licenseKey: lic.license_key,
          tier: lic.tier,
          status: st.effectiveStatus,
          maskedHwid: maskHwid(lic.hwid_hash),
          hasPin: Boolean(lic.reset_pin_hash),
          resetCount: lic.reset_count,
          maxResets: lic.max_resets,
          cooldownHours: lic.cooldown_hours,
          nextResetAt: st.nextResetAt,
          cooldownRemainingMs: st.cooldownRemainingMs,
          expiresAt: lic.expires_at,
          discord: lic.discord_id
            ? { id: lic.discord_id, username: lic.discord_username, avatar: lic.discord_avatar || '' }
            : null,
          oauthConfigured: Boolean(getDiscordConfig(db).clientId && getDiscordConfig(db).clientSecret),
        },
      })
    }

    // 5. Customer Portal: Execute per-key HWID reset (/reset)
    if (req.method === 'POST' && pathname === '/api/v1/reset/execute') {
      if (!checkRateLimit(`reset:${ip}`, 5, 300_000)) return send(res, 429, { ok: false, error: 'จำกัดความถี่การรีเซ็ตต่อ IP (ลองใหม่ใน 5 นาที)' })
      const body = await readJson(req)
      if (!body.captchaVerified) return send(res, 400, { ok: false, error: 'กรุณายืนยัน CAPTCHA ก่อนดำเนินการ' })

      const key = String(body.licenseKey || '').trim().toUpperCase()
      const db = loadStore()
      const lic = db.licenses.find((l) => l.license_key === key)
      if (!lic) return send(res, 404, { ok: false, error: 'ไม่พบ License Key นี้' })

      const st = computeLicenseState(lic)
      if (st.effectiveStatus === 'banned') return send(res, 403, { ok: false, error: 'คีย์นี้ถูกแบน ไม่สามารถรีเซ็ตได้' })
      if (st.effectiveStatus === 'expired') return send(res, 403, { ok: false, error: 'คีย์นี้หมดอายุแล้ว' })
      if (!lic.hwid_hash) return send(res, 400, { ok: false, error: 'คีย์นี้ยังไม่ได้ผูกเครื่อง (ว่างอยู่แล้ว)' })
      if (lic.reset_pin_hash && !verifyPassword(String(body.resetPin || ''), lic.reset_pin_hash)) {
        return send(res, 403, { ok: false, error: 'Reset PIN / Order ID ไม่ถูกต้อง' })
      }
      if (lic.reset_count >= lic.max_resets) {
        return send(res, 403, { ok: false, error: `ใช้โควตารีเซ็ตครบแล้ว (${lic.reset_count}/${lic.max_resets})` })
      }
      if (st.cooldownRemainingMs > 0) {
        return send(res, 429, { ok: false, error: 'คีย์นี้ยังอยู่ในช่วง Cooldown', nextResetAt: st.nextResetAt })
      }

      const oldHwid = lic.hwid_hash
      lic.hwid_hash = null
      lic.hwid_bound_at = null
      lic.reset_count += 1
      lic.last_reset_at = new Date().toISOString()

      // Immediately revoke active sessions for ONLY this key
      db.active_sessions.forEach((s) => {
        if (s.license_id === lic.id && !s.revoked) {
          s.revoked = true
          s.revoked_reason = 'customer_hwid_reset'
        }
      })

      const logEntry = {
        id: (db.hwid_reset_logs[0]?.id || 0) + 1,
        license_id: lic.id,
        license_key: lic.license_key,
        old_hwid_hash: oldHwid,
        actor_type: 'customer',
        actor_id: 'self',
        ip_address: ip,
        bypassed_cooldown: false,
        reason: String(body.reason || 'Customer self-reset').slice(0, 120),
        created_at: new Date().toISOString(),
      }
      db.hwid_reset_logs.unshift(logEntry)
      saveStore(db)

      notifyDiscord(db.settings?.discord_webhook_url, {
        licenseKey: lic.license_key,
        oldHwid,
        actorType: 'customer',
        actorId: 'self',
        ip,
        reason: logEntry.reason,
        resetCount: lic.reset_count,
        maxResets: lic.max_resets,
        discordId: lic.discord_id,
      })

      return send(res, 200, { ok: true, message: 'รีเซ็ต HWID สำเร็จ และตัดการเชื่อมต่อเครื่องเดิมทันที' })
    }

    // 6. Admin Login (scrypt + optional TOTP 2FA + HttpOnly cookie + CSRF token)
    if (req.method === 'POST' && pathname === '/api/v1/admin/login') {
      if (!checkRateLimit(`adm:${ip}`, 10, 300_000)) return send(res, 429, { ok: false, error: 'Too many login attempts' })
      const body = await readJson(req)
      const db = loadStore()
      const admin = db.admin_users.find((a) => a.username === String(body.username || '').trim())
      if (!admin || !verifyPassword(String(body.password || ''), admin.password_hash)) {
        return send(res, 401, { ok: false, error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' })
      }
      if (admin.totp_enabled && !verifyTotp(admin.totp_secret, body.totpCode)) {
        return send(res, 401, { ok: false, error: 'รหัส 2FA (TOTP) ไม่ถูกต้อง' })
      }
      const sid = crypto.randomBytes(32).toString('hex')
      const csrfToken = crypto.randomBytes(24).toString('hex')
      adminSessions.set(sid, { adminId: admin.id, username: admin.username, csrfToken, exp: Date.now() + 8 * 3600_000 })
      const dc = getDiscordConfig(db, req)
      return send(
        res,
        200,
        {
          ok: true,
          username: admin.username,
          csrfToken,
          webhookUrl: db.settings?.discord_webhook_url || '',
          discordOAuth: { clientId: dc.clientId, hasSecret: Boolean(dc.clientSecret), redirectUri: dc.redirectUri },
          release: getReleaseInfo(db),
          onlineClients: updateSubscribers.size,
        },
        { 'Set-Cookie': `nightos_admin_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800` },
      )
    }

    // 7. Admin: List / Search Licenses
    if (req.method === 'GET' && pathname === '/api/v1/admin/licenses') {
      const sess = requireAdmin(req, res, false)
      if (!sess) return
      const q = (url.searchParams.get('q') || '').trim().toUpperCase()
      const statusFilter = url.searchParams.get('status') || 'all'
      const db = loadStore()
      const items = db.licenses
        .map((lic) => {
          const st = computeLicenseState(lic)
          return {
            id: lic.id,
            licenseKey: lic.license_key,
            tier: lic.tier,
            status: st.effectiveStatus,
            rawStatus: lic.status,
            maskedHwid: maskHwid(lic.hwid_hash),
            hwidBound: Boolean(lic.hwid_hash),
            resetCount: lic.reset_count,
            maxResets: lic.max_resets,
            cooldownHours: lic.cooldown_hours,
            nextResetAt: st.nextResetAt,
            expiresAt: lic.expires_at,
            discord: lic.discord_id ? { id: lic.discord_id, username: lic.discord_username } : null,
            notes: lic.notes,
          }
        })
        .filter((x) => (!q || x.licenseKey.includes(q)) && (statusFilter === 'all' || x.status === statusFilter))
      return send(res, 200, { ok: true, licenses: items })
    }

    // 8. Admin: Create new key
    if (req.method === 'POST' && pathname === '/api/v1/admin/licenses') {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const body = await readJson(req)
      const db = loadStore()
      const newLic = {
        id: crypto.randomUUID(),
        license_key: generateLicenseKey(),
        reset_pin_hash: body.resetPin ? hashPassword(String(body.resetPin)) : null,
        status: 'active',
        tier: String(body.tier || 'Lifetime Pro'),
        hwid_hash: null,
        hwid_bound_at: null,
        expires_at: body.days ? new Date(Date.now() + Number(body.days) * 86400_000).toISOString() : null,
        reset_count: 0,
        max_resets: Number(body.maxResets || 3),
        cooldown_hours: Number(body.cooldownHours || 168),
        last_reset_at: null,
        notes: String(body.notes || ''),
        created_at: new Date().toISOString(),
      }
      db.licenses.unshift(newLic)
      saveStore(db)
      return send(res, 201, { ok: true, licenseKey: newLic.license_key, id: newLic.id })
    }

    // 9. Admin: Instant per-key HWID reset (bypass cooldown)
    const resetMatch = pathname.match(/^\/api\/v1\/admin\/licenses\/([^/]+)\/reset-hwid$/)
    if (req.method === 'POST' && resetMatch) {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const body = await readJson(req)
      const db = loadStore()
      const lic = db.licenses.find((l) => l.id === resetMatch[1])
      if (!lic) return send(res, 404, { ok: false, error: 'License not found' })

      const oldHwid = lic.hwid_hash
      lic.hwid_hash = null
      lic.hwid_bound_at = null
      lic.reset_count += 1
      lic.last_reset_at = new Date().toISOString()
      db.active_sessions.forEach((s) => {
        if (s.license_id === lic.id && !s.revoked) {
          s.revoked = true
          s.revoked_reason = 'admin_hwid_reset'
        }
      })

      db.hwid_reset_logs.unshift({
        id: (db.hwid_reset_logs[0]?.id || 0) + 1,
        license_id: lic.id,
        license_key: lic.license_key,
        old_hwid_hash: oldHwid,
        actor_type: 'admin',
        actor_id: sess.username,
        ip_address: ip,
        bypassed_cooldown: true,
        reason: String(body.reason || 'Admin instant reset'),
        created_at: new Date().toISOString(),
      })
      saveStore(db)

      notifyDiscord(db.settings?.discord_webhook_url, {
        licenseKey: lic.license_key,
        oldHwid,
        actorType: 'admin',
        actorId: sess.username,
        ip,
        reason: body.reason || 'Admin instant reset',
        resetCount: lic.reset_count,
        maxResets: lic.max_resets,
      })

      return send(res, 200, { ok: true, message: `รีเซ็ต HWID คีย์ ${lic.license_key} ทันทีแล้ว` })
    }

    // 10. Admin: Update single key (ban/unban, maxResets, cooldownHours, expiresAt)
    const patchMatch = pathname.match(/^\/api\/v1\/admin\/licenses\/([^/]+)$/)
    if (req.method === 'PATCH' && patchMatch) {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const body = await readJson(req)
      const db = loadStore()
      const lic = db.licenses.find((l) => l.id === patchMatch[1])
      if (!lic) return send(res, 404, { ok: false, error: 'License not found' })

      if (body.status && ['active', 'banned'].includes(body.status)) {
        lic.status = body.status
        if (body.status === 'banned') {
          db.active_sessions.forEach((s) => {
            if (s.license_id === lic.id) {
              s.revoked = true
              s.revoked_reason = 'admin_ban'
            }
          })
        }
      }
      if (body.maxResets !== undefined) lic.max_resets = Math.max(0, Number(body.maxResets))
      if (body.cooldownHours !== undefined) lic.cooldown_hours = Math.max(0, Number(body.cooldownHours))
      if (body.expiresAt !== undefined) lic.expires_at = body.expiresAt || null
      if (body.unlinkDiscord) {
        lic.discord_id = null
        lic.discord_username = null
        lic.discord_avatar = null
        lic.discord_linked_at = null
      }
      saveStore(db)
      return send(res, 200, { ok: true, message: 'อัปเดตคีย์เรียบร้อย' })
    }

    // 10b. Admin: Bulk-delete all unused (unbound) keys
    if (req.method === 'DELETE' && pathname === '/api/v1/admin/licenses/unused') {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const db = loadStore()
      const unusedIds = new Set(db.licenses.filter((l) => !l.hwid_hash && l.status !== 'banned').map((l) => l.id))
      if (unusedIds.size === 0) return send(res, 200, { ok: true, deleted: 0, message: 'ไม่มีคีย์ที่ยังไม่ถูกใช้งานให้ลบ' })
      db.licenses = db.licenses.filter((l) => !unusedIds.has(l.id))
      db.active_sessions = db.active_sessions.filter((s) => !unusedIds.has(s.license_id))
      db.hwid_reset_logs = db.hwid_reset_logs.filter((g) => !unusedIds.has(g.license_id))
      saveStore(db)
      return send(res, 200, { ok: true, deleted: unusedIds.size, message: `ลบคีย์ที่ยังไม่ใช้งานทั้งหมด ${unusedIds.size} คีย์เรียบร้อย` })
    }

    // 10c. Admin: Delete a single license key
    if (req.method === 'DELETE' && patchMatch) {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const db = loadStore()
      const idx = db.licenses.findIndex((l) => l.id === patchMatch[1])
      if (idx === -1) return send(res, 404, { ok: false, error: 'License not found' })
      const [removed] = db.licenses.splice(idx, 1)
      db.active_sessions = db.active_sessions.filter((s) => s.license_id !== removed.id)
      db.hwid_reset_logs = db.hwid_reset_logs.filter((g) => g.license_id !== removed.id)
      saveStore(db)
      return send(res, 200, { ok: true, message: `ลบคีย์ ${removed.license_key} ออกจากระบบแล้ว` })
    }

    // 11. Admin: Per-key HWID reset logs
    const logsMatch = pathname.match(/^\/api\/v1\/admin\/licenses\/([^/]+)\/logs$/)
    if (req.method === 'GET' && logsMatch) {
      const sess = requireAdmin(req, res, false)
      if (!sess) return
      const db = loadStore()
      const logs = db.hwid_reset_logs
        .filter((l) => l.license_id === logsMatch[1])
        .map((l) => ({ ...l, maskedOldHwid: maskHwid(l.old_hwid_hash) }))
      return send(res, 200, { ok: true, logs })
    }

    // 12. Admin: Save Discord Webhook URL
    if (req.method === 'PATCH' && pathname === '/api/v1/admin/webhook') {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const body = await readJson(req)
      const db = loadStore()
      db.settings = db.settings || {}
      db.settings.discord_webhook_url = String(body.webhookUrl || '').trim()
      saveStore(db)
      return send(res, 200, { ok: true, message: 'บันทึก Discord Webhook แล้ว' })
    }

    // 12b. Admin: Save Discord OAuth2 Client ID & Secret
    if (req.method === 'PATCH' && pathname === '/api/v1/admin/discord-oauth') {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const body = await readJson(req)
      const db = loadStore()
      db.settings = db.settings || {}
      if (body.clientId !== undefined) db.settings.discord_client_id = String(body.clientId).trim()
      if (body.clientSecret !== undefined && String(body.clientSecret).trim() !== '') {
        db.settings.discord_client_secret = String(body.clientSecret).trim()
      }
      if (body.redirectUri !== undefined && String(body.redirectUri).trim() !== '') {
        db.settings.discord_redirect_uri = String(body.redirectUri).trim()
      }
      saveStore(db)
      return send(res, 200, { ok: true, message: 'บันทึกการตั้งค่า Discord OAuth2 เรียบร้อย พร้อมล็อกอิน Discord จริงแล้ว' })
    }

    // 12c. Real-Time Auto-Update: Latest Release Metadata
    if (req.method === 'GET' && pathname === '/api/v1/updates/latest') {
      const db = loadStore()
      return send(res, 200, { ok: true, release: getReleaseInfo(db), onlineClients: updateSubscribers.size })
    }

    // 12d. Real-Time Auto-Update: SSE Live Push Stream
    if (req.method === 'GET' && pathname === '/api/v1/updates/stream') {
      const db = loadStore()
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      res.write(`event: release\ndata: ${JSON.stringify(getReleaseInfo(db))}\n\n`)
      updateSubscribers.add(res)
      req.on('close', () => {
        updateSubscribers.delete(res)
      })
      return
    }

    // 12e. Admin: Publish & Push Real-Time Update to all connected NightOS apps
    if (req.method === 'PATCH' && pathname === '/api/v1/admin/release') {
      const sess = requireAdmin(req, res, true)
      if (!sess) return
      const body = await readJson(req)
      const version = String(body.version || '').trim().replace(/^v/i, '')
      const downloadUrl = String(body.downloadUrl || '').trim()
      if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$/.test(version)) {
        return send(res, 400, { ok: false, error: 'รูปแบบเวอร์ชันไม่ถูกต้อง (ตัวอย่าง: 2.0.1)' })
      }
      if (downloadUrl && !/^https?:\/\//i.test(downloadUrl)) {
        return send(res, 400, { ok: false, error: 'Download URL ต้องขึ้นต้นด้วย https:// หรือ http://' })
      }
      const db = loadStore()
      db.release = {
        version,
        downloadUrl,
        sha256: String(body.sha256 || '').trim().toLowerCase(),
        changelog: String(body.changelog || '').trim(),
        mandatory: Boolean(body.mandatory),
        publishedAt: new Date().toISOString(),
      }
      saveStore(db)
      broadcastRelease(db.release)
      return send(res, 200, {
        ok: true,
        release: db.release,
        pushedTo: updateSubscribers.size,
        message: `ปล่อยอัปเดต v${version} แบบเรียลไทม์แล้ว (ส่งแจ้งเตือนทันทีไปยัง ${updateSubscribers.size} เครื่องที่เปิดอยู่)`,
      })
    }

    // 13. Discord OAuth2 Start (Redirects to official Discord login)
    if (req.method === 'GET' && pathname === '/api/v1/discord/oauth/start') {
      const key = String(url.searchParams.get('licenseKey') || '').trim().toUpperCase()
      if (!key) return send(res, 400, { ok: false, error: 'Missing licenseKey' })
      const db = loadStore()
      const dc = getDiscordConfig(db, req)
      const portalBase = getPortalUrl(req)
      if (!dc.clientId || !dc.clientSecret) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>NightOS Discord OAuth Setup</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#070A12;color:#f1f5f9;font-family:system-ui,sans-serif;padding:24px;">
<div style="max-width:520px;background:#111726;border:1px solid rgba(255,255,255,.14);border-radius:20px;padding:28px;box-shadow:0 20px 60px rgba(0,0,0,.7);">
<h2 style="margin:0 0 8px;color:#818cf8;">ยังไม่ได้ใส่ Discord OAuth2 Client ID / Secret</h2>
<p style="font-size:13px;color:#94a3b8;line-height:1.6;">เพื่อให้ลูกค้ากดล็อกอิน Discord จริงได้ กรุณาเข้าไปตั้งค่า 2 ช่องนี้ในหน้า Admin:</p>
<ol style="font-size:13px;color:#cbd5e1;line-height:1.8;padding-left:20px;">
<li>เปิด <a href="https://discord.com/developers/applications" target="_blank" style="color:#38bdf8;">Discord Developer Portal</a> → สร้าง App → ไปที่ <b>OAuth2</b></li>
<li>คัดลอก <b>Client ID</b> และ <b>Client Secret</b></li>
<li>เพิ่ม Redirect URI นี้ใน Discord Portal:<br><code style="display:inline-block;margin-top:4px;padding:4px 8px;background:#05080f;border-radius:6px;color:#38bdf8;">${dc.redirectUri}</code></li>
<li>นำไปวางและกด Save ที่หน้า <a href="${portalBase}/admin" style="color:#38bdf8;">Admin Panel (${portalBase}/admin)</a></li>
</ol>
</div></body></html>`)
      }
      const state = crypto.randomBytes(20).toString('hex')
      oauthStates.set(state, { licenseKey: key, exp: Date.now() + 600_000 })
      const authUrl =
        `https://discord.com/api/oauth2/authorize?client_id=${encodeURIComponent(dc.clientId)}` +
        `&redirect_uri=${encodeURIComponent(dc.redirectUri)}` +
        `&response_type=code&scope=identify&state=${state}`
      res.writeHead(302, { Location: authUrl })
      return res.end()
    }

    // 14. Discord OAuth2 Callback (Exchanges code & binds Discord account to License Key)
    if (req.method === 'GET' && pathname === '/api/v1/discord/oauth/callback') {
      const portalBase = getPortalUrl(req)
      const code = url.searchParams.get('code')
      const state = url.searchParams.get('state')
      const st = oauthStates.get(state)
      oauthStates.delete(state)
      if (!code || !st || Date.now() > st.exp) {
        res.writeHead(302, { Location: `${portalBase}/reset?discord=invalid_state` })
        return res.end()
      }
      const db = loadStore()
      const dc = getDiscordConfig(db, req)
      const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: dc.clientId,
          client_secret: dc.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: dc.redirectUri,
        }),
      })
      const tokenData = await tokenRes.json()
      if (!tokenData.access_token) {
        res.writeHead(302, { Location: `${portalBase}/reset?discord=token_failed` })
        return res.end()
      }
      const userRes = await fetch('https://discord.com/api/users/@me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      })
      const user = await userRes.json()
      const lic = db.licenses.find((l) => l.license_key === st.licenseKey)
      if (lic && user.id) {
        lic.discord_id = String(user.id)
        lic.discord_username = user.global_name || user.username
        lic.discord_avatar = user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png` : ''
        lic.discord_linked_at = new Date().toISOString()
        saveStore(db)
      }
      res.writeHead(302, { Location: `${portalBase}/reset?discord=linked&key=${encodeURIComponent(st.licenseKey)}` })
      return res.end()
    }

    // 15. Direct Discord Link (for local testing or Discord Bot / Desktop linking)
    if (req.method === 'POST' && pathname === '/api/v1/discord/link') {
      if (!checkRateLimit(`dlink:${ip}`, 15, 60_000)) return send(res, 429, { ok: false, error: 'Too many requests' })
      const body = await readJson(req)
      const key = String(body.licenseKey || '').trim().toUpperCase()
      const discordId = String(body.discordId || '').trim()
      const discordUsername = String(body.discordUsername || '').trim()
      if (!key || !/^\d{17,20}$/.test(discordId) || !discordUsername) {
        return send(res, 400, { ok: false, error: 'กรุณากรอก Discord User ID (ตัวเลข 17–20 หลัก) และชื่อบัญชี Discord' })
      }
      const db = loadStore()
      const lic = db.licenses.find((l) => l.license_key === key)
      if (!lic) return send(res, 404, { ok: false, error: 'ไม่พบ License Key นี้' })
      lic.discord_id = discordId
      lic.discord_username = discordUsername
      lic.discord_avatar = ''
      lic.discord_linked_at = new Date().toISOString()
      saveStore(db)
      return send(res, 200, {
        ok: true,
        message: `เชื่อมบัญชี Discord (${discordUsername}) กับคีย์ ${key} เรียบร้อย`,
        discord: { id: lic.discord_id, username: lic.discord_username, avatar: '' },
      })
    }

    // 16. Unlink Discord from active session
    if (req.method === 'POST' && pathname === '/api/v1/discord/unlink') {
      const body = await readJson(req)
      const payload = verifySessionToken(body.sessionToken)
      if (!payload) return send(res, 401, { ok: false, error: 'เซสชันไม่ถูกต้อง' })
      const db = loadStore()
      const lic = db.licenses.find((l) => l.id === payload.sub)
      if (!lic) return send(res, 404, { ok: false, error: 'ไม่พบคีย์' })
      lic.discord_id = null
      lic.discord_username = null
      lic.discord_avatar = null
      lic.discord_linked_at = null
      saveStore(db)
      return send(res, 200, { ok: true, message: 'ยกเลิกการเชื่อมต่อบัญชี Discord แล้ว' })
    }

    if (req.method === 'GET' && !pathname.startsWith('/api/')) {
      if (serveWebSpa(pathname, res)) return
    }

    send(res, 404, { ok: false, error: 'Not found' })
  } catch (err) {
    send(res, 500, { ok: false, error: err.message || 'Internal Server Error' })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`NightOS Auth API running on http://${HOST}:${PORT}`)
})

// Also serve the Web Portal on port 5175 from the same process so it never goes down separately
if (WEB_PORT && WEB_PORT !== PORT) {
  const webServer = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`)
    if (!serveWebSpa(url.pathname, res)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('Web portal dist not built')
    }
  })
  webServer.on('error', (e) => console.error('[NightOS Web] Port error:', e.message))
  webServer.listen(WEB_PORT, '127.0.0.1', () => {
    console.log(`NightOS Web Portal running on http://127.0.0.1:${WEB_PORT}`)
  })
}
