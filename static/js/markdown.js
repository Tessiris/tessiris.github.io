// Copyright (c) 2026 Quasar Labs. All Rights Reserved.
// XSS-safe Markdown + Rich Syntax-Highlighted Code Block Renderer (PowerShell, Python, JS/TS, Rust, Bash, JSON, SQL, CSS)

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const LANG_EXT_MAP = {
  powershell: "ps1",
  ps1: "ps1",
  python: "py",
  py: "py",
  javascript: "js",
  js: "js",
  typescript: "ts",
  ts: "ts",
  rust: "rs",
  rs: "rs",
  bash: "sh",
  sh: "sh",
  json: "json",
  sql: "sql",
  html: "html",
  css: "css",
  cpp: "cpp",
  c: "c",
};

const KEYWORDS_BY_LANG = {
  powershell:
    /\b(function|param|if|elseif|else|switch|foreach|for|while|do|try|catch|finally|return|break|continue|class|enum|filter|begin|process|end|throw|trap|using|in)\b/gi,
  python:
    /\b(def|class|import|from|as|if|elif|else|for|while|try|except|finally|with|return|yield|async|await|lambda|pass|break|continue|raise|assert|in|is|not|and|or|None|True|False)\b/g,
  javascript:
    /\b(const|let|var|function|return|if|else|for|while|switch|case|break|continue|try|catch|finally|throw|new|class|extends|import|export|default|async|await|typeof|instanceof|true|false|null|undefined)\b/g,
  rust:
    /\b(fn|let|mut|const|pub|struct|enum|impl|trait|for|in|while|loop|if|else|match|return|use|mod|crate|async|await|where|ref|move|true|false|Some|None|Ok|Err|Result|Option)\b/g,
  bash:
    /\b(if|then|else|elif|fi|for|do|done|while|case|esac|function|return|export|local|echo|exit|cd|set|unset|source)\b/g,
  sql:
    /\b(SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|IF|NOT|EXISTS|PRIMARY|KEY|ORDER|BY|GROUP|LIMIT|JOIN|LEFT|RIGHT|INNER|ON|AND|OR|AS|DESC|ASC|NULL)\b/gi,
};

/**
 * Lightweight, zero-dependency, XSS-safe tokenizer for vibrant syntax color-coding.
 */
export function highlightCode(rawCode, lang = "") {
  const norm = (lang || "").toLowerCase().trim();
  const family =
    norm === "ps1" || norm === "pwsh" || norm === "powershell"
      ? "powershell"
      : norm === "py" || norm === "python"
        ? "python"
        : norm === "js" || norm === "ts" || norm === "javascript" || norm === "typescript"
          ? "javascript"
          : norm === "rs" || norm === "rust"
            ? "rust"
            : norm === "sh" || norm === "bash" || norm === "shell"
              ? "bash"
              : norm === "sql"
                ? "sql"
                : norm === "json"
                  ? "json"
                  : "generic";

  const tokens = [];
  const stash = (cls, text) => {
    const id = tokens.length;
    tokens.push(`<span class="tok-${cls}">${escapeHtml(text)}</span>`);
    return `\u0000${id}\u0001`;
  };

  let s = String(rawCode || "");

  // 1. Comments & Strings first so keywords inside them are never double-highlighted
  if (family === "powershell" || family === "python" || family === "bash") {
    s = s.replace(/(#[^\n]*)/g, (m) => stash("comment", m));
  } else if (family === "sql") {
    s = s.replace(/(--[^\n]*)/g, (m) => stash("comment", m));
  } else {
    s = s.replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g, (m) => stash("comment", m));
  }

  s = s.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g, (m) => stash("string", m));

  // 2. Escape remaining plain text before inserting span tags
  s = escapeHtml(s);

  // 3. Language-specific highlights
  if (family === "powershell") {
    s = s.replace(/(\$[A-Za-z_][A-Za-z0-9_:]*)/g, '<span class="tok-var">$1</span>');
    s = s.replace(/\b([A-Z][a-z]+-[A-Za-z0-9]+)\b/g, '<span class="tok-fn">$1</span>');
    s = s.replace(/(\s)(-[A-Za-z][A-Za-z0-9_]*)\b/g, '$1<span class="tok-flag">$2</span>');
  } else if (family === "bash") {
    s = s.replace(/(\$[A-Za-z_][A-Za-z0-9_]*|\$\{[^}]+\})/g, '<span class="tok-var">$1</span>');
    s = s.replace(/(\s)(--?[A-Za-z][A-Za-z0-9_-]*)/g, '$1<span class="tok-flag">$2</span>');
  } else if (family === "json") {
    s = s.replace(/\b(true|false|null)\b/g, '<span class="tok-kw">$1</span>');
  }

  const kwRe = KEYWORDS_BY_LANG[family];
  if (kwRe) {
    s = s.replace(kwRe, '<span class="tok-kw">$1</span>');
  }

  // Numbers & function calls
  s = s.replace(/\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  if (family !== "powershell" && family !== "json") {
    s = s.replace(/\b([A-Za-z_][A-Za-z0-9_]*)(?=\s*\()/g, '<span class="tok-fn">$1</span>');
  }

  // Restore stashed strings & comments
  s = s.replace(/\u0000(\d+)\u0001/g, (_, idx) => tokens[Number(idx)] || "");
  return s;
}

function renderInline(line) {
  let html = escapeHtml(line);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  html = html.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a class="md-link" href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  html = html.replace(
    /(^|[\s(])(@[A-Za-z0-9_-]{2,28})\b/g,
    '$1<span class="md-mention">$2</span>'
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
        const headerRaw = nl === -1 ? "code" : inner.slice(0, nl).trim() || "code";
        const [langPart, titlePart] = headerRaw.split("|").map((x) => x.trim());
        const lang = langPart || "code";
        const filename = titlePart || `snippet.${LANG_EXT_MAP[lang.toLowerCase()] || "txt"}`;
        const code = nl === -1 ? inner : inner.slice(nl + 1).trimEnd();
        const highlightedLines = highlightCode(code, lang).split("\n");
        const encoded = encodeURIComponent(code);
        const linesHtml = highlightedLines
          .map(
            (ln, i) =>
              `<div class="code-line"><span class="code-ln">${i + 1}</span><span class="code-src">${ln || " "}</span></div>`
          )
          .join("");
        return `
          <div class="code-card">
            <div class="code-card-head">
              <span style="display:flex;align-items:center;gap:7px;">
                <span class="code-lang-pill">${escapeHtml(lang)}</span>
                ${titlePart ? `<span style="color:#cbd5e1;text-transform:none;">${escapeHtml(titlePart)}</span>` : ""}
              </span>
              <span style="display:flex;gap:5px;">
                <button class="msg-action-btn" data-save-code="${encoded}" data-save-name="${escapeHtml(filename)}">⬇ Save</button>
                <button class="msg-action-btn" data-copy-code="${encoded}">Copy</button>
              </span>
            </div>
            <pre class="code-pre"><code>${linesHtml}</code></pre>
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
