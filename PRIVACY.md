# Privacy Policy — AI Studio & Gemini Power Suite

**Last updated:** 2026-12-02

## Overview
**AI Studio & Gemini Power Suite** is a browser extension and userscript for Google AI Studio (`aistudio.google.com`) and Google Gemini (`gemini.google.com`). It is built to run locally in your browser without background tracking, ads, or third-party analytics.

## Data Stored Locally on Your Device
The extension stores your configuration locally using your browser's extension storage (`storage.local`):
- Saved presets (model selections, thinking levels, Grounding / tool preferences, Chat/Task mode defaults, and fallback chains)
- UI preferences (selected language, floating bar visibility, sticky sync toggle)
- Cached prompt/conversation URL → Google account index (`/u/0/`, `/u/1/`, …) mappings (up to 500 entries, clearable at any time via **Clear Account Cache** in settings)

This local data never leaves your browser unless you explicitly submit the Feedback form.

## Voluntary Feedback Submissions
If you choose to open the in-app **Feedback** form and click **Send Feedback**, the extension transmits only what you submit:
- Feedback category (`Suggestion` or `Bug Report`)
- Your description text and any screenshots you explicitly attach or paste
- Optional reply-to email address (only if you enter one)
- Basic non-identifying context to help reproduce issues: active site (`AI Studio` or `Gemini`), extension version, UI language, and page path (without query parameters or chat contents)

Feedback payloads are sent over HTTPS to the developer's Google Apps Script endpoint (`script.google.com`) and delivered directly to the developer's support inbox (`reachmyk@gmail.com`).

## Data Sharing & Third Parties
- We do **not** sell, rent, or trade user data.
- We do **not** use advertising networks, telemetry SDKs, or third-party analytics.
- We do **not** read or transmit your AI Studio prompts, Gemini chats, or Google account credentials.

## Data Retention & Deletion
- **Local settings & cache:** Retained locally until you clear them (via **Clear Account Cache**) or uninstall the extension.
- **Feedback emails:** Retained in the developer's support inbox only as long as needed to resolve your request or bug report. You may request deletion at any time by emailing `reachmyk@gmail.com`.

## Contact
For privacy questions or data deletion requests, contact **Mohamed Yahia** at `reachmyk@gmail.com`.
