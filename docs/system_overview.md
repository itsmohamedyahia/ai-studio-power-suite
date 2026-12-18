# System Overview

AI Studio & Gemini Power Suite is a browser helper (available as a Chrome extension, a Firefox extension, and a Tampermonkey userscript) that remembers your preferred model, thinking level, tools, and startup mode on Google AI Studio and Google Gemini, and automatically switches Google accounts when a saved or bookmarked private chat opens under the wrong profile. All settings and saved account mappings stay on your device unless you voluntarily submit the built-in feedback form.

## Big-Picture Architecture

```mermaid
flowchart LR
    U["You (Toolbar Popup or Floating Pill)"] --> E["Extension Toolbar Popup"]
    U --> P["On-Page Assistant (Floating Pill & Settings Modal)"]
    E <--> S["Shared Local Settings & Account Tier Memory"]
    P <--> S
    E <--> P
    P <--> W["Google AI Studio / Google Gemini Page"]
    P --> R["Optional Feedback Form"]
```

| Part | What it owns | Why it is designed this way |
| :--- | :--- | :--- |
| On-page assistant | Applies presets to the live page, detects which models each account can unlock, shows the floating pill and full settings modal, and switches Google accounts on restricted links | Needs direct access to page menus and live account capability checks |
| Extension toolbar popup | Gives one-click preset switching and quick toggles from the browser toolbar | Lets you check or switch presets without scrolling to the floating pill |
| Shared local storage | Stores base presets, per-tier overrides, language choice, detected account tiers, and link-to-account cache | Keeps the toolbar popup, floating pill, and settings modal aligned across reloads and tabs |
| Single source build | Generates the Chrome extension, Firefox extension, and userscript from one shared core | Prevents behavior drift between browser versions |
| Release publisher | Packages store zips and uploads updates to Chrome Web Store and Firefox Add-ons | Turns future releases into a single repeatable step |

## Main Flows End-to-End

| What you do | What happens behind the scenes |
| :--- | :--- |
| Open a new AI Studio or Gemini chat | The on-page assistant identifies your account's unlocked model tier, blends any tier-specific overrides onto the active preset, and applies the model, thinking level, and tools (falling back to an available free model if needed) |
| Edit a preset with "This tier only" selected | The change is saved as an override for accounts with that exact unlocked model set, leaving other tiers untouched |
| Click the browser toolbar icon | The popup reads the active tab's current tier (or the last recorded tier for your account) and merges tier overrides before showing each preset—matching the floating pill |
| Open a saved private chat link that shows access denied | The assistant tries your other signed-in Google profiles in order and remembers the working profile for that link |

## Where to Look When Something Stops Working

| What you see | Likely cause & where to check |
| :--- | :--- |
| Toolbar popup shows a different model than the floating pill | Popup missed the active account's tier override or failed to refresh when storage changed; see the Preset Sync rules in the Product Behavior Guide and Issue #01 |
| Gemini opens the wrong model after Google renames/replaces one | Saved model name or ID changed on Google's side; check Gemini model migration and name-first matching |
| Paid-badged model fails to run on a free AI Studio account | Ensure the "Allow Paid Models" toggle for that account is turned off so automatic free-model fallback engages |
| Store upload stops on login | Local publish credentials are missing or the browser dashboard session expired |

## Mini-Glossary

- **Base preset:** Your fallback recipe for a preset across all accounts—like a house template.
- **Tier override:** A sticky note placed on top of a base preset only for accounts that share the same unlocked model menu (for example, free accounts vs. accounts with paid models).
