# Issue #01 — Extension Toolbar Popup Ignored Tier Overrides (Showed Old Hydrogen Default)

> **Plain-Language Summary (What Changed & Why):** After updating AI Studio's default to **Gemini Helium · Low**, the floating pill on the page and AI Studio itself showed **Gemini Helium · Low**, but clicking the browser toolbar icon still showed **Gemini 4 Hydrogen · Low**. The popup was reading only the old base preset and ignoring per-tier overrides. Now the popup checks the active tab's live tier, merges matching tier overrides, migrates legacy Gemini Hydrogen labels, and refreshes automatically whenever settings change.

## Technical Receipt

- **Reported date:** 2026-12-18
- **Affected versions:** `3.2.0` – `3.3.1` (fixed in `3.3.2`)
- **Affected surfaces:** Chrome & Firefox MV3 extension toolbar popup (`src/extension/popup.js`, compiled into `extensions/chrome/popup.js` and `extensions/firefox/popup.js`)
- **Reference screenshot:** ![Popup showing Gemini 4 Hydrogen while page and floating pill show Gemini Helium Low](../assets/issue-01-popup-stale-tier-override.png)

## Root Cause

1. Editing Preset 1 under the default **"This tier only"** scope (`editScopePreference: 'tier'`) wrote the new model (`Gemini Helium · Low`) into `settings.tierOverrides.aistudio[capKey]['preset-1']`, leaving base `settings.presets[0]` at `Gemini 4 Hydrogen`.
2. In `src/extension/popup.js`:
   - `init()` only sent `ASPS_GET_STATUS` when `detectScopeFromUrl()` returned `null`, so on AI Studio and Gemini tabs it never fetched the live `capKey` that the content script already returned.
   - `loadSettings()` did not read `asps_cap_registry_v1` (`accountCaps`) as a fallback when no live tab response was available.
   - `render()` read raw `state.settings.presets` / `geminiPresets` without merging `tierOverrides[scope][capKey][preset.id]`.
   - `popup.js` had no Gemini `Hydrogen` → `Helium` display migration and no `storage.onChanged` listener to re-render live updates.

## Resolved Steps

1. Updated `src/extension/popup.js` to load both `asps_settings_v4` and `asps_cap_registry_v1`, always query `ASPS_GET_STATUS` on the active tab for `capKey`, merge matching `tierOverrides` via `getEffectivePreset(scope, basePreset)`, migrate legacy Gemini `Hydrogen` names to `Helium`, and subscribe to `extApi.storage.onChanged`.
2. Rebuilt `ai-studio-power-suite.user.js`, `extensions/chrome/`, and `extensions/firefox/` from `src/` via `node scripts/build.mjs`.
3. Added automated regression coverage in `tests/regression.test.mjs` and bumped version to `3.3.2`.

## Verification Test Names

- `popup applies tierOverrides via live capKey and capRegistry, and migrates Gemini Hydrogen names`
- `versions stay aligned across source, manifests, userscript, and package.json`
- `fresh install defaults use verified live Gemini Helium models`
- `Gemini preset normalization migrates Hydrogen names to Helium without touching other models`
- `Gemini model lookup prefers matching name over reused mode ID, with ID fallback`
