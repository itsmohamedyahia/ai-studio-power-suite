# Chrome Web Store & Firefox AMO Listing — AI Studio & Gemini Power Suite

> Last Updated: 2026-12-18

## Store Listing

**Extension Name** `[REQUIRED]`
`AI Studio & Gemini Power Suite`
*(Note: If Chrome Web Store flags "AI Studio" or "Gemini" as trademarked leading words, rename to `Power Suite for AI Studio & Gemini` in `scripts/build.mjs`, rebuild, and update this field.)*

**Short Description** `[REQUIRED]` (122 / 132 chars)
`Presets (model, thinking level, tools, Chat/Task mode), auto account switcher, and 44-language UI for AI Studio & Gemini.`

**Detailed Description** `[REQUIRED]` (Plain text — ready to paste into CWS / AMO)
```text
Save clicks and fix multi-account link errors across Google AI Studio and Google Gemini.

AI Studio & Gemini Power Suite lets you lock in your preferred models, thinking levels, tools, and startup modes so every new chat opens ready to work—plus automatically switches Google accounts when a shared prompt or chat link opens under the wrong profile.

FEATURES
• Multi-Preset Profiles (1, 2, 3, 4+): Save separate presets for AI Studio (model, thinking level, Google Search Grounding) and Gemini (Chat vs. Task startup mode, Chat model & thinking level, Task model, + menu tools, and Personal Intelligence).
• Dynamic Model Discovery & Fallbacks: Discovers newly added models directly from the page without waiting for extension updates, detects restricted/paid-only options per account tier, and falls back smoothly to your chosen backup models.
• Quick Floating Bar & Shortcuts: Jump directly between presets (Alt+Shift+1..3), cycle presets (Alt+Shift+P), capture the current page settings into a preset, or open full settings (Alt+Shift+S).
• Automatic Google Account Switcher: When a saved prompt or Gemini chat link fails with an access error on /u/0/, the extension tries your other signed-in Google accounts automatically and remembers which account owns each link.
• 44-Language Interface: Searchable language picker with full LTR and RTL layout support.
• Built-in Feedback Form: Send suggestions or bug reports with screenshots placed directly inside your message.

HOW TO USE
1. Install the extension and select your preferred UI language on first launch.
2. Open AI Studio (aistudio.google.com) or Gemini (gemini.google.com) and click the toolbar icon or the bottom-right pill (Alt+Shift+S) to configure your presets.
3. Click 1, 2, 3 or press Alt+Shift+1..3 to switch presets anytime.

PRIVACY
All presets, language choices, and cached account-link mappings stay locally on your device. Data leaves your browser only when you explicitly submit the optional in-app Feedback form. No ads, no analytics, and no tracking.

SUPPORT
Use the Feedback button inside the settings modal or email reachmyk@gmail.com.

Version 3.3.2 — Fixed toolbar popup showing stale base preset instead of active tier override (now always syncs live tier status, merges tier overrides, migrates Gemini Hydrogen names, and refreshes on storage changes).
```

**Category** `[REQUIRED]`
`Productivity`

**Single Purpose** `[REQUIRED]`
`Manages preset model/tool configurations and automatically switches Google accounts on Google AI Studio and Google Gemini.`

**Primary Language** `[REQUIRED]`
`English`

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
| :--- | :--- | :--- | :--- |
| Store Icon `[REQUIRED]` | 128×128 PNG | ✅ Ready | `extensions/chrome/icons/icon-128.png` |
| Screenshot 1 `[REQUIRED]` | 1280×800 | ✅ Ready | `store-assets/screenshot-1-aistudio-settings.png` |
| Screenshot 2 `[RECOMMENDED]` | 1280×800 | ✅ Ready | `store-assets/screenshot-2-gemini-presets.png` |
| Screenshot 3 `[RECOMMENDED]` | 1280×800 | ✅ Ready | `store-assets/screenshot-3-feedback-inline-image.png` |
| Screenshot 4 | 1280×800 | ✅ Ready | `store-assets/screenshot-4-languages-picker.png` |
| Screenshot 5 (Dark Theme) | 1280×800 | ✅ Ready | `store-assets/screenshot-5-aistudio-dark.png` |
| Small Promo Tile `[RECOMMENDED]` | 440×280 | ⬜ Optional | — |

