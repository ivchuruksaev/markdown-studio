# Extending Petya Markdown Studio

Petya Markdown Studio is intentionally small and dependency-light. You can add a personal command in one file, or grow a feature across the VS Code extension host, webview and Markdown renderer without introducing a framework.

This guide explains where each kind of feature belongs, how data moves through the editor and which checks keep Markdown portable. For the Russian version, see [EXTENDING.ru.md](EXTENDING.ru.md).

## Start locally

You need Node.js 20 or newer and VS Code 1.90 or newer.

```bash
git clone https://github.com/ivchuruksaev/petya-markdown-studio.git
cd petya-markdown-studio
npm run check
npm test
```

Open the repository in VS Code, press `F5`, open `examples/welcome.md` in the Extension Development Host and run **Markdown Studio: Open Visual Editor**. There is no runtime install or build step.

## Choose the extension point

| What you want to add | Start here | Usually also change |
| --- | --- | --- |
| Command, shortcut or menu action | `package.json` and `activate()` in `src/extension.js` | Tests or documentation |
| Formatting toolbar action | Toolbar markup in `getWebviewHtml()` | `formatSource()` and `formatVisual()` in `media/editor.js` |
| Markdown syntax | `media/markdown.js` | Visual serializer in `media/editor.js` and parser tests |
| Visual block editing rule | `media/block-editing.js` | Source mapping in `media/markdown.js` and serializer in `media/editor.js` |
| Project link behavior | `src/project-links.js` | `pickProjectLink()` and link tests |
| Table operation | `media/table-tools.js` | Table toolbar wiring and `tests/table-tools.test.js` |
| Outline structural action | `src/section-reorder.js` | Outline UI, command contributions and reorder tests |
| Share/export destination | `petyaMarkdown.share` in `src/extension.js` | URL helpers in `src/share.js` and Share tests |
| Editorial rule | `analyzeDocument()` in `src/document-intelligence.js` | `tests/document-intelligence.test.js` |
| File-aware review rule | `DocumentReviewService.analyze()` in `src/document-review.js` | Diagnostics tests or manual URI checks |
| Document template | `templateContents()` and `createDocument()` in `src/extension.js` | README or screenshot if user-facing |
| Activity Bar view | `package.json` view contributions | A `TreeDataProvider` registered in `activate()` |
| User setting | `contributes.configuration` in `package.json` | A `workspace.getConfiguration()` call |
| Version-history behavior | `src/version-history.js` | Storage migration, restore tests and settings |
| Webview-to-extension operation | `media/editor.js` message sender | `handleWebviewMessage()` in `src/extension.js` |
| Product page | `docs/` | Test desktop and narrow viewports |

## How the editor is connected

The VS Code `TextDocument` is the source of truth. Code, Split and Visual modes never maintain separate document copies.

```text
package.json contributions
          ↓
src/extension.js  ←→  VS Code TextDocument / workspace.fs
          ↕                    ↓
 webview messages       local version history
          ↕
media/editor.js  ←→  media/markdown.js
 Code / Split / Visual     render + export
```

The main files are:

- `package.json` — commands, menus, shortcuts, views, editor registration and settings.
- `src/extension.js` — VS Code APIs, project and outline views, custom editor lifecycle, file operations, webview messages, templates and export.
- `media/editor.js` — browser-side Code/Split/Visual state, formatting, visual-to-Markdown serialization and image interaction.
- `media/markdown.js` — safe Markdown parsing, rendering and portable HTML generation.
- `src/document-intelligence.js` — pure, synchronous editorial analysis that is easy to unit test.
- `src/document-review.js` — VS Code diagnostics and asynchronous checks such as local-link existence.
- `src/version-history.js` — local snapshots, checkpoints, comparisons and guarded restore.
- `src/text-edit.js` — smallest possible `WorkspaceEdit` calculation shared by document replacements.
- `src/project-links.js` — portable relative links and heading-target construction.
- `src/section-reorder.js` — pure source-preserving section parsing and movement.
- `src/share.js` — pure GitHub remote parsing and repository file-link construction.
- `media/block-editing.js` — safe Visual block classification, source ranges and EOL preservation.
- `media/table-tools.js` — immutable table models and Markdown serialization.
- `media/editor.css` — editor layout, document styling, responsive behavior and print styles.
- `tests/` — Node test suites for parsing, serialization, review and history helpers.
- `docs/` — the dependency-free GitHub Pages site.

