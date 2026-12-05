'use strict';

const vscode = require('vscode');
const path = require('path');
const crypto = require('crypto');
const markdown = require('../media/markdown');
const { analyzeDocument } = require('./document-intelligence');
const { DocumentReviewService } = require('./document-review');
const { VersionHistoryService, HISTORY_SCHEME } = require('./version-history');
const { minimalTextEdit } = require('./text-edit');
const projectLinks = require('./project-links');
const { moveSection, moveSectionTo } = require('./section-reorder');
const { githubFileUrl, parseGitHubRemote } = require('./share');
const { initializeWebview } = require('./webview-lifecycle');

const VISUAL_EDITOR_TYPE = 'petyaMarkdown.visualEditor';
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdown', '.mkdn']);
const ASSET_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.pdf']);

let mostRecentMarkdownUri;

function isMarkdownDocument(document) {
  return document?.languageId === 'markdown' || MARKDOWN_EXTENSIONS.has(path.extname(document?.uri?.fsPath || '').toLowerCase());
}

function nonce() {
  return crypto.randomBytes(18).toString('base64url');
}

function asDirectoryUri(uri) {
  return uri.with({ path: path.posix.dirname(uri.path) });
}

async function uriExists(uri) {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

function currentMarkdownUri(argument) {
  if (argument instanceof ProjectItem) return argument.uri;
  if (argument instanceof vscode.Uri) return argument;
  const active = vscode.window.activeTextEditor?.document;
  if (isMarkdownDocument(active)) return active.uri;
  return mostRecentMarkdownUri;
}

class ProjectItem extends vscode.TreeItem {
  constructor(uri, kind, label, workspaceFolder) {
    const collapsible = kind === 'folder'
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;
    super(label, collapsible);
    this.uri = uri;
    this.kind = kind;
    this.workspaceFolder = workspaceFolder;
    this.resourceUri = uri;
    this.contextValue = kind === 'markdown' ? 'markdownFile' : kind;
    this.tooltip = uri.fsPath;

    if (kind === 'folder') {
      this.iconPath = new vscode.ThemeIcon('folder');
    } else if (kind === 'markdown') {
      this.iconPath = new vscode.ThemeIcon('markdown');
      this.command = { command: 'vscode.open', title: 'Open Markdown', arguments: [uri] };
    } else {
      this.iconPath = new vscode.ThemeIcon('file-media');
      this.command = { command: 'vscode.open', title: 'Open asset', arguments: [uri] };
    }
  }
}

class MarkdownProjectProvider {
  constructor() {
    this.changeEmitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changeEmitter.event;
  }

  refresh() {
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(item) {
    return item;
  }

  async getChildren(parent) {
    const folders = vscode.workspace.workspaceFolders || [];
    if (!parent) {
      return folders.map((folder) => {
        const item = new ProjectItem(folder.uri, 'folder', folder.name, folder);
        item.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
        item.contextValue = 'projectRoot';
        item.description = 'workspace';
        return item;
      });
    }
    if (parent.kind !== 'folder') return [];

    const excluded = new Set(vscode.workspace.getConfiguration('petyaMarkdown').get('project.exclude', []));
    let entries;
    try {
      entries = await vscode.workspace.fs.readDirectory(parent.uri);
    } catch (error) {
      vscode.window.showErrorMessage(`Cannot read ${parent.uri.fsPath}: ${error.message}`);
      return [];
    }

    return entries
      .filter(([name, type]) => {
        if (name.startsWith('.') || excluded.has(name)) return false;
        if (type === vscode.FileType.Directory) return true;
        const extension = path.extname(name).toLowerCase();
        return MARKDOWN_EXTENSIONS.has(extension) || ASSET_EXTENSIONS.has(extension);
      })
      .sort((left, right) => {
        const leftDirectory = left[1] === vscode.FileType.Directory;
        const rightDirectory = right[1] === vscode.FileType.Directory;
        if (leftDirectory !== rightDirectory) return leftDirectory ? -1 : 1;
        return left[0].localeCompare(right[0], undefined, { numeric: true, sensitivity: 'base' });
      })
      .map(([name, type]) => {
        const uri = vscode.Uri.joinPath(parent.uri, name);
        const extension = path.extname(name).toLowerCase();
        const kind = type === vscode.FileType.Directory
          ? 'folder'
          : MARKDOWN_EXTENSIONS.has(extension) ? 'markdown' : 'asset';
        return new ProjectItem(uri, kind, name, parent.workspaceFolder);
      });
  }
}

class OutlineItem extends vscode.TreeItem {
  constructor(entry, uri) {
    super(entry.text, vscode.TreeItemCollapsibleState.None);
    this.entry = entry;
    this.uri = uri;
    this.description = `H${entry.level}`;
    this.tooltip = `Line ${entry.line + 1}: ${entry.text}`;
    this.contextValue = 'outlineSection';
    this.iconPath = new vscode.ThemeIcon(entry.level <= 2 ? 'symbol-key' : 'symbol-field');
    this.command = {
      command: 'petyaMarkdown.revealLine',
      title: 'Reveal heading',
      arguments: [uri, entry.line]
    };
  }
}

class MarkdownOutlineProvider {
  constructor() {
    this.document = undefined;
    this.changeEmitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changeEmitter.event;
  }

  setDocument(document) {
    if (!isMarkdownDocument(document)) return;
    this.document = document;
    mostRecentMarkdownUri = document.uri;
    this.changeEmitter.fire(undefined);
  }

  update(document) {
    if (this.document?.uri.toString() === document.uri.toString()) this.changeEmitter.fire(undefined);
  }

  getTreeItem(item) {
    return item;
  }

  getChildren() {
    if (!this.document) return [];
    return markdown.parseOutline(this.document.getText()).map((entry) => new OutlineItem(entry, this.document.uri));
  }
}

function webviewRoots(context, document) {
  const roots = [vscode.Uri.joinPath(context.extensionUri, 'media'), asDirectoryUri(document.uri)];
  for (const folder of vscode.workspace.workspaceFolders || []) roots.push(folder.uri);
  return roots;
}

function getWebviewHtml(webview, context, document, previewOnly) {
  const scriptNonce = nonce();
  const mediaRoot = vscode.Uri.joinPath(context.extensionUri, 'media');
  const styles = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'editor.css'));
  const katexStyles = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'katex', 'katex.min.css'));
  const markdownScript = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'markdown.js'));
  const blockEditingScript = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'block-editing.js'));
  const tableToolsScript = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'table-tools.js'));
  const katexScript = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'katex', 'katex.min.js'));
  const editorScript = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'editor.js'));
  const title = markdown.escapeHtml(path.basename(document.uri.fsPath));

  return `<!doctype html>
<html lang="${markdown.escapeAttribute(vscode.env.language || 'en')}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: http: data: blob:; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${scriptNonce}';">
  <link rel="stylesheet" href="${katexStyles}">
  <link rel="stylesheet" href="${styles}">
  <title>${title}</title>
</head>
<body class="${previewOnly ? 'preview-only' : ''}" data-preview-only="${previewOnly ? 'true' : 'false'}">
  <header class="topbar">
    <div class="mode-switch" role="group" aria-label="Editor mode">
      <button type="button" class="mode-button" data-mode="source" title="Markdown source">Code</button>
      <button type="button" class="mode-button" data-mode="split" title="Source and live preview">Split</button>
      <button type="button" class="mode-button" data-mode="visual" title="Visual editing">Visual</button>
    </div>
    <div class="formatting" role="toolbar" aria-label="Formatting">
      <button type="button" data-action="heading" title="Heading">H</button>
      <button type="button" data-action="bold" title="Bold"><strong>B</strong></button>
      <button type="button" data-action="italic" title="Italic"><em>I</em></button>
      <button type="button" data-action="strike" title="Strikethrough"><s>S</s></button>
      <span class="toolbar-separator"></span>
      <button type="button" data-action="link" title="Link">↗</button>
      <button type="button" data-action="image" title="Image">▧</button>
      <button type="button" data-action="unorderedList" title="Bulleted list">☷</button>
      <button type="button" data-action="task" title="Task">☑</button>
      <button type="button" data-action="quote" title="Quote">❝</button>
      <button type="button" data-action="code" title="Code block">&lt;/&gt;</button>
      <button type="button" data-action="math" title="Equation">∑</button>
      <button type="button" data-action="table" title="Table">▦</button>
    </div>
    <div class="topbar-spacer"></div>
    <button type="button" class="icon-button" id="focusToggle" title="Focus mode" aria-label="Focus mode">⛶</button>
    <button type="button" class="share-button" id="shareButton" title="Share or export document">Share</button>
  </header>
  <div class="app-shell">
    <nav id="outline" aria-label="Document outline" hidden></nav>
    <main class="editor-workspace" id="workspace">
      <section class="source-pane" id="sourcePane" aria-label="Markdown source">
        <pre class="line-numbers" id="lineNumbers" aria-hidden="true">1</pre>
        <textarea id="sourceEditor" aria-label="Markdown source editor" autocomplete="off" autocapitalize="sentences" spellcheck="true"></textarea>
      </section>
      <div class="splitter" id="splitter" role="separator" aria-orientation="vertical"></div>
      <section class="visual-scroll" id="visualScroll" aria-label="Rendered document">
        <article id="visualEditor" class="document" spellcheck="true"></article>
        <div class="document-empty" id="emptyState"><strong>Start your document</strong><span>Type Markdown or use the formatting toolbar.</span></div>
      </section>
    </main>
  </div>
  <div class="table-tools" id="tableTools" role="toolbar" aria-label="Table tools" hidden>
    <span>Table</span>
    <button type="button" data-table-action="addRow" title="Add row after current row">+ Row</button>
    <button type="button" data-table-action="removeRow" title="Delete current row">− Row</button>
    <button type="button" data-table-action="addColumn" title="Add column after current column">+ Col</button>
    <button type="button" data-table-action="removeColumn" title="Delete current column">− Col</button>
    <i></i>
    <button type="button" data-table-action="alignLeft" title="Align current column left">L</button>
    <button type="button" data-table-action="alignCenter" title="Center current column">C</button>
    <button type="button" data-table-action="alignRight" title="Align current column right">R</button>
  </div>
  <footer class="statusbar">
    <span class="sync-state" id="syncState"><i></i><span>Ready</span></span>
    <span id="documentName">${title}</span>
    <span class="status-spacer"></span>
    <span id="cursorPosition">Ln 1, Col 1</span>
    <span id="wordCount">0 words</span>
    <span id="readingTime">0 min read</span>
    <button type="button" class="status-button" id="qualityScore" title="Open editorial review">Review —</button>
  </footer>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <script nonce="${scriptNonce}" src="${markdownScript}"></script>
  <script nonce="${scriptNonce}" src="${blockEditingScript}"></script>
  <script nonce="${scriptNonce}" src="${tableToolsScript}"></script>
  <script nonce="${scriptNonce}" src="${katexScript}"></script>
  <script nonce="${scriptNonce}" src="${editorScript}"></script>
</body>
</html>`;
}

