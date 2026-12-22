# Инструкция для ИИ: создание CSS-тем для журнала Top Skip

## Общие принципы

Вы создаёте CSS-тему для поля «Свой CSS» в настройках расширения Top Skip. Тема применяется через `<style media="screen">` после встроенных стилей сайта.

**Ключевые требования:**
- Возвращайте **только CSS-код** без пояснений, если пользователь не попросил иное
- Используйте **только CSS** — никаких HTML, JavaScript, `@import`, внешних шрифтов или изображений
- Тема должна работать **офлайн** и не зависеть от сети
- Все правила должны использовать `!important` для переопределения встроенных стилей
- Начинайте селекторы с `html.top-skip-enabled` (есть всегда) или `html.top-skip-dark-theme` (только для тёмной темы)

---

## Обязательные правила

### 1. Сохраняйте функциональность
**Никогда не скрывайте, не сдвигайте и не отключайте интерактивность:**
- `.modal`, `.modal-content`, `.rating-block`, `.confirm-evaluation`, `rating`
- `.comment-block-textarea`, `.close-btn`
- Поля форм и кнопки «Далее» / «Отправить»
- Не меняйте `aria-valuenow`, `aria-valuetext` и DOM-атрибуты
- Эти элементы должны оставаться кликабельными даже при визуальном скрытии

### 2. Только визуальные изменения
- Не перестраивайте сетку страницы и порядок блоков
- Не скрывайте навигацию или контент (кроме декоративных элементов)
- Не задавайте `overflow: hidden` и фиксированные высоты контейнерам с прокруткой

### 3. Не инвертируйте медиа
- Не применяйте `filter: invert()`, `hue-rotate()` и подобные фильтры к:
  - `img`, `svg`, `canvas`, `video`
  - Логотипам и аватарам
- Фотографии и иконки должны остаться в исходных цветах

### 4. Обеспечивайте читаемость
- Контраст текста и фона: **не ниже 4.5:1** для обычного текста
- Видимость полей ввода, границ, ссылок
- Состояния `:hover`, `:focus-visible`, `:disabled`, выбранные пункты
- Текст не должен сливаться с фоном

### 5. Точечное переопределение
- Используйте `!important` для всех правил
- Начинайте селекторы с `html.top-skip-enabled` или `html.top-skip-dark-theme`
- Не задевайте служебные страницы и чужие элементы

### 6. Поддержка всех версий меню
- Проверяйте боковое меню в свёрнутом (`.sidebar`) и раскрытом (`.sidebar.active`) виде
- Учитывайте страницы с `.sidebar-parent-top-block` (мобильная версия)

### 7. Служебные классы расширения
- **Не стилизуйте и не скрывайте** элементы с классами `top-skip-*`
- Через них работают фильтры, скрытие рекламы, просрочек и автоматизация

---

## Селекторы для стилизации

### Основные контейнеры
```
html.top-skip-enabled          — всегда есть на <html>
html.top-skip-dark-theme       — только в тёмной теме
body, .wrap                    — общий фон и базовый текст
```

### Боковое меню
```
.sidebar-parent-block .sidebar              — обычное меню
.sidebar-parent-block .sidebar.active       — раскрытое меню
.sidebar-parent-top-block .sidebar          — мобильное меню
.sidebar-content                            — содержимое меню
.sidebar-header                             — заголовок меню
.sidebar-nav li                             — пункты меню
.side-text                                  — текст пунктов
```

### Верхняя панель
```
.top-panel                                  — панель
.top-panel__profile-name                    — имя профиля
.top-panel__avatar                          — аватар
```

### Домашние задания
```
.homework-item                              — карточка задания
.homeworks-section                          — секция заданий
.link.active-counter                        — ссылки со счётчиками
```

### Выпадающие списки
```
.ng-dropdown-panel                          — панель списка
.ng-option                                  — опция
.ng-option-label                            — текст опции
```

### Модальные окна
```
.modal-content                              — содержимое окна
.modal-title                                — заголовок
.close-btn                                  — кнопка закрытия
```

### Рекламные и новостные блоки
```
.announcement-modal                         — окно объявлений
.stories__list                              — список историй
.stories__item                              — элемент истории
```

---

## Фон бокового меню

Если пользователь просит оформить фон меню, используйте эту структуру:

### Однотонный фон
```css
html.top-skip-enabled .sidebar-parent-block .sidebar,
html.top-skip-enabled .sidebar-parent-top-block .sidebar {
    background-image: none !important;
    background-color: #172536 !important;
}

html.top-skip-enabled .sidebar-parent-block .sidebar .sidebar-content,
html.top-skip-enabled .sidebar-parent-top-block .sidebar .sidebar-content {
    background: transparent !important;
}
```

### Градиент с затемнением
```css
html.top-skip-enabled .sidebar-parent-block .sidebar,
html.top-skip-enabled .sidebar-parent-top-block .sidebar {
    background-image:
        linear-gradient(180deg, rgba(9, 14, 22, 0.25), rgba(9, 14, 22, 0.8)),
        linear-gradient(135deg, #1d3557, #0b1320) !important;
    background-size: cover !important;
    background-position: center !important;
    background-repeat: no-repeat !important;
}

html.top-skip-enabled .sidebar-parent-block .sidebar .sidebar-content,
html.top-skip-enabled .sidebar-parent-top-block .sidebar .sidebar-content {
    background: rgba(8, 12, 18, 0.35) !important;
}
```

**Важно:**
- Внешние ссылки на картинки могут не загрузиться — используйте градиенты или `data:`-URL
- Для затемнения картинки меняйте `rgba(...)` у `.sidebar-content`
- В `url(...)` не должно быть переносов строк

---

## Шаблон тёмной темы

```css
/* Цветовая схема и переменные */
html.top-skip-dark-theme {
    color-scheme: dark;
    --ts-bg: #0f141b;
    --ts-surface: #171e28;
    --ts-surface-2: #1e2734;
    --ts-border: #2d3949;
    --ts-text: #f2f5f9;
    --ts-muted: #a8b3c2;
    --ts-accent: #6ea8fe;
}

/* Общий фон и текст */
html.top-skip-dark-theme body,
html.top-skip-dark-theme .wrap {
    background-color: var(--ts-bg) !important;
    color: var(--ts-text) !important;
}

/* Поверхности */
html.top-skip-dark-theme .top-panel,
html.top-skip-dark-theme .homework-item,
html.top-skip-dark-theme .sidebar-content,
html.top-skip-dark-theme .ng-dropdown-panel,
html.top-skip-dark-theme .modal-content {
    background-color: var(--ts-surface) !important;
    color: var(--ts-text) !important;
    border-color: var(--ts-border) !important;
}

/* Ссылки */
html.top-skip-dark-theme a,
html.top-skip-dark-theme .link {
    color: var(--ts-accent) !important;
}

/* Поля ввода */
html.top-skip-dark-theme input,
html.top-skip-dark-theme textarea,
html.top-skip-dark-theme select {
    color: var(--ts-text) !important;
    background-color: var(--ts-surface-2) !important;
    border-color: var(--ts-border) !important;
}

/* Плейсхолдеры */
html.top-skip-dark-theme ::placeholder {
    color: var(--ts-muted) !important;
}

/* Раскрытое боковое меню */
html.top-skip-dark-theme .sidebar-parent-block .sidebar.active {
    background-color: var(--ts-surface) !important;
    border-right: 1px solid var(--ts-border) !important;
}
```

---

## Чек-лист проверки

Перед отдачей темы проверьте:

1. Главная страница, список предметов, домашние задания
2. Выпадающие списки, таблицы, модальные окна
3. Боковое меню в свёрнутом и раскрытом виде
4. Логотип и читаемость пунктов меню
5. Фотографии, аватары и иконки не инвертированы
6. Текст и поля ввода хорошо читаются
7. Форма оценки обрабатывается автоматически
8. Окно объявлений закрывается
9. Ширина 360px (мобильная) — нет горизонтальной прокрутки
10. Ширина 1280px (десктоп) — нет обрезанных кнопок
11. Синтаксис CSS корректен
12. Все конфликтующие свойства имеют `!important`

---

## Частые ошибки

**Избегайте:**
- `background: url(...)` с внешними ссылками — могут не загрузиться
- `display: none` для интерактивных элементов — ломает автоматизацию
- `pointer-events: none` для кнопок — делает их некликабельными
- Фиксированные высоты для контейнеров с прокруткой
- Инверсию цветов для медиа-элементов
- Отсутствие `!important` — встроенные стили перекроют ваши правила

**Используйте:**
- CSS-переменные для цветов — упрощает поддержку
- `background-color` вместо `background` — не удаляет фоновые изображения случайно
- Селекторы с `html.top-skip-enabled` — изолирует тему от других страниц
- `rgba()` для полупрозрачности — создаёт глубину без потери читаемости
