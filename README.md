<p align="center">
  <img src="docs/assets/repository-hero.png" alt="Petya Markdown Studio — Code, Split and Visual Markdown editing inside VS Code" width="100%">
</p>

<p align="center">
  <a href="https://github.com/ivchuruksaev/petya-markdown-studio/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ivchuruksaev/petya-markdown-studio/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/ivchuruksaev/petya-markdown-studio/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ivchuruksaev/petya-markdown-studio?color=526ee8"></a>
  <a href="https://ivchuruksaev.github.io/petya-markdown-studio/"><img alt="GitHub Pages" src="https://img.shields.io/badge/live-product_page-111827?logo=github"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-2f855a"></a>
</p>

<p align="center">
  An Overleaf-like writing workspace for Markdown: project files, source, live preview,<br>
  visual editing, offline math and portable export — all inside Visual Studio Code.
</p>

<p align="center">
  <a href="https://github.com/ivchuruksaev/petya-markdown-studio/releases/latest"><strong>Download the latest VSIX</strong></a>
  ·
  <a href="https://ivchuruksaev.github.io/petya-markdown-studio/">Explore the product page</a>
  ·
  <a href="EXTENDING.md">Build your own features</a>
  ·
  <a href="#русский-быстрый-старт">Русский быстрый старт</a>
</p>

## Why Petya Markdown Studio?

Markdown is wonderfully portable, but long documents often force a choice between source-level control and a comfortable writing surface. Petya keeps both. The same VS Code `TextDocument` powers every view, so switching modes never creates a second copy or a hidden cloud document.

| Mode | Best for | What you get |
| --- | --- | --- |
| **Code** | Precise Markdown authoring | Source, line numbers, shortcuts and full syntax control |
| **Split** | Everyday drafting | Source and live preview with synchronized scrolling |
| **Visual** | Flow-focused editing | A styled, editable document that writes back to Markdown |

## Highlights

- **One document, three modes.** Code, Split and Visual stay synchronized through VS Code's native editing model.
- **Feels native to VS Code.** A compact document toolbar leaves navigation, save state, history and review in VS Code's own Activity Bar, title bar and status bar.
- **Source-safe Visual editing.** Each editable block writes back only to its own Markdown range; complex constructs stay protected with a one-click jump to Code.
- **An actual document project.** A dedicated Activity Bar view provides files, folders, assets, templates, rename, Trash-based delete and full-project search.
- **Project-aware links.** `Cmd/Ctrl+K` finds another Markdown file and its exact heading, then builds the correct portable relative link.
- **Table tools that feel familiar.** Choose a table size, move between cells with Tab, add or remove rows and columns, and change column alignment without hand-editing dividers.
- **Outline as a document navigator.** Drag sibling sections or use the arrow controls; headings move together with every nested subsection in one undoable edit.
- **Private document history.** Every save can become a local snapshot. Add named checkpoints, compare any version in VS Code's diff editor and restore safely without touching the Git repository.
- **Editorial review built in.** A writing score and native diagnostics find broken local links, heading jumps, TODO markers, unfinished tasks, missing image descriptions, repeated words and difficult prose.
- **Offline mathematics.** Bundled KaTeX renders `$inline$` and `$$ display $$` equations without a network request.
- **Useful Markdown, not a toy subset.** Tables, task lists, footnotes, fenced code, front matter, GitHub alerts, links, images and `[TOC]` are supported.
- **Paste images and keep writing.** Clipboard and dropped images are stored in `assets/`; the relative Markdown link is inserted automatically.
- **Publishable output.** Export a portable HTML document with embedded KaTeX fonts, or use the print view to save a PDF.
- **One working Share menu.** Export HTML, open a print-ready PDF workflow, or copy/open the document's GitHub link from a native VS Code picker.
- **Long-form ergonomics.** Outline navigation, source-line jumps, synchronized scrolling, focus mode, word count and reading time.
- **Local-first.** Documents never leave your workspace. Git, Auto Save, undo/redo and VS Code Live Share continue to work normally.

## Install

