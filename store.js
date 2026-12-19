import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { hashPassword } from './crypto.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data.json')

function seedData() {
  const now = Date.now()
  const day = 86400000
  return {
    licenses: [
      {
        id: crypto.randomUUID(),
        license_key: 'NITE-8F2A-91C4-7E3B',
        reset_pin_hash: hashPassword('123456'),
        status: 'active',
        tier: 'Lifetime Pro',
        hwid_hash: crypto.createHash('sha256').update('DEMO_RIG_01').digest('hex'),
        hwid_bound_at: new Date(now - 10 * day).toISOString(),
        expires_at: null,
        reset_count: 1,
        max_resets: 3,
        cooldown_hours: 168,
        last_reset_at: new Date(now - 9 * day).toISOString(),
        notes: 'ลูกค้า VIP — รีเซ็ตได้ทันที (พ้น Cooldown แล้ว)',
        created_at: new Date(now - 30 * day).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        license_key: 'NITE-4D9C-20B7-A5E1',
        reset_pin_hash: hashPassword('999999'),
        status: 'active',
        tier: 'Pro 30D',
        hwid_hash: crypto.createHash('sha256').update('DEMO_RIG_02').digest('hex'),
        hwid_bound_at: new Date(now - 2 * day).toISOString(),
        expires_at: new Date(now + 28 * day).toISOString(),
        reset_count: 1,
        max_resets: 3,
        cooldown_hours: 168,
        last_reset_at: new Date(now - 10 * 3600000).toISOString(), // 10h ago -> still in cooldown!
        notes: 'กำลังติด Cooldown 6 วัน 14 ชม.',
        created_at: new Date(now - 5 * day).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        license_key: 'NITE-FREE-0000-NEW1',
        reset_pin_hash: null,
        status: 'active',
        tier: 'Lifetime Pro',
        hwid_hash: null,
        hwid_bound_at: null,
        expires_at: null,
        reset_count: 0,
        max_resets: 3,
        cooldown_hours: 168,
        last_reset_at: null,
        notes: 'คีย์ใหม่ยังไม่ผูกเครื่อง',
        created_at: new Date(now - 1 * day).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        license_key: 'NITE-BANN-9999-XXXX',
        reset_pin_hash: null,
        status: 'banned',
        tier: 'Pro',
        hwid_hash: crypto.createHash('sha256').update('BANNED_RIG').digest('hex'),
        hwid_bound_at: new Date(now - 20 * day).toISOString(),
        expires_at: null,
        reset_count: 3,
        max_resets: 3,
        cooldown_hours: 168,
        last_reset_at: new Date(now - 15 * day).toISOString(),
        notes: 'ตรวจพบการแชร์คีย์',
        created_at: new Date(now - 40 * day).toISOString(),
      },
    ],
    active_sessions: [],
    hwid_reset_logs: [
      {
        id: 1,
        license_id: null, // filled below
        license_key: 'NITE-8F2A-91C4-7E3B',
        old_hwid_hash: crypto.createHash('sha256').update('OLD_RIG_A').digest('hex'),
        actor_type: 'customer',
        actor_id: 'self',
        ip_address: '184.22.104.19',
        bypassed_cooldown: false,
        reason: 'เปลี่ยนเมนบอร์ดใหม่',
        created_at: new Date(now - 9 * day).toISOString(),
      },
    ],
    admin_users: [
      {
        id: crypto.randomUUID(),
        username: 'admin',
        password_hash: hashPassword(process.env.NIGHTOS_ADMIN_PASSWORD || 'NightOS@Admin2026'),
        totp_secret: 'JBSWY3DPEHPK3PXP', // Optional 2FA secret
        totp_enabled: false,
        role: 'superadmin',
        created_at: new Date().toISOString(),
      },
    ],
    settings: {
      discord_webhook_url: process.env.DISCORD_WEBHOOK_URL || '',
    },
    release: {
      version: process.env.LATEST_VERSION || '2.0.0',
      downloadUrl: process.env.LATEST_DOWNLOAD_URL || '',
      sha256: process.env.LATEST_SHA256 || '',
      changelog: process.env.LATEST_CHANGELOG || 'NightOS v2.0.0 — Fast Boot, Deep Network Stack & Real-Time Updater',
      mandatory: process.env.LATEST_MANDATORY === '1',
      publishedAt: new Date().toISOString(),
    },
  }
}

export function loadStore() {
  if (!fs.existsSync(DATA_PATH)) {
    const db = seedData()
    db.hwid_reset_logs[0].license_id = db.licenses[0].id
    saveStore(db)
    return db
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'))
  } catch {
    // Recover cleanly if file was corrupted externally
    const db = seedData()
    db.hwid_reset_logs[0].license_id = db.licenses[0].id
    saveStore(db)
    return db
  }
}

export function saveStore(db) {
  const tmpPath = `${DATA_PATH}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8')
  fs.renameSync(tmpPath, DATA_PATH)
}
