/**
 * imageOption["Text Image"] — analyze an inline note image with Gemini.
 *
 * Data flow: Amplenote passes `image` = { src (URL), caption, text (OCR),
 * index, width? }. The actual image bytes are fetched from `src` (directly,
 * then via Amplenote's CORS proxy — its allowlist covers images.amplenote.com
 * and the attachment buckets) and sent to Gemini as an inlineData vision
 * part. When the bytes cannot be loaded (other hosts/CORS/offline/oversized/
 * unsupported type), analysis falls back to caption + OCR text only, and the
 * saved footer records which mode was used.
 *
 * Actions: Copy / New Note (footer-annotated), or Update Caption — writes
 * the clean AI response into the image caption via app.context.updateImage.
 */
import { DISCLAIMER, IMAGE_PROMPT_TYPES, SYSTEM_INSTRUCTION_FIELD, STANDARD_EXTRA_FIELDS } from "../constants/prompts.js";
import { buildModelField, buildPromptingTypeField, buildStandardPrompt, buildInputDetailsFooter, makeResponseFilename, truncateText } from "../utils/index.js";
import { generateText } from "../api/geminiClient.js";
import { fetchImageBytesAsBase64 } from "../api/webFetch.js";
import { alertCancelled, alertGeminiError, showAiResponse, saveAiResponse } from "../api/amplenoteApi.js";

/** Bound caption/OCR text sent alongside the image. */
const MAX_IMAGE_TEXT_CHARS = 20000;

/**
 * @param {object} app - Amplenote app interface.
 * @param {object} image - Image object from Amplenote ({src, caption, text, index}).
 * @returns {Promise<void>}
 */
export async function handleImageText(app, image) {
    try {
        const promptResult = await app.prompt(`What do you want to do with this Image. ${DISCLAIMER}`, {
            inputs: [
                buildModelField(),
                buildPromptingTypeField(IMAGE_PROMPT_TYPES, "Describe this image in detail"),
                SYSTEM_INSTRUCTION_FIELD,
                ...STANDARD_EXTRA_FIELDS
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [modelVariant, promptSelect, systemInstruction, promptContext, promptConstraint, promptFormat, promptTone, promptOther] = promptResult;

        // Send the real image bytes to Gemini vision when they can be loaded.
        const imageSrc = typeof image?.src === "string" ? image.src : "";
        const caption = truncateText(image?.caption || "", MAX_IMAGE_TEXT_CHARS);
        const ocrText = truncateText(image?.text || "", MAX_IMAGE_TEXT_CHARS);
        const imageBytes = await fetchImageBytesAsBase64(imageSrc);

        const promptAI = buildStandardPrompt({
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther,
            textSuffix: `\nCaption: ${caption || "None"}.\nOCR Text: ${ocrText || "None"}.${imageBytes ? "" : "\nNote: The image itself could not be loaded; analyze the caption and OCR text."}`
        });

        const parts = imageBytes
            ? [promptAI, { inlineData: { mimeType: imageBytes.mimeType, data: imageBytes.data } }]
            : promptAI;

        let finalAIResponse = await generateText(app, { modelVariant, systemInstruction, prompt: parts });

        const responseAction = await showAiResponse(app, finalAIResponse, [
            { label: "Copy", value: "copytxt" },
            { label: "New Note", value: "newnote" },
            { label: "Update Caption", value: "caption" }
        ]);

        if (!responseAction) { return; }

        if (responseAction === "caption") {
            if (app.context?.updateImage) {
                await app.context.updateImage({ caption: finalAIResponse });
            } else {
                await app.alert("Updating the image caption is not available in this context.");
            }
            return;
        }

        const filename = makeResponseFilename("AI_Image_Res_");

        finalAIResponse += buildInputDetailsFooter({
            sourceLines: `> Image: ${imageSrc}\n> Caption: ${image?.caption || ""}\n> Mode: ${imageBytes ? "Image sent to Gemini (vision)" : "Caption + OCR text only (image bytes unavailable)"}\n`,
            promptSelect, promptContext, promptConstraint, promptFormat, promptTone, promptOther
        });

        await saveAiResponse(app, responseAction, filename, finalAIResponse);
    } catch (error) {
        alertGeminiError(app, error);
    }
}