1. Download `petya-markdown-studio-*.vsix` from the [latest release](https://github.com/ivchuruksaev/petya-markdown-studio/releases/latest).
2. In VS Code, run **Extensions: Install from VSIX…**.
3. Open a Markdown document and run **Markdown Studio: Open Visual Editor**.

For development, clone the repository, open it in VS Code and press `F5`. The extension has no runtime install or build step.

```bash
git clone https://github.com/ivchuruksaev/petya-markdown-studio.git
cd petya-markdown-studio
npm test
```

## Everyday workflow

| Action | Command / shortcut |
| --- | --- |
| Open live preview beside source | `Markdown Studio: Open Live Preview` · `⌘⌥P` / `Ctrl+Alt+P` |
| Open visual editor | `Markdown Studio: Open Visual Editor` · `⌘⌥V` / `Ctrl+Alt+V` |
| Return to Markdown source | `Markdown Studio: Open Source Editor` |
| Link another document or heading | `⌘K` / `Ctrl+K` · choose **Project document** |
| Insert and reshape a table | Toolbar `▦` · choose rows/columns · use the floating Table toolbar |
| Reorder a complete section | Drag it in **Outline**, use `↑` / `↓`, or press `Alt+↑` / `Alt+↓` on its outline item |
| Insert an equation | Toolbar `∑` · `Markdown Studio: Insert Math Equation` |
| Create a named checkpoint | `Markdown Studio: Create Named Checkpoint` · `⌘⌥C` / `Ctrl+Alt+C` |
| Review document quality | `Markdown Studio: Open Editorial Review` · `⌘⌥R` / `Ctrl+Alt+R` |
| Compare or restore a version | **Document History** in the Markdown Studio Activity Bar |
| Share or export | **Share** · choose HTML, PDF or GitHub |
| Export portable HTML directly | `Markdown Studio: Export as HTML` |
| Open the PDF workflow directly | `Markdown Studio: Print / Save as PDF` |

Inside the visual editor, use `Cmd/Ctrl+Alt+1` for Code, `+2` for Split and `+3` for Visual. Standard `Cmd/Ctrl+B`, `Cmd/Ctrl+I`, `Cmd/Ctrl+K` and `Cmd/Ctrl+S` shortcuts are supported.

## Supported syntax

```markdown
---
title: A research note
status: Draft
---

# A research note

> [!NOTE]
> Alerts remain readable in source and polished in preview.

The Gaussian integral is $\int e^{-x^2} dx$.

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

- [x] Draft
- [ ] Review
```

Open [`examples/welcome.md`](examples/welcome.md) for a complete showcase.

## Settings

| Setting | Purpose | Default |
| --- | --- | --- |
| `petyaMarkdown.preview.typography` | Smart quotes, dashes and ellipses | `true` |
| `petyaMarkdown.preview.lineBreaks` | Render single paragraph line breaks | `true` |
| `petyaMarkdown.visual.debounce` | Visual-to-source synchronization delay | `220` ms |
| `petyaMarkdown.project.exclude` | Hidden project directories | Git, VS Code and build folders |
| `petyaMarkdown.assets.directory` | Pasted image directory | `assets` |
| `petyaMarkdown.export.includeSourceMap` | Include source-line attributes in HTML | `false` |
| `petyaMarkdown.history.enabled` | Capture private snapshots on save | `true` |
| `petyaMarkdown.history.maxAutoSnapshots` | Automatic versions retained per document | `60` |
| `petyaMarkdown.review.enabled` | Editorial diagnostics and writing score | `true` |
| `petyaMarkdown.review.maxParagraphWords` | Long-paragraph threshold | `110` |
| `petyaMarkdown.review.maxSentenceWords` | Long-sentence threshold | `34` |

## Architecture

The extension deliberately uses a small, dependency-light architecture:

- `src/extension.js` — VS Code commands, project/outline providers, custom editor, file synchronization and export.
- `src/version-history.js` — private snapshots, named checkpoints, comparison and guarded restoration.
- `src/project-links.js` / `src/section-reorder.js` — portable project links and source-preserving structural moves.
- `src/share.js` — GitHub remote parsing and portable file-link construction for the native Share workflow.
- `src/text-edit.js` — minimal VS Code workspace edits for clean undo and synchronization.
- `src/document-intelligence.js` / `src/document-review.js` — testable writing analysis, link validation and VS Code diagnostics.
- `media/markdown.js` — shared, XSS-safe Markdown renderer used by the webview and exporter.
- `media/editor.js` — Code/Split/Visual client, block-scoped editing, formatting and document interactions.
- `media/block-editing.js` / `media/table-tools.js` — exact source-range updates and immutable table operations.
- `media/katex/` — offline KaTeX runtime and fonts under its MIT license.
- `docs/` — dependency-free GitHub Pages product site.

Raw HTML is escaped, active URL schemes are blocked and pasted images are validated and capped at 12 MB.

## Make it yours

Petya Markdown Studio is designed to be extended without a framework or runtime dependency tree. The developer guide maps every extension point and includes working recipes for commands, toolbar actions, Markdown syntax, review rules, templates, settings, Activity Bar views, webview messages and version-history changes.

- [Extending Petya Markdown Studio — English](EXTENDING.md)
- [Как расширять Petya Markdown Studio — русский](EXTENDING.ru.md)

Each recipe includes the files to change, the safety boundaries to keep and the tests to run before installing a personal `.vsix` or opening a pull request.

## Русский быстрый старт

Petya Markdown Studio превращает VS Code в удобную среду для больших Markdown-документов: слева можно работать с исходником, справа видеть результат, а в режиме **Visual** — редактировать уже оформленный документ.

1. Скачайте `.vsix` из [последнего релиза](https://github.com/ivchuruksaev/petya-markdown-studio/releases/latest).
2. В VS Code выберите **Extensions: Install from VSIX…**.
3. Откройте `.md`-файл и выполните **Markdown Studio: Open Visual Editor**.

Файлы не отправляются во внешние сервисы. Панель **Document History** сохраняет локальные версии, позволяет сравнить их через VS Code Diff и безопасно восстановить текст. **Editorial Review** проверяет структуру, ссылки, TODO, задачи и читаемость. Для совместной работы по-прежнему можно использовать VS Code Live Share и обычный Git workflow.

## Contributing and security

Feature ideas and focused pull requests are welcome. Start with the [extension guide](EXTENDING.md) and [CONTRIBUTING.md](CONTRIBUTING.md); report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

Petya Markdown Studio is released under the [MIT License](LICENSE). Bundled KaTeX retains its own MIT notice in [`media/katex/LICENSE`](media/katex/LICENSE).
