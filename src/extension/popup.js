(() => {
    'use strict';

    const extApi = globalThis.browser ?? globalThis.chrome;
    const SETTINGS_KEY = 'asps_settings_v4';

    const DEFAULT_AI_PRESET = {
        id: 'preset-1',
        name: 'Preset 1',
        modelName: 'Gemini 4 Hydrogen',
        modelId: 'model-carousel-row-models/gemini-4-hydrogen',
        thinkingLevel: 'Low',
        groundingMode: 'off'
    };

    const DEFAULT_GEMINI_PRESET = {
        id: 'gpreset-1',
        name: 'Preset 1',
        mode: 'chat',
        chatModelName: '4 Hydrogen',
        chatModelId: '56fdd199312815e2',
        taskModelName: '4 Hydrogen',
        taskModelId: '56fdd199312815e2',
        thinkingLevel: 'Low',
        tool: 'none',
        personalIntelligence: 'default'
    };

    const DEFAULT_SETTINGS = {
        language: null,
        enableDefaults: true,
        enableGeminiDefaults: true,
        stickySync: false,
        enableSwitcher: true,
        showLauncher: true,
        activePresetId: 'preset-1',
        presets: [DEFAULT_AI_PRESET],
        geminiActivePresetId: 'gpreset-1',
        geminiPresets: [DEFAULT_GEMINI_PRESET]
    };

    const state = {
        activeTab: null,
        tabScope: null,
        viewScope: 'aistudio',
        settings: structuredClone(DEFAULT_SETTINGS)
    };

    const els = {
        siteStatus: document.getElementById('site-status'),
        tabAiStudio: document.getElementById('tab-aistudio'),
        tabGemini: document.getElementById('tab-gemini'),
        quickPresets: document.getElementById('quick-presets'),
        presetSelect: document.getElementById('preset-select'),
        presetSummary: document.getElementById('preset-summary'),
        autoApplyLabel: document.getElementById('auto-apply-label'),
        toggleAutoApply: document.getElementById('toggle-auto-apply'),
        toggleLauncher: document.getElementById('toggle-launcher'),
        toggleSwitcher: document.getElementById('toggle-switcher'),
        tabActions: document.getElementById('tab-actions')
    };

    function detectScopeFromUrl(urlStr) {
        if (!urlStr) return null;
        try {
            const { origin } = new URL(urlStr);
            if (origin === 'https://aistudio.google.com') return 'aistudio';
            if (origin === 'https://gemini.google.com') return 'gemini';
        } catch {
            // Ignore malformed URLs
        }
        return null;
    }

    async function loadSettings() {
        const res = await extApi.storage.local.get(SETTINGS_KEY);
        const raw = res?.[SETTINGS_KEY];
        if (!raw || typeof raw !== 'object') {
            state.settings = structuredClone(DEFAULT_SETTINGS);
            return;
        }
        const presets = Array.isArray(raw.presets) && raw.presets.length > 0
            ? raw.presets
            : [DEFAULT_AI_PRESET];
        const geminiPresets = Array.isArray(raw.geminiPresets) && raw.geminiPresets.length > 0
            ? raw.geminiPresets
            : [DEFAULT_GEMINI_PRESET];
        state.settings = {
            ...DEFAULT_SETTINGS,
            ...raw,
            presets,
            geminiPresets
        };
    }

    async function saveSettings(partial) {
        await loadSettings();
        const next = { ...state.settings, ...partial };
        state.settings = next;
        await extApi.storage.local.set({ [SETTINGS_KEY]: next });
        return next;
    }

    function getPresetList(scope) {
        return scope === 'gemini' ? state.settings.geminiPresets : state.settings.presets;
    }

    function getActivePresetId(scope) {
        return scope === 'gemini' ? state.settings.geminiActivePresetId : state.settings.activePresetId;
    }

    function formatPresetSummary(scope, p) {
        if (!p) return '';
        if (scope === 'gemini') {
            const mode = p.mode === 'task' ? 'Task' : 'Chat';
            const model = p.mode === 'task' ? (p.taskModelName || p.modelName) : (p.chatModelName || p.modelName);
            const extra = p.mode === 'chat'
                ? ` · ${p.thinkingLevel || 'Low'}${p.tool && p.tool !== 'none' ? ` · ${p.tool}` : ''}`
                : '';
            return `${mode} · ${model}${extra}`;
        }
        return `${p.modelName} · ${p.thinkingLevel || 'Low'} · Grounding: ${p.groundingMode || 'off'}`;
    }

    async function sendToActiveTab(payload) {
        if (!state.activeTab?.id) return false;
        try {
            const res = await extApi.tabs.sendMessage(state.activeTab.id, payload);
            return Boolean(res?.ok);
        } catch {
            return false;
        }
    }

    async function activatePresetIndex(index) {
        const scope = state.viewScope;
        const list = getPresetList(scope);
        const target = list[index];
        if (!target) return;

        if (state.tabScope === scope) {
            const delivered = await sendToActiveTab({ type: 'ASPS_ACTIVATE_PRESET', index });
            if (delivered) {
                await loadSettings();
                render();
                return;
            }
        }
        const key = scope === 'gemini' ? 'geminiActivePresetId' : 'activePresetId';
        await saveSettings({ [key]: target.id });
        render();
    }

    function makeButton(label, className, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        btn.textContent = label;
        btn.addEventListener('click', onClick);
        return btn;
    }

    function render() {
        const scope = state.viewScope;
        const list = getPresetList(scope);
        const activeId = getActivePresetId(scope);
        let activeIdx = list.findIndex((p) => p.id === activeId);
        if (activeIdx < 0) activeIdx = 0;
        const activePreset = list[activeIdx];

        els.tabAiStudio.setAttribute('aria-pressed', scope === 'aistudio' ? 'true' : 'false');
        els.tabGemini.setAttribute('aria-pressed', scope === 'gemini' ? 'true' : 'false');

        if (state.tabScope === 'aistudio') {
            els.siteStatus.textContent = 'Connected to Google AI Studio';
        } else if (state.tabScope === 'gemini') {
            els.siteStatus.textContent = 'Connected to Google Gemini';
        } else {
            els.siteStatus.textContent = 'Open AI Studio or Gemini tab';
        }

        els.quickPresets.replaceChildren();
        const quickCount = Math.min(list.length, 3);
        for (let i = 0; i < quickCount; i++) {
            const btn = makeButton(String(i + 1), 'mini-btn', () => activatePresetIndex(i));
            btn.setAttribute('aria-pressed', i === activeIdx ? 'true' : 'false');
            btn.title = list[i].name;
            els.quickPresets.appendChild(btn);
        }
        if (list.length > 1) {
            const nextBtn = makeButton('↻', 'mini-btn', () => activatePresetIndex((activeIdx + 1) % list.length));
            nextBtn.title = 'Next Preset (Alt+Shift+P)';
            els.quickPresets.appendChild(nextBtn);
        }

        els.presetSelect.replaceChildren();
        list.forEach((p, idx) => {
            const opt = document.createElement('option');
            opt.value = String(idx);
            opt.selected = idx === activeIdx;
            opt.textContent = `${idx + 1}. ${p.name} — ${formatPresetSummary(scope, p)}`;
            els.presetSelect.appendChild(opt);
        });

        els.presetSummary.textContent = formatPresetSummary(scope, activePreset);
        els.autoApplyLabel.textContent = scope === 'gemini'
            ? 'Auto-apply Gemini preset'
            : 'Auto-apply AI Studio preset';
        els.toggleAutoApply.checked = scope === 'gemini'
            ? Boolean(state.settings.enableGeminiDefaults)
            : Boolean(state.settings.enableDefaults);
        els.toggleLauncher.checked = Boolean(state.settings.showLauncher);
        els.toggleSwitcher.checked = Boolean(state.settings.enableSwitcher);

        els.tabActions.replaceChildren();
        if (state.tabScope) {
            els.tabActions.appendChild(makeButton('Open Full Settings Modal', 'btn btn-primary', async () => {
                await sendToActiveTab({ type: 'ASPS_OPEN_SETTINGS', scope });
                window.close();
            }));
            if (state.tabScope === 'aistudio') {
                const row = document.createElement('div');
                row.className = 'actions-row';
                row.appendChild(makeButton('Apply Active Preset', 'btn', async () => {
                    await sendToActiveTab({ type: 'ASPS_APPLY_NOW' });
                    window.close();
                }));
                row.appendChild(makeButton('Scan Thinking Levels', 'btn', async () => {
                    await sendToActiveTab({ type: 'ASPS_SCAN_MODELS' });
                    window.close();
                }));
                els.tabActions.appendChild(row);
            } else {
                els.tabActions.appendChild(makeButton('Apply Active Preset', 'btn', async () => {
                    await sendToActiveTab({ type: 'ASPS_APPLY_NOW' });
                    window.close();
                }));
            }
        } else {
            const row = document.createElement('div');
            row.className = 'actions-row';
            row.appendChild(makeButton('Open AI Studio', 'btn btn-primary', async () => {
                await extApi.tabs.create({ url: 'https://aistudio.google.com/prompts/new_chat' });
                window.close();
            }));
            row.appendChild(makeButton('Open Gemini', 'btn', async () => {
                await extApi.tabs.create({ url: 'https://gemini.google.com/app' });
                window.close();
            }));
            els.tabActions.appendChild(row);
        }
    }

    async function init() {
        try {
            const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
            state.activeTab = tabs?.[0] || null;
            state.tabScope = detectScopeFromUrl(state.activeTab?.url);
            if (!state.tabScope && state.activeTab?.id) {
                try {
                    const res = await extApi.tabs.sendMessage(state.activeTab.id, { type: 'ASPS_GET_STATUS' });
                    if (res?.scope) state.tabScope = res.scope;
                } catch {
                    // Tab does not run the extension content script
                }
            }
            if (state.tabScope) state.viewScope = state.tabScope;
        } catch {
            // Ignore tab query fallback
        }

        await loadSettings();
        render();

        els.tabAiStudio.addEventListener('click', () => {
            state.viewScope = 'aistudio';
            render();
        });
        els.tabGemini.addEventListener('click', () => {
            state.viewScope = 'gemini';
            render();
        });
        els.presetSelect.addEventListener('change', () => {
            activatePresetIndex(parseInt(els.presetSelect.value, 10));
        });
        els.toggleAutoApply.addEventListener('change', async () => {
            const key = state.viewScope === 'gemini' ? 'enableGeminiDefaults' : 'enableDefaults';
            await saveSettings({ [key]: els.toggleAutoApply.checked });
        });
        els.toggleLauncher.addEventListener('change', async () => {
            await saveSettings({ showLauncher: els.toggleLauncher.checked });
        });
        els.toggleSwitcher.addEventListener('change', async () => {
            await saveSettings({ enableSwitcher: els.toggleSwitcher.checked });
        });
    }

    init();
})();
