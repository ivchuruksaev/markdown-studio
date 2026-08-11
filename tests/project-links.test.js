'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { linkTarget, markdownLink, relativeDocumentHref } = require('../src/project-links');
const markdown = require('../media/markdown');

test('builds portable links between nested project documents', () => {
  assert.equal(
    relativeDocumentHref('/project/chapters/intro.md', '/project/guides/setup.md'),
    '../guides/setup.md'
  );
  assert.equal(
    relativeDocumentHref('/project/intro.md', '/project/Справка/Быстрый старт (RU).md'),
    './%D0%A1%D0%BF%D1%80%D0%B0%D0%B2%D0%BA%D0%B0/%D0%91%D1%8B%D1%81%D1%82%D1%80%D1%8B%D0%B9%20%D1%81%D1%82%D0%B0%D1%80%D1%82%20%28RU%29.md'
  );
});

test('uses renderer outline ids for duplicate headings', () => {
  const outline = markdown.parseOutline('# Guide\n\n## Setup\n\n## Setup');
  const target = linkTarget('/project/index.md', '/project/guide.md', outline[2].id);

  assert.equal(outline[2].id, 'setup-2');
  assert.equal(target, './guide.md#setup-2');
});

test('links to a section in the current document without a file path', () => {
  assert.equal(linkTarget('/project/guide.md', '/project/guide.md', 'быстрый-старт'), '#%D0%B1%D1%8B%D1%81%D1%82%D1%80%D1%8B%D0%B9-%D1%81%D1%82%D0%B0%D1%80%D1%82');
});

test('escapes special characters in the Markdown label', () => {
  assert.equal(markdownLink('API [draft]', './api.md'), '[API \\[draft\\]](./api.md)');
});
