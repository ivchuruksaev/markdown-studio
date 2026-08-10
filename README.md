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
- **An actual document project.** A dedicated Activity Bar view provides files, folders, assets, templates, rename, Trash-based delete and full-project search.
- **Offline mathematics.** Bundled KaTeX renders `$inline$` and `$$ display $$` equations without a network request.
- **Useful Markdown, not a toy subset.** Tables, task lists, footnotes, fenced code, front matter, GitHub alerts, links, images and `[TOC]` are supported.
- **Paste images and keep writing.** Clipboard and dropped images are stored in `assets/`; the relative Markdown link is inserted automatically.
- **Publishable output.** Export a portable HTML document with embedded KaTeX fonts, or use the print view to save a PDF.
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
| Insert a table | Toolbar `▦` · `⌘⌥T` / `Ctrl+Alt+T` in source |
| Insert an equation | Toolbar `∑` · `Markdown Studio: Insert Math Equation` |
| Export portable HTML | `Markdown Studio: Export as HTML` |
| Print or save PDF | Toolbar `⎙` · `Markdown Studio: Print / Save as PDF` |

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

## Architecture

The extension deliberately uses a small, dependency-light architecture:

- `src/extension.js` — VS Code commands, project/outline providers, custom editor, file synchronization and export.
- `media/markdown.js` — shared, XSS-safe Markdown renderer used by the webview and exporter.
- `media/editor.js` — Code/Split/Visual client, Markdown serialization, formatting and image handling.
- `media/katex/` — offline KaTeX runtime and fonts under its MIT license.
- `docs/` — dependency-free GitHub Pages product site.

Raw HTML is escaped, active URL schemes are blocked and pasted images are validated and capped at 12 MB.

## Русский быстрый старт

Petya Markdown Studio превращает VS Code в удобную среду для больших Markdown-документов: слева можно работать с исходником, справа видеть результат, а в режиме **Visual** — редактировать уже оформленный документ.

1. Скачайте `.vsix` из [последнего релиза](https://github.com/ivchuruksaev/petya-markdown-studio/releases/latest).
2. В VS Code выберите **Extensions: Install from VSIX…**.
3. Откройте `.md`-файл и выполните **Markdown Studio: Open Visual Editor**.

Файлы не отправляются во внешние сервисы. Для совместной работы можно использовать VS Code Live Share и обычный Git workflow.

## Contributing and security

Feature ideas and focused pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

Petya Markdown Studio is released under the [MIT License](LICENSE). Bundled KaTeX retains its own MIT notice in [`media/katex/LICENSE`](media/katex/LICENSE).