function documentMessage(document, webview) {
  const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
  const directoryUri = webview.asWebviewUri(asDirectoryUri(document.uri)).toString().replace(/\/?$/, '/');
  const review = analyzeDocument(document.getText(), {
    maxParagraphWords: configuration.get('review.maxParagraphWords', 110),
    maxSentenceWords: configuration.get('review.maxSentenceWords', 34)
  });
  return {
    type: 'document',
    text: document.getText(),
    version: document.version,
    name: path.basename(document.uri.fsPath),
    uri: document.uri.toString(),
    baseUri: directoryUri,
    review: {
      score: review.score,
      issues: review.issues.length,
      openTasks: review.metrics.openTasks
    },
    options: {
      typography: configuration.get('preview.typography', true),
      lineBreaks: configuration.get('preview.lineBreaks', true),
      debounce: configuration.get('visual.debounce', 220)
    }
  };
}

async function replaceDocument(document, text) {
  const change = minimalTextEdit(document.getText(), text);
  if (!change) return true;
  const edit = new vscode.WorkspaceEdit();
  const range = new vscode.Range(document.positionAt(change.start), document.positionAt(change.end));
  edit.replace(document.uri, range, change.text);
  return vscode.workspace.applyEdit(edit);
}

async function reorderDocumentSection(argument, direction) {
  const uri = argument?.uri instanceof vscode.Uri ? argument.uri : currentMarkdownUri(argument);
  if (!uri) return;
  const document = await vscode.workspace.openTextDocument(uri);
  const line = argument?.entry?.line ?? vscode.window.activeTextEditor?.selection.active.line;
  const result = moveSection(document.getText(), line, direction);
  if (!result.changed) {
    vscode.window.showInformationMessage(`This section cannot move ${direction} any further.`);
    return;
  }
  await replaceDocument(document, result.text);
  await revealLine(uri, result.line, false);
}

