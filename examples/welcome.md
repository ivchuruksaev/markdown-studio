---
title: Petya Markdown Studio
author: Petya Tools
status: Ready
---

# Добро пожаловать в Petya Markdown Studio

> [!NOTE]
> Этот документ демонстрирует возможности редактора. Откройте его командой **Markdown Studio: Open Visual Editor** или запустите live preview сочетанием `⌘⌥P`.

[TOC]

## Один документ — три режима

- **Code** — обычный Markdown с подсветкой и полным контролем.
- **Split** — исходник и синхронный предпросмотр, как в Overleaf.
- **Visual** — редактирование уже оформленного документа.

Изменения во всех режимах попадают в один файл и используют стандартные сохранение, undo/redo и Git из VS Code.

## Формулы

Встроенный KaTeX отображает как строчные формулы $E = mc^2$, так и отдельные уравнения:

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

## Таблицы и задачи

| Возможность | Состояние | Комментарий |
| :--- | :---: | ---: |
| Live preview | ✓ | Мгновенно |
| Visual editor | ✓ | Двусторонняя синхронизация |
| HTML export | ✓ | Автономный файл |

- [x] Создать документ
- [x] Переключиться в Visual
- [ ] Написать что-нибудь прекрасное

## Код

```js
const document = await vscode.workspace.openTextDocument(uri);
await vscode.window.showTextDocument(document);
```

## Ссылки и сноски

Поддерживаются [обычные ссылки](https://code.visualstudio.com), локальные изображения и сноски.[^workflow]

Изображение из буфера обмена можно просто вставить: оно сохранится в `assets/`, а ссылка появится в Markdown автоматически.

[^workflow]: Структура заголовков доступна и внутри редактора, и в панели Markdown Studio.
