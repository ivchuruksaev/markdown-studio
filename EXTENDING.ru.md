# Как расширять Petya Markdown Studio

Petya Markdown Studio специально сделан компактным и почти без зависимостей. Небольшую личную команду можно добавить в один файл, а крупную функцию — аккуратно провести через расширение VS Code, webview и Markdown-рендерер без внедрения тяжёлого фреймворка.

Ниже описано, куда добавлять разные возможности, как данные проходят через редактор и какие проверки сохраняют Markdown переносимым. Английская версия находится в [EXTENDING.md](EXTENDING.md).

## Локальный запуск

Понадобятся Node.js 20 или новее и VS Code 1.90 или новее.

```bash
git clone https://github.com/ivchuruksaev/petya-markdown-studio.git
cd petya-markdown-studio
npm run check
npm test
```

Откройте репозиторий в VS Code, нажмите `F5`, в новом окне Extension Development Host откройте `examples/welcome.md` и выполните **Markdown Studio: Open Visual Editor**. Для запуска не нужны сборка и runtime-зависимости.

## Выберите точку расширения

| Что нужно добавить | С чего начать | Что обычно меняется ещё |
| --- | --- | --- |
| Команда, сочетание клавиш или пункт меню | `package.json` и `activate()` в `src/extension.js` | Тесты или документация |
| Кнопка форматирования | Разметка toolbar в `getWebviewHtml()` | `formatSource()` и `formatVisual()` в `media/editor.js` |
| Новый Markdown-синтаксис | `media/markdown.js` | Сериализация в `media/editor.js` и тесты парсера |
| Правило редактирования Visual-блока | `media/block-editing.js` | Source mapping в `media/markdown.js` и сериализация в `media/editor.js` |
| Логика ссылок проекта | `src/project-links.js` | `pickProjectLink()` и тесты ссылок |
| Операция над таблицей | `media/table-tools.js` | Toolbar таблицы и `tests/table-tools.test.js` |
| Структурная операция Outline | `src/section-reorder.js` | Интерфейс Outline, команды и тесты перестановки |
| Новый вариант Share/экспорта | `petyaMarkdown.share` в `src/extension.js` | URL-функции в `src/share.js` и тесты Share |
| Правило Editorial Review | `analyzeDocument()` в `src/document-intelligence.js` | `tests/document-intelligence.test.js` |
| Проверка с доступом к файлам | `DocumentReviewService.analyze()` в `src/document-review.js` | Тесты диагностик или ручная проверка URI |
| Шаблон документа | `templateContents()` и `createDocument()` в `src/extension.js` | README или скриншот, если это публичная функция |
| Панель Activity Bar | `contributes.views` в `package.json` | `TreeDataProvider`, зарегистрированный в `activate()` |
| Пользовательская настройка | `contributes.configuration` в `package.json` | Вызов `workspace.getConfiguration()` |
| Поведение истории версий | `src/version-history.js` | Миграция хранилища, тесты восстановления и настройки |
| Операция из webview | Отправка сообщения в `media/editor.js` | `handleWebviewMessage()` в `src/extension.js` |
| Страница проекта | `docs/` | Проверка на широком и узком экране |

## Как связан редактор

Единственный источник истины — `TextDocument` из VS Code. Режимы Code, Split и Visual не создают независимые копии документа.

```text
Описания функций в package.json
              ↓
src/extension.js  ←→  VS Code TextDocument / workspace.fs
              ↕                    ↓
    сообщения webview       локальная история версий
              ↕
media/editor.js  ←→  media/markdown.js
 Code / Split / Visual     рендеринг + экспорт
```

Основные файлы:

- `package.json` — команды, меню, горячие клавиши, панели, регистрация редактора и настройки.
- `src/extension.js` — API VS Code, панели проекта и структуры, жизненный цикл Visual Editor, работа с файлами, сообщения webview, шаблоны и экспорт.
- `media/editor.js` — состояние Code/Split/Visual в браузерной части, форматирование, преобразование Visual обратно в Markdown и работа с изображениями.
- `media/markdown.js` — безопасный разбор Markdown, рендеринг и создание переносимого HTML.
- `src/document-intelligence.js` — чистый синхронный анализ текста, который легко тестировать.
- `src/document-review.js` — диагностики VS Code и асинхронные проверки, например существование локальных ссылок.
- `src/version-history.js` — локальные снимки, именованные контрольные точки, сравнение и защищённое восстановление.
- `src/text-edit.js` — вычисление минимального `WorkspaceEdit` для замены документа.
- `src/project-links.js` — переносимые относительные ссылки и переходы к заголовкам.
- `src/section-reorder.js` — чистый разбор и перестановка разделов с сохранением исходника.
- `src/share.js` — чистый разбор GitHub remote и построение ссылки на файл репозитория.
- `media/block-editing.js` — безопасные Visual-блоки, диапазоны исходника и сохранение EOL.
- `media/table-tools.js` — неизменяемая модель таблицы и сериализация в Markdown.
- `media/editor.css` — интерфейс редактора, оформление документа, адаптивность и стили печати.
- `tests/` — Node-тесты парсинга, сериализации, ревью и истории.
- `docs/` — сайт GitHub Pages без внешних зависимостей.