async function revealLine(uri, lineNumber, preserveFocus) {
  const document = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(document, {
    viewColumn: vscode.ViewColumn.One,
    preserveFocus: Boolean(preserveFocus),
    preview: false
  });
  const safeLine = Math.max(0, Math.min(Number(lineNumber) || 0, document.lineCount - 1));
  const position = new vscode.Position(safeLine, 0);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

async function openLink(document, href) {
  if (!href) return;
  const hashIndex = href.indexOf('#');
  let anchor = hashIndex >= 0 ? href.slice(hashIndex + 1) : '';
  try {
    anchor = decodeURIComponent(anchor);
  } catch {
    anchor = '';
  }
  if (href.startsWith('#')) {
    const heading = markdown.parseOutline(document.getText()).find((entry) => entry.id === anchor);
    if (heading) await revealLine(document.uri, heading.line, false);
    return;
  }
  if (/^https?:|^mailto:|^tel:/i.test(href)) {
    await vscode.env.openExternal(vscode.Uri.parse(href));
    return;
  }
  const cleanPath = href.split('#')[0].split('?')[0];
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(cleanPath);
  } catch {
    vscode.window.showWarningMessage(`The link path is malformed: ${cleanPath}`);
    return;
  }
  const target = vscode.Uri.joinPath(asDirectoryUri(document.uri), ...decodedPath.replace(/\\/g, '/').split('/'));
  if (await uriExists(target)) {
    if (anchor && MARKDOWN_EXTENSIONS.has(path.extname(target.path).toLowerCase())) {
      const targetDocument = await vscode.workspace.openTextDocument(target);
      const heading = markdown.parseOutline(targetDocument.getText()).find((entry) => entry.id === anchor);
      if (heading) {
        await revealLine(target, heading.line, false);
        return;
      }
    }
    await vscode.commands.executeCommand('vscode.open', target);
  } else {
    vscode.window.showWarningMessage(`Linked file was not found: ${cleanPath}`);
  }
}

async function pickWebLink(label) {
  const href = await vscode.window.showInputBox({
    prompt: 'Web URL',
    placeHolder: 'https://example.com',
    value: 'https://',
    validateInput: (value) => {
      if (!value.trim()) return 'Enter a URL.';
      if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(value.trim())) return 'Use http(s), mailto or tel, or choose Project document.';
      return undefined;
    }
  });
  if (!href) return undefined;
  return { href: href.trim(), label: String(label || '').trim() || 'link' };
}

async function readMarkdownProjectItem(uri) {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.size > 2 * 1024 * 1024) return undefined;
    const bytes = await vscode.workspace.fs.readFile(uri);
    const source = Buffer.from(bytes).toString('utf8');
    const fallback = path.basename(uri.path, path.extname(uri.path));
    return {
      label: `$(markdown) ${markdown.plainTextTitle(source, fallback)}`,
      description: vscode.workspace.asRelativePath(uri, false),
      detail: path.basename(uri.path),
      uri,
      source
    };
  } catch {
    return undefined;
  }
}

async function pickProjectLink(document, selectedLabel) {
  if (!vscode.workspace.workspaceFolders?.length) return pickWebLink(selectedLabel);
  const kind = await vscode.window.showQuickPick([
    { label: '$(files) Project document', description: 'Link to a Markdown file or one of its sections', value: 'project' },
    { label: '$(globe) Web URL', description: 'Insert an external http(s), mail or telephone link', value: 'web' }
  ], { placeHolder: 'What do you want to link to?' });
  if (!kind) return undefined;
  if (kind.value === 'web') return pickWebLink(selectedLabel);

  const uris = await vscode.workspace.findFiles(
    '**/*.{md,markdown,mdown,mkdn}',
    '**/{.git,.vscode,node_modules,dist,out}/**',
    2000
  );
  const items = [];
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Indexing Markdown links…' }, async () => {
    for (const uri of uris) {
      if (uri.toString() === document.uri.toString()) continue;
      const item = await readMarkdownProjectItem(uri);
      if (item) items.push(item);
    }
  });
  const currentSource = document.getText();
  const currentOutline = markdown.parseOutline(currentSource);
  if (currentOutline.length) {
    items.unshift({
      label: '$(symbol-key) Current document section',
      description: path.basename(document.uri.path),
      detail: 'Link to a heading in this document',
      uri: document.uri,
      source: currentSource,
      current: true
    });
  }
  items.sort((left, right) => Number(Boolean(right.current)) - Number(Boolean(left.current)) || left.label.localeCompare(right.label));
  if (!items.length) {
    const fallback = await vscode.window.showInformationMessage('No other Markdown documents were found.', 'Insert Web URL');
    return fallback === 'Insert Web URL' ? pickWebLink(selectedLabel) : undefined;
  }

  const target = await vscode.window.showQuickPick(items, {
    matchOnDescription: true,
    matchOnDetail: true,
    placeHolder: 'Choose a project document'
  });
  if (!target) return undefined;

  const title = markdown.plainTextTitle(target.source, path.basename(target.uri.path, path.extname(target.uri.path)));
  const outline = markdown.parseOutline(target.source);
  const destinations = outline.map((entry) => ({
    label: `${'$(symbol-key)'} ${entry.text}`,
    description: `H${entry.level} · Line ${entry.line + 1}`,
    detail: target.description,
    heading: entry
  }));
  if (!target.current) destinations.unshift({ label: '$(file) Whole document', description: title, detail: target.description });
  if (!destinations.length) {
    vscode.window.showInformationMessage('The current document has no headings to link to.');
    return undefined;
  }
  const destination = await vscode.window.showQuickPick(destinations, {
    matchOnDescription: true,
    matchOnDetail: true,
    placeHolder: 'Link to the whole document or a section'
  });
  if (!destination) return undefined;

  return {
    href: projectLinks.linkTarget(document.uri.path, target.uri.path, destination.heading?.id),
    label: String(selectedLabel || '').trim() || destination.heading?.text || title
  };
}

async function pickTableSize() {
  const columns = await vscode.window.showQuickPick(
    Array.from({ length: 8 }, (_, index) => ({
      label: `${index + 1} column${index ? 's' : ''}`,
      description: index === 2 ? 'Recommended' : '',
      value: index + 1
    })),
    { placeHolder: 'How many columns?' }
  );
  if (!columns) return undefined;
  const rows = await vscode.window.showQuickPick(
    Array.from({ length: 12 }, (_, index) => ({
      label: `${index + 1} data row${index ? 's' : ''}`,
      description: index === 2 ? 'Recommended' : '',
      value: index + 1
    })),
    { placeHolder: 'How many data rows?' }
  );
  return rows ? { columns: columns.value, rows: rows.value } : undefined;
}

