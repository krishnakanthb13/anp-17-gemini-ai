/**
 * noteOption["Note Name Tag"] — generate candidate note names/tags via a
 * JSON-schema Gemini model, let the user pick, then apply them.
 * Tag-filtered notes are fetched in parallel (Promise.all preserves tag order).
 */
import { buildModelField, UNTRUSTED_CONTENT_INSTRUCTION, UNTRUSTED_CONTENT_REMINDER } from "../utils/index.js";
import { generateJsonText, buildNoteNameTagSchema } from "../api/geminiClient.js";
import { alertCancelled, alertGeminiError, getCleanedNoteContent } from "../api/amplenoteApi.js";

/**
 * @param {object} app - Amplenote app interface.
 * @param {string} noteUUID - UUID of the note invoked on.
 * @returns {Promise<void>}
 */
export async function handleNoteNameTag(app, noteUUID) {
    try {
        const noteHandle = await app.findNote({ uuid: noteUUID });

        const promptResult = await app.prompt("What do you want to do with this Note's Name and Tags. Disclaimer: Please be aware that humans may review or read any shared content to ensure compliance, quality, and accuracy in accordance with Gemini's policies.", {
            inputs: [
                buildModelField(),
                {
                    label: `Update Name.`,
                    type: "radio",
                    options: [
                        { label: `Keep - Current Name: ${noteHandle.name}`, value: "nothing" },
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
                        { label: `Keep - Current Tag/s: ${noteHandle.tags}`, value: "nothing" },
                        { label: "Based on Other Avaliable Tags + Content (Resource Intensive*)", value: "existtagcontent" },
                        { label: "Based on only Content", value: "content" },
                        { label: "Random Name (Feeling lucky?)", value: "random" }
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

        // Fetch and clean markdown content from the note
        const cleanedMarkdown = await getCleanedNoteContent(app, noteUUID);

        // Step 1: Get unique tags and sort them (Generally All Tags - Attached to Notes)
        const notesT = await app.filterNotes({});
        const noteTags = Array.from(new Set(notesT.flatMap(note => note.tags))).sort();

        // Split tags into an array
        const tagNameTags = noteHandle.tags;
        // Ensure tags are in an array format
        const currentNoteTags = Array.isArray(tagNameTags) ? tagNameTags :
            (typeof tagNameTags === "string" ? tagNameTags.split(',').map(tag => tag.trim()) : []);
        // Filter notes based on tags (in parallel; Promise.all preserves tag order)
        let notesN;
        if (currentNoteTags.length > 0) {
            const perTagNotes = await Promise.all(currentNoteTags.map(tag =>
                app.filterNotes({ tag, group: "^vault" })
            ));
            notesN = perTagNotes.flat();
        } else {
            notesN = await app.filterNotes({
                tag: "", group: "^vault"
            });
        }
        // Step 2: Get unique names and sort them (All Note Names - Linked to the Tag or Tags)
        const noteNames = Array.from(new Set(notesN.flatMap(note => note.name || []))).sort();

        let promptAI = `${UNTRUSTED_CONTENT_INSTRUCTION}\n`;

        // Handle Name conditions
        if (nameUpdate === "random") {
            promptAI += `
List 5 Random Names for a note. (Keep it short and simple)
NoteName = {'Names': string}
Return using JavaSript: Array<NoteName>`;
        } else if (nameUpdate === "content") {
            promptAI += `
List 5 Note Names for a note, by using the content below. (Keep it short and simple)
Content: ${cleanedMarkdown}
NoteName = {'Names': string}
Return using JavaSript: Array<NoteName>`;
        } else if (nameUpdate === "nametagcontent") {
            promptAI += `
List 5 Note Names for a note, by using the below-mentioned list of Note Names as a Template. (Keep it short and simple)
Existing Names: ${noteNames.join("\n")}
NoteName = {'Names': string}
Return using JavaSript: Array<NoteName>`;
        }

        promptAI += `\n`;

        // Handle Tag conditions
        if (tagUpdate === "random") {
            promptAI += `
List 5 Random Tags for a note. (Keep it short and simple, hierarchy is allowed using "/")
NoteTag = {'Tags': string}
Return using JavaSript: Array<NoteTag>`;
        } else if (tagUpdate === "content") {
            promptAI += `
List 5 Random Tags for a note, using the content below. (Keep it short and simple, hierarchy is allowed using "/")
Content: ${cleanedMarkdown}
NoteTag = {'Tags': string}
Return using JavaSript: Array<NoteTag>`;
        } else if (tagUpdate === "existtagcontent") {
            promptAI += `
List 5 Random Tags for a note, using the below-mentioned list of Tags, if any match. (Keep it short and simple, hierarchy is allowed using "/")
Existing Tags: ${noteTags.join(", ")}
NoteTag = {'Tags': string}
Return using JavaSript: Array<NoteTag>`;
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

        // Convert the parsed names/tags to radio-option objects
        const namesArray = parsedResponse
            .filter(item => item.name).map(item => item.name)
            .map(name => ({ label: name, value: name }));
        const tagsArray = parsedResponse
            .filter(item => item.tag).map(item => item.tag)
            .map(tag => ({ label: tag, value: tag }));

        const decideResult = await app.prompt("What do you want to do with this Note's Name and Tags. Caution: Submitting this will make the changes.", {
            inputs: [
                {
                    label: `Update Name.`,
                    type: "radio",
                    options: namesArray,
                },
                {
                    label: `Update Tags.`,
                    type: "radio",
                    options: tagsArray,
                },
            ]
        });

        if (!decideResult) {
            alertCancelled(app);
            return;
        }

        const [nameUpdateDecide, tagUpdateDecide] = decideResult;

        if (nameUpdateDecide) {
            const nameAdded = await app.setNoteName(noteHandle, nameUpdateDecide);
            await app.alert(nameAdded ? "Note Name Updated" : "Failed to Update Note Name");
        }

        if (tagUpdateDecide) {
            const tagAdded = await app.addNoteTag({ uuid: noteUUID }, tagUpdateDecide);
            await app.alert(tagAdded ? "Tag added" : "Failed to add tag");
        }
    } catch (error) {
        alertGeminiError(app, error);
    }
}
