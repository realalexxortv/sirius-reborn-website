---
title: Privacy Policy
subtitle: Data Protection & Privacy (GDPR / DSGVO)
---

*Last updated: December 28, 2026*

This Privacy Policy explains how personal data is processed when you visit **siriusreborn.com**, use **SiriusLauncher**, or play **Sirius Reborn**. Sirius Reborn is a free, non-commercial fan project operated from Germany in accordance with the EU General Data Protection Regulation (**GDPR / DSGVO**).

## 1. Controller & Contact

Responsible for data processing under Art. 4(7) GDPR:

- **Operator:** Alexander Grupp, Buchrainweg 3, 73054 Eislingen/Fils, Germany (see [Legal Notice & Imprint](#/legal))
- **Contact:** [alexxortv@proton.me](mailto:alexxortv@proton.me) — reach out anytime for privacy inquiries, data access, or deletion requests.

## 2. Website (`siriusreborn.com`)

### Hosting & CDN (GitHub Pages & Cloudflare)
This website is a static site hosted on **GitHub Pages** and delivered through **Cloudflare**. When you access pages on `siriusreborn.com`, standard technical connection data (IP address, date and time of request, requested URL, HTTP status, referrer, and browser user-agent) is temporarily processed by GitHub and Cloudflare to deliver the site and protect against abuse or DDoS attacks (Art. 6(1)(f) GDPR — legitimate interest in secure and reliable operation).

### Cookies & Analytics
- We do **not** use advertising trackers, third-party analytics (such as Google Analytics), or marketing cookies.
- We do **not** track or profile visitors across websites.

### External Web Assets
To display typography and render Markdown content, the website loads:
- **Google Fonts** (`fonts.googleapis.com` / `fonts.gstatic.com`)
- **jsDelivr CDN** (`cdn.jsdelivr.net`, serving `marked` and `DOMPurify`)

When your browser fetches these assets, your IP address is transmitted to those providers (Art. 6(1)(f) GDPR).

## 3. Voluntary Support & "The Crew" (`#/donate`)

Voluntary donations are processed exclusively by third-party platforms (**Ko-fi** and **Patreon**) under their respective privacy policies. We never receive or store your payment card, bank, or billing address details.

To display project funding progress and "The Crew" supporter list on `#/donate` (and our livestream overlay), our funding backend (`sirius-funding.siriusreborn.workers.dev`, hosted on Cloudflare Workers / D1) stores only:
- Public supporter display name (or `"Anonymous"` if you donate privately; for Patreon we truncate to first name only)
- Donation platform, amount, currency, and timestamp

Legal basis: Art. 6(1)(f) GDPR (transparent community funding) and your consent when choosing a public supporter name on Ko-fi/Patreon. You may ask us at any time to anonymize or remove your name from the public list.

## 4. SiriusLauncher (`sirius-reborn-launcher`)

**SiriusLauncher** is open-source software ([MIT License](https://github.com/realalexxortv/sirius-reborn-launcher)).
- It contains **no telemetry, analytics, or background tracking**.
- It connects only to `api.siriusreborn.com`, `dl.siriusreborn.com` (Cloudflare R2), and `siriusreborn.com` when checking for updates, verifying Ed25519-signed release manifests, downloading game files, or displaying patch notes.
- Launcher configuration (`launcher.json`, `SiriusReborn.ini`, and the local file hash cache) is stored strictly on your own device.

## 5. Sirius Reborn Game & Multiplayer (`api.siriusreborn.com`)

### Single Player & Version Check
Single-player saves are stored locally on your machine. On startup, the game performs a lightweight read-only check against `api.siriusreborn.com/version` to notify you if a newer build is available.

### Optional Multiplayer Accounts
If you register an account to play on hosted multiplayer realms, `api.siriusreborn.com` stores:
- Account username/handle and salted password hash (never plaintext passwords)
- Character names, loadouts, ship/inventory state, reputation, stats, leaderboards, and in-game mail
- Technical connection logs (IP address and timestamps) for server security, abuse prevention, and cheat detection

Legal basis: Art. 6(1)(b) GDPR (providing the requested multiplayer service) and Art. 6(1)(f) GDPR (protecting server integrity).

### Optional In-Game Bug & Feedback Reports
If you choose to submit a bug report or feedback inside the game, the game transmits only what you submit: your message, optional screenshot, recent game log tail, and basic hardware/build metadata (GPU, OS, build version, ship/system) to `api.siriusreborn.com` so we can diagnose issues. Reports are linked to issue tracking without requiring real-world personal data.

## 6. Retention

- Technical server/CDN access logs are rotated automatically according to infrastructure defaults.
- Multiplayer account and character data is retained while your account remains active or until you request deletion.
- Bug report logs and screenshots are kept only as long as needed to investigate and fix the reported issue.

## 7. Your Rights Under GDPR

If you are located in the EU/EEA, you have the right to:
- **Access** the personal data we hold about you (Art. 15 GDPR)
- **Rectification** of inaccurate data (Art. 16 GDPR)
- **Erasure** ("right to be forgotten", Art. 17 GDPR)
- **Restriction of processing** (Art. 18 GDPR)
- **Data portability** (Art. 20 GDPR)
- **Object** to processing based on legitimate interests (Art. 21 GDPR)
- **Lodge a complaint** with a supervisory data protection authority (Art. 77 GDPR), such as your local German *Landesdatenschutzbeauftragte*.
