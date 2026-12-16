/**
 * Gemini AI — Amplenote plugin entry point.
 * Slim orchestrator only; all handlers live in lib/features/.
 * Requires the "Gemini API Key" plugin setting.
 *
 * Entry points: replaceText, insertText, noteOption, imageOption,
 * linkOption, taskOption, eventOption, appOption, dailyJotOption,
 * suggestScheduledTasks, suggestTaskTargetNotes, validateSettings,
 * linkTarget, onPluginCall, renderEmbed, onEmbedCall.
 */
import {
    handleSelectedText,
    handleNoteAnalysis,
    handleNoteNameTag,
    handleImageText,
    handleMultiNote,
    handleGroundingSearch,
    handleGeneralText,
    handleTaskAnalysis,
    handleEventTaskAnalysis,
    handleInsertPrompt,
    handleDailyJotPlan,
    handleLinkAnalysis,
    suggestScheduledTasks,
    suggestTaskTargetNotes,
    validateGeminiSettings,
    handleLinkTarget,
    handlePluginCall,
    handleGeminiEmbedCall,
    renderGeminiChatEmbed,
    handleOpenGeminiChat
} from "./lib/features/index.js";

export default {
    replaceText: {
        "Selected Text": handleSelectedText
    },
    noteOption: {
        "Note": handleNoteAnalysis,
        "Note Name Tag": handleNoteNameTag
    },
    imageOption: {
        "Text Image": handleImageText
    },
    appOption: {
        "Include Multiple Notes For AI Prompting": handleMultiNote,
        "Grounding with Google Search (Paid*)": handleGroundingSearch,
        "General AI Text Generation": handleGeneralText,
        "Gemini Chat": handleOpenGeminiChat
    },
    taskOption: {
        "Task": handleTaskAnalysis
    },
    eventOption: {
        "AI Task Analysis": handleEventTaskAnalysis
    },
    insertText: {
        "Insert": handleInsertPrompt
    },
    dailyJotOption: {
        "Plan Today": handleDailyJotPlan
    },
    linkOption: {
        "Link": handleLinkAnalysis
    },
    suggestScheduledTasks,
    suggestTaskTargetNotes,
    validateSettings: validateGeminiSettings,
    linkTarget: handleLinkTarget,
    onPluginCall: handlePluginCall,
    renderEmbed: renderGeminiChatEmbed,
    onEmbedCall: handleGeminiEmbedCall
};
