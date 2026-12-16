# Technical Architecture & Code Documentation: Gemini AI

**Plugin Identifier**: `anp-17-gemini-ai` **API References**: [Gemini generateContent REST](https://ai.google.dev/api/generate-content), [Amplenote plugin API](https://www.amplenote.com/help/developing_amplenote_plugins), [CORS proxy](https://plugins.amplenote.com/cors-proxy) **Bundle Target**: `build/gemini-ai.compiled.js` (IIFE format, ~79 KB)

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
- All Gemini traffic goes through `lib/api/geminiClient.js`; all page/image fetching through `lib/api/webFetch.js`; note/clipboard writes through `lib/api/amplenoteApi.js` `saveAiResponse` (task/daily-jot custom post-actions stay in their handlers).
- Every handler is async/await with one outer `try/catch` → `alertGeminiError`, so host rejections and API failures surface to the user instead of vanishing.

---

## 2. Component Specifications

### 2.1 `gemini-ai.js` (entry point)

A declarative mapping with no logic: 16 hooks — `replaceText`, `insertText`, `noteOption` (2), `imageOption`, `linkOption`, `taskOption`, `eventOption`, `appOption` (4), `dailyJotOption`, `suggestScheduledTasks`, `suggestTaskTargetNotes`, `validateSettings`, `linkTarget`, `onPluginCall`, `renderEmbed`, `onEmbedCall`. Handler bodies live in `lib/features/`, re-exported through `lib/features/index.js`.

### 2.2 `lib/constants/`

| File | Contents |
| :--- | :--- |
| `models.js` | `GEMINI_MODELS` catalog (standardized with anp-30-quotes; `legacy: true` = retired/shutting down), `buildModelOptions()` (hides legacy, fresh objects), `DEFAULT_GEMINI_MODEL = gemini-3.1-flash-lite`, `API_KEY_SETTING`, `TRUSTED_CALLERS_SETTING`, `GEMINI_BASE_URL`, `REPORT_TAG` |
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

Internals: 45 s `AbortController` timeout; 2 attempts with backoff on 429/5xx/network (status 0), fast-fail otherwise; error mapping for 401/403 (key guidance), 429, prompt-block, and empty/`MAX_TOKENS`/`SAFETY` responses.

### 2.4 `lib/api/amplenoteApi.js` — host wrappers

`getApiKey`/`getSettingValue` (case-insensitive settings reads), `alertCancelled`, `alertGeminiError` (logs + user alert, message capped at 300 chars), `getCleanedNoteContent`, `showAiResponse` (response dialog with caller-supplied actions), `saveAiResponse` (standard Copy / New-Note-with-navigate handling).

### 2.5 `lib/api/webFetch.js` — page/image fetching

| Export | Contract |
| :--- | :--- |
| `isPublicHttpUrl(url)` | http/https only; blocks loopback, RFC1918, link-local, `.local/.internal/.home/.lan`, IPv6 loopback/ULA/link-local, and credentialed URLs |
| `fetchPageText(url)` | Direct HTTPS first, then CORS proxy (plain HTTP: proxy only); strips HTML to text; caps body at 2 MB streamed, text at 12k chars; `null` on any failure |
| `fetchImageBytesAsBase64(src)` | Same routing; caps at 10 MB; requires a supported vision mime type; returns `{data, mimeType}` or `null` |
| `arrayBufferToBase64(buffer)` | Chunked encoding (Buffer fast-path, `btoa` chunked fallback) |

### 2.6 `lib/utils/` — pure helpers

| File | Key exports |
| :--- | :--- |
| `promptBuilder.js` | `buildModelField`, `buildPromptingTypeField`, `buildStandardPrompt` (incl. prompt-injection guard sandwich), `buildPromptDetailsLine`, `buildInputDetailsFooter`, `UNTRUSTED_CONTENT_*` |
| `markdown.js` | `cleanMarkdown` (comments/marks/blank lines), `mergeAiSummaryIntoFootnote` (replace-in-place AI section) |
| `scheduling.js` | `findFreeSlot`, `nextDaytime`, `taskDurationSec`, `buildHeuristicSuggestions` (deadline/urgency-ordered daytime slots), `validateGeminiSuggestions` (allowlist + window + overlap filtering) |
| `webText.js` | `extractTextFromHtml` (DOMParser when available, regex fallback), `truncateText` |
| `responseFilename.js` | `makeResponseFilename(prefix, date?)` → `PREFIX_YYMMDD_HHMMSS` |

### 2.7 `lib/features/` — handlers by flow archetype

- **Dialog → generate → act** (`selectedText`, `noteAnalysis`, `multiNote`, `generalText`, `groundingSearch`, `taskAnalysis`, `dailyJotPlan`, `imageText`, `linkAnalysis`): prompt for model/prompting-type/extra fields, build prompt, generate, present response with Copy/New Note (+ feature actions), append the collapsible Input Details footer when saving.
- **Return-value actions** (`replaceText.Replace`, `insertText.Insert`): the handler *returns* the clean response text to Amplenote (selection replacement / cursor insertion); Copy/New Note path uses the footer-annotated version.
- **JSON-schema actions** (`noteNameTag`, `suggestScheduledTasks`, `suggestTaskTargetNotes`): structured output parsed defensively; every item validated in code before use (known UUIDs, in-window times, no overlaps; ranking allowlist + cache).
- **Headless service** (`pluginCall`): `onPluginCall` (deny-by-default `Trusted Plugin Callers` allowlist) and `onEmbedCall` share one bounded generation core (20k-char prompt cap, 30/min sliding-window limiter).
- **Link-driven** (`linkTarget`): parses/sanitizes `plugin://` presets (model allowlist, 5k cap) into the general-text dialog.
- **Embed** (`geminiChatEmbed`): static HTML string + `openSidebarEmbed` opener; all dynamic text rendered via `textContent`, model labels escaped.

---

## 3. Key Data Flows

- **Image vision:** Amplenote `image.src` bytes are fetched (HTTPS direct → CORS proxy; Amplenote image hosts are proxy-allowlisted), base64-capped at 10 MB, and sent as an `inlineData` part with caption/OCR text. Unfetchable images degrade to caption+OCR text only; the saved footer records the mode.
- **Link analysis:** page text is fetched and stripped (2 MB streamed cap → 12k char text cap), then sent with the URL and the existing Rich Footnote. **Update Footnote** merges an `### AI Summary` section via `mergeAiSummaryIntoFootnote` (re-runs replace that section).
- **Scheduling:** heuristic daytime slots are pushed immediately via progressive `setScheduledTasks`, then replaced by validated Gemini JSON proposals; any Gemini failure keeps the heuristic set. Dismissed suggestions are excluded for the calendar session (`check` hides the button after 3).
- **Target-note ranking:** Gemini orders the offered candidates only (output filtered to the candidate set, remainder appended in original order, result cached per task+ candidate set).

---

## 4. Error Handling & Safety Controls

Every handler runs inside one `try/catch` → `alertGeminiError`, so host rejections, fetch failures, and API errors reach the user. Safety controls (full audit in [SECURITY.md](SECURITY.md)): prompt-injection guard sandwich on content-bearing prompts; private-host/credential blocking and HTTPS-only direct fetches; streamed byte caps; user-reviewed actions before any note write; validated machine outputs for the headless scheduling/ranking paths; deny-by-default plugin-caller allowlist with size/rate limits; sanitized `linkTarget` presets.

## 5. Testing

22 Jest suites / 200 tests under `test/` (node environment, ESM): pure modules tested directly; handlers tested with factory mock apps and URL-routed `fetch` stubs (no live Amplenote/Gemini calls). Run:

```powershell
$env:NODE_OPTIONS = "--experimental-vm-modules"; npx jest "anp-17-gemini-ai/test" --verbose
```

Reports: `test/gemini-ai.test.md` (rich), `test/gemini-ai.test.txt` (plaintext), `test/gemini-ai.test.log` (raw output).