---

## Permissions Justification

| Permission | Type | Justification |
| :--- | :--- | :--- |
| `storage` | `permissions` | Stores the user's saved presets, UI language selection, capability-tier profiles, and local prompt-to-account mapping cache on the device. |
| `https://aistudio.google.com/*` | `host_permissions` | Applies the user's selected preset (model, thinking level, Google Search Grounding) to Google AI Studio pages and switches `/u/N/` account paths when a prompt link lacks access. |
| `https://gemini.google.com/*` | `host_permissions` | Applies the user's selected preset (Chat/Task mode, model, thinking level, tools) to Google Gemini pages and switches `/u/N/` account paths when a chat link lacks access. |
| `https://script.google.com/*` | `host_permissions` | Transmits voluntary user-submitted bug reports and suggestions from the in-app Feedback form to the developer's Google Apps Script endpoint (`reachmyk@gmail.com`). |
| `https://script.googleusercontent.com/*` | `host_permissions` | Handles the HTTPS redirect response returned by Google Apps Script web apps after a user submits the voluntary Feedback form. |

---

## Privacy & Data Use (CWS Data Disclosure Form)

**Does the extension collect user data?** `Yes` *(solely via the voluntary, user-initiated Feedback form)*

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
| :--- | :--- | :--- | :--- | :--- |
| Personally identifiable info | Only if user enters optional reply-to email in Feedback | Yes (on Feedback submit) | Developer communications (replying to user feedback) | No |
| Website content / User activity | Only what user types/pastes in Feedback + active site (`aistudio`/`gemini`) | Yes (on Feedback submit) | App functionality / bug diagnostics | No |
| All other types (Health, Financial, Auth, Personal comms, Location, Web history) | No | No | — | No |

**Data Use Certifications:**
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

**Privacy Policy URL** `[REQUIRED]`
`https://gist.github.com/itsmohamedyahia/73909004b7cfce986fe1422201e66ad7`

---

## Developer Info & Packages

- **Publisher Name:** `Mohamed Yahia`
- **CWS Developer Account:** `myksign@gmail.com`
- **CWS Item ID:** `lhbcflnkmgccnfcpaiikcadlnibglofa` (`https://chrome.google.com/webstore/detail/lhbcflnkmgccnfcpaiikcadlnibglofa`)
- **Support / Contact Email:** `reachmyk@gmail.com`
- **Homepage URL:** `https://github.com/itsmohamedyahia`
- **Chrome Package:** `dist/ai-studio-power-suite-chrome-v3.3.2.zip`
- **Firefox Package:** `dist/ai-studio-power-suite-firefox-v3.3.2.zip`
- **Firefox Add-on ID:** `ai-studio-power-suite@myahia.dev`
- **Firefox AMO Listing:** `https://addons.mozilla.org/en-US/firefox/addon/ai-studio-gemini-power-suite/` (`3.2.0` Approved · `3.3.2` Awaiting Review)
- **Firefox Source Code Note:** If AMO asks for source code during review, upload a zip of `src/` + `scripts/build.mjs` + `package.json` with build command `node scripts/build.mjs`.

---

## Version History

| Version | Date | Changes | Status |
| :--- | :--- | :--- | :--- |
| `3.3.2` | 2026-12-18 | Fixed toolbar popup ignoring tier overrides (live tier sync + registry fallback + storage listener + Gemini Hydrogen migration), added regression test suite and 4-layer `docs/` | CWS: Pending review · AMO: Awaiting Review |
| `3.3.1` | 2026-12-18 | Verified live model IDs/names: AI Studio `gemini-helium` (`Gemini Helium`), Gemini Web `56fdd199312815e2` (`Helium`) | Superseded by 3.3.2 |
| `3.3.0` | 2026-12-18 | Replaced Hydrogen defaults with Helium (Gemini migration + resilient matching), added paid-model access toggle per account, and improved auto-fallback | Superseded by 3.3.1 |
| `3.2.0` | 2026-12-02 | Initial store package with presets, account switcher, 44 languages, X/Substack links, and inline-image Feedback modal | Published / Released |
