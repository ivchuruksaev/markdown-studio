# Changelog

## 0.3.2 — 2026-12-05

- Updated the product name to Markdown Studio across VS Code, documentation, and GitHub.
- Preserved the extension ID, command IDs, settings, and local history so existing installations can upgrade.

## 0.3.1 — 2026-08-12

- Replaced the nested application chrome with a compact VS Code-native document toolbar.
- Removed the duplicate in-editor Outline, Save controls and status bar; the extension now relies on the corresponding native VS Code surfaces.
- Rebuilt **Share** as a native Quick Pick with portable HTML export, a reliable browser PDF workflow and GitHub link/publish actions.

## 0.3.0 — 2026-08-11

- Fixed an intermittent empty editor caused by the webview `ready` message arriving before its listener was installed.
- Added block-scoped Visual editing so a paragraph or table update leaves surrounding Markdown byte-for-byte intact.
- Protected complex Visual blocks and added a direct **Edit in Code** action instead of risking a lossy full-document rewrite.
- Added a project link picker for documents and exact headings, including duplicate heading support and portable relative paths.
- Added a table size picker, Tab navigation, row and column operations, and per-column alignment controls.
- Added drag-and-drop and keyboard/button section reordering in Outline, moving nested subsections in one undoable edit.
- Added focused tests for CRLF, comments, duplicate headings, missing final newlines, project paths and table serialization.

## 0.2.0 — 2026-08-10

- Added automatic local snapshots and named document checkpoints.
- Added read-only snapshot viewing, native VS Code diff and guarded restore with a safety checkpoint.
- Added an Editorial Review view with a live writing score and Problems diagnostics.
- Added checks for heading structure, TODO markers, open tasks, prose length, repeated words, image alternative text and broken local links.
- Added review and history controls to the visual editor, editor title and Activity Bar.

## 0.1.0 — 2026-08-10

- Added Code, Split and Visual document modes.
- Added live preview with two-way task updates and source navigation.
- Added a Markdown project explorer and document outline.
- Added formatting controls, tables, task lists, footnotes, alerts and a table of contents.
- Added offline KaTeX rendering for inline and display mathematics.
- Added image paste/drop with automatic asset management.
- Added portable HTML export and print/PDF workflow.
- Added document templates, project search, rename and Trash-based deletion.
