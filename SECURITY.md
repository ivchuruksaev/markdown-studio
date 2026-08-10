# Security policy

## Supported versions

Security updates currently target the latest published release.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use [GitHub private vulnerability reporting](https://github.com/ivchuruksaev/petya-markdown-studio/security/advisories/new) and include:

- affected version and platform;
- minimal reproduction steps;
- expected impact;
- any suggested mitigation.

You should receive an acknowledgement within seven days. Please allow time for a fix and coordinated release before public disclosure.

The extension renders local Markdown inside a VS Code webview with a content security policy and does not send document content to a remote service.
