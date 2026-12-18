# Decisions & Open Reviews

Deliberate trade-offs, rejected alternatives, and explicitly open/tentative calls.

## 1. Keep user-saved AI Studio `Gemini Hydrogen` presets intact

- **Status:** Accepted
- **Reasoning & Owner's Analogy:** Hydrogen was completely removed from Gemini Web (replaced by Helium), so migrating Gemini presets is safe. On AI Studio, Hydrogen is still present as a free model, so only the *default* preset should switch to `Gemini Helium`; users who explicitly saved `Gemini Hydrogen` on AI Studio keep their choice.
- **When to Revisit:** If Google removes or deprecates `gemini-4-hydrogen` from AI Studio.

## 2. Gemini Web model lookup checks name before internal mode ID

- **Status:** Accepted
- **Reasoning:** Google may either reuse an existing `data-mode-id` for a replacement model or issue a new ID for a renamed model. Preferring a name match when the ID's sublabel disagrees—while falling back to ID match if no name matches—protects presets from both kinds of change.
- **When to Revisit:** If Google localizes `.sublabel` model names on non-English Gemini UIs so English names no longer match.

## 3. Keep Firefox `strict_min_version` at `128.0` for now

- **Status:** Tentatively accepted — Explicitly Undecided
- **Reasoning:** Firefox Add-ons automated validation reports 2 non-blocking warnings because `data_collection_permissions` was introduced in Firefox 140 / Android 142 while `strict_min_version` is `128.0`. Leaving `128.0` preserves compatibility with older Firefox builds until AMO requires bumping it.
- **Anti-Bias / Reconsideration Trigger:** Revisit if AMO rejects a future submission over these warnings or when Firefox 140+ becomes the baseline minimum; do not assume `128.0` was a permanent decision.

## 4. Keep store publish credentials local-only in `.env`

- **Status:** Accepted
- **Reasoning:** Store API keys and OAuth tokens are stored strictly in a gitignored local `.env` file and read by `scripts/publish.mjs` so credentials are never committed to Git or exposed in chat transcripts.
- **When to Revisit:** If switching releases to GitHub Actions CI/CD using encrypted repository secrets.
