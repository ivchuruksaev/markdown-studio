'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeDocument, wordsIn } = require('../src/document-intelligence');

test('reviews structure, editorial markers and open tasks', () => {
  const result = analyzeDocument('# Title\n\n### Skipped level\n\n- [ ] Review TODO');
  const codes = result.issues.map((issue) => issue.code);

  assert.ok(codes.includes('heading.jump'));
  assert.ok(codes.includes('task.open'));
  assert.ok(codes.includes('marker.todo'));
  assert.equal(result.metrics.openTasks, 1);
  assert.ok(result.score < 100);
});

test('finds long prose and repeated words while ignoring fenced code', () => {
  const prose = `This is is a deliberately long sentence with enough separate words to make the configurable editorial threshold useful for reviewers today.`;
  const source = `# Title\n\n${prose}\n\n\`\`\`text\nTODO TODO\n\`\`\``;
  const result = analyzeDocument(source, { maxParagraphWords: 10, maxSentenceWords: 10 });
  const codes = result.issues.map((issue) => issue.code);

  assert.ok(codes.includes('paragraph.long'));
  assert.ok(codes.includes('sentence.long'));
  assert.ok(codes.includes('word.repeated'));
  assert.equal(codes.filter((code) => code === 'marker.todo').length, 0);
});

test('collects local link candidates and accessibility issues', () => {
  const result = analyzeDocument('# Title\n\n[Chapter](chapters/one.md) ![](assets/chart.png) [Web](https://example.com)');

  assert.deepEqual(result.localLinks.map((link) => link.href), ['chapters/one.md', 'assets/chart.png']);
  assert.ok(result.issues.some((issue) => issue.code === 'image.alt'));
});

test('supports Unicode word counting', () => {
  assert.deepEqual(wordsIn('Привет, мир — hello-world!'), ['Привет', 'мир', 'hello-world']);
});

test('a clean compact document receives a perfect score', () => {
  const result = analyzeDocument('# Clear title\n\n## Purpose\n\nA concise paragraph explains the result.');

  assert.equal(result.score, 100);
  assert.deepEqual(result.issues, []);
});
