# Contributing to Petya Markdown Studio

Thanks for helping build a calmer Markdown workspace for VS Code.

## Local development

1. Install Node.js 20 or newer and VS Code 1.90 or newer.
2. Clone the repository and open it in VS Code.
3. Run `npm run check` and `npm test`.
4. Press `F5` to launch an Extension Development Host.
5. Open `examples/welcome.md`, then run **Markdown Studio: Open Visual Editor**.

The extension intentionally has no runtime npm dependencies. KaTeX assets are vendored under `media/katex` so editing remains local and works offline.

## Pull requests

- Keep changes focused and explain the authoring problem they solve.
- Preserve Markdown round trips: Visual → Code → Visual should not silently lose document meaning.
- Add parser tests for syntax changes and manually check Code, Split, and Visual modes for UI changes.
- Run `npm run package` before requesting review when packaging behavior changes.

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
