(function petyaEditor() {
  'use strict';

  const vscode = acquireVsCodeApi();
  const previewOnly = document.body.dataset.previewOnly === 'true';
  const persisted = vscode.getState() || {};
  const source = document.getElementById('sourceEditor');
  const visual = document.getElementById('visualEditor');
  const visualScroll = document.getElementById('visualScroll');
  const sourcePane = document.getElementById('sourcePane');
  const lineNumbers = document.getElementById('lineNumbers');
  const outline = document.getElementById('outline');
  const outlinePanel = document.getElementById('outlinePanel');
  const emptyState = document.getElementById('emptyState');
  const syncState = document.getElementById('syncState');
  const wordCount = document.getElementById('wordCount');
  const readingTime = document.getElementById('readingTime');
  const qualityScore = document.getElementById('qualityScore');
  const cursorPosition = document.getElementById('cursorPosition');
  const documentName = document.getElementById('documentName');
  const toast = document.getElementById('toast');
  const workspace = document.getElementById('workspace');
  const splitter = document.getElementById('splitter');
  const tableToolsBar = document.getElementById('tableTools');
  const blockEditing = window.PetyaBlockEditing;
  const tableApi = window.PetyaTableTools;

  let currentVersion = 0;
  let currentText = '';
  let baseUri = '';
  let renderOptions = { typography: true, lineBreaks: true };
  let debounceDelay = 220;
  let editTimer;
  let toastTimer;
  let mode = previewOnly ? 'preview' : (persisted.mode || 'split');
  let syncingScroll = false;
  let uploadSequence = 0;
  let pendingVisualBlock;
  let activeTable;
  let activeTableCell;
  let draggedOutlineEntry;
  let pendingSectionReveal;
  let sectionMoveSequence = 0;
  const uploads = new Map();
  const linkRequests = new Map();
  const tableRequests = new Map();

  function rememberState() {
    vscode.setState({
      mode,
      outline: !document.body.classList.contains('outline-hidden'),
      focus: document.body.classList.contains('focus-mode'),
      sourceRatio: workspace.style.getPropertyValue('--source-ratio') || persisted.sourceRatio || '50%'
    });
  }

  function showToast(message, isError) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('error', Boolean(isError));
    toast.classList.add('visible');
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
  }

  function setSync(label, state) {
    syncState.querySelector('span').textContent = label;
    syncState.dataset.state = state || 'ready';
  }

  function updateReview(review) {
    const score = Number(review?.score);
    if (!Number.isFinite(score)) {
      qualityScore.textContent = 'Review —';
      qualityScore.dataset.grade = '';
      return;
    }
    qualityScore.textContent = `Review ${score}`;
    qualityScore.dataset.grade = score >= 95 ? 'ready' : score >= 75 ? 'review' : 'attention';
    const issueCount = Number(review.issues) || 0;
    const openTasks = Number(review.openTasks) || 0;
    qualityScore.title = `${issueCount} editorial note${issueCount === 1 ? '' : 's'}${openTasks ? ` · ${openTasks} open task${openTasks === 1 ? '' : 's'}` : ''}`;
  }

  function updateLineNumbers() {
    const count = Math.max(1, source.value.split('\n').length);
    let content = '';
    for (let line = 1; line <= count; line += 1) content += `${line}\n`;
    lineNumbers.textContent = content;
    lineNumbers.scrollTop = source.scrollTop;
  }

  function updateCursor() {
    const before = source.value.slice(0, source.selectionStart);
    const pieces = before.split('\n');
    cursorPosition.textContent = `Ln ${pieces.length}, Col ${pieces[pieces.length - 1].length + 1}`;
  }

  function resolveDocumentUrl(value) {
    if (!value || /^(?:https?:|data:|blob:|#|mailto:|tel:)/i.test(value)) return value;
    try {
      return new URL(value, baseUri).toString();
    } catch {
      return value;
    }
  }

  function enhanceRenderedDocument() {
    visual.querySelectorAll('.math[data-math]').forEach((element) => {
      const formula = element.dataset.math || '';
      if (!window.katex) return;
      try {
        window.katex.render(formula, element, {
          displayMode: element.classList.contains('math-display'),
          throwOnError: false,
          strict: false,
          output: 'htmlAndMathml'
        });
      } catch {
        element.textContent = formula;
      }
    });
    visual.querySelectorAll('img[src]').forEach((image) => {
      const original = image.getAttribute('src');
      image.dataset.originalSrc = original;
      image.src = resolveDocumentUrl(original);
      image.addEventListener('error', () => image.classList.add('broken-image'), { once: true });
    });
    visual.querySelectorAll('a[href]').forEach((link) => {
      link.dataset.originalHref = link.getAttribute('href');
    });
    visual.querySelectorAll('.frontmatter, .footnotes').forEach((element) => {
      if (element.classList.contains('footnotes')) element.contentEditable = 'false';
    });
    prepareVisualBlocks();
  }

  function visualBlockKind(element) {
    const tag = element.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'p') return 'paragraph';
    if (tag === 'ul' || tag === 'ol') return 'list';
    if (tag === 'blockquote') return 'quote';
    if (tag === 'aside' && element.classList.contains('alert')) return 'alert';
    if (element.classList.contains('table-wrap')) return 'table';
    if (tag === 'hr') return 'rule';
    if (tag === 'pre') return 'code';
    if (element.classList.contains('math-display')) return 'math';
    if (element.classList.contains('frontmatter')) return 'frontmatter';
    if (element.querySelector('.table-of-contents')) return 'toc';
    if (element.classList.contains('footnotes')) return 'footnotes';
    return 'unknown';
  }

  function editInCodeButton(element, line) {
    if (element.querySelector(':scope > .visual-code-action')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'visual-code-action';
    button.contentEditable = 'false';
    button.textContent = 'Edit in Code';
    button.title = `Open Markdown source at line ${line + 1}`;
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      vscode.postMessage({ type: 'editInCode', line });
    });
    element.append(button);
  }

  function prepareVisualBlocks() {
    [...visual.children].forEach((element) => {
      element.dataset.visualBlock = 'true';
      const startLine = Number(element.dataset.sourceLine ?? element.querySelector('[data-source-line]')?.dataset.sourceLine);
      const endLine = Number(element.dataset.sourceEnd);
      const hasRange = Number.isFinite(startLine) && Number.isFinite(endLine) && endLine > startLine;
      let sourceSlice = '';
      if (hasRange && blockEditing) {
        const range = blockEditing.sourceRangeForLines(currentText, startLine, endLine);
        element.dataset.sourceStartOffset = String(range.start);
        element.dataset.sourceEndOffset = String(range.end);
        sourceSlice = currentText.slice(range.start, range.end);
      }
      const kind = visualBlockKind(element);
      const safe = hasRange && blockEditing?.isSafeVisualSource(sourceSlice, kind);
      element.dataset.visualSafe = String(Boolean(safe));
      element.classList.toggle('visual-locked', !safe);
      if (!safe) {
        element.contentEditable = 'false';
        editInCodeButton(element, Number.isFinite(startLine) ? startLine : 0);
      } else {
        element.removeAttribute('contenteditable');
      }
    });
  }

  function activeVisualBlock() {
    const selection = window.getSelection();
    let node = selection?.anchorNode;
    if (!node) return pendingVisualBlock;
    let element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    while (element && element.parentElement !== visual) element = element.parentElement;
    return element?.dataset.visualBlock === 'true' ? element : pendingVisualBlock;
  }

  function syncVisualBlock(block) {
    if (!block || block.dataset.visualSafe !== 'true' || !blockEditing) return false;
    const start = Number(block.dataset.sourceStartOffset);
    const end = Number(block.dataset.sourceEndOffset);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return false;
    const replacement = blockEditing.normalizeEol(serializeBlock(block), blockEditing.preferredEol(currentText));
    if (currentText.slice(start, end) === replacement) return true;

    const previousEnd = end;
    const nextText = `${currentText.slice(0, start)}${replacement}${currentText.slice(end)}`;
    const delta = replacement.length - (end - start);
    [...visual.children].forEach((candidate) => {
      const candidateStart = Number(candidate.dataset.sourceStartOffset);
      const candidateEnd = Number(candidate.dataset.sourceEndOffset);
      if (!Number.isFinite(candidateStart) || !Number.isFinite(candidateEnd)) return;
      if (candidate === block) {
        candidate.dataset.sourceEndOffset = String(start + replacement.length);
      } else if (candidateStart >= previousEnd) {
        candidate.dataset.sourceStartOffset = String(candidateStart + delta);
        candidate.dataset.sourceEndOffset = String(candidateEnd + delta);
      }
    });

    currentText = nextText;
    source.value = nextText;
    updateLineNumbers();
    const stats = window.PetyaMarkdown.documentStats(nextText);
    wordCount.textContent = `${stats.words} ${stats.words === 1 ? 'word' : 'words'}`;
    readingTime.textContent = `${stats.minutes} min read`;
    scheduleEdit(nextText);
    return true;
  }

  function renderOutline(entries) {
    outline.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'outline-empty';
      empty.textContent = 'Add headings to navigate the document.';
      outline.append(empty);
      return;
    }
    const stack = [];
    const structured = entries.map((entry) => {
      while (stack.length && stack[stack.length - 1].level >= entry.level) stack.pop();
      const result = { ...entry, parentLine: stack[stack.length - 1]?.line ?? -1 };
      stack.push(entry);
      return result;
    });
    const siblingGroups = new Map();
    structured.forEach((entry) => {
      const key = `${entry.parentLine}:${entry.level}`;
      if (!siblingGroups.has(key)) siblingGroups.set(key, []);
      siblingGroups.get(key).push(entry);
    });

    structured.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'outline-row';
      row.dataset.line = String(entry.line);
      row.dataset.level = String(entry.level);
      row.dataset.parentLine = String(entry.parentLine);
      row.draggable = !previewOnly;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = `outline-item level-${entry.level}`;
      button.textContent = entry.text;
      button.title = `Line ${entry.line + 1}`;
      button.dataset.line = String(entry.line);
      button.addEventListener('click', () => revealOutlineEntry(entry));
      button.addEventListener('keydown', (event) => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || previewOnly) return;
        event.preventDefault();
        requestSectionMove({
          fromLine: entry.line,
          direction: event.key === 'ArrowUp' ? 'up' : 'down'
        });
      });

      const siblings = siblingGroups.get(`${entry.parentLine}:${entry.level}`);
      const siblingIndex = siblings.findIndex((candidate) => candidate.line === entry.line);
      const up = outlineMoveButton('↑', `Move “${entry.text}” up`, siblingIndex === 0, () => {
        requestSectionMove({ fromLine: entry.line, direction: 'up' });
      });
      const down = outlineMoveButton('↓', `Move “${entry.text}” down`, siblingIndex === siblings.length - 1, () => {
        requestSectionMove({ fromLine: entry.line, direction: 'down' });
      });

      row.addEventListener('dragstart', (event) => {
        draggedOutlineEntry = entry;
        row.classList.add('dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(entry.line));
      });
      row.addEventListener('dragover', (event) => {
        if (!draggedOutlineEntry || draggedOutlineEntry.line === entry.line) return;
        if (draggedOutlineEntry.level !== entry.level || draggedOutlineEntry.parentLine !== entry.parentLine) return;
        event.preventDefault();
        clearOutlineDropTargets();
        const placement = event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2 ? 'before' : 'after';
        row.classList.add(placement === 'before' ? 'drop-before' : 'drop-after');
        row.dataset.dropPlacement = placement;
        event.dataTransfer.dropEffect = 'move';
      });
      row.addEventListener('drop', (event) => {
        event.preventDefault();
        if (!draggedOutlineEntry || !row.dataset.dropPlacement) return;
        requestSectionMove({
          fromLine: draggedOutlineEntry.line,
          targetLine: entry.line,
          placement: row.dataset.dropPlacement
        });
        clearOutlineDropTargets();
      });
      row.addEventListener('dragend', () => {
        draggedOutlineEntry = undefined;
        row.classList.remove('dragging');
        clearOutlineDropTargets();
      });

      row.append(button, up, down);
      outline.append(row);
    });
    if (Number.isFinite(pendingSectionReveal)) requestAnimationFrame(revealPendingSection);
  }

  function outlineMoveButton(label, title, disabled, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'outline-move';
    button.textContent = label;
    button.title = `${title} · Alt+${label === '↑' ? 'Up' : 'Down'}`;
    button.setAttribute('aria-label', title);
    button.disabled = disabled || previewOnly;
    button.addEventListener('click', handler);
    return button;
  }

  function clearOutlineDropTargets() {
    outline.querySelectorAll('.drop-before, .drop-after').forEach((row) => {
      row.classList.remove('drop-before', 'drop-after');
      delete row.dataset.dropPlacement;
    });
  }

  function requestSectionMove(payload) {
    if (previewOnly) return;
    clearTimeout(editTimer);
    sectionMoveSequence += 1;
    setSync('Moving section…', 'editing');
    vscode.postMessage({
      type: 'reorderSection',
      requestId: `section-${Date.now()}-${sectionMoveSequence}`,
      text: currentText,
      ...payload
    });
  }

  function revealOutlineEntry(entry) {
    const heading = visual.querySelector(`#${CSS.escape(entry.id)}`);
    if (mode === 'source') {
      const position = positionAtLine(entry.line);
      source.focus();
      source.setSelectionRange(position, position);
      source.scrollTop = Math.max(0, entry.line * 21 - source.clientHeight * 0.25);
      updateCursor();
    } else if (heading) {
      heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function revealPendingSection() {
    if (!Number.isFinite(pendingSectionReveal)) return;
    const button = outline.querySelector(`.outline-item[data-line="${pendingSectionReveal}"]`);
    const heading = visual.querySelector(`[data-source-line="${pendingSectionReveal}"]`);
    if (mode === 'source') selectSourceLine(pendingSectionReveal);
    else heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    button?.focus({ preventScroll: true });
    pendingSectionReveal = undefined;
  }

  function renderDocument(text, preserveScroll) {
    const scrollTop = visualScroll.scrollTop;
    const rendered = window.PetyaMarkdown.renderMarkdown(text, renderOptions);
    visual.innerHTML = rendered.html;
    activeTable = undefined;
    activeTableCell = undefined;
    tableToolsBar.hidden = true;
    enhanceRenderedDocument();
    renderOutline(rendered.outline);
    wordCount.textContent = `${rendered.stats.words} ${rendered.stats.words === 1 ? 'word' : 'words'}`;
    readingTime.textContent = `${rendered.stats.minutes} min read`;
    emptyState.hidden = Boolean(text.trim());
    if (preserveScroll) visualScroll.scrollTop = scrollTop;
  }

  function setMode(nextMode) {
    if (previewOnly) nextMode = 'preview';
    mode = nextMode;
    document.body.dataset.mode = mode;
    document.querySelectorAll('.mode-button').forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    visual.contentEditable = String(!previewOnly && mode === 'visual');
    visual.setAttribute('aria-label', mode === 'visual' ? 'Visual Markdown editor' : 'Markdown preview');
    if (mode !== 'visual') tableToolsBar.hidden = true;
    if (mode === 'split' || mode === 'visual' || mode === 'preview') renderDocument(source.value, true);
    rememberState();
  }

  function scheduleEdit(text) {
    if (previewOnly) return;
    clearTimeout(editTimer);
    setSync('Editing…', 'editing');
    editTimer = setTimeout(() => {
      currentText = text;
      vscode.postMessage({ type: 'edit', text, baseVersion: currentVersion });
      setSync('Synced', 'synced');
    }, debounceDelay);
  }

  function acceptDocument(message) {
    currentVersion = message.version;
    baseUri = message.baseUri || baseUri;
    renderOptions = { ...renderOptions, ...(message.options || {}) };
    debounceDelay = Number(message.options?.debounce) || debounceDelay;
    documentName.textContent = message.name || 'Markdown document';
    documentName.title = message.name || '';
    updateReview(message.review);
    const changed = currentText !== message.text;
    currentText = message.text;
    if (changed) {
      const selectionStart = source.selectionStart;
      const selectionEnd = source.selectionEnd;
      source.value = message.text;
      updateLineNumbers();
      source.setSelectionRange(Math.min(selectionStart, source.value.length), Math.min(selectionEnd, source.value.length));
      renderDocument(message.text, true);
    }
    setSync('Synced', 'synced');
  }

  function positionAtLine(line) {
    let position = 0;
    for (let index = 0; index < line && position < source.value.length; index += 1) {
      position = source.value.indexOf('\n', position);
      if (position < 0) return source.value.length;
      position += 1;
    }
    return position;
  }

  function selectSourceLine(line) {
    const start = positionAtLine(line);
    const end = source.value.indexOf('\n', start);
    source.focus({ preventScroll: true });
    source.setSelectionRange(start, end < 0 ? source.value.length : end);
    source.scrollTop = Math.max(0, line * 21 - source.clientHeight * 0.35);
    updateCursor();
  }

  function escapeMarkdownText(text) {
    return String(text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/([`*_~\[\]])/g, '\\$1');
  }

  function serializeInline(node) {
    if (node.nodeType === Node.TEXT_NODE) return escapeMarkdownText(node.nodeValue);
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const element = node;
    const tag = element.tagName.toLowerCase();
    if (element.classList.contains('math-inline')) return `$${element.dataset.math || element.textContent}$`;
    if (element.classList.contains('footnote-ref')) return `[^${element.textContent.trim()}]`;
    if (tag === 'br') return '  \n';
    if (tag === 'img') {
      const src = element.dataset.originalSrc || element.getAttribute('src') || '';
      return `![${element.getAttribute('alt') || ''}](${src})`;
    }
    const content = [...element.childNodes].map(serializeInline).join('');
    if (tag === 'strong' || tag === 'b') return `**${content}**`;
    if (tag === 'em' || tag === 'i') return `*${content}*`;
    if (tag === 'del' || tag === 's' || tag === 'strike') return `~~${content}~~`;
    if (tag === 'code') return `\`${element.textContent.replace(/`/g, '\\`')}\``;
    if (tag === 'a') return `[${content}](${element.dataset.originalHref || element.getAttribute('href') || ''})`;
    if (tag === 'input') return '';
    return content;
  }

  function directChildren(element, selector) {
    const childSelector = selector.replace(/:scope\s*>\s*/g, '');
    return [...element.children].filter((child) => child.matches(childSelector));
  }

  function serializeList(list, depth) {
    const lines = [];
    const ordered = list.tagName.toLowerCase() === 'ol';
    const start = Number(list.getAttribute('start') || 1);
    directChildren(list, ':scope > li').forEach((item, index) => {
      const nested = directChildren(item, ':scope > ul, :scope > ol');
      const contentNodes = [...item.childNodes].filter((node) => !(node.nodeType === Node.ELEMENT_NODE && ['UL', 'OL'].includes(node.tagName)));
      const taskInput = item.querySelector(':scope > input[type="checkbox"]');
      let content = contentNodes.map(serializeInline).join('').trim();
      if (taskInput) content = `[${taskInput.checked ? 'x' : ' '}] ${content}`;
      const marker = ordered ? `${start + index}.` : '-';
      lines.push(`${'  '.repeat(depth)}${marker} ${content}`.trimEnd());
      nested.forEach((childList) => lines.push(serializeList(childList, depth + 1)));
    });
    return lines.join('\n');
  }

  function serializeTable(table) {
    const headerCells = [...table.querySelectorAll('thead th')];
    const headers = headerCells.map((cell) => serializeInline(cell).replace(/\|/g, '\\|').trim());
    const alignment = headerCells.map((cell) => {
      const align = cell.style.textAlign;
      if (align === 'center') return ':---:';
      if (align === 'right') return '---:';
      if (align === 'left') return ':---';
      return '---';
    });
    const rows = [...table.querySelectorAll('tbody tr')].map((row) =>
      [...row.children].map((cell) => serializeInline(cell).replace(/\|/g, '\\|').trim())
    );
    return [headers, alignment, ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');
  }

  function serializeBlock(element) {
    if (element.nodeType === Node.TEXT_NODE) return element.nodeValue.trim() ? escapeMarkdownText(element.nodeValue.trim()) : '';
    if (element.nodeType !== Node.ELEMENT_NODE) return '';
    const tag = element.tagName.toLowerCase();
    if (element.classList.contains('footnotes')) return '';
    if (element.classList.contains('math-display')) return `$$\n${element.dataset.math || element.textContent}\n$$`;
    if (element.classList.contains('frontmatter')) {
      const metadata = element.querySelector('pre')?.textContent || '';
      return `---\n${metadata.trim()}\n---`;
    }
    if (element.querySelector(':scope > .table-of-contents') || element.classList.contains('table-of-contents')) return '[TOC]';
    if (/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${serializeInline(element).trim()}`;
    if (tag === 'p') return serializeInline(element).trim();
    if (tag === 'hr') return '---';
    if (tag === 'pre') {
      const code = element.querySelector('code');
      const language = code?.dataset.language || [...(code?.classList || [])].find((name) => name.startsWith('language-'))?.slice(9) || '';
      return `\`\`\`${language}\n${code?.textContent || element.textContent}\n\`\`\``;
    }
    if (tag === 'ul' || tag === 'ol') return serializeList(element, 0);
    if (tag === 'blockquote') {
      const content = [...element.childNodes].map(serializeBlock).filter(Boolean).join('\n\n');
      return content.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n');
    }
    if (tag === 'aside' && element.classList.contains('alert')) {
      const typeClass = [...element.classList].find((name) => name.startsWith('alert-')) || 'alert-note';
      const type = typeClass.slice(6).toUpperCase();
      const children = [...element.children].filter((child) => child.tagName.toLowerCase() !== 'strong');
      const content = children.map(serializeBlock).filter(Boolean).join('\n\n');
      return `> [!${type}]\n${content.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n')}`;
    }
    if (tag === 'table') return serializeTable(element);
    if (element.classList.contains('table-wrap')) {
      const table = element.querySelector('table');
      return table ? serializeTable(table) : '';
    }
    if (tag === 'details') return [...element.childNodes].map(serializeBlock).filter(Boolean).join('\n\n');
    if (tag === 'div' || tag === 'section' || tag === 'article') {
      return [...element.childNodes].map(serializeBlock).filter(Boolean).join('\n\n');
    }
    return serializeInline(element).trim();
  }

  function visualToMarkdown() {
    let result = [...visual.childNodes].map(serializeBlock).filter(Boolean).join('\n\n');
    const definitions = currentText.match(/^\[\^[^\]]+\]:\s*.*$/gm) || [];
    if (definitions.length) result += `\n\n${definitions.join('\n')}`;
    return `${result.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
  }

  function syncVisualEdit(block) {
    const target = block || activeVisualBlock();
    if (syncVisualBlock(target)) return;
    if (currentText.trim()) {
      showToast('This block is protected. Use Edit in Code.', true);
      renderDocument(currentText, true);
      return;
    }
    const markdownText = visualToMarkdown();
    currentText = markdownText;
    source.value = markdownText;
    updateLineNumbers();
    const stats = window.PetyaMarkdown.documentStats(markdownText);
    wordCount.textContent = `${stats.words} ${stats.words === 1 ? 'word' : 'words'}`;
    readingTime.textContent = `${stats.minutes} min read`;
    scheduleEdit(markdownText);
  }

  function replaceSourceSelection(replacement, selectionOffset, selectionLength) {
    const start = source.selectionStart;
    const end = source.selectionEnd;
    source.setRangeText(replacement, start, end, 'end');
    if (Number.isFinite(selectionOffset)) {
      const selectStart = start + selectionOffset;
      source.setSelectionRange(selectStart, selectStart + (selectionLength || 0));
    }
    source.dispatchEvent(new Event('input', { bubbles: true }));
    source.focus();
  }

  function prefixSelectedLines(prefix) {
    const start = source.value.lastIndexOf('\n', Math.max(0, source.selectionStart - 1)) + 1;
    const endBreak = source.value.indexOf('\n', source.selectionEnd);
    const end = endBreak < 0 ? source.value.length : endBreak;
    const selected = source.value.slice(start, end);
    const replacement = selected.split('\n').map((line) => `${prefix}${line}`).join('\n');
    source.setRangeText(replacement, start, end, 'select');
    source.dispatchEvent(new Event('input', { bubbles: true }));
    source.focus();
  }

  function requestLink(insertionMode) {
    const requestId = `link-${Date.now()}-${uploadSequence++}`;
    if (insertionMode === 'source') {
      const label = source.value.slice(source.selectionStart, source.selectionEnd);
      linkRequests.set(requestId, {
        mode: insertionMode,
        start: source.selectionStart,
        end: source.selectionEnd,
        label
      });
      vscode.postMessage({ type: 'requestLink', requestId, label });
      return;
    }
    const selection = window.getSelection();
    const range = selection?.rangeCount && visual.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : undefined;
    const label = range ? selection.toString() : '';
    linkRequests.set(requestId, { mode: insertionMode, range, block: activeVisualBlock(), label });
    vscode.postMessage({ type: 'requestLink', requestId, label });
  }

  function requestTable(insertionMode) {
    const requestId = `table-${Date.now()}-${uploadSequence++}`;
    if (insertionMode === 'source') {
      tableRequests.set(requestId, { mode: insertionMode, start: source.selectionStart, end: source.selectionEnd });
    } else {
      tableRequests.set(requestId, { mode: insertionMode, block: activeVisualBlock() });
    }
    vscode.postMessage({ type: 'requestTable', requestId });
  }

  function insertVisualMarkdownBlock(markdownText, referenceBlock) {
    const eol = blockEditing?.preferredEol(currentText) || '\n';
    const blockEnd = Number(referenceBlock?.dataset.sourceEndOffset);
    let nextText;
    let insertionStart;
    if (Number.isFinite(blockEnd)) {
      insertionStart = blockEnd + (eol.length * 2);
      nextText = `${currentText.slice(0, blockEnd)}${eol}${eol}${markdownText}${currentText.slice(blockEnd)}`;
    } else if (currentText.trim()) {
      const prefix = currentText.replace(/\s*$/, '');
      insertionStart = prefix.length + (eol.length * 2);
      nextText = `${prefix}${eol}${eol}${markdownText}${eol}`;
    } else {
      insertionStart = 0;
      nextText = `${markdownText}${eol}`;
    }
    currentText = nextText;
    source.value = nextText;
    updateLineNumbers();
    scheduleEdit(nextText);
    renderDocument(nextText, true);
    const insertionLine = nextText.slice(0, insertionStart).split(/\r\n|\n|\r/).length - 1;
    const insertedTable = [...visual.querySelectorAll('.table-wrap')]
      .find((wrapper) => Number(wrapper.dataset.sourceLine) === insertionLine);
    placeCaretInCell(insertedTable?.querySelector('th, td'));
  }

  function placeCaretInCell(cell) {
    if (!cell) return;
    cell.focus();
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    activeTableCell = cell;
    activeTable = cell.closest('table');
    updateTableTools();
  }

  function positionTableTools() {
    if (!activeTable || tableToolsBar.hidden) return;
    const rect = activeTable.getBoundingClientRect();
    const width = tableToolsBar.offsetWidth || 430;
    tableToolsBar.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, rect.left))}px`;
    tableToolsBar.style.top = `${Math.max(54, rect.top - 38)}px`;
  }

  function updateTableTools(cell) {
    if (cell) {
      activeTableCell = cell;
      activeTable = cell.closest('table');
    }
    if (mode !== 'visual' || !activeTable || !visual.contains(activeTable)) {
      tableToolsBar.hidden = true;
      return;
    }
    tableToolsBar.hidden = false;
    const rows = activeTable.tBodies[0]?.rows.length || 0;
    const columns = activeTable.tHead?.rows[0]?.cells.length || activeTable.rows[0]?.cells.length || 0;
    const dataRow = activeTableCell?.parentElement?.parentElement?.tagName === 'TBODY';
    tableToolsBar.querySelector('[data-table-action="removeRow"]').disabled = rows <= 1 || !dataRow;
    tableToolsBar.querySelector('[data-table-action="removeColumn"]').disabled = columns <= 1;
    positionTableTools();
  }

  function addDomTableRow(table, afterRow) {
    const body = table.tBodies[0] || table.createTBody();
    const columns = table.tHead?.rows[0]?.cells.length || table.rows[0]?.cells.length || 1;
    const rowIndex = afterRow?.parentElement === body ? afterRow.sectionRowIndex + 1 : body.rows.length;
    const row = body.insertRow(rowIndex);
    for (let column = 0; column < columns; column += 1) {
      const cell = row.insertCell();
      const alignment = table.tHead?.rows[0]?.cells[column]?.style.textAlign;
      if (alignment) cell.style.textAlign = alignment;
    }
    return row;
  }

  function syncTableOperation(focusCell) {
    const wrapper = activeTable?.closest('.table-wrap');
    if (wrapper) syncVisualEdit(wrapper);
    placeCaretInCell(focusCell || activeTableCell);
  }

  function performTableAction(action) {
    if (!activeTable || !activeTableCell) return;
    const column = activeTableCell.cellIndex;
    const currentRow = activeTableCell.closest('tr');
    const body = activeTable.tBodies[0];
    let focusCell = activeTableCell;
    if (action === 'addRow') {
      const row = addDomTableRow(activeTable, currentRow);
      focusCell = row.cells[Math.min(column, row.cells.length - 1)];
    } else if (action === 'removeRow') {
      if (!body || body.rows.length <= 1 || currentRow.parentElement !== body) return;
      const nextRow = currentRow.nextElementSibling || currentRow.previousElementSibling;
      currentRow.remove();
      focusCell = nextRow?.cells[Math.min(column, nextRow.cells.length - 1)];
    } else if (action === 'addColumn') {
      const insertAt = column + 1;
      [...activeTable.rows].forEach((row, rowIndex) => {
        const cell = document.createElement(rowIndex === 0 && activeTable.tHead ? 'th' : 'td');
        if (rowIndex === 0 && activeTable.tHead) cell.textContent = `Column ${row.cells.length + 1}`;
        row.insertBefore(cell, row.cells[insertAt] || null);
      });
      focusCell = currentRow.cells[insertAt];
    } else if (action === 'removeColumn') {
      if (activeTable.rows[0].cells.length <= 1) return;
      [...activeTable.rows].forEach((row) => row.cells[column]?.remove());
      focusCell = currentRow.cells[Math.min(column, currentRow.cells.length - 1)];
    } else if (action.startsWith('align')) {
      const alignment = { alignLeft: 'left', alignCenter: 'center', alignRight: 'right' }[action];
      [...activeTable.rows].forEach((row) => {
        if (row.cells[column]) row.cells[column].style.textAlign = alignment;
      });
      focusCell = currentRow.cells[column];
    }
    syncTableOperation(focusCell);
  }

  function formatSource(action) {
    const selected = source.value.slice(source.selectionStart, source.selectionEnd);
    switch (action) {
      case 'heading':
        prefixSelectedLines('## ');
        break;
      case 'bold':
        replaceSourceSelection(`**${selected || 'bold text'}**`, 2, (selected || 'bold text').length);
        break;
      case 'italic':
        replaceSourceSelection(`*${selected || 'italic text'}*`, 1, (selected || 'italic text').length);
        break;
      case 'strike':
        replaceSourceSelection(`~~${selected || 'struck text'}~~`, 2, (selected || 'struck text').length);
        break;
      case 'link': {
        requestLink('source');
        break;
      }
      case 'image': {
        const url = window.prompt('Image URL or relative path', 'assets/image.png');
        if (url) replaceSourceSelection(`![${selected || 'image'}](${url})`);
        break;
      }
      case 'unorderedList':
        prefixSelectedLines('- ');
        break;
      case 'task':
        prefixSelectedLines('- [ ] ');
        break;
      case 'quote':
        prefixSelectedLines('> ');
        break;
      case 'code':
        replaceSourceSelection(`\`\`\`\n${selected || 'code'}\n\`\`\``, 4, (selected || 'code').length);
        break;
      case 'math':
        replaceSourceSelection(selected.includes('\n') ? `$$\n${selected}\n$$` : `$${selected || 'E = mc^2'}$`, selected.includes('\n') ? 3 : 1, (selected || 'E = mc^2').length);
        break;
      case 'table':
        requestTable('source');
        break;
      default:
        break;
    }
  }

  function insertVisualHtml(html) {
    visual.focus();
    document.execCommand('insertHTML', false, html);
    syncVisualEdit();
  }

  function formatVisual(action) {
    visual.focus();
    switch (action) {
      case 'heading':
        document.execCommand('formatBlock', false, 'h2');
        break;
      case 'bold':
        document.execCommand('bold');
        break;
      case 'italic':
        document.execCommand('italic');
        break;
      case 'strike':
        document.execCommand('strikeThrough');
        break;
      case 'link': {
        requestLink('visual');
        return;
      }
      case 'image': {
        const url = window.prompt('Image URL or relative path', 'assets/image.png');
        if (url) insertVisualHtml(`<img src="${url.replace(/"/g, '&quot;')}" data-original-src="${url.replace(/"/g, '&quot;')}" alt="image">`);
        return;
      }
      case 'unorderedList':
        document.execCommand('insertUnorderedList');
        break;
      case 'task':
        insertVisualHtml('<ul class="task-list"><li class="task-list-item"><input type="checkbox"> <span>Task</span></li></ul>');
        return;
      case 'quote':
        document.execCommand('formatBlock', false, 'blockquote');
        break;
      case 'code':
        insertVisualHtml('<pre><code>code</code></pre><p><br></p>');
        return;
      case 'math': {
        const formula = window.prompt('LaTeX equation', 'E = mc^2');
        if (formula) {
          insertVisualHtml(`<span class="math math-inline" data-math="${formula.replace(/"/g, '&quot;')}">${formula}</span>&nbsp;`);
          enhanceRenderedDocument();
        }
        return;
      }
      case 'table':
        requestTable('visual');
        return;
      default:
        return;
    }
    syncVisualEdit();
  }

  function applyFormatting(action) {
    if (mode === 'visual') formatVisual(action);
    else if (mode === 'source' || mode === 'split') formatSource(action);
  }

  function uploadImage(file, insertionMode) {
    if (!file || !file.type.startsWith('image/')) return;
    const requestId = `image-${Date.now()}-${uploadSequence++}`;
    let range;
    if (insertionMode === 'visual') {
      const selection = window.getSelection();
      if (selection?.rangeCount && visual.contains(selection.anchorNode)) range = selection.getRangeAt(0).cloneRange();
    }
    uploads.set(requestId, {
      mode: insertionMode,
      start: source.selectionStart,
      end: source.selectionEnd,
      range
    });
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      vscode.postMessage({ type: 'uploadImage', requestId, fileName: file.name || 'pasted-image.png', dataUrl: reader.result });
      setSync('Uploading image…', 'editing');
    });
    reader.addEventListener('error', () => showToast('Could not read the image.', true));
    reader.readAsDataURL(file);
  }

  function handleImagePaste(event, insertionMode) {
    const file = [...(event.clipboardData?.files || [])].find((item) => item.type.startsWith('image/'));
    if (!file) return;
    event.preventDefault();
    uploadImage(file, insertionMode);
  }

  source.addEventListener('input', () => {
    updateLineNumbers();
    updateCursor();
    currentText = source.value;
    if (mode === 'split') renderDocument(source.value, true);
    else {
      const stats = window.PetyaMarkdown.documentStats(source.value);
      wordCount.textContent = `${stats.words} ${stats.words === 1 ? 'word' : 'words'}`;
      readingTime.textContent = `${stats.minutes} min read`;
    }
    scheduleEdit(source.value);
  });
  source.addEventListener('scroll', () => {
    lineNumbers.scrollTop = source.scrollTop;
    if (mode !== 'split' || syncingScroll) return;
    syncingScroll = true;
    const sourceRange = Math.max(1, source.scrollHeight - source.clientHeight);
    const visualRange = Math.max(1, visualScroll.scrollHeight - visualScroll.clientHeight);
    visualScroll.scrollTop = (source.scrollTop / sourceRange) * visualRange;
    requestAnimationFrame(() => { syncingScroll = false; });
  });
  source.addEventListener('click', updateCursor);
  source.addEventListener('keyup', updateCursor);
  source.addEventListener('select', updateCursor);
  source.addEventListener('paste', (event) => handleImagePaste(event, 'source'));
  source.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      replaceSourceSelection('  ');
    }
  });

  visual.addEventListener('beforeinput', () => {
    pendingVisualBlock = activeVisualBlock();
  });
  visual.addEventListener('input', () => {
    if (mode === 'visual') syncVisualEdit(pendingVisualBlock || activeVisualBlock());
    pendingVisualBlock = undefined;
  });
  visual.addEventListener('paste', (event) => handleImagePaste(event, 'visual'));
  visual.addEventListener('keydown', (event) => {
    if (mode !== 'visual' || event.key !== 'Tab') return;
    const cell = (event.target.nodeType === Node.ELEMENT_NODE ? event.target : event.target.parentElement)?.closest('th, td') || activeTableCell;
    const table = cell?.closest('table');
    if (!cell || !table) return;
    const cells = [...table.querySelectorAll('th, td')];
    const index = cells.indexOf(cell);
    if (event.shiftKey && index <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.shiftKey && index === cells.length - 1) {
      activeTable = table;
      activeTableCell = cell;
      const row = addDomTableRow(table, cell.closest('tr'));
      syncTableOperation(row.cells[0]);
      return;
    }
    placeCaretInCell(cells[index + (event.shiftKey ? -1 : 1)]);
  });
  visual.addEventListener('drop', (event) => {
    const file = [...(event.dataTransfer?.files || [])].find((item) => item.type.startsWith('image/'));
    if (!file || mode !== 'visual') return;
    event.preventDefault();
    uploadImage(file, 'visual');
  });
  visual.addEventListener('click', (event) => {
    const tableCell = event.target.closest('th, td');
    if (mode === 'visual' && tableCell) updateTableTools(tableCell);
    else if (mode === 'visual' && !event.target.closest('table')) tableToolsBar.hidden = true;
    const link = event.target.closest('a[href]');
    if (link) {
      event.preventDefault();
      const href = link.dataset.originalHref || link.getAttribute('href');
      if (href.startsWith('#')) {
        let id = href.slice(1);
        try { id = decodeURIComponent(id); } catch { /* Keep the literal fragment. */ }
        visual.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth' });
      } else vscode.postMessage({ type: 'openLink', href });
      return;
    }
    const checkbox = event.target.closest('input[type="checkbox"][data-task-line]');
    if (checkbox && mode !== 'visual') {
      vscode.postMessage({ type: 'toggleTask', line: Number(checkbox.dataset.taskLine), checked: checkbox.checked });
    }
  });
  visual.addEventListener('dblclick', (event) => {
    const mathElement = event.target.closest('.math[data-math]');
    if (mathElement && mode === 'visual') {
      const owner = mathElement.closest('[data-visual-block="true"]');
      if (owner?.dataset.visualSafe !== 'true') {
        const line = Number(owner?.dataset.sourceLine || mathElement.dataset.sourceLine || 0);
        showToast('Display equations open in Code to preserve their exact source.');
        vscode.postMessage({ type: 'editInCode', line });
        return;
      }
      const formula = window.prompt('Edit LaTeX equation', mathElement.dataset.math || '');
      if (formula !== null) {
        mathElement.dataset.math = formula;
        enhanceRenderedDocument();
        syncVisualEdit();
      }
      return;
    }
    const block = event.target.closest('[data-source-line]');
    if (!block) return;
    const line = Number(block.dataset.sourceLine);
    if (mode === 'split') selectSourceLine(line);
    else if (previewOnly) vscode.postMessage({ type: 'revealLine', line });
  });
  visualScroll.addEventListener('scroll', () => {
    positionTableTools();
    if (mode !== 'split' || syncingScroll) return;
    syncingScroll = true;
    const visualRange = Math.max(1, visualScroll.scrollHeight - visualScroll.clientHeight);
    const sourceRange = Math.max(1, source.scrollHeight - source.clientHeight);
    source.scrollTop = (visualScroll.scrollTop / visualRange) * sourceRange;
    lineNumbers.scrollTop = source.scrollTop;
    requestAnimationFrame(() => { syncingScroll = false; });
  });

  document.querySelectorAll('.mode-button').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });
  document.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => applyFormatting(button.dataset.action));
  });
  tableToolsBar.querySelectorAll('[data-table-action]').forEach((button) => {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => performTableAction(button.dataset.tableAction));
  });

  document.getElementById('saveButton').addEventListener('click', () => vscode.postMessage({ type: 'save' }));
  document.getElementById('printButton').addEventListener('click', () => window.print());
  document.getElementById('historyButton').addEventListener('click', () => vscode.postMessage({ type: 'openHistory' }));
  qualityScore.addEventListener('click', () => vscode.postMessage({ type: 'openReview' }));
  document.getElementById('outlineToggle').addEventListener('click', () => {
    document.body.classList.toggle('outline-hidden');
    rememberState();
  });
  document.getElementById('outlineClose').addEventListener('click', () => {
    document.body.classList.add('outline-hidden');
    rememberState();
  });
  document.getElementById('focusToggle').addEventListener('click', () => {
    document.body.classList.toggle('focus-mode');
    rememberState();
  });

  splitter.addEventListener('pointerdown', (event) => {
    if (mode !== 'split') return;
    splitter.setPointerCapture(event.pointerId);
    const move = (moveEvent) => {
      const bounds = workspace.getBoundingClientRect();
      const ratio = Math.min(75, Math.max(25, ((moveEvent.clientX - bounds.left) / bounds.width) * 100));
      workspace.style.setProperty('--source-ratio', `${ratio}%`);
    };
    const stop = () => {
      splitter.removeEventListener('pointermove', move);
      rememberState();
    };
    splitter.addEventListener('pointermove', move);
    splitter.addEventListener('pointerup', stop, { once: true });
    splitter.addEventListener('pointercancel', stop, { once: true });
  });

  document.addEventListener('keydown', (event) => {
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key.toLowerCase() === 's') {
      event.preventDefault();
      vscode.postMessage({ type: 'save' });
    } else if (command && event.key.toLowerCase() === 'b') {
      event.preventDefault();
      applyFormatting('bold');
    } else if (command && event.key.toLowerCase() === 'i') {
      event.preventDefault();
      applyFormatting('italic');
    } else if (command && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      applyFormatting('link');
    } else if (command && event.altKey && ['1', '2', '3'].includes(event.key) && !previewOnly) {
      event.preventDefault();
      setMode({ '1': 'source', '2': 'split', '3': 'visual' }[event.key]);
    }
  });

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message.type === 'document') {
      acceptDocument(message);
    } else if (message.type === 'sectionMoved') {
      pendingSectionReveal = Number(message.line);
      setSync('Section moved', 'saved');
      showToast('Section moved with its subsections');
      requestAnimationFrame(revealPendingSection);
    } else if (message.type === 'sectionMoveRejected') {
      setSync('Synced', 'synced');
      const reason = message.reason === 'not-siblings'
        ? 'Sections can only move among siblings at the same level.'
        : 'This section is already at that boundary.';
      showToast(reason, true);
    } else if (message.type === 'saved') {
      currentVersion = message.version || currentVersion;
      setSync('Saved', 'saved');
      showToast('Document saved');
    } else if (message.type === 'print') {
      window.print();
    } else if (message.type === 'uploadError') {
      uploads.delete(message.requestId);
      setSync('Upload failed', 'error');
      showToast(message.message || 'Image upload failed.', true);
    } else if (message.type === 'uploadComplete') {
      const target = uploads.get(message.requestId);
      uploads.delete(message.requestId);
      if (!target) return;
      if (target.mode === 'source') {
        source.setSelectionRange(target.start, target.end);
        replaceSourceSelection(`![${message.alt || 'image'}](${message.path})`);
      } else {
        visual.focus();
        if (target.range) {
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(target.range);
        }
        insertVisualHtml(`<img src="${resolveDocumentUrl(message.path)}" data-original-src="${message.path}" alt="${message.alt || 'image'}">`);
      }
      setSync('Image added', 'saved');
      showToast(`Added ${message.path}`);
    } else if (message.type === 'linkSelected') {
      const target = linkRequests.get(message.requestId);
      linkRequests.delete(message.requestId);
      if (!target || !message.link) return;
      const href = String(message.link.href || '#');
      const label = String(target.label || message.link.label || 'link');
      if (target.mode === 'source') {
        source.setSelectionRange(target.start, target.end);
        const markdownLabel = label.replace(/\\/g, '\\\\').replace(/([\[\]])/g, '\\$1');
        replaceSourceSelection(`[${markdownLabel}](${href})`, 1, markdownLabel.length);
      } else {
        visual.focus();
        if (target.range) {
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(target.range);
        }
        if (target.range && !target.range.collapsed) {
          document.execCommand('createLink', false, href);
          const link = activeVisualBlock()?.querySelector(`a[href="${CSS.escape(href)}"]`);
          if (link) link.dataset.originalHref = href;
          syncVisualEdit(target.block);
        } else {
          const safeHref = window.PetyaMarkdown.escapeAttribute(href);
          const safeLabel = window.PetyaMarkdown.escapeHtml(message.link.label || 'link');
          document.execCommand('insertHTML', false, `<a href="${safeHref}" data-original-href="${safeHref}">${safeLabel}</a>`);
          syncVisualEdit(target.block || activeVisualBlock());
        }
      }
      showToast(`Linked to ${href}`);
    } else if (message.type === 'tableSizeSelected') {
      const target = tableRequests.get(message.requestId);
      tableRequests.delete(message.requestId);
      if (!target || !message.size || !tableApi) return;
      const model = tableApi.createTableModel(message.size.rows, message.size.columns);
      const markdownText = tableApi.toMarkdown(model);
      if (target.mode === 'source') {
        source.setSelectionRange(target.start, target.end);
        replaceSourceSelection(markdownText);
      } else {
        insertVisualMarkdownBlock(markdownText, target.block);
      }
      showToast(`Added ${message.size.columns} × ${message.size.rows} table`);
    }
  });

  if (persisted.outline === false) document.body.classList.add('outline-hidden');
  if (persisted.focus) document.body.classList.add('focus-mode');
  workspace.style.setProperty('--source-ratio', persisted.sourceRatio || '50%');
  setMode(mode);
  updateLineNumbers();
  updateCursor();
  vscode.postMessage({ type: 'ready' });
})();
