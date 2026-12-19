# NightOS Anti-Crack, Packing & Production Hardening Guide

## 1. Architecture Split (Keep Secrets Off the Client)
- **Never** embed license lists, validation flags, or critical tuning logic in JS/Electron or plain C#.
- Move HWID collection, Ed25519 signature verification, AES-256-GCM transport, and Anti-Debug into a **native C++ / Rust DLL (`nightos_guard.dll`)** compiled with `/O2 /GL /LTCG` and stripped symbols (`/DEBUG:NONE`, no `.pdb`).
- Deliver sensitive tuning parameters & feature flags **from the HTTPS server only after activation succeeds** inside the Ed25519-signed response.

## 2. Binary Packing & Virtualization (VMProtect / Themida)
1. **Mark critical functions** (`CollectHwidHash`, `VerifyEd25519Session`, `WatchdogLoop`, `CheckTextIntegrity`) with SDK markers (`VMProtectBeginUltra` / `VMProtectEnd`).
2. **Code Virtualization (Ultra):** Convert auth & watchdog routines to custom VM bytecode so IDA Pro / Ghidra cannot decompile them cleanly.
3. **Import Protection:** Enable Import Elimination in VMProtect/Themida in addition to our runtime FNV-1a PEB export resolver.
4. **Packer & Resource Protection:** Enable Memory Protection (checks `.text` CRC at OS loader level) and Anti-Dump.
5. **Code Signing:** Sign the final `.exe` / `.dll` with an EV Code Signing certificate (after packing) to reduce antivirus false positives and Windows SmartScreen warnings.

## 3. Transport & Server Security Checklist
- Enforce **TLS 1.3** on the API server (Nginx/Cloudflare/Caddy) and pin the **SPKI SHA-256 hash** (with a backup pin for certificate rotation) inside `nightos_guard.cpp`.
- Rotate the AES-256-GCM transport key or derive per-session keys via **X25519 ECDH** handshake.
- Store the **Ed25519 Private Key** only in server environment variables / KMS (`NIGHTOS_ED25519_PRIVATE_PEM`); embed only the **Public Key** in the client.
- Replace the demo math CAPTCHA on `/reset` with **Cloudflare Turnstile** (`TURNSTILE_SECRET_KEY`) in production.
- Configure `DISCORD_WEBHOOK_URL` in `.env` for instant alerts on every HWID reset.
