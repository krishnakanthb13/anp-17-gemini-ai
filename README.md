# anp-17-gemini-ai

Gemini AI for Amplenote: transform selected text, analyze notes, tasks, images and links, plan your day, auto-schedule tasks, and chat — powered by your own `Gemini API Key` plugin setting.

> **Technical details**: [CODE_DOCUMENTATION.md](CODE_DOCUMENTATION.md) · **Design rationale**: [DESIGN_PHILOSOPHY.md](DESIGN_PHILOSOPHY.md) · **Security audit**: [SECURITY.md](SECURITY.md) · **Tests**: [test/gemini-ai.test.md](test/gemini-ai.test.md)

## Quick Start

1. **Get a key** — create one in [Google AI Studio](https://aistudio.google.com/app/apikey) (free tier is enough for the Flash Lite models).
2. **Build the bundle** (from the repo root):
   ```
   node esbuild.js 17
   ```
3. **Create the plugin note** in Amplenote, named e.g. `Gemini AI`, with a metadata table at the top:

   | Field | Value |
   | :--- | :--- |
   | `name` | Gemini AI |
   | `setting` | Gemini API Key |

   (Optional second setting row: `setting` | `Trusted Plugin Callers` — see Configuration.)
4. **Paste** the contents of `build/gemini-ai.compiled.js` as the note's **first code block**, then set your API key in the plugin settings.

You're done. Invoke it from jump-to search (`Gemini AI …`), the selection menu, a note's menu, the task `!` menu, a calendar event popup, an image dropdown, a link's Rich Footnote popup, the daily-jot suggestion, or an `{Insert}` expression.

## Features

Sixteen Amplenote entry points, each receiving the data Amplenote already hands the plugin:

| Entry point | Data from Amplenote | What happens | Best use |
|---|---|---|---|
| `replaceText` "Selected Text" | selected text | Gemini prompt over the selection; **Replace** returns the text into the selection, or Copy / New Note | Rewrite, summarize, or expand highlighted text in place |
| `insertText` "Insert" | cursor context only | Prompt for a topic; **Insert** returns the answer at the cursor | On-demand explanations while writing |
| `noteOption` "Note" | note UUID → full cleaned markdown | Gemini over the whole note | Summarize / derive actionables from a note |
| `noteOption` "Note Name Tag" | note name, tags, content, all-note tags, same-tag note names | JSON-schema model proposes 5 names and/or 5 tags; you pick, plugin applies | Rename/retag a note from its content or neighbours |
| `imageOption` "Text Image" | `image.src`, `caption`, OCR `text` | Image **bytes are fetched from `src`** (CORS proxy covers Amplenote image hosts; MIME sniffed/extension fallback for generic content types) and sent as a Gemini vision part, alongside caption/OCR; falls back to caption+OCR when bytes can't load. **Update Caption** writes the answer into the image caption | Describe/OCR handwriting or screenshots; auto-caption images |
| `linkOption` "Link" | `link.href`, Rich Footnote `description` | Page text is **fetched** (validated http(s) URL; direct, then CORS proxy for allowlisted hosts; capped at 12k chars) and sent with URL + footnote; **Update Footnote** writes an “### AI Summary” section into the Rich Footnote | Turn saved links into readable summaries in place |
| `taskOption` "Task" | full task object (content, flags, schedule, score) | Gemini over the task; New Note also appends a link to the note onto the task | Break a task down, motivate, plan resources |
| `eventOption` "AI Task Analysis" | task UUID (calendar popup) → `app.getTask` | Same flow as `taskOption`, from the calendar | Analyze a task without opening its note |
| `appOption` "Include Multiple Notes…" | up to 7 notes you pick | Concatenated (separator `#0000#`), cleaned, sent as one prompt | Compare/synthesize across notes |
| `appOption` "General AI Text Generation" | free text you paste | Gemini over your text; saved responses include a `plugin://` **Re-run** link | One-off questions/prompts; re-run from the saved note |
| `appOption` "Grounding with Google Search (Paid*)" | free text | Gemini with Google Search grounding; grounding queries listed under the answer | Current-events questions (paid feature — see dialog caution) |
| `appOption` "Gemini Chat" | — | Opens the sidebar chat embed (`renderEmbed`/`onEmbedCall`) | Conversational prompting without dialogs |
| `dailyJotOption` "Plan Today" | today's jot note + energy level + your plan | Gemini day plan; Insert into the jot, or New Note + link back into the jot | Plan the rest of the day around your energy |
| `suggestScheduledTasks` | schedulable + scheduled tasks, visible window, your past decisions | Heuristic daytime slots shown instantly, then Gemini JSON schedule (validated: known tasks once each, in-window, local daytime, deadline-aware, no overlaps, task durations reserved); partial Gemini results are merged with heuristic slots; dismissed tasks aren't re-suggested this session | Auto-schedule your backlog on the calendar |
| `suggestTaskTargetNotes` | task being added + candidate notes | Gemini ranks candidates by relevance to the task (cached per task text + candidate names/tags) | New tasks land in the right note |
| `linkTarget` | `plugin://` link query (JSON preset or plain text) | Re-opens General AI Text pre-filled | Re-run a saved prompt from its response note |
| `onPluginCall` | `app.callPlugin` payload from another plugin | Headless generation: `{prompt, model?, systemInstruction?}` → text (or `{error}`). Model ids are allowlisted (falling back to the default), prompts capped at 20k chars and system instructions at 10k; **Deny-by-default:** the caller's plugin UUID or public source token must be listed in the `Trusted Plugin Callers` setting (comma/space-separated) | Let *trusted* AI plugins reuse this plugin's key |
| `validateSettings` | settings on save | Errors when the API key is missing | Fail fast on misconfiguration |

Not used: `onNavigate` / `onNoteCreated` — no user intent there, and auto-running Gemini on every navigation/new note would burn quota and create surprise notes.

### Notes on fetching (image/link)

Plugin code runs in a sandboxed iframe/WebView, so fetches are CORS-bound. Amplenote's CORS proxy (`plugins.amplenote.com/cors-proxy`) only forwards allowlisted hosts (including `images.amplenote.com` and the attachment buckets — where note images live — plus GitHub etc.). Arbitrary websites usually can't be fetched. Direct fetches are HTTPS-only to public hosts (private/loopback/LAN targets are blocked pre-fetch); plain-HTTP targets go through the proxy only. Unfetchable flows degrade gracefully to the data Amplenote itself provides (OCR/caption for images, URL/footnote for links) and the saved footer says which mode was used (`Mode:` / `Page Fetched:`).

## Configuration

| Setting | Required | Description |
| :--- | :--- | :--- |
| `Gemini API Key` | Yes | Google AI Studio key. Validated on save (`validateSettings` blocks saving without it). Every flow needs it — there is no keyless mode. |
| `Trusted Plugin Callers` | Optional | Comma/space-separated plugin UUIDs or public source tokens allowed to call `onPluginCall`. Empty/unset = `onPluginCall` disabled for everyone. This plugin's own chat embed is unaffected. |

**Models** (standardized with anp-30-quotes, `lib/constants/models.js`): Gemini 3.1 Flash Lite (default, 15 RPM / 500 RPD), 3.5 Flash Lite, Gemini 4 Hydrogen, Gemini 3.8 Flash, Gemini 3 Flash, Gemma 4 31B IT and Gemma 4 26B IT (30 RPM / 16K TPM / 14.4K RPD). Retired models are hidden from the picker so a selection can't hard-fail with a 404. Models carry capability flags: grounding and JSON-schema pickers exclude Gemma models (which do not support those features), while the general/vision pickers include them. Rate-limit labels are approximate and follow Google's current quotas.

Inputs sent to Gemini are bounded (note/selection content, multi-note chunks, link footnotes, image OCR/caption, scheduling backlog) so oversized content degrades with a truncation marker instead of failing the request.

All responses saved as notes are tagged `-reports/-gemini-ai`. The grounding action is a **paid** Google feature — the dialog shows the current pricing caution before anything is sent.

## API Reference

- [CODE_DOCUMENTATION.md](CODE_DOCUMENTATION.md) — architecture, module map, data flows
- [DESIGN_PHILOSOPHY.md](DESIGN_PHILOSOPHY.md) — why the plugin is shaped this way
- [SECURITY.md](SECURITY.md) — audit history and residual risks
- **Plugin-to-plugin:** `app.callPlugin({ uuid: <this plugin> }, { prompt, model?, systemInstruction? })` → generated text, or `{ error }`. Deny-by-default (see Configuration); headless calls are also size-capped (20k chars) and rate-limited (30/min).

## Development

```bash
node esbuild.js 17                                                        # Rebuild the bundle
$env:NODE_OPTIONS = "--experimental-vm-modules"; npx jest "anp-17-gemini-ai/test" --verbose   # Run tests (PowerShell)
```

252 tests across 22 suites, 100% pass rate. Reports are checked in alongside the tests:

| File | Contents |
| :--- | :--- |
| [`test/gemini-ai.test.md`](test/gemini-ai.test.md) | Rich report: metrics, suite breakdown, regression coverage |
| [`test/gemini-ai.test.txt`](test/gemini-ai.test.txt) | Plaintext equivalent |
| [`test/gemini-ai.test.log`](test/gemini-ai.test.log) | Raw Jest `--verbose` output |

```
gemini-ai.js            slim entry (plugin object only)
lib/constants/          models.js (anp-30-standardized catalog), prompts.js
lib/api/                geminiClient.js (Gemini REST), amplenoteApi.js, webFetch.js
lib/utils/              promptBuilder, markdown, scheduling, webText, responseFilename
lib/features/           one handler per entry point (see table)
```

## Changelog

### [Unreleased]

#### Added
- Full lifecycle pass for this plugin: modular `lib/` structure, entry point slimmed from 1,938 lines to a declarative plugin object.
- New entry points: `eventOption`, `suggestScheduledTasks` (progressive heuristic + Gemini scheduling), `suggestTaskTargetNotes`, `validateSettings`, `linkTarget` (re-run links), `onPluginCall` (allowlist-gated), `renderEmbed`/`onEmbedCall` chat embed, and a `Gemini Chat` app option.
- Vision `imageOption` (real image bytes to Gemini, caption/OCR fallback, Update Caption) and fetching `linkOption` (page text + footnote, Update Footnote).
- Live `replaceText` Replace and `insertText` Insert return values.
- 252-test Jest suite (22 suites) with regression tests for every bug fixed along the way.

#### Changed
- Gemini access migrated from the `@google/generative-ai` SDK (CDN dynamic import) to direct REST calls — no third-party JS executes in the sandbox.
- Model catalog standardized with anp-30-quotes (new default `gemini-3.1-flash-lite`; Gemma 4 31B/26B IT added; retired models hidden), safety settings aligned to four categories. Capability flags now filter grounding/JSON-schema pickers.
- Security hardening: prompt-injection sandwich guard, private-host fetch blocking (trailing-dot, IPv4-mapped IPv6, CGNAT/reserved ranges) with HTTPS-only direct fetches and capped streaming reads (reader cleanup), preset sanitization (model/promptSelect allowlists), headless-call limits.
- Notes are written via `app.insertNoteContent`; daily-jot inserts append at the end and omit the Input Details footer; re-run links preserve all dialog fields and encode Markdown-unsafe parentheses.

#### Fixed
- `imageOption` crash on undefined `energyLevels`; wrong-variable dialog checks (`!result` vs `!result2`) in seven handlers; grounding ignoring its prompt fields and saving `[object Object]`; multi-note `undefined#0000#` prefix; daily-jot link pointing at the wrong note + unguarded Jot lookup; note-name-tag whole-note prompt dumps and undefined decide options; silent failures (generation/preamble errors now alert the user).
- Audit pass fixes: `selectedText`/`insertPrompt` full-handler try/catch; image MIME fallback for `application/octet-stream` + magic-byte sniffing; daily-jot heading line break; UTC-consistent response filenames; Markdown-safe re-run link parentheses; note-name-tag content modes, Keep/Keep short-circuit, single-field decide handling; timeout no longer retried as 504; scheduling duplicate-task/duration/daytime/window/deadline/fraction validation; partial Gemini schedule merge; input size caps; null-safe markdown; footnote trailing-section preservation; plugin-call model/system-instruction validation; link URL validation; task re-fetch before linking.

## License

GPL-3.0-or-later. Copyright (C) 2026 Krishna Kanth B
