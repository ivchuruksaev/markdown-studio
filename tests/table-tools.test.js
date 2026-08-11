'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const tables = require('../media/table-tools');

test('creates a requested table size and Markdown divider', () => {
  const model = tables.createTableModel(3, 4);
  assert.equal(model.headers.length, 4);
  assert.equal(model.rows.length, 3);
  assert.match(tables.toMarkdown(model), /^\| Column 1 \| Column 2 \| Column 3 \| Column 4 \|\n\| --- \| --- \| --- \| --- \|/);
});

test('adds and removes rows without crossing the minimum', () => {
  const original = tables.createTableModel(1, 2);
  const added = tables.addRow(original, 0);
  assert.equal(added.rows.length, 2);
  assert.equal(original.rows.length, 1);
  assert.equal(tables.removeRow(added, 0).rows.length, 1);
  assert.equal(tables.removeRow(original, 0).rows.length, 1);
});

test('adds and removes columns while keeping rows rectangular', () => {
  const original = tables.createTableModel(2, 1);
  const added = tables.addColumn(original, 0);
  assert.equal(added.headers.length, 2);
  assert.ok(added.rows.every((row) => row.length === 2));
  assert.equal(tables.removeColumn(added, 0).headers.length, 1);
  assert.equal(tables.removeColumn(original, 0).headers.length, 1);
});

test('serializes alignment and escaped cell pipes', () => {
  let model = tables.createTableModel(1, 2);
  model.rows[0] = ['A | B', '42'];
  model = tables.alignColumn(model, 0, 'center');
  model = tables.alignColumn(model, 1, 'right');
  const source = tables.toMarkdown(model);

  assert.match(source, /\| :---: \| ---: \|/);
  assert.match(source, /\| A \\\| B \| 42 \|/);
});
