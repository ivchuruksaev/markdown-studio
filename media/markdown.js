(function markdownModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PetyaMarkdown = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createMarkdownApi() {
  'use strict';

  const blockStart = /^(?:\s*$|#{1,6}\s+|```|~~~|\$\$\s*$|\s*[-*_]\s*[-*_]\s*[-*_]|\s*>|\s*(?:[-+*]|\d+[.)])\s+|\s*\|)/;

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttribute(value) {
    return escapeHtml(String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ''));
  }

  function safeUrl(value, image) {
    const url = String(value ?? '').trim();
    if (!url) return '';
    if (image && /^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(url)) return url;
    if (/^(?:https?:|mailto:|tel:)/i.test(url) || /^(?:#|\/|\.\.?\/)/.test(url)) {
      return url;
    }
    if (!/^[a-z][a-z\d+.-]*:/i.test(url)) return url;
    return '#';
  }

  function slugify(value) {
    const slug = String(value ?? '')
      .toLocaleLowerCase()
      .replace(/<[^>]+>/g, '')
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-');
    return slug || 'section';
  }

  function parseOutline(markdown) {
    const result = [];
    const seen = new Map();
    let fenced = false;
    let fenceMark = '';
    String(markdown ?? '').split(/\r?\n/).forEach((line, lineNumber) => {
      const fence = line.match(/^\s*(```+|~~~+)/);
      if (fence) {
        if (!fenced) {
          fenced = true;
          fenceMark = fence[1][0];
        } else if (fence[1][0] === fenceMark) {
          fenced = false;
        }
        return;
      }
      if (fenced) return;
      const match = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (!match) return;
      const text = match[2].replace(/[*_~`[\]]/g, '').trim();
      const base = slugify(text);
      const count = seen.get(base) || 0;
      seen.set(base, count + 1);
      result.push({
        level: match[1].length,
        text,
        line: lineNumber,
        id: count ? `${base}-${count + 1}` : base
      });
    });
    return result;
  }

  function documentStats(markdown) {
    const source = String(markdown ?? '');
    const withoutCode = source
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/~~~[\s\S]*?~~~/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      .replace(/!?(?:\[[^\]]*\])\([^)]*\)/g, '$1')
      .replace(/[#>*_~|$\\-]/g, ' ');
    const words = withoutCode.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || [];
    const characters = source.replace(/\s/g, '').length;
    const minutes = Math.max(words.length ? 1 : 0, Math.ceil(words.length / 220));
    return {
      words: words.length,
      characters,
      lines: source ? source.split(/\r?\n/).length : 0,
      minutes
    };
  }

  function typograph(value) {
    return value
      .replace(/(^|[\s(])"([^"\n]+)"(?=$|[\s).,!?:;])/g, '$1“$2”')
      .replace(/(^|[\s(])'([^'\n]+)'(?=$|[\s).,!?:;])/g, '$1‘$2’')
      .replace(/\s---\s/g, ' — ')
      .replace(/\s--\s/g, ' – ')
      .replace(/\.\.\./g, '…');
  }

  function renderInline(input, context) {
    const tokens = [];
    const stash = (html) => {
      const marker = `\u0000PETYA${tokens.length}\u0000`;
      tokens.push(html);
      return marker;
    };
    let value = String(input ?? '');

    value = value.replace(/\\([\\`*{}\[\]()#+\-.!_$>|~])/g, (_, literal) => stash(escapeHtml(literal)));
    value = value.replace(/(`+)([\s\S]*?[^`])\1/g, (_, __, code) => stash(`<code>${escapeHtml(code.trim())}</code>`));
    value = value.replace(/\$([^$\n]+?)\$/g, (_, math) => stash(
      `<span class="math math-inline" data-math="${escapeAttribute(math.trim())}">${escapeHtml(math.trim())}</span>`
    ));
    value = value.replace(/!\[([^\]]*)\]\((\S+?)(?:\s+["']([^"']*)["'])?\)/g, (_, alt, url, title) => {
      const clean = safeUrl(url, true);
      const titleAttr = title ? ` title="${escapeAttribute(title)}"` : '';
      return stash(`<img src="${escapeAttribute(clean)}" alt="${escapeAttribute(alt)}"${titleAttr}>`);
    });
    value = value.replace(/\[([^\]]+)\]\((\S+?)(?:\s+["']([^"']*)["'])?\)/g, (_, label, url, title) => {
      const clean = safeUrl(url, false);
      const titleAttr = title ? ` title="${escapeAttribute(title)}"` : '';
      return stash(`<a href="${escapeAttribute(clean)}"${titleAttr}>${renderInline(label, { ...context, typography: false })}</a>`);
    });
    value = value.replace(/\[\^([^\]]+)\]/g, (_, id) => {
      const safeId = slugify(id);
      context.usedFootnotes.add(id);
      return stash(`<sup class="footnote-ref"><a href="#fn-${safeId}" id="fnref-${safeId}">${escapeHtml(id)}</a></sup>`);
    });

    value = escapeHtml(value);
    value = value
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
    if (context.typography) value = typograph(value);
    if (context.lineBreaks) value = value.replace(/ {2,}\n/g, '<br>\n').replace(/\n/g, '<br>\n');
    value = value.replace(/\u0000PETYA(\d+)\u0000/g, (_, index) => tokens[Number(index)] || '');
    return value;
  }

  function splitTableRow(line) {
    let source = String(line).trim();
    if (source.startsWith('|')) source = source.slice(1);
    if (source.endsWith('|')) source = source.slice(0, -1);
    const cells = [];
    let current = '';
    let escaped = false;
    for (const char of source) {
      if (escaped) {
        current += char;
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
        current += char;
      } else if (char === '|') {
        cells.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    cells.push(current.trim());
    return cells;
  }

  function isTableDivider(line) {
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
  }

  function tableAlignments(line) {
    return splitTableRow(line).map((cell) => {
      const value = cell.trim();
      if (value.startsWith(':') && value.endsWith(':')) return 'center';
      if (value.endsWith(':')) return 'right';
      if (value.startsWith(':')) return 'left';
      return '';
    });
  }

  function renderList(entries, context, index, indent) {
    let cursor = index;
    const tag = entries[cursor].ordered ? 'ol' : 'ul';
    const start = entries[cursor].ordered ? Number(entries[cursor].marker.replace(/\D/g, '')) || 1 : 0;
    const startAttr = tag === 'ol' && start !== 1 ? ` start="${start}"` : '';
    let html = `<${tag}${startAttr} class="${entries.some((entry) => entry.task) ? 'task-list' : ''}">`;
    while (cursor < entries.length && entries[cursor].indent === indent) {
      const entry = entries[cursor];
      const taskClass = entry.task ? ' class="task-list-item"' : '';
      html += `<li${taskClass} data-source-line="${entry.line}">`;
      if (entry.task) {
        html += `<input type="checkbox" data-task-line="${entry.line}"${entry.checked ? ' checked' : ''}> `;
      }
      html += `<span>${renderInline(entry.content, context)}</span>`;
      cursor += 1;
      if (cursor < entries.length && entries[cursor].indent > indent) {
        const nested = renderList(entries, context, cursor, entries[cursor].indent);
        html += nested.html;
        cursor = nested.index;
      }
      html += '</li>';
      if (cursor < entries.length && entries[cursor].indent < indent) break;
      if (cursor < entries.length && entries[cursor].indent === indent && entries[cursor].ordered !== (tag === 'ol')) break;
    }
    html += `</${tag}>`;
    return { html, index: cursor };
  }

  function tocHtml(outline) {
    if (!outline.length) return '<p class="empty-toc">No headings yet</p>';
    let html = '<nav class="table-of-contents" aria-label="Table of contents"><strong>Contents</strong><ol>';
    for (const item of outline) {
      html += `<li class="toc-level-${item.level}"><a href="#${escapeAttribute(item.id)}">${escapeHtml(item.text)}</a></li>`;
    }
    return `${html}</ol></nav>`;
  }

  function renderMarkdown(markdown, options) {
    const config = {
      typography: options?.typography !== false,
      lineBreaks: options?.lineBreaks !== false,
      sourceLines: options?.sourceLines !== false,
      lineOffset: Number(options?.lineOffset || 0)
    };
    const source = String(markdown ?? '').replace(/\r\n?/g, '\n');
    const lines = source.split('\n');
    const outline = parseOutline(source);
    const footnotes = new Map();
    const usedFootnotes = new Set();
    const context = { ...config, footnotes, usedFootnotes };
    const output = [];
    const lineAttr = (line) => config.sourceLines ? ` data-source-line="${line + config.lineOffset}"` : '';
    const rangeAttr = (start, end) => config.sourceLines
      ? ` data-source-end="${end + config.lineOffset}" data-source-line="${start + config.lineOffset}"`
      : '';

    for (let scan = 0; scan < lines.length; scan += 1) {
      const match = lines[scan].match(/^\[\^([^\]]+)\]:\s*(.*)$/);
      if (match) footnotes.set(match[1], { text: match[2], line: scan });
    }

    let index = 0;
    if (lines[0]?.trim() === '---') {
      let end = 1;
      while (end < lines.length && lines[end].trim() !== '---') end += 1;
      if (end < lines.length) {
        const raw = lines.slice(1, end).join('\n');
        output.push(`<details class="frontmatter"${rangeAttr(0, end + 1)}><summary>Document metadata</summary><pre>${escapeHtml(raw)}</pre></details>`);
        index = end + 1;
      }
    }

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index += 1;
        continue;
      }
      if (/^\[\^[^\]]+\]:/.test(line)) {
        index += 1;
        continue;
      }
      if (/^\s*\[TOC\]\s*$/i.test(line)) {
        output.push(`<div${rangeAttr(index, index + 1)}>${tocHtml(outline)}</div>`);
        index += 1;
        continue;
      }

      const fence = line.match(/^\s*(```+|~~~+)\s*([^\s]*)\s*$/);
      if (fence) {
        const marker = fence[1];
        const language = fence[2] || '';
        const startLine = index;
        index += 1;
        const body = [];
        while (index < lines.length && !new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`).test(lines[index])) {
          body.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) index += 1;
        output.push(`<pre${rangeAttr(startLine, index)}><code${language ? ` class="language-${escapeAttribute(language)}" data-language="${escapeAttribute(language)}"` : ''}>${escapeHtml(body.join('\n'))}</code></pre>`);
        continue;
      }

      if (/^\s*\$\$\s*$/.test(line)) {
        const startLine = index;
        index += 1;
        const body = [];
        while (index < lines.length && !/^\s*\$\$\s*$/.test(lines[index])) {
          body.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) index += 1;
        const math = body.join('\n').trim();
        output.push(`<div class="math math-display" data-math="${escapeAttribute(math)}"${rangeAttr(startLine, index)}>${escapeHtml(math)}</div>`);
        continue;
      }

      const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (heading) {
        const item = outline.find((entry) => entry.line === index);
        const level = heading[1].length;
        output.push(`<h${level} id="${escapeAttribute(item?.id || slugify(heading[2]))}"${rangeAttr(index, index + 1)}>${renderInline(heading[2], context)}</h${level}>`);
        index += 1;
        continue;
      }

      if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        output.push(`<hr${rangeAttr(index, index + 1)}>`);
        index += 1;
        continue;
      }

      if (/^\s*>/.test(line)) {
        const startLine = index;
        const quote = [];
        while (index < lines.length && /^\s*>/.test(lines[index])) {
          quote.push(lines[index].replace(/^\s*>\s?/, ''));
          index += 1;
        }
        const alert = quote[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
        if (alert) {
          quote[0] = alert[2];
          output.push(`<aside class="alert alert-${alert[1].toLowerCase()}"${rangeAttr(startLine, index)}><strong>${escapeHtml(alert[1])}</strong>${renderMarkdown(quote.join('\n'), { ...config, sourceLines: false }).html}</aside>`);
        } else {
          output.push(`<blockquote${rangeAttr(startLine, index)}>${renderMarkdown(quote.join('\n'), { ...config, sourceLines: false }).html}</blockquote>`);
        }
        continue;
      }

      if (index + 1 < lines.length && line.includes('|') && isTableDivider(lines[index + 1])) {
        const startLine = index;
        const headers = splitTableRow(line);
        const aligns = tableAlignments(lines[index + 1]);
        index += 2;
        const rows = [];
        while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
          rows.push({ cells: splitTableRow(lines[index]), line: index });
          index += 1;
        }
        let table = `<div class="table-wrap"${rangeAttr(startLine, index)}><table><thead><tr>`;
        headers.forEach((cell, cellIndex) => {
          table += `<th${aligns[cellIndex] ? ` style="text-align:${aligns[cellIndex]}"` : ''}>${renderInline(cell, context)}</th>`;
        });
        table += '</tr></thead><tbody>';
        rows.forEach((row) => {
          table += `<tr data-source-line="${row.line + config.lineOffset}">`;
          headers.forEach((_, cellIndex) => {
            table += `<td${aligns[cellIndex] ? ` style="text-align:${aligns[cellIndex]}"` : ''}>${renderInline(row.cells[cellIndex] || '', context)}</td>`;
          });
          table += '</tr>';
        });
        output.push(`${table}</tbody></table></div>`);
        continue;
      }

      const listMatch = line.match(/^(\s*)((?:[-+*])|(?:\d+[.)]))\s+(.+)$/);
      if (listMatch) {
        const entries = [];
        while (index < lines.length) {
          const item = lines[index].match(/^(\s*)((?:[-+*])|(?:\d+[.)]))\s+(.+)$/);
          if (!item) break;
          const task = item[3].match(/^\[([ xX])\]\s*(.*)$/);
          entries.push({
            indent: item[1].replace(/\t/g, '  ').length,
            marker: item[2],
            ordered: /^\d/.test(item[2]),
            task: Boolean(task),
            checked: task ? task[1].toLowerCase() === 'x' : false,
            content: task ? task[2] : item[3],
            line: index + config.lineOffset
          });
          index += 1;
        }
        let cursor = 0;
        while (cursor < entries.length) {
          const rendered = renderList(entries, context, cursor, entries[cursor].indent);
          const startLine = entries[cursor].line;
          const endLine = entries[Math.max(cursor, rendered.index - 1)].line + 1;
          const html = config.sourceLines
            ? rendered.html.replace(/^<(ol|ul)([^>]*)>/, `<$1$2 data-source-end="${endLine}" data-source-line="${startLine}">`)
            : rendered.html;
          output.push(html);
          cursor = rendered.index;
        }
        continue;
      }

      const startLine = index;
      const paragraph = [line.trim()];
      index += 1;
      while (index < lines.length && lines[index].trim() && !blockStart.test(lines[index])) {
        if (index + 1 < lines.length && lines[index].includes('|') && isTableDivider(lines[index + 1])) break;
        if (/^\[\^[^\]]+\]:/.test(lines[index])) break;
        paragraph.push(lines[index].trim());
        index += 1;
      }
      output.push(`<p${rangeAttr(startLine, index)}>${renderInline(paragraph.join('\n'), context)}</p>`);
    }

    const renderedFootnotes = [];
    for (const id of usedFootnotes) {
      const note = footnotes.get(id);
      if (!note) continue;
      const safeId = slugify(id);
      renderedFootnotes.push(`<li id="fn-${safeId}"${lineAttr(note.line)}>${renderInline(note.text, context)} <a class="footnote-back" href="#fnref-${safeId}" aria-label="Back to reference">↩</a></li>`);
    }
    if (renderedFootnotes.length) {
      output.push(`<section class="footnotes"><hr><ol>${renderedFootnotes.join('')}</ol></section>`);
    }

    return { html: output.join('\n'), outline, stats: documentStats(source) };
  }

  function plainTextTitle(markdown, fallback) {
    const firstHeading = parseOutline(markdown)[0];
    return firstHeading?.text || fallback || 'Markdown document';
  }

  function htmlDocument(markdown, options) {
    const title = plainTextTitle(markdown, options?.title);
    const rendered = options?.renderedHtml || renderMarkdown(markdown, { ...options, sourceLines: options?.sourceLines }).html;
    const extraCss = options?.extraCss || '';
    return `<!doctype html>
<html lang="${escapeAttribute(options?.language || 'en')}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light dark; --ink:#20242b; --muted:#65707c; --line:#d9dee5; --accent:#4169e1; --paper:#fff; --code:#f3f5f7; }
    @media (prefers-color-scheme: dark) { :root { --ink:#e7eaf0; --muted:#aab2bf; --line:#3c4450; --accent:#8eabff; --paper:#191c21; --code:#242931; } }
    * { box-sizing:border-box; }
    body { margin:0; color:var(--ink); background:var(--paper); font:17px/1.68 ui-serif, Georgia, Cambria, "Times New Roman", serif; }
    article { width:min(860px, calc(100% - 48px)); margin:0 auto; padding:64px 0 96px; }
    h1,h2,h3,h4,h5,h6 { margin:1.55em 0 .55em; line-height:1.22; font-family:ui-sans-serif,system-ui,sans-serif; letter-spacing:-.02em; }
    h1 { font-size:2.35em; border-bottom:1px solid var(--line); padding-bottom:.35em; } h2 { font-size:1.72em; } h3 { font-size:1.35em; }
    p { margin:.8em 0; } a { color:var(--accent); text-decoration-thickness:.08em; text-underline-offset:.15em; }
    img { display:block; max-width:100%; height:auto; margin:1.4em auto; border-radius:6px; }
    blockquote { margin:1.2em 0; padding:.25em 1.2em; color:var(--muted); border-left:4px solid var(--accent); }
    pre { overflow:auto; padding:1em 1.15em; border:1px solid var(--line); border-radius:8px; background:var(--code); font:14px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace; }
    code { padding:.15em .32em; border-radius:4px; background:var(--code); font:85% ui-monospace,SFMono-Regular,Consolas,monospace; } pre code { padding:0; background:none; }
    table { width:100%; border-collapse:collapse; margin:1.25em 0; font-family:ui-sans-serif,system-ui,sans-serif; font-size:.92em; } th,td { padding:.58em .72em; border:1px solid var(--line); } th { background:var(--code); }
    hr { border:0; border-top:1px solid var(--line); margin:2.2em 0; } li { margin:.24em 0; } .task-list { list-style:none; padding-left:1.3em; }
    .math-display { overflow-x:auto; margin:1.4em 0; padding:.8em; text-align:center; font-family:ui-monospace,monospace; }
    .frontmatter { color:var(--muted); font-family:ui-sans-serif,system-ui,sans-serif; } .frontmatter pre { white-space:pre-wrap; }
    .table-of-contents { padding:1.1em 1.3em; border:1px solid var(--line); border-radius:8px; } .table-of-contents ol { margin-bottom:0; }
    .toc-level-3 { margin-left:1em; } .toc-level-4,.toc-level-5,.toc-level-6 { margin-left:2em; }
    .alert { margin:1.2em 0; padding:.85em 1em; border:1px solid var(--line); border-left:5px solid var(--accent); border-radius:6px; } .alert > p:last-child { margin-bottom:0; }
    @media print { :root { color-scheme:light; --ink:#000; --paper:#fff; --line:#bbb; --code:#f5f5f5; } article { width:auto; padding:0; } a { color:inherit; } }
    ${extraCss}
  </style>
</head>
<body><article>${rendered}</article></body>
</html>`;
  }

  return {
    documentStats,
    escapeAttribute,
    escapeHtml,
    htmlDocument,
    parseOutline,
    plainTextTitle,
    renderInline,
    renderMarkdown,
    safeUrl,
    slugify,
    splitTableRow
  };
});
