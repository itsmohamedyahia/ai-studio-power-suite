# Product Behavior Guide

This is the living rulebook for what every major feature of AI Studio & Gemini Power Suite does and must never do. Update sections in place whenever behavior changes.

## Default Models & Migration

**What it does (Happy Path)**
| Platform | Fresh Install Default | Legacy Handling |
| :--- | :--- | :--- |
| Google AI Studio | `Gemini Helium` · Thinking Level `Low` · Grounding `Off` | Existing user-chosen `Gemini Hydrogen` presets remain untouched (Hydrogen is still offered in AI Studio) |
| Google Gemini | `Chat` mode · `Helium` · Thinking Level `Low` · Tool `None` · Personal Intelligence `Default` | Saved Gemini presets referencing `Hydrogen` automatically migrate to `Helium` because Hydrogen was removed from Gemini Web |

**What it must NEVER do**
- Must never ship placeholder model names or IDs without checking the live pickers on AI Studio and Gemini Web (`Gemini Helium` uses no `4` prefix, and Gemini Web uses `Helium`, `Neon`, and `Carbon` without `4 `).
- Must never pick the wrong Gemini model simply because Google reassigned an internal menu ID when a model with the requested name is present.
- Must never silently wipe a user's saved AI Studio `Gemini Hydrogen` preset.

**Why this rule exists:** Google replaced Hydrogen with Helium on Gemini Web and added Helium (without `-4-` in its ID) on AI Studio; name-first matching prevents silent mis-selection if internal IDs shift.

## Presets & Capability-Tier Overrides

**What it does (Happy Path)**
- When a user edits a preset with **This tier only** selected, the edit applies only to accounts sharing the same detected unlocked model menu, leaving the base preset intact for other tiers.
- When the user clicks the **extension toolbar icon**, the popup shows the exact same resolved model, thinking level, and grounding/tool settings as the on-page floating pill—checking the active tab's live tier first, then falling back to the stored tier mapping for that account.
- If settings or detected tiers change while the popup is open, the popup refreshes automatically without needing a browser restart.

**What it must NEVER do**
- Must never display raw base preset fields in the toolbar popup while a tier override is active for the current account.
- Must never apply another tier's override when the current account's tier is unknown.
- Must never skip asking the active tab for its live tier status just because the tab URL already identifies AI Studio or Gemini.

**Why this rule exists:** Saving a preset edit under "This tier only" left the old base model (`Gemini 4 Hydrogen`) in storage while the floating pill showed the tier override (`Gemini Helium`), causing the popup and pill to disagree—see [Issue #01](issues/resolved/issue-01-popup-ignores-tier-overrides.md).

## Paid-Model Access & Automatic Fallback

**What it does (Happy Path)**
- Accounts without the per-account **Allow "Paid" Models** toggle automatically skip paid-badged AI Studio models and try user-configured backup models first, then an available free model.
- Auto-fallback switches the active page temporarily without overwriting the user's saved preset.

**What it must NEVER do**
- Must never overwrite a saved preset merely because a model is temporarily locked or paid-only on one account.

## Release & Version Consistency

**What it does (Happy Path)**
- Every release bumps the version together across package metadata, build script, userscript header, core script, and both browser manifests, builds from one source, runs the regression suite, and publishes matching release packages.

**What it must NEVER do**
- Must never publish a release with mismatched version numbers between the userscript, Chrome extension, and Firefox extension.
