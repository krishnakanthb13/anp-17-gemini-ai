# Audit & Remediation — anp-17-gemini-ai

**Audit date:** 2026-12-16  
**Status:** ✅ **ALL FINDINGS FIXED** — original audit grouped 10 High / 22 Medium / 14 Low; remediation tracks the split fixes as 14 High / 24 Medium / 14 Low/Polish items, all addressed.  
**Verification:** Jest 22 suites / **252 tests passed** (up from 22/200; +52 tests), 0 failed; ESLint clean; bundle rebuilt (`node esbuild.js 17`) and re-swept for SDK/CDN/dangerous-API references.

**Scope:** `gemini-ai.js`, all 29 files under `lib/`, `test/`, docs, and cross-checks against `amplenote_references`.  
**Docs updated:** `README.md`, `CODE_DOCUMENTATION.md`, `DESIGN_PHILOSOPHY.md`, `SECURITY.md` (new 2026-12-16 audit pass), `test/gemini-ai.test.{md,txt,log}`, this file.

---

## Summary

| Severity | Count | Status |
| :--- | :---: | :--- |
| High (correctness / integrity) | 14 | ✅ 14 fixed |
| Medium | 24 | ✅ 24 fixed |
| Low / Polish | 14 | ✅ 14 fixed |
| Regression tests added | 52 | ✅ all passing |

No hardcoded secrets, `eval`/`innerHTML`, remote code execution, or third-party SDK execution was found before or after. Residual risks (prompt injection as model-level instruction, DNS rebinding, third-party data transmission by design) remain documented in `SECURITY.md`.

---

## High — Bugs / Correctness / Integrity (all FIXED)

### H1. `selectedText.js` and `insertPrompt.js` missing outer `try/catch` — ✅ FIXED
- Wrapped the entire handler body (prompt, generation, response dialog, save) in one `try/catch` → `alertGeminiError`, preserving the `return null` return-value contract.
- Tests: `selectedText.test.js` (prompt rejection + save rejection), `insertPrompt.test.js` (prompt rejection).

### H2. `fetchImageBytesAsBase64` discarded extension fallback on generic Content-Type — ✅ FIXED
- MIME selection is now: magic-byte sniff (PNG/JPEG/GIF/WebP) → supported header MIME → URL-extension fallback; normalizes `image/jpg` to `image/jpeg`; rejects `text/html` bodies.
- Tests: `webFetch.test.js` (`application/octet-stream` + `.png`, magic-byte sniff, HTML rejection, `image/jpg`).

### H3. `dailyJotPlan` heading glued to the AI response — ✅ FIXED
- Heading now ends with `\n\n` before the generated plan; `Insert` writes heading+plan without the Input Details footer, and appends with `{ atEnd: true }`.
- Tests: `dailyJotPlan.test.js` (asserts `**\n\nDAY PLAN`, no footer on insert).

### H4. `makeResponseFilename` mixed UTC date with local time — ✅ FIXED
- Both YYMMDD and HHMMSS now come from the same UTC ISO instant; invalid `Date` falls back to now.
- Tests: rewritten `responseFilename.test.js` with deterministic UTC instants and invalid-date case.

### H5. Re-run links broke on `)` in prompt text — ✅ FIXED
- `buildRerunLink` percent-encodes `! ' ( ) *` after `encodeURIComponent`; Markdown link terminates correctly.
- Tests: `generalAndGrounding.test.js` (parentheses encoding + decode round-trip).

### H6. `noteNameTag` content modes omitted note content — ✅ FIXED
- `nametagcontent` and `existtagcontent` prompts now include `Content: ${cleanedMarkdown}` (capped/truncated); copy/typos cleaned (`JavaScript`, `Available`, etc.).
- Tests: `noteNameTag.test.js` (content appears in both content modes).

### H7. `noteNameTag` empty keep-keep call / empty radio options — ✅ FIXED
- Short-circuits when both name and tags are `Keep` (no filterNotes, no Gemini). Decide dialog only includes requested fields that have choices, always with a `Keep current` default; handles single-field scalar decide result; alerts when model returns no usable choices; single combined result alert.
- Tests: `noteNameTag.test.js` (keep/keep, single requested field + scalar result, no usable choices, missing note).

### H8. Timeouts retried as status 504 (~90 s) — ✅ FIXED
- AbortError mapped to status 504 with `code: "TIMEOUT"`; retry loop skips TIMEOUT. Added `Retry-After` support (capped 5 s) for 429/5xx.
- Tests: `geminiClient.test.js` (timeout fetch called once).

