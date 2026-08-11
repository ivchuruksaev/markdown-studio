'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { moveSection, moveSectionTo, parseSections } = require('../src/section-reorder');

test('section ranges include nested headings and ignore fenced headings', () => {
  const source = '# Intro\n\n## Design\n\n```md\n## Not a section\n```\n\n### Detail\nText\n\n## Limits\nEnd';
  const sections = parseSections(source);

  assert.deepEqual(sections.map((section) => [section.text, section.level]), [
    ['Intro', 1], ['Design', 2], ['Detail', 3], ['Limits', 2]
  ]);
  assert.match(source.slice(sections[1].start, sections[1].end), /### Detail/);
  assert.doesNotMatch(source.slice(sections[1].start, sections[1].end), /## Limits/);
});

test('moves a section with its nested content as one exact chunk', () => {
  const source = '# Doc\n\n## Build\nB\n\n### Detail\nD\n\n## Limits\nL\n\n## Ship\nS';
  const moved = moveSection(source, 8, 'up');

  assert.equal(moved.changed, true);
  assert.ok(moved.text.indexOf('## Limits') < moved.text.indexOf('## Build'));
  assert.ok(moved.text.indexOf('### Detail') > moved.text.indexOf('## Build'));
  assert.ok(moved.text.indexOf('### Detail') < moved.text.indexOf('## Ship'));
});

test('supports duplicate headings by structural line identity', () => {
  const source = '# Doc\n\n## Same\nFirst\n\n## Same\nSecond';
  const moved = moveSection(source, 5, 'up');

  assert.match(moved.text, /## Same\nSecond\n\n## Same\nFirst/);
});

test('preserves CRLF, comments and a missing final newline', () => {
  const source = '# Doc\r\n\r\n## One\r\n<!-- keep -->\r\nA\r\n\r\n## Two\r\nB';
  const moved = moveSection(source, 6, 'up');

  assert.equal(moved.text, '# Doc\r\n\r\n## Two\r\nB\r\n\r\n## One\r\n<!-- keep -->\r\nA');
  assert.equal(moved.text.includes('\n') && !moved.text.includes('\r\n'), false);
  assert.equal(moved.text.endsWith('\n'), false);
});

test('blocks boundaries, cross-parent drops and no-op adjacent placement', () => {
  const source = '# Doc\n\n## A\n\n### Child\n\n## B';
  assert.equal(moveSection(source, 2, 'up').changed, false);
  assert.equal(moveSection(source, 6, 'down').changed, false);
  assert.equal(moveSectionTo(source, 4, 6, 'before').reason, 'not-siblings');
  assert.equal(moveSectionTo(source, 2, 6, 'before').reason, 'already-positioned');
});
