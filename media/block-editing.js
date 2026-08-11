(function blockEditingModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PetyaBlockEditing = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createBlockEditingApi() {
  'use strict';

  function lineSpans(value) {
    const source = String(value ?? '');
    const spans = [];
    const breaks = /\r\n|\n|\r/g;
    let start = 0;
    let match;
    while ((match = breaks.exec(source))) {
      spans.push({ start, end: match.index });
      start = match.index + match[0].length;
    }
    spans.push({ start, end: source.length });
    return spans;
  }

  function sourceRangeForLines(value, startLine, endLineExclusive) {
    const source = String(value ?? '');
    const spans = lineSpans(source);
    const safeStart = Math.max(0, Math.min(Number(startLine) || 0, spans.length - 1));
    const requestedEnd = Number.isFinite(Number(endLineExclusive)) ? Number(endLineExclusive) : safeStart + 1;
    const safeEnd = Math.max(safeStart + 1, Math.min(requestedEnd, spans.length));
    return {
      start: spans[safeStart].start,
      end: spans[safeEnd - 1].end,
      startLine: safeStart,
      endLine: safeEnd
    };
  }

  function preferredEol(value) {
    return String(value ?? '').match(/\r\n|\n|\r/)?.[0] || '\n';
  }

  function normalizeEol(value, eol) {
    return String(value ?? '').replace(/\r\n|\n|\r/g, eol || '\n');
  }

  function replaceSourceBlock(value, startLine, endLineExclusive, replacement) {
    const source = String(value ?? '');
    const range = sourceRangeForLines(source, startLine, endLineExclusive);
    const text = normalizeEol(replacement, preferredEol(source));
    if (source.slice(range.start, range.end) === text) {
      return { text: source, changed: false, range, replacement: text };
    }
    return {
      text: `${source.slice(0, range.start)}${text}${source.slice(range.end)}`,
      changed: true,
      range,
      replacement: text
    };
  }

  function isSafeVisualSource(value, kind) {
    const source = String(value ?? '');
    const supported = new Set(['paragraph', 'heading', 'list', 'quote', 'alert', 'table', 'rule']);
    if (!supported.has(kind)) return false;
    if (/<!--|-->|^\s*<\/?[A-Za-z!][^>]*>/m.test(source)) return false;
    if (/^\s{4,}\S/m.test(source)) return false;
    if (/^\s*\[[^\]]+\]:/m.test(source)) return false;
    return true;
  }

  return { isSafeVisualSource, lineSpans, normalizeEol, preferredEol, replaceSourceBlock, sourceRangeForLines };
});