## Recipe: add a VS Code command

First declare the command in `contributes.commands` in `package.json`:

```json
{
  "command": "petyaMarkdown.insertCallout",
  "title": "Insert Callout",
  "category": "Petya Markdown"
}
```

Then register its handler inside `activate()` in `src/extension.js`:

```js
command('petyaMarkdown.insertCallout', () => {
  return insertSnippet('> [!NOTE]\n> ${1:Write the note here.}');
});
```

Add an entry under `contributes.menus` if it belongs in an editor title or view menu. Add `contributes.keybindings` only when the shortcut is memorable and unlikely to collide with VS Code. Use a narrow `when` clause such as `editorLangId == markdown`.

Keep command IDs under the `petyaMarkdown.` namespace, register disposables through `context.subscriptions`, and ask for confirmation before destructive or difficult-to-reverse operations.

## Recipe: add a toolbar formatting action

Toolbar buttons are rendered by `getWebviewHtml()` in `src/extension.js` and discovered through their `data-action` attribute:

```html
<button type="button" data-action="highlight" title="Highlight">H̲</button>
```

Implement the action twice in `media/editor.js`:

1. Add a `highlight` case to `formatSource()` that inserts valid, readable Markdown.
2. Add a matching case to `formatVisual()` that changes the editable document.
3. If the action creates a new HTML element or attribute, update the visual-to-Markdown serializer in the same file.
4. If it changes rendered output, update `media/markdown.js` and the relevant CSS.

Test all three paths: Code insertion, Split preview and Visual editing. The important invariant is a semantic round trip:

```text
Markdown → Visual HTML → edit → Markdown → Visual HTML
```

The exact whitespace may change, but headings, links, lists, tables, math and other document meaning must survive.

## Recipe: support new Markdown syntax

Parsing and safe rendering live in `media/markdown.js`. Follow the existing block/inline parsing stages instead of applying a final regular expression to already-rendered HTML.

For a new syntax:

1. Decide whether it is a block or inline construct and add it to the matching parsing stage.
2. Escape all text and attribute values that came from the document.
3. Reject active URL schemes such as `javascript:` and preserve safe relative URLs.
4. Add focused cases to `tests/markdown.test.js`, including malformed input and an injection attempt.
5. If Visual mode can edit it, implement the reverse conversion in `media/editor.js`.
6. Verify exported HTML as well as the editor preview.

Prefer a portable Markdown representation with a readable source fallback. A feature should not make the document unusable when the extension is absent.

## Recipe: add an Editorial Review rule

Rules that depend only on text belong in `analyzeDocument()` in `src/document-intelligence.js`. Add an issue through the local helper:

```js
addIssue(
  'term.discouraged',
  'info',
  lineIndex,
  'Consider a clearer term',
  'Explain the replacement here.'
);
```

Use a stable, namespaced `code`, one of `error`, `warning` or `info`, and a zero-based line number. The returned writing score automatically applies the current severity weights. Add positive and negative cases to `tests/document-intelligence.test.js`.

Checks that require the file system or VS Code APIs belong in `DocumentReviewService.analyze()` in `src/document-review.js`. The broken-link rule is the reference implementation. Use `vscode.workspace.fs` and `vscode.Uri` so the check continues to work in remote and virtual workspaces.

If the threshold should be personal, declare a setting and pass its value into `analyzeDocument()` instead of hard-coding it.

## Recipe: add a document template

Templates live in `templateContents()` in `src/extension.js`. Add the content under a stable key, then add a matching item to the `showQuickPick()` list in `createDocument()`:

