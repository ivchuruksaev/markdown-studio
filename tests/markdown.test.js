'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const markdown = require('../media/markdown');

test('renders the core document blocks with source mapping', () => {
  const source = [
    '# A document',
    '',
    '- [x] shipped',
    '- [ ] review',
    '',
    '| Name | Score |',
    '| :--- | ---: |',
    '| Petya | 10 |',
    '',
    '> A quote',
    '',
    '```js',
    'const answer = 42;',
    '```'
  ].join('\n');
  const result = markdown.renderMarkdown(source);

  assert.match(result.html, /<h1 id="a-document" data-source-end="1" data-source-line="0">/);
  assert.match(result.html, /<ul class="task-list" data-source-end="4" data-source-line="2">/);
  assert.match(result.html, /class="table-wrap" data-source-end="8" data-source-line="5"/);
  assert.match(result.html, /data-task-line="2" checked/);
  assert.match(result.html, /<th style="text-align:right">Score<\/th>/);
  assert.match(result.html, /<blockquote data-source-end="10" data-source-line="9">/);
  assert.match(result.html, /<pre data-source-end="14" data-source-line="11">/);
  assert.match(result.html, /class="language-js"/);
  assert.equal(result.outline[0].text, 'A document');
});

test('renders inline formatting, safe links, math and footnotes', () => {
  const source = '**Bold**, *italic*, ~~gone~~, `code`, $x^2$ and [safe](https://example.com).[^a]\n\n[^a]: A note.';
  const result = markdown.renderMarkdown(source);

  assert.match(result.html, /<strong>Bold<\/strong>/);
  assert.match(result.html, /<em>italic<\/em>/);
  assert.match(result.html, /<del>gone<\/del>/);
  assert.match(result.html, /class="math math-inline" data-math="x\^2"/);
  assert.match(result.html, /<section class="footnotes">/);
  assert.match(result.html, /href="https:\/\/example.com"/);
});

test('rejects active URLs and escapes raw HTML', () => {
  const result = markdown.renderMarkdown('<script>alert(1)</script> [bad](javascript:alert(1))');

  assert.doesNotMatch(result.html, /<script>/);
  assert.match(result.html, /&lt;script&gt;/);
  assert.doesNotMatch(result.html, /href="javascript:/);
});

test('outline ignores fenced headings and creates unique ids', () => {
  const outline = markdown.parseOutline('# Same\n\n```md\n# Hidden\n```\n\n## Same');

  assert.deepEqual(outline, [
    { level: 1, text: 'Same', line: 0, id: 'same' },
    { level: 2, text: 'Same', line: 6, id: 'same-2' }
  ]);
});

test('statistics support Unicode words and reading time', () => {
  const stats = markdown.documentStats('# Привет, мир!\n\nHello world.');

  assert.equal(stats.words, 4);
  assert.equal(stats.lines, 3);
  assert.equal(stats.minutes, 1);
});

test('creates a standalone HTML document', () => {
  const html = markdown.htmlDocument('# Portable title\n\nText.', { language: 'ru' });

  assert.match(html, /<!doctype html>/);
  assert.match(html, /<html lang="ru">/);
  assert.match(html, /<title>Portable title<\/title>/);
  assert.match(html, /<article><h1/);
});