## Рецепт: новая команда VS Code

Сначала объявите команду в `contributes.commands` файла `package.json`:

```json
{
  "command": "petyaMarkdown.insertCallout",
  "title": "Insert Callout",
  "category": "Petya Markdown"
}
```

Затем зарегистрируйте обработчик внутри `activate()` в `src/extension.js`:

```js
command('petyaMarkdown.insertCallout', () => {
  return insertSnippet('> [!NOTE]\n> ${1:Текст заметки.}');
});
```

Если действие должно появиться в заголовке редактора или меню панели, добавьте запись в `contributes.menus`. Горячую клавишу добавляйте только для частого действия и ограничивайте условием, например `editorLangId == markdown`.

Сохраняйте команды в пространстве имён `petyaMarkdown.`, добавляйте все disposable-объекты в `context.subscriptions`, а перед удалением или трудным для отмены действием всегда просите подтверждение.

## Рецепт: новая кнопка форматирования

Кнопки создаются в `getWebviewHtml()` файла `src/extension.js` и находятся по атрибуту `data-action`:

```html
<button type="button" data-action="highlight" title="Highlight">H̲</button>
```

Действие надо реализовать в двух местах `media/editor.js`:

1. Добавить вариант `highlight` в `formatSource()`, который вставляет корректный и читаемый Markdown.
2. Добавить такой же вариант в `formatVisual()`, меняющий редактируемый документ.
3. Если появляется новый HTML-элемент или атрибут, обновить преобразование Visual → Markdown в этом же файле.
4. Если меняется внешний вид результата, обновить `media/markdown.js` и соответствующие стили.

Проверьте вставку в Code, предпросмотр в Split и редактирование в Visual. Главное свойство — семантический круговой переход:

```text
Markdown → Visual HTML → изменение → Markdown → Visual HTML
```

Пробелы могут немного измениться, но заголовки, ссылки, списки, таблицы, формулы и другой смысл документа должны сохраниться.

## Рецепт: новый Markdown-синтаксис

Разбор и безопасный рендеринг находятся в `media/markdown.js`. Добавляйте конструкцию в существующий этап обработки блоков или inline-элементов, а не применяйте регулярное выражение к уже готовому HTML.

Порядок работы:

1. Определите, является конструкция блочной или строчной, и добавьте её в подходящий этап парсинга.
2. Экранируйте весь текст и все атрибуты, пришедшие из документа.
3. Блокируйте активные схемы URL вроде `javascript:`, сохраняя безопасные относительные адреса.
4. Добавьте точечные сценарии в `tests/markdown.test.js`: корректный пример, повреждённую запись и попытку инъекции.
5. Если конструкцию можно менять в Visual, реализуйте обратное преобразование в `media/editor.js`.
6. Проверьте не только preview, но и экспортированный HTML.

Предпочитайте переносимый Markdown с понятным отображением без расширения. Новая функция не должна делать документ бесполезным в другом редакторе.

## Рецепт: новое правило Editorial Review

Правила, которым нужен только текст, размещаются в `analyzeDocument()` файла `src/document-intelligence.js`. Используйте локальную функцию добавления замечания:

```js
addIssue(
  'term.discouraged',
  'info',
  lineIndex,
  'Можно выбрать более ясный термин',
  'Здесь объясните рекомендуемую замену.'
);
```

Задайте стабильный `code` с пространством имён, уровень `error`, `warning` или `info` и номер строки с нуля. Итоговый writing score автоматически применит текущий вес уровня. Добавьте положительные и отрицательные сценарии в `tests/document-intelligence.test.js`.

Проверки, которым нужны файловая система или API VS Code, размещаются в `DocumentReviewService.analyze()` файла `src/document-review.js`. Проверка битых ссылок — готовый образец. Используйте `vscode.workspace.fs` и `vscode.Uri`, чтобы функция работала в remote- и virtual-workspace.

Если порог должен настраиваться каждым пользователем, объявите setting и передайте его значение в `analyzeDocument()`, а не фиксируйте число в коде.

## Рецепт: новый шаблон документа

Шаблоны находятся в `templateContents()` файла `src/extension.js`. Добавьте содержимое со стабильным ключом, затем соответствующий вариант в `showQuickPick()` внутри `createDocument()`:

