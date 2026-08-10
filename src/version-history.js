'use strict';

const vscode = require('vscode');
const crypto = require('crypto');
const path = require('path');

const HISTORY_SCHEME = 'petya-history';

function contentHash(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function wordCount(value) {
  return (String(value || '').match(/[\p{L}\p{N}]+(?:[’'\-][\p{L}\p{N}]+)*/gu) || []).length;
}

function relativeTime(timestamp) {
  const delta = Math.max(0, Date.now() - Number(timestamp || 0));
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return new Date(timestamp).toLocaleDateString();
}

function safeVirtualName(label) {
  return String(label || 'snapshot').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'snapshot';
}

class HistoryTreeItem extends vscode.TreeItem {
  constructor(entry, service) {
    super(entry.label, vscode.TreeItemCollapsibleState.None);
    this.entry = entry;
    this.contextValue = 'historySnapshot';
    this.description = `${relativeTime(entry.timestamp)} · ${entry.words} words`;
    this.tooltip = new vscode.MarkdownString([
      `**${entry.label}**`,
      '',
      `${new Date(entry.timestamp).toLocaleString()}  `,
      `${entry.words} words · ${entry.lines} lines  `,
      entry.kind === 'manual' ? 'Named checkpoint' : 'Automatic local snapshot',
      '',
      'Click to compare with the current document.'
    ].join('\n'));
    this.iconPath = new vscode.ThemeIcon(entry.kind === 'manual' ? 'bookmark' : 'history');
    this.command = {
      command: 'petyaMarkdown.history.compare',
      title: 'Compare with Current',
      arguments: [this]
    };
    this.resourceUri = service.virtualUri(entry);
  }
}

class HistoryMessageItem extends vscode.TreeItem {
  constructor(label, description, command) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.iconPath = new vscode.ThemeIcon(command ? 'add' : 'info');
    if (command) this.command = { command, title: label };
  }
}

class VersionHistoryService {
  constructor(context) {
    this.context = context;
    this.activeUri = undefined;
    this.changeEmitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changeEmitter.event;
  }

  setActiveDocument(document) {
    if (!document?.uri) return;
    this.activeUri = document.uri;
    this.changeEmitter.fire(undefined);
  }

  refresh(uri) {
    if (uri) this.activeUri = uri;
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(item) {
    return item;
  }

  async getChildren() {
    if (!this.activeUri) {
      return [new HistoryMessageItem('Open a Markdown document', 'History follows the active document')];
    }
    const entries = await this.list(this.activeUri);
    if (!entries.length) {
      return [new HistoryMessageItem('Create the first checkpoint', 'Stored locally', 'petyaMarkdown.history.createCheckpoint')];
    }
    return entries.map((entry) => new HistoryTreeItem(entry, this));
  }

  historyDirectory(uri) {
    const key = contentHash(uri.toString()).slice(0, 24);
    return vscode.Uri.joinPath(this.context.globalStorageUri, 'history-v1', key);
  }

  indexUri(uri) {
    return vscode.Uri.joinPath(this.historyDirectory(uri), 'index.json');
  }

  async readIndex(uri) {
    try {
      const bytes = await vscode.workspace.fs.readFile(this.indexUri(uri));
      const parsed = JSON.parse(Buffer.from(bytes).toString('utf8'));
      if (parsed?.version === 1 && Array.isArray(parsed.entries)) return parsed;
    } catch {
      // A missing or damaged index behaves like an empty history.
    }
    return { version: 1, documentUri: uri.toString(), entries: [] };
  }

  async writeIndex(uri, index) {
    const directory = this.historyDirectory(uri);
    await vscode.workspace.fs.createDirectory(directory);
    await vscode.workspace.fs.writeFile(this.indexUri(uri), Buffer.from(`${JSON.stringify(index, null, 2)}\n`, 'utf8'));
  }

  async list(uri) {
    const index = await this.readIndex(uri);
    return index.entries.slice().sort((left, right) => right.timestamp - left.timestamp);
  }

  async record(document, options = {}) {
    if (!document?.uri || typeof document.getText !== 'function') return { created: false };
    const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
    if (!configuration.get('history.enabled', true)) return { created: false };

    const text = document.getText();
    const sha = contentHash(text);
    const kind = options.kind === 'manual' ? 'manual' : 'auto';
    const index = await this.readIndex(document.uri);
    const newest = index.entries.slice().sort((left, right) => right.timestamp - left.timestamp)[0];
    if (kind === 'auto' && newest?.sha === sha) return { created: false, entry: newest };

    const timestamp = Date.now();
    const id = `${timestamp}-${crypto.randomBytes(3).toString('hex')}`;
    const fileName = `${id}.md`;
    const entry = {
      id,
      fileName,
      documentUri: document.uri.toString(),
      label: String(options.label || (kind === 'manual' ? 'Checkpoint' : 'Saved')).trim().slice(0, 80),
      kind,
      timestamp,
      sha,
      words: wordCount(text),
      lines: text.split(/\r?\n/).length
    };

    const directory = this.historyDirectory(document.uri);
    await vscode.workspace.fs.createDirectory(directory);
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(directory, fileName), Buffer.from(text, 'utf8'));
    index.documentUri = document.uri.toString();
    index.entries.unshift(entry);

    const maxAutoSnapshots = Math.max(5, Number(configuration.get('history.maxAutoSnapshots', 60)) || 60);
    let automaticCount = 0;
    const retained = [];
    const removed = [];
    for (const candidate of index.entries.sort((left, right) => right.timestamp - left.timestamp)) {
      if (candidate.kind === 'auto') automaticCount += 1;
      if (candidate.kind === 'manual' || automaticCount <= maxAutoSnapshots) retained.push(candidate);
      else removed.push(candidate);
    }
    index.entries = retained;
    await this.writeIndex(document.uri, index);
    for (const candidate of removed) {
      try {
        await vscode.workspace.fs.delete(vscode.Uri.joinPath(directory, candidate.fileName));
      } catch {
        // Retention cleanup is best-effort and never blocks a new snapshot.
      }
    }
    this.refresh(document.uri);
    return { created: true, entry };
  }

  virtualUri(entry) {
    const documentName = path.basename(vscode.Uri.parse(entry.documentUri).path, path.extname(vscode.Uri.parse(entry.documentUri).path));
    return vscode.Uri.from({
      scheme: HISTORY_SCHEME,
      authority: 'snapshot',
      path: `/${safeVirtualName(documentName)}-${safeVirtualName(entry.label)}.md`,
      query: `document=${encodeURIComponent(entry.documentUri)}&file=${encodeURIComponent(entry.fileName)}`
    });
  }

  async provideTextDocumentContent(uri) {
    const query = new URLSearchParams(uri.query);
    const documentUri = query.get('document');
    const fileName = query.get('file');
    if (!documentUri || !/^\d{10,}-[a-f0-9]{6}\.md$/.test(fileName)) return '';
    try {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.historyDirectory(vscode.Uri.parse(documentUri)), fileName));
      return Buffer.from(bytes).toString('utf8');
    } catch {
      return '# Snapshot unavailable\n\nThe local snapshot could not be read.\n';
    }
  }

  async snapshotText(entry) {
    if (!/^\d{10,}-[a-f0-9]{6}\.md$/.test(entry.fileName || '')) throw new Error('Invalid snapshot file name.');
    const bytes = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(this.historyDirectory(vscode.Uri.parse(entry.documentUri)), entry.fileName)
    );
    return Buffer.from(bytes).toString('utf8');
  }

  async compare(item) {
    const entry = item?.entry || item;
    if (!entry?.documentUri) return;
    const current = vscode.Uri.parse(entry.documentUri);
    await vscode.commands.executeCommand(
      'vscode.diff',
      this.virtualUri(entry),
      current,
      `${entry.label} ↔ Current · ${path.basename(current.path)}`,
      { preview: true }
    );
  }

  async open(item) {
    const entry = item?.entry || item;
    if (!entry?.documentUri) return;
    const document = await vscode.workspace.openTextDocument(this.virtualUri(entry));
    await vscode.window.showTextDocument(document, { preview: true });
  }

  async restore(item, replaceDocument) {
    const entry = item?.entry || item;
    if (!entry?.documentUri) return;
    const uri = vscode.Uri.parse(entry.documentUri);
    const document = await vscode.workspace.openTextDocument(uri);
    const answer = await vscode.window.showWarningMessage(
      `Restore “${entry.label}” from ${new Date(entry.timestamp).toLocaleString()}?`,
      { modal: true, detail: 'The current content will be saved as a named safety checkpoint first.' },
      'Restore snapshot'
    );
    if (answer !== 'Restore snapshot') return;

    await this.record(document, { kind: 'manual', label: `Before restore · ${new Date().toLocaleString()}` });
    const text = await this.snapshotText(entry);
    const applied = await replaceDocument(document, text);
    if (!applied) {
      vscode.window.showErrorMessage('The snapshot could not be applied.');
      return;
    }
    await document.save();
    this.refresh(uri);
    vscode.window.showInformationMessage(`Restored “${entry.label}”. The previous content remains in Document History.`);
  }
}

module.exports = { VersionHistoryService, HISTORY_SCHEME, contentHash, relativeTime };
