'use strict';

const path = require('path');

function encodeMarkdownPath(value) {
  return encodeURI(String(value || '').replace(/\\/g, '/'))
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/#/g, '%23');
}

function relativeDocumentHref(fromPath, targetPath) {
  const from = String(fromPath || '').replace(/\\/g, '/');
  const target = String(targetPath || '').replace(/\\/g, '/');
  const relative = path.posix.relative(path.posix.dirname(from), target) || path.posix.basename(target);
  return encodeMarkdownPath(relative.startsWith('.') ? relative : `./${relative}`);
}

function linkTarget(fromPath, targetPath, anchor) {
  const sameDocument = String(fromPath || '').replace(/\\/g, '/') === String(targetPath || '').replace(/\\/g, '/');
  const base = sameDocument ? '' : relativeDocumentHref(fromPath, targetPath);
  return `${base}${anchor ? `#${encodeURIComponent(String(anchor))}` : ''}` || '#';
}

function escapeLinkLabel(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/([\[\]])/g, '\\$1');
}

function markdownLink(label, href) {
  return `[${escapeLinkLabel(label || 'link')}](${String(href || '#')})`;
}

module.exports = { encodeMarkdownPath, escapeLinkLabel, linkTarget, markdownLink, relativeDocumentHref };
