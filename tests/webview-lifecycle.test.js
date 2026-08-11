'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeWebview } = require('../src/webview-lifecycle');

test('subscribes before HTML can synchronously emit the ready handshake', () => {
  let listener;
  let received;
  const webview = {
    onDidReceiveMessage(callback) {
      listener = callback;
      return { dispose() {} };
    },
    set html(value) {
      assert.equal(value, '<html></html>');
      listener({ type: 'ready' });
    }
  };

  const disposable = initializeWebview(webview, '<html></html>', (message) => {
    received = message;
  });

  assert.deepEqual(received, { type: 'ready' });
  assert.equal(typeof disposable.dispose, 'function');
});
