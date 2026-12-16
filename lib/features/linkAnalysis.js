/**
 * linkOption["Link"] — analyze a link with Gemini.
 *
 * Data flow: Amplenote passes `link` = { href, description (Rich Footnote
 * markdown) }. The linked page's text is fetched (directly, then via
 * Amplenote's CORS proxy for allowlisted hosts) and sent to Gemini together
 * with the URL and the existing Rich Footnote. When the page cannot be
 * fetched (most arbitrary websites block CORS and are not proxy-allowlisted),
 * Gemini analyzes URL + footnote only, and the footer records that.
 *
 * Actions: Copy / New Note (footer-annotated), or Update Footnote — writes
 * the clean AI summary into the link's Rich Footnote description via
 * app.context.updateLink (replacing any previous "### AI Summary" section).
 */
import { DISCLAIMER, LINK_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename, mergeAiSummaryIntoFootnote, truncateText } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { fetchPageText, isHttpUrl } from "../api/webFetch.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";

/** Bound the existing Rich Footnote sent in the prompt. */
const MAX_FOOTNOTE_CHARS = 20000;

/**
 * @param {object} app - Amplenote app interface.
 * @param {object} link - Link object from Amplenote ({href, description}).
 * @returns {Promise<void>}
 */
export async function handleLinkAnalysis(app, link) {
    try {
        const linkHref = typeof link?.href === "string" ? link.href : "";
        const linkDescription = typeof link?.description === "string" ? link.description : "";
        const promptResult = await app.prompt(`What do you want with the Link. ${DISCLAIMER}`, {
            inputs: [
                { label: "Selected URL. You can update it if required.", type: "text", value: linkHref },
                buildModelField(),
                buildPromptingTypeField(LINK_PROMPT_TYPES, "Obtain Title and Summarize the data in Website from the URL"),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [inputURL, modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;
        const normalizedURL = typeof inputURL === "string" ? inputURL.trim() : "";
        if (normalizedURL && !isHttpUrl(normalizedURL)) {
            await app.alert("Please enter a valid http(s) URL.");
            return;
        }

        const pageText = normalizedURL ? await fetchPageText(normalizedURL) : null;

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            constraintDefault: "Keep it as short as possible.",
            formatDefault: "Simple Markdown based on Prompt",
            textSuffix: `\nURL: ${normalizedURL}`
                + (linkDescription ? `\nLink Footnote: ${truncateText(linkDescription, MAX_FOOTNOTE_CHARS)}` : "")
                + (pageText
                    ? `\nPage Content:\n${pageText}`
                    : `\nNote: Page content could not be fetched from the plugin (CORS/network); analyze the URL and footnote.`)
        });

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: promptAI });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" },
            { label: "Update Footnote", value: "footnote" }
        ]);

        if (!responseAction) { return; }

        if (responseAction === "footnote") {
            if (app.context?.updateLink) {
                await app.context.updateLink({ description: mergeAiSummaryIntoFootnote(linkDescription, finalAIResponse) });
            } else {
                await app.alert("Updating the link footnote is not available in this context.");
            }
            return;
        }

        const filename = makeResponseFilename("AI_Link_Res_");

        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> URL: ${normalizedURL}\n> Page Fetched: ${pageText ? "yes" : "no"}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            constraintDefault: "Keep it as short as possible.",
            formatDefault: "Simple Markdown based on Prompt"
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
    } catch (error) {
        alertGeminiError(app, error);
    }
}
