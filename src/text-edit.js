'use strict';

function minimalTextEdit(beforeValue, afterValue) {
  const before = String(beforeValue ?? '');
  const after = String(afterValue ?? '');
  if (before === after) return undefined;

  let start = 0;
  const sharedLength = Math.min(before.length, after.length);
  while (start < sharedLength && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;

  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start
    && before.charCodeAt(beforeEnd - 1) === after.charCodeAt(afterEnd - 1)) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }

  return { start, end: beforeEnd, text: after.slice(start, afterEnd) };
}

module.exports = { minimalTextEdit };
