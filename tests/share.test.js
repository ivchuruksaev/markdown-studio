'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { githubFileUrl, parseGitHubRemote } = require('../src/share');

test('recognizes common GitHub remote formats', () => {
  assert.deepEqual(parseGitHubRemote('https://github.com/petya/studio.git'), { owner: 'petya', repository: 'studio' });
  assert.deepEqual(parseGitHubRemote('git@github.com:petya/studio.git'), { owner: 'petya', repository: 'studio' });
  assert.deepEqual(parseGitHubRemote('ssh://git@github.com/petya/studio'), { owner: 'petya', repository: 'studio' });
  assert.equal(parseGitHubRemote('https://gitlab.com/petya/studio'), undefined);
});

test('builds a GitHub file URL for Unicode paths and branches', () => {
  assert.equal(
    githubFileUrl('git@github.com:petya/studio.git', 'feature/share menu', 'notes/Пример файла.md'),
    'https://github.com/petya/studio/blob/feature%2Fshare%20menu/notes/%D0%9F%D1%80%D0%B8%D0%BC%D0%B5%D1%80%20%D1%84%D0%B0%D0%B9%D0%BB%D0%B0.md'
  );
});
