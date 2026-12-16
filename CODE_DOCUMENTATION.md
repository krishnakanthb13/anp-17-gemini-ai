# Technical Architecture & Code Documentation: Gemini AI

**Plugin Identifier**: `anp-17-gemini-ai` **API References**: [Gemini generateContent REST](https://ai.google.dev/api/generate-content), [Amplenote plugin API](https://www.amplenote.com/help/developing_amplenote_plugins), [CORS proxy](https://plugins.amplenote.com/cors-proxy) **Bundle Target**: `build/gemini-ai.compiled.js` (IIFE format, ~91 KB)

---

## 1. System Overview

Sixteen Amplenote entry points funnel into three layers. Feature handlers own dialogs and per-action prompt choices; `lib/api/` owns every network and host call; `lib/utils/` + `lib/constants/` are pure and unit-testable without mocks.

```
        Amplenote surfaces (selection · notes · tasks · calendar · image · link · jot · embeds · other plugins)
                            │
   ┌────────────────────────┴────────────────────────┐
   ▼                                                  ▼
gemini-ai.js (16 hooks)                    lib/features/* (dialogs, prompts, actions)
   │                                                  │
   │              ┌───────────────────┬───────────────┴───────────────┐
   │              ▼                   ▼                               ▼
   │     lib/api/geminiClient   lib/api/webFetch          lib/api/amplenoteApi
   │     Gemini REST (fetch,    page/image fetch          app.* wrappers:
   │     key header, timeout,   (proxy fallback,          settings, alerts,
   │     retry, error mapping)  public-host gate,         cleaned content,
   │              │             capped streaming)         save-response
   │              └───────┬──────┴───────────────┬───────────────┘
   │                      ▼                      │
   └────────────▶ lib/utils/* (pure: promptBuilder, scheduling,
                                markdown, webText, responseFilename)
                                lib/constants/* (model catalog, prompt option lists)
```

**Design invariants:**

- `lib/utils/` and `lib/constants/` never reference `app` — they are pure string/data transformations.
- All Gemini traffic goes through `lib/api/geminiClient.js`; all page/image fetching through `lib/api/webFetch.js`; note/clipboard writes through `lib/api/amplenoteApi.js` `saveAiResponse` (using `app.insertNoteContent`, with a pre-check for the 100k-char limit; task/daily-jot custom post-actions stay in their handlers).
- Every handler is async/await with one outer `try/catch` → `alertGeminiError`, so host rejections and API failures surface to the user instead of vanishing (including the initial prompt and save calls in `selectedText`/`insertPrompt`).
- Alerts are rejection-safe (`safeAlert` swallows failed `app.alert` promises) so error paths cannot create unhandled rejections.
- Inputs sent to the model are bounded (note/selection/multi-note/link-footnote/image-text caps with `truncateText`; scheduling prompt capped to 50 tasks × 500 content chars).

---

## 2. Component Specifications

### 2.1 `gemini-ai.js` (entry point)

A declarative mapping with no logic: 16 hooks — `replaceText`, `insertText`, `noteOption` (2), `imageOption`, `linkOption`, `taskOption`, `eventOption`, `appOption` (4), `dailyJotOption`, `suggestScheduledTasks`, `suggestTaskTargetNotes`, `validateSettings`, `linkTarget`, `onPluginCall`, `renderEmbed`, `onEmbedCall`. Handler bodies live in `lib/features/`, re-exported through `lib/features/index.js`.

### 2.2 `lib/constants/`

| File | Contents |
| :--- | :--- |
| `models.js` | `GEMINI_MODELS` catalog (standardized with anp-30-quotes; `legacy: true` = retired/shutting down; per-model `capabilities` for `systemInstruction`/`jsonSchema`/`grounding`/`vision`), `buildModelOptions(capability?)` (hides legacy, optionally filters by capability, fresh objects), `DEFAULT_GEMINI_MODEL = gemini-3.1-flash-lite`, `API_KEY_SETTING`, `TRUSTED_CALLERS_SETTING`, `GEMINI_BASE_URL`, `REPORT_TAG` |
| `prompts.js` | `DISCLAIMER`, `CANCELLED_MESSAGE`, shared extra dialog fields, and per-feature Prompting Type lists (selected-text, note/image, multi-note, task, insert, daily-jot, image, link) plus `ENERGY_LEVELS` — defaults preserved per handler |

### 2.3 `lib/api/geminiClient.js` — Gemini REST client

Direct `fetch` to `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with `x-goog-api-key`; no SDK is loaded or executed.

| Export | Contract |
| :--- | :--- |
| `generateText(app, {modelVariant, prompt, systemInstruction, safetySettings})` | Standard generation; `prompt` may be a string or REST parts array (text + `inlineData`); empty system instructions are omitted; returns extracted text (thought parts filtered) |
| `generateJsonText(app, {modelVariant, prompt, schema})` | Like above with `responseMimeType: application/json` + `responseSchema`; returns raw JSON text for the caller to parse/validate |
| `generateGroundedText(app, {modelVariant, prompt})` | Adds `googleSearchRetrieval` dynamic tool (threshold 0.7, no safety settings — parity with the SDK version); returns `{text, groundingQueries}` |
| `buildSafetySettings()` | Fresh 4-category `BLOCK_LOW_AND_ABOVE` array (anp-30 standard) |
| `buildNoteNameTagSchema()` | REST schema for `[{name, tag}]` name/tag proposals |
| `extractResponseText(data)` | Null-safe concatenation of non-thought text parts |
| `askGemini(app, {prompt, modelVariant, systemInstruction})` | Headless one-shot used by `onPluginCall`/embed |

Internals: 45 s `AbortController` timeout (marked `code: "TIMEOUT"` and **not retried**, so a timeout stays a single 45 s wait instead of ~90 s); 2 attempts with backoff on 429/5xx/network (status 0, honoring `Retry-After` up to 5 s), fast-fail otherwise; error mapping for 401 (key guidance), 403 (includes the upstream message when present), 429, prompt-block, and empty/`MAX_TOKENS`/`SAFETY`/`RECITATION`/`BLOCKLIST`/`PROHIBITED_CONTENT`/`SPII`/`MALFORMED_FUNCTION_CALL` responses; null/undefined prompt parts are filtered before sending.

### 2.4 `lib/api/amplenoteApi.js` — host wrappers

`getApiKey`/`getSettingValue` (case-insensitive settings reads, nullish-safe values), `alertCancelled`, `alertGeminiError` (logs + user alert, message capped at 300 chars; both alerts reject-safe via `safeAlert`), `getCleanedNoteContent`, `showAiResponse` (response dialog with caller-supplied actions), `saveAiResponse` (standard Copy / New-Note-with-navigate handling via `app.insertNoteContent`; rejects responses over 100k chars before creating an empty note).

### 2.5 `lib/api/webFetch.js` — page/image fetching

| Export | Contract |
| :--- | :--- |
| `isPublicHttpUrl(url)` | http/https only; blocks loopback, RFC1918, CGNAT (100.64/10), benchmark (198.18/15), 192.0.0.0/24, multicast/reserved (>=224), link-local, `.local/.internal/.home/.lan`, trailing-dot hosts (`localhost.`), IPv6 loopback/unspecified (`::`, `::1`, expanded zero forms), ULA/link-local/multicast, IPv4-mapped (`::ffff:*`), and credentialed URLs |
| `fetchPageText(url)` | Direct HTTPS first, then CORS proxy (plain HTTP: proxy only; a direct HTTP error is not masked by a proxy retry); strips HTML to text; caps body at 2 MB streamed (reader cancelled on overflow/error), text at 12k chars; `null` on any failure |
| `fetchImageBytesAsBase64(src)` | Same routing; caps at 10 MB; MIME chosen by magic-byte sniff first, then supported header MIME (normalizing `image/jpg`→`image/jpeg`), then URL extension (handles generic `application/octet-stream`); rejects HTML bodies; returns `{data, mimeType}` or `null` |
| `arrayBufferToBase64(buffer)` | Chunked encoding (Buffer fast-path, `btoa` chunked fallback) |

### 2.6 `lib/utils/` — pure helpers

| File | Key exports |
| :--- | :--- |
| `promptBuilder.js` | `buildModelField(default?, capability?)`, `buildPromptingTypeField`, `buildStandardPrompt` (incl. prompt-injection guard sandwich and `null`-safe coercion), `buildPromptDetailsLine`, `buildInputDetailsFooter`, `UNTRUSTED_CONTENT_*` |
| `markdown.js` | `cleanMarkdown` (comments/marks/blank lines; null/undefined-safe), `mergeAiSummaryIntoFootnote` (line-anchored heading match; replaces AI section in place while preserving headed user sections after it) |
| `scheduling.js` | `findFreeSlot`, `nextDaytime`, `taskDurationSec`, `buildHeuristicSuggestions` (deadline/urgency-ordered daytime slots bounded by `min(windowEnd, deadline)`), `validateGeminiSuggestions` (allowlist + duplicates + window + local daytime + task deadline + duration reservation when `endAt` omitted + no overlaps; integer starts only) |
| `webText.js` | `extractTextFromHtml` (DOMParser when available, regex fallback with named + numeric/hex entities), `truncateText` |
| `responseFilename.js` | `makeResponseFilename(prefix, date?)` → `PREFIX_YYMMDD_HHMMSS` (UTC consistently for date and time; invalid dates fall back to now) |

### 2.7 `lib/features/` — handlers by flow archetype

- **Dialog → generate → act** (`selectedText`, `noteAnalysis`, `multiNote`, `generalText`, `groundingSearch`, `taskAnalysis`, `dailyJotPlan`, `imageText`, `linkAnalysis`): prompt for model/prompting-type/extra fields, build prompt, generate, present response with Copy/New Note (+ feature actions), append the collapsible Input Details footer when saving. Inputs are bounded with `truncateText`; `generalText`/`groundingSearch` reject blank input; `multiNote` alerts when no note slots were filled; `groundingSearch` and `noteNameTag` model pickers are capability-filtered; `linkAnalysis` validates the URL is http(s) before fetching and coerces null link fields to ""; `imageText` coerces missing image fields/caps caption+OCR; `dailyJotPlan` accepts a bare string noteHandle, separates the heading with a blank line, appends Insert at end without the footer, and uses the returned UUID directly; `taskAnalysis` re-fetches the task before linking and warns when the task is gone or `updateTask` returns false.
- **Return-value actions** (`replaceText.Replace`, `insertText.Insert`): the handler *returns* the clean response text to Amplenote (selection replacement / cursor insertion); Copy/New Note path uses the footer-annotated version. Both run under an outer `try/catch` covering prompt, generation, dialog and save.
- **JSON-schema actions** (`noteNameTag`, `suggestScheduledTasks`, `suggestTaskTargetNotes`): structured output parsed defensively; every item validated in code before use (known UUIDs, duplicates rejected, duration reserved, local daytime/window/deadline checks, no overlaps; ranking allowlist + metadata-sensitive cache). `noteNameTag` includes content in `nametagcontent`/`existtagcontent`, short-circuits Keep/Keep without an API call, guards missing notes, dedupes/caps choices, handles a single-field scalar decide result, and emits one combined result alert. `suggestScheduledTasks` merges partial Gemini results with non-overlapping heuristic slots to cover remaining tasks.
- **Headless service** (`pluginCall`): `onPluginCall` (deny-by-default `Trusted Plugin Callers` allowlist, UUID match case-insensitive) and `onEmbedCall` share one bounded generation core (20k-char prompt cap, 10k systemInstruction cap, 30/min sliding-window limiter, model-id allowlist with default fallback, blank-prompt rejection, 300-char error cap).
- **Link-driven** (`linkTarget`): parses/sanitizes `plugin://` presets (model + promptSelect allowlists, 5k input cap, 2k field / 5k systemInstruction caps, accepts already-decoded JSON without double-decoding, arrays fall back to plain text) into the general-text dialog. General-text re-run links encode Markdown-unsafe characters (`! ' ( ) *`) and preserve system/context/constraint/format/tone/additional fields.
- **Embed** (`geminiChatEmbed`): static HTML string + `openSidebarEmbed` opener; all dynamic text rendered via `textContent`, model labels escaped; host call wrapped in `Promise.resolve().then(...)`; falsy opener results show the fallback alert.

---

## 3. Key Data Flows

- **Image vision:** Amplenote `image.src` bytes are fetched (HTTPS direct → CORS proxy; Amplenote image hosts are proxy-allowlisted), base64-capped at 10 MB, MIME sniffed/extension-fallback, and sent as an `inlineData` part with capped caption/OCR text. Unfetchable images degrade to caption+OCR text only; the saved footer records the mode.
- **Link analysis:** http(s) URL validated; page text is fetched and stripped (2 MB streamed cap → 12k char text cap), then sent with the URL and the existing Rich Footnote (capped at 20k chars). **Update Footnote** merges an `### AI Summary` section via `mergeAiSummaryIntoFootnote` (re-runs replace that section; headed user sections after it are preserved).
- **Scheduling:** heuristic daytime slots (bounded by deadlines) are pushed immediately via progressive `setScheduledTasks`, then replaced by validated Gemini JSON proposals; partial Gemini results are merged with heuristic slots for uncovered tasks, and any complete Gemini failure keeps the heuristic set. Dismissed suggestions are excluded for the calendar session (`check` hides the button after 3). Prompt is capped to 50 tasks × 500 content chars and states the user's local daytime rule/timezone offset.
- **Target-note ranking:** Gemini orders the offered candidates only (output filtered to the candidate set, remainder appended in original order, result cached per task + candidate UUIDs/names/tags so renames invalidate stale rankings).

---

## 4. Error Handling & Safety Controls

Every handler runs inside one `try/catch` → `alertGeminiError` (now including `selectedText`/`insertPrompt` prompt and save calls), so host rejections, fetch failures, and API errors reach the user; alerts themselves are rejection-safe. Safety controls (full audit in [SECURITY.md](SECURITY.md)): prompt-injection guard sandwich on content-bearing prompts; private-host/credential/lookup-bypass blocking (trailing-dot, IPv4-mapped IPv6, CGNAT/reserved ranges) and HTTPS-only direct fetches; streamed byte caps with reader cleanup; MIME sniffing/HTML-body rejection; user-reviewed actions before any note write; validated machine outputs for the headless scheduling/ranking paths (duplicates, duration reservation, daylight/window/deadline); deny-by-default plugin-caller allowlist with size/rate limits and model/system-instruction validation; sanitized `linkTarget` presets (model + promptSelect allowlists, field caps).

## 5. Testing

22 Jest suites / 252 tests under `test/` (node environment, ESM): pure modules tested directly; handlers tested with factory mock apps and URL-routed `fetch` stubs (no live Amplenote/Gemini calls). Run:

```powershell
$env:NODE_OPTIONS = "--experimental-vm-modules"; npx jest "anp-17-gemini-ai/test" --verbose
```

Reports: `test/gemini-ai.test.md` (rich), `test/gemini-ai.test.txt` (plaintext), `test/gemini-ai.test.log` (raw output).
