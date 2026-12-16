# Test Report — Gemini AI (`anp-17-gemini-ai`)

**Date:** 2026-12-15 · **Runner:** Jest (node environment, ESM via `--experimental-vm-modules`) · **Mocking:** Amplenote `app.*` factory mocks + stubbed global `fetch` (REST and page/image fetches routed by URL). No live Amplenote/Gemini calls.

| Metric              | Result                        |
|:--------------------|:------------------------------|
| Total test suites   | 22 ✅                         |
| Total tests         | 200                           |
| Passed              | 200 ✅                        |
| Failed              | 0 ❌                          |
| Skipped             | 0 ⚠️                         |
| Confidence Score    | 8/10                          |
| Regression Coverage | Yes                           |

**Confidence rationale:** all four test types (happy path, edge cases, error handling, regression) are present and green across every module, but verification is unit/mock-level only — no live Amplenote or Gemini integration coverage (the embed page script is asserted as a string, not executed in a browser), hence 8 rather than 9–10.

## Suite breakdown

| Suite | Tests | Focus |
|---|---|---|
| `gemini-ai.test.js` | 8 | Entry shape (all 16 hooks, original sub-action labels, suggest check/run form), renderEmbed delegation, validateSettings |
| `constants.test.js` | 14 | Model catalog order/ids, legacy filtering, Gemma 4 presence, fresh-object options, prompt-type lists, energy levels |
| `markdown.test.js` | 9 | `cleanMarkdown` regex chain, footnote AI-summary merge (append/replace) |
| `promptBuilder.test.js` | 13 | Field builders, standard prompt (defaults, overrides, short-default variant, energy), footer assembly, promptLine override |
| `responseFilename.test.js` | 3 | Timestamped filename format |
| `webText.test.js` | 8 | HTML stripping (regex fallback path under node), entity decoding, truncation |
| `scheduling.test.js` | 14 | Quarter-hour/daytime math, duration clamps, free-slot search, heuristic ordering + non-overlap, Gemini-proposal validation |
| `geminiClient.test.js` | 14 | REST URL/header/body shapes, thought filtering, systemInstruction omission, inlineData passthrough, JSON config, grounding tool + queries, 429 retry, error mapping, missing key |
| `amplenoteApi.test.js` | 11 | Case-insensitive settings access, cancel/error alerts (truncation), cleaned-content fetch, response dialog plumbing, save branches |
| `webFetch.test.js` | 15 | URL predicates (private/credentialed blocking), fetch routing (HTTPS direct vs HTTP proxy-only), byte caps, mime helpers, base64 |
| `selectedText.test.js` | 7 | Replace returns text, Copy/New Note footers, cancel, dialog-dismiss regression |
| `insertPrompt.test.js` | 5 | Insert returns clean text (live branch), short-default footer, cancel/dismiss |
| `noteHandlers.test.js` | 6 | Note cleaning in prompt, preserved footer quirk, multi-note parallel fetch order, no-`undefined` regression |
| `generalAndGrounding.test.js` | 9 | Preset prefill, re-run plugin link, grounding confirm gate, fields-in-prompt + no `[object Object]` regressions |
| `taskHandlers.test.js` | 6 | Task prompt details, link-back onto task, eventOption load/null/rejection paths |
| `imageAndLink.test.js` | 8 | Vision inlineData + footer mode, OCR fallback, Update Caption; page fetch + footnote inclusion, Update Footnote, fetch-fail fallback |
| `noteNameTag.test.js` | 5 | Name/tag apply flow, name-list prompt (no whole-note JSON), content mode, parse-failure guard, cancels |
| `dailyJotPlan.test.js` | 6 | Jot insert, new-note link UUID regression, missing-UUID guard, energy/time prompt |
| `suggestHandlers.test.js` | 12 | Scheduling check gates, heuristic progressive path, dismissed exclusion, Gemini validation/fallback; target-note ranking, caching, passthrough |
| `linkTarget.test.js` | 11 | Preset parsing, sanitization regressions (model allowlist, 5k cap), dialog completion, validateSettings units |
| `pluginCall.test.js` | 9 | Deny-by-default caller allowlist (UUID + source token), prompt cap, 30/min rate limiter, embed `{text}`/`{error}` wrapping |
| `geminiChatEmbed.test.js` | 7 | Embed HTML structure/escaping posture, hover/disabled styles, opener success/fallback/failure |

## Regression coverage — specific past bugs locked in

- `imageText` footer `ReferenceError` (`energyLevels`) — flow completes and saves; footer asserts vision mode.
- Wrong-variable dialog checks (`!result` instead of `!result2`) in selectedText / insertPrompt / grounding / dailyJot — dismissing the response dialog saves/inserts nothing.
- Grounding ignoring collected prompt fields and saving `[object Object]` — prompt body and saved content asserted.
- Multi-note `undefined#0000#` prefix — asserted absent; selection order preserved under out-of-order fetch completion.
- Daily Jot new-note link pointing at the Jot's own UUID — asserted to use the new note's UUID; missing-UUID guard replaces the unguarded `[0].uuid` crash.
- Note Name Tag prompting with stringified whole notes and undefined decide-options on parse failure — prompt now carries name lists; failure alerts and applies nothing.
- Security-pass controls: private-host/credential URL blocking, HTTP-proxy-only routing, prompt-guard sandwich, linkTarget preset sanitization, `onPluginCall` allowlist + limits.
- Prettify-pass items: embed hover/disabled styles, `promptInput`/`modelSelect` naming, named constants behavior (300-char explanation cap).

## Findings during development (first run: 195/200)

Three failures were wrong test expectations (blank-line stripping is by design in `cleanMarkdown`; the formatted task-link string; a malformed filename assertion) — tests corrected. Two were genuine source nits exposed by the new tests and fixed in source (behavior otherwise unchanged):

1. `lib/api/webFetch.js` — `mimeTypeFromUrl` returned `undefined` (not documented `null`) for unmapped extensions → `|| null`.
2. `lib/utils/scheduling.js` — `taskDurationSec` treated `startAt: 0` as unset via falsy guard → nullish check.

## Artifacts & re-run

- Raw Jest output: `gemini-ai.test.log` (this folder)
- Plaintext summary: `gemini-ai.test.txt` (this folder)
- Re-run: `$env:NODE_OPTIONS = "--experimental-vm-modules"; npx jest "anp-17-gemini-ai/test" --verbose`

➡️ All tests pass — hand off to **`anp-bundle`**, then `anp-release-prep`. Remember to commit the `test/` files: they are the source of truth for verification before bundling.
