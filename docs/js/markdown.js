// XSS-safe Telegram-grade Markdown & Fenced Code Block Renderer

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(line) {
  let html = escapeHtml(line);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  html = html.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noreferrer" style="color:#67e8f9;text-decoration:underline;">$1</a>'
  );
  return html;
}

export function renderMarkdown(text) {
  if (!text) return "";
  const segments = String(text).split(/(```[\s\S]*?```)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith("```") && seg.endsWith("```")) {
        const inner = seg.slice(3, -3);
        const nl = inner.indexOf("\n");
        const lang = nl === -1 ? "code" : inner.slice(0, nl).trim() || "code";
        const code = nl === -1 ? inner : inner.slice(nl + 1).trimEnd();
        const safeCode = escapeHtml(code);
        const encoded = encodeURIComponent(code);
        return `
          <div class="code-card">
            <div class="code-card-head">
              <span>${escapeHtml(lang)}</span>
              <button class="msg-action-btn" data-copy-code="${encoded}">Copy</button>
            </div>
            <pre><code>${safeCode}</code></pre>
          </div>`;
      }
      if (!seg) return "";
      return seg
        .split("\n")
        .map((line) => renderInline(line))
        .join("<br/>");
    })
    .join("");
}