```js
proposal: `# Proposal\n\n## Problem\n\n## Decision\n`
```

```js
{ label: 'Proposal', value: 'proposal', description: 'Problem, options and decision' }
```

Use plain Markdown, keep placeholders obvious and make the generated file useful outside Petya Markdown Studio.

## Recipe: add a setting

Declare the setting under `contributes.configuration.properties` in `package.json` with a type, default, description and sensible bounds. Read it at the point of use:

```js
const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
const enabled = configuration.get('myFeature.enabled', true);
```

Passing `document.uri` respects language, workspace-folder and resource-scoped settings. Avoid hidden environment variables for ordinary user preferences.

## Recipe: add an Activity Bar view

Add the view ID under `contributes.views.petyaMarkdown` in `package.json`, create a small `TreeDataProvider`, and register it in `activate()`:

```js
context.subscriptions.push(
  vscode.window.registerTreeDataProvider('petyaMarkdown.references', referencesProvider)
);
```

Use `TreeItem.contextValue` to expose item-specific menu commands and `EventEmitter` to refresh only when underlying state changes. Views that follow the current Markdown file should update from the existing active-editor and document-change listeners rather than adding duplicate watchers.

## Recipe: add a webview operation

Browser-side code cannot call Node or VS Code APIs directly. Send a small, explicit message from `media/editor.js`:

```js
vscode.postMessage({ type: 'insertReference', id });
```

Handle it in the `switch` inside `handleWebviewMessage()` in `src/extension.js`. Validate every field before reading or writing anything and make `readOnly` behavior explicit. Send a response with `webview.postMessage()` if the UI needs a result.

Do not weaken the Content Security Policy in `getWebviewHtml()`. Keep scripts local, obtain asset URLs with `webview.asWebviewUri()`, and never put secrets into webview state or messages.

## Recipe: extend version history

`VersionHistoryService` writes per-document data below `context.globalStorageUri/history-v1/`. It intentionally stays separate from Git: history protects an individual draft; Git coordinates project changes.

When changing stored metadata:

- increment the index version or provide a backward-compatible migration;
- treat a missing or damaged index as recoverable;
- retain named checkpoints unless the user explicitly removes them;
- write through `vscode.workspace.fs` and use document URIs as identities;
- keep restore guarded by a confirmation and a VS Code workspace edit;
- never store credentials or unrelated document copies.

Test retention, deduplication and restore behavior. A failed migration must not damage the Markdown source.

## Personal forks and optional features

For a private customization, create a branch and keep each feature in a focused commit:

```bash
git switch -c my/reading-workflow
# edit package.json and the matching source files
npm run check
npm test
npm run package
```

Install the generated `.vsix` with **Extensions: Install from VSIX…**. If you publish a fork, change at least `name`, `displayName`, `publisher`, repository URLs and command namespaces to avoid collisions with the original extension.

Good first customizations include a house-style review rule, a team document template, a reference panel, custom export CSS, a diagram block or a command that inserts your organization’s standard front matter.

## Definition of done

Before sharing a feature:

- Run `npm run check`, `npm test` and, for packaging changes, `npm run package`.
- Open `examples/welcome.md` in an Extension Development Host.
- Exercise Code, Split and Visual modes and save/reopen the document.
- Verify a Visual → Code → Visual round trip for edited syntax.
- Test light/dark themes, keyboard use and a narrow editor column for UI changes.
- Keep raw document HTML escaped, URLs sanitized and the Content Security Policy intact.
- Use `vscode.workspace.fs` and `vscode.Uri` instead of assuming a local file path.
- Avoid network requests and document uploads unless the feature clearly discloses and requires them.
- Update README, this guide and `CHANGELOG.md` when public behavior changes.

For contribution conventions and the pull-request checklist, continue with [CONTRIBUTING.md](CONTRIBUTING.md). Security-sensitive findings should follow [SECURITY.md](SECURITY.md).