### H9. `validateGeminiSuggestions` validation holes — ✅ FIXED
- Duplicate `taskUUID` rejected (`seenTaskUUIDs`); invalid `endAt` validated before overlap check; omitted/invalid `endAt` reserves `taskDurationSec` for the task; `startAt` undefined falls back to `nowSec`; fractional starts rejected; local daytime (`06:00–22:00` local, must end before 22:00) and task deadline validated; overlap uses effective interval.
- Tests: `scheduling.test.js` (duplicates, duration reservation, fractional/out-of-daytime/pre-window, deadline); `suggestHandlers.test.js` updated for partial merge.

### H10. `isPublicHttpUrl` SSRF-predicate bypasses — ✅ FIXED
- Strips trailing dots (`localhost.`, `127.0.0.1.`), rejects IPv4-mapped IPv6 (`::ffff:*`), `::`, `::1`, expanded all-zero loopback forms, IPv6 multicast, CGNAT `100.64/10`, benchmark `198.18/15`, `192.0.0.0/24`, `>=224` IPv4; adds octet range check.
- Tests: `webFetch.test.js` (trailing-dot, `[::ffff:127.0.0.1]`, `[::]`, expanded loopback, CGNAT/benchmark/192.0.0/multicast).

### H11. Direct HTTPS HTTP error was masked by CORS-proxy retry — ✅ FIXED
- `fetchWithFallbacks` returns `null` when a direct HTTPS request reaches the server with a non-OK status; proxy is used only on network/CORS exceptions or plain-HTTP targets.
- Tests: `webFetch.test.js` (direct 403 does not call proxy).

### H12. Stream reader not cancelled on read error — ✅ FIXED
- `readBytesWithCap` cancels the reader on overflow and on exceptional reads.
- Tests: `webFetch.test.js` (reader cancel on rejected read).

### H13. Note writes used deprecated `app.insertContent` alias / no 100k guard — ✅ FIXED
- `saveAiResponse`, `taskAnalysis`, and `dailyJotPlan` use `app.insertNoteContent`; `saveAiResponse` throws a clear error for >100k responses before creating an empty note.
- Tests: `amplenoteApi.test.js` (insertNoteContent + oversized response), mocks updated across suites.

### H14. `findNote` after `createNote` crash risk in task/jot linking — ✅ FIXED
- Uses the UUID returned by `createNote` directly; `taskAnalysis` re-fetches the task before linking and alerts when missing or `updateTask` returns false.
- Tests: `taskHandlers.test.js` (latest content used, missing task, `updateTask=false`), `dailyJotPlan.test.js` (new-note insert + link assertions).

---

## Medium — Edge Cases / Robustness / Security-Adjacent (all FIXED)

### M1. Unbounded prompt sizes — ✅ FIXED
- Note/selection caps via `truncateText` (100k chars; multi-note 50k/note; noteNameTag 50k; image caption/OCR 20k; link footnote 20k); scheduling prompt caps 50 tasks × 500 chars; `pluginCall` caps systemInstruction at 10k.
- Tests: prompt builder coercion/caps, `pluginCall.test.js` systemInstruction length, input truncation covered by helper tests.

### M2. `multiNote` accepted zero selected notes — ✅ FIXED
- Alerts and returns before second dialog/Gemini when no slot is filled.
- Test: `noteHandlers.test.js`.

### M3. `noteNameTag` `filterNotes` issues — ✅ FIXED
- Null-checks `findNote`; replaces undocumented `group: "^vault"` with client-side `!note.vault` filtering; guards missing `tags`; sequential per-tag fetches (no unbounded fan-out) and only fetches when the selected mode needs names/tags.
- Tests: `noteNameTag.test.js` (missing note, content modes).

### M4. Unnecessary `findNote` / ignored boolean results — ✅ FIXED (see H14).

### M5. `cleanMarkdown` crashed on null/undefined — ✅ FIXED
- Coerces input with `String(markdown ?? "")`.
- Test: `markdown.test.js`.

### M6. `mergeAiSummaryIntoFootnote` truncated user content/heading collisions — ✅ FIXED
- Line-anchored `/^### AI Summary[ \t]*$/m` match; preserves headed user sections after the AI summary on re-run.
- Tests: `markdown.test.js` (trailing headed sections, substring non-match).