```js
proposal: `# Предложение\n\n## Проблема\n\n## Решение\n`
```

```js
{ label: 'Proposal', value: 'proposal', description: 'Problem, options and decision' }
```

Используйте обычный Markdown, явно обозначайте места для заполнения и делайте созданный файл полезным даже вне Petya Markdown Studio.

## Рецепт: новая настройка

Объявите setting в `contributes.configuration.properties` файла `package.json`: укажите тип, значение по умолчанию, описание и разумные границы. Получайте настройку там, где она применяется:

```js
const configuration = vscode.workspace.getConfiguration('petyaMarkdown', document.uri);
const enabled = configuration.get('myFeature.enabled', true);
```

Передача `document.uri` учитывает настройки языка, папки workspace и конкретного ресурса. Для обычных пользовательских предпочтений не используйте скрытые переменные окружения.

## Рецепт: новая панель Activity Bar

Добавьте ID в `contributes.views.petyaMarkdown` файла `package.json`, создайте небольшой `TreeDataProvider` и зарегистрируйте его в `activate()`:

```js
context.subscriptions.push(
  vscode.window.registerTreeDataProvider('petyaMarkdown.references', referencesProvider)
);
```

Через `TreeItem.contextValue` подключайте команды для конкретного типа элемента, а через `EventEmitter` обновляйте панель только при изменении данных. Панель, следующая за активным Markdown-файлом, должна использовать уже имеющиеся подписки на активный редактор и изменения документа, а не создавать дублирующие watcher-ы.

## Рецепт: операция из webview

Браузерная часть не может напрямую вызывать Node или VS Code API. Из `media/editor.js` отправьте небольшое явное сообщение:

```js
vscode.postMessage({ type: 'insertReference', id });
```

Обработайте его в `switch` функции `handleWebviewMessage()` в `src/extension.js`. Проверяйте каждое поле до чтения или записи файлов и явно задайте поведение для `readOnly`. Если интерфейсу нужен результат, верните его через `webview.postMessage()`.

Не ослабляйте Content Security Policy в `getWebviewHtml()`. Подключайте только локальные скрипты, создавайте адреса ресурсов через `webview.asWebviewUri()` и не храните секреты в состоянии или сообщениях webview.

## Рецепт: расширение истории версий

`VersionHistoryService` сохраняет данные каждого документа внутри `context.globalStorageUri/history-v1/`. История намеренно отделена от Git: она защищает отдельный черновик, а Git координирует изменения проекта.

При изменении формата данных:

- увеличьте версию индекса или добавьте обратно совместимую миграцию;
- считайте отсутствующий или повреждённый индекс восстанавливаемым состоянием;
- сохраняйте именованные checkpoint-ы, пока пользователь явно их не удалит;
- записывайте через `vscode.workspace.fs`, а документ идентифицируйте по URI;
- оставляйте восстановление защищённым подтверждением и `WorkspaceEdit`;
- не храните ключи доступа и посторонние копии документов.

Проверьте ограничение числа версий, дедупликацию и восстановление. Ошибка миграции не должна повреждать исходный Markdown.

## Личный форк и опциональные функции

Для персональной модификации создайте ветку и держите каждую функцию в отдельном понятном коммите:

```bash
git switch -c my/reading-workflow
# измените package.json и соответствующие исходники
npm run check
npm test
npm run package
```

Установите получившийся `.vsix` командой **Extensions: Install from VSIX…**. Если публикуете форк, измените как минимум `name`, `displayName`, `publisher`, ссылки на репозиторий и пространство имён команд, чтобы не конфликтовать с исходным расширением.

Хорошие первые доработки: правило редакционного стиля команды, корпоративный шаблон, панель источников, свои стили экспорта, блок диаграммы или команда для стандартного front matter вашей организации.

## Когда функция готова

Перед публикацией:

- Выполните `npm run check`, `npm test`, а при изменении упаковки — `npm run package`.
- Откройте `examples/welcome.md` в Extension Development Host.
- Проверьте Code, Split и Visual, сохраните и заново откройте документ.
- Для изменённого синтаксиса проверьте переход Visual → Code → Visual.
- Для интерфейса проверьте светлую и тёмную тему, клавиатуру и узкую колонку редактора.
- Сохраняйте экранирование исходного HTML, очистку URL и текущую Content Security Policy.
- Используйте `vscode.workspace.fs` и `vscode.Uri`, не предполагая наличие локального пути.
- Не добавляйте сетевые запросы и загрузку документов без явного назначения и согласия пользователя.
- Обновляйте README, это руководство и `CHANGELOG.md`, когда меняется публичное поведение.

Правила оформления изменений и checklist для pull request находятся в [CONTRIBUTING.md](CONTRIBUTING.md). О проблемах безопасности сообщайте по инструкции из [SECURITY.md](SECURITY.md).
