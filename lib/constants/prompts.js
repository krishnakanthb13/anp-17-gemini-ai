/**
 * Prompt-dialog constants: disclaimer/cancel strings, the shared extra
 * prompt fields, and each feature's "Prompting Type" option list.
 * Option lists/defaults are preserved exactly as in the original handlers
 * (insertText reorders the selected-text list and changes the default).
 */

export const DISCLAIMER =
    "Disclaimer: Please be aware that humans may review or read any shared content to ensure compliance, quality, and accuracy in accordance with Gemini's policies.";

export const CANCELLED_MESSAGE = "Operation has been cancelled. Tata! Bye Bye! Cya!";

export const SYSTEM_INSTRUCTION_FIELD = {
    label: "AI System Instructions",
    placeholder: "Eg: You are a cat. Your name is Neko. OR You are a Teacher, Review my Document.",
    type: "text"
};

/** Extra fields after "AI System Instructions" (Grounding omits the system field). */
export const STANDARD_EXTRA_FIELDS = [
    { label: "Add contextual information", placeholder: "Eg: Assume the audience is a group of high school students.", type: "string" },
    { label: "Specify any constraints", placeholder: "Eg: Summarize in no more than 50 words.", type: "string" },
    { label: "Define the format of the response", placeholder: "Eg: Provide a list of bullet points.", type: "string" },
    { label: "Specify the tone or style", placeholder: "Eg: Formal, friendly, persuasive", type: "string" },
    { label: "Other Free Text requests", placeholder: "Eg: Provide relevant examples or comparisons", type: "string" }
];

/** Selected Text, General AI Text Generation, and Grounding. */
export const SELECTED_TEXT_PROMPT_TYPES = [
    { label: "Summarize", value: "Summarize this text" },
    { label: "Rephrase", value: "Rephrase this text" },
    { label: "Explain/Define (Points)", value: "Explain or Define this text as points" },
    { label: "Explain/Define (Paragraph)", value: "Explain or Define this text as paragraph" },
    { label: "Actionable Points", value: "Convert into Actionable Points" },
    { label: "Answer Question", value: "Answer the below question" },
    { label: "Complete the Sentence", value: "Complete the Sentence" },
    { label: "Rhymes With (One-word)", value: "Give 5 Rhyming Synonyms and Antonyms" },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

/** Note and Text Image (identical lists in the original). */
export const NOTE_PROMPT_TYPES = [
    { label: "Summarize", value: "Summarize this text" },
    { label: "Rephrase", value: "Rephrase this text" },
    { label: "Actionable Points", value: "Convert into Actionable Points" },
    { label: "Answer Questions", value: "Answer the below questions" },
    { label: "Organise Groceries", value: "Sort and Organize Groceries as a list of shopping items" },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

export const MULTI_NOTE_PROMPT_TYPES = [
    { label: "Summarize", value: "Summarize these Multiple Notes" },
    { label: "Compare", value: "Compare these Multiple Notes" },
    { label: "Link them", value: "Find or Link these notes together" },
    { label: "Actionable Points", value: "Convert into Actionable Points from these Multiple Notes" },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

export const TASK_PROMPT_TYPES = [
    { label: "Give Reasons: Why Should I Do This?", value: "Outline reasons to accomplish this task, adding motivational quotes, affirmations, or positive reinforcements bullet points." },
    { label: "Elaborate on the Task", value: "Expand on the task into a 500-word paragraph to gain clarity and depth." },
    { label: "Break Task into Smaller Steps", value: "Divide the task into smaller, manageable steps. Assess complexity and prioritize the steps with helpful hints." },
    { label: "Break & Assign Deadlines", value: "Divide the task into smaller, manageable steps. Set realistic deadlines for each part of the task to create a timeline for completion." },
    { label: "Identify Required Resources", value: "List the tools, information, or resources needed to complete the task efficiently." },
    { label: "Identify Potential Obstacles", value: "Anticipate possible challenges and outline solutions to stay prepared and motivated." },
    { label: "Define Success Criteria", value: "Describe how you’ll know when the task is complete, establishing clear success markers." },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

/** Insert Text — same options as Selected Text, reordered (default: Explain as points). */
export const INSERT_PROMPT_TYPES = [
    { label: "Explain/Define (Points)", value: "Explain or Define this text as points" },
    { label: "Explain/Define (Paragraph)", value: "Explain or Define this text as paragraph" },
    { label: "Summarize", value: "Summarize this text" },
    { label: "Rephrase", value: "Rephrase this text" },
    { label: "Actionable Points", value: "Convert into Actionable Points" },
    { label: "Answer Question", value: "Answer the below question" },
    { label: "Complete the Sentence", value: "Complete the Sentence" },
    { label: "Rhymes With (One-word)", value: "Give 5 Rhyming Synonyms and Antonyms" },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

export const ENERGY_LEVELS = [
    { label: "Low - Drained, Need a Gentle Push", value: "Low - Drained, Need a Gentle Push" },
    { label: "Normal - Calm, Relaxed", value: "Normal - Calm, Relaxed" },
    { label: "High - Excited, Possibility", value: "High - Excited, Possibility" },
    { label: "Extra-ordinary - Delighted, Abundance", value: "Extra-ordinary - Delighted, Abundance" }
];

export const DAILY_JOT_PROMPT_TYPES = [
    { label: "Plan rest of the day", value: "Outline a detailed plan for the entire day in point format for the rest of the day." },
    { label: "Plan for Morning", value: "Outline a detailed plan for the morning as a descriptive paragraph." },
    { label: "Plan for Midday", value: "Outline a detailed plan of activities and priorities for midday." },
    { label: "Plan for Evening", value: "Outline a detailed plan for evening to improve clarity and tone." },
    { label: "Plan for 2H: 30M Blocks", value: "Break down tasks into actionable steps fitting within 2 hours and 30 minute blocks." },
    { label: "Plan for 4H: 30M Blocks + 1 15M Break", value: "Break down tasks into actionable steps fitting within 4 hours, 30 minute blocks, 15 minute break inbetween." },
    { label: "Break down the Task / Plan", value: "Break down the Task / Plan mentioned into actionable steps." },
    { label: "Give me Something to Read", value: "Respond with a concise yet detailed content rich 500 word Essay on the Task / Plan to read and act on." },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

/** Text Image — the image itself is sent to Gemini (vision), not only its OCR text. */
export const IMAGE_PROMPT_TYPES = [
    { label: "Describe Image", value: "Describe this image in detail" },
    { label: "Extract Text (OCR)", value: "Extract all readable text from this image verbatim" },
    { label: "Explain/Define (Points)", value: "Explain or Define this image as points" },
    { label: "Actionable Points", value: "Convert into Actionable Points from this image" },
    { label: "Summarize", value: "Summarize this image and its text" },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];

export const LINK_PROMPT_TYPES = [
    { label: "Summarize", value: "Obtain Title and Summarize the data in Website from the URL" },
    { label: "Explain/Define (Points)", value: "Obtain Title and Explain or Define the data in Website from the URL as points" },
    { label: "Explain/Define (Paragraph)", value: "Obtain Title and Explain or Define the data in Website from the URL as paragraph" },
    { label: "Actionable Points", value: "Obtain Title and the data in Website from the URL into Actionable Points" },
    { label: "Other (Fill following boxes)", value: "Customized - Use the below Details" }
];
