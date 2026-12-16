# Test Report — Gemini AI (`anp-17-gemini-ai`)

**Date:** 2026-12-16 · **Runner:** Jest (node environment, ESM via `--experimental-vm-modules`) · **Mocking:** Amplenote `app.*` factory mocks + stubbed global `fetch` (REST and page/image fetches routed by URL). No live Amplenote/Gemini calls.

| Metric              | Result                        |
|:--------------------|:------------------------------|
| Total test suites   | 22 ✅                         |
| Total tests         | 252                           |
| Passed              | 252 ✅                        |
| Failed              | 0 ❌                          |
| Skipped             | 0 ⚠️                         |
| Confidence Score    | 8/10                          |
| Regression Coverage | Yes                           |

**Confidence rationale:** all four test types (happy path, edge cases, error handling, regression) are present and green across every module, but verification is unit/mock-level only — no live Amplenote or Gemini integration coverage (the embed page script is asserted as a string, not executed in a browser), hence 8 rather than 9–10.

## Suite breakdown

| Suite | Tests | Focus |
|---|---|---|
| `gemini-ai.test.js` | 8 | Entry shape (all 16 hooks, original sub-action labels, suggest check/run form), renderEmbed delegation, validateSettings |
| `constants.test.js` | 15 | Model catalog order/ids, legacy filtering, Gemma 4 presence, fresh-object options, capability filtering (grounding/jsonSchema), prompt-type lists, energy levels |
| `markdown.test.js` | 12 | `cleanMarkdown` regex chain + null-safety, footnote AI-summary merge (append/replace, line-anchored heading, trailing headed sections preserved) |
| `promptBuilder.test.js` | 15 | Field builders + capability filtering, standard prompt (defaults, overrides, short-default variant, energy, coercion), footer assembly, promptLine override |
| `responseFilename.test.js` | 5 | Timestamped filename format (UTC-consistent date+time, zero-padding, invalid-date fallback) |
| `webText.test.js` | 9 | HTML stripping (regex fallback path under node), named + numeric/hex entity decoding, truncation |
| `scheduling.test.js` | 19 | Quarter-hour/daytime math, duration clamps, free-slot search, heuristic ordering + non-overlap + deadline bound, Gemini-proposal validation (duplicates, duration reservation, daytime/window/deadline, fractions) |
| `geminiClient.test.js` | 18 | REST URL/header/body shapes, thought filtering, systemInstruction omission, inlineData passthrough, JSON config, grounding tool + queries, 429 retry, error mapping (401/403/blocked finish reasons), timeout non-retry, null-part filtering, missing key |
| `amplenoteApi.test.js` | 13 | Case-insensitive settings access, cancel/error alerts (truncation, rejection-safe), cleaned-content fetch, response dialog plumbing, save branches + oversized-response guard |
| `webFetch.test.js` | 21 | URL predicates (private/credentialed/trailing-dot/mapped-IPv6/CGNAT blocking), fetch routing (HTTPS direct error not masked by proxy, HTTP proxy-only), byte caps + reader cleanup, mime fallback/magic-byte sniffing, base64 |
| `selectedText.test.js` | 8 | Replace returns text, Copy/New Note footers, cancel, dialog-dismiss regression, prompt/save rejection handling |
| `insertPrompt.test.js` | 6 | Insert returns clean text (live branch), short-default footer, cancel/dismiss, prompt rejection handling |
| `noteHandlers.test.js` | 7 | Note cleaning in prompt, preserved footer quirk, multi-note parallel fetch order, no-`undefined` regression, no-selection guard |
| `generalAndGrounding.test.js` | 14 | Preset prefill (incl. extended fields), re-run plugin link + Markdown-safe parentheses encoding, grounding confirm gate, model capability filter, fields-in-prompt + no `[object Object]` regressions, blank input guard |
| `taskHandlers.test.js` | 7 | Task prompt details, latest-task link-back, eventOption load/null/rejection paths, stale/deleted task warning |
| `imageAndLink.test.js` | 10 | Vision inlineData + footer mode, OCR fallback, Update Caption; page fetch + footnote inclusion, Update Footnote, fetch-fail fallback, invalid URL guard, null link fields |
| `noteNameTag.test.js` | 10 | Name/tag apply flow, name-list prompt (no whole-note JSON), content in all content modes, Keep/Keep short-circuit, single-field scalar decide, empty-choices/missing-note guards, cancels |
| `dailyJotPlan.test.js` | 7 | Jot insert (heading newline, clean insert at end), new-note link UUID regression, missing-UUID guard, string-handle shorthand, energy/time prompt |
| `suggestHandlers.test.js` | 14 | Scheduling check gates, heuristic progressive path, dismissed exclusion, Gemini validation + partial-result merge/fallback; target-note ranking, metadata-sensitive cache, passthrough |
| `linkTarget.test.js` | 15 | Preset parsing, sanitization regressions (model/promptSelect allowlists, caps, already-decoded JSON, array fallback, optional fields), dialog completion, validateSettings units |
| `pluginCall.test.js` | 12 | Deny-by-default caller allowlist (UUID case-insensitive + source token), prompt cap/blank rejection, 30/min rate limiter, model allowlist fallback, systemInstruction cap, embed `{text}`/`{error}` wrapping |
| `geminiChatEmbed.test.js` | 7 | Embed HTML structure/escaping posture, promise-wrapped host call, hover/disabled styles, opener success/fallback (false/undefined)/failure |

