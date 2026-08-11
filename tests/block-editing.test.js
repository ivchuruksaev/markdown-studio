'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isSafeVisualSource,
  replaceSourceBlock,
  sourceRangeForLines
} = require('../media/block-editing');
const { minimalTextEdit } = require('../src/text-edit');

test('replaces one visual block without touching complex neighbours', () => {
  const source = [
    '---',
    'title: Carefully spaced',
    '---',
    '',
    '<!-- keep this comment byte-for-byte -->',
    '',
    'Original paragraph.',
    '',
    '[^long]: First line',
    '    continuation with  spaces',
    '',
    'Final paragraph.',
    ''
  ].join('\r\n');

  const result = replaceSourceBlock(source, 6, 7, 'Edited **paragraph**.');

  assert.equal(result.changed, true);
  assert.equal(result.text, source.replace('Original paragraph.', 'Edited **paragraph**.'));
  assert.match(result.text, /<!-- keep this comment byte-for-byte -->\r\n\r\n/);
  assert.match(result.text, /\[\^long\]: First line\r\n    continuation with  spaces/);
  assert.ok(result.text.endsWith('\r\n'));
});

test('a visual no-op preserves the exact source', () => {
  const source = '# Title\n\nA paragraph.\n\n';
  const result = replaceSourceBlock(source, 2, 3, 'A paragraph.');

  assert.equal(result.changed, false);
  assert.equal(result.text, source);
});

test('line ranges exclude surrounding separators', () => {
  const source = 'Before\n\nTarget\n\nAfter';
  const range = sourceRangeForLines(source, 2, 3);

  assert.equal(source.slice(range.start, range.end), 'Target');
  assert.equal(source.slice(0, range.start), 'Before\n\n');
  assert.equal(source.slice(range.end), '\n\nAfter');
});

test('unsafe source constructs stay out of direct visual editing', () => {
  assert.equal(isSafeVisualSource('Ordinary **text**.', 'paragraph'), true);
  assert.equal(isSafeVisualSource('<!-- editorial note -->', 'paragraph'), false);
  assert.equal(isSafeVisualSource('[reference]: ./paper.pdf', 'paragraph'), false);
  assert.equal(isSafeVisualSource('```js\ncode\n```', 'code'), false);
});

test('minimal host edit covers only the changed text', () => {
  const before = 'Front matter\n\nOriginal paragraph.\n\nFootnote';
  const after = 'Front matter\n\nEdited paragraph.\n\nFootnote';

  const edit = minimalTextEdit(before, after);
  assert.deepEqual(edit, {
    start: before.indexOf('Original'),
    end: before.indexOf('Original') + 'Original'.length,
    text: 'Edited'
  });
  assert.equal(minimalTextEdit(before, before), undefined);
});
