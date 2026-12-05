'use strict';

const vscode = require('vscode');
const path = require('path');
const { analyzeDocument } = require('./document-intelligence');

function isMarkdownDocument(document) {
  return document?.languageId === 'markdown' || ['.md', '.markdown', '.mdown', '.mkdn'].includes(path.extname(document?.uri?.path || '').toLowerCase());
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

function issueWeight(severity) {
  return severity === 'error' ? 12 : severity === 'warning' ? 6 : 2;
}

class ReviewSummaryItem extends vscode.TreeItem {
  constructor(review) {
    const ready = review.score >= 95 && !review.issues.some((issue) => issue.severity === 'error');
    super(ready ? `Ready to share · ${review.score}` : `Writing score · ${review.score}`, vscode.TreeItemCollapsibleState.None);
    this.description = `${review.metrics.words} words · ${review.issues.length} notes`;
    this.tooltip = `Average sentence: ${review.metrics.averageSentenceWords} words · ${review.metrics.headings} headings · ${review.metrics.openTasks} open tasks`;
    this.iconPath = new vscode.ThemeIcon(ready ? 'pass-filled' : 'pulse', ready ? new vscode.ThemeColor('testing.iconPassed') : undefined);
    this.contextValue = 'reviewSummary';
  }
}

class ReviewIssueItem extends vscode.TreeItem {
  constructor(issue, uri) {
    super(issue.message, vscode.TreeItemCollapsibleState.None);
    this.issue = issue;
    this.uri = uri;
    this.description = `Line ${issue.line + 1}`;
    this.tooltip = issue.detail || issue.message;
    this.contextValue = 'reviewIssue';
    this.iconPath = new vscode.ThemeIcon(
      issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warning' : 'info',
      issue.severity === 'error'
        ? new vscode.ThemeColor('problemsErrorIcon.foreground')
        : issue.severity === 'warning' ? new vscode.ThemeColor('problemsWarningIcon.foreground') : undefined
    );
    this.command = {
      command: 'petyaMarkdown.revealLine',
      title: 'Reveal review note',
      arguments: [uri, issue.line]
    };
  }
}

class ReviewMessageItem extends vscode.TreeItem {
  constructor(label, description) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.iconPath = new vscode.ThemeIcon('info');
  }
}

class DocumentReviewService {
  constructor(context) {
    this.document = undefined;
    this.review = undefined;
    this.changeEmitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changeEmitter.event;
    this.diagnostics = vscode.languages.createDiagnosticCollection('petyaMarkdown.review');
    context.subscriptions.push(this.changeEmitter, this.diagnostics);
  }

  getTreeItem(item) {
    return item;
  }

  async getChildren() {
    if (!this.document) return [new ReviewMessageItem('Open a Markdown document', 'Review follows the active document')];
    const review = this.review || await this.analyze(this.document);
    if (!review) return [];
    const items = [new ReviewSummaryItem(review)];
    if (!review.issues.length) {
      items.push(new ReviewMessageItem('No editorial issues found', 'Structure and links look healthy'));
    } else {
      items.push(...review.issues.map((issue) => new ReviewIssueItem(issue, this.document.uri)));
    }
    return items;
  }

  setDocument(document) {
    if (!isMarkdownDocument(document)) return;
    this.document = document;
    this.review = undefined;
    this.update(document).catch((error) => console.error('Markdown Studio review failed:', error));
  }

  async analyze(document) {
    const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
    if (!configuration.get('review.enabled', true)) return undefined;
    const review = analyzeDocument(document.getText(), {
      maxParagraphWords: configuration.get('review.maxParagraphWords', 110),
      maxSentenceWords: configuration.get('review.maxSentenceWords', 34)
    });

    const brokenLinks = [];
    const seen = new Set();
    for (const link of review.localLinks) {
      if (!link.href || seen.has(`${link.line}:${link.href}`)) continue;
      seen.add(`${link.line}:${link.href}`);
      let decoded;
      try {
        decoded = decodeURIComponent(link.href.replace(/^<|>$/g, ''));
      } catch {
        brokenLinks.push({ ...link, malformed: true });
        continue;
      }
      const parts = decoded.replace(/\\/g, '/').split('/').filter(Boolean);
      const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
      const root = decoded.startsWith('/') && workspaceFolder ? workspaceFolder.uri : asDirectoryUri(document.uri);
      const target = vscode.Uri.joinPath(root, ...parts);
      if (!await uriExists(target)) brokenLinks.push(link);
    }
    for (const link of brokenLinks) {
      review.issues.push({
        code: 'link.broken',
        severity: 'error',
        line: link.line,
        message: `${link.isImage ? 'Image' : 'Link'} target was not found: ${link.href}`,
        detail: 'Fix the relative path or add the referenced file.'
      });
      review.score = Math.max(0, review.score - issueWeight('error'));
    }
    review.issues.sort((left, right) => left.line - right.line || left.code.localeCompare(right.code));
    return review;
  }

  async update(document) {
    if (!isMarkdownDocument(document)) return;
    if (this.document?.uri.toString() !== document.uri.toString()) return;
    const version = document.version;
    const review = await this.analyze(document);
    if (this.document?.uri.toString() !== document.uri.toString() || document.version !== version) return;
    this.review = review;
    this.updateDiagnostics(document, review);
    this.changeEmitter.fire(undefined);
  }

  updateDiagnostics(document, review) {
    if (!review) {
      this.diagnostics.delete(document.uri);
      return;
    }
    const severity = {
      error: vscode.DiagnosticSeverity.Error,
      warning: vscode.DiagnosticSeverity.Warning,
      info: vscode.DiagnosticSeverity.Information
    };
    const diagnostics = review.issues.map((issue) => {
      const lineNumber = Math.max(0, Math.min(issue.line, document.lineCount - 1));
      const line = document.lineAt(lineNumber);
      const start = Math.min(line.firstNonWhitespaceCharacterIndex, line.text.length);
      const range = new vscode.Range(lineNumber, start, lineNumber, Math.max(start, line.text.length));
      const diagnostic = new vscode.Diagnostic(range, issue.message, severity[issue.severity] ?? vscode.DiagnosticSeverity.Information);
      diagnostic.source = 'Markdown Studio Review';
      diagnostic.code = issue.code;
      return diagnostic;
    });
    this.diagnostics.set(document.uri, diagnostics);
  }

  refresh() {
    if (this.document) this.update(this.document).catch((error) => console.error('Markdown Studio review failed:', error));
    else this.changeEmitter.fire(undefined);
  }

  currentReview() {
    return this.review;
  }
}

module.exports = { DocumentReviewService };