function safeAssetDirectory(value) {
  const normalized = String(value || 'assets').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!normalized || normalized.split('/').some((part) => part === '..' || part === '.')) return 'assets';
  return normalized;
}

async function savePastedImage(document, message, webview) {
  const match = String(message.dataUrl || '').match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    webview.postMessage({ type: 'uploadError', requestId: message.requestId, message: 'Unsupported image format.' });
    return;
  }
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 12 * 1024 * 1024) {
    webview.postMessage({ type: 'uploadError', requestId: message.requestId, message: 'Images must be smaller than 12 MB.' });
    return;
  }

  const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
  const assetsSetting = safeAssetDirectory(configuration.get('assets.directory', 'assets'));
  const assetsUri = vscode.Uri.joinPath(asDirectoryUri(document.uri), ...assetsSetting.split('/'));
  await vscode.workspace.fs.createDirectory(assetsUri);

  const requestedBase = path.basename(String(message.fileName || 'image')).replace(/\.[^.]+$/, '');
  const safeBase = requestedBase.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'image';
  const extension = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  let fileName = `${safeBase}.${extension}`;
  let counter = 2;
  while (await uriExists(vscode.Uri.joinPath(assetsUri, fileName))) {
    fileName = `${safeBase}-${counter}.${extension}`;
    counter += 1;
  }
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(assetsUri, fileName), bytes);
  const relativePath = `${assetsSetting}/${fileName}`;
  webview.postMessage({ type: 'uploadComplete', requestId: message.requestId, path: relativePath, alt: requestedBase });
}

async function toggleTask(document, lineNumber, checked) {
  const line = Math.max(0, Math.min(Number(lineNumber) || 0, document.lineCount - 1));
  const textLine = document.lineAt(line);
  const next = textLine.text.replace(/^(\s*[-+*]\s+)\[[ xX]\]/, `$1[${checked ? 'x' : ' '}]`);
  if (next === textLine.text) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, textLine.range, next);
  await vscode.workspace.applyEdit(edit);
}

async function handleWebviewMessage(context, document, webview, message, readOnly, exportDocument) {
  switch (message?.type) {
    case 'edit':
      if (!readOnly && typeof message.text === 'string') await replaceDocument(document, message.text);
      break;
    case 'save':
      await document.save();
      webview.postMessage({ type: 'saved', version: document.version });
      break;
    case 'openSource':
      await vscode.commands.executeCommand('vscode.openWith', document.uri, 'default', vscode.ViewColumn.Active);
      break;
    case 'openVisual':
      await vscode.commands.executeCommand('vscode.openWith', document.uri, VISUAL_EDITOR_TYPE, vscode.ViewColumn.Active);
      break;
    case 'revealLine':
      await revealLine(document.uri, message.line, true);
      break;
    case 'editInCode':
      if (!readOnly) await revealLine(document.uri, message.line, false);
      break;
    case 'openLink':
      await openLink(document, String(message.href || ''));
      break;
    case 'requestLink': {
      if (readOnly) break;
      const link = await pickProjectLink(document, message.label);
      webview.postMessage({ type: 'linkSelected', requestId: message.requestId, link });
      break;
    }
    case 'requestTable': {
      if (readOnly) break;
      const size = await pickTableSize();
      webview.postMessage({ type: 'tableSizeSelected', requestId: message.requestId, size });
      break;
    }
    case 'reorderSection': {
      if (readOnly) break;
      const source = typeof message.text === 'string' ? message.text : document.getText();
      const result = message.direction
        ? moveSection(source, message.fromLine, message.direction)
        : moveSectionTo(source, message.fromLine, message.targetLine, message.placement);
      if (!result.changed) {
        webview.postMessage({
          type: 'sectionMoveRejected',
          requestId: message.requestId,
          reason: result.reason
        });
        break;
      }
      const applied = await replaceDocument(document, result.text);
      if (!applied) {
        webview.postMessage({ type: 'sectionMoveRejected', requestId: message.requestId, reason: 'apply-failed' });
        break;
      }
      webview.postMessage({ type: 'sectionMoved', requestId: message.requestId, line: result.line });
      break;
    }
    case 'uploadImage':
      if (!readOnly) await savePastedImage(document, message, webview);
      break;
    case 'toggleTask':
      await toggleTask(document, message.line, Boolean(message.checked));
      break;
    case 'exportHtml':
      await exportDocument(document.uri);
      break;
    case 'share':
      mostRecentMarkdownUri = document.uri;
      await vscode.commands.executeCommand('petyaMarkdown.share', document.uri);
      break;
    case 'openHistory':
      mostRecentMarkdownUri = document.uri;
      await vscode.commands.executeCommand('petyaMarkdown.history.open');
      break;
    case 'openReview':
      mostRecentMarkdownUri = document.uri;
      await vscode.commands.executeCommand('petyaMarkdown.review.open');
      break;
    default:
      break;
  }
}

class VisualMarkdownProvider {
  constructor(context, outlineProvider, reviewService, historyService, exportDocument) {
    this.context = context;
    this.outlineProvider = outlineProvider;
    this.reviewService = reviewService;
    this.historyService = historyService;
    this.exportDocument = exportDocument;
    this.panels = new Map();

    context.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => {
      const panels = this.panels.get(event.document.uri.toString());
      if (!panels) return;
      for (const panel of panels) panel.webview.postMessage(documentMessage(event.document, panel.webview));
    }));
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => {
      const panels = this.panels.get(document.uri.toString());
      if (!panels) return;
      for (const panel of panels) panel.webview.postMessage({ type: 'saved', version: document.version });
    }));
  }

  async resolveCustomTextEditor(document, webviewPanel) {
    mostRecentMarkdownUri = document.uri;
    this.outlineProvider.setDocument(document);
    this.reviewService.setDocument(document);
    this.historyService.setActiveDocument(document);
    const key = document.uri.toString();
    const panels = this.panels.get(key) || new Set();
    panels.add(webviewPanel);
    this.panels.set(key, panels);

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: webviewRoots(this.context, document)
    };
    const messageDisposable = initializeWebview(
      webviewPanel.webview,
      getWebviewHtml(webviewPanel.webview, this.context, document, false),
      async (message) => {
      if (message?.type === 'ready') {
        webviewPanel.webview.postMessage(documentMessage(document, webviewPanel.webview));
        return;
      }
      await handleWebviewMessage(this.context, document, webviewPanel.webview, message, false, this.exportDocument);
      }
    );
    webviewPanel.onDidDispose(() => {
      messageDisposable.dispose();
      panels.delete(webviewPanel);
      if (!panels.size) this.panels.delete(key);
    });
  }
}

