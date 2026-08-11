'use strict';

function sourceLines(value) {
  const source = String(value ?? '');
  const lines = [];
  const breaks = /\r\n|\n|\r/g;
  let start = 0;
  let match;
  while ((match = breaks.exec(source))) {
    lines.push({ text: source.slice(start, match.index), start, end: match.index, breakEnd: match.index + match[0].length });
    start = match.index + match[0].length;
  }
  lines.push({ text: source.slice(start), start, end: source.length, breakEnd: source.length });
  return lines;
}

function parseSections(value) {
  const source = String(value ?? '');
  const lines = sourceLines(source);
  const sections = [];
  const stack = [];
  let inFence = false;
  let fenceCharacter = '';
  let inFrontmatter = lines[0]?.text.trim() === '---';

  for (let line = 0; line < lines.length; line += 1) {
    const text = lines[line].text;
    const trimmed = text.trim();
    if (inFrontmatter) {
      if (line > 0 && trimmed === '---') inFrontmatter = false;
      continue;
    }
    const fence = trimmed.match(/^(`{3,}|~{3,})/);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceCharacter = fence[1][0];
      } else if (fence[1][0] === fenceCharacter) {
        inFence = false;
        fenceCharacter = '';
      }
      continue;
    }
    if (inFence) continue;
    const heading = text.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!heading) continue;

    const level = heading[1].length;
    while (stack.length && sections[stack[stack.length - 1]].level >= level) stack.pop();
    let leadingLine = line;
    while (leadingLine > 0 && !lines[leadingLine - 1].text.trim()) leadingLine -= 1;
    const section = {
      index: sections.length,
      line,
      level,
      text: heading[2].replace(/[*_~`[\]]/g, '').trim(),
      parent: stack.length ? stack[stack.length - 1] : undefined,
      start: lines[line].start,
      fullStart: lines[leadingLine].start,
      end: source.length,
      fullEnd: source.length
    };
    sections.push(section);
    stack.push(section.index);
  }

  sections.forEach((section, index) => {
    const next = sections.slice(index + 1).find((candidate) => candidate.level <= section.level);
    if (next) {
      section.end = next.start;
      section.fullEnd = next.fullStart;
    }
  });
  return sections;
}

function siblingSections(sections, section) {
  return sections.filter((candidate) => candidate.level === section.level && candidate.parent === section.parent);
}

function lineAtOffset(value, offset) {
  return String(value ?? '').slice(0, Math.max(0, offset)).split(/\r\n|\n|\r/).length - 1;
}

function moveSectionTo(value, fromLine, targetLine, placement) {
  const source = String(value ?? '');
  const sections = parseSections(source);
  const from = sections.find((section) => section.line === Number(fromLine));
  const target = sections.find((section) => section.line === Number(targetLine));
  if (!from || !target || from.index === target.index) return { text: source, changed: false, reason: 'missing' };
  if (from.level !== target.level || from.parent !== target.parent) return { text: source, changed: false, reason: 'not-siblings' };

  // Keep separators in their original slots and move only section bodies. This
  // preserves CRLF, deliberate blank lines and whether the file has a final EOL.
  const siblings = siblingSections(sections, from);
  const records = siblings.map((section, index) => {
    const end = siblings[index + 1]?.start ?? section.end;
    const block = source.slice(section.start, end);
    const trailing = block.match(/((?:\r\n|\n|\r)[\t ]*)+$/)?.[0] ?? '';
    return {
      section,
      core: trailing ? block.slice(0, -trailing.length) : block,
      separator: trailing
    };
  });
  const order = records.map((record) => record.section.index);
  const fromPosition = order.indexOf(from.index);
  order.splice(fromPosition, 1);
  const targetPosition = order.indexOf(target.index);
  order.splice(placement === 'after' ? targetPosition + 1 : targetPosition, 0, from.index);
  if (order.every((sectionIndex, index) => sectionIndex === records[index].section.index)) {
    return { text: source, changed: false, reason: 'already-positioned' };
  }

  const byIndex = new Map(records.map((record) => [record.section.index, record]));
  const regionStart = records[0].section.start;
  const regionEnd = records[records.length - 1].section.end;
  let rebuilt = '';
  let headingOffset = regionStart;
  order.forEach((sectionIndex, position) => {
    if (sectionIndex === from.index) headingOffset = regionStart + rebuilt.length;
    rebuilt += byIndex.get(sectionIndex).core;
    rebuilt += records[position].separator;
  });
  const text = `${source.slice(0, regionStart)}${rebuilt}${source.slice(regionEnd)}`;
  return { text, changed: text !== source, line: lineAtOffset(text, headingOffset) };
}

function moveSection(value, line, direction) {
  const source = String(value ?? '');
  const sections = parseSections(source);
  const section = sections.find((candidate) => candidate.line === Number(line));
  if (!section) return { text: source, changed: false, reason: 'missing' };
  const siblings = siblingSections(sections, section);
  const index = siblings.findIndex((candidate) => candidate.index === section.index);
  const target = direction === 'up' ? siblings[index - 1] : siblings[index + 1];
  if (!target) return { text: source, changed: false, reason: 'boundary' };
  return moveSectionTo(source, section.line, target.line, direction === 'up' ? 'before' : 'after');
}

module.exports = { moveSection, moveSectionTo, parseSections, siblingSections, sourceLines };
