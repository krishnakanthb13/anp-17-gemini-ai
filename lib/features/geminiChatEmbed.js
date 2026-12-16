/**
 * renderEmbed + opener: a minimal "Ask Gemini" chat embed (sidebar Peek
 * Viewer). The embed page collects a prompt + model and calls the host via
 * window.callAmplenotePlugin, which geminiChatEmbed's onEmbedCall handler
 * (pluginCall.js) answers with {text} / {error}. All user/model text is
 * rendered with textContent — nothing is injected as HTML.
 */
import { buildModelOptions, DEFAULT_GEMINI_MODEL } from "../constants/models.js";

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/**
 * @param {object} app - Amplenote app interface.
 * @param {...*} args - Embed args (unused; chat page is static besides models).
 * @returns {string} Self-contained HTML for the embed iframe.
 */
export function renderGeminiChatEmbed(app, ...args) {
    const optionsHtml = buildModelOptions()
        .map(model => `<option value="${escapeHtml(model.value)}"${model.value === DEFAULT_GEMINI_MODEL ? " selected" : ""}>${escapeHtml(model.label)}</option>`)
        .join("");

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: sans-serif; margin: 12px; }
  textarea { width: 100%; box-sizing: border-box; }
  select, button { margin-top: 8px; }
  button:hover { background: #e8e8e8; }
  button:disabled { opacity: 0.5; }
  #status { color: #666; margin-top: 8px; }
  #out { white-space: pre-wrap; margin-top: 12px; border-top: 1px solid #ccc; padding-top: 12px; }
</style>
</head>
<body>
  <h3>Gemini AI</h3>
  <p>Ask Gemini anything. Answers come from this plugin's API key.</p>
  <textarea id="prompt" rows="6" placeholder="Eg: Summarize the difference between TCP and UDP"></textarea>
  <br>
  <select id="model">${optionsHtml}</select>
  <button id="go">Ask Gemini</button>
  <div id="status"></div>
  <pre id="out"></pre>
  <script>
    (function () {
      var btn = document.getElementById("go");
      var promptInput = document.getElementById("prompt");
      var modelSelect = document.getElementById("model");
      var status = document.getElementById("status");
      var out = document.getElementById("out");
      btn.addEventListener("click", function () {
        var prompt = promptInput.value.trim();
        if (!prompt) { status.textContent = "Type a prompt first."; return; }
        btn.disabled = true;
        status.textContent = "Asking Gemini...";
        out.textContent = "";
        Promise.resolve().then(function () {
          return window.callAmplenotePlugin({ prompt: prompt, model: modelSelect.value });
        }).then(function (res) {
          btn.disabled = false;
          status.textContent = "";
          if (res && res.text) {
            out.textContent = res.text;
          } else if (res && res.error) {
            out.textContent = "Gemini AI failed: " + res.error;
          } else {
            out.textContent = "No response from the plugin host.";
          }
        }).catch(function (err) {
          btn.disabled = false;
          status.textContent = "";
          out.textContent = "Gemini AI failed: " + String(err && err.message || err);
        });
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * appOption["Gemini Chat"] — open this plugin's sidebar embed.
 * @param {object} app - Amplenote app interface.
 * @returns {Promise<void>}
 */
export async function handleOpenGeminiChat(app) {
    try {
        const opened = await app.openSidebarEmbed({ aspectRatio: 0.75, id: "gemini-chat" });
        if (!opened) {
            await app.alert('The Gemini chat embed is not available on this client. Use "General AI Text Generation" from jump-to instead.');
        }
    } catch (error) {
        await app.alert("Could not open the Gemini chat embed: " + String(error?.message || error));
    }
}
