import crypto from 'crypto'

// Generate or load Ed25519 signing keypair (in production set NIGHTOS_ED25519_PRIVATE_PEM)
const generated = crypto.generateKeyPairSync('ed25519')
export const ED25519_PRIVATE_KEY = process.env.NIGHTOS_ED25519_PRIVATE_PEM
  ? crypto.createPrivateKey(process.env.NIGHTOS_ED25519_PRIVATE_PEM)
  : generated.privateKey
export const ED25519_PUBLIC_KEY = process.env.NIGHTOS_ED25519_PRIVATE_PEM
  ? crypto.createPublicKey(ED25519_PRIVATE_KEY)
  : generated.publicKey

export const ED25519_PUBLIC_PEM = ED25519_PUBLIC_KEY.export({ type: 'spki', format: 'pem' }).toString()

// 32-byte AES-256-GCM transport key (in production derive per-session via X25519 ECDH or rotate via env)
const TRANSPORT_KEY_HEX =
  process.env.NIGHTOS_TRANSPORT_KEY_HEX ||
  crypto.createHash('sha256').update('NIGHTOS_V2_AES256GCM_TRANSPORT_KEY_CHANGE_ME').digest('hex')
export const TRANSPORT_KEY = Buffer.from(TRANSPORT_KEY_HEX, 'hex')

export function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function fromB64url(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4)
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64')
}

export function signSessionToken(payloadObj) {
  const header = b64url(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }))
  const payload = b64url(JSON.stringify(payloadObj))
  const data = Buffer.from(`${header}.${payload}`)
  const sig = crypto.sign(null, data, ED25519_PRIVATE_KEY)
  return `${header}.${payload}.${b64url(sig)}`
}

export function verifySessionToken(token) {
  const parts = String(token || '').split('.')
  if (parts.length !== 3) return null
  const data = Buffer.from(`${parts[0]}.${parts[1]}`)
  const sig = fromB64url(parts[2])
  const ok = crypto.verify(null, data, ED25519_PUBLIC_KEY, sig)
  if (!ok) return null
  const payload = JSON.parse(fromB64url(parts[1]).toString('utf8'))
  if (payload.exp && Date.now() > payload.exp) return null
  return payload
}

export function encryptEnvelope(obj) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', TRANSPORT_KEY, iv)
  const plain = Buffer.from(JSON.stringify(obj), 'utf8')
  const enc = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  return { iv: iv.toString('base64'), tag: tag.toString('base64'), data: enc.toString('base64') }
}

export function decryptEnvelope(env) {
  const iv = Buffer.from(env.iv, 'base64')
  const tag = Buffer.from(env.tag, 'base64')
  const data = Buffer.from(env.data, 'base64')
  const decipher = crypto.createDecipheriv('aes-256-gcm', TRANSPORT_KEY, iv)
  decipher.setAuthTag(tag)
  const dec = Buffer.concat([decipher.update(data), decipher.final()])
  return JSON.parse(dec.toString('utf8'))
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${hash}`
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const derived = crypto.scryptSync(password, parts[1], 64)
  const target = Buffer.from(parts[2], 'hex')
  return derived.length === target.length && crypto.timingSafeEqual(derived, target)
}

export function maskHwid(hwid) {
  if (!hwid || hwid.length < 10) return 'ยังไม่ผูกเครื่อง'
  return `${hwid.slice(0, 6)}••••••••${hwid.slice(-4)}`
}

export function generateLicenseKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const chunk = () =>
    Array.from(crypto.randomBytes(4))
      .map((b) => alphabet[b % alphabet.length])
      .join('')
  return `${chunk()}-${chunk()}-${chunk()}-${chunk()}`
}

// RFC 6238 TOTP (30s window, ±1 step tolerance)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function base32Decode(str) {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = ''
  for (const c of clean) bits += B32.indexOf(c).toString(2).padStart(5, '0')
  const out = []
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(out)
}

export function verifyTotp(secret, code) {
  if (!secret || !/^\d{6}$/.test(String(code || ''))) return false
  const key = base32Decode(secret)
  const step = Math.floor(Date.now() / 30000)
  for (let delta = -1; delta <= 1; delta++) {
    const buf = Buffer.alloc(8)
    buf.writeBigUInt64BE(BigInt(step + delta))
    const hmac = crypto.createHmac('sha1', key).update(buf).digest()
    const off = hmac[hmac.length - 1] & 0x0f
    const bin = ((hmac[off] & 0x7f) << 24) | ((hmac[off + 1] & 0xff) << 16) | ((hmac[off + 2] & 0xff) << 8) | (hmac[off + 3] & 0xff)
    const expected = String(bin % 1000000).padStart(6, '0')
    if (expected === String(code)) return true
  }
  return false
}
