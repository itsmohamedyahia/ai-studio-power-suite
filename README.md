# AI Studio & Gemini Power Suite

Available as a **Tampermonkey Userscript**, **Chrome MV3 Extension**, and **Firefox MV3 Extension** for **Google AI Studio (`aistudio.google.com`)** and **Google Gemini (`gemini.google.com`)** with presets, tool/mode defaults, automatic Google account switching, and a **44-language UI** (LTR & RTL).

Built by **Mohamed Yahia** · [LinkedIn](https://www.linkedin.com/in/myahiakhidr/) · [GitHub](https://github.com/itsmohamedyahia) · [X](https://x.com/myahiakhidr) · [Substack](https://substack.com/@myahiakhidr)

## Default Configuration (Fresh Install)
- **Language:** Prompted on first run via a searchable 44-language picker (highlighting your browser's detected language) and saved.
- **AI Studio Preset 1:** `Gemini Helium` · Thinking Level: `Low` · Google Search Grounding: `Off`
- **Gemini Preset 1:** `Chat` mode · `Helium` · Thinking Level: `Low` · Tool: `None` · Personal Intelligence: `Default`
- **Remember Last Selection (Sticky Sync):** `Off`
- **Show Floating Quick-Settings Pill:** `On`
- **Auto-switch Restricted Links:** `On` (automatically tries all signed-in Google accounts with no fixed limit)

## Features

1. **AI Studio & Gemini Presets (`1`, `2`, `3`, `4+`)**
   - **AI Studio Presets:** Model, optional Fallback Chain, Thinking Level, and Google Search Grounding (`Default` | `On` | `Off`).
   - **Gemini Presets:** Startup Mode (`Chat` / `Task`), **Chat Default** (Model, optional Fallback Chain, Thinking Level, `+` Menu Tool, Personal Intelligence), and **Task Default** (Model, optional Fallback Chain).
   - **Manual Chat ↔ Task Switch Behavior on Gemini:** Choose `Keep current` or `Switch to Task default` / `Switch to Chat default` (switches both Model and Thinking Level for Chat).
   - **Dynamic Restrictions & Capability-Tier Profiles:** Automatically detects locked/paid-only models & options on both Gemini Web and AI Studio (updating as restrictions change over time), disables restricted models on the active account, walks optional fallback models or keeps the current model with a toast notice, and lets you scope edits to **This tier only** (shared across accounts with identical unlocked models) or **All accounts**.
   - **Floating Dock Bar:** Click `1`, `2`, `3` to jump directly, `↻` to cycle through all presets (including 4+), or `💾` to capture the live page UI settings into the active preset or as a new preset.

2. **Multilingual UI (Searchable First-Run Picker + Live Settings Dropdown)**
   - **44 Languages (LTR & RTL):** English, العربية (الفصحى) (RTL), مصري (العامية المصرية) (RTL), Español, Français, Deutsch, Português, Italiano, Русский, 简体中文, 繁體中文, 日本語, 한국어, हिन्दी, বাংলা, اردو (RTL), فارسی (RTL), עברית (RTL), Türkçe, Bahasa Indonesia, Bahasa Melayu, Tiếng Việt, ไทย, Filipino, Nederlands, Polski, Українська, Română, Čeština, Magyar, Ελληνικά, Svenska, Dansk, Norsk, Suomi, Български, Српски, Hrvatski, Slovenčina, Català, தமிழ், తెలుగు, मराठी, and Kiswahili.
   - Automatically suggests your browser's detected language on first run, and keeps familiar AI Studio / Gemini technical terms clear.

3. **Google Account Switcher (`aistudio.google.com` & `gemini.google.com`)**
   - Automatically tries all signed-in Google accounts (`/u/0/`, `/u/1/`, …) when a prompt or Gemini chat lacks access, caches working mappings (LRU up to 500), and displays an **Access Denied** modal with **Retry from `/u/0/`**.

## Keyboard Shortcuts
- **`Alt + Shift + S`**: Open Settings Modal
- **`Alt + Shift + P`**: Cycle to Next Preset
- **`Alt + Shift + 1` .. `9`**: Jump directly to Preset 1..9

## Installing & Building

### Option 1: Chrome / Edge Extension (Manifest V3)
1. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
2. Click **Load unpacked** and select `extensions/chrome/`.

### Option 2: Firefox Extension (Manifest V3)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `extensions/firefox/manifest.json`.

### Option 3: Tampermonkey Userscript
1. Install **Tampermonkey** (in Chrome/Edge MV3, enable **Allow User Scripts** in `chrome://extensions` → Tampermonkey Details).
2. Open `ai-studio-power-suite.user.js` and click **Install**.
3. For automatic background updates, host on GreasyFork (auto-managed) or GitHub (add `@updateURL` / `@downloadURL` pointing to your `raw.githubusercontent.com` URL and bump `@version` on each release).

### Rebuilding from Single Source (`src/`)
Run `node scripts/build.mjs` (or `npm run build`) to regenerate `ai-studio-power-suite.user.js`, `extensions/chrome/`, and `extensions/firefox/` from `src/`.

### Feedback Form Backend (Google Apps Script → `reachmyk@gmail.com`)
The in-modal **Feedback** form supports **Suggestion** / **Bug** reports with inline screenshots placed directly inside the message body.
1. Open [script.google.com](https://script.google.com/) and create a new project using `scripts/apps-script-feedback.gs`.
2. Deploy as a **Web app** (**Execute as:** `Me`, **Who has access:** `Anyone`) and copy the `/exec` URL.
3. Paste that URL into `FEEDBACK_CONFIG.endpointUrl` in `src/power-suite-core.js` and run `node scripts/build.mjs`.

## Documentation
- [System Overview](docs/system_overview.md) — Big-picture architecture and end-to-end flows
- [Product Behavior Guide](docs/product_behavior_guide.md) — Current feature rules and boundaries
- [Resolved Issues](docs/issues/resolved/issue-01-popup-ignores-tier-overrides.md) — Bug receipts and regression test links
- [Decisions & Open Reviews](docs/decisions.md) — Trade-offs, rejected options, and open reviews
