/**
 * noteOption["Note Name Tag"] — generate candidate note names/tags via a
 * JSON-schema Gemini model, let the user pick, then apply them.
 * Tag-filtered notes are fetched sequentially to avoid unbounded fan-out.
 */
import { buildModelField, truncateText, UNTRUSTED_CONTENT_INSTRUCTION, UNTRUSTED_CONTENT_REMINDER } from "../utils/index.js";
import { generateJsonText, buildNoteNameTagSchema } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, getCleanedNoteContent } from "../api/amplenoteApi.js";

const MAX_OPTION_CHARS = 100;
const MAX_NOTE_CHARS = 50000;

function cleanChoices(values) {
    const seen = new Set();
    const out = [];
    for (const raw of values) {
        if (typeof raw !== "string") continue;
        const value = raw.trim().slice(0, MAX_OPTION_CHARS);
        if (!value) continue;
        const key = value.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ label: value, value });
    }
    return out;
}

async function fetchNonVaultNotes(app, filter) {
    const notes = await app.filterNotes(filter);
    return (notes || []).filter(note => note && !note.vault);
}

/**
 * @param {object} app - Amplenote app interface.
 * @param {string} noteUUID - UUID of the note invoked on.
 * @returns {Promise<void>}
 */
export async function handleNoteNameTag(app, noteUUID) {
    try {
        const noteHandle = await app.findNote({ uuid: noteUUID });
        if (!noteHandle) {
            await app.alert("Could not load that note.");
            return;
        }

        const promptResult = await app.prompt("What do you want to do with this Note's Name and Tags. Disclaimer: Please be aware that humans may review or read any shared content to ensure compliance, quality, and accuracy in accordance with Gemini's policies.", {
            inputs: [
                buildModelField(undefined, "jsonSchema"),
                {
                    label: `Update Name.`,
                    type: "radio",
                    options: [
                        { label: `Keep - Current Name: ${noteHandle.name || ""}`, value: "nothing" },
                        { label: "Based on Other Notes in the Same Tag + Content (Resource Intensive*)", value: "nametagcontent" },
                        { label: "Based on only Content", value: "content" },
                        { label: "Random Name (Feeling lucky?)", value: "random" }
                    ],
                    value: "nothing"
                },
                {
                    label: `Update Tags.`,
                    type: "radio",
                    options: [
                        { label: `Keep - Current Tag/s: ${noteHandle.tags || ""}`, value: "nothing" },
                        { label: "Based on Other Available Tags + Content (Resource Intensive*)", value: "existtagcontent" },
                        { label: "Based on only Content", value: "content" },
                        { label: "Random Tag (Feeling lucky?)", value: "random" }
                    ],
                    value: "nothing"
                }
            ]
        });

        if (!promptResult) {
            alertCancelled(app);
            return;
        }

        const [modelVariant, nameUpdate, tagUpdate] = promptResult;

        if (nameUpdate === "nothing" && tagUpdate === "nothing") {
            await app.alert("Nothing to update: both name and tags are set to Keep.");
            return;
        }

        const needsContent = nameUpdate === "content" || tagUpdate === "content"
            || nameUpdate === "nametagcontent" || tagUpdate === "existtagcontent";
        const cleanedMarkdown = needsContent
            ? truncateText(await getCleanedNoteContent(app, noteUUID), MAX_NOTE_CHARS)
            : "";

        let noteNames = [];
        if (nameUpdate === "nametagcontent") {
            // Split into an array (defensive for comma-separated strings)
            const currentNoteTags = Array.isArray(noteHandle.tags) ? noteHandle.tags :
                (typeof noteHandle.tags === "string" ? noteHandle.tags.split(",").map(tag => tag.trim()).filter(Boolean) : []);
            let notesN = [];
            if (currentNoteTags.length > 0) {
                for (const tag of currentNoteTags) {
                    notesN.push(...await fetchNonVaultNotes(app, { tag }));
                }
            } else {
                notesN = await fetchNonVaultNotes(app, { tag: "" });
            }
            noteNames = Array.from(new Set(notesN.flatMap(note => (note.name ? [note.name] : [])))).sort();
        }

        let noteTags = [];
        if (tagUpdate === "existtagcontent") {
            const notesT = await fetchNonVaultNotes(app, {});
            noteTags = Array.from(new Set(notesT.flatMap(note => (Array.isArray(note.tags) ? note.tags : [])))).sort();
        }

        let promptAI = `${UNTRUSTED_CONTENT_INSTRUCTION}\n`;

        // Handle Name conditions
        if (nameUpdate === "random") {
            promptAI += `
List 5 Random Names for a note. (Keep it short and simple)
NoteName = {'Names': string}
Return using JavaScript: Array<NoteName>`;
        } else if (nameUpdate === "content") {
            promptAI += `
List 5 Note Names for a note, by using the content below. (Keep it short and simple)
Content: ${cleanedMarkdown}
NoteName = {'Names': string}
Return using JavaScript: Array<NoteName>`;
        } else if (nameUpdate === "nametagcontent") {
            promptAI += `
List 5 Note Names for a note, by using the below-mentioned list of Note Names as a Template and the note content. (Keep it short and simple)
Existing Names: ${noteNames.join("\n")}
Content: ${cleanedMarkdown}
NoteName = {'Names': string}
Return using JavaScript: Array<NoteName>`;
        }

        promptAI += `\n`;

        // Handle Tag conditions
        if (tagUpdate === "random") {
            promptAI += `
List 5 Random Tags for a note. (Keep it short and simple, hierarchy is allowed using "/")
NoteTag = {'Tags': string}
Return using JavaScript: Array<NoteTag>`;
        } else if (tagUpdate === "content") {
            promptAI += `
List 5 Tags for a note, using the content below. (Keep it short and simple, hierarchy is allowed using "/")
Content: ${cleanedMarkdown}
NoteTag = {'Tags': string}
Return using JavaScript: Array<NoteTag>`;
        } else if (tagUpdate === "existtagcontent") {
            promptAI += `
List 5 Tags for a note, using the below-mentioned list of Tags if any match and the note content. (Keep it short and simple, hierarchy is allowed using "/")
Existing Tags: ${noteTags.join(", ")}
Content: ${cleanedMarkdown}
NoteTag = {'Tags': string}
Return using JavaScript: Array<NoteTag>`;
        }

        promptAI += `\n${UNTRUSTED_CONTENT_REMINDER}`;
        const finalAIResponse = await generateJsonText(app, { modelVariant, prompt: promptAI, schema: buildNoteNameTagSchema() });

        // Parse finalAIResponse if it's a JSON string
        let parsedResponse;
        try {
            parsedResponse = JSON.parse(finalAIResponse);
        } catch (parseError) {
            console.error("Error parsing finalAIResponse:", parseError);
        }

        if (!Array.isArray(parsedResponse)) {
            console.error("finalAIResponse is not an array.");
            await app.alert("Gemini did not return a usable name/tag list. Nothing was changed.");
            return;
        }

        // Convert the parsed names/tags to radio-option objects (deduped, bounded).
        const namesArray = cleanChoices(parsedResponse.map(item => item?.name).filter(Boolean));
        const tagsArray = cleanChoices(parsedResponse.map(item => item?.tag).filter(Boolean));

        const includeName = nameUpdate !== "nothing" && namesArray.length > 0;
        const includeTag = tagUpdate !== "nothing" && tagsArray.length > 0;
        if (!includeName && !includeTag) {
            await app.alert("Gemini did not return any usable name or tag choices. Nothing was changed.");
            return;
        }

        const decideInputs = [];
        if (includeName) {
            decideInputs.push({
                label: `Update Name.`,
                type: "radio",
                options: [
                    { label: `Keep - Current Name: ${noteHandle.name || ""}`, value: "" },
                    ...namesArray
                ]
            });
        }
        if (includeTag) {
            const currentTags = Array.isArray(noteHandle.tags) ? noteHandle.tags.join(", ") : String(noteHandle.tags || "");
            decideInputs.push({
                label: `Update Tags.`,
                type: "radio",
                options: [
                    { label: `Keep - Current Tags: ${currentTags}`, value: "" },
                    ...tagsArray
                ]
            });
        }

        const decideResult = await app.prompt("What do you want to do with this Note's Name and Tags. Caution: Submitting this will make the changes.", {
            inputs: decideInputs
        });

        if (!decideResult) {
            alertCancelled(app);
            return;
        }

        const decideValues = Array.isArray(decideResult) ? decideResult : [decideResult];
        let valueIndex = 0;
        const nameUpdateDecide = includeName ? decideValues[valueIndex++] : undefined;
        const tagUpdateDecide = includeTag ? decideValues[valueIndex++] : undefined;

        const resultMessages = [];
        if (nameUpdateDecide) {
            const nameAdded = await app.setNoteName(noteHandle, nameUpdateDecide);
            resultMessages.push(nameAdded ? "Note Name Updated" : "Failed to Update Note Name");
        }

        if (tagUpdateDecide) {
            const tagAdded = await app.addNoteTag({ uuid: noteUUID }, tagUpdateDecide);
            resultMessages.push(tagAdded ? "Tag added" : "Failed to add tag");
        }

        if (resultMessages.length) {
            await app.alert(resultMessages.join(". "));
        }
    } catch (error) {
        alertGeminiError(app, error);
    }
}
