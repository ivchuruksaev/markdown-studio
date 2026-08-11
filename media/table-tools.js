(function tableToolsModule(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PetyaTableTools = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createTableToolsApi() {
  'use strict';

  function integer(value, fallback, minimum, maximum) {
    const number = Math.trunc(Number(value));
    return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
  }

  function createTableModel(dataRows, columns) {
    const rowCount = integer(dataRows, 2, 1, 50);
    const columnCount = integer(columns, 2, 1, 12);
    return {
      headers: Array.from({ length: columnCount }, (_, index) => `Column ${index + 1}`),
      rows: Array.from({ length: rowCount }, () => Array(columnCount).fill('')),
      alignments: Array(columnCount).fill('')
    };
  }

  function cloneModel(model) {
    return {
      headers: [...model.headers],
      rows: model.rows.map((row) => [...row]),
      alignments: [...model.alignments]
    };
  }

  function addRow(model, afterIndex) {
    const next = cloneModel(model);
    const index = integer(afterIndex, next.rows.length - 1, -1, next.rows.length - 1) + 1;
    next.rows.splice(index, 0, Array(next.headers.length).fill(''));
    return next;
  }

  function removeRow(model, index) {
    if (model.rows.length <= 1) return cloneModel(model);
    const next = cloneModel(model);
    next.rows.splice(integer(index, next.rows.length - 1, 0, next.rows.length - 1), 1);
    return next;
  }

  function addColumn(model, afterIndex) {
    const next = cloneModel(model);
    const index = integer(afterIndex, next.headers.length - 1, -1, next.headers.length - 1) + 1;
    next.headers.splice(index, 0, `Column ${next.headers.length + 1}`);
    next.alignments.splice(index, 0, '');
    next.rows.forEach((row) => row.splice(index, 0, ''));
    return next;
  }

  function removeColumn(model, index) {
    if (model.headers.length <= 1) return cloneModel(model);
    const next = cloneModel(model);
    const safeIndex = integer(index, next.headers.length - 1, 0, next.headers.length - 1);
    next.headers.splice(safeIndex, 1);
    next.alignments.splice(safeIndex, 1);
    next.rows.forEach((row) => row.splice(safeIndex, 1));
    return next;
  }

  function alignColumn(model, index, alignment) {
    const next = cloneModel(model);
    const safeIndex = integer(index, 0, 0, next.headers.length - 1);
    next.alignments[safeIndex] = ['left', 'center', 'right'].includes(alignment) ? alignment : '';
    return next;
  }

  function escapeCell(value) {
    return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  }

  function alignmentMarker(alignment) {
    if (alignment === 'center') return ':---:';
    if (alignment === 'right') return '---:';
    if (alignment === 'left') return ':---';
    return '---';
  }

  function toMarkdown(model) {
    const rows = [
      model.headers,
      model.alignments.map(alignmentMarker),
      ...model.rows
    ];
    return rows.map((row) => `| ${row.map(escapeCell).join(' | ')} |`).join('\n');
  }

  return { addColumn, addRow, alignColumn, createTableModel, removeColumn, removeRow, toMarkdown };
});