## Regression coverage — specific past bugs + audit fixes locked in

- Audit pass 2026-12-16 (52 new tests): outer `try/catch` in selectedText/insertPrompt; image MIME fallback (`application/octet-stream` + URL extension, magic-byte sniff, HTML rejection); daily-jot heading newline; UTC-consistent filename; Markdown-safe re-run link parentheses; noteNameTag content modes / Keep-Keep short-circuit / single-field decide; timeout non-retry; scheduling duplicate-task, duration-reservation, daytime/window/deadline/fraction validation; URL predicate trailing-dot/IPv4-mapped-IPv6/CGNAT/expanded-loopback blocking; unbounded-input caps; noteNameTag filter fixes; no `findNote` after `createNote` + stale-task re-fetch; cleanMarkdown null-safety; footnote trailing-section preservation; linkTarget promptSelect allowlist; pluginCall model/systemInstruction validation; deprecated `insertContent` alias replaced; partial Gemini scheduling merge; capability-filtered model pickers; cache key metadata; embed promise guard; numeric entity decoding.
- `imageText` footer `ReferenceError` (`energyLevels`) — flow completes and saves; footer asserts vision mode.
- Wrong-variable dialog checks (`!result` instead of `!result2`) in selectedText / insertPrompt / grounding / dailyJot — dismissing the response dialog saves/inserts nothing.
- Grounding ignoring collected prompt fields and saving `[object Object]` — prompt body and saved content asserted.
- Multi-note `undefined#0000#` prefix — asserted absent; selection order preserved under out-of-order fetch completion.
- Daily Jot new-note link pointing at the Jot's own UUID — asserted to use the new note's UUID; missing-UUID guard replaces the unguarded `[0].uuid` crash.
- Note Name Tag prompting with stringified whole notes and undefined decide-options on parse failure — prompt now carries name lists; failure alerts and applies nothing.
- Security-pass controls: private-host/credential URL blocking (plus new bypasses), HTTP-proxy-only routing, prompt-guard sandwich, linkTarget preset sanitization, `onPluginCall` allowlist + limits.
- Prettify-pass items: embed hover/disabled styles, `promptInput`/`modelSelect` naming, named constants behavior (300-char explanation cap).

## Findings during development (this pass)

- All 13 initial failures were expected-contract updates (UTC filenames, `insertNoteContent`, daily-jot `atEnd`, combined noteNameTag alert, partial scheduling merge), not regressions.
- All 252 tests pass; ESLint clean; bundle rebuilt (`build/gemini-ai.compiled.js`).

## Artifacts & re-run

- Raw Jest output: `gemini-ai.test.log` (this folder)
- Plaintext summary: `gemini-ai.test.txt` (this folder)
- Re-run: `$env:NODE_OPTIONS = "--experimental-vm-modules"; npx jest "anp-17-gemini-ai/test" --verbose`

➡️ All tests pass — hand off to **`anp-bundle`**, then `anp-release-prep`. Remember to commit the `test/` files: they are the source of truth for verification before bundling.
