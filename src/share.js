'use strict';

function parseGitHubRemote(value) {
  const remote = String(value || '').trim();
  const patterns = [
    /^https?:\/\/github\.com\/([^/]+)\/([^/#]+?)(?:\.git)?\/?$/i,
    /^git@github\.com:([^/]+)\/([^/#]+?)(?:\.git)?$/i,
    /^ssh:\/\/git@github\.com\/([^/]+)\/([^/#]+?)(?:\.git)?\/?$/i,
    /^git:\/\/github\.com\/([^/]+)\/([^/#]+?)(?:\.git)?\/?$/i
  ];
  for (const pattern of patterns) {
    const match = remote.match(pattern);
    if (match) return { owner: match[1], repository: match[2] };
  }
  return undefined;
}

function encodePath(value) {
  return String(value || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function githubFileUrl(remote, revision, relativePath) {
  const repository = typeof remote === 'string' ? parseGitHubRemote(remote) : remote;
  if (!repository || !revision || !relativePath) return undefined;
  return `https://github.com/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repository)}/blob/${encodeURIComponent(revision)}/${encodePath(relativePath)}`;
}

module.exports = { encodePath, githubFileUrl, parseGitHubRemote };
