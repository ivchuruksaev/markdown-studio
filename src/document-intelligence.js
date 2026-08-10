'use strict';

const WORD_PATTERN = /[\p{L}\p{N}]+(?:[’'\-][\p{L}\p{N}]+)*/gu;

function wordsIn(value) {
  return String(value || '').match(WORD_PATTERN) || [];
}

function plainText(value) {
  return String(value || '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~>#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function analyzeDocument(source, options = {}) {
  const text = String(source || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const maxParagraphWords = Math.max(10, Number(options.maxParagraphWords) || 110);
  const maxSentenceWords = Math.max(8, Number(options.maxSentenceWords) || 34);
  const issues = [];
  const localLinks = [];
  const headings = [];
  let inFence = false;
  let fenceMarker = '';
  let inFrontmatter = lines[0]?.trim() === '---';
  let frontmatterClosed = !inFrontmatter;
  let paragraph = [];
  let paragraphStart = 0;

  const addIssue = (code, severity, line, message, detail) => {
    issues.push({
      code,
      severity,
      line: Math.max(0, Math.min(Number(line) || 0, Math.max(0, lines.length - 1))),
      message,
      detail: detail || ''
    });
  };

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const content = plainText(paragraph.join(' '));
    const paragraphWords = wordsIn(content);
    if (paragraphWords.length > maxParagraphWords) {
      addIssue(
        'paragraph.long',
        'warning',
        paragraphStart,
        `Long paragraph: ${paragraphWords.length} words`,
        `Consider splitting it below ${maxParagraphWords} words.`
      );
    }
    const sentences = content.split(/(?<=[.!?…])\s+/u).filter(Boolean);
    const longestSentence = sentences.reduce((longest, sentence) => {
      const count = wordsIn(sentence).length;
      return count > longest.count ? { count, sentence } : longest;
    }, { count: 0, sentence: '' });
    if (longestSentence.count > maxSentenceWords) {
      addIssue(
        'sentence.long',
        'info',
        paragraphStart,
        `Long sentence: ${longestSentence.count} words`,
        `A shorter sentence may be easier to scan.`
      );
    }
    const repeated = content.match(/([\p{L}\p{N}]{2,})\s+\1\b/iu);
    if (repeated) {
      addIssue('word.repeated', 'warning', paragraphStart, `Repeated word: “${repeated[1]}”`, 'Remove the accidental repetition.');
    }
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();

    if (inFrontmatter && !frontmatterClosed) {
      if (index > 0 && trimmed === '---') frontmatterClosed = true;
      continue;
    }

    const fence = trimmed.match(/^(`{3,}|~{3,})/);
    if (fence) {
      flushParagraph();
      if (!inFence) {
        inFence = true;
        fenceMarker = fence[1][0];
      } else if (fence[1][0] === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      continue;
    }
    if (inFence) continue;

    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flushParagraph();
      headings.push({ level: heading[1].length, text: plainText(heading[2]), line: index });
    }

    const task = line.match(/^\s*[-+*]\s+\[ \]\s+(.+)/);
    if (task) {
      addIssue('task.open', 'info', index, `Open task: ${plainText(task[1]) || 'Untitled task'}`, 'Complete it or move it out of the final document.');
    }

    const todo = line.match(/\b(TODO|FIXME|XXX)\b/i);
    if (todo) {
      addIssue('marker.todo', 'warning', index, `${todo[1].toUpperCase()} marker remains`, 'Resolve this editorial marker before publishing.');
    }

    const linkPattern = /(!?)\[([^\]]*)\]\(([^)]*)\)/g;
    for (const match of line.matchAll(linkPattern)) {
      const isImage = match[1] === '!';
      const label = match[2].trim();
      const rawTarget = match[3].trim();
      const target = rawTarget.replace(/\s+["'].*["']\s*$/, '').trim();
      if (!target) {
        addIssue('link.empty', 'warning', index, `${isImage ? 'Image' : 'Link'} has no destination`, 'Add a destination or remove the placeholder.');
      } else if (isImage && !label) {
        addIssue('image.alt', 'warning', index, 'Image has no alternative text', 'Describe the image for accessibility and export quality.');
      }
      if (target && !/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)) {
        localLinks.push({ href: target.split('#')[0].split('?')[0], line: index, label, isImage });
      }
    }

    const paragraphBoundary = !trimmed
      || Boolean(heading)
      || /^(?:[-+*]\s+|\d+[.)]\s+|>\s?|\|)/.test(trimmed)
      || /^\[\^[^\]]+\]:/.test(trimmed)
      || /^\$\$/.test(trimmed);
    if (paragraphBoundary) {
      flushParagraph();
    } else {
      if (!paragraph.length) paragraphStart = index;
      paragraph.push(line);
    }
  }
  flushParagraph();

  const titleHeadings = headings.filter((heading) => heading.level === 1);
  if (!titleHeadings.length && text.trim()) {
    addIssue('heading.title', 'warning', 0, 'Document has no level-one title', 'Add a single # title so exports and navigation have a clear name.');
  }
  for (const extra of titleHeadings.slice(1)) {
    addIssue('heading.multipleTitles', 'warning', extra.line, 'More than one level-one title', 'Keep one document title and use level-two headings for sections.');
  }
  for (let index = 1; index < headings.length; index += 1) {
    const previous = headings[index - 1];
    const current = headings[index];
    if (current.level > previous.level + 1) {
      addIssue(
        'heading.jump',
        'warning',
        current.line,
        `Heading jumps from H${previous.level} to H${current.level}`,
        `Use H${previous.level + 1} to preserve a predictable outline.`
      );
    }
  }

  const content = plainText(text);
  const words = wordsIn(content).length;
  const sentences = content ? content.split(/[.!?…]+(?:\s+|$)/u).filter((sentence) => wordsIn(sentence).length).length : 0;
  const severityWeight = { error: 12, warning: 6, info: 2 };
  const score = Math.max(0, 100 - issues.reduce((sum, issue) => sum + severityWeight[issue.severity], 0));

  return {
    score,
    issues: issues.sort((left, right) => left.line - right.line || left.code.localeCompare(right.code)),
    localLinks,
    metrics: {
      words,
      sentences,
      headings: headings.length,
      openTasks: issues.filter((issue) => issue.code === 'task.open').length,
      averageSentenceWords: sentences ? Math.round(words / sentences) : 0
    }
  };
}

module.exports = { analyzeDocument, wordsIn };
