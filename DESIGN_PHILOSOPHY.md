# Design Philosophy: Gemini AI

## 1. Core Principles

### 1.1 Meet the Data Where It Already Is

Every context in Amplenote already carries a payload: a selection, a note, a task, a calendar event, an image with OCR, a link with its footnote, a daily jot, a calendar full of unscheduled tasks. The original plugin (a single 1,938-line file) wired Gemini into some of those surfaces and ignored the rest — and even where it wired them, it often sent the *label* of the data instead of the data (see 1.2).

The current plugin registers for sixteen entry points because each one answers a different question at the moment the user is already looking at the relevant thing. The rule: **if Amplenote hands the plugin meaningful data in context, there should be a Gemini action that uses that exact data** — and if a hook carries no user intent (`onNavigate`, `onNoteCreated`), we deliberately do not register for it. Auto-running a model on every navigation would burn quota and create surprise notes; coverage means *useful* coverage, not maximal coverage.

### 1.2 Real Bytes, Not Labels

The first `imageOption` sent Gemini the image's caption and Amplenote's OCR text — never the image. The first `linkOption` sent the URL string and let the model guess the page from memory, ignoring the Rich Footnote (`description`) entirely. In both cases the plugin forwarded a *label* and the model filled the gap with plausible invention. The same failure appeared in miniature when grounding collected six prompt fields and then sent only the raw input text.

The fixes all share one shape: **fetch the real thing before asking the model about it** — image bytes as a vision part (with caption/OCR as supporting text), page text stripped to readable content (with the footnote as context), and every collected dialog field actually included in the prompt. When the real thing can't be fetched (CORS, offline, oversized), the flow degrades to the labels Amplenote provides — and the saved footer says which mode was used, so the record never pretends the model saw something it didn't.

### 1.3 Review Before Write

With one exception class, nothing reaches a note without the user seeing the response first and choosing: Copy, New Note, Replace, Insert, Update Caption, Update Footnote. Even the return-value actions (`replaceText`, `insertText`) show the full response in the action dialog before returning it into the note.

The exceptions are the headless suggestion hooks, where there is no dialog to review in — and there the rule inverts: **machine outputs that act without review must be validated structurally before use.** Scheduled-task proposals are checked against the candidate-UUID allowlist, the visible window, and overlap rules; target-note rankings are filtered to the offered candidates with the original order as fallback. The model proposes; the code disposes.

### 1.4 No Third-Party Code in the Sandbox

The first version dynamic-imported `@google/generative-ai` from esm.run — unpinned, latest-at-load-time, executing with access to the user's API key in settings. Pinning would have managed that risk; the REST migration eliminates it. The plugin now makes plain `fetch` calls to the Gemini REST API (the anp-30 pattern): the only code that runs is ours, and the only thing leaving the sandbox is data the user asked to send. SDK convenience (response objects, enums) was real, but it bought little — three request shapes covered every feature — while the trust cost was permanent.

### 1.5 Failures Must Never Be Silent

Amplenote plugins fail invisibly by default: a thrown error doesn't surface as a crash dialog, it looks like nothing happened. The original file had whole classes of these — generation errors swallowed by `.catch(console.error)`, pre-Gemini awaits outside any handler, a footer that threw `ReferenceError` *after* generation and discarded the result, response-dialog cancellations tested against the wrong variable so dismissals proceeded anyway.

Every handler now runs under one `try/catch` that alerts the user, preamble fetches included, and the regression tests name each of these bugs individually. A silent failure is indistinguishable from a hang; we would rather be loudly wrong.

### 1.6 Bound the Machine, Trust the User

The user is trusted — it's their key, their notes, their invocation. Everything the plugin *fetches* or is *handed* is not:

- **Fetched content is untrusted.** Private/loopback/LAN targets are blocked before fetch, direct requests are HTTPS-only, bodies are capped while streaming, and page HTML is parsed inertly (read-only text extraction, never inserted into a live DOM).
- **Content sent to the model is untrusted too.** Note text, page text, and OCR can contain instructions aimed at the model. Prompts sandwich that content between a guard instruction and a closing reminder; as documented in SECURITY.md this is mitigation, not elimination — which is why 1.3 (review before write) carries the real weight.
- **Other plugins are guests, not family.** `onPluginCall` is deny-by-default behind a `Trusted Plugin Callers` allowlist, with prompt-size and rate limits inside the gate. The chat embed — our own UI — is exempt precisely because it isn't another plugin.

### 1.7 Standardize the Boring Parts

Model catalogs, safety settings, report tags, error wording: these should not be reinvented per plugin. This plugin shares its model list (including legacy-flag filtering, capability flags, and the Flash Lite default), safety categories, and `-reports/-gemini-ai` tagging convention with anp-30-quotes. Standardization is what makes a model retirement a one-line catalog change instead of an eleven-handler edit — the original file repeated its model list in every handler, and we paid for that duplication when the 2.5 models retired underneath it. Capability flags also keep feature-incompatible choices out of pickers (Gemma for grounding/JSON schema) instead of letting a selection fail upstream after submission.

### 1.8 Accepted Risks Are Documented Choices

Two exposures remain by explicit decision, recorded in SECURITY.md rather than hidden: content sent to Gemini is the product's purpose (mitigated by per-dialog disclaimers and user-initiated invocation), and client-side fetch/rebinding and prompt-injection residuals cannot be fully closed from inside a sandbox. A risk we have named, bounded, and chosen is engineering; a risk we haven't looked at is luck.