### M7. `linkTarget` preset validation incomplete — ✅ FIXED
- `promptSelect` allowlisted to `SELECTED_TEXT_PROMPT_TYPES`; additional preset fields sanitized/capped; JSON arrays fall back to plain text; raw/already-decoded JSON tried before percent-decoding to avoid double-decode corruption. Optional preset fields prefill the general dialog.
- Tests: `linkTarget.test.js` (4 new regressions), `generalAndGrounding.test.js` (extended field prefill + rerun preservation).

### M8. `pluginCall` arbitrary model ids / unbounded systemInstruction — ✅ FIXED
- Model allowlist with default fallback; systemInstruction capped at 10k; whitespace-only prompts rejected; UUID allowlist matching case-insensitive while source tokens stay exact; errors capped at 300 chars.
- Tests: `pluginCall.test.js`.

### M9. Deprecated `insertContent` alias / 100k insert throws — ✅ FIXED (see H13).

### M10. `suggestScheduledTasks` dropped heuristic suggestions on partial Gemini response — ✅ FIXED
- Validated Gemini suggestions are merged with heuristic slots (computed against the validated intervals as busy) for uncovered tasks.
- Tests: `suggestHandlers.test.js` (partial merge + all-invalid fallback).

### M11. `suggestTaskTargetNotes` stale cache — ✅ FIXED
- Cache key now includes candidate UUIDs + names + tags (task text changes already keyed); dedupes/trims parsed UUIDs.
- Test: `suggestHandlers.test.js` (rename causes re-fetch).

### M12. Grounding model picker allowed incompatible models — ✅ FIXED
- Model catalog gained `capabilities` flags; `buildModelOptions(capability)` filters; grounding and JSON-schema (noteNameTag) model fields filter out Gemma models. Documented Gemma capability assumptions in `models.js`/README.
- Tests: `constants.test.js`, `promptBuilder.test.js`, `generalAndGrounding.test.js`.

### M13. Daily-jot Insert had footer + inserted at top — ✅ FIXED
- Insert is clean (heading + plan), appended with `{ atEnd: true }`; Copy/New Note retain the footer; link also appended at end.
- Tests: `dailyJotPlan.test.js`.

### M14. Unawaited alerts / stale error log text — ✅ FIXED
- `alertCancelled`/`alertGeminiError` use rejection-safe `safeAlert`; log message updated to `"Gemini AI failed:"`.
- Tests: `amplenoteApi.test.js` (rejected alert does not produce unhandled rejection).

### M15. Missing-note handling — ✅ FIXED
- `noteNameTag` alerts `"Could not load that note."`; `getCleanedNoteContent`/`cleanMarkdown` null-safe; other handlers surface host errors through outer catch.
- Test: `noteNameTag.test.js`.

### M16. `generalText` empty prompt / lossy re-run preset — ✅ FIXED
- Blank input alerts without calling Gemini; re-run preset now stores systemInstruction/context/constraint/format/tone/additional fields (sanitized/capped on parse) and prefills them.
- Tests: `generalAndGrounding.test.js`, `linkTarget.test.js`.

### M17. `handleLinkAnalysis` edge cases — ✅ FIXED
- Null `href`/`description` coerced to `""`; edited URL validated as http(s) before fetching (alert otherwise); empty URL allows footnote-only analysis; footnote capped at 20k.
- Tests: `imageAndLink.test.js` (invalid URL, null fields).

### M18. `handleImageText` edge cases — ✅ FIXED
- Missing fields normalized; caption/OCR capped at 20k; footer never prints `undefined`.
- Tests: existing image vision/fallback + webFetch MIME tests.

### M19. `webFetch` robustness gaps — ✅ FIXED
- Reader cleanup (H12); removed inconsistent `avif` mapping; direct HTTP errors not proxied; magic-byte sniffing + HTML rejection; charset limitation documented in code/docs.
- Tests: `webFetch.test.js`.

### M20. `geminiClient` error-mapping/retry nuances — ✅ FIXED
- 403 includes upstream message or permission/billing explanation; timeout non-retry; `Retry-After` honored; additional finish reasons (`BLOCKLIST`, `PROHIBITED_CONTENT`, `SPII`, `MALFORMED_FUNCTION_CALL`); null parts filtered.
- Tests: `geminiClient.test.js`.

### M21. `geminiChatEmbed` minor robustness — ✅ FIXED
- Host call wrapped in `Promise.resolve().then(...)`; falsy opener results show fallback alert; public-note embed trust documented as a check item in SECURITY residual considerations.
- Tests: `geminiChatEmbed.test.js`.

### M22. Task analysis stale data / duplicate links — ✅ FIXED
- Re-fetches the task before linking; uses latest content; warns when task missing or update returns false.
- Tests: `taskHandlers.test.js`.