class PreviewManager {
  constructor(context, outlineProvider, reviewService, historyService, exportDocument) {
    this.context = context;
    this.outlineProvider = outlineProvider;
    this.reviewService = reviewService;
    this.historyService = historyService;
    this.exportDocument = exportDocument;
    this.previews = new Map();

    context.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => {
      const entry = this.previews.get(event.document.uri.toString());
      if (entry) entry.panel.webview.postMessage(documentMessage(event.document, entry.panel.webview));
    }));
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => {
      const entry = this.previews.get(document.uri.toString());
      if (entry) entry.panel.webview.postMessage({ type: 'saved', version: document.version });
    }));
  }

  async open(uri, options = {}) {
    const document = await vscode.workspace.openTextDocument(uri);
    mostRecentMarkdownUri = document.uri;
    this.outlineProvider.setDocument(document);
    this.reviewService.setDocument(document);
    this.historyService.setActiveDocument(document);
    const key = uri.toString();
    const existing = this.previews.get(key);
    if (existing) {
      existing.panel.reveal(vscode.ViewColumn.Beside, true);
      if (options.print) existing.panel.webview.postMessage({ type: 'print' });
      return existing.panel;
    }

    const panel = vscode.window.createWebviewPanel(
      'petyaMarkdown.livePreview',
      `Preview · ${path.basename(uri.fsPath)}`,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: options.preserveFocus !== false },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: webviewRoots(this.context, document)
      }
    );
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'activity-icon.svg');
    const entry = { panel, pendingPrint: Boolean(options.print) };
    this.previews.set(key, entry);

    const messageDisposable = initializeWebview(
      panel.webview,
      getWebviewHtml(panel.webview, this.context, document, true),
      async (message) => {
      if (message?.type === 'ready') {
        panel.webview.postMessage(documentMessage(document, panel.webview));
        if (entry.pendingPrint) {
          entry.pendingPrint = false;
          setTimeout(() => panel.webview.postMessage({ type: 'print' }), 350);
        }
        return;
      }
      await handleWebviewMessage(this.context, document, panel.webview, message, true, this.exportDocument);
      }
    );
    panel.onDidDispose(() => {
      messageDisposable.dispose();
      this.previews.delete(key);
    });
    return panel;
  }

  async print(uri) {
    return this.open(uri, { print: true, preserveFocus: false });
  }
}

function decodeEntities(value) {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function renderExportMath(html) {
  let katex;
  try {
    katex = require('../media/katex/katex.min.js');
  } catch {
    return html;
  }
  const render = (formula, displayMode) => {
    try {
      return katex.renderToString(decodeEntities(formula), { displayMode, throwOnError: false, strict: false, output: 'htmlAndMathml' });
    } catch {
      return `<code>${markdown.escapeHtml(decodeEntities(formula))}</code>`;
    }
  };
  return html
    .replace(/<span class="math math-inline" data-math="([^"]*)">[\s\S]*?<\/span>/g, (_, formula) => render(formula, false))
    .replace(/<div class="math math-display" data-math="([^"]*)"[^>]*>[\s\S]*?<\/div>/g, (_, formula) => `<div class="math-display">${render(formula, true)}</div>`);
}

async function inlineKatexCss(context) {
  const cssUri = vscode.Uri.joinPath(context.extensionUri, 'media', 'katex', 'katex.min.css');
  let css;
  try {
    css = Buffer.from(await vscode.workspace.fs.readFile(cssUri)).toString('utf8');
  } catch {
    return '';
  }
  const fontPattern = /url\((?:\.\/)?fonts\/([^)]+)\)/g;
  const names = [...new Set([...css.matchAll(fontPattern)].map((match) => match[1].replace(/["']/g, '')))];
  for (const name of names) {
    try {
      const font = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, 'media', 'katex', 'fonts', name));
      const mime = name.endsWith('.woff2') ? 'font/woff2' : 'font/woff';
      const dataUrl = `data:${mime};base64,${Buffer.from(font).toString('base64')}`;
      css = css.replaceAll(`url(fonts/${name})`, `url(${dataUrl})`).replaceAll(`url(./fonts/${name})`, `url(${dataUrl})`);
    } catch {
      // A fallback font is acceptable when a particular optional KaTeX font is absent.
    }
  }
  return css;
}

function templateContents(template) {
  const today = new Date().toISOString().slice(0, 10);
  const templates = {
    blank: '# Untitled document\n\nStart writing here.\n',
    article: `---\ntitle: Untitled article\nauthor: Your name\ndate: ${today}\n---\n\n# Untitled article\n\n> [!NOTE]\n> Add a short abstract or key message here.\n\n[TOC]\n\n## Introduction\n\nStart writing here.\n\n## Main section\n\n## Conclusion\n\n## References\n\n[^1]: Add a reference.\n`,
    technical: `---\ntitle: Technical document\nstatus: Draft\ndate: ${today}\n---\n\n# Technical document\n\n## Summary\n\n## Context\n\n## Design\n\n\`\`\`text\nAdd an example here.\n\`\`\`\n\n## Alternatives\n\n## Decision\n\n- [ ] Review the design\n- [ ] Approve implementation\n`,
    notes: `# Notes · ${today}\n\n## Agenda\n\n- \n\n## Notes\n\n## Decisions\n\n- [ ] Follow-up\n`
  };
  return templates[template] || templates.blank;
}

function targetDirectory(item) {
  if (item instanceof ProjectItem) return item.kind === 'folder' ? item.uri : asDirectoryUri(item.uri);
  const active = vscode.window.activeTextEditor?.document;
  if (isMarkdownDocument(active)) return asDirectoryUri(active.uri);
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}

async function createDocument(item, projectProvider) {
  const directory = targetDirectory(item);
  if (!directory) {
    vscode.window.showInformationMessage('Open a folder before creating a Markdown document.');
    return;
  }
  const template = await vscode.window.showQuickPick([
    { label: 'Blank document', value: 'blank', description: 'A title and an empty page' },
    { label: 'Article', value: 'article', description: 'Metadata, contents, sections and references' },
    { label: 'Technical document', value: 'technical', description: 'Summary, design and decision sections' },
    { label: 'Meeting notes', value: 'notes', description: 'Agenda, notes, decisions and tasks' }
  ], { placeHolder: 'Choose a document template' });
  if (!template) return;
  let name = await vscode.window.showInputBox({
    prompt: 'Markdown file name',
    value: template.value === 'notes' ? `${new Date().toISOString().slice(0, 10)}-notes.md` : 'document.md',
    validateInput: (value) => {
      if (!value.trim()) return 'Enter a file name.';
      if (/[\\/]/.test(value)) return 'Create nested folders separately.';
      return undefined;
    }
  });
  if (!name) return;
  if (!MARKDOWN_EXTENSIONS.has(path.extname(name).toLowerCase())) name += '.md';
  const uri = vscode.Uri.joinPath(directory, name);
  if (await uriExists(uri)) {
    vscode.window.showWarningMessage(`${name} already exists.`);
    return;
  }
  await vscode.workspace.fs.writeFile(uri, Buffer.from(templateContents(template.value), 'utf8'));
  projectProvider.refresh();
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false });
}

