'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

class MockUri {
  constructor({ scheme = 'file', authority = '', path: uriPath = '/', query = '' }) {
    this.scheme = scheme;
    this.authority = authority;
    this.path = uriPath;
    this.query = query;
  }

  toString() {
    return `${this.scheme}://${this.authority}${this.path}${this.query ? `?${this.query}` : ''}`;
  }

  static parse(value) {
    const parsed = new URL(value);
    return new MockUri({ scheme: parsed.protocol.slice(0, -1), authority: parsed.host, path: parsed.pathname, query: parsed.search.slice(1) });
  }

  static joinPath(base, ...parts) {
    return new MockUri({ scheme: base.scheme, authority: base.authority, path: path.posix.join(base.path, ...parts) });
  }

  static from(value) {
    return new MockUri(value);
  }
}

class MockEventEmitter {
  constructor() {
    this.event = () => ({ dispose() {} });
  }
  fire() {}
  dispose() {}
}

const storage = new Map();
const vscodeMock = {
  Uri: MockUri,
  EventEmitter: MockEventEmitter,
  TreeItem: class {},
  TreeItemCollapsibleState: { None: 0 },
  ThemeIcon: class {},
  MarkdownString: class {},
  workspace: {
    fs: {
      async createDirectory() {},
      async writeFile(uri, bytes) { storage.set(uri.toString(), Buffer.from(bytes)); },
      async readFile(uri) {
        const value = storage.get(uri.toString());
        if (!value) throw new Error('ENOENT');
        return value;
      },
      async delete(uri) { storage.delete(uri.toString()); }
    },
    getConfiguration() {
      return { get(key, fallback) { return key === 'history.maxAutoSnapshots' ? 5 : fallback; } };
    }
  },
  commands: { async executeCommand() {} },
  window: {}
};

const originalLoad = Module._load;
Module._load = function mockVscode(request, parent, isMain) {
  if (request === 'vscode') return vscodeMock;
  return originalLoad.call(this, request, parent, isMain);
};
const { VersionHistoryService } = require('../src/version-history');
Module._load = originalLoad;

test('history deduplicates auto saves and retains named checkpoints', async () => {
  storage.clear();
  const service = new VersionHistoryService({ globalStorageUri: MockUri.parse('file:///storage') });
  let text = '# Version one';
  const document = { uri: MockUri.parse('file:///workspace/document.md'), getText: () => text };

  assert.equal((await service.record(document, { kind: 'auto', label: 'Saved' })).created, true);
  assert.equal((await service.record(document, { kind: 'auto', label: 'Saved again' })).created, false);
  assert.equal((await service.record(document, { kind: 'manual', label: 'Milestone' })).created, true);

  for (let index = 2; index <= 8; index += 1) {
    text = `# Version ${index}`;
    await service.record(document, { kind: 'auto', label: 'Saved' });
  }

  const entries = await service.list(document.uri);
  assert.equal(entries.filter((entry) => entry.kind === 'auto').length, 5);
  assert.equal(entries.filter((entry) => entry.kind === 'manual').length, 1);
  assert.equal(entries.find((entry) => entry.kind === 'manual').label, 'Milestone');

  const latest = entries[0];
  const snapshot = await service.provideTextDocumentContent(service.virtualUri(latest));
  assert.equal(snapshot, '# Version 8');
});
