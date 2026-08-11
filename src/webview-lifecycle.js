'use strict';

function initializeWebview(webview, html, onMessage) {
  const messageDisposable = webview.onDidReceiveMessage(onMessage);
  webview.html = html;
  return messageDisposable;
}

module.exports = { initializeWebview };
