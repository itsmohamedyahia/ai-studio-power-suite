# AI Studio & Gemini Power Suite

**AI Studio & Gemini Power Suite** is a free browser add-on that saves you repetitive setup clicks on **Google AI Studio** and **Google Gemini**—letting you lock in your favorite model, thinking level, tools, and mode so every new chat opens ready to go. And if you use more than one Google account, it also fixes those frustrating "no access" errors when a saved or bookmarked private chat opens under the wrong profile—automatically switching to the right account and remembering it for next time (no signing out or incognito needed).

All settings and saved link mappings stay on your device. Nothing leaves your browser unless you voluntarily submit the optional in-app feedback form.

---

## Install

- **Chrome / Edge / Brave:** [Chrome Web Store](https://chrome.google.com/webstore/detail/lhbcflnkmgccnfcpaiikcadlnibglofa)
- **Firefox:** [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ai-studio-gemini-power-suite/)
- **Tampermonkey Userscript / Manual Zips:** [Latest GitHub Release](https://github.com/itsmohamedyahia/ai-studio-power-suite/releases/latest)

---

## What It Does

| Feature | How It Helps You |
| :--- | :--- |
| **Saved Presets (`1`, `2`, `3`, `4+`)** | Automatically sets your preferred **model**, **thinking level**, and **Google Search Grounding** on AI Studio—plus **Chat / Task mode**, **Chat & Task models**, **`+` menu tools**, and **Personal Intelligence** on Gemini. |
| **Account-Aware Tiers & Fallbacks** | Detects which models are unlocked or paid-only on each Google account. If your preferred model is unavailable on one account, it tries your backup models (or an available free model) without overwriting your saved preset. |
| **Per-Tier or Global Edits** | Choose **This tier only** to apply preset tweaks across accounts with the same unlocked models, or **All accounts** to update your base preset everywhere. The toolbar popup and floating pill always stay in sync. |
| **Automatic Account Switcher** | When a saved or bookmarked private chat opens under the wrong Google account and shows an access error, it tries your other signed-in accounts automatically and remembers which one owns it. |
| **Quick Floating Pill & Toolbar Popup** | Jump directly to presets `1–3`, cycle through `4+`, or save the current page setup into a preset with one click—no need to reopen settings. |
| **44-Language Interface** | Searchable first-run language picker (suggesting your browser's language) with full left-to-right and right-to-left layout support. |
| **Built-In Feedback Form** | Send suggestions or bug reports with inline screenshots right from the settings modal. |

---

## Fresh-Install Defaults

| Setting | Default |
| :--- | :--- |
| **UI Language** | Prompted once on first run (44 languages; browser language highlighted) |
| **AI Studio Preset 1** | `Gemini Helium` · Thinking Level: `Low` · Grounding: `Off` |
| **Gemini Preset 1** | `Chat` mode · `Helium` · Thinking Level: `Low` · Tool: `None` · Personal Intelligence: `Default` |
| **Remember Last Selection** | `Off` |
| **Floating Quick-Settings Pill** | `On` |
| **Auto-switch Restricted Links** | `On` (tries all signed-in Google accounts) |

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + S` | Open full settings modal |
| `Alt + Shift + P` | Cycle to next preset |
| `Alt + Shift + 1` .. `9` | Jump directly to Preset 1–9 |

---

## For Developers

Built with plain JavaScript (Manifest V3 extensions for Chrome & Firefox + Tampermonkey userscript) and zero-dependency Node.js scripts for building, testing, and publishing.

### Local Setup & Verification
- **Load unpacked (Chrome / Edge):** `chrome://extensions` → Developer mode → **Load unpacked** → select `extensions/chrome/`.
- **Load temporary (Firefox):** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select `extensions/firefox/manifest.json`.
- **Tampermonkey:** Install `ai-studio-power-suite.user.js` directly (in Chrome/Edge, enable **Allow User Scripts** in Tampermonkey's extension details).
- **Build from single source (`src/`):** `node scripts/build.mjs` (or `npm run build`) regenerates the userscript, `extensions/chrome/`, and `extensions/firefox/`.
- **Run regression tests:** `npm test`
- **Publish store updates:** Copy `.env.example` to `.env`, fill in your CWS/AMO credentials, and run `node scripts/publish.mjs`.

### Optional Feedback Form Backend
Deploy `scripts/apps-script-feedback.gs` at [script.google.com](https://script.google.com/) as a Web App (**Execute as:** `Me`, **Who has access:** `Anyone`), paste its `/exec` URL into `FEEDBACK_CONFIG.endpointUrl` in `src/power-suite-core.js`, and run `node scripts/build.mjs`.

### Documentation
- [System Overview](docs/system_overview.md) — How all parts connect and where to look when something breaks
- [Product Behavior Guide](docs/product_behavior_guide.md) — Current feature rules and boundaries
- [Resolved Issues](docs/issues/resolved/issue-01-popup-ignores-tier-overrides.md) — Bug receipts, screenshots, and regression tests
- [Decisions & Open Reviews](docs/decisions.md) — Trade-offs, deliberate omissions, and revisit triggers

---

Built by **Mohamed Yahia** · [LinkedIn](https://www.linkedin.com/in/myahiakhidr/) · [GitHub](https://github.com/itsmohamedyahia) · [X](https://x.com/myahiakhidr) · [Substack](https://substack.com/@myahiakhidr) · [Privacy Policy](PRIVACY.md)
