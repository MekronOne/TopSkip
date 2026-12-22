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
        themePreset: 'none',
        customThemeCss: '',
        activeThemeId: '',
        sidebarBgPreset: 'solid',
        sidebarBgCustom: '',
        sidebarBgColor: '#1b2a3a',
        sidebarBgOverlay: 55,
        activeSidebarBgId: '',
        logoPreset: 'topskip',
        logoCustom: '',
        activeLogoId: '',
        savedThemes: [],
        savedSidebarBackgrounds: [],
        savedLogos: [],
        activeTab: 'grades',
        hiddenSubjects: [],
        hiddenSidebarItems: [],
    };

    const AVAILABLE_DEFAULTS = {
        availableSubjects: [],
        availableSidebarItems: [],
    };

    const THEME_PRESETS = new Set(['none', 'dark-reader', 'custom']);
    const SIDEBAR_BG_PRESETS = new Set(['solid', 'park', 'aurora', 'custom']);
    const LOGO_PRESETS = new Set(['topskip', 'site', 'none', 'custom']);
    const VALID_TABS = new Set(['grades', 'filters', 'design']);
    const THEME_HINTS = {
        none: 'Светлое оформление без встроенной тёмной темы.',
        'dark-reader': 'Тёмная тема журнала.',
        custom: 'Используется только CSS из поля ниже.',
    };
    const MAX_IMAGE_DATA_URL = 12_000_000;
    const MAX_IMAGE_FILE_BYTES = 9 * 1024 * 1024;

    let hiddenSubjects = [];
    let hiddenSidebarItems = [];
    let availableSubjects = [];
    let availableSidebarItems = [];

    let sidebarBgPreset = 'solid';
    let sidebarBgCustom = '';
    let sidebarBgColor = '#1b2a3a';
    let activeSidebarBgId = '';
    let savedSidebarBackgrounds = [];

    let logoPreset = 'topskip';
    let logoCustom = '';
    let activeLogoId = '';
    let savedLogos = [];

    let themeBase = 'none';
    let activeThemeId = '';
    let savedThemes = [];

    let activeTab = 'grades';
    let lastUploadTarget = 'sidebar';
    let customCssSaveTimer = null;
    let sidebarColorSaveTimer = null;

    const els = {
        ratingInputs: document.querySelectorAll('input[name="rating"]'),
        addComment: document.getElementById('addComment'),
        commentText: document.getElementById('commentText'),
        enabled: document.getElementById('enabled'),
        blockAds: document.getElementById('blockAds'),
        removeOverdue: document.getElementById('removeOverdue'),
        hideAvatar: document.getElementById('hideAvatar'),
        hideProfile: document.getElementById('hideProfile'),
        hideHomeworkHelp: document.getElementById('hideHomeworkHelp'),
        themePreset: document.getElementById('themePreset'),
        themeHint: document.getElementById('themeHint'),
        themeCssPanel: document.getElementById('themeCssPanel'),
        customCssLabel: document.getElementById('customCssLabel'),
        customThemeCss: document.getElementById('customThemeCss'),
        clearCustomCss: document.getElementById('clearCustomCss'),
        customCssNote: document.getElementById('customCssNote'),
        savedThemesGroup: document.getElementById('savedThemesGroup'),
        themeName: document.getElementById('themeName'),
        saveTheme: document.getElementById('saveTheme'),
        deleteTheme: document.getElementById('deleteTheme'),
        themeStatus: document.getElementById('themeStatus'),
        sidebarBgPreset: document.getElementById('sidebarBgPreset'),
        sidebarSolidPanel: document.getElementById('sidebarSolidPanel'),
        sidebarBgColor: document.getElementById('sidebarBgColor'),
        sidebarColorSwatches: document.getElementById('sidebarColorSwatches'),
        sidebarCustomPanel: document.getElementById('sidebarCustomPanel'),
        sidebarPasteZone: document.getElementById('sidebarPasteZone'),
        sidebarCustomFile: document.getElementById('sidebarCustomFile'),
        sidebarBgStatus: document.getElementById('sidebarBgStatus'),
        sidebarBgSavePanel: document.getElementById('sidebarBgSavePanel'),
        sidebarBgName: document.getElementById('sidebarBgName'),
        saveSidebarBg: document.getElementById('saveSidebarBg'),
        sidebarBgSaveStatus: document.getElementById('sidebarBgSaveStatus'),
        sidebarBgSavedPanel: document.getElementById('sidebarBgSavedPanel'),
        sidebarBgSavedInfo: document.getElementById('sidebarBgSavedInfo'),
        deleteSidebarBg: document.getElementById('deleteSidebarBg'),
        savedSidebarBgsGroup: document.getElementById('savedSidebarBgsGroup'),
        logoPreset: document.getElementById('logoPreset'),
        logoCustomPanel: document.getElementById('logoCustomPanel'),
        logoPasteZone: document.getElementById('logoPasteZone'),
        logoCustomFile: document.getElementById('logoCustomFile'),
        logoStatus: document.getElementById('logoStatus'),
        logoSavePanel: document.getElementById('logoSavePanel'),
        logoName: document.getElementById('logoName'),
        saveLogo: document.getElementById('saveLogo'),
        logoSaveStatus: document.getElementById('logoSaveStatus'),
        logoSavedPanel: document.getElementById('logoSavedPanel'),
        logoSavedInfo: document.getElementById('logoSavedInfo'),
        deleteLogo: document.getElementById('deleteLogo'),
        savedLogosGroup: document.getElementById('savedLogosGroup'),
        subjectList: document.getElementById('subjectList'),
        subjectEmpty: document.getElementById('subjectEmpty'),
        sidebarList: document.getElementById('sidebarList'),
        sidebarEmpty: document.getElementById('sidebarEmpty'),
        status: document.getElementById('status'),
        statusText: document.querySelector('.status-text'),
        tabButtons: document.querySelectorAll('.tab-btn'),
        tabContents: document.querySelectorAll('[data-tab-content]'),
        colorSwatches: document.querySelectorAll('.color-swatch'),
    };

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
        return new Promise((resolve, reject) => {
            api.storage.local.set(patch, () => {
                const error = api.runtime?.lastError;
                if (error) reject(new Error(error.message || String(error)));
                else resolve();
            });
        });
    }

    async function notifyActiveTab(patch) {
        if (!api.tabs?.query || !api.tabs?.sendMessage) return;

        try {
            const tabs = await api.tabs.query({ active: true, currentWindow: true });
            const tab = tabs?.[0];
            if (!tab?.id) return;

            await api.tabs.sendMessage(tab.id, {
                type: 'top-skip-refresh',
                patch,
            });
        } catch (_) {
            // На служебных страницах и вкладках без content script это нормально.
        }
    }

    function save(patch, options = {}) {
        return storageSet(patch)
            .then(() => {
                if (options.notify !== false) void notifyActiveTab(patch);
                return true;
            })
            .catch((error) => {
                console.warn('[Top Skip] Не удалось сохранить настройки:', error);
                return false;
            });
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
            const label = typeof item.label === 'string' ? item.label.trim() : '';
            if (key && label) items.set(key, { key, label });
        }

        return [...items.values()].sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    }

    function normalizeThemePreset(value) {
        if (value === 'midnight' || value === 'amoled' || value === 'dark' || value === 'dark-reader') {
            return 'dark-reader';
        }
        if (THEME_PRESETS.has(value)) return value;
        return DEFAULTS.themePreset;
    }

    function resolveThemePreset(rawPreset, legacyDarkTheme) {
        if (rawPreset === 'none') return 'none';
        if (rawPreset === 'custom') return legacyDarkTheme === false ? 'none' : 'custom';
        if (
            rawPreset === 'dark-reader'
            || rawPreset === 'midnight'
            || rawPreset === 'amoled'
            || rawPreset === 'dark'
        ) {
            return legacyDarkTheme === false ? 'none' : 'dark-reader';
        }
        return legacyDarkTheme ? 'dark-reader' : 'none';
    }

    function normalizeSidebarBgPreset(value) {
        if (value === 'site' || value === 'original') return 'solid';
        return SIDEBAR_BG_PRESETS.has(value) ? value : DEFAULTS.sidebarBgPreset;
    }

    function normalizeLogoPreset(value) {
        return LOGO_PRESETS.has(value) ? value : DEFAULTS.logoPreset;
    }

    function normalizeCustomImage(value) {
        return typeof value === 'string' && /^data:image\//i.test(value) ? value : '';
    }

    function parseHexColor(value) {
        const text = String(value || '').trim();
        if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
        if (/^#[0-9a-f]{3}$/i.test(text)) {
            return `#${text.slice(1).split('').map((char) => char + char).join('')}`.toLowerCase();
        }
        return '';
    }

    function normalizeHexColor(value, fallback = DEFAULTS.sidebarBgColor) {
        return parseHexColor(value) || fallback;
    }

    function normalizeSavedThemes(value) {
        if (!Array.isArray(value)) return [];
        const result = [];
        for (const item of value) {
            if (!item || typeof item !== 'object') continue;
            const id = typeof item.id === 'string' ? item.id.trim() : '';
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            if (!id || !name) continue;
            result.push({
                id,
                name,
                base: normalizeThemePreset(item.base),
                css: typeof item.css === 'string' ? item.css : '',
            });
        }
        return result;
    }

    function normalizeSavedSidebarBackgrounds(value) {
        if (!Array.isArray(value)) return [];
        const result = [];
        for (const item of value) {
            if (!item || typeof item !== 'object') continue;
            const id = typeof item.id === 'string' ? item.id.trim() : '';
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            if (!id || !name) continue;

            if (item.kind === 'solid') {
                const color = parseHexColor(item.color);
                if (color) result.push({ id, name, kind: 'solid', color });
                continue;
            }

            const image = normalizeCustomImage(item.image);
            if (image) result.push({ id, name, kind: 'image', image });
        }
        return result;
    }

    function normalizeSavedLogos(value) {
        if (!Array.isArray(value)) return [];
        const result = [];
        for (const item of value) {
            if (!item || typeof item !== 'object') continue;
            const id = typeof item.id === 'string' ? item.id.trim() : '';
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            const image = normalizeCustomImage(item.image);
            if (id && name && image) result.push({ id, name, image });
        }
        return result;
    }

    function createPresetId(prefix) {
        return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    }

    function findById(items, id) {
        return items.find((item) => item.id === id) || null;
    }

    function uniquePresetName(items, rawName, fallback, excludeId = '') {
        const base = String(rawName || '').trim() || fallback;
        let name = base;
        let index = 2;
        const taken = (candidate) => items.some((item) => (
            item.id !== excludeId
            && item.name.toLowerCase() === candidate.toLowerCase()
        ));
        while (taken(name)) {
            name = `${base} ${index}`;
            index += 1;
        }
        return name;
    }

    function renderSavedOptions(group, items, prefix = 'saved:') {
        if (!group) return;
        group.textContent = '';
        for (const item of items) {
            const option = document.createElement('option');
            option.value = `${prefix}${item.id}`;
            option.textContent = item.name;
            group.append(option);
        }
        group.hidden = items.length === 0;
    }

    function updateThemeUi() {
        if (!els.themePreset) return;

        renderSavedOptions(els.savedThemesGroup, savedThemes);
        const activeSaved = activeThemeId ? findById(savedThemes, activeThemeId) : null;
        const base = activeSaved ? normalizeThemePreset(activeSaved.base) : normalizeThemePreset(themeBase);
        const selected = activeSaved ? `saved:${activeSaved.id}` : base;
        els.themePreset.value = selected;

        if (els.themeHint) {
            els.themeHint.textContent = THEME_HINTS[base] || '';
        }
        if (els.themeCssPanel) {
            els.themeCssPanel.hidden = false;
        }
        if (els.customCssLabel) {
            els.customCssLabel.textContent = activeSaved
                ? 'CSS сохранённой темы'
                : base === 'custom'
                    ? 'CSS своей темы'
                    : 'Дополнительный CSS';
        }
        if (els.customCssNote) {
            els.customCssNote.textContent = activeSaved
                ? `Сохранённая тема «${activeSaved.name}». Изменения CSS можно сохранить кнопкой ниже.`
                : base === 'custom'
                    ? 'Используется только этот CSS — можно вставить готовую тему целиком.'
                    : 'CSS из поля ниже добавляется поверх выбранной темы.';
        }
        if (els.deleteTheme) {
            els.deleteTheme.hidden = !activeSaved;
        }
    }

    function updateSidebarBgUi() {
        renderSavedOptions(els.savedSidebarBgsGroup, savedSidebarBackgrounds);
        const activeSaved = activeSidebarBgId ? findById(savedSidebarBackgrounds, activeSidebarBgId) : null;
        const preset = normalizeSidebarBgPreset(sidebarBgPreset);
        const selected = activeSaved ? `saved:${activeSaved.id}` : preset;

        if (els.sidebarBgPreset) els.sidebarBgPreset.value = selected;
        if (els.sidebarBgColor) els.sidebarBgColor.value = sidebarBgColor;
        for (const swatch of els.colorSwatches || []) {
            const active = String(swatch.dataset.color || '').toLowerCase() === sidebarBgColor.toLowerCase();
            swatch.classList.toggle('active', active);
        }

        const isSaved = Boolean(activeSaved);
        if (els.sidebarSolidPanel) els.sidebarSolidPanel.hidden = isSaved || preset !== 'solid';
        if (els.sidebarCustomPanel) els.sidebarCustomPanel.hidden = isSaved || preset !== 'custom';
        if (els.sidebarBgSavePanel) {
            els.sidebarBgSavePanel.hidden = isSaved || (preset !== 'solid' && preset !== 'custom');
        }
        if (els.sidebarBgSavedPanel) els.sidebarBgSavedPanel.hidden = !isSaved;

        if (els.sidebarBgStatus) {
            els.sidebarBgStatus.textContent = sidebarBgCustom
                ? 'Изображение загружено и применяется.'
                : 'Файл ещё не выбран. Нажмите «Выбрать изображение».';
        }
        if (activeSaved && els.sidebarBgSavedInfo) {
            els.sidebarBgSavedInfo.textContent = activeSaved.kind === 'solid'
                ? `Сохранённый фон: «${activeSaved.name}» (цвет ${activeSaved.color}).`
                : `Сохранённый фон: «${activeSaved.name}» (изображение).`;
        }
    }

    function updateLogoUi() {
        renderSavedOptions(els.savedLogosGroup, savedLogos);
        const activeSaved = activeLogoId ? findById(savedLogos, activeLogoId) : null;
        const preset = normalizeLogoPreset(logoPreset);
        const selected = activeSaved ? `saved:${activeSaved.id}` : preset;

        if (els.logoPreset) els.logoPreset.value = selected;
        const isSaved = Boolean(activeSaved);
        if (els.logoCustomPanel) els.logoCustomPanel.hidden = isSaved || preset !== 'custom';
        if (els.logoSavePanel) els.logoSavePanel.hidden = isSaved || preset !== 'custom';
        if (els.logoSavedPanel) els.logoSavedPanel.hidden = !isSaved;

        if (els.logoStatus) {
            els.logoStatus.textContent = logoCustom
                ? 'Логотип загружен и применяется.'
                : 'Файл ещё не выбран. Нажмите «Выбрать логотип».';
        }
        if (activeSaved && els.logoSavedInfo) {
            els.logoSavedInfo.textContent = `Сохранённый логотип: «${activeSaved.name}».`;
        }
    }

    function setThemeStatus(text) {
        if (els.themeStatus) els.themeStatus.textContent = text;
    }

    function setSidebarBgStatus(text) {
        if (els.sidebarBgStatus) els.sidebarBgStatus.textContent = text;
    }

    function setSidebarBgSaveStatus(text) {
        if (els.sidebarBgSaveStatus) els.sidebarBgSaveStatus.textContent = text;
    }

    function setLogoStatus(text) {
        if (els.logoStatus) els.logoStatus.textContent = text;
    }

    function setLogoSaveStatus(text) {
        if (els.logoSaveStatus) els.logoSaveStatus.textContent = text;
    }

    function flushCustomCssSave() {
        if (customCssSaveTimer) {
            clearTimeout(customCssSaveTimer);
            customCssSaveTimer = null;
        }
        return save({ customThemeCss: els.customThemeCss?.value || '' });
    }

    function scheduleCustomCssSave() {
        if (customCssSaveTimer) clearTimeout(customCssSaveTimer);
        customCssSaveTimer = setTimeout(() => {
            customCssSaveTimer = null;
            void save({ customThemeCss: els.customThemeCss?.value || '' }).then((ok) => {
                if (!ok) setThemeStatus('Не удалось сохранить CSS.');
            });
        }, 350);
    }

    function flushSidebarColorSave() {
        if (sidebarColorSaveTimer) {
            clearTimeout(sidebarColorSaveTimer);
            sidebarColorSaveTimer = null;
        }
        return save({
            sidebarBgPreset,
            sidebarBgColor,
            activeSidebarBgId: '',
        }).then((ok) => {
            if (!ok) setSidebarBgSaveStatus('Не удалось сохранить цвет.');
            return ok;
        });
    }

    function scheduleSidebarColorSave() {
        if (sidebarColorSaveTimer) clearTimeout(sidebarColorSaveTimer);
        sidebarColorSaveTimer = setTimeout(() => {
            sidebarColorSaveTimer = null;
            void save({
                sidebarBgPreset,
                sidebarBgColor,
                activeSidebarBgId: '',
            }).then((ok) => {
                if (!ok) setSidebarBgSaveStatus('Не удалось сохранить цвет.');
            });
        }, 180);
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
            reader.readAsDataURL(file);
        });
    }

    function setUploadTarget(target) {
        lastUploadTarget = target === 'logo' ? 'logo' : 'sidebar';
        els.sidebarPasteZone?.classList.toggle('active', lastUploadTarget === 'sidebar');
        els.logoPasteZone?.classList.toggle('active', lastUploadTarget === 'logo');
    }

    function getImageFile(data) {
        if (!data) return null;

        for (const item of Array.from(data.items || [])) {
            if (item.kind !== 'file' || !String(item.type || '').startsWith('image/')) continue;
            const file = item.getAsFile?.();
            if (file) return file;
        }

        for (const file of Array.from(data.files || [])) {
            if (String(file?.type || '').startsWith('image/')) return file;
        }

        return null;
    }

    function getPasteTarget() {
        const logoVisible = Boolean(els.logoCustomPanel && !els.logoCustomPanel.hidden);
        const sidebarVisible = Boolean(els.sidebarCustomPanel && !els.sidebarCustomPanel.hidden);

        if (logoVisible && !sidebarVisible) return 'logo';
        if (sidebarVisible && !logoVisible) return 'sidebar';
        if (logoVisible && sidebarVisible) {
            return lastUploadTarget === 'logo' ? 'logo' : 'sidebar';
        }
        return 'sidebar';
    }

    function bindPasteZone(zone, target, handler) {
        if (!zone) return;

        zone.addEventListener('pointerdown', () => setUploadTarget(target));
        zone.addEventListener('focus', () => setUploadTarget(target));
        zone.addEventListener('dragover', (event) => {
            event.preventDefault();
            zone.classList.add('dragover');
        });
        zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
        zone.addEventListener('drop', (event) => {
            event.preventDefault();
            zone.classList.remove('dragover');
            const file = getImageFile(event.dataTransfer);
            if (!file) return;
            setUploadTarget(target);
            void handler(file);
        });
    }

    async function readImageDataUrl(file) {
        if (!file) throw new Error('Файл не выбран');
        if (file.type && !file.type.startsWith('image/')) {
            throw new Error('Выберите файл изображения.');
        }
        if (typeof file.size === 'number' && file.size > MAX_IMAGE_FILE_BYTES) {
            throw new Error('Файл слишком большой (максимум 9 МБ).');
        }
        const dataUrl = await readFileAsDataUrl(file);
        if (!/^data:image\//i.test(dataUrl)) {
            throw new Error('Файл не является изображением.');
        }
        if (dataUrl.length > MAX_IMAGE_DATA_URL) {
            throw new Error('Файл слишком большой.');
        }
        return dataUrl;
    }

    async function handleSidebarFile(file) {
        if (!file) return;
        setSidebarBgStatus('Читаю файл…');

        try {
            const dataUrl = await readImageDataUrl(file);
            setSidebarBgStatus('Сохраняю изображение…');
            const saved = await save({
                sidebarBgPreset: 'custom',
                sidebarBgCustom: dataUrl,
                activeSidebarBgId: '',
            });
            if (!saved) {
                setSidebarBgStatus('Не удалось сохранить изображение. Попробуйте файл меньшего размера.');
                return;
            }
            sidebarBgCustom = dataUrl;
            sidebarBgPreset = 'custom';
            activeSidebarBgId = '';
            updateSidebarBgUi();
            setSidebarBgStatus('Изображение загружено. Введите название и нажмите «Сохранить фон».');
            setSidebarBgSaveStatus('');
        } catch (error) {
            console.warn('[Top Skip] Не удалось загрузить фон:', error);
            setSidebarBgStatus(error?.message || 'Не удалось загрузить изображение. Попробуйте другой файл.');
        } finally {
            if (els.sidebarCustomFile) els.sidebarCustomFile.value = '';
        }
    }

    async function handleLogoFile(file) {
        if (!file) return;
        setLogoStatus('Читаю файл…');

        try {
            const dataUrl = await readImageDataUrl(file);
            setLogoStatus('Сохраняю логотип…');
            const saved = await save({
                logoPreset: 'custom',
                logoCustom: dataUrl,
                activeLogoId: '',
            });
            if (!saved) {
                setLogoStatus('Не удалось сохранить логотип. Попробуйте файл меньшего размера.');
                return;
            }
            logoCustom = dataUrl;
            logoPreset = 'custom';
            activeLogoId = '';
            updateLogoUi();
            setLogoStatus('Логотип загружен. Введите название и нажмите «Сохранить логотип».');
            setLogoSaveStatus('');
        } catch (error) {
            console.warn('[Top Skip] Не удалось загрузить логотип:', error);
            setLogoStatus(error?.message || 'Не удалось загрузить логотип. Попробуйте другой файл.');
        } finally {
            if (els.logoCustomFile) els.logoCustomFile.value = '';
        }
    }

    function updateStatus(enabled) {
        if (!els.status || !els.statusText) return;

        if (enabled) {
            els.status.classList.remove('disabled');
            els.statusText.textContent = 'Активно';
        } else {
            els.status.classList.add('disabled');
            els.statusText.textContent = 'На паузе';
        }
    }

    function activateTab(name) {
        const tab = VALID_TABS.has(name) ? name : 'grades';
        activeTab = tab;

        for (const button of els.tabButtons || []) {
            const active = button.dataset.tab === tab;
            button.classList.toggle('active', active);
            button.setAttribute('aria-selected', String(active));
        }

        for (const content of els.tabContents || []) {
            const active = content.dataset.tabContent === tab;
            content.classList.toggle('active', active);
            content.hidden = !active;
        }
    }

    function syncCommentState(enabled) {
        els.commentText.disabled = !enabled;
    }

    function renderCheckList(container, empty, items, hiddenValues, getKey, getLabel, onToggle) {
        container.textContent = '';

        if (!items.length) {
            container.hidden = true;
            if (empty) empty.hidden = false;
            return;
        }

        container.hidden = false;
        if (empty) empty.hidden = true;

        const hidden = new Set(hiddenValues);
        for (const item of items) {
            const key = getKey(item);
            const label = document.createElement('label');
            label.className = 'check-row';

            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = hidden.has(key);
            input.addEventListener('change', () => onToggle(key, input.checked));

            const text = document.createElement('span');
            text.textContent = getLabel(item);

            label.append(input, text);
            container.append(label);
        }
    }

    function renderSubjects() {
        const subjects = [...availableSubjects].sort((a, b) => a.localeCompare(b, 'ru'));

        renderCheckList(
            els.subjectList,
            els.subjectEmpty,
            subjects,
            hiddenSubjects,
            (item) => item,
            (item) => item,
            (subject, checked) => {
                hiddenSubjects = checked
                    ? normalizeStringArray([...hiddenSubjects, subject])
                    : hiddenSubjects.filter((item) => item !== subject);
                void save({ hiddenSubjects });
            }
        );
    }

    function renderSidebarItems() {
        renderCheckList(
            els.sidebarList,
            els.sidebarEmpty,
            availableSidebarItems,
            hiddenSidebarItems,
            (item) => item.key,
            (item) => item.label,
            (key, checked) => {
                hiddenSidebarItems = checked
                    ? normalizeStringArray([...hiddenSidebarItems, key])
                    : hiddenSidebarItems.filter((item) => item !== key);
                void save({ hiddenSidebarItems });
            }
        );
    }

    function applySidebarColorFromInput(commit) {
        const raw = String(els.sidebarBgColor?.value || '').trim();
        const parsed = parseHexColor(raw);
        if (!parsed) {
            if (commit) {
                if (els.sidebarBgColor) els.sidebarBgColor.value = sidebarBgColor;
                setSidebarBgSaveStatus('Введите цвет в формате #RRGGBB.');
            }
            return false;
        }
        if (!commit && raw.length !== 7) return false;

        sidebarBgColor = parsed;
        sidebarBgPreset = 'solid';
        activeSidebarBgId = '';
        setSidebarBgSaveStatus('');
        updateSidebarBgUi();
        if (!commit && els.sidebarBgColor) {
            els.sidebarBgColor.value = raw;
        }

        if (commit) {
            void flushSidebarColorSave();
        } else {
            scheduleSidebarColorSave();
        }
        return true;
    }

    async function load() {
        let data = { ...DEFAULTS, ...AVAILABLE_DEFAULTS };

        try {
            data = {
                ...DEFAULTS,
                ...AVAILABLE_DEFAULTS,
                ...(await storageGet({
                    ...DEFAULTS,
                    ...AVAILABLE_DEFAULTS,
                    themePreset: null,
                    darkTheme: null,
                })),
            };
        } catch (error) {
            console.warn('[Top Skip] Не удалось загрузить настройки:', error);
        }

        const rating = Math.min(5, Math.max(1, Number(data.rating) || DEFAULTS.rating));
        const ratingInput = document.getElementById(`r${rating}`);
        if (ratingInput) ratingInput.checked = true;

        els.addComment.checked = Boolean(data.addComment);
        els.commentText.value = data.commentText || '';
        syncCommentState(els.addComment.checked);

        els.enabled.checked = Boolean(data.enabled);
        updateStatus(els.enabled.checked);

        els.blockAds.checked = Boolean(data.blockAds);
        els.removeOverdue.checked = Boolean(data.removeOverdue);
        els.hideAvatar.checked = Boolean(data.hideAvatar);
        els.hideProfile.checked = Boolean(data.hideProfile);
        els.hideHomeworkHelp.checked = Boolean(data.hideHomeworkHelp);

        const themePreset = resolveThemePreset(data.themePreset, data.darkTheme);
        savedThemes = normalizeSavedThemes(data.savedThemes);
        activeThemeId = typeof data.activeThemeId === 'string'
            && findById(savedThemes, data.activeThemeId)
            ? data.activeThemeId
            : '';
        const activeSavedTheme = activeThemeId ? findById(savedThemes, activeThemeId) : null;
        themeBase = activeSavedTheme ? normalizeThemePreset(activeSavedTheme.base) : themePreset;
        if (els.customThemeCss) {
            els.customThemeCss.value = typeof data.customThemeCss === 'string' ? data.customThemeCss : '';
        }
        if (els.themeName && activeSavedTheme) els.themeName.value = activeSavedTheme.name;
        updateThemeUi();

        sidebarBgPreset = normalizeSidebarBgPreset(data.sidebarBgPreset);
        sidebarBgCustom = normalizeCustomImage(data.sidebarBgCustom);
        sidebarBgColor = normalizeHexColor(data.sidebarBgColor);
        savedSidebarBackgrounds = normalizeSavedSidebarBackgrounds(data.savedSidebarBackgrounds);
        activeSidebarBgId = typeof data.activeSidebarBgId === 'string'
            && findById(savedSidebarBackgrounds, data.activeSidebarBgId)
            ? data.activeSidebarBgId
            : '';
        const activeSavedBg = activeSidebarBgId ? findById(savedSidebarBackgrounds, activeSidebarBgId) : null;
        if (activeSavedBg && els.sidebarBgName) els.sidebarBgName.value = activeSavedBg.name;
        updateSidebarBgUi();

        logoPreset = normalizeLogoPreset(data.logoPreset);
        logoCustom = normalizeCustomImage(data.logoCustom);
        savedLogos = normalizeSavedLogos(data.savedLogos);
        activeLogoId = typeof data.activeLogoId === 'string'
            && findById(savedLogos, data.activeLogoId)
            ? data.activeLogoId
            : '';
        const activeSavedLogo = activeLogoId ? findById(savedLogos, activeLogoId) : null;
        if (activeSavedLogo && els.logoName) els.logoName.value = activeSavedLogo.name;
        updateLogoUi();

        hiddenSubjects = normalizeStringArray(data.hiddenSubjects);
        hiddenSidebarItems = normalizeStringArray(data.hiddenSidebarItems);
        availableSubjects = [...new Set([
            ...normalizeStringArray(data.availableSubjects),
            ...hiddenSubjects,
        ])].sort((a, b) => a.localeCompare(b, 'ru'));
        availableSidebarItems = normalizeSidebarItems(data.availableSidebarItems);

        renderSubjects();
        renderSidebarItems();

        activeTab = VALID_TABS.has(data.activeTab) ? data.activeTab : 'grades';
        activateTab(activeTab);
        setUploadTarget(lastUploadTarget);
    }

    for (const button of els.tabButtons || []) {
        button.addEventListener('click', () => {
            activateTab(button.dataset.tab);
            void save({ activeTab: button.dataset.tab }, { notify: false });
        });
    }
    activateTab('grades');

    els.ratingInputs.forEach((input) => {
        input.addEventListener('change', () => {
            if (!input.checked) return;
            void save({ rating: Number(input.value) });
        });
    });

    els.addComment.addEventListener('change', () => {
        const enabled = els.addComment.checked;
        syncCommentState(enabled);
        void save({ addComment: enabled });
    });

    els.commentText.addEventListener('input', () => {
        void save({ commentText: els.commentText.value }, { notify: false });
    });

    els.enabled.addEventListener('change', () => {
        const enabled = els.enabled.checked;
        updateStatus(enabled);
        void save({ enabled });
    });

    const toggles = {
        blockAds: els.blockAds,
        removeOverdue: els.removeOverdue,
        hideAvatar: els.hideAvatar,
        hideProfile: els.hideProfile,
        hideHomeworkHelp: els.hideHomeworkHelp,
    };

    for (const [key, element] of Object.entries(toggles)) {
        element.addEventListener('change', () => {
            void save({ [key]: element.checked });
        });
    }

    els.themePreset?.addEventListener('change', () => {
        const value = els.themePreset.value;
        if (value.startsWith('saved:')) {
            const saved = findById(savedThemes, value.slice('saved:'.length));
            if (!saved) {
                updateThemeUi();
                return;
            }
            activeThemeId = saved.id;
            themeBase = normalizeThemePreset(saved.base);
            if (els.customThemeCss) els.customThemeCss.value = saved.css || '';
            if (els.themeName) els.themeName.value = saved.name;
            setThemeStatus(`Загружена сохранённая тема «${saved.name}».`);
            updateThemeUi();
            void save({
                themePreset: themeBase,
                darkTheme: themeBase !== 'none',
                customThemeCss: saved.css || '',
                activeThemeId,
            });
            return;
        }

        activeThemeId = '';
        themeBase = normalizeThemePreset(value);
        if (els.themeName) els.themeName.value = '';
        setThemeStatus('');
        updateThemeUi();
        void save({
            themePreset: themeBase,
            darkTheme: themeBase !== 'none',
            activeThemeId: '',
        });
    });

    els.customThemeCss?.addEventListener('input', scheduleCustomCssSave);
    els.customThemeCss?.addEventListener('change', () => {
        void flushCustomCssSave();
    });

    els.clearCustomCss?.addEventListener('click', () => {
        if (customCssSaveTimer) {
            clearTimeout(customCssSaveTimer);
            customCssSaveTimer = null;
        }
        if (els.customThemeCss) els.customThemeCss.value = '';
        setThemeStatus('CSS очищен.');
        void save({ customThemeCss: '' });
    });

    els.saveTheme?.addEventListener('click', async () => {
        const base = normalizeThemePreset(themeBase);
        const id = activeThemeId && findById(savedThemes, activeThemeId)
            ? activeThemeId
            : createPresetId('theme');
        const name = uniquePresetName(savedThemes, els.themeName?.value, 'Моя тема', id);
        const entry = {
            id,
            name,
            base,
            css: els.customThemeCss?.value || '',
        };
        const index = savedThemes.findIndex((item) => item.id === id);
        if (index >= 0) savedThemes[index] = entry;
        else savedThemes.push(entry);

        activeThemeId = id;
        themeBase = base;
        if (els.themeName) els.themeName.value = name;
        updateThemeUi();
        const ok = await save({
            savedThemes,
            activeThemeId,
            themePreset: base,
            darkTheme: base !== 'none',
            customThemeCss: entry.css,
        });
        setThemeStatus(ok ? `Тема сохранена: «${name}».` : 'Не удалось сохранить тему.');
    });

    els.deleteTheme?.addEventListener('click', async () => {
        if (!activeThemeId) return;
        const removed = findById(savedThemes, activeThemeId);
        savedThemes = savedThemes.filter((item) => item.id !== activeThemeId);
        activeThemeId = '';
        if (els.themeName) els.themeName.value = '';
        updateThemeUi();
        const ok = await save({ savedThemes, activeThemeId: '' });
        setThemeStatus(ok
            ? `Сохранённая тема «${removed?.name || ''}» удалена. Текущее оформление осталось применено.`
            : 'Не удалось удалить тему.');
    });

    els.sidebarBgPreset?.addEventListener('change', () => {
        const value = els.sidebarBgPreset.value;
        if (value.startsWith('saved:')) {
            const saved = findById(savedSidebarBackgrounds, value.slice('saved:'.length));
            if (!saved) {
                updateSidebarBgUi();
                return;
            }
            activeSidebarBgId = saved.id;
            if (saved.kind === 'solid') {
                sidebarBgPreset = 'solid';
                sidebarBgColor = saved.color;
            } else {
                sidebarBgPreset = 'custom';
                sidebarBgCustom = saved.image;
                setUploadTarget('sidebar');
            }
            if (els.sidebarBgName) els.sidebarBgName.value = saved.name;
            setSidebarBgSaveStatus('');
            updateSidebarBgUi();
            void save({
                sidebarBgPreset,
                sidebarBgCustom,
                sidebarBgColor,
                activeSidebarBgId: saved.id,
            });
            return;
        }

        activeSidebarBgId = '';
        sidebarBgPreset = normalizeSidebarBgPreset(value);
        if (sidebarBgPreset === 'custom') setUploadTarget('sidebar');
        if (els.sidebarBgName) els.sidebarBgName.value = '';
        setSidebarBgSaveStatus('');
        updateSidebarBgUi();
        void save({ sidebarBgPreset, activeSidebarBgId: '' });
    });

    els.sidebarBgColor?.addEventListener('input', () => {
        applySidebarColorFromInput(false);
    });

    els.sidebarBgColor?.addEventListener('change', () => {
        applySidebarColorFromInput(true);
    });

    for (const swatch of els.colorSwatches || []) {
        swatch.addEventListener('click', () => {
            const color = parseHexColor(swatch.dataset.color);
            if (!color) return;
            if (sidebarColorSaveTimer) {
                clearTimeout(sidebarColorSaveTimer);
                sidebarColorSaveTimer = null;
            }
            sidebarBgColor = color;
            sidebarBgPreset = 'solid';
            activeSidebarBgId = '';
            if (els.sidebarBgColor) els.sidebarBgColor.value = color;
            setSidebarBgSaveStatus('');
            updateSidebarBgUi();
            void flushSidebarColorSave();
        });
    }

    els.sidebarCustomFile?.addEventListener('change', () => {
        setUploadTarget('sidebar');
        const file = els.sidebarCustomFile.files?.[0];
        void handleSidebarFile(file);
    });

    els.sidebarCustomPanel?.addEventListener('pointerdown', () => {
        setUploadTarget('sidebar');
    });

    els.logoCustomPanel?.addEventListener('pointerdown', () => {
        setUploadTarget('logo');
    });

    bindPasteZone(els.sidebarPasteZone, 'sidebar', handleSidebarFile);
    bindPasteZone(els.logoPasteZone, 'logo', handleLogoFile);

    document.addEventListener('paste', (event) => {
        if (activeTab !== 'design') return;
        const file = getImageFile(event.clipboardData);
        if (!file) return;

        event.preventDefault();
        const target = getPasteTarget();
        setUploadTarget(target);
        if (target === 'logo') {
            void handleLogoFile(file);
        } else {
            void handleSidebarFile(file);
        }
    });

    els.saveSidebarBg?.addEventListener('click', async () => {
        if (sidebarBgPreset === 'custom' && !sidebarBgCustom) {
            setSidebarBgSaveStatus('Сначала выберите изображение.');
            return;
        }

        const kind = sidebarBgPreset === 'custom' ? 'image' : 'solid';
        const id = createPresetId('bg');
        const fallback = kind === 'image' ? 'Мой фон' : 'Мой цвет';
        const name = uniquePresetName(savedSidebarBackgrounds, els.sidebarBgName?.value, fallback);
        const entry = kind === 'image'
            ? { id, name, kind: 'image', image: sidebarBgCustom }
            : { id, name, kind: 'solid', color: sidebarBgColor };

        savedSidebarBackgrounds.push(entry);
        activeSidebarBgId = id;
        if (els.sidebarBgName) els.sidebarBgName.value = name;
        updateSidebarBgUi();
        const ok = await save({
            savedSidebarBackgrounds,
            activeSidebarBgId: id,
            sidebarBgPreset,
            sidebarBgCustom,
            sidebarBgColor,
        });
        if (ok && els.sidebarBgSavedInfo) {
            els.sidebarBgSavedInfo.textContent += ' Сохранено.';
        } else if (!ok) {
            setSidebarBgSaveStatus('Не удалось сохранить фон.');
        }
    });

    els.deleteSidebarBg?.addEventListener('click', async () => {
        if (!activeSidebarBgId) return;
        const removed = findById(savedSidebarBackgrounds, activeSidebarBgId);
        savedSidebarBackgrounds = savedSidebarBackgrounds.filter((item) => item.id !== activeSidebarBgId);
        activeSidebarBgId = '';
        updateSidebarBgUi();
        const ok = await save({ savedSidebarBackgrounds, activeSidebarBgId: '' });
        setSidebarBgSaveStatus(ok
            ? `Сохранённый фон «${removed?.name || ''}» удалён.`
            : 'Не удалось удалить фон.');
    });

    els.logoPreset?.addEventListener('change', () => {
        const value = els.logoPreset.value;
        if (value.startsWith('saved:')) {
            const saved = findById(savedLogos, value.slice('saved:'.length));
            if (!saved) {
                updateLogoUi();
                return;
            }
            activeLogoId = saved.id;
            logoPreset = 'custom';
            logoCustom = saved.image;
            setUploadTarget('logo');
            if (els.logoName) els.logoName.value = saved.name;
            setLogoSaveStatus('');
            updateLogoUi();
            void save({ logoPreset, logoCustom, activeLogoId: saved.id });
            return;
        }

        activeLogoId = '';
        logoPreset = normalizeLogoPreset(value);
        if (logoPreset === 'custom') setUploadTarget('logo');
        if (els.logoName) els.logoName.value = '';
        setLogoSaveStatus('');
        updateLogoUi();
        void save({ logoPreset, activeLogoId: '' });
    });

    els.logoCustomFile?.addEventListener('change', () => {
        setUploadTarget('logo');
        const file = els.logoCustomFile.files?.[0];
        void handleLogoFile(file);
    });

    els.saveLogo?.addEventListener('click', async () => {
        if (!logoCustom) {
            setLogoSaveStatus('Сначала выберите логотип.');
            return;
        }
        const id = createPresetId('logo');
        const name = uniquePresetName(savedLogos, els.logoName?.value, 'Мой логотип');
        const entry = { id, name, image: logoCustom };
        savedLogos.push(entry);
        activeLogoId = id;
        if (els.logoName) els.logoName.value = name;
        updateLogoUi();
        const ok = await save({ savedLogos, activeLogoId: id, logoPreset: 'custom', logoCustom });
        if (ok && els.logoSavedInfo) {
            els.logoSavedInfo.textContent += ' Сохранено.';
        } else if (!ok) {
            setLogoSaveStatus('Не удалось сохранить логотип.');
        }
    });

    els.deleteLogo?.addEventListener('click', async () => {
        if (!activeLogoId) return;
        const removed = findById(savedLogos, activeLogoId);
        savedLogos = savedLogos.filter((item) => item.id !== activeLogoId);
        activeLogoId = '';
        updateLogoUi();
        const ok = await save({ savedLogos, activeLogoId: '' });
        setLogoSaveStatus(ok
            ? `Сохранённый логотип «${removed?.name || ''}» удалён.`
            : 'Не удалось удалить логотип.');
    });

    if (api.storage.onChanged) {
        api.storage.onChanged.addListener((changes, areaName) => {
            if (areaName && areaName !== 'local') return;

            if (changes.availableSubjects) {
                availableSubjects = [...new Set([
                    ...normalizeStringArray(changes.availableSubjects.newValue),
                    ...hiddenSubjects,
                ])].sort((a, b) => a.localeCompare(b, 'ru'));
                renderSubjects();
            }

            if (changes.availableSidebarItems) {
                availableSidebarItems = normalizeSidebarItems(changes.availableSidebarItems.newValue);
                renderSidebarItems();
            }
        });
    }

    void load();
})();