async function createFolder(item, projectProvider) {
  const directory = targetDirectory(item);
  if (!directory) {
    vscode.window.showInformationMessage('Open a workspace before creating a folder.');
    return;
  }
  const name = await vscode.window.showInputBox({
    prompt: 'Folder name',
    validateInput: (value) => !value.trim() ? 'Enter a folder name.' : /[\\/]/.test(value) ? 'Use a single folder name.' : undefined
  });
  if (!name) return;
  const uri = vscode.Uri.joinPath(directory, name.trim());
  if (await uriExists(uri)) {
    vscode.window.showWarningMessage(`${name} already exists.`);
    return;
  }
  await vscode.workspace.fs.createDirectory(uri);
  projectProvider.refresh();
}

async function renameItem(item, projectProvider) {
  if (!(item instanceof ProjectItem)) return;
  const nextName = await vscode.window.showInputBox({
    prompt: `Rename ${item.label}`,
    value: String(item.label),
    valueSelection: [0, Math.max(0, String(item.label).lastIndexOf('.'))],
    validateInput: (value) => !value.trim() ? 'Enter a name.' : /[\\/]/.test(value) ? 'Use a single name.' : undefined
  });
  if (!nextName || nextName === item.label) return;
  const destination = vscode.Uri.joinPath(asDirectoryUri(item.uri), nextName);
  if (await uriExists(destination)) {
    vscode.window.showWarningMessage(`${nextName} already exists.`);
    return;
  }
  await vscode.workspace.fs.rename(item.uri, destination, { overwrite: false });
  projectProvider.refresh();
}

async function deleteItem(item, projectProvider) {
  if (!(item instanceof ProjectItem)) return;
  const answer = await vscode.window.showWarningMessage(
    `Move “${item.label}” to Trash?`,
    { modal: true, detail: item.kind === 'folder' ? 'The folder and its contents will be moved to Trash.' : undefined },
    'Move to Trash'
  );
  if (answer !== 'Move to Trash') return;
  await vscode.workspace.fs.delete(item.uri, { recursive: item.kind === 'folder', useTrash: true });
  projectProvider.refresh();
}

async function searchProject() {
  const query = await vscode.window.showInputBox({ prompt: 'Search all Markdown documents', placeHolder: 'Text to find' });
  if (!query) return;
  const matches = [];
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Searching Markdown project…' }, async () => {
    const files = await vscode.workspace.findFiles(
      '**/*.{md,markdown,mdown,mkdn}',
      '**/{.git,.vscode,node_modules,dist,out}/**',
      2000
    );
    const needle = query.toLocaleLowerCase();
    for (const uri of files) {
      if (matches.length >= 200) break;
      let bytes;
      try {
        bytes = await vscode.workspace.fs.readFile(uri);
      } catch {
        continue;
      }
      if (bytes.byteLength > 2 * 1024 * 1024) continue;
      const lines = Buffer.from(bytes).toString('utf8').split(/\r?\n/);
      for (let line = 0; line < lines.length && matches.length < 200; line += 1) {
        if (!lines[line].toLocaleLowerCase().includes(needle)) continue;
        matches.push({
          label: `$(file) ${path.basename(uri.fsPath)}`,
          description: `${vscode.workspace.asRelativePath(uri)}:${line + 1}`,
          detail: lines[line].trim().replace(/\s+/g, ' '),
          uri,
          line
        });
      }
    }
  });
  if (!matches.length) {
    vscode.window.showInformationMessage(`No Markdown matches for “${query}”.`);
    return;
  }
  const selected = await vscode.window.showQuickPick(matches, { matchOnDescription: true, matchOnDetail: true, placeHolder: `${matches.length} matches` });
  if (selected) await revealLine(selected.uri, selected.line, false);
}

async function insertSnippet(snippet) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !isMarkdownDocument(editor.document)) {
    vscode.window.showInformationMessage('Open a Markdown source editor first.');
    return;
  }
  await editor.insertSnippet(new vscode.SnippetString(snippet));
}

function changeTouchesDocument(change, uri) {
  return [change?.uri, change?.originalUri, change?.renameUri]
    .filter(Boolean)
    .some((candidate) => candidate.toString() === uri.toString());
}

async function gitShareContext(document) {
  const extension = vscode.extensions.getExtension('vscode.git');
  if (!extension) return undefined;
  const exports = extension.isActive ? extension.exports : await extension.activate();
  const api = exports?.getAPI?.(1);
  const repository = api?.getRepository?.(document.uri);
  if (!repository) return undefined;
  const remote = repository.state.remotes
    .map((entry) => ({ entry, parsed: parseGitHubRemote(entry.pushUrl || entry.fetchUrl) }))
    .find(({ parsed }) => parsed);
  if (!remote) return { repository };
  const revision = repository.state.HEAD?.name || repository.state.HEAD?.commit;
  const relativePath = path.posix.relative(repository.rootUri.path, document.uri.path);
  const changes = [
    ...(repository.state.workingTreeChanges || []),
    ...(repository.state.indexChanges || []),
    ...(repository.state.mergeChanges || [])
  ];
  const unpublished = changes.some((change) => changeTouchesDocument(change, document.uri))
    || !repository.state.HEAD?.upstream
    || Number(repository.state.HEAD?.ahead || 0) > 0;
  return {
    repository,
    unpublished,
    url: githubFileUrl(remote.parsed, revision, relativePath)
  };
}

