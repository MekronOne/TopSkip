(() => {
    'use strict';

    const api = typeof browser !== 'undefined' ? browser : chrome;

    const DEFAULTS = {
        rating: 5,
        addComment: false,
        commentText: '',
        enabled: true,
        blockAds: false,
        removeOverdue: false,
        hideAvatar: false,
        hideProfile: false,
        hideHomeworkHelp: false,
        darkTheme: false,
        hiddenSubjects: [],
        hiddenSidebarItems: [],
    };

    // Все ожидания привязаны к состоянию DOM, а не к фиксированным паузам.
    const TIMING = {
        poll: 50,
        ratingTimeout: 1200,
        ratingAttempts: 2,
        afterRating: 50,
        hoverSettle: 60,
        retryDelay: 50,
        commentSettle: 100,
        textareaTimeout: 1200,
        nextButtonTimeout: 1500,
        stepTransitionTimeout: 2000,
        sendButtonTimeout: 2000,
        formCloseTimeout: 800,
        scanDebounce: 40,
        scanAfterProcess: 120,
    };

    let settings = { ...DEFAULTS };
    let processing = false;
    let scanTimer = null;
    let observer = null;
    let availableSubjects = [];
    let availableSidebarItems = [];

    // Форма домашнего задания заполняется один раз и без отправки.
    const handledHomework = new WeakSet();

    // Каждый шаг формы оценки обрабатываем один раз.
    const handledRatings = new WeakSet();

    // Кнопки закрытия уже обработанных модальных окон.
    const closingAnnouncements = new WeakSet();

    // === Совместимость storage (callback в Chrome, Promise в Firefox) ===
    function storageGet(defaults) {
        try {
            const result = api.storage.local.get(defaults);
            if (result && typeof result.then === 'function') return result;
        } catch (_) {
            // ниже используем callback-вариант
        }
        return new Promise((resolve) => api.storage.local.get(defaults, resolve));
    }

    function storageSet(patch) {
        try {
            const result = api.storage.local.set(patch);
            if (result && typeof result.then === 'function') return result;
        } catch (_) {
            // ниже используем callback-вариант
        }
        return new Promise((resolve) => api.storage.local.set(patch, resolve));
    }

    // === Утилиты ===

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async function waitFor(getValue, timeout = 1500, interval = TIMING.poll) {
        const deadline = Date.now() + timeout;

        while (Date.now() <= deadline) {
            const value = getValue();
            if (value) return value;
            await sleep(interval);
        }

        return null;
    }

    function clampRating(value) {
        const number = Number(value);
        if (!Number.isFinite(number)) return DEFAULTS.rating;
        return Math.min(5, Math.max(1, Math.round(number)));
    }

    function normalizeStringArray(value) {
        if (!Array.isArray(value)) return [];

        return [...new Set(
            value
                .filter((item) => typeof item === 'string')
                .map((item) => item.trim())
                .filter(Boolean)
        )];
    }

    function normalizeSidebarItems(value) {
        if (!Array.isArray(value)) return [];

        const items = new Map();
        for (const item of value) {
            if (!item || typeof item !== 'object') continue;

            const key = typeof item.key === 'string' ? item.key.trim() : '';
            const label = normalizeText(item.label);
            if (key && label) items.set(key, { key, label });
        }

        return [...items.values()].sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    }

    function normalizeSettings(raw) {
        return {
            rating: clampRating(raw?.rating),
            addComment: Boolean(raw?.addComment),
            commentText: typeof raw?.commentText === 'string' ? raw.commentText : '',
            enabled: raw?.enabled !== false,
            blockAds: Boolean(raw?.blockAds),
            removeOverdue: Boolean(raw?.removeOverdue),
            hideAvatar: Boolean(raw?.hideAvatar),
            hideProfile: Boolean(raw?.hideProfile),
            hideHomeworkHelp: Boolean(raw?.hideHomeworkHelp),
            darkTheme: Boolean(raw?.darkTheme),
            hiddenSubjects: normalizeStringArray(raw?.hiddenSubjects),
            hiddenSidebarItems: normalizeStringArray(raw?.hiddenSidebarItems),
        };
    }

    function normalizeText(value) {
        return String(value || '').replace(/\s+/g, ' ').trim();
    }

    // Элементы окна оценки скрыты от пользователя, но автоматизация должна
    // видеть их как доступные для кликов.
    function isEvaluationElement(el) {
        const content = el?.closest?.('.modal-content');
        return Boolean(
            content
            && content.querySelector('.rating-block')
            && content.querySelector('.confirm-evaluation')
        );
    }

    function isVisible(el) {
        if (!el || !el.isConnected) return false;
        if (isEvaluationElement(el)) return true;

        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
        }

        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    // === Визуальные фильтры ===

    const VISUAL_STYLE_ID = 'top-skip-visual-style';

    const VISUAL_STYLE = `
        /* Окно объявлений скрыто всегда, но закрывается через Angular. */
        .announcement-modal,
        .announcement-modal .modal-content {
            display: none !important;
        }

        body:has(.announcement-modal) .modal-backdrop {
            display: none !important;
        }

        /* Окно оценки занятия скрыто всегда, но остаётся в DOM для автоматизации. */
        .top-skip-hidden-evaluation,
        .top-skip-hidden-evaluation .modal-content {
            display: none !important;
        }

        .modal:has(.rating-block),
        .modal-content:has(.rating-block) {
            display: none !important;
        }

        body.top-skip-has-evaluation .modal-backdrop,
        body:has(.modal .rating-block) .modal-backdrop {
            display: none !important;
        }

        /* Реклама и истории. */
        body.top-skip-block-ads .stories__list,
        body.top-skip-block-ads .stories__item,
        body.top-skip-block-ads img[src*="my-class-logo"],
        body.top-skip-block-ads img[src*="max-logo-2025"],
        body.top-skip-block-ads a:has(> img[src*="my-class-logo"]),
        body.top-skip-block-ads a:has(> img[src*="max-logo-2025"]) {
            display: none !important;
        }

        /* Просроченные домашние задания. */
        body.top-skip-remove-overdue .homework-item.top-skip-overdue,
        body.top-skip-remove-overdue .link.active-counter {
            display: none !important;
        }

        /* Дополнительные элементы интерфейса. */
        body.top-skip-hide-avatar .top-panel__avatar.avatar {
            display: none !important;
        }

        body.top-skip-hide-profile .top-panel__profile-name {
            display: none !important;
        }

        body.top-skip-hide-homework-help .homework-help {
            display: none !important;
        }

        /* Выбранные пользователем предметы и разделы меню. */
        .top-skip-hidden-subject,
        .top-skip-hidden-sidebar {
            display: none !important;
        }

        /* Тёмная тема журнала: цвета перекрашиваются без инверсии картинок. */
        html.top-skip-dark-theme {
            background: #0f141a !important;
            color-scheme: dark;
        }

        html.top-skip-dark-theme body {
            background-color: #0f141a !important;
            color: #ffffff !important;
        }

        html.top-skip-dark-theme ::placeholder {
            color: #a9a9a9 !important;
            opacity: 1;
        }

        html.top-skip-dark-theme ::selection {
            background: #2f5d8a;
            color: #ffffff;
        }
    `;

    function injectVisualStyle() {
        if (document.getElementById(VISUAL_STYLE_ID)) return;

        const style = document.createElement('style');
        style.id = VISUAL_STYLE_ID;
        style.textContent = VISUAL_STYLE;
        (document.head || document.documentElement).appendChild(style);
    }

    // === Тёмная тема ===

    const DARK_THEME_STYLE_ID = 'top-skip-dark-theme-style';
    let darkThemeBuildTimer = null;
    let darkThemeHeadObserver = null;

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function parseCssColor(value) {
        const text = String(value || '').trim();
        if (!text) return null;

        if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

        const hex = text.match(/^#([0-9a-f]{3,8})$/i);
        if (hex) {
            let digits = hex[1];
            if (digits.length === 3 || digits.length === 4) {
                digits = digits.split('').map((char) => char + char).join('');
            }
            if (digits.length === 6 || digits.length === 8) {
                return {
                    r: parseInt(digits.slice(0, 2), 16),
                    g: parseInt(digits.slice(2, 4), 16),
                    b: parseInt(digits.slice(4, 6), 16),
                    a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1,
                };
            }
        }

        const rgb = text.match(
            /^rgba?\(\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)(?:\s*[,/]\s*([+-]?\d*\.?\d+)(%)?)?\s*\)$/i
        );
        if (!rgb) return null;

        let alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
        if (rgb[5]) alpha /= 100;

        return {
            r: clamp(Number(rgb[1]), 0, 255),
            g: clamp(Number(rgb[2]), 0, 255),
            b: clamp(Number(rgb[3]), 0, 255),
            a: clamp(Number.isFinite(alpha) ? alpha : 1, 0, 1),
        };
    }

    function rgbToHsl({ r, g, b }) {
        const red = r / 255;
        const green = g / 255;
        const blue = b / 255;
        const max = Math.max(red, green, blue);
        const min = Math.min(red, green, blue);
        const lightness = (max + min) / 2;

        if (max === min) return { h: 0, s: 0, l: lightness };

        const delta = max - min;
        const saturation = lightness > 0.5
            ? delta / (2 - max - min)
            : delta / (max + min);

        let hue;
        if (max === red) {
            hue = (green - blue) / delta + (green < blue ? 6 : 0);
        } else if (max === green) {
            hue = (blue - red) / delta + 2;
        } else {
            hue = (red - green) / delta + 4;
        }

        return { h: hue / 6, s: saturation, l: lightness };
    }

    function hslToRgb(h, s, l) {
        if (s === 0) {
            const value = Math.round(l * 255);
            return { r: value, g: value, b: value };
        }

        const hue2rgb = (p, q, t) => {
            let value = t;
            if (value < 0) value += 1;
            if (value > 1) value -= 1;
            if (value < 1 / 6) return p + (q - p) * 6 * value;
            if (value < 1 / 2) return q;
            if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
            return p;
        };

        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;

        return {
            r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
            g: Math.round(hue2rgb(p, q, h) * 255),
            b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
        };
    }

    function formatCssColor({ r, g, b }, alpha) {
        if (alpha < 0.999) {
            return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`;
        }
        return `rgb(${r}, ${g}, ${b})`;
    }

    function darkenBackgroundColor(color) {
        const hsl = rgbToHsl(color);
        if (hsl.l <= 0.38) return null;

        const neutral = hsl.s < 0.2;
        const lightness = neutral
            ? Math.min(0.24, 0.10 + (1 - hsl.l) * 0.55)
            : Math.min(0.32, 0.10 + (1 - hsl.l) * 0.8);
        const saturation = neutral
            ? Math.min(hsl.s, 0.12)
            : Math.min(0.7, hsl.s * 0.85);

        return formatCssColor(hslToRgb(hsl.h, saturation, lightness), color.a);
    }

    function lightenTextColor(color) {
        const hsl = rgbToHsl(color);

        // Обычный текст делаем чистым белым, без синеватого оттенка.
        // Цветные акценты (ссылки, ошибки, статусы) оставляем цветными.
        if (hsl.s < 0.3) {
            return formatCssColor({ r: 255, g: 255, b: 255 }, color.a);
        }

        if (hsl.l >= 0.62) return null;

        let lightness;
        if (hsl.l < 0.15) lightness = 0.88;
        else if (hsl.l < 0.35) lightness = 0.8;
        else if (hsl.l < 0.5) lightness = 0.74;
        else lightness = 0.68;

        return formatCssColor(
            hslToRgb(hsl.h, Math.min(0.8, hsl.s), lightness),
            color.a
        );
    }

    function darkenBorderColor(color) {
        const hsl = rgbToHsl(color);
        if (hsl.l <= 0.35) return null;

        return formatCssColor(
            hslToRgb(hsl.h, Math.min(0.25, hsl.s * 0.4), 0.28),
            color.a
        );
    }

    function lightenMaskColor(color) {
        const hsl = rgbToHsl(color);
        if (hsl.l >= 0.55) return null;

        return formatCssColor(
            hslToRgb(hsl.h, Math.min(0.6, hsl.s), 0.72),
            color.a
        );
    }

    function isMaskIcon(style) {
        const mask = style.getPropertyValue('mask-image')
            || style.getPropertyValue('-webkit-mask-image');
        return Boolean(mask && mask !== 'none');
    }

    function transformColorProperty(property, value, style) {
        const color = parseCssColor(value);
        if (!color || color.a <= 0.02) return null;

        if (property === 'background-color') {
            return isMaskIcon(style)
                ? lightenMaskColor(color)
                : darkenBackgroundColor(color);
        }

        if (property === 'color' || property === 'fill' || property === 'stroke') {
            return lightenTextColor(color);
        }

        return darkenBorderColor(color);
    }

    function splitSelectorList(selector) {
        const parts = [];
        let depth = 0;
        let quote = '';
        let current = '';

        for (const char of selector) {
            if (quote) {
                current += char;
                if (char === quote) quote = '';
                continue;
            }

            if (char === '"' || char === "'") {
                quote = char;
                current += char;
                continue;
            }

            if (char === '(' || char === '[') depth += 1;
            if (char === ')' || char === ']') depth = Math.max(0, depth - 1);

            if (char === ',' && depth === 0) {
                parts.push(current);
                current = '';
                continue;
            }

            current += char;
        }

        if (current.trim()) parts.push(current);
        return parts;
    }

    function prefixDarkSelector(selector) {
        return splitSelectorList(selector).map((part) => {
            const trimmed = part.trim();
            if (!trimmed) return '';

            if (trimmed === ':root') return 'html.top-skip-dark-theme';
            if (trimmed.startsWith(':root')) {
                return `html.top-skip-dark-theme${trimmed.slice(':root'.length)}`;
            }
            if (trimmed === 'html') return 'html.top-skip-dark-theme';
            if (trimmed.startsWith('html')) {
                return `html.top-skip-dark-theme${trimmed.slice('html'.length)}`;
            }

            return `html.top-skip-dark-theme ${trimmed}`;
        }).filter(Boolean).join(',\n');
    }

    function transformDarkStyleRule(rule) {
        if (!rule.selectorText || !rule.style) return '';

        const declarations = [];
        const style = rule.style;
        const properties = [
            'background-color',
            'color',
            'border-color',
            'border-top-color',
            'border-right-color',
            'border-bottom-color',
            'border-left-color',
            'outline-color',
            'fill',
            'stroke',
        ];

        for (const property of properties) {
            const value = style.getPropertyValue(property);
            if (!value) continue;

            const transformed = transformColorProperty(property, value, style);
            if (transformed) declarations.push(`${property}: ${transformed} !important;`);
        }

        if (!declarations.length) return '';

        const selector = prefixDarkSelector(rule.selectorText);
        if (!selector) return '';

        return `${selector} {\n    ${declarations.join('\n    ')}\n}`;
    }

    function getGroupHeader(rule) {
        const text = rule.cssText || '';
        const brace = text.indexOf('{');
        if (brace <= 0) return '';

        const header = text.slice(0, brace).trim();
        return /^@(media|supports|layer|container|document|scope)\b/i.test(header)
            ? header
            : '';
    }

    function collectDarkThemeRules(rules, output) {
        for (const rule of rules) {
            if (rule.type === 1) {
                const transformed = transformDarkStyleRule(rule);
                if (transformed) output.push(transformed);
                continue;
            }

            if (!rule.cssRules) continue;

            const header = getGroupHeader(rule);
            if (!header) continue;

            const inner = [];
            collectDarkThemeRules(rule.cssRules, inner);
            if (inner.length) output.push(`${header} {\n${inner.join('\n')}\n}`);
        }
    }

    function buildDarkThemeCss() {
        const output = [];

        for (const sheet of document.styleSheets) {
            const ownerId = sheet.ownerNode?.id;
            if (ownerId === DARK_THEME_STYLE_ID || ownerId === VISUAL_STYLE_ID) continue;

            let rules;
            try {
                rules = sheet.cssRules || sheet.rules;
            } catch (_) {
                // Кросс-доменные таблицы стилей недоступны — их пропускаем.
                continue;
            }

            if (rules) collectDarkThemeRules(rules, output);
        }

        // Фон страницы должен оставаться темнее карточек и панелей.
        output.push(`
html.top-skip-dark-theme,
html.top-skip-dark-theme body {
    background-color: #0f141a !important;
}

html.top-skip-dark-theme body {
    color: #ffffff !important;
}
`);

        return output.join('\n');
    }

    function getDarkThemeStyle() {
        return document.getElementById(DARK_THEME_STYLE_ID);
    }

    function removeDarkThemeStyle() {
        getDarkThemeStyle()?.remove();
    }

    function rebuildDarkTheme() {
        if (darkThemeBuildTimer) {
            clearTimeout(darkThemeBuildTimer);
            darkThemeBuildTimer = null;
        }

        if (!settings.darkTheme) {
            removeDarkThemeStyle();
            return;
        }

        const css = buildDarkThemeCss();
        let style = getDarkThemeStyle();

        if (!style) {
            style = document.createElement('style');
            style.id = DARK_THEME_STYLE_ID;
            (document.head || document.documentElement).appendChild(style);
        }

        if (style.textContent !== css) style.textContent = css;
    }

    function scheduleDarkThemeRebuild(delay = 120) {
        if (!settings.darkTheme) {
            removeDarkThemeStyle();
            return;
        }

        if (darkThemeBuildTimer) clearTimeout(darkThemeBuildTimer);
        darkThemeBuildTimer = setTimeout(() => {
            darkThemeBuildTimer = null;
            rebuildDarkTheme();
        }, delay);
    }

    function startDarkThemeObserver() {
        if (darkThemeHeadObserver || !document.head) return;

        darkThemeHeadObserver = new MutationObserver((mutations) => {
            if (!settings.darkTheme) return;

            let stylesChanged = false;
            for (const mutation of mutations) {
                if (mutation.target?.nodeName === 'STYLE') {
                    stylesChanged = true;
                    break;
                }

                for (const node of mutation.addedNodes) {
                    if (node.nodeName === 'STYLE' || node.nodeName === 'LINK') {
                        stylesChanged = true;
                        break;
                    }
                }

                if (stylesChanged) break;
            }

            if (stylesChanged) scheduleDarkThemeRebuild(180);
        });

        darkThemeHeadObserver.observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
        });
    }

    // === Скрытие предметов и разделов меню ===

    const SIDEBAR_ITEM_CLASSES = new Set([
        'main-item',
        'schedule-item',
        'progress-item',
        'homeworks-item',
        'library-item',
        'news-item',
        'rewards-item',
        'feedback-item',
        'payment-item',
        'profile-item',
        'portfolio-item',
        'faq-item',
        'contacts-item',
        'signal-item',
        'vacancy-item',
        'meal-item',
        'food-pay-item',
        'complaints',
        'manual-item',
    ]);

    const IGNORED_SIDEBAR_CLASSES = new Set(['ng-star-inserted', 'active']);
    const SUBJECT_ALL_LABEL = 'все предметы';

    function getSidebarItemKey(element) {
        for (const className of element.classList) {
            if (SIDEBAR_ITEM_CLASSES.has(className)) return className;
        }

        return Array.from(element.classList)
            .find((className) => !IGNORED_SIDEBAR_CLASSES.has(className)) || '';
    }

    function collectSidebarOptions() {
        const items = new Map();

        for (const item of document.querySelectorAll('.sidebar-nav li')) {
            const key = getSidebarItemKey(item);
            if (!key) continue;

            const label = normalizeText(item.querySelector('.side-text')?.textContent);
            if (label) items.set(key, { key, label });
        }

        const shop = document.querySelector('.shop-nav-link');
        const shopLabel = normalizeText(shop?.textContent);
        if (shop && shopLabel) {
            items.set('shop-nav-link', { key: 'shop-nav-link', label: shopLabel });
        }

        return [...items.values()];
    }

    function applySidebarFilters() {
        const hidden = new Set(settings.hiddenSidebarItems);

        for (const item of document.querySelectorAll('.sidebar-nav li')) {
            const key = getSidebarItemKey(item);
            if (!key) continue;
            item.classList.toggle('top-skip-hidden-sidebar', hidden.has(key));
        }

        const shop = document.querySelector('.shop-nav-link');
        shop?.classList.toggle('top-skip-hidden-sidebar', hidden.has('shop-nav-link'));
    }

    function isSubjectPanel(panel) {
        for (const label of panel.querySelectorAll('.ng-option-label')) {
            if (normalizeText(label.textContent).toLowerCase() === SUBJECT_ALL_LABEL) {
                return true;
            }
        }

        return false;
    }

    function getSubjectOptionLabel(option) {
        return normalizeText(
            option.querySelector('.ng-option-label')?.textContent || option.textContent
        );
    }

    function collectSubjectOptions() {
        const subjects = new Set();

        for (const panel of document.querySelectorAll('.ng-dropdown-panel')) {
            if (!isSubjectPanel(panel)) continue;

            for (const option of panel.querySelectorAll('.ng-option')) {
                const label = getSubjectOptionLabel(option);
                if (!label || label.toLowerCase() === SUBJECT_ALL_LABEL) continue;
                subjects.add(label);
            }
        }

        return [...subjects];
    }

    function applySubjectFilters() {
        const hidden = new Set(settings.hiddenSubjects);

        for (const panel of document.querySelectorAll('.ng-dropdown-panel')) {
            if (!isSubjectPanel(panel)) continue;

            for (const option of panel.querySelectorAll('.ng-option')) {
                const label = getSubjectOptionLabel(option);
                const shouldHide = label.toLowerCase() !== SUBJECT_ALL_LABEL
                    && hidden.has(label);

                option.classList.toggle('top-skip-hidden-subject', shouldHide);
            }
        }
    }

    function mergeSubjectOptions(existing, discovered) {
        return [...new Set([...existing, ...discovered])]
            .sort((a, b) => a.localeCompare(b, 'ru'));
    }

    function mergeSidebarOptions(existing, discovered) {
        const items = new Map(existing.map((item) => [item.key, item]));
        for (const item of discovered) items.set(item.key, item);

        return [...items.values()].sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    }

    function recordAvailableOptions() {
        const subjects = mergeSubjectOptions(availableSubjects, collectSubjectOptions());
        const sidebarItems = mergeSidebarOptions(availableSidebarItems, collectSidebarOptions());

        const subjectsChanged = JSON.stringify(subjects) !== JSON.stringify(availableSubjects);
        const sidebarChanged = JSON.stringify(sidebarItems) !== JSON.stringify(availableSidebarItems);
        if (!subjectsChanged && !sidebarChanged) return;

        availableSubjects = subjects;
        availableSidebarItems = sidebarItems;

        const patch = {};
        if (subjectsChanged) patch.availableSubjects = subjects;
        if (sidebarChanged) patch.availableSidebarItems = sidebarItems;

        void storageSet(patch).catch((error) => {
            console.warn('[Top Skip] Не удалось сохранить список элементов:', error);
        });
    }

    function applyVisualFilters() {
        injectVisualStyle();

        const body = document.body;
        if (!body) return;

        document.documentElement.classList.toggle('top-skip-dark-theme', Boolean(settings.darkTheme));
        if (settings.darkTheme) {
            if (!getDarkThemeStyle()) scheduleDarkThemeRebuild(0);
        } else {
            removeDarkThemeStyle();
        }
        body.classList.toggle('top-skip-block-ads', Boolean(settings.blockAds));
        body.classList.toggle('top-skip-remove-overdue', Boolean(settings.removeOverdue));
        body.classList.toggle('top-skip-hide-avatar', Boolean(settings.hideAvatar));
        body.classList.toggle('top-skip-hide-profile', Boolean(settings.hideProfile));
        body.classList.toggle('top-skip-hide-homework-help', Boolean(settings.hideHomeworkHelp));

        // Окно оценки скрываем всегда. Автоматизация продолжает работать
        // с его DOM через isEvaluationElement().
        let hasEvaluation = false;

        for (const content of document.querySelectorAll('.modal-content')) {
            const isEvaluation = Boolean(content.querySelector('.rating-block'));

            content.classList.toggle('top-skip-hidden-evaluation', isEvaluation);
            if (isEvaluation) hasEvaluation = true;
        }

        for (const modal of document.querySelectorAll('.modal')) {
            const isEvaluation = Boolean(modal.querySelector('.rating-block'));

            modal.classList.toggle('top-skip-hidden-evaluation', isEvaluation);
        }

        body.classList.toggle('top-skip-has-evaluation', hasEvaluation);

        for (const item of document.querySelectorAll('.homework-item')) {
            let overdue = false;

            if (settings.removeOverdue) {
                const text = normalizeText(item.textContent).toLowerCase();
                overdue = text.includes('истекший')
                    || text.includes('просроч')
                    || Boolean(item.querySelector('.count-expired'));
            }

            item.classList.toggle('top-skip-overdue', overdue);
        }

        applySidebarFilters();
        applySubjectFilters();
        recordAvailableOptions();
    }

    // Полный цикл мышиных событий. Одного .click() Angular/Zone.js недостаточно.
    function mouseClick(el) {
        if (!el) return false;

        el.focus?.();

        const rect = el.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2;
        const clientY = rect.top + rect.height / 2;
        const base = {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: window,
            clientX,
            clientY,
            screenX: clientX,
            screenY: clientY,
            button: 0,
        };

        if (typeof PointerEvent === 'function') {
            el.dispatchEvent(new PointerEvent('pointerdown', {
                ...base,
                buttons: 1,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
            }));
        }

        el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));

        if (typeof PointerEvent === 'function') {
            el.dispatchEvent(new PointerEvent('pointerup', {
                ...base,
                buttons: 0,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
            }));
        }

        el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0, detail: 1 }));
        el.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0, detail: 1 }));

        return true;
    }

    // Нативный setter нужен, чтобы Angular увидел изменение ngModel.
    function setNativeValue(element, value, prototype) {
        if (!element) return;

        const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
        if (descriptor && descriptor.set) {
            descriptor.set.call(element, value);
        } else {
            element.value = value;
        }

        const inputEvent = typeof InputEvent === 'function'
            ? new InputEvent('input', {
                bubbles: true,
                composed: true,
                inputType: 'insertText',
                data: value,
            })
            : new Event('input', { bubbles: true, composed: true });

        element.dispatchEvent(inputEvent);
        element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    }

    function setTextareaValue(element, value) {
        if (!element) return;

        element.focus();
        setNativeValue(element, value, HTMLTextAreaElement.prototype);
        element.blur();
    }

    function setInputValue(element, value) {
        if (!element) return;

        element.focus();
        setNativeValue(element, value, HTMLInputElement.prototype);
        element.blur();
    }

    // === Работа с рейтингом ===

    function getRatingValue(ratingRoot) {
        const slider = ratingRoot?.querySelector('[role="slider"]');
        if (!slider) return null;

        const raw = slider.getAttribute('aria-valuenow');
        if (raw === null || raw === '') return null;

        const value = Number(raw);
        return Number.isFinite(value) ? value : null;
    }

    function findStar(ratingRoot, value) {
        if (!ratingRoot) return null;

        // Основной, проверенный на сайте вариант.
        const titledStar = ratingRoot.querySelector(`.bs-rating-star[title="${value}"]`);
        if (titledStar) {
            return titledStar.querySelector('button.rating-star')
                || titledStar.querySelector('button')
                || titledStar;
        }

        // На случай, если title висит прямо на кнопке.
        const titledButton = ratingRoot.querySelector(`button[title="${value}"]`);
        if (titledButton) return titledButton;

        // Резерв: звёзды идут по порядку 1..5.
        const starButtons = Array.from(
            ratingRoot.querySelectorAll('.bs-rating-star button.rating-star, button.rating-star')
        );
        if (starButtons.length) return starButtons[value - 1] || null;

        const stars = Array.from(ratingRoot.querySelectorAll('.bs-rating-star'));
        return stars[value - 1] || null;
    }

    function clickStar(ratingRoot, value) {
        const star = findStar(ratingRoot, value);
        if (!star) {
            console.warn(`[Top Skip] Не найдена звезда с оценкой ${value}`);
            return false;
        }

        mouseClick(star);
        return true;
    }

    /**
     * Сбрасывает hover-состояние рейтинга.
     * В RatingComponent на mouseleave вызывается reset(), который возвращает
     * value к preValue. После реального клика preValue уже равен выбранной
     * оценке, поэтому значение остаётся. Если же был только hover, значение
     * откатится к 0 — это позволяет отличить наведение от выбора.
     */
    function clearRatingHover(ratingRoot) {
        const slider = ratingRoot?.querySelector('[role="slider"]');
        if (!slider) return;

        const rect = slider.getBoundingClientRect();
        const base = {
            bubbles: false,
            cancelable: true,
            composed: true,
            view: window,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2,
            screenX: rect.left + rect.width / 2,
            screenY: rect.top + rect.height / 2,
            relatedTarget: document.body,
        };

        slider.dispatchEvent(new MouseEvent('mouseout', { ...base, bubbles: true }));
        slider.dispatchEvent(new MouseEvent('mouseleave', base));
    }

    /**
     * Кликает по звезде и ждёт, пока Angular зарегистрирует оценку.
     * aria-valuenow меняется и при наведении, поэтому одного значения мало:
     * после клика hover сбрасывается и проверяется, что оценка не откатилась.
     */
    async function applyRating(ratingRoot, value) {
        if (!ratingRoot) return false;

        for (let attempt = 0; attempt < TIMING.ratingAttempts; attempt += 1) {
            if (!clickStar(ratingRoot, value)) return false;

            const accepted = await waitFor(
                () => getRatingValue(ratingRoot) === value,
                TIMING.ratingTimeout,
                TIMING.poll
            );

            if (!accepted) {
                clearRatingHover(ratingRoot);
                await sleep(TIMING.retryDelay);
                continue;
            }

            // Если это было только наведение, reset() вернёт 0.
            clearRatingHover(ratingRoot);
            await sleep(TIMING.hoverSettle);

            if (getRatingValue(ratingRoot) === value) {
                // Даём Angular завершить текущий цикл change detection.
                await sleep(TIMING.afterRating);
                return true;
            }

            console.warn('[Top Skip] Оценка не зафиксировалась, повторяю клик');
            await sleep(TIMING.retryDelay);
        }

        return false;
    }

    function findRatingRoot(block) {
        if (!block) return null;
        if (block.matches('rating')) return block;
        return block.querySelector('rating') || block.closest('rating');
    }

    function findFormRoot(ratingBlock) {
        if (!ratingBlock) return document.body;

        const dialog = ratingBlock.closest(
            '[role="dialog"], .modal, .modal-dialog, .modal-content, .cdk-overlay-pane, .offcanvas'
        );
        if (dialog && dialog !== document.body) return dialog;

        // .rating-block и .confirm-evaluation — соседи внутри модального окна.
        let node = ratingBlock.parentElement;
        const fallback = node || document.body;

        for (let depth = 0; node && node !== document.body && depth < 10; depth += 1) {
            if (node.querySelector('.confirm-evaluation')) return node;
            node = node.parentElement;
        }

        return fallback;
    }

    function findButton(root, label) {
        const scopes = [];
        if (root?.querySelectorAll) scopes.push(root);
        if (!scopes.includes(document)) scopes.push(document);

        for (const scope of scopes) {
            const buttons = scope.querySelectorAll('.confirm-evaluation button');
            for (const button of buttons) {
                if (
                    normalizeText(button.textContent) === label
                    && !button.disabled
                    && isVisible(button)
                ) {
                    return button;
                }
            }
        }

        return null;
    }

    function findCommentTextarea(root) {
        const scopes = [];
        if (root?.querySelector) scopes.push(root);
        scopes.push(document);

        for (const scope of scopes) {
            const textareas = scope.querySelectorAll('textarea.comment-block-textarea');
            for (const textarea of textareas) {
                if (isVisible(textarea)) return textarea;
            }
        }

        return null;
    }

    // === Автоматическое закрытие объявлений ===

    function closeAnnouncementModal() {
        const titles = document.querySelectorAll('.modal-content .modal-title');

        for (const title of titles) {
            const text = normalizeText(title.textContent).toLowerCase();
            if (!text.includes('непрочитанные объявления')) continue;

            const modal = title.closest('.modal-content');
            const closeButton = modal?.querySelector('.close-btn');
            if (!closeButton || closingAnnouncements.has(closeButton)) continue;

            // Окно скрыто CSS, поэтому не проверяем видимость: закрываем его
            // через Angular, чтобы сайт корректно снял блокировку.
            closingAnnouncements.add(closeButton);
            mouseClick(closeButton);
            console.log('[Top Skip] Закрыто окно с объявлениями');
            return true;
        }

        return false;
    }

    // === Поиск неоценённой формы ===

    function findPendingRating(scope = document) {
        const rootScope = scope?.querySelectorAll ? scope : document;
        const candidates = rootScope.querySelectorAll('.rating-block rating, .rating-block [role="slider"]');
        const seen = new Set();

        for (const candidate of candidates) {
            const ratingRoot = findRatingRoot(candidate);
            if (!ratingRoot || seen.has(ratingRoot) || !isVisible(ratingRoot)) continue;
            seen.add(ratingRoot);

            // Домашнее задание заполняется отдельно.
            if (ratingRoot.closest('hw-upload-homework')) continue;

            const ratingBlock = ratingRoot.closest('.rating-block') || ratingRoot;
            const root = findFormRoot(ratingBlock);
            if (!root?.querySelector('.confirm-evaluation')) continue;

            // aria-valuenow меняется и при наведении, поэтому ориентируемся
            // на уже обработанные DOM-узлы, а не только на значение атрибута.
            if (handledRatings.has(ratingRoot)) {
                if (getRatingValue(ratingRoot) === 0) {
                    handledRatings.delete(ratingRoot);
                } else {
                    continue;
                }
            }

            return { ratingBlock, ratingRoot, root };
        }

        return null;
    }

    // === Домашнее задание: только заполнение, без отправки ===

    function findVisibleHomework() {
        const homework = document.querySelector('hw-upload-homework');
        return homework && isVisible(homework) ? homework : null;
    }

    function fillHomework(homework) {
        if (!homework || handledHomework.has(homework)) return;

        const hours = homework.querySelector('input[placeholder="чч"]');
        const minutes = homework.querySelector('input[placeholder="мм"]');
        const ratingRoot = homework.querySelector('rating');
        let filled = false;

        if (hours && hours.value !== '1') {
            setInputValue(hours, '1');
            filled = true;
        }

        if (minutes && minutes.value !== '0') {
            setInputValue(minutes, '0');
            filled = true;
        }

        if (ratingRoot && getRatingValue(ratingRoot) === 0) {
            filled = clickStar(ratingRoot, clampRating(settings.rating)) || filled;
        }

        // Если Angular ещё не отрисовал поля, не помечаем форму обработанной.
        if (!filled) return;

        handledHomework.add(homework);
        console.log('[Top Skip] Домашнее задание заполнено. Отправку подтверждает пользователь.');
    }

    // === Основной сценарий оценки урока ===

    function automationAllowed() {
        return settings.enabled;
    }

    async function waitForFormClose(ratingBlock, root) {
        await waitFor(() => {
            if (!ratingBlock.isConnected || !isVisible(ratingBlock)) return true;
            const currentRoot = root?.isConnected ? root : document;
            return !findButton(currentRoot, 'Отправить');
        }, TIMING.formCloseTimeout, TIMING.poll);
    }

    async function processRatingForm(initial) {
        const rating = clampRating(settings.rating);
        let current = initial;
        let steps = 0;

        // У формы может быть два шага: оценка преподавателя, затем урока.
        while (steps < 4) {
            if (!automationAllowed()) return;

            const { ratingBlock, ratingRoot, root } = current;

            // 1. Звезда и ожидание подтверждения от Angular.
            const accepted = await applyRating(ratingRoot, rating);
            if (!accepted) {
                throw new Error('Angular не подтвердил оценку: значение рейтинга не зафиксировалось');
            }

            handledRatings.add(ratingRoot);

            if (!automationAllowed()) return;

            // 2. Комментарий на текущем шаге.
            if (settings.addComment && settings.commentText.trim()) {
                const textarea = await waitFor(
                    () => findCommentTextarea(root),
                    TIMING.textareaTimeout,
                    TIMING.poll
                );

                if (textarea) {
                    setTextareaValue(textarea, settings.commentText);
                    console.log('[Top Skip] Комментарий добавлен');
                    await sleep(TIMING.commentSettle);
                } else {
                    console.warn('[Top Skip] Поле комментария не найдено');
                }
            }

            if (!automationAllowed()) return;

            // 3. Определяем действие на текущем шаге.
            const sendButton = findButton(root, 'Отправить');
            const nextButton = findButton(root, 'Далее');

            if (sendButton && !nextButton) {
                mouseClick(sendButton);
                console.log('[Top Skip] Нажата кнопка «Отправить»');
                await waitForFormClose(ratingBlock, root);
                console.log('[Top Skip] Форма оценки закрыта');
                return;
            }

            let actionButton = nextButton;
            if (!actionButton) {
                actionButton = await waitFor(
                    () => findButton(root, 'Далее') || findButton(root, 'Отправить'),
                    TIMING.nextButtonTimeout,
                    TIMING.poll
                );
            }

            if (!actionButton) {
                throw new Error('Кнопка «Далее» или «Отправить» не найдена');
            }

            const isSend = normalizeText(actionButton.textContent) === 'Отправить';
            mouseClick(actionButton);
            console.log(isSend
                ? '[Top Skip] Нажата кнопка «Отправить»'
                : '[Top Skip] Нажата кнопка «Далее»');

            if (isSend) {
                await waitForFormClose(ratingBlock, root);
                console.log('[Top Skip] Форма оценки закрыта');
                return;
            }

            if (!automationAllowed()) return;

            // 4. Ждём следующий шаг: новую неоценённую форму или «Отправить».
            const nextState = await waitFor(() => {
                const pending = findPendingRating(root);
                if (pending) {
                    return { type: 'rating', pending };
                }

                const send = findButton(root, 'Отправить');
                if (send) {
                    return { type: 'send', button: send };
                }

                return null;
            }, TIMING.stepTransitionTimeout, TIMING.poll);

            if (!nextState) {
                throw new Error('Следующий шаг формы оценки не появился');
            }

            if (!automationAllowed()) return;

            if (nextState.type === 'send') {
                mouseClick(nextState.button);
                console.log('[Top Skip] Нажата кнопка «Отправить»');
                await waitForFormClose(ratingBlock, root);
                console.log('[Top Skip] Форма оценки закрыта');
                return;
            }

            current = nextState.pending;
            steps += 1;
        }

        throw new Error('Слишком много шагов формы оценки');
    }

    // === Планировщик ===

    function scheduleScan(delay = TIMING.scanDebounce) {
        if (scanTimer) clearTimeout(scanTimer);
        scanTimer = setTimeout(() => {
            scanTimer = null;
            void scan();
        }, delay);
    }

    async function scan() {
        // Визуальные фильтры работают независимо от автоматизации.
        applyVisualFilters();

        // Окно объявлений закрываем всегда, при любых настройках.
        if (closeAnnouncementModal()) return;

        if (!settings.enabled || processing) return;

        // Домашнее задание имеет приоритет и не отправляется автоматически.
        const homework = findVisibleHomework();
        if (homework) {
            fillHomework(homework);
            return;
        }

        const pending = findPendingRating();
        if (!pending) return;

        processing = true;
        try {
            await processRatingForm(pending);
        } catch (error) {
            console.warn('[Top Skip]', error);
        } finally {
            processing = false;
            scheduleScan(TIMING.scanAfterProcess);
        }
    }

    // === Запуск ===

    function startObserver() {
        if (observer || !document.body) return;

        observer = new MutationObserver(() => {
            scheduleScan(TIMING.scanDebounce);
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['aria-valuenow', 'aria-valuetext'],
        });
    }

    async function init() {
        try {
            const stored = await storageGet({
                ...DEFAULTS,
                availableSubjects: [],
                availableSidebarItems: [],
            });
            settings = normalizeSettings({ ...DEFAULTS, ...stored });
            availableSubjects = mergeSubjectOptions(
                [],
                normalizeStringArray(stored.availableSubjects)
            );
            availableSidebarItems = mergeSidebarOptions(
                [],
                normalizeSidebarItems(stored.availableSidebarItems)
            );
        } catch (error) {
            console.warn('[Top Skip] Не удалось загрузить настройки:', error);
        }

        console.log('[Top Skip] Настройки загружены:', settings);

        applyVisualFilters();
        startObserver();
        startDarkThemeObserver();
        scheduleScan(0);

        if (api.runtime?.onMessage) {
            api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
                if (message?.type !== 'top-skip-refresh' || !message.patch) return undefined;

                settings = normalizeSettings({ ...settings, ...message.patch });
                applyVisualFilters();
                scheduleScan(0);
                sendResponse?.({ ok: true });
                return false;
            });
        }

        api.storage.onChanged.addListener((changes, areaName) => {
            if (areaName && areaName !== 'local') return;

            if (changes.availableSubjects) {
                availableSubjects = mergeSubjectOptions(
                    availableSubjects,
                    normalizeStringArray(changes.availableSubjects.newValue)
                );
            }

            if (changes.availableSidebarItems) {
                availableSidebarItems = mergeSidebarOptions(
                    availableSidebarItems,
                    normalizeSidebarItems(changes.availableSidebarItems.newValue)
                );
            }

            let changed = false;
            for (const key of Object.keys(DEFAULTS)) {
                if (changes[key]) {
                    settings[key] = changes[key].newValue;
                    changed = true;
                }
            }

            if (!changed) return;
            settings = normalizeSettings(settings);
            applyVisualFilters();
            scheduleScan(TIMING.scanDebounce);
        });
    }

    void init();
})();
