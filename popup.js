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

    const AVAILABLE_DEFAULTS = {
        availableSubjects: [],
        availableSidebarItems: [],
    };

    let hiddenSubjects = [];
    let hiddenSidebarItems = [];
    let availableSubjects = [];
    let availableSidebarItems = [];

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
        darkTheme: document.getElementById('darkTheme'),
        subjectList: document.getElementById('subjectList'),
        subjectEmpty: document.getElementById('subjectEmpty'),
        sidebarList: document.getElementById('sidebarList'),
        sidebarEmpty: document.getElementById('sidebarEmpty'),
        status: document.getElementById('status'),
        statusText: document.querySelector('.status-text'),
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
        return new Promise((resolve) => api.storage.local.set(patch, resolve));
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
        const result = storageSet(patch).catch((error) => {
            console.warn('[Top Skip] Не удалось сохранить настройки:', error);
        });

        if (options.notify !== false) void notifyActiveTab(patch);
        return result;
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

    async function load() {
        let data = { ...DEFAULTS, ...AVAILABLE_DEFAULTS };

        try {
            data = {
                ...DEFAULTS,
                ...AVAILABLE_DEFAULTS,
                ...(await storageGet({ ...DEFAULTS, ...AVAILABLE_DEFAULTS })),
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
        els.darkTheme.checked = Boolean(data.darkTheme);

        hiddenSubjects = normalizeStringArray(data.hiddenSubjects);
        hiddenSidebarItems = normalizeStringArray(data.hiddenSidebarItems);
        availableSubjects = [...new Set([
            ...normalizeStringArray(data.availableSubjects),
            ...hiddenSubjects,
        ])].sort((a, b) => a.localeCompare(b, 'ru'));
        availableSidebarItems = normalizeSidebarItems(data.availableSidebarItems);

        renderSubjects();
        renderSidebarItems();
    }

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
        darkTheme: els.darkTheme,
    };

    for (const [key, element] of Object.entries(toggles)) {
        element.addEventListener('change', () => {
            void save({ [key]: element.checked });
        });
    }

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