async function openGitHubPublisher() {
  const commands = await vscode.commands.getCommands(true);
  const publisher = commands.includes('github.publish')
    ? 'github.publish'
    : commands.includes('git.publish') ? 'git.publish' : undefined;
  if (publisher) await vscode.commands.executeCommand(publisher);
  else await vscode.commands.executeCommand('workbench.view.scm');
}

async function shareOnGitHub(document) {
  await document.save();
  const context = await gitShareContext(document);
  if (!context?.url) {
    const action = await vscode.window.showQuickPick([
      {
        label: '$(github) Publish repository to GitHub',
        description: 'Use the native VS Code GitHub publishing flow',
        value: 'publish'
      },
      {
        label: '$(source-control) Open Source Control',
        description: 'Add or inspect a GitHub remote manually',
        value: 'scm'
      }
    ], { placeHolder: 'This document is not in a repository with a GitHub remote' });
    if (action?.value === 'publish') await openGitHubPublisher();
    if (action?.value === 'scm') await vscode.commands.executeCommand('workbench.view.scm');
    return;
  }

  const items = [];
  if (context.unpublished) {
    items.push({
      label: '$(source-control) Commit and sync changes',
      description: 'Recommended · the current file has unpublished changes',
      value: 'scm'
    });
  }
  items.push(
    {
      label: '$(copy) Copy GitHub link',
      description: context.unpublished ? 'Links to the last pushed version' : 'Ready to share',
      value: 'copy'
    },
    {
      label: '$(github) Open on GitHub',
      description: context.unpublished ? 'Opens the last pushed version' : 'Open the current document in a browser',
      value: 'open'
    }
  );
  const action = await vscode.window.showQuickPick(items, { placeHolder: 'Share this Markdown document on GitHub' });
  if (action?.value === 'scm') await vscode.commands.executeCommand('workbench.view.scm');
  if (action?.value === 'copy') {
    await vscode.env.clipboard.writeText(context.url);
    vscode.window.showInformationMessage('GitHub link copied to the clipboard.');
  }
  if (action?.value === 'open') await vscode.env.openExternal(vscode.Uri.parse(context.url));
}