### M23. Error/input validation consistency — ✅ FIXED
- Grounding rejects blank input; link URL validated; image/link null fields coerced; scheduling prompt states local timezone/daytime rule; heuristic respects deadlines.
- Tests: `generalAndGrounding.test.js`, `imageAndLink.test.js`, `scheduling.test.js`.

### M24. Model compatibility metadata — ✅ FIXED
- `capabilities` flags on every catalog model + capability-aware filtering (see M12); docs note rate-limit labels are approximate and should be refreshed with Google quotas.

---

## Low / Polish (all FIXED)

- **L1** `noteNameTag` prompt/schema wording cleaned (`JavaScript`, content/tag copy, schema comment removed). ✅
- **L2** `noteNameTag` emits one combined result alert instead of two sequential alerts. ✅
- **L3** `noteNameTag` choice options deduped case-insensitively and capped at 100 chars. ✅
- **L4** `makeResponseFilename` invalid-Date fallback; same-second collisions remain acceptable by design. ✅
- **L5** `buildStandardPrompt`/`buildPromptDetailsLine` coerce missing promptSelect/energy/null safely. ✅
- **L6** `getSettingValue` nullish values (`value == null ? "" : String(value)`); validateSettings unchanged (non-empty check is sufficient). ✅
- **L7** `pluginCall` nullish-first extraction, whitespace rejection, error slicing, UUID case-insensitivity; module-level cache/limiter persistence documented. ✅
- **L8** `busyIntervalsOf` nullish `startAt/endAt` check (epoch 0 safe); heuristic deadline bound; scheduling prompt adds local daytime/timezone. ✅
- **L9** `extractTextFromHtml` regex fallback decodes numeric + hex entities. ✅
- **L10** `updateLink`/`updateImage` availability guards already present; stale-context failures surface via outer catch. ✅
- **L11** `models.js` capability flags + docs note that RPM/RPD labels are approximate. ✅
- **L12** `generalText`/`groundingSearch` blank input rejected; grounding decline remains silent-by-choice. ✅
- **L13** Regression test gaps filled (+52 tests across all suites; see `test/gemini-ai.test.md`). ✅
- **L14** Bundle rebuilt (`build/gemini-ai.compiled.js`); reports regenerated (`test/gemini-ai.test.{md,txt,log}`). ✅

---

## Files Changed

- **lib/api:** `geminiClient.js`, `webFetch.js`, `amplenoteApi.js`
- **lib/constants:** `models.js`
- **lib/utils:** `markdown.js`, `promptBuilder.js`, `scheduling.js`, `webText.js`, `responseFilename.js`
- **lib/features:** `selectedText.js`, `insertPrompt.js`, `noteNameTag.js`, `multiNote.js`, `noteAnalysis.js`, `dailyJotPlan.js`, `taskAnalysis.js`, `imageText.js`, `linkAnalysis.js`, `generalText.js`, `linkTarget.js`, `groundingSearch.js`, `pluginCall.js`, `suggestScheduledTasks.js`, `suggestTaskTargetNotes.js`, `geminiChatEmbed.js`
- **tests:** updated 21 of 22 suites (all except the entry `gemini-ai.test.js`) and added 52 regression tests (200 → 252 passing across the full 22-suite run)
- **docs:** `README.md`, `CODE_DOCUMENTATION.md`, `DESIGN_PHILOSOPHY.md`, `SECURITY.md`, `test/gemini-ai.test.{md,txt,log}`, `ds.md`
- **build:** `build/gemini-ai.compiled.js` regenerated

---

## Verification Commands

```powershell
# Tests (252/252 pass)
$env:NODE_OPTIONS = "--experimental-vm-modules"; npx jest "anp-17-gemini-ai/test" --verbose

# ESLint (clean)
npx eslint "anp-17-gemini-ai/**/*.js"

# Rebuild bundle
node esbuild.js 17
```

## Residual Risks (documented, not code-fixable)

- Prompt injection in generative features remains a model-level mitigation (guard sandwich + user-reviewed writes + code validation).
- DNS rebinding (public hostname resolving to private IP with valid cert) cannot be excluded client-side; browser Private-Network-Access applies.
- Content/images are sent to Google Gemini with the user's own API key — the plugin's purpose, disclosed in dialogs.
- Verify empirically in Amplenote if `onPluginCall`'s "limited app" exposes `app.settings` on all clients (allowlist/key read fails closed if absent) and whether `renderEmbed` can be shown on public notes with `onEmbedCall` active.