function activate(context) {
  const projectProvider = new MarkdownProjectProvider();
  const outlineProvider = new MarkdownOutlineProvider();
  const reviewService = new DocumentReviewService(context);
  const historyService = new VersionHistoryService(context);
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('petyaMarkdown.project', projectProvider),
    vscode.window.registerTreeDataProvider('petyaMarkdown.outline', outlineProvider),
    vscode.window.registerTreeDataProvider('petyaMarkdown.review', reviewService),
    vscode.window.registerTreeDataProvider('petyaMarkdown.history', historyService),
    vscode.workspace.registerTextDocumentContentProvider(HISTORY_SCHEME, historyService)
  );

  let cachedKatexCss;
  const portableHtml = async (document) => {
    const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
    const rendered = markdown.renderMarkdown(document.getText(), {
      typography: configuration.get('preview.typography', true),
      lineBreaks: configuration.get('preview.lineBreaks', true),
      sourceLines: configuration.get('export.includeSourceMap', false)
    });
    cachedKatexCss ||= inlineKatexCss(context);
    return markdown.htmlDocument(document.getText(), {
      title: path.basename(document.uri.fsPath, path.extname(document.uri.fsPath)),
      language: vscode.env.language,
      renderedHtml: renderExportMath(rendered.html),
      extraCss: await cachedKatexCss,
      sourceLines: configuration.get('export.includeSourceMap', false)
    });
  };

  const exportDocument = async (argument) => {
    const uri = currentMarkdownUri(argument);
    if (!uri) {
      vscode.window.showInformationMessage('Open a Markdown document to export it.');
      return;
    }
    const document = await vscode.workspace.openTextDocument(uri);
    const defaultUri = vscode.Uri.joinPath(asDirectoryUri(uri), `${path.basename(uri.fsPath, path.extname(uri.fsPath))}.html`);
    const destination = await vscode.window.showSaveDialog({
      defaultUri,
      filters: { 'HTML document': ['html'] },
      saveLabel: 'Export HTML'
    });
    if (!destination) return;
    const html = await portableHtml(document);
    await vscode.workspace.fs.writeFile(destination, Buffer.from(html, 'utf8'));
    const action = await vscode.window.showInformationMessage(`Exported ${path.basename(destination.fsPath)}.`, 'Open in browser', 'Reveal');
    if (action === 'Open in browser') await vscode.env.openExternal(destination);
    if (action === 'Reveal') await vscode.commands.executeCommand('revealFileInOS', destination);
  };

  const openPrintReadyDocument = async (argument) => {
    const uri = currentMarkdownUri(argument);
    if (!uri) {
      vscode.window.showInformationMessage('Open a Markdown document to create a PDF.');
      return;
    }
    const document = await vscode.workspace.openTextDocument(uri);
    const directory = vscode.Uri.joinPath(context.globalStorageUri, 'print-preview');
    await vscode.workspace.fs.createDirectory(directory);
    const safeName = path.basename(uri.fsPath, path.extname(uri.fsPath)).replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'document';
    const identity = crypto.createHash('sha256').update(uri.toString()).digest('hex').slice(0, 8);
    const destination = vscode.Uri.joinPath(directory, `${safeName}-${identity}.html`);
    await vscode.workspace.fs.writeFile(destination, Buffer.from(await portableHtml(document), 'utf8'));
    await vscode.env.openExternal(destination);
    vscode.window.showInformationMessage('Print-ready document opened in your browser. Choose Print → Save as PDF.');
  };

  const shareDocument = async (argument) => {
    const uri = currentMarkdownUri(argument);
    if (!uri) {
      vscode.window.showInformationMessage('Open a Markdown document to share it.');
      return;
    }
    const action = await vscode.window.showQuickPick([
      {
        label: '$(file-code) Export HTML',
        description: 'Create a portable standalone HTML file',
        value: 'html'
      },
      {
        label: '$(file-pdf) Save as PDF',
        description: 'Open a print-ready copy in your browser',
        value: 'pdf'
      },
      {
        label: '$(github) Share on GitHub',
        description: 'Copy or open the repository link, or publish the repository',
        value: 'github'
      }
    ], { placeHolder: 'Share or export this Markdown document' });
    if (action?.value === 'html') await exportDocument(uri);
    if (action?.value === 'pdf') await openPrintReadyDocument(uri);
    if (action?.value === 'github') await shareOnGitHub(await vscode.workspace.openTextDocument(uri));
  };

  const previewManager = new PreviewManager(context, outlineProvider, reviewService, historyService, exportDocument);
  const visualProvider = new VisualMarkdownProvider(context, outlineProvider, reviewService, historyService, exportDocument);
  context.subscriptions.push(vscode.window.registerCustomEditorProvider(VISUAL_EDITOR_TYPE, visualProvider, {
    webviewOptions: { retainContextWhenHidden: true },
    supportsMultipleEditorsPerDocument: true
  }));

  const command = (name, handler) => context.subscriptions.push(vscode.commands.registerCommand(name, handler));
  command('petyaMarkdown.openStudio', async (argument) => {
    const uri = currentMarkdownUri(argument);
    if (!uri || !MARKDOWN_EXTENSIONS.has(path.extname(uri.fsPath).toLowerCase())) {
      vscode.window.showInformationMessage('Open a Markdown document first.');
      return;
    }
    await previewManager.open(uri);
  });
  command('petyaMarkdown.openVisual', async (argument) => {
    const uri = currentMarkdownUri(argument);
    if (!uri) return vscode.window.showInformationMessage('Open a Markdown document first.');
    await vscode.commands.executeCommand('vscode.openWith', uri, VISUAL_EDITOR_TYPE);
  });
  command('petyaMarkdown.openSource', async (argument) => {
    const uri = currentMarkdownUri(argument);
    if (!uri) return;
    await vscode.commands.executeCommand('vscode.openWith', uri, 'default');
  });
  command('petyaMarkdown.exportHtml', exportDocument);
  command('petyaMarkdown.printDocument', openPrintReadyDocument);
  command('petyaMarkdown.share', shareDocument);
  command('petyaMarkdown.createDocument', (item) => createDocument(item, projectProvider));
  command('petyaMarkdown.createFolder', (item) => createFolder(item, projectProvider));
  command('petyaMarkdown.renameItem', (item) => renameItem(item, projectProvider));
  command('petyaMarkdown.deleteItem', (item) => deleteItem(item, projectProvider));
  command('petyaMarkdown.refreshProject', () => projectProvider.refresh());
  command('petyaMarkdown.searchProject', searchProject);
  command('petyaMarkdown.revealLine', revealLine);
  command('petyaMarkdown.outline.moveUp', (item) => reorderDocumentSection(item, 'up'));
  command('petyaMarkdown.outline.moveDown', (item) => reorderDocumentSection(item, 'down'));
  command('petyaMarkdown.insertTable', () => insertSnippet('| ${1:Column 1} | ${2:Column 2} |\n| --- | --- |\n| ${3:Value 1} | ${4:Value 2} |'));
  command('petyaMarkdown.insertEquation', () => insertSnippet('$$\n${1:E = mc^2}\n$$'));
  command('petyaMarkdown.history.open', async () => {
    const uri = currentMarkdownUri();
    if (!uri) return vscode.window.showInformationMessage('Open a Markdown document first.');
    const document = await vscode.workspace.openTextDocument(uri);
    historyService.setActiveDocument(document);
    await vscode.commands.executeCommand('petyaMarkdown.history.focus');
  });
  command('petyaMarkdown.history.createCheckpoint', async () => {
    const uri = currentMarkdownUri();
    if (!uri) return vscode.window.showInformationMessage('Open a Markdown document first.');
    const document = await vscode.workspace.openTextDocument(uri);
    const label = await vscode.window.showInputBox({
      prompt: 'Name this document checkpoint',
      value: `Checkpoint · ${new Date().toLocaleString()}`,
      validateInput: (value) => !value.trim() ? 'Enter a checkpoint name.' : value.length > 80 ? 'Use 80 characters or fewer.' : undefined
    });
    if (!label) return;
    const result = await historyService.record(document, { kind: 'manual', label });
    if (result.created) vscode.window.showInformationMessage(`Created checkpoint “${result.entry.label}”.`);
  });
  command('petyaMarkdown.history.compare', (item) => historyService.compare(item));
  command('petyaMarkdown.history.openSnapshot', (item) => historyService.open(item));
  command('petyaMarkdown.history.restore', (item) => historyService.restore(item, replaceDocument));
  command('petyaMarkdown.history.refresh', () => historyService.refresh());
  command('petyaMarkdown.review.open', async () => {
    const uri = currentMarkdownUri();
    if (!uri) return vscode.window.showInformationMessage('Open a Markdown document first.');
    const document = await vscode.workspace.openTextDocument(uri);
    reviewService.setDocument(document);
    await vscode.commands.executeCommand('petyaMarkdown.review.focus');
  });
  command('petyaMarkdown.review.refresh', () => reviewService.refresh());

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{md,markdown,mdown,mkdn,png,jpg,jpeg,gif,webp,svg,pdf}');
  watcher.onDidCreate(() => projectProvider.refresh());
  watcher.onDidDelete(() => projectProvider.refresh());
  watcher.onDidChange(() => projectProvider.refresh());
  context.subscriptions.push(watcher);

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 80);
  status.command = 'petyaMarkdown.openStudio';
  status.text = '$(open-preview) MD Studio';
  status.tooltip = 'Open Markdown Studio live preview';
  context.subscriptions.push(status);

  const updateActiveDocument = (editor) => {
    if (editor && isMarkdownDocument(editor.document)) {
      mostRecentMarkdownUri = editor.document.uri;
      outlineProvider.setDocument(editor.document);
      reviewService.setDocument(editor.document);
      historyService.setActiveDocument(editor.document);
      status.show();
    } else {
      status.hide();
    }
  };
  let reviewTimer;
  updateActiveDocument(vscode.window.activeTextEditor);
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(updateActiveDocument),
    vscode.workspace.onDidChangeTextDocument((event) => {
      outlineProvider.update(event.document);
      if (!isMarkdownDocument(event.document)) return;
      clearTimeout(reviewTimer);
      reviewTimer = setTimeout(() => {
        reviewService.update(event.document).catch((error) => console.error('Markdown Studio review failed:', error));
      }, 320);
    }),
    vscode.workspace.onDidSaveTextDocument(async (document) => {
      if (!isMarkdownDocument(document)) return;
      historyService.setActiveDocument(document);
      try {
        await historyService.record(document, { kind: 'auto', label: 'Saved' });
      } catch (error) {
        console.error('Markdown Studio history snapshot failed:', error);
      }
      await reviewService.update(document);
    }),
    { dispose: () => clearTimeout(reviewTimer) }
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
