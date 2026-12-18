// ==UserScript==
// @name         AI Studio & Gemini Power Suite
// @namespace    https://github.com/ai-studio-power-suite
// @version      3.3.0
// @description  Manage presets (model, thinking level, Grounding / Gemini tools & Chat/Task mode) on Google AI Studio & Gemini, auto-switch Google accounts on restricted links, with multilingual UI (44 languages, LTR & RTL).
// @author       Mohamed Yahia
// @homepageURL  https://github.com/itsmohamedyahia
// @supportURL   https://github.com/itsmohamedyahia
// @match        https://aistudio.google.com/*
// @match        https://gemini.google.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @noframes
// ==/UserScript==

/*
 * AUTO-UPDATES WHEN HOSTING:
 * - If you publish on GreasyFork, GreasyFork injects @updateURL / @downloadURL automatically.
 * - If you host on GitHub, add these lines inside the ==UserScript== header above:
 *   // @updateURL    https://raw.githubusercontent.com/<YOUR_USER>/<YOUR_REPO>/main/ai-studio-power-suite.user.js
 *   // @downloadURL  https://raw.githubusercontent.com/<YOUR_USER>/<YOUR_REPO>/main/ai-studio-power-suite.user.js
 */

(() => {
    'use strict';

    // =========================================================================
    // 1. CONSTANTS, DEFAULT STATE & I18N DICTIONARIES
    // =========================================================================

    const STORAGE_KEYS = {
        SETTINGS: 'asps_settings_v4',
        LEGACY_V3: 'asps_settings_v3',
        KNOWN_MODELS: 'asps_known_models_v2',
        KNOWN_LEVELS: 'asps_known_levels_v2',
        GEMINI_MODELS: 'asps_gemini_models_v1',
        CAP_REGISTRY: 'asps_cap_registry_v1',
        ACCOUNT_CACHE: 'asps_account_cache_v2'
    };

    const SESSION_INTENT_KEY = 'asps_switcher_intent_v2';
    const INTENT_TTL_MS = 45_000;
    const ACCOUNT_CACHE_MAX = 500;
    const DEFAULT_MODEL_EXCLUDE = ['imagen', 'nanobanana', 'veo', 'lyria'];

    const APP_VERSION = '3.3.0';

    const AUTHOR_INFO = {
        label: 'by Mohamed Yahia',
        links: [
            { id: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/in/myahiakhidr/' },
            { id: 'github', label: 'GitHub', url: 'https://github.com/itsmohamedyahia' },
            { id: 'x', label: 'X', url: 'https://x.com/myahiakhidr' },
            { id: 'substack', label: 'Substack', url: 'https://substack.com/@myahiakhidr' }
        ]
    };

    const FEEDBACK_CONFIG = {
        email: 'reachmyk@gmail.com',
        endpointUrl: 'https://script.google.com/macros/s/AKfycbzVdBMh9xODcbL8FCPKj90anJ9iUCfalNqZYCU93xyaIv5SUulR9rVdZCgd0-ybhqbt/exec'
    };

    const IS_EXTENSION = typeof GM_getValue === 'undefined'
        && Boolean(globalThis.browser?.storage?.local || globalThis.chrome?.storage?.local);
    const EXT_API = IS_EXTENSION ? (globalThis.browser ?? globalThis.chrome) : null;

    const StorageBridge = (() => {
        const mem = new Map();
        let initialized = !IS_EXTENSION;
        let readyPromise = null;
        const listeners = new Set();

        const cloneVal = (v) => {
            if (v === null || typeof v !== 'object') return v;
            try { return structuredClone(v); } catch { return v; }
        };

        async function init() {
            if (initialized) return;
            if (readyPromise) return readyPromise;
            readyPromise = (async () => {
                try {
                    const all = await EXT_API.storage.local.get(null);
                    if (all && typeof all === 'object') {
                        for (const [k, v] of Object.entries(all)) {
                            mem.set(k, v);
                        }
                    }
                    if (EXT_API.storage.onChanged) {
                        EXT_API.storage.onChanged.addListener((changes, area) => {
                            if (area !== 'local') return;
                            const changedKeys = [];
                            for (const [k, delta] of Object.entries(changes)) {
                                if ('newValue' in delta) mem.set(k, delta.newValue);
                                else mem.delete(k);
                                changedKeys.push(k);
                            }
                            for (const cb of listeners) {
                                try { cb(changedKeys); } catch {}
                            }
                        });
                    }
                } catch (err) {
                    console.warn('[ASPS] Failed reading extension storage:', err);
                } finally {
                    initialized = true;
                }
            })();
            return readyPromise;
        }

        function get(key, fallback) {
            if (!IS_EXTENSION) return GM_getValue(key, fallback);
            return mem.has(key) ? cloneVal(mem.get(key)) : fallback;
        }

        function set(key, value) {
            if (!IS_EXTENSION) {
                GM_setValue(key, value);
                return;
            }
            const cloned = cloneVal(value);
            mem.set(key, cloned);
            try {
                const p = EXT_API.storage.local.set({ [key]: cloned });
                if (p && typeof p.catch === 'function') {
                    p.catch((err) => console.warn('[ASPS] Extension storage write failed:', err));
                }
            } catch (err) {
                console.warn('[ASPS] Extension storage write failed:', err);
            }
        }

        function onChange(cb) {
            listeners.add(cb);
            return () => listeners.delete(cb);
        }

        return { init, get, set, onChange };
    })();

    const DEFAULT_AI_PRESET_1 = {
        id: 'preset-1',
        name: 'Preset 1',
        modelName: 'Gemini 4 Helium',
        modelId: 'model-carousel-row-models/gemini-4-helium',
        fallbackModels: [],
        thinkingLevel: 'Low',
        groundingMode: 'off' // 'default' | 'on' | 'off'
    };

    const DEFAULT_GEMINI_MODELS = [
        { modeId: '8c46e95b1a07cecc', label: 'Auto', sublabel: 'Adapts to your needs', shortName: 'Auto', chatOnly: true, locked: false },
        { modeId: '56fdd199312815e2', label: 'Everyday help', sublabel: '4 Helium', shortName: '4 Helium', chatOnly: false, locked: false },
        { modeId: 'e6fa609c3fa255c0', label: 'Deeper analysis', sublabel: '4 Neon', shortName: '4 Neon', chatOnly: false, locked: false },
        { modeId: 'upsell_MODE_CATEGORY_ULTRA', label: 'Code & complex work', sublabel: '4 Carbon', shortName: '4 Carbon', chatOnly: false, locked: true }
    ];

    const GEMINI_TOOLS = [
        'none',
        'Search Google',
        'Create image',
        'Create video',
        'Create music',
        'Canvas',
        'Deep research',
        'Guided learning'
    ];

    const GEMINI_THINKING_LEVELS = ['Low', 'Medium', 'High'];

    const DEFAULT_GEMINI_PRESET_1 = {
        id: 'gpreset-1',
        name: 'Preset 1',
        mode: 'chat', // startup mode: 'chat' | 'task'
        chatModelName: '4 Helium',
        chatModelId: '56fdd199312815e2',
        chatFallbackModels: [],
        taskModelName: '4 Helium',
        taskModelId: '56fdd199312815e2',
        taskFallbackModels: [],
        thinkingLevel: 'Low',
        tool: 'none',
        personalIntelligence: 'default' // 'default' | 'on' | 'off'
    };

    const DEFAULT_SETTINGS = {
        language: null, // BCP-47 code from LANGUAGE_CATALOG (prompted on first run)
        enableDefaults: true,
        enableGeminiDefaults: true,
        stickySync: false,
        enableSwitcher: true,
        showLauncher: true,
        editScopePreference: 'tier', // 'tier' | 'global'
        activePresetId: 'preset-1',
        presets: [{ ...DEFAULT_AI_PRESET_1 }],
        geminiActivePresetId: 'gpreset-1',
        geminiPresets: [{ ...DEFAULT_GEMINI_PRESET_1 }],
        geminiTaskSwitchBehavior: 'keep', // 'keep' | 'default'
        geminiChatSwitchBehavior: 'keep', // 'keep' | 'default'
        paidAccessAccounts: {}, // { [accountKey]: true }
        tierOverrides: {
            aistudio: {}, // { [capKey]: { [presetId]: patch } }
            gemini: {}    // { [capKey]: { [presetId]: patch } }
        }
    };

    const LANGUAGE_CATALOG = [
        { code: "en", name: "English", englishName: "English", sub: "Standard English interface", dir: "ltr" },
        { code: "ar", name: "العربية (الفصحى)", englishName: "Arabic", sub: "واجهة عربية واضحة مع المصطلحات التقنية الشائعة", dir: "rtl" },
        { code: "ar-EG", name: "مصري (العامية المصرية)", englishName: "Egyptian Arabic", sub: "واجهة بالعامية المصرية مع مصطلحات AI Studio و Gemini بالإنجليزي", dir: "rtl" },
        { code: "es", name: "Español", englishName: "Spanish", sub: "Interfaz en español", dir: "ltr" },
        { code: "fr", name: "Français", englishName: "French", sub: "Interface en français", dir: "ltr" },
        { code: "de", name: "Deutsch", englishName: "German", sub: "Deutsche Benutzeroberfläche", dir: "ltr" },
        { code: "pt", name: "Português", englishName: "Portuguese", sub: "Interface em português", dir: "ltr" },
        { code: "it", name: "Italiano", englishName: "Italian", sub: "Interfaccia in italiano", dir: "ltr" },
        { code: "ru", name: "Русский", englishName: "Russian", sub: "Интерфейс на русском языке", dir: "ltr" },
        { code: "zh-CN", name: "简体中文", englishName: "Chinese (Simplified)", sub: "简体中文界面", dir: "ltr" },
        { code: "zh-TW", name: "繁體中文", englishName: "Chinese (Traditional)", sub: "繁體中文介面", dir: "ltr" },
        { code: "ja", name: "日本語", englishName: "Japanese", sub: "日本語インターフェース", dir: "ltr" },
        { code: "ko", name: "한국어", englishName: "Korean", sub: "한국어 인터페이스", dir: "ltr" },
        { code: "hi", name: "हिन्दी", englishName: "Hindi", sub: "हिन्दी इंटरफ़ेस", dir: "ltr" },
        { code: "bn", name: "বাংলা", englishName: "Bengali", sub: "বাংলা ইন্টারফেস", dir: "ltr" },
        { code: "ur", name: "اردو", englishName: "Urdu", sub: "اردو انٹرفیس", dir: "rtl" },
        { code: "fa", name: "فارسی", englishName: "Persian", sub: "رابط کاربری فارسی", dir: "rtl" },
        { code: "he", name: "עברית", englishName: "Hebrew", sub: "ממשק בעברית", dir: "rtl" },
        { code: "tr", name: "Türkçe", englishName: "Turkish", sub: "Türkçe arayüz", dir: "ltr" },
        { code: "id", name: "Bahasa Indonesia", englishName: "Indonesian", sub: "Antarmuka Bahasa Indonesia", dir: "ltr" },
        { code: "ms", name: "Bahasa Melayu", englishName: "Malay", sub: "Antara muka Bahasa Melayu", dir: "ltr" },
        { code: "vi", name: "Tiếng Việt", englishName: "Vietnamese", sub: "Giao diện tiếng Việt", dir: "ltr" },
        { code: "th", name: "ไทย", englishName: "Thai", sub: "อินเทอร์เฟซภาษาไทย", dir: "ltr" },
        { code: "fil", name: "Filipino", englishName: "Filipino", sub: "Interface sa Filipino", dir: "ltr" },
        { code: "nl", name: "Nederlands", englishName: "Dutch", sub: "Nederlandse interface", dir: "ltr" },
        { code: "pl", name: "Polski", englishName: "Polish", sub: "Interfejs w języku polskim", dir: "ltr" },
        { code: "uk", name: "Українська", englishName: "Ukrainian", sub: "Інтерфейс українською мовою", dir: "ltr" },
        { code: "ro", name: "Română", englishName: "Romanian", sub: "Interfață în limba română", dir: "ltr" },
        { code: "cs", name: "Čeština", englishName: "Czech", sub: "České rozhraní", dir: "ltr" },
        { code: "hu", name: "Magyar", englishName: "Hungarian", sub: "Magyar felület", dir: "ltr" },
        { code: "el", name: "Ελληνικά", englishName: "Greek", sub: "Ελληνική διεπαφή", dir: "ltr" },
        { code: "sv", name: "Svenska", englishName: "Swedish", sub: "Svenskt gränssnitt", dir: "ltr" },
        { code: "da", name: "Dansk", englishName: "Danish", sub: "Dansk brugerflade", dir: "ltr" },
        { code: "no", name: "Norsk", englishName: "Norwegian", sub: "Norsk grensesnitt", dir: "ltr" },
        { code: "fi", name: "Suomi", englishName: "Finnish", sub: "Suomenkielinen käyttöliittymä", dir: "ltr" },
        { code: "bg", name: "Български", englishName: "Bulgarian", sub: "Интерфейс на български", dir: "ltr" },
        { code: "sr", name: "Српски", englishName: "Serbian", sub: "Српски интерфејс", dir: "ltr" },
        { code: "hr", name: "Hrvatski", englishName: "Croatian", sub: "Hrvatsko sučelje", dir: "ltr" },
        { code: "sk", name: "Slovenčina", englishName: "Slovak", sub: "Slovenské rozhranie", dir: "ltr" },
        { code: "ca", name: "Català", englishName: "Catalan", sub: "Interfície en català", dir: "ltr" },
        { code: "ta", name: "தமிழ்", englishName: "Tamil", sub: "தமிழ் இடைமுகம்", dir: "ltr" },
        { code: "te", name: "తెలుగు", englishName: "Telugu", sub: "తెలుగు ఇంటర్‌ఫేస్", dir: "ltr" },
        { code: "mr", name: "मराठी", englishName: "Marathi", sub: "मराठी इंटरफेस", dir: "ltr" },
        { code: "sw", name: "Kiswahili", englishName: "Swahili", sub: "Kiolesura cha Kiswahili", dir: "ltr" }
    ];

    function detectBrowserLanguage() {
        const candidates = [];
        try {
            if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
            if (navigator.language) candidates.push(navigator.language);
        } catch {
            return 'en';
        }
        const byLower = new Map(LANGUAGE_CATALOG.map((l) => [l.code.toLowerCase(), l.code]));
        for (const raw of candidates) {
            if (!raw || typeof raw !== 'string') continue;
            const norm = raw.trim().toLowerCase().replace(/_/g, '-');
            if (byLower.has(norm)) return byLower.get(norm);
            if (norm.startsWith('zh-hant') || norm === 'zh-hk' || norm === 'zh-mo') return 'zh-TW';
            if (norm.startsWith('zh')) return 'zh-CN';
            if (norm === 'tl' || norm.startsWith('tl-')) return 'fil';
            if (norm === 'nb' || norm.startsWith('nb-') || norm === 'nn' || norm.startsWith('nn-')) return 'no';
            if (norm === 'iw' || norm.startsWith('iw-')) return 'he';
            if (norm === 'in' || norm.startsWith('in-')) return 'id';
            const base = norm.split('-')[0];
            if (byLower.has(base)) return byLower.get(base);
        }
        return 'en';
    }

    const I18N = {
        en: {
            dir: 'ltr',
            appTitle: 'AI Studio & Gemini Power Suite',
            langLabel: 'Language',
            subtitleAi: 'AI Studio Presets · Thinking Level · Account Switcher',
            subtitleGemini: 'Gemini Presets · Chat/Task · Tools · Account Switcher',
            siteAiStudio: 'AI Studio',
            siteGemini: 'Gemini',
            launcherPaused: 'Defaults paused',
            launcherTooltip: 'Open Power Suite Settings (Alt+Shift+S)',
            nextPresetTooltip: 'Next Preset (Alt+Shift+P)',
            captureTooltip: 'Save current page settings as a Preset',
            presetSwitchTooltip: (n, name) => `Switch to ${name} (Alt+Shift+${n})`,
            secPresets: 'Presets',
            activePresetLabel: 'Active Preset',
            presetNameLabel: 'Preset Name',
            presetDefaultBadge: 'Default',
            newPresetBtn: '+ New Preset',
            saveFromPageBtn: 'Save Page UI → Preset',
            saveAsNewFromPageBtn: '+ Save Page UI as New',
            updateActiveFromPageBtn: 'Update Active Preset',
            nextPresetBtn: 'Next ↻',
            deletePresetBtn: 'Delete',
            presetShortcutsHint: 'Shortcuts: Alt+Shift+1..3 (jump) · Alt+Shift+P (next)',
            secDefaults: 'AI Studio Defaults',
            secGeminiDefaults: 'Gemini Web Defaults',
            enableDefaultsTitle: 'Auto-apply Active Preset (AI Studio)',
            enableDefaultsDesc: 'Enforces the active preset (model, thinking level & Grounding) on refresh and new chats.',
            enableGeminiTitle: 'Auto-apply Active Preset (Gemini)',
            enableGeminiDesc: 'Enforces Chat/Task mode, model, thinking level, and tools on new Gemini chats.',
            defaultModelLabel: 'Model',
            searchPlaceholder: 'Search models by name or slug...',
            refreshList: 'Refresh List',
            loading: 'Loading...',
            noModelsOnPage: 'No matching models found. Click "Refresh List" to scrape AI Studio.',
            openAiStudioForModels: 'Open aistudio.google.com to load the model list.',
            thinkingLabel: 'Thinking Level',
            scanAll: 'Scan All Models',
            detectingLevels: 'Detecting levels for this model…',
            levelsSavedSuffix: '(saved — select or Scan All)',
            levelsUnknown: 'Unknown (select on AI Studio or Scan All)',
            stickyTitle: 'Remember Last Selection (Sticky Sync)',
            stickyDesc: 'When you manually change model or thinking level, update the active preset automatically.',
            groundingTitle: 'Google Search Grounding',
            groundingDesc: 'Control whether Grounding with Google Search is turned On, Off, or left as AI Studio default.',
            groundingDefault: 'Default',
            groundingOn: 'On',
            groundingOff: 'Off',
            geminiModeLabel: 'Startup Mode (New Chats)',
            geminiModeChat: 'Chat',
            geminiModeTask: 'Task',
            geminiChatDefaultTitle: 'Chat Default',
            geminiTaskDefaultTitle: 'Task Default',
            geminiToolLabel: '+ Menu Tool (Chat Mode)',
            geminiToolNone: 'None',
            geminiPersonalIntelLabel: 'Personal Intelligence',
            geminiTaskSwitchLabel: 'When switching manually to Task',
            geminiChatSwitchLabel: 'When switching manually to Chat',
            geminiKeepCurrent: 'Keep current',
            geminiSwitchToTaskDefault: 'Switch to Task default',
            geminiSwitchToChatDefault: 'Switch to Chat default',
            fallbackModelsLabel: 'Fallback order (if restricted)',
            addFallbackOption: '+ Add fallback model…',
            restrictedTag: 'Restricted',
            paidTag: 'Paid',
            allowPaidTitle: 'Allow "Paid" Models on This Account',
            allowPaidDesc: 'Enable only if this Google account has a linked paid API key or billing; otherwise Paid-badged models auto-fallback to free ones.',
            autoFallbackNote: 'If primary & custom fallbacks are unavailable, Power Suite auto-selects an available free model without overwriting your preset.',
            scopeLabel: 'Apply edits to',
            scopeTierBtn: 'This tier only',
            scopeGlobalBtn: 'All accounts',
            scopeTierDesc: (n) => `Saves only for accounts with these ${n} unlocked models`,
            scopeGlobalDesc: 'Updates global default across accounts where available',
            tierOverrideBadge: 'Tier override active',
            resetTierOverride: 'Use global',
            toastModelRestrictedKeep: (name) => `${name} is restricted on this account — keeping current model.`,
            toastModelFallback: (wanted, used) => `${wanted} is restricted — using fallback: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} is restricted or unavailable on this account.`,
            toastTierOverrideReset: 'Cleared tier override; using global preset.',
            showLauncherTitle: 'Show Floating Quick-Settings Pill',
            showLauncherDesc: 'Shows the bottom-right pill + quick preset buttons (always accessible via Alt+Shift+S or Tampermonkey menu).',
            secSwitcher: 'Google Account Switcher',
            enableSwitcherTitle: 'Auto-switch Restricted Links',
            enableSwitcherDesc: 'Automatically tries all signed-in Google accounts (/u/0/, /u/1/, …) when an AI Studio prompt or Gemini chat lacks access, and caches the working account.',
            cachedMappingsHint: 'Cached prompt → account mappings',
            clearCache: 'Clear Account Cache',
            footerHint: 'Saved automatically · Alt+Shift+S',
            applyNow: 'Apply Now',
            done: 'Done',
            closeSettingsAria: 'Close settings',
            closeNoticeAria: 'Close notice',
            toastModelsLoaded: (n) => `Loaded ${n} models.`,
            toastModelsFailed: 'Could not read model list on this page.',
            toastScanDone: (n) => `Scanned ${n} models and saved thinking levels.`,
            toastCacheCleared: 'Account link cache cleared.',
            toastModelUpdated: (name) => `Preset model updated: ${name}`,
            toastThinkingUpdated: (lvl) => `Preset thinking updated: ${lvl}`,
            toastSwitchedAccount: (idx) => `Switched to Google account /u/${idx}/`,
            toastOpenChatFirst: 'Open an AI Studio chat view first to scan models.',
            toastPresetSwitched: (idx, p) => {
                const mName = p.mode === 'task' ? (p.taskModelName || p.modelName) : (p.chatModelName || p.modelName);
                return `Preset ${idx} (${p.name}): ${mName}${p.mode === 'task' ? ' · Task' : ` · ${p.thinkingLevel}`}`;
            },
            toastPresetCreated: (name) => `Created ${name}`,
            toastPresetUpdatedFromPage: (name) => `Updated ${name} from current page`,
            toastPresetCaptureFailed: 'Could not read active model from the page.',
            toastPresetDeleted: 'Preset deleted.',
            scanPreparing: 'Preparing model scan…',
            scanReading: 'Reading model catalog…',
            scanStep: (i, total, name) => `Scanning (${i}/${total}): ${name}`,
            scanRestoring: 'Restoring original model…',
            cancel: 'Cancel',
            deniedTitle: 'Access Denied Across Accounts',
            deniedSubtitle: (tried) => `Tried ${tried}`,
            deniedBody: 'Power Suite checked every signed-in Google account on this browser profile, and none could open this link.',
            deniedReason1Title: 'Not signed in: ',
            deniedReason1Body: 'The Google account that owns or has access to this item is not signed in on this profile.',
            deniedReason2Title: 'Deleted or unshared: ',
            deniedReason2Body: 'The prompt or conversation was deleted, or sharing permissions were revoked.',
            retryFromZero: 'Retry from /u/0/',
            dismiss: 'Dismiss',
            menuOpen: 'Open Power Suite Settings',
            menuApply: 'Apply Active Preset Now',
            menuNextPreset: 'Switch to Next Preset (Alt+Shift+P)',
            menuScan: 'Scan All Model Thinking Levels (AI Studio)',
            feedbackBtn: 'Feedback',
            feedbackTitle: 'Send Feedback',
            feedbackSubtitle: 'Share a suggestion or report a bug — images can be placed anywhere in the text.',
            feedbackTypeLegend: 'Feedback Type',
            feedbackTypeSuggestion: 'Suggestion',
            feedbackTypeBug: 'Bug Report',
            feedbackDescLabel: 'Description',
            feedbackDescPlaceholder: 'Describe your suggestion or bug… You can insert, paste (Ctrl+V), or drop screenshots directly between paragraphs.',
            feedbackDescHint: 'Supports inline screenshots in the middle of text (paste Ctrl+V, drag & drop, or Insert Image).',
            feedbackInsertImage: 'Insert Image',
            feedbackEmailOptionalLabel: 'Your Email (optional)',
            feedbackEmailOptionalPlaceholder: 'Optional — if you would like a reply',
            feedbackEmailBtnPrefix: 'Email:',
            feedbackSendBtn: 'Send Feedback',
            feedbackSendingBtn: 'Sending…',
            feedbackCloseAria: 'Close feedback form',
            feedbackErrEmpty: 'Please describe your suggestion or bug (or add a screenshot) before sending.',
            feedbackErrInvalidEmail: 'Please enter a valid email address, or leave this field blank.',
            feedbackErrTooManyImages: 'You can attach up to 10 images per feedback report.',
            feedbackErrPayloadTooLarge: 'Images exceed the 4 MB total size limit. Please remove or use fewer screenshots.',
            feedbackSentOk: 'Thank you! Your feedback has been sent.',
            feedbackNoEndpoint: 'Direct form endpoint is not configured yet. Use "Copy & Email" below to send your formatted report + screenshots to reachmyk@gmail.com.',
            feedbackSendFailed: (err) => `Could not send directly (${err}). Use "Copy & Email" below to send via email.`,
            feedbackCopyEmailBtn: 'Copy Report & Open Email',
            feedbackCopiedEmailToast: (email) => `Copied ${email} to clipboard.`,
            feedbackCopiedReportToast: 'Formatted feedback copied — paste directly into your email.'
        },
        ar: {
            dir: 'rtl',
            appTitle: 'AI Studio & Gemini Power Suite',
            langLabel: 'اللغة (Language)',
            subtitleAi: 'AI Studio Presets · Thinking Level · تبديل الحسابات',
            subtitleGemini: 'Gemini Presets · Chat/Task · Tools · تبديل الحسابات',
            siteAiStudio: 'AI Studio',
            siteGemini: 'Gemini',
            launcherPaused: 'الإعدادات متوقفة مؤقتاً',
            launcherTooltip: 'فتح إعدادات Power Suite (Alt+Shift+S)',
            nextPresetTooltip: 'الـ Preset التالي (Alt+Shift+P)',
            captureTooltip: 'حفظ إعدادات الصفحة الحالية كـ Preset',
            presetSwitchTooltip: (n, name) => `التبديل إلى ${name} (Alt+Shift+${n})`,
            secPresets: 'الـ Presets المحفوظة',
            activePresetLabel: 'الـ Preset النشط',
            presetNameLabel: 'اسم الـ Preset',
            presetDefaultBadge: 'الأساسي',
            newPresetBtn: '+ Preset جديد',
            saveFromPageBtn: 'حفظ إعدادات الصفحة → Preset',
            saveAsNewFromPageBtn: '+ حفظ إعدادات الصفحة كـ Preset جديد',
            updateActiveFromPageBtn: 'تحديث الـ Preset النشط',
            nextPresetBtn: 'التالي ↻',
            deletePresetBtn: 'حذف',
            presetShortcutsHint: 'الاختصارات: Alt+Shift+1..3 (تبديل مباشر) · Alt+Shift+P (التالي)',
            secDefaults: 'إعدادات AI Studio الافتراضية',
            secGeminiDefaults: 'إعدادات Gemini الافتراضية',
            enableDefaultsTitle: 'تطبيق الـ Preset النشط (AI Studio)',
            enableDefaultsDesc: 'يُثبّت إعدادات الـ Preset النشط (Model و Thinking Level و Grounding) عند Refresh أو فتح محادثة جديدة.',
            enableGeminiTitle: 'تطبيق الـ Preset النشط (Gemini)',
            enableGeminiDesc: 'يُثبّت وضع Chat/Task و Model و Thinking Level والأدوات تلقائياً عند فتح محادثة Gemini جديدة.',
            defaultModelLabel: 'Model',
            searchPlaceholder: 'ابحث عن Model بالاسم أو الـ slug...',
            refreshList: 'تحديث القائمة',
            loading: 'جارٍ التحميل...',
            noModelsOnPage: 'لم يتم العثور على نتائج. اضغط "تحديث القائمة" لقراءة الموديلات.',
            openAiStudioForModels: 'افتح aistudio.google.com لتحميل قائمة الموديلات.',
            thinkingLabel: 'Thinking Level',
            scanAll: 'Scan All Models',
            detectingLevels: 'جارٍ فحص مستويات هذا الموديل…',
            levelsSavedSuffix: '(محفوظ — اختره أو استخدم Scan All)',
            levelsUnknown: 'غير معروف (اختره في AI Studio أو اضغط Scan All)',
            stickyTitle: 'حفظ آخر اختيار تلقائياً (Sticky Sync)',
            stickyDesc: 'عند تغيير Model أو Thinking Level يدوياً، يتم تحديث الـ Preset النشط تلقائياً.',
            groundingTitle: 'Google Search Grounding',
            groundingDesc: 'تحكم في تشغيل (On) أو إيقاف (Off) Google Search Grounding أو تركه على وضع AI Studio الافتراضي.',
            groundingDefault: 'الافتراضي',
            groundingOn: 'On',
            groundingOff: 'Off',
            geminiModeLabel: 'وضع البداية (المحادثات الجديدة)',
            geminiModeChat: 'Chat',
            geminiModeTask: 'Task',
            geminiChatDefaultTitle: 'إعدادات Chat الافتراضية',
            geminiTaskDefaultTitle: 'إعدادات Task الافتراضية',
            geminiToolLabel: 'أداة قائمة + (وضع Chat)',
            geminiToolNone: 'بدون أداة (None)',
            geminiPersonalIntelLabel: 'Personal Intelligence',
            geminiTaskSwitchLabel: 'عند التبديل يدوياً إلى Task',
            geminiChatSwitchLabel: 'عند التبديل يدوياً إلى Chat',
            geminiKeepCurrent: 'ترك الحالي كما هو',
            geminiSwitchToTaskDefault: 'التبديل إلى إعدادات Task الافتراضية',
            geminiSwitchToChatDefault: 'التبديل إلى إعدادات Chat الافتراضية',
            fallbackModelsLabel: 'ترتيب البدائل (Fallback) عند التقييد',
            addFallbackOption: '+ إضافة موديل بديل…',
            restrictedTag: 'مقيّد',
            paidTag: 'مدفوع',
            allowPaidTitle: 'السماح بالموديلات المدفوعة (Paid) في هذا الحساب',
            allowPaidDesc: 'فعّل هذا الخيار فقط إذا كان الحساب مربوطاً بمفتاح API مدفوع أو فوترة؛ وإلا سيتم التحويل تلقائياً لموديل مجاني متاح.',
            autoFallbackNote: 'إذا كان الموديل الأساسي والبدائل غير متاحة، يتم اختيار موديل مجاني متاح تلقائياً بدون تغيير إعدادات الـ Preset.',
            scopeLabel: 'تطبيق التعديلات على',
            scopeTierBtn: 'هذه الفئة فقط',
            scopeGlobalBtn: 'كل الحسابات',
            scopeTierDesc: (n) => `يحفظ فقط للحسابات التي تملك نفس الـ ${n} موديل المتاحة`,
            scopeGlobalDesc: 'يحدّث الإعداد العام لكل الحسابات عند توفر الموديل',
            tierOverrideBadge: 'تخصيص لهذه الفئة نشط',
            resetTierOverride: 'العودة للعام',
            toastModelRestrictedKeep: (name) => `موديل ${name} مقيّد في هذا الحساب — تم الإبقاء على الحالي.`,
            toastModelFallback: (wanted, used) => `موديل ${wanted} مقيّد — تم استخدام البديل: ${used}.`,
            toastOptionRestricted: (opt) => `خيار ${opt} مقيّد أو غير متاح في هذا الحساب.`,
            toastTierOverrideReset: 'تم مسح تخصيص الفئة واستعادة الإعداد العام.',
            showLauncherTitle: 'إظهار الزر العائم (Quick-Settings Pill)',
            showLauncherDesc: 'يعرض الشريط السريع أسفل الشاشة مع أزرار الـ Presets (متاح دائماً عبر Alt+Shift+S أو قائمة Tampermonkey).',
            secSwitcher: 'تبديل حسابات Google (Account Switcher)',
            enableSwitcherTitle: 'تبديل الحساب تلقائياً للروابط المقيدة',
            enableSwitcherDesc: 'يجرّب جميع حسابات Google المسجلة (/u/0/, /u/1/, …) تلقائياً عند تعذر الوصول لرابط AI Studio أو Gemini ويحفظ الحساب الصحيح في Cache.',
            cachedMappingsHint: 'سجل ربط الروابط بالحسابات (Cache)',
            clearCache: 'مسح Cache الحسابات',
            footerHint: 'يُحفظ تلقائياً · Alt+Shift+S',
            applyNow: 'تطبيق الآن',
            done: 'تم',
            closeSettingsAria: 'إغلاق الإعدادات',
            closeNoticeAria: 'إغلاق التنبيه',
            toastModelsLoaded: (n) => `تم تحميل ${n} موديل.`,
            toastModelsFailed: 'تعذّر قراءة قائمة الموديلات من هذه الصفحة.',
            toastScanDone: (n) => `تم فحص ${n} موديل وحفظ Thinking Levels.`,
            toastCacheCleared: 'تم مسح Cache الحسابات.',
            toastModelUpdated: (name) => `تم تحديث Model في الـ Preset: ${name}`,
            toastThinkingUpdated: (lvl) => `تم تحديث Thinking Level في الـ Preset: ${lvl}`,
            toastSwitchedAccount: (idx) => `تم التبديل إلى حساب Google رقم /u/${idx}/`,
            toastOpenChatFirst: 'افتح صفحة محادثة في AI Studio أولاً لإجراء Scan.',
            toastPresetSwitched: (idx, p) => {
                const mName = p.mode === 'task' ? (p.taskModelName || p.modelName) : (p.chatModelName || p.modelName);
                return `Preset ${idx} (${p.name}): ${mName}${p.mode === 'task' ? ' · Task' : ` · ${p.thinkingLevel}`}`;
            },
            toastPresetCreated: (name) => `تم إنشاء ${name}`,
            toastPresetUpdatedFromPage: (name) => `تم تحديث ${name} من الصفحة الحالية`,
            toastPresetCaptureFailed: 'تعذّر قراءة الموديل النشط من الصفحة.',
            toastPresetDeleted: 'تم حذف الـ Preset.',
            scanPreparing: 'جارٍ تجهيز فحص الموديلات…',
            scanReading: 'جارٍ قراءة قائمة الموديلات…',
            scanStep: (i, total, name) => `جارٍ الفحص (${i}/${total}): ${name}`,
            scanRestoring: 'جارٍ استعادة الموديل الأصلي…',
            cancel: 'إلغاء',
            deniedTitle: 'تعذّر الوصول من جميع الحسابات',
            deniedSubtitle: (tried) => `تمت تجربة: ${tried}`,
            deniedBody: 'فحصت الإضافة جميع حسابات Google المسجلة في هذا المتصفح، ولم يتمكن أي منها من فتح هذا الرابط.',
            deniedReason1Title: 'غير مسجل الدخول: ',
            deniedReason1Body: 'حساب Google الذي يملك الصلاحية غير مسجل في هذا المتصفح.',
            deniedReason2Title: 'محذوف أو خاص: ',
            deniedReason2Body: 'تم حذف المحادثة/الـ Prompt أو تم إلغاء صلاحية المشاركة.',
            retryFromZero: 'إعادة المحاولة من /u/0/',
            dismiss: 'إغلاق',
            menuOpen: 'فتح إعدادات Power Suite',
            menuApply: 'تطبيق الـ Preset النشط الآن',
            menuNextPreset: 'التبديل للـ Preset التالي (Alt+Shift+P)',
            menuScan: 'فحص جميع الموديلات (AI Studio)'
        },
        'ar-EG': {
            dir: 'rtl',
            appTitle: 'AI Studio & Gemini Power Suite',
            langLabel: 'اللغة (Language)',
            subtitleAi: 'AI Studio Presets · Thinking Level · تبديل الأكونتات',
            subtitleGemini: 'Gemini Presets · Chat/Task · Tools · تبديل الأكونتات',
            siteAiStudio: 'AI Studio',
            siteGemini: 'Gemini',
            launcherPaused: 'الإعدادات واقفة مؤقتاً',
            launcherTooltip: 'فتح إعدادات Power Suite (Alt+Shift+S)',
            nextPresetTooltip: 'الـ Preset اللي بعده (Alt+Shift+P)',
            captureTooltip: 'احفظ إعدادات الصفحة دلوقتي كـ Preset',
            presetSwitchTooltip: (n, name) => `بدّل لـ ${name} (Alt+Shift+${n})`,
            secPresets: 'الـ Presets',
            activePresetLabel: 'الـ Preset الشغّال',
            presetNameLabel: 'اسم الـ Preset',
            presetDefaultBadge: 'الأساسي',
            newPresetBtn: '+ Preset جديد',
            saveFromPageBtn: 'احفظ إعدادات الصفحة → Preset',
            saveAsNewFromPageBtn: '+ احفظ إعدادات الصفحة كـ Preset جديد',
            updateActiveFromPageBtn: 'حدّث الـ Preset الشغّال',
            nextPresetBtn: 'التالي ↻',
            deletePresetBtn: 'مسح',
            presetShortcutsHint: 'الاختصارات: Alt+Shift+1..3 (اختيار مباشر) · Alt+Shift+P (التالي)',
            secDefaults: 'إعدادات AI Studio الأساسية',
            secGeminiDefaults: 'إعدادات Gemini الأساسية',
            enableDefaultsTitle: 'تطبيق الـ Preset الشغّال (AI Studio)',
            enableDefaultsDesc: 'بيثبّت الـ Model والـ Thinking Level والـ Grounding بتوع الـ Preset ده لما تعمل Refresh أو تفتح شات جديد.',
            enableGeminiTitle: 'تطبيق الـ Preset الشغّال (Gemini)',
            enableGeminiDesc: 'بيثبّت وضع Chat/Task والـ Model والـ Thinking Level والأدوات أوتوماتيك في أي شات Gemini جديد.',
            defaultModelLabel: 'Model',
            searchPlaceholder: 'دوّر على Model بالاسم أو الـ slug...',
            refreshList: 'تحديث القائمة',
            loading: 'بيحمّل...',
            noModelsOnPage: 'مفيش موديلات مطابقة. دوس "تحديث القائمة" عشان يسحبهم.',
            openAiStudioForModels: 'افتح aistudio.google.com عشان يقرأ قائمة الموديلات.',
            thinkingLabel: 'Thinking Level',
            scanAll: 'Scan All Models',
            detectingLevels: 'بيشوف مستويات الموديل ده…',
            levelsSavedSuffix: '(متحفظ — اختاره أو اعمل Scan All)',
            levelsUnknown: 'مش معروف (اختاره في AI Studio أو دوس Scan All)',
            stickyTitle: 'احفظ آخر اختيار أوتوماتيك (Sticky Sync)',
            stickyDesc: 'لما تغيّر الـ Model أو الـ Thinking Level بإيدك، بيتحدث في الـ Preset الشغّال أوتوماتيك.',
            groundingTitle: 'Google Search Grounding',
            groundingDesc: 'اختار تخلي Google Search Grounding شغّال (On) ولا مقفول (Off) ولا تسيبه زي AI Studio.',
            groundingDefault: 'زي ما هو',
            groundingOn: 'On',
            groundingOff: 'Off',
            geminiModeLabel: 'وضع البداية (الشاتات الجديدة)',
            geminiModeChat: 'Chat',
            geminiModeTask: 'Task',
            geminiChatDefaultTitle: 'إعدادات Chat الأساسية',
            geminiTaskDefaultTitle: 'إعدادات Task الأساسية',
            geminiToolLabel: 'أداة زرار + (في وضع Chat)',
            geminiToolNone: 'من غير أداة (None)',
            geminiPersonalIntelLabel: 'Personal Intelligence',
            geminiTaskSwitchLabel: 'لما تبدّل بإيدك لـ Task',
            geminiChatSwitchLabel: 'لما تبدّل بإيدك لـ Chat',
            geminiKeepCurrent: 'سيب اللي مفتوح',
            geminiSwitchToTaskDefault: 'بدّل لأساسي Task',
            geminiSwitchToChatDefault: 'بدّل لأساسي Chat',
            fallbackModelsLabel: 'ترتيب البدائل (Fallback) لو مقفول',
            addFallbackOption: '+ ضيف موديل بديل…',
            restrictedTag: 'مقفول',
            paidTag: 'مدفوع',
            allowPaidTitle: 'اسمح بالموديلات المدفوعة (Paid) في الأكونت ده',
            allowPaidDesc: 'شغّله بس لو الأكونت مربوط بـ API key مدفوع؛ غير كده الإضافة هتحوّل أوتوماتيك لموديل مجاني متاح.',
            autoFallbackNote: 'لو الموديل الأساسي والبدائل مش شغالين، الإضافة بتختار موديل مجاني متاح أوتوماتيك من غير ما تبوّظ الـ Preset.',
            scopeLabel: 'طبّق التعديل على',
            scopeTierBtn: 'نفس الباقة دي بس',
            scopeGlobalBtn: 'كل الأكونتات',
            scopeTierDesc: (n) => `بيتحفظ للأكونتات اللي عندها نفس الـ ${n} موديل المفتوحة بس`,
            scopeGlobalDesc: 'بيحدّث الأساسي العام لكل الأكونتات لما يكون متاح',
            tierOverrideBadge: 'متخصص للباقة دي',
            resetTierOverride: 'ارجع للعام',
            toastModelRestrictedKeep: (name) => `موديل ${name} مقفول في الأكونت ده — سايبين المفتوح دلوقتي.`,
            toastModelFallback: (wanted, used) => `موديل ${wanted} مقفول — شغّلنا البديل: ${used}.`,
            toastOptionRestricted: (opt) => `خيار ${opt} مقفول أو مش متاح في الأكونت ده.`,
            toastTierOverrideReset: 'رجّعنا الإعداد العام بدل تخصيص الباقة.',
            showLauncherTitle: 'إظهار الزرار العائم (Quick-Settings Pill)',
            showLauncherDesc: 'بيظهر شريط صغير تحت عاليمين مع أزرار الـ Presets (تقدر تفتح الإعدادات بـ Alt+Shift+S أو من قائمة Tampermonkey).',
            secSwitcher: 'تبديل أكونتات Google (Account Switcher)',
            enableSwitcherTitle: 'تبديل الأكونت أوتوماتيك لو اللينك مقفول',
            enableSwitcherDesc: 'بيجرّب كل أكونتات Google المفتوحة (/u/0/, /u/1/, …) أوتوماتيك لو لينك AI Studio أو Gemini مش فاتح، وبيحفظ الأكونت الصح في الـ Cache.',
            cachedMappingsHint: 'الأكونتات المحفوظة للينكات (Cache)',
            clearCache: 'مسح Cache الأكونتات',
            footerHint: 'بيتحفظ أوتوماتيك · Alt+Shift+S',
            applyNow: 'طبّق دلوقتي',
            done: 'تمام',
            closeSettingsAria: 'قفل الإعدادات',
            closeNoticeAria: 'قفل التنبيه',
            toastModelsLoaded: (n) => `اتحمّل ${n} موديل.`,
            toastModelsFailed: 'معرفش يقرأ الموديلات من الصفحة دي.',
            toastScanDone: (n) => `عمل Scan لـ ${n} موديل وحفظ الـ Thinking Levels.`,
            toastCacheCleared: 'اتمسح الـ Cache بتاع الأكونتات.',
            toastModelUpdated: (name) => `اتحدّث الـ Model في الـ Preset: ${name}`,
            toastThinkingUpdated: (lvl) => `اتحدّث الـ Thinking Level في الـ Preset: ${lvl}`,
            toastSwitchedAccount: (idx) => `اتبدّل لأكونت Google رقم /u/${idx}/`,
            toastOpenChatFirst: 'افتح شات في AI Studio الأول عشان يعمل Scan.',
            toastPresetSwitched: (idx, p) => {
                const mName = p.mode === 'task' ? (p.taskModelName || p.modelName) : (p.chatModelName || p.modelName);
                return `Preset ${idx} (${p.name}): ${mName}${p.mode === 'task' ? ' · Task' : ` · ${p.thinkingLevel}`}`;
            },
            toastPresetCreated: (name) => `اتعمل ${name}`,
            toastPresetUpdatedFromPage: (name) => `اتحدّث ${name} من الصفحة الحالية`,
            toastPresetCaptureFailed: 'معرفش يقرأ الـ Model المفتوح من الصفحة.',
            toastPresetDeleted: 'اتمسح الـ Preset.',
            scanPreparing: 'بيجهّز فحص الموديلات…',
            scanReading: 'بيقرأ قائمة الموديلات…',
            scanStep: (i, total, name) => `بيفحص (${i}/${total}): ${name}`,
            scanRestoring: 'بيرجّع الموديل الأصلي…',
            cancel: 'إلغاء',
            deniedTitle: 'مفيش ولا أكونت فتح اللينك',
            deniedSubtitle: (tried) => `جرّبنا: ${tried}`,
            deniedBody: 'الاسكربت جرّب كل أكونتات Google المفتوحة على المتصفح ده، ومفيش ولا واحد معاه صلاحية يفتح اللينك.',
            deniedReason1Title: 'مش عامل Login: ',
            deniedReason1Body: 'أكونت Google اللي معاه الصلاحية مش متسجل على البروفايل ده.',
            deniedReason2Title: 'اتمسح أو اتقفل: ',
            deniedReason2Body: 'الشات أو الـ Prompt اتمسح أو صاحبه لغى الـ Share.',
            retryFromZero: 'جرّب تاني من /u/0/',
            dismiss: 'قفل',
            menuOpen: 'فتح إعدادات Power Suite',
            menuApply: 'تطبيق الـ Preset الشغّال دلوقتي',
            menuNextPreset: 'تبديل للـ Preset اللي بعده (Alt+Shift+P)',
            menuScan: 'فحص كل الموديلات (AI Studio)'
        },
        es: {
            dir: "ltr",
            langLabel: "Idioma",
            subtitleAi: "Presets de AI Studio · Thinking Level · Cambio de cuenta",
            subtitleGemini: "Presets de Gemini · Chat/Task · Herramientas · Cambio de cuenta",
            launcherPaused: "Valores predeterminados en pausa",
            launcherTooltip: "Abrir ajustes de Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Siguiente preset (Alt+Shift+P)",
            captureTooltip: "Guardar ajustes actuales de la página como Preset",
            presetSwitchTooltip: (n, name) => `Cambiar a ${name} (Alt+Shift+${n})`,
            secPresets: "Presets",
            activePresetLabel: "Preset activo",
            presetNameLabel: "Nombre del preset",
            presetDefaultBadge: "Predeterminado",
            newPresetBtn: "+ Nuevo preset",
            saveFromPageBtn: "Guardar UI de página → Preset",
            saveAsNewFromPageBtn: "+ Guardar UI como nuevo preset",
            updateActiveFromPageBtn: "Actualizar preset activo",
            nextPresetBtn: "Siguiente ↻",
            deletePresetBtn: "Eliminar",
            presetShortcutsHint: "Atajos: Alt+Shift+1..3 (ir directo) · Alt+Shift+P (siguiente)",
            secDefaults: "Valores de AI Studio",
            secGeminiDefaults: "Valores de Gemini Web",
            enableDefaultsTitle: "Autoaplicar preset activo (AI Studio)",
            enableDefaultsDesc: "Aplica el preset activo (modelo, Thinking Level y Grounding) al recargar y en nuevos chats.",
            enableGeminiTitle: "Autoaplicar preset activo (Gemini)",
            enableGeminiDesc: "Aplica el modo Chat/Task, modelo, Thinking Level y herramientas en nuevos chats de Gemini.",
            defaultModelLabel: "Modelo",
            searchPlaceholder: "Buscar modelos por nombre o slug...",
            refreshList: "Actualizar lista",
            loading: "Cargando...",
            noModelsOnPage: "No se encontraron modelos. Haz clic en \"Actualizar lista\" para leer AI Studio.",
            openAiStudioForModels: "Abre aistudio.google.com para cargar la lista de modelos.",
            thinkingLabel: "Thinking Level",
            scanAll: "Escanear todos los modelos",
            detectingLevels: "Detectando niveles para este modelo…",
            levelsSavedSuffix: "(guardado — selecciona o Escanea todos)",
            levelsUnknown: "Desconocido (selecciona en AI Studio o Escanea todos)",
            stickyTitle: "Recordar última selección (Sticky Sync)",
            stickyDesc: "Cuando cambias manualmente el modelo o Thinking Level, actualiza automáticamente el preset activo.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Controla si Grounding with Google Search queda activado, desactivado o por defecto de AI Studio.",
            groundingDefault: "Predeterminado",
            groundingOn: "Activado",
            groundingOff: "Desactivado",
            geminiModeLabel: "Modo inicial (nuevos chats)",
            geminiChatDefaultTitle: "Predeterminado de Chat",
            geminiTaskDefaultTitle: "Predeterminado de Task",
            geminiToolLabel: "Herramienta del menú + (modo Chat)",
            geminiToolNone: "Ninguna",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Al cambiar manualmente a Task",
            geminiChatSwitchLabel: "Al cambiar manualmente a Chat",
            geminiKeepCurrent: "Mantener actual",
            geminiSwitchToTaskDefault: "Cambiar a predeterminado de Task",
            geminiSwitchToChatDefault: "Cambiar a predeterminado de Chat",
            fallbackModelsLabel: "Orden de respaldo (si está restringido)",
            addFallbackOption: "+ Añadir modelo de respaldo…",
            restrictedTag: "Restringido",
            scopeLabel: "Aplicar cambios a",
            scopeTierBtn: "Solo este nivel",
            scopeGlobalBtn: "Todas las cuentas",
            scopeTierDesc: (n) => `Guarda solo para cuentas con estos ${n} modelos desbloqueados`,
            scopeGlobalDesc: "Actualiza el valor global en todas las cuentas donde esté disponible",
            tierOverrideBadge: "Anulación por nivel activa",
            resetTierOverride: "Usar global",
            toastModelRestrictedKeep: (name) => `${name} está restringido en esta cuenta — se mantiene el modelo actual.`,
            toastModelFallback: (wanted, used) => `${wanted} está restringido — usando respaldo: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} está restringido o no disponible en esta cuenta.`,
            toastTierOverrideReset: "Anulación por nivel borrada; usando el preset global.",
            showLauncherTitle: "Mostrar píldora flotante de ajustes rápidos",
            showLauncherDesc: "Muestra la píldora inferior derecha y botones rápidos (siempre accesible vía Alt+Shift+S o menú Tampermonkey).",
            secSwitcher: "Selector de cuentas de Google",
            enableSwitcherTitle: "Cambiar automáticamente en enlaces restringidos",
            enableSwitcherDesc: "Prueba automáticamente todas las cuentas de Google iniciadas (/u/0/, /u/1/, …) cuando un prompt o chat no tiene acceso y guarda la cuenta que funciona.",
            cachedMappingsHint: "Asociaciones guardadas prompt → cuenta",
            clearCache: "Limpiar caché de cuentas",
            footerHint: "Guardado automático · Alt+Shift+S",
            applyNow: "Aplicar ahora",
            done: "Listo",
            closeSettingsAria: "Cerrar ajustes",
            closeNoticeAria: "Cerrar aviso",
            toastModelsLoaded: (n) => `Se cargaron ${n} modelos.`,
            toastModelsFailed: "No se pudo leer la lista de modelos en esta página.",
            toastScanDone: (n) => `Se escanearon ${n} modelos y se guardaron sus Thinking Levels.`,
            toastCacheCleared: "Caché de enlaces de cuentas borrada.",
            toastModelUpdated: (name) => `Modelo del preset actualizado: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level del preset actualizado: ${lvl}`,
            toastSwitchedAccount: (idx) => `Cambiado a la cuenta de Google /u/${idx}/`,
            toastOpenChatFirst: "Abre primero un chat de AI Studio para escanear los modelos.",
            toastPresetCreated: (name) => `Creado ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} actualizado desde la página actual`,
            toastPresetCaptureFailed: "No se pudo leer el modelo activo desde la página.",
            toastPresetDeleted: "Preset eliminado.",
            scanPreparing: "Preparando escaneo de modelos…",
            scanReading: "Leyendo catálogo de modelos…",
            scanStep: (i, total, name) => `Escaneando (${i}/${total}): ${name}`,
            scanRestoring: "Restaurando modelo original…",
            cancel: "Cancelar",
            deniedTitle: "Acceso denegado en todas las cuentas",
            deniedSubtitle: (tried) => `Se probó ${tried}`,
            deniedBody: "Power Suite comprobó todas las cuentas de Google iniciadas en este perfil del navegador y ninguna pudo abrir este enlace.",
            deniedReason1Title: "Sin sesión iniciada: ",
            deniedReason1Body: "La cuenta de Google propietaria o con acceso a este elemento no ha iniciado sesión en este perfil.",
            deniedReason2Title: "Eliminado o sin permiso: ",
            deniedReason2Body: "El prompt o la conversación fue eliminado, o se revocaron los permisos para compartir.",
            retryFromZero: "Reintentar desde /u/0/",
            dismiss: "Cerrar",
            menuOpen: "Abrir ajustes de Power Suite",
            menuApply: "Aplicar preset activo ahora",
            menuNextPreset: "Cambiar al siguiente preset (Alt+Shift+P)",
            menuScan: "Escanear Thinking Levels de todos los modelos (AI Studio)"
        },
        fr: {
            dir: "ltr",
            langLabel: "Langue",
            subtitleAi: "Préréglages AI Studio · Thinking Level · Changement de compte",
            subtitleGemini: "Préréglages Gemini · Chat/Task · Outils · Changement de compte",
            launcherPaused: "Valeurs par défaut en pause",
            launcherTooltip: "Ouvrir les paramètres Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Préréglage suivant (Alt+Shift+P)",
            captureTooltip: "Enregistrer les réglages actuels de la page comme préréglage",
            presetSwitchTooltip: (n, name) => `Passer à ${name} (Alt+Shift+${n})`,
            secPresets: "Préréglages",
            activePresetLabel: "Préréglage actif",
            presetNameLabel: "Nom du préréglage",
            presetDefaultBadge: "Par défaut",
            newPresetBtn: "+ Nouveau préréglage",
            saveFromPageBtn: "Enregistrer UI de la page → Préréglage",
            saveAsNewFromPageBtn: "+ Enregistrer UI comme nouveau",
            updateActiveFromPageBtn: "Mettre à jour le préréglage actif",
            nextPresetBtn: "Suivant ↻",
            deletePresetBtn: "Supprimer",
            presetShortcutsHint: "Raccourcis : Alt+Shift+1..3 (accès direct) · Alt+Shift+P (suivant)",
            secDefaults: "Paramètres AI Studio",
            secGeminiDefaults: "Paramètres Gemini Web",
            enableDefaultsTitle: "Appliquer auto. le préréglage actif (AI Studio)",
            enableDefaultsDesc: "Applique le préréglage actif (modèle, Thinking Level et Grounding) au rechargement et aux nouveaux chats.",
            enableGeminiTitle: "Appliquer auto. le préréglage actif (Gemini)",
            enableGeminiDesc: "Applique le mode Chat/Task, le modèle, le Thinking Level et les outils sur les nouveaux chats Gemini.",
            defaultModelLabel: "Modèle",
            searchPlaceholder: "Rechercher un modèle par nom ou slug...",
            refreshList: "Actualiser la liste",
            loading: "Chargement...",
            noModelsOnPage: "Aucun modèle trouvé. Cliquez sur « Actualiser la liste » pour lire AI Studio.",
            openAiStudioForModels: "Ouvrez aistudio.google.com pour charger la liste des modèles.",
            thinkingLabel: "Thinking Level",
            scanAll: "Scanner tous les modèles",
            detectingLevels: "Détection des niveaux pour ce modèle…",
            levelsSavedSuffix: "(enregistré — sélectionnez ou Scanner tout)",
            levelsUnknown: "Inconnu (sélectionnez sur AI Studio ou Scanner tout)",
            stickyTitle: "Mémoriser le dernier choix (Sticky Sync)",
            stickyDesc: "Lorsque vous modifiez manuellement le modèle ou le Thinking Level, met à jour le préréglage actif.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Contrôle si Grounding with Google Search est activé, désactivé ou laissé par défaut.",
            groundingDefault: "Par défaut",
            groundingOn: "Activé",
            groundingOff: "Désactivé",
            geminiModeLabel: "Mode au démarrage (nouveaux chats)",
            geminiChatDefaultTitle: "Par défaut (Chat)",
            geminiTaskDefaultTitle: "Par défaut (Task)",
            geminiToolLabel: "Outil du menu + (mode Chat)",
            geminiToolNone: "Aucun",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Lors du passage manuel à Task",
            geminiChatSwitchLabel: "Lors du passage manuel à Chat",
            geminiKeepCurrent: "Garder l’actuel",
            geminiSwitchToTaskDefault: "Passer au défaut Task",
            geminiSwitchToChatDefault: "Passer au défaut Chat",
            fallbackModelsLabel: "Ordre de repli (si restreint)",
            addFallbackOption: "+ Ajouter un modèle de repli…",
            restrictedTag: "Restreint",
            scopeLabel: "Appliquer les modifications à",
            scopeTierBtn: "Ce palier uniquement",
            scopeGlobalBtn: "Tous les comptes",
            scopeTierDesc: (n) => `Enregistre uniquement pour les comptes ayant ces ${n} modèles débloqués`,
            scopeGlobalDesc: "Met à jour le réglage global sur tous les comptes disponibles",
            tierOverrideBadge: "Surcharge de palier active",
            resetTierOverride: "Utiliser global",
            toastModelRestrictedKeep: (name) => `${name} est restreint sur ce compte — modèle actuel conservé.`,
            toastModelFallback: (wanted, used) => `${wanted} est restreint — repli utilisé : ${used}.`,
            toastOptionRestricted: (opt) => `${opt} est restreint ou indisponible sur ce compte.`,
            toastTierOverrideReset: "Surcharge de palier effacée ; préréglage global utilisé.",
            showLauncherTitle: "Afficher la pilule flottante d’accès rapide",
            showLauncherDesc: "Affiche la pilule en bas à droite et les raccourcis de préréglages (toujours accessible via Alt+Shift+S ou le menu Tampermonkey).",
            secSwitcher: "Sélecteur de compte Google",
            enableSwitcherTitle: "Basculer auto. sur les liens restreints",
            enableSwitcherDesc: "Teste automatiquement tous les comptes Google connectés (/u/0/, /u/1/, …) lorsqu’un lien est restreint et mémorise le bon compte.",
            cachedMappingsHint: "Associations en cache prompt → compte",
            clearCache: "Vider le cache des comptes",
            footerHint: "Enregistré automatiquement · Alt+Shift+S",
            applyNow: "Appliquer",
            done: "Terminé",
            closeSettingsAria: "Fermer les paramètres",
            closeNoticeAria: "Fermer la notification",
            toastModelsLoaded: (n) => `${n} modèles chargés.`,
            toastModelsFailed: "Impossible de lire la liste des modèles sur cette page.",
            toastScanDone: (n) => `${n} modèles scannés et Thinking Levels enregistrés.`,
            toastCacheCleared: "Cache des liens de comptes vidé.",
            toastModelUpdated: (name) => `Modèle du préréglage mis à jour : ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level du préréglage mis à jour : ${lvl}`,
            toastSwitchedAccount: (idx) => `Basculé vers le compte Google /u/${idx}/`,
            toastOpenChatFirst: "Ouvrez d’abord une vue de chat AI Studio pour scanner les modèles.",
            toastPresetCreated: (name) => `Créé : ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} mis à jour depuis la page actuelle`,
            toastPresetCaptureFailed: "Impossible de lire le modèle actif depuis la page.",
            toastPresetDeleted: "Préréglage supprimé.",
            scanPreparing: "Préparation du scan des modèles…",
            scanReading: "Lecture du catalogue des modèles…",
            scanStep: (i, total, name) => `Scan (${i}/${total}) : ${name}`,
            scanRestoring: "Restauration du modèle d’origine…",
            cancel: "Annuler",
            deniedTitle: "Accès refusé sur tous les comptes",
            deniedSubtitle: (tried) => `Essayé : ${tried}`,
            deniedBody: "Power Suite a vérifié chaque compte Google connecté sur ce profil de navigateur et aucun n’a pu ouvrir ce lien.",
            deniedReason1Title: "Non connecté : ",
            deniedReason1Body: "Le compte Google propriétaire ou ayant accès à cet élément n’est pas connecté sur ce profil.",
            deniedReason2Title: "Supprimé ou non partagé : ",
            deniedReason2Body: "Le prompt ou la conversation a été supprimé, ou les autorisations de partage ont été révoquées.",
            retryFromZero: "Réessayer depuis /u/0/",
            dismiss: "Fermer",
            menuOpen: "Ouvrir les paramètres Power Suite",
            menuApply: "Appliquer le préréglage actif",
            menuNextPreset: "Préréglage suivant (Alt+Shift+P)",
            menuScan: "Scanner tous les Thinking Levels (AI Studio)"
        },
        de: {
            dir: "ltr",
            langLabel: "Sprache",
            subtitleAi: "AI Studio Presets · Thinking Level · Kontowechsel",
            subtitleGemini: "Gemini Presets · Chat/Task · Tools · Kontowechsel",
            launcherPaused: "Standards pausiert",
            launcherTooltip: "Power Suite-Einstellungen öffnen (Alt+Shift+S)",
            nextPresetTooltip: "Nächstes Preset (Alt+Shift+P)",
            captureTooltip: "Aktuelle Seiteneinstellungen als Preset speichern",
            presetSwitchTooltip: (n, name) => `Zu ${name} wechseln (Alt+Shift+${n})`,
            secPresets: "Presets",
            activePresetLabel: "Aktives Preset",
            presetNameLabel: "Preset-Name",
            presetDefaultBadge: "Standard",
            newPresetBtn: "+ Neues Preset",
            saveFromPageBtn: "Seiten-UI speichern → Preset",
            saveAsNewFromPageBtn: "+ Seiten-UI als neu speichern",
            updateActiveFromPageBtn: "Aktives Preset aktualisieren",
            nextPresetBtn: "Nächstes ↻",
            deletePresetBtn: "Löschen",
            presetShortcutsHint: "Tastenkürzel: Alt+Shift+1..3 (direkt) · Alt+Shift+P (weiter)",
            secDefaults: "AI Studio-Standards",
            secGeminiDefaults: "Gemini Web-Standards",
            enableDefaultsTitle: "Aktives Preset automatisch anwenden (AI Studio)",
            enableDefaultsDesc: "Wendet das aktive Preset (Modell, Thinking Level & Grounding) beim Neuladen und bei neuen Chats an.",
            enableGeminiTitle: "Aktives Preset automatisch anwenden (Gemini)",
            enableGeminiDesc: "Wendet Chat/Task-Modus, Modell, Thinking Level und Tools in neuen Gemini-Chats an.",
            defaultModelLabel: "Modell",
            searchPlaceholder: "Modelle nach Name oder Slug suchen...",
            refreshList: "Liste aktualisieren",
            loading: "Wird geladen...",
            noModelsOnPage: "Keine passenden Modelle gefunden. Klicke auf „Liste aktualisieren“, um AI Studio auszulesen.",
            openAiStudioForModels: "Öffne aistudio.google.com, um die Modellliste zu laden.",
            thinkingLabel: "Thinking Level",
            scanAll: "Alle Modelle scannen",
            detectingLevels: "Stufen für dieses Modell werden erkannt…",
            levelsSavedSuffix: "(gespeichert — wählen oder Alle scannen)",
            levelsUnknown: "Unbekannt (in AI Studio wählen oder Alle scannen)",
            stickyTitle: "Letzte Auswahl merken (Sticky Sync)",
            stickyDesc: "Aktualisiert das aktive Preset automatisch, wenn du Modell oder Thinking Level manuell änderst.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Legt fest, ob Grounding with Google Search ein-, ausgeschaltet oder auf AI Studio-Standard bleibt.",
            groundingDefault: "Standard",
            groundingOn: "Ein",
            groundingOff: "Aus",
            geminiModeLabel: "Startmodus (Neue Chats)",
            geminiChatDefaultTitle: "Chat-Standard",
            geminiTaskDefaultTitle: "Task-Standard",
            geminiToolLabel: "+ Menü-Tool (Chat-Modus)",
            geminiToolNone: "Keins",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Beim manuellen Wechsel zu Task",
            geminiChatSwitchLabel: "Beim manuellen Wechsel zu Chat",
            geminiKeepCurrent: "Aktuelles behalten",
            geminiSwitchToTaskDefault: "Zu Task-Standard wechseln",
            geminiSwitchToChatDefault: "Zu Chat-Standard wechseln",
            fallbackModelsLabel: "Fallback-Reihenfolge (falls eingeschränkt)",
            addFallbackOption: "+ Fallback-Modell hinzufügen…",
            restrictedTag: "Eingeschränkt",
            scopeLabel: "Änderungen anwenden auf",
            scopeTierBtn: "Nur diese Stufe",
            scopeGlobalBtn: "Alle Konten",
            scopeTierDesc: (n) => `Speichert nur für Konten mit diesen ${n} freigeschalteten Modellen`,
            scopeGlobalDesc: "Aktualisiert den globalen Standard für alle Konten, wo verfügbar",
            tierOverrideBadge: "Stufen-Überschreibung aktiv",
            resetTierOverride: "Global nutzen",
            toastModelRestrictedKeep: (name) => `${name} ist in diesem Konto eingeschränkt — aktuelles Modell wird beibehalten.`,
            toastModelFallback: (wanted, used) => `${wanted} ist eingeschränkt — Fallback aktiv: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} ist in diesem Konto eingeschränkt oder nicht verfügbar.`,
            toastTierOverrideReset: "Stufen-Überschreibung gelöscht; globales Preset aktiv.",
            showLauncherTitle: "Schwebende Schnellzugriffs-Leiste anzeigen",
            showLauncherDesc: "Zeigt die Leiste unten rechts mit Preset-Buttons (jederzeit über Alt+Shift+S oder das Tampermonkey-Menü erreichbar).",
            secSwitcher: "Google-Kontowechsler",
            enableSwitcherTitle: "Eingeschränkte Links automatisch wechseln",
            enableSwitcherDesc: "Probiert automatisch alle angemeldeten Google-Konten (/u/0/, /u/1/, …), wenn der Zugriff fehlt, und speichert das funktionierende Konto.",
            cachedMappingsHint: "Zwischengespeicherte Prompt → Konto-Zuordnungen",
            clearCache: "Konto-Cache leeren",
            footerHint: "Automatisch gespeichert · Alt+Shift+S",
            applyNow: "Jetzt anwenden",
            done: "Fertig",
            closeSettingsAria: "Einstellungen schließen",
            closeNoticeAria: "Hinweis schließen",
            toastModelsLoaded: (n) => `${n} Modelle geladen.`,
            toastModelsFailed: "Modellliste konnte auf dieser Seite nicht gelesen werden.",
            toastScanDone: (n) => `${n} Modelle gescannt und Thinking Levels gespeichert.`,
            toastCacheCleared: "Konto-Link-Cache geleert.",
            toastModelUpdated: (name) => `Preset-Modell aktualisiert: ${name}`,
            toastThinkingUpdated: (lvl) => `Preset Thinking Level aktualisiert: ${lvl}`,
            toastSwitchedAccount: (idx) => `Zu Google-Konto /u/${idx}/ gewechselt`,
            toastOpenChatFirst: "Öffne zuerst einen AI Studio-Chat, um Modelle zu scannen.",
            toastPresetCreated: (name) => `${name} erstellt`,
            toastPresetUpdatedFromPage: (name) => `${name} von der aktuellen Seite aktualisiert`,
            toastPresetCaptureFailed: "Aktives Modell konnte nicht von der Seite gelesen werden.",
            toastPresetDeleted: "Preset gelöscht.",
            scanPreparing: "Modellscan wird vorbereitet…",
            scanReading: "Modellkatalog wird gelesen…",
            scanStep: (i, total, name) => `Scanne (${i}/${total}): ${name}`,
            scanRestoring: "Ursprüngliches Modell wird wiederhergestellt…",
            cancel: "Abbrechen",
            deniedTitle: "Zugriff mit allen Konten verweigert",
            deniedSubtitle: (tried) => `Getestet: ${tried}`,
            deniedBody: "Power Suite hat jedes angemeldete Google-Konto in diesem Browserprofil geprüft, aber keines konnte diesen Link öffnen.",
            deniedReason1Title: "Nicht angemeldet: ",
            deniedReason1Body: "Das berechtigte Google-Konto ist in diesem Browserprofil nicht angemeldet.",
            deniedReason2Title: "Gelöscht oder nicht freigegeben: ",
            deniedReason2Body: "Der Prompt bzw. Chat wurde gelöscht oder die Freigabe wurde widerrufen.",
            retryFromZero: "Ab /u/0/ erneut versuchen",
            dismiss: "Schließen",
            menuOpen: "Power Suite-Einstellungen öffnen",
            menuApply: "Aktives Preset jetzt anwenden",
            menuNextPreset: "Zum nächsten Preset wechseln (Alt+Shift+P)",
            menuScan: "Alle Modell-Thinking Levels scannen (AI Studio)"
        },
        pt: {
            dir: "ltr",
            langLabel: "Idioma",
            subtitleAi: "Presets do AI Studio · Thinking Level · Troca de conta",
            subtitleGemini: "Presets do Gemini · Chat/Task · Ferramentas · Troca de conta",
            launcherPaused: "Padrões pausados",
            launcherTooltip: "Abrir configurações do Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Próximo preset (Alt+Shift+P)",
            captureTooltip: "Salvar configurações atuais da página como Preset",
            presetSwitchTooltip: (n, name) => `Mudar para ${name} (Alt+Shift+${n})`,
            secPresets: "Presets",
            activePresetLabel: "Preset ativo",
            presetNameLabel: "Nome do preset",
            presetDefaultBadge: "Padrão",
            newPresetBtn: "+ Novo preset",
            saveFromPageBtn: "Salvar UI da página → Preset",
            saveAsNewFromPageBtn: "+ Salvar UI como novo",
            updateActiveFromPageBtn: "Atualizar preset ativo",
            nextPresetBtn: "Próximo ↻",
            deletePresetBtn: "Excluir",
            presetShortcutsHint: "Atalhos: Alt+Shift+1..3 (ir direto) · Alt+Shift+P (próximo)",
            secDefaults: "Padrões do AI Studio",
            secGeminiDefaults: "Padrões do Gemini Web",
            enableDefaultsTitle: "Aplicar preset ativo automaticamente (AI Studio)",
            enableDefaultsDesc: "Aplica o preset ativo (modelo, Thinking Level e Grounding) ao recarregar e em novos chats.",
            enableGeminiTitle: "Aplicar preset ativo automaticamente (Gemini)",
            enableGeminiDesc: "Aplica modo Chat/Task, modelo, Thinking Level e ferramentas em novos chats do Gemini.",
            defaultModelLabel: "Modelo",
            searchPlaceholder: "Buscar modelos por nome ou slug...",
            refreshList: "Atualizar lista",
            loading: "Carregando...",
            noModelsOnPage: "Nenhum modelo encontrado. Clique em \"Atualizar lista\" para ler o AI Studio.",
            openAiStudioForModels: "Abra aistudio.google.com para carregar a lista de modelos.",
            thinkingLabel: "Thinking Level",
            scanAll: "Escanear todos os modelos",
            detectingLevels: "Detectando níveis para este modelo…",
            levelsSavedSuffix: "(salvo — selecione ou Escanear todos)",
            levelsUnknown: "Desconhecido (selecione no AI Studio ou Escanear todos)",
            stickyTitle: "Lembrar última seleção (Sticky Sync)",
            stickyDesc: "Ao alterar manualmente o modelo ou Thinking Level, atualiza automaticamente o preset ativo.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Controla se o Grounding with Google Search fica Ligado, Desligado ou no padrão do AI Studio.",
            groundingDefault: "Padrão",
            groundingOn: "Ligado",
            groundingOff: "Desligado",
            geminiModeLabel: "Modo inicial (novos chats)",
            geminiChatDefaultTitle: "Padrão de Chat",
            geminiTaskDefaultTitle: "Padrão de Task",
            geminiToolLabel: "Ferramenta do menu + (modo Chat)",
            geminiToolNone: "Nenhuma",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Ao alternar manualmente para Task",
            geminiChatSwitchLabel: "Ao alternar manualmente para Chat",
            geminiKeepCurrent: "Manter atual",
            geminiSwitchToTaskDefault: "Mudar para padrão de Task",
            geminiSwitchToChatDefault: "Mudar para padrão de Chat",
            fallbackModelsLabel: "Ordem de fallback (se restrito)",
            addFallbackOption: "+ Adicionar modelo de fallback…",
            restrictedTag: "Restrito",
            scopeLabel: "Aplicar edições a",
            scopeTierBtn: "Apenas este nível",
            scopeGlobalBtn: "Todas as contas",
            scopeTierDesc: (n) => `Salva apenas para contas com estes ${n} modelos desbloqueados`,
            scopeGlobalDesc: "Atualiza o padrão global em todas as contas disponíveis",
            tierOverrideBadge: "Substituição de nível ativa",
            resetTierOverride: "Usar global",
            toastModelRestrictedKeep: (name) => `${name} está restrito nesta conta — mantendo modelo atual.`,
            toastModelFallback: (wanted, used) => `${wanted} está restrito — usando fallback: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} está restrito ou indisponível nesta conta.`,
            toastTierOverrideReset: "Substituição de nível limpa; usando preset global.",
            showLauncherTitle: "Mostrar barra flutuante de acesso rápido",
            showLauncherDesc: "Exibe a barra inferior direita com botões de preset (sempre acessível via Alt+Shift+S ou menu Tampermonkey).",
            secSwitcher: "Alternador de contas Google",
            enableSwitcherTitle: "Alternar automaticamente links restritos",
            enableSwitcherDesc: "Testa automaticamente todas as contas Google conectadas (/u/0/, /u/1/, …) quando um link não tem acesso e salva a conta funcional.",
            cachedMappingsHint: "Mapeamentos em cache prompt → conta",
            clearCache: "Limpar cache de contas",
            footerHint: "Salvo automaticamente · Alt+Shift+S",
            applyNow: "Aplicar agora",
            done: "Concluído",
            closeSettingsAria: "Fechar configurações",
            closeNoticeAria: "Fechar aviso",
            toastModelsLoaded: (n) => `${n} modelos carregados.`,
            toastModelsFailed: "Não foi possível ler a lista de modelos nesta página.",
            toastScanDone: (n) => `${n} modelos escaneados e Thinking Levels salvos.`,
            toastCacheCleared: "Cache de links de contas limpo.",
            toastModelUpdated: (name) => `Modelo do preset atualizado: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level do preset atualizado: ${lvl}`,
            toastSwitchedAccount: (idx) => `Alterado para a conta Google /u/${idx}/`,
            toastOpenChatFirst: "Abra um chat do AI Studio primeiro para escanear os modelos.",
            toastPresetCreated: (name) => `${name} criado`,
            toastPresetUpdatedFromPage: (name) => `${name} atualizado da página atual`,
            toastPresetCaptureFailed: "Não foi possível ler o modelo ativo da página.",
            toastPresetDeleted: "Preset excluído.",
            scanPreparing: "Preparando escaneamento de modelos…",
            scanReading: "Lendo catálogo de modelos…",
            scanStep: (i, total, name) => `Escaneando (${i}/${total}): ${name}`,
            scanRestoring: "Restaurando modelo original…",
            cancel: "Cancelar",
            deniedTitle: "Acesso negado em todas as contas",
            deniedSubtitle: (tried) => `Tentado ${tried}`,
            deniedBody: "O Power Suite verificou todas as contas Google conectadas neste perfil do navegador e nenhuma conseguiu abrir este link.",
            deniedReason1Title: "Não conectado: ",
            deniedReason1Body: "A conta Google proprietária ou com acesso a este item não está conectada neste perfil.",
            deniedReason2Title: "Excluído ou não compartilhado: ",
            deniedReason2Body: "O prompt ou conversa foi excluído, ou as permissões de compartilhamento foram revogadas.",
            retryFromZero: "Tentar novamente de /u/0/",
            dismiss: "Dispensar",
            menuOpen: "Abrir configurações do Power Suite",
            menuApply: "Aplicar preset ativo agora",
            menuNextPreset: "Mudar para próximo preset (Alt+Shift+P)",
            menuScan: "Escanear Thinking Levels dos modelos (AI Studio)"
        },
        it: {
            dir: "ltr",
            langLabel: "Lingua",
            subtitleAi: "Preset AI Studio · Thinking Level · Cambio account",
            subtitleGemini: "Preset Gemini · Chat/Task · Strumenti · Cambio account",
            launcherPaused: "Predefiniti in pausa",
            launcherTooltip: "Apri impostazioni Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Preset successivo (Alt+Shift+P)",
            captureTooltip: "Salva impostazioni attuali della pagina come Preset",
            presetSwitchTooltip: (n, name) => `Passa a ${name} (Alt+Shift+${n})`,
            secPresets: "Preset",
            activePresetLabel: "Preset attivo",
            presetNameLabel: "Nome preset",
            presetDefaultBadge: "Predefinito",
            newPresetBtn: "+ Nuovo preset",
            saveFromPageBtn: "Salva UI pagina → Preset",
            saveAsNewFromPageBtn: "+ Salva UI come nuovo",
            updateActiveFromPageBtn: "Aggiorna preset attivo",
            nextPresetBtn: "Successivo ↻",
            deletePresetBtn: "Elimina",
            presetShortcutsHint: "Scorciatoie: Alt+Shift+1..3 (salta) · Alt+Shift+P (successivo)",
            secDefaults: "Predefiniti AI Studio",
            secGeminiDefaults: "Predefiniti Gemini Web",
            enableDefaultsTitle: "Applica automaticamente preset attivo (AI Studio)",
            enableDefaultsDesc: "Applica il preset attivo (modello, Thinking Level e Grounding) al ricaricamento e nelle nuove chat.",
            enableGeminiTitle: "Applica automaticamente preset attivo (Gemini)",
            enableGeminiDesc: "Applica modalità Chat/Task, modello, Thinking Level e strumenti nelle nuove chat Gemini.",
            defaultModelLabel: "Modello",
            searchPlaceholder: "Cerca modelli per nome o slug...",
            refreshList: "Aggiorna elenco",
            loading: "Caricamento...",
            noModelsOnPage: "Nessun modello trovato. Clicca \"Aggiorna elenco\" per leggere AI Studio.",
            openAiStudioForModels: "Apri aistudio.google.com per caricare l’elenco dei modelli.",
            thinkingLabel: "Thinking Level",
            scanAll: "Scansiona tutti i modelli",
            detectingLevels: "Rilevamento livelli per questo modello…",
            levelsSavedSuffix: "(salvato — seleziona o Scansiona tutti)",
            levelsUnknown: "Sconosciuto (seleziona su AI Studio o Scansiona tutti)",
            stickyTitle: "Ricorda ultima selezione (Sticky Sync)",
            stickyDesc: "Quando cambi manualmente modello o Thinking Level, aggiorna automaticamente il preset attivo.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Controlla se Grounding with Google Search è Attivo, Disattivato o predefinito AI Studio.",
            groundingDefault: "Predefinito",
            groundingOn: "Attivo",
            groundingOff: "Disattivato",
            geminiModeLabel: "Modalità iniziale (nuove chat)",
            geminiChatDefaultTitle: "Predefinito Chat",
            geminiTaskDefaultTitle: "Predefinito Task",
            geminiToolLabel: "Strumento menu + (modalità Chat)",
            geminiToolNone: "Nessuno",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Al passaggio manuale a Task",
            geminiChatSwitchLabel: "Al passaggio manuale a Chat",
            geminiKeepCurrent: "Mantieni attuale",
            geminiSwitchToTaskDefault: "Passa a predefinito Task",
            geminiSwitchToChatDefault: "Passa a predefinito Chat",
            fallbackModelsLabel: "Ordine di fallback (se limitato)",
            addFallbackOption: "+ Aggiungi modello di fallback…",
            restrictedTag: "Limitato",
            scopeLabel: "Applica modifiche a",
            scopeTierBtn: "Solo questo piano",
            scopeGlobalBtn: "Tutti gli account",
            scopeTierDesc: (n) => `Salva solo per gli account con questi ${n} modelli sbloccati`,
            scopeGlobalDesc: "Aggiorna il predefinito globale su tutti gli account disponibili",
            tierOverrideBadge: "Sovrascrittura piano attiva",
            resetTierOverride: "Usa globale",
            toastModelRestrictedKeep: (name) => `${name} è limitato su questo account — mantengo il modello attuale.`,
            toastModelFallback: (wanted, used) => `${wanted} è limitato — uso fallback: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} è limitato o non disponibile su questo account.`,
            toastTierOverrideReset: "Sovrascrittura piano rimossa; uso preset globale.",
            showLauncherTitle: "Mostra barra rapida flottante",
            showLauncherDesc: "Mostra la barra in basso a destra con i pulsanti preset (sempre accessibile via Alt+Shift+S o menu Tampermonkey).",
            secSwitcher: "Cambio account Google",
            enableSwitcherTitle: "Cambia account automaticamente sui link limitati",
            enableSwitcherDesc: "Prova automaticamente tutti gli account Google connessi (/u/0/, /u/1/, …) se manca l’accesso e salva l’account funzionante.",
            cachedMappingsHint: "Associazioni in cache prompt → account",
            clearCache: "Svuota cache account",
            footerHint: "Salvato automaticamente · Alt+Shift+S",
            applyNow: "Applica ora",
            done: "Fatto",
            closeSettingsAria: "Chiudi impostazioni",
            closeNoticeAria: "Chiudi avviso",
            toastModelsLoaded: (n) => `Caricati ${n} modelli.`,
            toastModelsFailed: "Impossibile leggere l’elenco dei modelli su questa pagina.",
            toastScanDone: (n) => `Scansionati ${n} modelli e salvati i Thinking Level.`,
            toastCacheCleared: "Cache link account svuotata.",
            toastModelUpdated: (name) => `Modello preset aggiornato: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level preset aggiornato: ${lvl}`,
            toastSwitchedAccount: (idx) => `Passato all’account Google /u/${idx}/`,
            toastOpenChatFirst: "Apri prima una chat AI Studio per scansionare i modelli.",
            toastPresetCreated: (name) => `Creato ${name}`,
            toastPresetUpdatedFromPage: (name) => `Aggiornato ${name} dalla pagina attuale`,
            toastPresetCaptureFailed: "Impossibile leggere il modello attivo dalla pagina.",
            toastPresetDeleted: "Preset eliminato.",
            scanPreparing: "Preparazione scansione modelli…",
            scanReading: "Lettura catalogo modelli…",
            scanStep: (i, total, name) => `Scansione (${i}/${total}): ${name}`,
            scanRestoring: "Ripristino modello originale…",
            cancel: "Annulla",
            deniedTitle: "Accesso negato su tutti gli account",
            deniedSubtitle: (tried) => `Provato ${tried}`,
            deniedBody: "Power Suite ha controllato ogni account Google connesso in questo profilo browser e nessuno ha potuto aprire il link.",
            deniedReason1Title: "Accesso non effettuato: ",
            deniedReason1Body: "L’account Google proprietario o autorizzato non è connesso su questo profilo.",
            deniedReason2Title: "Eliminato o non condiviso: ",
            deniedReason2Body: "Il prompt o la conversazione sono stati eliminati, oppure i permessi di condivisione sono stati revocati.",
            retryFromZero: "Riprova da /u/0/",
            dismiss: "Chiudi",
            menuOpen: "Apri impostazioni Power Suite",
            menuApply: "Applica preset attivo ora",
            menuNextPreset: "Passa al preset successivo (Alt+Shift+P)",
            menuScan: "Scansiona tutti i Thinking Level (AI Studio)"
        },
        ru: {
            dir: "ltr",
            langLabel: "Язык",
            subtitleAi: "Пресеты AI Studio · Thinking Level · Смена аккаунта",
            subtitleGemini: "Пресеты Gemini · Chat/Task · Инструменты · Смена аккаунта",
            launcherPaused: "Автонастройки на паузе",
            launcherTooltip: "Открыть настройки Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Следующий пресет (Alt+Shift+P)",
            captureTooltip: "Сохранить текущие настройки страницы как пресет",
            presetSwitchTooltip: (n, name) => `Переключиться на ${name} (Alt+Shift+${n})`,
            secPresets: "Пресеты",
            activePresetLabel: "Активный пресет",
            presetNameLabel: "Название пресета",
            presetDefaultBadge: "По умолчанию",
            newPresetBtn: "+ Новый пресет",
            saveFromPageBtn: "Сохранить со страницы → Пресет",
            saveAsNewFromPageBtn: "+ Сохранить со страницы как новый",
            updateActiveFromPageBtn: "Обновить активный пресет",
            nextPresetBtn: "Далее ↻",
            deletePresetBtn: "Удалить",
            presetShortcutsHint: "Клавиши: Alt+Shift+1..3 (выбор) · Alt+Shift+P (далее)",
            secDefaults: "Настройки AI Studio",
            secGeminiDefaults: "Настройки Gemini Web",
            enableDefaultsTitle: "Автоприменение активного пресета (AI Studio)",
            enableDefaultsDesc: "Применяет активный пресет (модель, Thinking Level и Grounding) при обновлении и в новых чатах.",
            enableGeminiTitle: "Автоприменение активного пресета (Gemini)",
            enableGeminiDesc: "Применяет режим Chat/Task, модель, Thinking Level и инструменты в новых чатах Gemini.",
            defaultModelLabel: "Модель",
            searchPlaceholder: "Поиск моделей по названию или slug...",
            refreshList: "Обновить список",
            loading: "Загрузка...",
            noModelsOnPage: "Модели не найдены. Нажмите «Обновить список» для чтения AI Studio.",
            openAiStudioForModels: "Откройте aistudio.google.com для загрузки списка моделей.",
            thinkingLabel: "Thinking Level",
            scanAll: "Сканировать все модели",
            detectingLevels: "Определение уровней для этой модели…",
            levelsSavedSuffix: "(сохранено — выберите или Сканировать все)",
            levelsUnknown: "Неизвестно (выберите в AI Studio или Сканировать все)",
            stickyTitle: "Запоминать последний выбор (Sticky Sync)",
            stickyDesc: "При ручной смене модели или Thinking Level автоматически обновляет активный пресет.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Управляет состоянием Grounding with Google Search: вкл., выкл. или по умолчанию.",
            groundingDefault: "По умолчанию",
            groundingOn: "Вкл.",
            groundingOff: "Выкл.",
            geminiModeLabel: "Режим запуска (новые чаты)",
            geminiChatDefaultTitle: "По умолчанию для Chat",
            geminiTaskDefaultTitle: "По умолчанию для Task",
            geminiToolLabel: "Инструмент меню + (режим Chat)",
            geminiToolNone: "Нет",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "При ручном переходе в Task",
            geminiChatSwitchLabel: "При ручном переходе в Chat",
            geminiKeepCurrent: "Оставить текущую",
            geminiSwitchToTaskDefault: "Настройки Task по умолчанию",
            geminiSwitchToChatDefault: "Настройки Chat по умолчанию",
            fallbackModelsLabel: "Резервные модели (если ограничено)",
            addFallbackOption: "+ Добавить резервную модель…",
            restrictedTag: "Ограничено",
            scopeLabel: "Применить изменения к",
            scopeTierBtn: "Только этот уровень",
            scopeGlobalBtn: "Все аккаунты",
            scopeTierDesc: (n) => `Сохраняет только для аккаунтов с этими ${n} доступными моделями`,
            scopeGlobalDesc: "Обновляет глобальные настройки для всех доступных аккаунтов",
            tierOverrideBadge: "Переопределение уровня активно",
            resetTierOverride: "Исп. глобальные",
            toastModelRestrictedKeep: (name) => `${name} ограничена в этом аккаунте — оставлена текущая модель.`,
            toastModelFallback: (wanted, used) => `${wanted} ограничена — используется резерв: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} ограничено или недоступно в этом аккаунте.`,
            toastTierOverrideReset: "Переопределение уровня сброшено; используется глобальный пресет.",
            showLauncherTitle: "Показывать плавающую панель быстрого доступа",
            showLauncherDesc: "Показывает панель внизу справа с кнопками пресетов (всегда доступно через Alt+Shift+S или меню Tampermonkey).",
            secSwitcher: "Переключатель аккаунтов Google",
            enableSwitcherTitle: "Автопереключение ограниченных ссылок",
            enableSwitcherDesc: "Автоматически проверяет все аккаунты Google (/u/0/, /u/1/, …) при отсутствии доступа и кэширует рабочий аккаунт.",
            cachedMappingsHint: "Кэш соответствий промпт → аккаунт",
            clearCache: "Очистить кэш аккаунтов",
            footerHint: "Сохраняется автоматически · Alt+Shift+S",
            applyNow: "Применить",
            done: "Готово",
            closeSettingsAria: "Закрыть настройки",
            closeNoticeAria: "Закрыть уведомление",
            toastModelsLoaded: (n) => `Загружено моделей: ${n}.`,
            toastModelsFailed: "Не удалось прочитать список моделей на этой странице.",
            toastScanDone: (n) => `Просканировано моделей: ${n}, Thinking Levels сохранены.`,
            toastCacheCleared: "Кэш ссылок аккаунтов очищен.",
            toastModelUpdated: (name) => `Модель пресета обновлена: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level пресета обновлен: ${lvl}`,
            toastSwitchedAccount: (idx) => `Переключено на аккаунт Google /u/${idx}/`,
            toastOpenChatFirst: "Сначала откройте чат AI Studio для сканирования моделей.",
            toastPresetCreated: (name) => `Создан ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} обновлен с текущей страницы`,
            toastPresetCaptureFailed: "Не удалось прочитать активную модель со страницы.",
            toastPresetDeleted: "Пресет удален.",
            scanPreparing: "Подготовка сканирования моделей…",
            scanReading: "Чтение каталога моделей…",
            scanStep: (i, total, name) => `Сканирование (${i}/${total}): ${name}`,
            scanRestoring: "Восстановление исходной модели…",
            cancel: "Отмена",
            deniedTitle: "Доступ запрещен во всех аккаунтах",
            deniedSubtitle: (tried) => `Проверено: ${tried}`,
            deniedBody: "Power Suite проверил все аккаунты Google в этом профиле браузера, и ни один не смог открыть эту ссылку.",
            deniedReason1Title: "Не выполнен вход: ",
            deniedReason1Body: "Аккаунт Google с доступом к этому элементу не авторизован в этом профиле.",
            deniedReason2Title: "Удалено или закрыт доступ: ",
            deniedReason2Body: "Промпт или чат был удален, либо доступ по ссылке отозван.",
            retryFromZero: "Повторить с /u/0/",
            dismiss: "Закрыть",
            menuOpen: "Открыть настройки Power Suite",
            menuApply: "Применить активный пресет",
            menuNextPreset: "Следующий пресет (Alt+Shift+P)",
            menuScan: "Сканировать Thinking Levels всех моделей (AI Studio)"
        },
        "zh-CN": {
            dir: "ltr",
            langLabel: "语言",
            subtitleAi: "AI Studio 预设 · Thinking Level · 账号切换",
            subtitleGemini: "Gemini 预设 · Chat/Task · 工具 · 账号切换",
            launcherPaused: "默认配置已暂停",
            launcherTooltip: "打开 Power Suite 设置 (Alt+Shift+S)",
            nextPresetTooltip: "下一个预设 (Alt+Shift+P)",
            captureTooltip: "将当前页面设置保存为预设",
            presetSwitchTooltip: (n, name) => `切换到 ${name} (Alt+Shift+${n})`,
            secPresets: "预设",
            activePresetLabel: "当前预设",
            presetNameLabel: "预设名称",
            presetDefaultBadge: "默认",
            newPresetBtn: "+ 新建预设",
            saveFromPageBtn: "保存页面设置 → 预设",
            saveAsNewFromPageBtn: "+ 另存页面设置为新预设",
            updateActiveFromPageBtn: "更新当前预设",
            nextPresetBtn: "下一个 ↻",
            deletePresetBtn: "删除",
            presetShortcutsHint: "快捷键：Alt+Shift+1..3（直达）· Alt+Shift+P（下一个）",
            secDefaults: "AI Studio 默认设置",
            secGeminiDefaults: "Gemini 网页版默认设置",
            enableDefaultsTitle: "自动应用当前预设 (AI Studio)",
            enableDefaultsDesc: "刷新页面或新建对话时自动应用当前预设（模型、Thinking Level 和 Grounding）。",
            enableGeminiTitle: "自动应用当前预设 (Gemini)",
            enableGeminiDesc: "在新建 Gemini 对话时自动应用 Chat/Task 模式、模型、Thinking Level 和工具。",
            defaultModelLabel: "模型",
            searchPlaceholder: "按名称或 slug 搜索模型...",
            refreshList: "刷新列表",
            loading: "加载中...",
            noModelsOnPage: "未找到匹配的模型。请点击“刷新列表”读取 AI Studio。",
            openAiStudioForModels: "请打开 aistudio.google.com 以加载模型列表。",
            thinkingLabel: "Thinking Level",
            scanAll: "扫描所有模型",
            detectingLevels: "正在检测此模型的思考等级…",
            levelsSavedSuffix: "（已保存 — 可选择或扫描全部）",
            levelsUnknown: "未知（请在 AI Studio 中选择或点击扫描全部）",
            stickyTitle: "记住上次选择 (Sticky Sync)",
            stickyDesc: "手动更改模型或 Thinking Level 时，自动更新当前预设。",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "控制 Grounding with Google Search 为开启、关闭或保留 AI Studio 默认。",
            groundingDefault: "默认",
            groundingOn: "开启",
            groundingOff: "关闭",
            geminiModeLabel: "启动模式（新对话）",
            geminiChatDefaultTitle: "Chat 默认设置",
            geminiTaskDefaultTitle: "Task 默认设置",
            geminiToolLabel: "+ 菜单工具（Chat 模式）",
            geminiToolNone: "无",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "手动切换到 Task 时",
            geminiChatSwitchLabel: "手动切换到 Chat 时",
            geminiKeepCurrent: "保持当前",
            geminiSwitchToTaskDefault: "切换到 Task 默认",
            geminiSwitchToChatDefault: "切换到 Chat 默认",
            fallbackModelsLabel: "备选顺序（受限时使用）",
            addFallbackOption: "+ 添加备选模型…",
            restrictedTag: "受限",
            scopeLabel: "将修改应用于",
            scopeTierBtn: "仅当前权限层级",
            scopeGlobalBtn: "所有账号",
            scopeTierDesc: (n) => `仅对拥有这 ${n} 个已解锁模型的账号保存`,
            scopeGlobalDesc: "在所有可用账号中更新全局默认设置",
            tierOverrideBadge: "层级覆盖已启用",
            resetTierOverride: "使用全局",
            toastModelRestrictedKeep: (name) => `${name} 在此账号受限 — 保留当前模型。`,
            toastModelFallback: (wanted, used) => `${wanted} 受限 — 已使用备选模型：${used}。`,
            toastOptionRestricted: (opt) => `${opt} 在此账号受限或不可用。`,
            toastTierOverrideReset: "已清除层级覆盖，恢复使用全局预设。",
            showLauncherTitle: "显示悬浮快捷设置栏",
            showLauncherDesc: "在右下角显示快捷栏和预设按钮（随时可通过 Alt+Shift+S 或 Tampermonkey 菜单打开）。",
            secSwitcher: "Google 账号切换器",
            enableSwitcherTitle: "自动切换受限链接",
            enableSwitcherDesc: "当 AI Studio 提示或 Gemini 对话无权限时，自动尝试所有已登录的 Google 账号 (/u/0/, /u/1/, …) 并缓存可用账号。",
            cachedMappingsHint: "已缓存的提示 → 账号映射",
            clearCache: "清除账号缓存",
            footerHint: "自动保存 · Alt+Shift+S",
            applyNow: "立即应用",
            done: "完成",
            closeSettingsAria: "关闭设置",
            closeNoticeAria: "关闭通知",
            toastModelsLoaded: (n) => `已加载 ${n} 个模型。`,
            toastModelsFailed: "无法读取当前页面的模型列表。",
            toastScanDone: (n) => `已扫描 ${n} 个模型并保存 Thinking Level。`,
            toastCacheCleared: "已清除账号链接缓存。",
            toastModelUpdated: (name) => `预设模型已更新：${name}`,
            toastThinkingUpdated: (lvl) => `预设 Thinking Level 已更新：${lvl}`,
            toastSwitchedAccount: (idx) => `已切换到 Google 账号 /u/${idx}/`,
            toastOpenChatFirst: "请先打开一个 AI Studio 对话视图再扫描模型。",
            toastPresetCreated: (name) => `已创建 ${name}`,
            toastPresetUpdatedFromPage: (name) => `已从当前页面更新 ${name}`,
            toastPresetCaptureFailed: "无法从页面读取当前模型。",
            toastPresetDeleted: "预设已删除。",
            scanPreparing: "正在准备扫描模型…",
            scanReading: "正在读取模型目录…",
            scanStep: (i, total, name) => `正在扫描 (${i}/${total})：${name}`,
            scanRestoring: "正在恢复原模型…",
            cancel: "取消",
            deniedTitle: "所有账号均无权访问",
            deniedSubtitle: (tried) => `已尝试 ${tried}`,
            deniedBody: "Power Suite 检查了此浏览器配置文件中所有已登录的 Google 账号，均无法打开此链接。",
            deniedReason1Title: "未登录：",
            deniedReason1Body: "拥有或有权访问此内容的 Google 账号未在此配置文件中登录。",
            deniedReason2Title: "已删除或取消共享：",
            deniedReason2Body: "该提示或对话已被删除，或共享权限已被撤销。",
            retryFromZero: "从 /u/0/ 重试",
            dismiss: "关闭",
            menuOpen: "打开 Power Suite 设置",
            menuApply: "立即应用当前预设",
            menuNextPreset: "切换到下一个预设 (Alt+Shift+P)",
            menuScan: "扫描所有模型的 Thinking Level (AI Studio)"
        },
        "zh-TW": {
            dir: "ltr",
            langLabel: "語言",
            subtitleAi: "AI Studio 預設集 · Thinking Level · 帳號切換",
            subtitleGemini: "Gemini 預設集 · Chat/Task · 工具 · 帳號切換",
            launcherPaused: "預設設定已暫停",
            launcherTooltip: "開啟 Power Suite 設定 (Alt+Shift+S)",
            nextPresetTooltip: "下一個預設集 (Alt+Shift+P)",
            captureTooltip: "將目前頁面設定儲存為預設集",
            presetSwitchTooltip: (n, name) => `切換至 ${name} (Alt+Shift+${n})`,
            secPresets: "預設集",
            activePresetLabel: "使用中的預設集",
            presetNameLabel: "預設集名稱",
            presetDefaultBadge: "預設",
            newPresetBtn: "+ 新增預設集",
            saveFromPageBtn: "儲存頁面 UI → 預設集",
            saveAsNewFromPageBtn: "+ 另存頁面 UI 為新預設集",
            updateActiveFromPageBtn: "更新目前預設集",
            nextPresetBtn: "下一個 ↻",
            deletePresetBtn: "刪除",
            presetShortcutsHint: "快速鍵：Alt+Shift+1..3（直達）· Alt+Shift+P（下一個）",
            secDefaults: "AI Studio 預設設定",
            secGeminiDefaults: "Gemini 網頁版預設設定",
            enableDefaultsTitle: "自動套用使用中的預設集 (AI Studio)",
            enableDefaultsDesc: "重新整理頁面或開啟新對話時，自動套用預設集（模型、Thinking Level 與 Grounding）。",
            enableGeminiTitle: "自動套用使用中的預設集 (Gemini)",
            enableGeminiDesc: "在新的 Gemini 對話中自動套用 Chat/Task 模式、模型、Thinking Level 與工具。",
            defaultModelLabel: "模型",
            searchPlaceholder: "依名稱或 slug 搜尋模型...",
            refreshList: "重新整理清單",
            loading: "載入中...",
            noModelsOnPage: "找不到相符的模型。請點擊「重新整理清單」讀取 AI Studio。",
            openAiStudioForModels: "請開啟 aistudio.google.com 以載入模型清單。",
            thinkingLabel: "Thinking Level",
            scanAll: "掃描所有模型",
            detectingLevels: "正在偵測此模型的思考等級…",
            levelsSavedSuffix: "（已儲存 — 請選擇或掃描全部）",
            levelsUnknown: "未知（請於 AI Studio 選擇或點擊掃描全部）",
            stickyTitle: "記住上次選擇 (Sticky Sync)",
            stickyDesc: "手動變更模型或 Thinking Level 時，自動更新使用中的預設集。",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "控制 Grounding with Google Search 為開啟、關閉或保留 AI Studio 預設。",
            groundingDefault: "預設",
            groundingOn: "開啟",
            groundingOff: "關閉",
            geminiModeLabel: "啟動模式（新對話）",
            geminiChatDefaultTitle: "Chat 預設設定",
            geminiTaskDefaultTitle: "Task 預設設定",
            geminiToolLabel: "+ 選單工具（Chat 模式）",
            geminiToolNone: "無",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "手動切換至 Task 時",
            geminiChatSwitchLabel: "手動切換至 Chat 時",
            geminiKeepCurrent: "保留目前設定",
            geminiSwitchToTaskDefault: "切換至 Task 預設",
            geminiSwitchToChatDefault: "切換至 Chat 預設",
            fallbackModelsLabel: "備援順序（受限時使用）",
            addFallbackOption: "+ 新增備援模型…",
            restrictedTag: "受限",
            scopeLabel: "套用變更至",
            scopeTierBtn: "僅此層級",
            scopeGlobalBtn: "所有帳號",
            scopeTierDesc: (n) => `僅為擁有這 ${n} 個已解鎖模型的帳號儲存`,
            scopeGlobalDesc: "在所有可用帳號中更新全域預設設定",
            tierOverrideBadge: "層級覆寫已啟用",
            resetTierOverride: "使用全域",
            toastModelRestrictedKeep: (name) => `${name} 在此帳號受限 — 保留目前模型。`,
            toastModelFallback: (wanted, used) => `${wanted} 受限 — 已改用備援：${used}。`,
            toastOptionRestricted: (opt) => `${opt} 在此帳號受限或無法使用。`,
            toastTierOverrideReset: "已清除層級覆寫，改用全域預設集。",
            showLauncherTitle: "顯示浮動快速設定膠囊",
            showLauncherDesc: "於右下角顯示快捷列與預設按鈕（隨時可透過 Alt+Shift+S 或 Tampermonkey 選單開啟）。",
            secSwitcher: "Google 帳號切換器",
            enableSwitcherTitle: "自動切換受限連結",
            enableSwitcherDesc: "當 AI Studio 提示或 Gemini 對話無權限時，自動嘗試所有已登入的 Google 帳號 (/u/0/, /u/1/, …) 並快取可用帳號。",
            cachedMappingsHint: "已快取的提示 → 帳號對應",
            clearCache: "清除帳號快取",
            footerHint: "自動儲存 · Alt+Shift+S",
            applyNow: "立即套用",
            done: "完成",
            closeSettingsAria: "關閉設定",
            closeNoticeAria: "關閉通知",
            toastModelsLoaded: (n) => `已載入 ${n} 個模型。`,
            toastModelsFailed: "無法讀取此頁面的模型清單。",
            toastScanDone: (n) => `已掃描 ${n} 個模型並儲存 Thinking Level。`,
            toastCacheCleared: "已清除帳號連結快取。",
            toastModelUpdated: (name) => `已更新預設集模型：${name}`,
            toastThinkingUpdated: (lvl) => `已更新預設集 Thinking Level：${lvl}`,
            toastSwitchedAccount: (idx) => `已切換至 Google 帳號 /u/${idx}/`,
            toastOpenChatFirst: "請先開啟 AI Studio 對話畫面再掃描模型。",
            toastPresetCreated: (name) => `已建立 ${name}`,
            toastPresetUpdatedFromPage: (name) => `已從目前頁面更新 ${name}`,
            toastPresetCaptureFailed: "無法從頁面讀取使用中的模型。",
            toastPresetDeleted: "已刪除預設集。",
            scanPreparing: "正在準備掃描模型…",
            scanReading: "正在讀取模型目錄…",
            scanStep: (i, total, name) => `掃描中 (${i}/${total})：${name}`,
            scanRestoring: "正在還原原始模型…",
            cancel: "取消",
            deniedTitle: "所有帳號皆無法存取",
            deniedSubtitle: (tried) => `已嘗試 ${tried}`,
            deniedBody: "Power Suite 已檢查此瀏覽器設定檔中所有已登入的 Google 帳號，皆無法開啟此連結。",
            deniedReason1Title: "尚未登入：",
            deniedReason1Body: "擁有或獲授權存取此項目的 Google 帳號尚未在此設定檔中登入。",
            deniedReason2Title: "已刪除或未共用：",
            deniedReason2Body: "該提示或對話已被刪除，或共用權限已被撤銷。",
            retryFromZero: "從 /u/0/ 重試",
            dismiss: "關閉",
            menuOpen: "開啟 Power Suite 設定",
            menuApply: "立即套用目前預設集",
            menuNextPreset: "切換至下一個預設集 (Alt+Shift+P)",
            menuScan: "掃描所有模型的 Thinking Level (AI Studio)"
        },
        ja: {
            dir: "ltr",
            langLabel: "言語",
            subtitleAi: "AI Studio プリセット · Thinking Level · アカウント切替",
            subtitleGemini: "Gemini プリセット · Chat/Task · ツール · アカウント切替",
            launcherPaused: "デフォルト停止中",
            launcherTooltip: "Power Suite 設定を開く (Alt+Shift+S)",
            nextPresetTooltip: "次のプリセット (Alt+Shift+P)",
            captureTooltip: "現在のページ設定をプリセットとして保存",
            presetSwitchTooltip: (n, name) => `${name} に切り替え (Alt+Shift+${n})`,
            secPresets: "プリセット",
            activePresetLabel: "有効なプリセット",
            presetNameLabel: "プリセット名",
            presetDefaultBadge: "デフォルト",
            newPresetBtn: "+ 新規プリセット",
            saveFromPageBtn: "ページUIを保存 → プリセット",
            saveAsNewFromPageBtn: "+ ページUIを新規保存",
            updateActiveFromPageBtn: "現在のプリセットを更新",
            nextPresetBtn: "次へ ↻",
            deletePresetBtn: "削除",
            presetShortcutsHint: "ショートカット: Alt+Shift+1..3 (直接) · Alt+Shift+P (次へ)",
            secDefaults: "AI Studio デフォルト",
            secGeminiDefaults: "Gemini Web デフォルト",
            enableDefaultsTitle: "有効なプリセットを自動適用 (AI Studio)",
            enableDefaultsDesc: "更新時や新規チャット時に、有効なプリセット（モデル、Thinking Level、Grounding）を適用します。",
            enableGeminiTitle: "有効なプリセットを自動適用 (Gemini)",
            enableGeminiDesc: "新規 Gemini チャットで Chat/Task モード、モデル、Thinking Level、ツールを自動適用します。",
            defaultModelLabel: "モデル",
            searchPlaceholder: "モデル名またはスラッグで検索...",
            refreshList: "一覧を更新",
            loading: "読み込み中...",
            noModelsOnPage: "一致するモデルがありません。「一覧を更新」をクリックして取得してください。",
            openAiStudioForModels: "モデル一覧を読み込むには aistudio.google.com を開いてください。",
            thinkingLabel: "Thinking Level",
            scanAll: "全モデルをスキャン",
            detectingLevels: "このモデルのレベルを検出中…",
            levelsSavedSuffix: "(保存済み — 選択または全スキャン)",
            levelsUnknown: "不明 (AI Studio で選択または全スキャン)",
            stickyTitle: "最後の選択を記憶 (Sticky Sync)",
            stickyDesc: "モデルまたは Thinking Level を手動で変更すると、有効なプリセットを自動更新します。",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search をオン・オフ・AI Studio デフォルトのいずれにするか設定します。",
            groundingDefault: "デフォルト",
            groundingOn: "オン",
            groundingOff: "オフ",
            geminiModeLabel: "起動モード（新規チャット）",
            geminiChatDefaultTitle: "Chat デフォルト",
            geminiTaskDefaultTitle: "Task デフォルト",
            geminiToolLabel: "+ メニューツール（Chat モード）",
            geminiToolNone: "なし",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Task へ手動切替時",
            geminiChatSwitchLabel: "Chat へ手動切替時",
            geminiKeepCurrent: "現在を維持",
            geminiSwitchToTaskDefault: "Task デフォルトへ切替",
            geminiSwitchToChatDefault: "Chat デフォルトへ切替",
            fallbackModelsLabel: "フォールバック順（制限時）",
            addFallbackOption: "+ フォールバックモデルを追加…",
            restrictedTag: "制限あり",
            scopeLabel: "編集の適用先",
            scopeTierBtn: "このティアのみ",
            scopeGlobalBtn: "すべてのアカウント",
            scopeTierDesc: (n) => `これら ${n} 個のモデルが利用可能なアカウントにのみ保存`,
            scopeGlobalDesc: "利用可能なすべてのアカウントのグローバル設定を更新",
            tierOverrideBadge: "ティア上書き有効",
            resetTierOverride: "グローバルを使用",
            toastModelRestrictedKeep: (name) => `${name} はこのアカウントで制限されています — 現在のモデルを維持します。`,
            toastModelFallback: (wanted, used) => `${wanted} は制限されています — フォールバックを使用: ${used}。`,
            toastOptionRestricted: (opt) => `${opt} はこのアカウントで制限されているか利用できません。`,
            toastTierOverrideReset: "ティア上書きを解除し、グローバルプリセットを使用します。",
            showLauncherTitle: "フローティング・クイック設定ピルを表示",
            showLauncherDesc: "右下にクイックバーとプリセットボタンを表示します（Alt+Shift+S や Tampermonkey メニューからも開けます）。",
            secSwitcher: "Google アカウント切替",
            enableSwitcherTitle: "制限付きリンクを自動でアカウント切替",
            enableSwitcherDesc: "アクセス権がない場合、ログイン済みの全 Google アカウント (/u/0/, /u/1/, …) を順に試し、開けるアカウントをキャッシュします。",
            cachedMappingsHint: "キャッシュ済み プロンプト → アカウント対応表",
            clearCache: "アカウントキャッシュを消去",
            footerHint: "自動保存 · Alt+Shift+S",
            applyNow: "今すぐ適用",
            done: "完了",
            closeSettingsAria: "設定を閉じる",
            closeNoticeAria: "通知を閉じる",
            toastModelsLoaded: (n) => `${n} 件のモデルを読み込みました。`,
            toastModelsFailed: "このページからモデル一覧を読み取れませんでした。",
            toastScanDone: (n) => `${n} 件のモデルをスキャンし、Thinking Level を保存しました。`,
            toastCacheCleared: "アカウントリンクのキャッシュを消去しました。",
            toastModelUpdated: (name) => `プリセットモデルを更新しました: ${name}`,
            toastThinkingUpdated: (lvl) => `プリセット Thinking Level を更新しました: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google アカウント /u/${idx}/ に切り替えました`,
            toastOpenChatFirst: "モデルをスキャンするには先に AI Studio のチャットを開いてください。",
            toastPresetCreated: (name) => `${name} を作成しました`,
            toastPresetUpdatedFromPage: (name) => `現在のページから ${name} を更新しました`,
            toastPresetCaptureFailed: "ページから現在のモデルを読み取れませんでした。",
            toastPresetDeleted: "プリセットを削除しました。",
            scanPreparing: "モデルスキャンを準備中…",
            scanReading: "モデル一覧を読み取り中…",
            scanStep: (i, total, name) => `スキャン中 (${i}/${total}): ${name}`,
            scanRestoring: "元のモデルを復元中…",
            cancel: "キャンセル",
            deniedTitle: "すべてのアカウントでアクセス拒否",
            deniedSubtitle: (tried) => `試行済み: ${tried}`,
            deniedBody: "Power Suite はこのブラウザプロファイルにログイン中の全 Google アカウントを確認しましたが、リンクを開けませんでした。",
            deniedReason1Title: "未ログイン: ",
            deniedReason1Body: "この項目の所有者またはアクセス権を持つ Google アカウントがこのプロファイルにログインしていません。",
            deniedReason2Title: "削除または共有解除: ",
            deniedReason2Body: "プロンプトまたは会話が削除されたか、共有権限が取り消されています。",
            retryFromZero: "/u/0/ から再試行",
            dismiss: "閉じる",
            menuOpen: "Power Suite 設定を開く",
            menuApply: "有効なプリセットを今すぐ適用",
            menuNextPreset: "次のプリセットへ (Alt+Shift+P)",
            menuScan: "全モデルの Thinking Level をスキャン (AI Studio)"
        },
        ko: {
            dir: "ltr",
            langLabel: "언어",
            subtitleAi: "AI Studio 프리셋 · Thinking Level · 계정 전환",
            subtitleGemini: "Gemini 프리셋 · Chat/Task · 도구 · 계정 전환",
            launcherPaused: "기본값 일시중지됨",
            launcherTooltip: "Power Suite 설정 열기 (Alt+Shift+S)",
            nextPresetTooltip: "다음 프리셋 (Alt+Shift+P)",
            captureTooltip: "현재 페이지 설정을 프리셋으로 저장",
            presetSwitchTooltip: (n, name) => `${name}(으)로 전환 (Alt+Shift+${n})`,
            secPresets: "프리셋",
            activePresetLabel: "활성 프리셋",
            presetNameLabel: "프리셋 이름",
            presetDefaultBadge: "기본값",
            newPresetBtn: "+ 새 프리셋",
            saveFromPageBtn: "페이지 UI 저장 → 프리셋",
            saveAsNewFromPageBtn: "+ 페이지 UI를 새로 저장",
            updateActiveFromPageBtn: "활성 프리셋 업데이트",
            nextPresetBtn: "다음 ↻",
            deletePresetBtn: "삭제",
            presetShortcutsHint: "단축키: Alt+Shift+1..3 (바로가기) · Alt+Shift+P (다음)",
            secDefaults: "AI Studio 기본값",
            secGeminiDefaults: "Gemini 웹 기본값",
            enableDefaultsTitle: "활성 프리셋 자동 적용 (AI Studio)",
            enableDefaultsDesc: "새로고침 및 새 채팅 시 활성 프리셋(모델, Thinking Level, Grounding)을 적용합니다.",
            enableGeminiTitle: "활성 프리셋 자동 적용 (Gemini)",
            enableGeminiDesc: "새 Gemini 채팅에서 Chat/Task 모드, 모델, Thinking Level, 도구를 자동 적용합니다.",
            defaultModelLabel: "모델",
            searchPlaceholder: "이름 또는 슬러그로 모델 검색...",
            refreshList: "목록 새로고침",
            loading: "불러오는 중...",
            noModelsOnPage: "일치하는 모델이 없습니다. \"목록 새로고침\"을 클릭하여 AI Studio를 읽어오세요.",
            openAiStudioForModels: "모델 목록을 불러오려면 aistudio.google.com을 여세요.",
            thinkingLabel: "Thinking Level",
            scanAll: "모든 모델 스캔",
            detectingLevels: "이 모델의 레벨을 감지하는 중…",
            levelsSavedSuffix: "(저장됨 — 선택 또는 모두 스캔)",
            levelsUnknown: "알 수 없음 (AI Studio에서 선택 또는 모두 스캔)",
            stickyTitle: "마지막 선택 기억 (Sticky Sync)",
            stickyDesc: "모델이나 Thinking Level을 수동 변경하면 활성 프리셋을 자동으로 업데이트합니다.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search를 켜기, 끄기 또는 AI Studio 기본값으로 설정합니다.",
            groundingDefault: "기본값",
            groundingOn: "켜기",
            groundingOff: "끄기",
            geminiModeLabel: "시작 모드 (새 채팅)",
            geminiChatDefaultTitle: "Chat 기본값",
            geminiTaskDefaultTitle: "Task 기본값",
            geminiToolLabel: "+ 메뉴 도구 (Chat 모드)",
            geminiToolNone: "없음",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Task로 수동 전환 시",
            geminiChatSwitchLabel: "Chat으로 수동 전환 시",
            geminiKeepCurrent: "현재 유지",
            geminiSwitchToTaskDefault: "Task 기본값으로 전환",
            geminiSwitchToChatDefault: "Chat 기본값으로 전환",
            fallbackModelsLabel: "대체 순서 (제한된 경우)",
            addFallbackOption: "+ 대체 모델 추가…",
            restrictedTag: "제한됨",
            scopeLabel: "편집 적용 대상",
            scopeTierBtn: "이 등급만",
            scopeGlobalBtn: "모든 계정",
            scopeTierDesc: (n) => `이 ${n}개의 잠금 해제된 모델이 있는 계정에만 저장`,
            scopeGlobalDesc: "사용 가능한 모든 계정에서 전역 기본값 업데이트",
            tierOverrideBadge: "등급 재정의 활성",
            resetTierOverride: "전역 사용",
            toastModelRestrictedKeep: (name) => `${name}은(는) 이 계정에서 제한됨 — 현재 모델을 유지합니다.`,
            toastModelFallback: (wanted, used) => `${wanted} 제한됨 — 대체 모델 사용: ${used}.`,
            toastOptionRestricted: (opt) => `${opt}은(는) 이 계정에서 제한되거나 사용할 수 없습니다.`,
            toastTierOverrideReset: "등급 재정의를 지우고 전역 프리셋을 사용합니다.",
            showLauncherTitle: "플로팅 빠른 설정 바 표시",
            showLauncherDesc: "오른쪽 하단에 빠른 설정 바와 프리셋 버튼을 표시합니다 (Alt+Shift+S 또는 Tampermonkey 메뉴로 항상 접근 가능).",
            secSwitcher: "Google 계정 전환기",
            enableSwitcherTitle: "제한된 링크 자동 전환",
            enableSwitcherDesc: "권한이 없을 때 로그인된 모든 Google 계정(/u/0/, /u/1/, …)을 자동으로 시도하고 작동하는 계정을 캐시합니다.",
            cachedMappingsHint: "캐시된 프롬프트 → 계정 매핑",
            clearCache: "계정 캐시 지우기",
            footerHint: "자동 저장됨 · Alt+Shift+S",
            applyNow: "지금 적용",
            done: "완료",
            closeSettingsAria: "설정 닫기",
            closeNoticeAria: "알림 닫기",
            toastModelsLoaded: (n) => `모델 ${n}개를 불러왔습니다.`,
            toastModelsFailed: "이 페이지에서 모델 목록을 읽을 수 없습니다.",
            toastScanDone: (n) => `모델 ${n}개를 스캔하고 Thinking Level을 저장했습니다.`,
            toastCacheCleared: "계정 링크 캐시가 지워졌습니다.",
            toastModelUpdated: (name) => `프리셋 모델 업데이트됨: ${name}`,
            toastThinkingUpdated: (lvl) => `프리셋 Thinking Level 업데이트됨: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google 계정 /u/${idx}/(으)로 전환됨`,
            toastOpenChatFirst: "모델을 스캔하려면 먼저 AI Studio 채팅 화면을 여세요.",
            toastPresetCreated: (name) => `${name} 생성됨`,
            toastPresetUpdatedFromPage: (name) => `현재 페이지에서 ${name} 업데이트됨`,
            toastPresetCaptureFailed: "페이지에서 활성 모델을 읽을 수 없습니다.",
            toastPresetDeleted: "프리셋이 삭제되었습니다.",
            scanPreparing: "모델 스캔 준비 중…",
            scanReading: "모델 목록 읽는 중…",
            scanStep: (i, total, name) => `스캔 중 (${i}/${total}): ${name}`,
            scanRestoring: "원래 모델 복원 중…",
            cancel: "취소",
            deniedTitle: "모든 계정에서 액세스 거부됨",
            deniedSubtitle: (tried) => `시도함: ${tried}`,
            deniedBody: "Power Suite가 이 브라우저 프로필에 로그인된 모든 Google 계정을 확인했지만 이 링크를 열 수 있는 계정이 없습니다.",
            deniedReason1Title: "로그인되지 않음: ",
            deniedReason1Body: "이 항목의 소유자이거나 액세스 권한이 있는 Google 계정이 이 프로필에 로그인되어 있지 않습니다.",
            deniedReason2Title: "삭제됨 또는 공유 해제됨: ",
            deniedReason2Body: "프롬프트나 대화가 삭제되었거나 공유 권한이 취소되었습니다.",
            retryFromZero: "/u/0/부터 다시 시도",
            dismiss: "닫기",
            menuOpen: "Power Suite 설정 열기",
            menuApply: "활성 프리셋 지금 적용",
            menuNextPreset: "다음 프리셋으로 전환 (Alt+Shift+P)",
            menuScan: "모든 모델 Thinking Level 스캔 (AI Studio)"
        },
        nl: {
            dir: "ltr",
            langLabel: "Taal",
            subtitleAi: "AI Studio-presets · Thinking Level · Accountwisselaar",
            subtitleGemini: "Gemini-presets · Chat/Task · Tools · Accountwisselaar",
            launcherPaused: "Standaard gepauzeerd",
            launcherTooltip: "Open Power Suite-instellingen (Alt+Shift+S)",
            nextPresetTooltip: "Volgende preset (Alt+Shift+P)",
            captureTooltip: "Huidige pagina-instellingen opslaan als Preset",
            presetSwitchTooltip: (n, name) => `Wissel naar ${name} (Alt+Shift+${n})`,
            secPresets: "Presets",
            activePresetLabel: "Actieve preset",
            presetNameLabel: "Presetnaam",
            presetDefaultBadge: "Standaard",
            newPresetBtn: "+ Nieuwe preset",
            saveFromPageBtn: "Pagina-UI opslaan → Preset",
            saveAsNewFromPageBtn: "+ Pagina-UI opslaan als nieuw",
            updateActiveFromPageBtn: "Actieve preset bijwerken",
            nextPresetBtn: "Volgende ↻",
            deletePresetBtn: "Verwijderen",
            presetShortcutsHint: "Sneltoetsen: Alt+Shift+1..3 (direct) · Alt+Shift+P (volgende)",
            secDefaults: "AI Studio-standaarden",
            secGeminiDefaults: "Gemini Web-standaarden",
            enableDefaultsTitle: "Actieve preset automatisch toepassen (AI Studio)",
            enableDefaultsDesc: "Past de actieve preset (model, Thinking Level & Grounding) toe bij vernieuwen en nieuwe chats.",
            enableGeminiTitle: "Actieve preset automatisch toepassen (Gemini)",
            enableGeminiDesc: "Past Chat/Task-modus, model, Thinking Level en tools toe op nieuwe Gemini-chats.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Zoek modellen op naam of slug...",
            refreshList: "Lijst vernieuwen",
            loading: "Laden...",
            noModelsOnPage: "Geen overeenkomende modellen gevonden. Klik op \"Lijst vernieuwen\" om AI Studio uit te lezen.",
            openAiStudioForModels: "Open aistudio.google.com om de modellijst te laden.",
            thinkingLabel: "Thinking Level",
            scanAll: "Alle modellen scannen",
            detectingLevels: "Niveaus voor dit model detecteren…",
            levelsSavedSuffix: "(opgeslagen — kies of Alle scannen)",
            levelsUnknown: "Onbekend (kies in AI Studio of Alle scannen)",
            stickyTitle: "Laatste keuze onthouden (Sticky Sync)",
            stickyDesc: "Werkt de actieve preset automatisch bij wanneer je handmatig het model of Thinking Level wijzigt.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Bepaal of Grounding with Google Search Aan, Uit of op AI Studio-standaard staat.",
            groundingDefault: "Standaard",
            groundingOn: "Aan",
            groundingOff: "Uit",
            geminiModeLabel: "Startmodus (nieuwe chats)",
            geminiChatDefaultTitle: "Chat-standaard",
            geminiTaskDefaultTitle: "Task-standaard",
            geminiToolLabel: "+ Menutool (Chat-modus)",
            geminiToolNone: "Geen",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Bij handmatig wisselen naar Task",
            geminiChatSwitchLabel: "Bij handmatig wisselen naar Chat",
            geminiKeepCurrent: "Huidige behouden",
            geminiSwitchToTaskDefault: "Wissel naar Task-standaard",
            geminiSwitchToChatDefault: "Wissel naar Chat-standaard",
            fallbackModelsLabel: "Fallbackvolgorde (indien beperkt)",
            addFallbackOption: "+ Fallbackmodel toevoegen…",
            restrictedTag: "Beperkt",
            scopeLabel: "Wijzigingen toepassen op",
            scopeTierBtn: "Alleen dit niveau",
            scopeGlobalBtn: "Alle accounts",
            scopeTierDesc: (n) => `Slaat alleen op voor accounts met deze ${n} ontgrendelde modellen`,
            scopeGlobalDesc: "Werkt de globale standaard bij voor alle beschikbare accounts",
            tierOverrideBadge: "Niveau-overschrijving actief",
            resetTierOverride: "Gebruik globaal",
            toastModelRestrictedKeep: (name) => `${name} is beperkt op dit account — huidig model behouden.`,
            toastModelFallback: (wanted, used) => `${wanted} is beperkt — fallback gebruikt: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} is beperkt of niet beschikbaar op dit account.`,
            toastTierOverrideReset: "Niveau-overschrijving gewist; globale preset actief.",
            showLauncherTitle: "Zwevende snelle-instellingenbalk tonen",
            showLauncherDesc: "Toont de balk rechtsonder met presetknoppen (altijd bereikbaar via Alt+Shift+S of Tampermonkey-menu).",
            secSwitcher: "Google-accountwisselaar",
            enableSwitcherTitle: "Beperkte links automatisch wisselen",
            enableSwitcherDesc: "Probeert automatisch alle ingelogde Google-accounts (/u/0/, /u/1/, …) bij geen toegang en slaat het werkende account op.",
            cachedMappingsHint: "Gecachte prompt → account-koppelingen",
            clearCache: "Accountcache wissen",
            footerHint: "Automatisch opgeslagen · Alt+Shift+S",
            applyNow: "Nu toepassen",
            done: "Klaar",
            closeSettingsAria: "Instellingen sluiten",
            closeNoticeAria: "Melding sluiten",
            toastModelsLoaded: (n) => `${n} modellen geladen.`,
            toastModelsFailed: "Kon de modellijst op deze pagina niet lezen.",
            toastScanDone: (n) => `${n} modellen gescand en Thinking Levels opgeslagen.`,
            toastCacheCleared: "Cache met accountlinks gewist.",
            toastModelUpdated: (name) => `Presetmodel bijgewerkt: ${name}`,
            toastThinkingUpdated: (lvl) => `Preset Thinking Level bijgewerkt: ${lvl}`,
            toastSwitchedAccount: (idx) => `Gewisseld naar Google-account /u/${idx}/`,
            toastOpenChatFirst: "Open eerst een AI Studio-chat om modellen te scannen.",
            toastPresetCreated: (name) => `${name} aangemaakt`,
            toastPresetUpdatedFromPage: (name) => `${name} bijgewerkt vanaf huidige pagina`,
            toastPresetCaptureFailed: "Kon actief model niet van de pagina lezen.",
            toastPresetDeleted: "Preset verwijderd.",
            scanPreparing: "Modelscan voorbereiden…",
            scanReading: "Modelcatalogus lezen…",
            scanStep: (i, total, name) => `Scannen (${i}/${total}): ${name}`,
            scanRestoring: "Origineel model herstellen…",
            cancel: "Annuleren",
            deniedTitle: "Toegang geweigerd op alle accounts",
            deniedSubtitle: (tried) => `Geprobeerd: ${tried}`,
            deniedBody: "Power Suite heeft elk ingelogd Google-account in dit browserprofiel gecontroleerd en geen enkel account kon deze link openen.",
            deniedReason1Title: "Niet ingelogd: ",
            deniedReason1Body: "Het Google-account met toegang tot dit item is niet ingelogd op dit profiel.",
            deniedReason2Title: "Verwijderd of niet gedeeld: ",
            deniedReason2Body: "De prompt of het gesprek is verwijderd, of de deelrechten zijn ingetrokken.",
            retryFromZero: "Opnieuw proberen vanaf /u/0/",
            dismiss: "Sluiten",
            menuOpen: "Power Suite-instellingen openen",
            menuApply: "Actieve preset nu toepassen",
            menuNextPreset: "Wisselen naar volgende preset (Alt+Shift+P)",
            menuScan: "Alle model-Thinking Levels scannen (AI Studio)"
        },
        pl: {
            dir: "ltr",
            langLabel: "Język",
            subtitleAi: "Presety AI Studio · Thinking Level · Przełącznik kont",
            subtitleGemini: "Presety Gemini · Chat/Task · Narzędzia · Przełącznik kont",
            launcherPaused: "Domyślne wstrzymane",
            launcherTooltip: "Otwórz ustawienia Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Następny preset (Alt+Shift+P)",
            captureTooltip: "Zapisz bieżące ustawienia strony jako Preset",
            presetSwitchTooltip: (n, name) => `Przełącz na ${name} (Alt+Shift+${n})`,
            secPresets: "Presety",
            activePresetLabel: "Aktywny preset",
            presetNameLabel: "Nazwa presetu",
            presetDefaultBadge: "Domyślny",
            newPresetBtn: "+ Nowy preset",
            saveFromPageBtn: "Zapisz UI strony → Preset",
            saveAsNewFromPageBtn: "+ Zapisz UI jako nowy",
            updateActiveFromPageBtn: "Zaktualizuj aktywny preset",
            nextPresetBtn: "Następny ↻",
            deletePresetBtn: "Usuń",
            presetShortcutsHint: "Skróty: Alt+Shift+1..3 (wybór) · Alt+Shift+P (następny)",
            secDefaults: "Domyślne AI Studio",
            secGeminiDefaults: "Domyślne Gemini Web",
            enableDefaultsTitle: "Auto-stosuj aktywny preset (AI Studio)",
            enableDefaultsDesc: "Wymusza aktywny preset (model, Thinking Level i Grounding) po odświeżeniu i w nowych czatach.",
            enableGeminiTitle: "Auto-stosuj aktywny preset (Gemini)",
            enableGeminiDesc: "Wymusza tryb Chat/Task, model, Thinking Level i narzędzia w nowych czatach Gemini.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Szukaj modeli po nazwie lub slugu...",
            refreshList: "Odśwież listę",
            loading: "Ładowanie...",
            noModelsOnPage: "Nie znaleziono pasujących modeli. Kliknij „Odśwież listę”, aby pobrać z AI Studio.",
            openAiStudioForModels: "Otwórz aistudio.google.com, aby załadować listę modeli.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skanuj wszystkie modele",
            detectingLevels: "Wykrywanie poziomów dla tego modelu…",
            levelsSavedSuffix: "(zapisano — wybierz lub Skanuj wszystkie)",
            levelsUnknown: "Nieznany (wybierz w AI Studio lub Skanuj wszystkie)",
            stickyTitle: "Zapamiętaj ostatni wybór (Sticky Sync)",
            stickyDesc: "Gdy ręcznie zmienisz model lub Thinking Level, aktywny preset zaktualizuje się automatycznie.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Określa, czy Grounding with Google Search ma być Włączone, Wyłączone czy domyślne.",
            groundingDefault: "Domyślnie",
            groundingOn: "Wł.",
            groundingOff: "Wył.",
            geminiModeLabel: "Tryb startowy (nowe czaty)",
            geminiChatDefaultTitle: "Domyślne Chat",
            geminiTaskDefaultTitle: "Domyślne Task",
            geminiToolLabel: "Narzędzie menu + (tryb Chat)",
            geminiToolNone: "Brak",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Po ręcznym przełączeniu na Task",
            geminiChatSwitchLabel: "Po ręcznym przełączeniu na Chat",
            geminiKeepCurrent: "Zachowaj bieżący",
            geminiSwitchToTaskDefault: "Przełącz na domyślne Task",
            geminiSwitchToChatDefault: "Przełącz na domyślne Chat",
            fallbackModelsLabel: "Kolejność zapasowa (gdy ograniczony)",
            addFallbackOption: "+ Dodaj model zapasowy…",
            restrictedTag: "Ograniczony",
            scopeLabel: "Zastosuj zmiany do",
            scopeTierBtn: "Tylko ten plan",
            scopeGlobalBtn: "Wszystkie konta",
            scopeTierDesc: (n) => `Zapisuje tylko dla kont z tymi ${n} odblokowanymi modelami`,
            scopeGlobalDesc: "Aktualizuje globalne ustawienia na wszystkich dostępnych kontach",
            tierOverrideBadge: "Aktywne nadpisanie planu",
            resetTierOverride: "Użyj globalnych",
            toastModelRestrictedKeep: (name) => `${name} jest ograniczony na tym koncie — zachowano bieżący model.`,
            toastModelFallback: (wanted, used) => `${wanted} jest ograniczony — użyto zapasowego: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} jest ograniczone lub niedostępne na tym koncie.`,
            toastTierOverrideReset: "Wyczyszczono nadpisanie planu; użyto presetu globalnego.",
            showLauncherTitle: "Pokaż pływający pasek szybkich ustawień",
            showLauncherDesc: "Wyświetla pasek w prawym dolnym rogu z przyciskami presetów (zawsze dostępny przez Alt+Shift+S lub menu Tampermonkey).",
            secSwitcher: "Przełącznik kont Google",
            enableSwitcherTitle: "Automatycznie przełączaj ograniczone linki",
            enableSwitcherDesc: "Automatycznie sprawdza wszystkie zalogowane konta Google (/u/0/, /u/1/, …) przy braku dostępu i zapisuje działające konto.",
            cachedMappingsHint: "Zapisane powiązania prompt → konto",
            clearCache: "Wyczyść pamięć kont",
            footerHint: "Zapisywane automatycznie · Alt+Shift+S",
            applyNow: "Zastosuj teraz",
            done: "Gotowe",
            closeSettingsAria: "Zamknij ustawienia",
            closeNoticeAria: "Zamknij powiadomienie",
            toastModelsLoaded: (n) => `Załadowano ${n} modeli.`,
            toastModelsFailed: "Nie udało się odczytać listy modeli na tej stronie.",
            toastScanDone: (n) => `Przeskanowano ${n} modeli i zapisano Thinking Levels.`,
            toastCacheCleared: "Wyczyszczono pamięć powiązań kont.",
            toastModelUpdated: (name) => `Zaktualizowano model presetu: ${name}`,
            toastThinkingUpdated: (lvl) => `Zaktualizowano Thinking Level presetu: ${lvl}`,
            toastSwitchedAccount: (idx) => `Przełączono na konto Google /u/${idx}/`,
            toastOpenChatFirst: "Najpierw otwórz czat AI Studio, aby zeskanować modele.",
            toastPresetCreated: (name) => `Utworzono ${name}`,
            toastPresetUpdatedFromPage: (name) => `Zaktualizowano ${name} z bieżącej strony`,
            toastPresetCaptureFailed: "Nie udało się odczytać aktywnego modelu ze strony.",
            toastPresetDeleted: "Preset usunięty.",
            scanPreparing: "Przygotowywanie skanowania modeli…",
            scanReading: "Odczytywanie katalogu modeli…",
            scanStep: (i, total, name) => `Skanowanie (${i}/${total}): ${name}`,
            scanRestoring: "Przywracanie pierwotnego modelu…",
            cancel: "Anuluj",
            deniedTitle: "Odmowa dostępu na wszystkich kontach",
            deniedSubtitle: (tried) => `Sprawdzono: ${tried}`,
            deniedBody: "Power Suite sprawdził wszystkie zalogowane konta Google w tym profilu przeglądarki i żadne nie mogło otworzyć tego linku.",
            deniedReason1Title: "Brak logowania: ",
            deniedReason1Body: "Konto Google będące właścicielem lub mające dostęp nie jest zalogowane na tym profilu.",
            deniedReason2Title: "Usunięto lub cofnięto dostęp: ",
            deniedReason2Body: "Prompt lub rozmowa zostały usunięte albo cofnięto uprawnienia udostępniania.",
            retryFromZero: "Ponów od /u/0/",
            dismiss: "Zamknij",
            menuOpen: "Otwórz ustawienia Power Suite",
            menuApply: "Zastosuj aktywny preset teraz",
            menuNextPreset: "Przełącz na następny preset (Alt+Shift+P)",
            menuScan: "Skanuj Thinking Levels wszystkich modeli (AI Studio)"
        },
        uk: {
            dir: "ltr",
            langLabel: "Мова",
            subtitleAi: "Пресети AI Studio · Thinking Level · Перемикач акаунтів",
            subtitleGemini: "Пресети Gemini · Chat/Task · Інструменти · Перемикач акаунтів",
            launcherPaused: "Автоналаштування на паузі",
            launcherTooltip: "Відкрити налаштування Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Наступний пресет (Alt+Shift+P)",
            captureTooltip: "Зберегти поточні налаштування сторінки як пресет",
            presetSwitchTooltip: (n, name) => `Перемкнути на ${name} (Alt+Shift+${n})`,
            secPresets: "Пресети",
            activePresetLabel: "Активний пресет",
            presetNameLabel: "Назва пресета",
            presetDefaultBadge: "За замовчуванням",
            newPresetBtn: "+ Новий пресет",
            saveFromPageBtn: "Зберегти зі сторінки → Пресет",
            saveAsNewFromPageBtn: "+ Зберегти зі сторінки як новий",
            updateActiveFromPageBtn: "Оновити активний пресет",
            nextPresetBtn: "Далі ↻",
            deletePresetBtn: "Видалити",
            presetShortcutsHint: "Клавіші: Alt+Shift+1..3 (вибір) · Alt+Shift+P (далі)",
            secDefaults: "Налаштування AI Studio",
            secGeminiDefaults: "Налаштування Gemini Web",
            enableDefaultsTitle: "Автозастосування активного пресета (AI Studio)",
            enableDefaultsDesc: "Застосовує активний пресет (модель, Thinking Level і Grounding) під час оновлення та в нових чатах.",
            enableGeminiTitle: "Автозастосування активного пресета (Gemini)",
            enableGeminiDesc: "Застосовує режим Chat/Task, модель, Thinking Level та інструменти в нових чатах Gemini.",
            defaultModelLabel: "Модель",
            searchPlaceholder: "Пошук моделей за назвою або slug...",
            refreshList: "Оновити список",
            loading: "Завантаження...",
            noModelsOnPage: "Моделі не знайдено. Натисніть «Оновити список», щоб зчитати AI Studio.",
            openAiStudioForModels: "Відкрийте aistudio.google.com, щоб завантажити список моделей.",
            thinkingLabel: "Thinking Level",
            scanAll: "Сканувати всі моделі",
            detectingLevels: "Визначення рівнів для цієї моделі…",
            levelsSavedSuffix: "(збережено — оберіть або Сканувати всі)",
            levelsUnknown: "Невідомо (оберіть в AI Studio або Сканувати всі)",
            stickyTitle: "Запам’ятати останній вибір (Sticky Sync)",
            stickyDesc: "При ручній зміні моделі або Thinking Level автоматично оновлює активний пресет.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Керує станом Grounding with Google Search: увімк., вимк. або за замовчуванням AI Studio.",
            groundingDefault: "За замовчуванням",
            groundingOn: "Увімк.",
            groundingOff: "Вимк.",
            geminiModeLabel: "Стартовий режим (нові чати)",
            geminiChatDefaultTitle: "За замовчуванням для Chat",
            geminiTaskDefaultTitle: "За замовчуванням для Task",
            geminiToolLabel: "Інструмент меню + (режим Chat)",
            geminiToolNone: "Немає",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "При ручному переході в Task",
            geminiChatSwitchLabel: "При ручному переході в Chat",
            geminiKeepCurrent: "Залишити поточне",
            geminiSwitchToTaskDefault: "Перейти до налаштувань Task",
            geminiSwitchToChatDefault: "Перейти до налаштувань Chat",
            fallbackModelsLabel: "Резервний порядок (якщо обмежено)",
            addFallbackOption: "+ Додати резервну модель…",
            restrictedTag: "Обмежено",
            scopeLabel: "Застосувати зміни до",
            scopeTierBtn: "Лише цей рівень",
            scopeGlobalBtn: "Усі акаунти",
            scopeTierDesc: (n) => `Зберігає лише для акаунтів із цими ${n} розблокованими моделями`,
            scopeGlobalDesc: "Оновлює глобальне налаштування для всіх доступних акаунтів",
            tierOverrideBadge: "Активне перевизначення рівня",
            resetTierOverride: "Викор. глобальне",
            toastModelRestrictedKeep: (name) => `${name} обмежено в цьому акаунті — залишено поточну модель.`,
            toastModelFallback: (wanted, used) => `${wanted} обмежено — використано резерв: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} обмежено або недоступно в цьому акаунті.`,
            toastTierOverrideReset: "Перевизначення рівня очищено; використовується глобальний пресет.",
            showLauncherTitle: "Показувати плаваючу панель швидких налаштувань",
            showLauncherDesc: "Показує панель унизу праворуч із кнопками пресетів (завжди доступно через Alt+Shift+S або меню Tampermonkey).",
            secSwitcher: "Перемикач акаунтів Google",
            enableSwitcherTitle: "Автоперемикання обмежених посилань",
            enableSwitcherDesc: "Автоматично перевіряє всі авторизовані акаунти Google (/u/0/, /u/1/, …) за відсутності доступу та кешує робочий акаунт.",
            cachedMappingsHint: "Кешовані зв’язки промпт → акаунт",
            clearCache: "Очистити кеш акаунтів",
            footerHint: "Зберігається автоматично · Alt+Shift+S",
            applyNow: "Застосувати зараз",
            done: "Готово",
            closeSettingsAria: "Закрити налаштування",
            closeNoticeAria: "Закрити сповіщення",
            toastModelsLoaded: (n) => `Завантажено моделей: ${n}.`,
            toastModelsFailed: "Не вдалося зчитати список моделей на цій сторінці.",
            toastScanDone: (n) => `Проскановано моделей: ${n}, Thinking Levels збережено.`,
            toastCacheCleared: "Кеш посилань акаунтів очищено.",
            toastModelUpdated: (name) => `Модель пресета оновлено: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level пресета оновлено: ${lvl}`,
            toastSwitchedAccount: (idx) => `Перемкнуто на акаунт Google /u/${idx}/`,
            toastOpenChatFirst: "Спочатку відкрийте чат AI Studio, щоб сканувати моделі.",
            toastPresetCreated: (name) => `Створено ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} оновлено з поточної сторінки`,
            toastPresetCaptureFailed: "Не вдалося зчитати активну модель зі сторінки.",
            toastPresetDeleted: "Пресет видалено.",
            scanPreparing: "Підготовка сканування моделей…",
            scanReading: "Зчитування каталогу моделей…",
            scanStep: (i, total, name) => `Сканування (${i}/${total}): ${name}`,
            scanRestoring: "Відновлення початкової моделі…",
            cancel: "Скасувати",
            deniedTitle: "Доступ заборонено в усіх акаунтах",
            deniedSubtitle: (tried) => `Перевірено: ${tried}`,
            deniedBody: "Power Suite перевірив усі авторизовані акаунти Google у цьому профілі браузера, і жоден не зміг відкрити це посилання.",
            deniedReason1Title: "Не виконано вхід: ",
            deniedReason1Body: "Акаунт Google, який має доступ до цього елемента, не авторизований у цьому профілі.",
            deniedReason2Title: "Видалено або скасовано доступ: ",
            deniedReason2Body: "Промпт або розмову видалено, або права доступу відкликано.",
            retryFromZero: "Спробувати з /u/0/",
            dismiss: "Закрити",
            menuOpen: "Відкрити налаштування Power Suite",
            menuApply: "Застосувати активний пресет зараз",
            menuNextPreset: "Наступний пресет (Alt+Shift+P)",
            menuScan: "Сканувати Thinking Levels усіх моделей (AI Studio)"
        },
        ro: {
            dir: "ltr",
            langLabel: "Limbă",
            subtitleAi: "Preseturi AI Studio · Thinking Level · Comutare cont",
            subtitleGemini: "Preseturi Gemini · Chat/Task · Instrumente · Comutare cont",
            launcherPaused: "Setări implicite oprite",
            launcherTooltip: "Deschide setările Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Presetul următor (Alt+Shift+P)",
            captureTooltip: "Salvează setările curente ale paginii ca Preset",
            presetSwitchTooltip: (n, name) => `Comută la ${name} (Alt+Shift+${n})`,
            secPresets: "Preseturi",
            activePresetLabel: "Preset activ",
            presetNameLabel: "Nume preset",
            presetDefaultBadge: "Implicit",
            newPresetBtn: "+ Preset nou",
            saveFromPageBtn: "Salvează UI pagină → Preset",
            saveAsNewFromPageBtn: "+ Salvează UI ca nou",
            updateActiveFromPageBtn: "Actualizează presetul activ",
            nextPresetBtn: "Următorul ↻",
            deletePresetBtn: "Șterge",
            presetShortcutsHint: "Scurtături: Alt+Shift+1..3 (direct) · Alt+Shift+P (următorul)",
            secDefaults: "Setări implicite AI Studio",
            secGeminiDefaults: "Setări implicite Gemini Web",
            enableDefaultsTitle: "Aplică automat presetul activ (AI Studio)",
            enableDefaultsDesc: "Aplică presetul activ (model, Thinking Level și Grounding) la reîncărcare și în chat-urile noi.",
            enableGeminiTitle: "Aplică automat presetul activ (Gemini)",
            enableGeminiDesc: "Aplică modul Chat/Task, modelul, Thinking Level și instrumentele în chat-urile noi Gemini.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Caută modele după nume sau slug...",
            refreshList: "Reîmprospătează lista",
            loading: "Se încarcă...",
            noModelsOnPage: "Nu s-au găsit modele. Apasă „Reîmprospătează lista” pentru a citi AI Studio.",
            openAiStudioForModels: "Deschide aistudio.google.com pentru a încărca lista de modele.",
            thinkingLabel: "Thinking Level",
            scanAll: "Scanează toate modelele",
            detectingLevels: "Se detectează nivelurile pentru acest model…",
            levelsSavedSuffix: "(salvat — selectează sau Scanează toate)",
            levelsUnknown: "Necunoscut (selectează în AI Studio sau Scanează toate)",
            stickyTitle: "Reține ultima selecție (Sticky Sync)",
            stickyDesc: "Când schimbi manual modelul sau Thinking Level, actualizează automat presetul activ.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Controlează dacă Grounding with Google Search este Pornit, Oprit sau implicit.",
            groundingDefault: "Implicit",
            groundingOn: "Pornit",
            groundingOff: "Oprit",
            geminiModeLabel: "Mod de pornire (chat-uri noi)",
            geminiChatDefaultTitle: "Implicit Chat",
            geminiTaskDefaultTitle: "Implicit Task",
            geminiToolLabel: "Instrument meniu + (modul Chat)",
            geminiToolNone: "Niciunul",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "La comutarea manuală la Task",
            geminiChatSwitchLabel: "La comutarea manuală la Chat",
            geminiKeepCurrent: "Păstrează curent",
            geminiSwitchToTaskDefault: "Comută la implicit Task",
            geminiSwitchToChatDefault: "Comută la implicit Chat",
            fallbackModelsLabel: "Ordine de rezervă (dacă e restricționat)",
            addFallbackOption: "+ Adaugă model de rezervă…",
            restrictedTag: "Restricționat",
            scopeLabel: "Aplică modificările la",
            scopeTierBtn: "Doar acest nivel",
            scopeGlobalBtn: "Toate conturile",
            scopeTierDesc: (n) => `Salvează doar pentru conturile cu aceste ${n} modele deblocate`,
            scopeGlobalDesc: "Actualizează setarea globală pe toate conturile disponibile",
            tierOverrideBadge: "Suprascriere nivel activă",
            resetTierOverride: "Folosește global",
            toastModelRestrictedKeep: (name) => `${name} este restricționat pe acest cont — se păstrează modelul curent.`,
            toastModelFallback: (wanted, used) => `${wanted} este restricționat — se folosește rezerva: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} este restricționat sau indisponibil pe acest cont.`,
            toastTierOverrideReset: "Suprascrierea de nivel a fost ștearsă; se folosește presetul global.",
            showLauncherTitle: "Afișează bara plutitoare de acces rapid",
            showLauncherDesc: "Afișează bara din dreapta jos cu butoane pentru preseturi (mereu accesibilă prin Alt+Shift+S sau meniul Tampermonkey).",
            secSwitcher: "Comutator conturi Google",
            enableSwitcherTitle: "Comută automat linkurile restricționate",
            enableSwitcherDesc: "Încearcă automat toate conturile Google conectate (/u/0/, /u/1/, …) când lipsește accesul și memorează contul funcțional.",
            cachedMappingsHint: "Asocieri memorate prompt → cont",
            clearCache: "Golește cache-ul conturilor",
            footerHint: "Salvat automat · Alt+Shift+S",
            applyNow: "Aplică acum",
            done: "Gata",
            closeSettingsAria: "Închide setările",
            closeNoticeAria: "Închide notificarea",
            toastModelsLoaded: (n) => `S-au încărcat ${n} modele.`,
            toastModelsFailed: "Nu s-a putut citi lista de modele de pe această pagină.",
            toastScanDone: (n) => `S-au scanat ${n} modele și s-au salvat Thinking Levels.`,
            toastCacheCleared: "Cache-ul linkurilor de cont a fost golit.",
            toastModelUpdated: (name) => `Modelul presetului actualizat: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level al presetului actualizat: ${lvl}`,
            toastSwitchedAccount: (idx) => `Comutat la contul Google /u/${idx}/`,
            toastOpenChatFirst: "Deschide mai întâi un chat AI Studio pentru a scana modelele.",
            toastPresetCreated: (name) => `Creat ${name}`,
            toastPresetUpdatedFromPage: (name) => `Actualizat ${name} din pagina curentă`,
            toastPresetCaptureFailed: "Nu s-a putut citi modelul activ din pagină.",
            toastPresetDeleted: "Preset șters.",
            scanPreparing: "Se pregătește scanarea modelelor…",
            scanReading: "Se citește catalogul de modele…",
            scanStep: (i, total, name) => `Scanare (${i}/${total}): ${name}`,
            scanRestoring: "Se restaurează modelul inițial…",
            cancel: "Anulează",
            deniedTitle: "Acces refuzat pe toate conturile",
            deniedSubtitle: (tried) => `Încercat ${tried}`,
            deniedBody: "Power Suite a verificat fiecare cont Google conectat în acest profil de browser și niciunul nu a putut deschide acest link.",
            deniedReason1Title: "Neconectat: ",
            deniedReason1Body: "Contul Google care deține sau are acces la acest element nu este conectat în acest profil.",
            deniedReason2Title: "Șters sau nepartajat: ",
            deniedReason2Body: "Promptul sau conversația a fost ștearsă, ori permisiunile de partajare au fost revocate.",
            retryFromZero: "Reîncearcă de la /u/0/",
            dismiss: "Închide",
            menuOpen: "Deschide setările Power Suite",
            menuApply: "Aplică presetul activ acum",
            menuNextPreset: "Comută la presetul următor (Alt+Shift+P)",
            menuScan: "Scanează Thinking Levels pentru toate modelele (AI Studio)"
        },
        cs: {
            dir: "ltr",
            langLabel: "Jazyk",
            subtitleAi: "Presety AI Studio · Thinking Level · Přepínač účtů",
            subtitleGemini: "Presety Gemini · Chat/Task · Nástroje · Přepínač účtů",
            launcherPaused: "Výchozí pozastaveno",
            launcherTooltip: "Otevřít nastavení Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Další preset (Alt+Shift+P)",
            captureTooltip: "Uložit aktuální nastavení stránky jako Preset",
            presetSwitchTooltip: (n, name) => `Přepnout na ${name} (Alt+Shift+${n})`,
            secPresets: "Presety",
            activePresetLabel: "Aktivní preset",
            presetNameLabel: "Název presetu",
            presetDefaultBadge: "Výchozí",
            newPresetBtn: "+ Nový preset",
            saveFromPageBtn: "Uložit UI stránky → Preset",
            saveAsNewFromPageBtn: "+ Uložit UI jako nový",
            updateActiveFromPageBtn: "Aktualizovat aktivní preset",
            nextPresetBtn: "Další ↻",
            deletePresetBtn: "Smazat",
            presetShortcutsHint: "Zkratky: Alt+Shift+1..3 (přímá) · Alt+Shift+P (další)",
            secDefaults: "Výchozí AI Studio",
            secGeminiDefaults: "Výchozí Gemini Web",
            enableDefaultsTitle: "Automaticky použít aktivní preset (AI Studio)",
            enableDefaultsDesc: "Použije aktivní preset (model, Thinking Level a Grounding) při obnovení a v nových chatech.",
            enableGeminiTitle: "Automaticky použít aktivní preset (Gemini)",
            enableGeminiDesc: "Použije režim Chat/Task, model, Thinking Level a nástroje v nových chatech Gemini.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Hledat modely podle názvu nebo slugu...",
            refreshList: "Obnovit seznam",
            loading: "Načítání...",
            noModelsOnPage: "Nenalezeny žádné modely. Klikněte na „Obnovit seznam“ pro načtení z AI Studio.",
            openAiStudioForModels: "Otevřete aistudio.google.com pro načtení seznamu modelů.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skenovat všechny modely",
            detectingLevels: "Zjišťování úrovní pro tento model…",
            levelsSavedSuffix: "(uloženo — vyberte nebo Skenovat vše)",
            levelsUnknown: "Neznámé (vyberte v AI Studio nebo Skenovat vše)",
            stickyTitle: "Zapamatovat poslední výběr (Sticky Sync)",
            stickyDesc: "Při ruční změně modelu nebo Thinking Level automaticky aktualizuje aktivní preset.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Určuje, zda je Grounding with Google Search Zapnuto, Vypnuto nebo výchozí.",
            groundingDefault: "Výchozí",
            groundingOn: "Zapnuto",
            groundingOff: "Vypnuto",
            geminiModeLabel: "Počáteční režim (nové chaty)",
            geminiChatDefaultTitle: "Výchozí Chat",
            geminiTaskDefaultTitle: "Výchozí Task",
            geminiToolLabel: "Nástroj menu + (režim Chat)",
            geminiToolNone: "Žádný",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Při ručním přepnutí na Task",
            geminiChatSwitchLabel: "Při ručním přepnutí na Chat",
            geminiKeepCurrent: "Ponechat aktuální",
            geminiSwitchToTaskDefault: "Přepnout na výchozí Task",
            geminiSwitchToChatDefault: "Přepnout na výchozí Chat",
            fallbackModelsLabel: "Záložní pořadí (pokud omezeno)",
            addFallbackOption: "+ Přidat záložní model…",
            restrictedTag: "Omezeno",
            scopeLabel: "Použít úpravy na",
            scopeTierBtn: "Pouze tato úroveň",
            scopeGlobalBtn: "Všechny účty",
            scopeTierDesc: (n) => `Uloží pouze pro účty s těmito ${n} odemčenými modely`,
            scopeGlobalDesc: "Aktualizuje globální výchozí nastavení pro všechny dostupné účty",
            tierOverrideBadge: "Aktivní přepsání úrovně",
            resetTierOverride: "Použít globální",
            toastModelRestrictedKeep: (name) => `${name} je na tomto účtu omezen — ponechán aktuální model.`,
            toastModelFallback: (wanted, used) => `${wanted} je omezen — použit záložní: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} je na tomto účtu omezeno nebo nedostupné.`,
            toastTierOverrideReset: "Přepsání úrovně smazáno; použit globální preset.",
            showLauncherTitle: "Zobrazit plovoucí panel rychlých nastavení",
            showLauncherDesc: "Zobrazí panel vpravo dole s tlačítky presetů (vždy dostupné přes Alt+Shift+S nebo menu Tampermonkey).",
            secSwitcher: "Přepínač účtů Google",
            enableSwitcherTitle: "Automaticky přepínat omezené odkazy",
            enableSwitcherDesc: "Automaticky vyzkouší všechny přihlášené účty Google (/u/0/, /u/1/, …) při chybějícím přístupu a uloží funkční účet.",
            cachedMappingsHint: "Uložená mapování prompt → účet",
            clearCache: "Vymazat mezipaměť účtů",
            footerHint: "Ukládáno automaticky · Alt+Shift+S",
            applyNow: "Použít nyní",
            done: "Hotovo",
            closeSettingsAria: "Zavřít nastavení",
            closeNoticeAria: "Zavřít oznámení",
            toastModelsLoaded: (n) => `Načteno ${n} modelů.`,
            toastModelsFailed: "Nepodařilo se načíst seznam modelů na této stránce.",
            toastScanDone: (n) => `Naskenováno ${n} modelů a uloženy Thinking Levels.`,
            toastCacheCleared: "Mezipaměť odkazů účtů vymazána.",
            toastModelUpdated: (name) => `Model presetu aktualizován: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level presetu aktualizován: ${lvl}`,
            toastSwitchedAccount: (idx) => `Přepnuto na účet Google /u/${idx}/`,
            toastOpenChatFirst: "Nejprve otevřete chat AI Studio pro skenování modelů.",
            toastPresetCreated: (name) => `Vytvořeno ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} aktualizován z aktuální stránky`,
            toastPresetCaptureFailed: "Nepodařilo se přečíst aktivní model ze stránky.",
            toastPresetDeleted: "Preset smazán.",
            scanPreparing: "Příprava skenování modelů…",
            scanReading: "Čtení katalogu modelů…",
            scanStep: (i, total, name) => `Skenování (${i}/${total}): ${name}`,
            scanRestoring: "Obnovování původního modelu…",
            cancel: "Zrušit",
            deniedTitle: "Přístup odepřen na všech účtech",
            deniedSubtitle: (tried) => `Vyzkoušeno: ${tried}`,
            deniedBody: "Power Suite zkontroloval všechny přihlášené účty Google v tomto profilu prohlížeče a žádný nemohl tento odkaz otevřít.",
            deniedReason1Title: "Nepřihlášen: ",
            deniedReason1Body: "Účet Google vlastnící nebo mající přístup k této položce není v tomto profilu přihlášen.",
            deniedReason2Title: "Smazáno nebo nesdíleno: ",
            deniedReason2Body: "Prompt nebo konverzace byla smazána, nebo byla odvolána oprávnění ke sdílení.",
            retryFromZero: "Zkusit znovu od /u/0/",
            dismiss: "Zavřít",
            menuOpen: "Otevřít nastavení Power Suite",
            menuApply: "Použít aktivní preset nyní",
            menuNextPreset: "Přepnout na další preset (Alt+Shift+P)",
            menuScan: "Skenovat Thinking Levels všech modelů (AI Studio)"
        },
        hu: {
            dir: "ltr",
            langLabel: "Nyelv",
            subtitleAi: "AI Studio előbeállítások · Thinking Level · Fiókváltó",
            subtitleGemini: "Gemini előbeállítások · Chat/Task · Eszközök · Fiókváltó",
            launcherPaused: "Alapértelmezések szüneteltetve",
            launcherTooltip: "Power Suite beállítások megnyitása (Alt+Shift+S)",
            nextPresetTooltip: "Következő preset (Alt+Shift+P)",
            captureTooltip: "Aktuális oldalbeállítások mentése Presetként",
            presetSwitchTooltip: (n, name) => `Váltás erre: ${name} (Alt+Shift+${n})`,
            secPresets: "Presetek",
            activePresetLabel: "Aktív preset",
            presetNameLabel: "Preset neve",
            presetDefaultBadge: "Alapértelmezett",
            newPresetBtn: "+ Új preset",
            saveFromPageBtn: "Oldal UI mentése → Preset",
            saveAsNewFromPageBtn: "+ Oldal UI mentése újként",
            updateActiveFromPageBtn: "Aktív preset frissítése",
            nextPresetBtn: "Következő ↻",
            deletePresetBtn: "Törlés",
            presetShortcutsHint: "Gyorsbillentyűk: Alt+Shift+1..3 (ugrás) · Alt+Shift+P (következő)",
            secDefaults: "AI Studio alapértelmezések",
            secGeminiDefaults: "Gemini Web alapértelmezések",
            enableDefaultsTitle: "Aktív preset automatikus alkalmazása (AI Studio)",
            enableDefaultsDesc: "Frissítéskor és új chatekben alkalmazza az aktív presetet (modell, Thinking Level és Grounding).",
            enableGeminiTitle: "Aktív preset automatikus alkalmazása (Gemini)",
            enableGeminiDesc: "Új Gemini chatekben alkalmazza a Chat/Task módot, modellt, Thinking Levelt és eszközöket.",
            defaultModelLabel: "Modell",
            searchPlaceholder: "Modellek keresése név vagy slug alapján...",
            refreshList: "Lista frissítése",
            loading: "Betöltés...",
            noModelsOnPage: "Nincs találat. Kattints a „Lista frissítése” gombra az AI Studio beolvasásához.",
            openAiStudioForModels: "Nyisd meg az aistudio.google.com oldalt a modelllista betöltéséhez.",
            thinkingLabel: "Thinking Level",
            scanAll: "Összes modell beolvasása",
            detectingLevels: "Szintek észlelése ehhez a modellhez…",
            levelsSavedSuffix: "(mentve — válassz vagy Összes beolvasása)",
            levelsUnknown: "Ismeretlen (válaszd ki az AI Studio-ban vagy Összes beolvasása)",
            stickyTitle: "Utolsó választás megjegyzése (Sticky Sync)",
            stickyDesc: "Modell vagy Thinking Level kézi módosításakor automatikusan frissíti az aktív presetet.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Beállítja, hogy a Grounding with Google Search Be, Ki vagy AI Studio alapértelmezett legyen.",
            groundingDefault: "Alapértelmezett",
            groundingOn: "Be",
            groundingOff: "Ki",
            geminiModeLabel: "Kezdő mód (új chatek)",
            geminiChatDefaultTitle: "Chat alapértelmezés",
            geminiTaskDefaultTitle: "Task alapértelmezés",
            geminiToolLabel: "+ Menü eszköz (Chat mód)",
            geminiToolNone: "Nincs",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Kézi Task-ra váltáskor",
            geminiChatSwitchLabel: "Kézi Chat-re váltáskor",
            geminiKeepCurrent: "Jelenlegi megtartása",
            geminiSwitchToTaskDefault: "Váltás Task alapértelmezettre",
            geminiSwitchToChatDefault: "Váltás Chat alapértelmezettre",
            fallbackModelsLabel: "Tartalék sorrend (ha korlátozott)",
            addFallbackOption: "+ Tartalék modell hozzáadása…",
            restrictedTag: "Korlátozott",
            scopeLabel: "Módosítások alkalmazása",
            scopeTierBtn: "Csak ez a szint",
            scopeGlobalBtn: "Minden fiók",
            scopeTierDesc: (n) => `Csak azokra a fiókokra menti, ahol ez a(z) ${n} modell elérhető`,
            scopeGlobalDesc: "Frissíti a globális alapértelmezést minden elérhető fiókon",
            tierOverrideBadge: "Szint-felülbírálás aktív",
            resetTierOverride: "Globális használata",
            toastModelRestrictedKeep: (name) => `${name} korlátozott ebben a fiókban — jelenlegi modell megtartva.`,
            toastModelFallback: (wanted, used) => `${wanted} korlátozott — tartalék használata: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} korlátozott vagy nem érhető el ebben a fiókban.`,
            toastTierOverrideReset: "Szint-felülbírálás törölve; globális preset használatban.",
            showLauncherTitle: "Lebegő gyorsbeállítás-sáv megjelenítése",
            showLauncherDesc: "Megjeleníti a jobb alsó sávot a preset gombokkal (mindig elérhető Alt+Shift+S vagy a Tampermonkey menüvel).",
            secSwitcher: "Google fiókváltó",
            enableSwitcherTitle: "Korlátozott linkek automatikus váltása",
            enableSwitcherDesc: "Hozzáférés hiányában automatikusan végigpróbálja a bejelentkezett Google fiókokat (/u/0/, /u/1/, …) és gyorsítótárazza a működőt.",
            cachedMappingsHint: "Gyorsítótárazott prompt → fiók párosítások",
            clearCache: "Fiók-gyorsítótár törlése",
            footerHint: "Automatikusan mentve · Alt+Shift+S",
            applyNow: "Alkalmazás most",
            done: "Kész",
            closeSettingsAria: "Beállítások bezárása",
            closeNoticeAria: "Értesítés bezárása",
            toastModelsLoaded: (n) => `${n} modell betöltve.`,
            toastModelsFailed: "Nem sikerült beolvasni a modelllistát ezen az oldalon.",
            toastScanDone: (n) => `${n} modell beolvasva és a Thinking Levelek elmentve.`,
            toastCacheCleared: "Fióklink-gyorsítótár törölve.",
            toastModelUpdated: (name) => `Preset modell frissítve: ${name}`,
            toastThinkingUpdated: (lvl) => `Preset Thinking Level frissítve: ${lvl}`,
            toastSwitchedAccount: (idx) => `Átváltva a(z) /u/${idx}/ Google fiókra`,
            toastOpenChatFirst: "Előbb nyiss meg egy AI Studio chatet a modellek beolvasásához.",
            toastPresetCreated: (name) => `Létrehozva: ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} frissítve az aktuális oldalról`,
            toastPresetCaptureFailed: "Nem sikerült kiolvasni az aktív modellt az oldalról.",
            toastPresetDeleted: "Preset törölve.",
            scanPreparing: "Modellbeolvasás előkészítése…",
            scanReading: "Modellkatalógus olvasása…",
            scanStep: (i, total, name) => `Beolvasás (${i}/${total}): ${name}`,
            scanRestoring: "Eredeti modell visszaállítása…",
            cancel: "Mégse",
            deniedTitle: "Hozzáférés megtagadva minden fiókon",
            deniedSubtitle: (tried) => `Próbálva: ${tried}`,
            deniedBody: "A Power Suite ellenőrizte a böngészőprofilba bejelentkezett összes Google fiókot, és egyik sem tudta megnyitni ezt a linket.",
            deniedReason1Title: "Nincs bejelentkezve: ",
            deniedReason1Body: "A jogosult Google fiók nincs bejelentkezve ebben a böngészőprofilban.",
            deniedReason2Title: "Törölve vagy megosztás visszavonva: ",
            deniedReason2Body: "A prompt vagy beszélgetés törölve lett, vagy visszavonták a megosztási jogosultságokat.",
            retryFromZero: "Újra /u/0/ fióktól",
            dismiss: "Bezárás",
            menuOpen: "Power Suite beállítások megnyitása",
            menuApply: "Aktív preset alkalmazása most",
            menuNextPreset: "Váltás a következő presetre (Alt+Shift+P)",
            menuScan: "Összes modell Thinking Level beolvasása (AI Studio)"
        },
        el: {
            dir: "ltr",
            langLabel: "Γλώσσα",
            subtitleAi: "Προεπιλογές AI Studio · Thinking Level · Αλλαγή λογαριασμού",
            subtitleGemini: "Προεπιλογές Gemini · Chat/Task · Εργαλεία · Αλλαγή λογαριασμού",
            launcherPaused: "Προεπιλογές σε παύση",
            launcherTooltip: "Άνοιγμα ρυθμίσεων Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Επόμενο preset (Alt+Shift+P)",
            captureTooltip: "Αποθήκευση τρεχουσών ρυθμίσεων σελίδας ως Preset",
            presetSwitchTooltip: (n, name) => `Αλλαγή σε ${name} (Alt+Shift+${n})`,
            secPresets: "Presets",
            activePresetLabel: "Ενεργό Preset",
            presetNameLabel: "Όνομα Preset",
            presetDefaultBadge: "Προεπιλογή",
            newPresetBtn: "+ Νέο Preset",
            saveFromPageBtn: "Αποθήκευση UI σελίδας → Preset",
            saveAsNewFromPageBtn: "+ Αποθήκευση UI ως νέο",
            updateActiveFromPageBtn: "Ενημέρωση ενεργού Preset",
            nextPresetBtn: "Επόμενο ↻",
            deletePresetBtn: "Διαγραφή",
            presetShortcutsHint: "Συντομεύσεις: Alt+Shift+1..3 (μετάβαση) · Alt+Shift+P (επόμενο)",
            secDefaults: "Προεπιλογές AI Studio",
            secGeminiDefaults: "Προεπιλογές Gemini Web",
            enableDefaultsTitle: "Αυτόματη εφαρμογή ενεργού Preset (AI Studio)",
            enableDefaultsDesc: "Εφαρμόζει το ενεργό preset (μοντέλο, Thinking Level & Grounding) στην ανανέωση και σε νέες συνομιλίες.",
            enableGeminiTitle: "Αυτόματη εφαρμογή ενεργού Preset (Gemini)",
            enableGeminiDesc: "Εφαρμόζει λειτουργία Chat/Task, μοντέλο, Thinking Level και εργαλεία σε νέες συνομιλίες Gemini.",
            defaultModelLabel: "Μοντέλο",
            searchPlaceholder: "Αναζήτηση μοντέλων με όνομα ή slug...",
            refreshList: "Ανανέωση λίστας",
            loading: "Φόρτωση...",
            noModelsOnPage: "Δεν βρέθηκαν μοντέλα. Κάντε κλικ στο «Ανανέωση λίστας» για ανάγνωση από το AI Studio.",
            openAiStudioForModels: "Ανοίξτε το aistudio.google.com για να φορτώσετε τη λίστα μοντέλων.",
            thinkingLabel: "Thinking Level",
            scanAll: "Σάρωση όλων των μοντέλων",
            detectingLevels: "Ανίχνευση επιπέδων για αυτό το μοντέλο…",
            levelsSavedSuffix: "(αποθηκευμένο — επιλέξτε ή Σάρωση όλων)",
            levelsUnknown: "Άγνωστο (επιλέξτε στο AI Studio ή Σάρωση όλων)",
            stickyTitle: "Απομνημόνευση τελευταίας επιλογής (Sticky Sync)",
            stickyDesc: "Όταν αλλάζετε χειροκίνητα μοντέλο ή Thinking Level, ενημερώνεται αυτόματα το ενεργό preset.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Ορίζει αν το Grounding with Google Search είναι Ενεργό, Ανενεργό ή προεπιλογή AI Studio.",
            groundingDefault: "Προεπιλογή",
            groundingOn: "Ενεργό",
            groundingOff: "Ανενεργό",
            geminiModeLabel: "Λειτουργία εκκίνησης (νέες συνομιλίες)",
            geminiChatDefaultTitle: "Προεπιλογή Chat",
            geminiTaskDefaultTitle: "Προεπιλογή Task",
            geminiToolLabel: "Εργαλείο μενού + (λειτουργία Chat)",
            geminiToolNone: "Κανένα",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Κατά τη χειροκίνητη αλλαγή σε Task",
            geminiChatSwitchLabel: "Κατά τη χειροκίνητη αλλαγή σε Chat",
            geminiKeepCurrent: "Διατήρηση τρέχοντος",
            geminiSwitchToTaskDefault: "Αλλαγή σε προεπιλογή Task",
            geminiSwitchToChatDefault: "Αλλαγή σε προεπιλογή Chat",
            fallbackModelsLabel: "Σειρά εφεδρείας (αν περιορίζεται)",
            addFallbackOption: "+ Προσθήκη εφεδρικού μοντέλου…",
            restrictedTag: "Περιορισμένο",
            scopeLabel: "Εφαρμογή αλλαγών σε",
            scopeTierBtn: "Μόνο αυτό το επίπεδο",
            scopeGlobalBtn: "Όλοι οι λογαριασμοί",
            scopeTierDesc: (n) => `Αποθηκεύει μόνο για λογαριασμούς με αυτά τα ${n} ξεκλείδωτα μοντέλα`,
            scopeGlobalDesc: "Ενημερώνει την καθολική προεπιλογή σε όλους τους διαθέσιμους λογαριασμούς",
            tierOverrideBadge: "Παράκαμψη επιπέδου ενεργή",
            resetTierOverride: "Χρήση καθολικής",
            toastModelRestrictedKeep: (name) => `Το ${name} είναι περιορισμένο σε αυτόν τον λογαριασμό — διατηρείται το τρέχον μοντέλο.`,
            toastModelFallback: (wanted, used) => `Το ${wanted} είναι περιορισμένο — χρήση εφεδρικού: ${used}.`,
            toastOptionRestricted: (opt) => `Η επιλογή ${opt} είναι περιορισμένη ή μη διαθέσιμη σε αυτόν τον λογαριασμό.`,
            toastTierOverrideReset: "Η παράκαμψη επιπέδου διαγράφηκε· χρήση καθολικού preset.",
            showLauncherTitle: "Εμφάνιση αιωρούμενης μπάρας γρήγορων ρυθμίσεων",
            showLauncherDesc: "Εμφανίζει τη μπάρα κάτω δεξιά με κουμπιά preset (πάντα προσβάσιμη με Alt+Shift+S ή από το μενού Tampermonkey).",
            secSwitcher: "Εναλλαγή λογαριασμών Google",
            enableSwitcherTitle: "Αυτόματη αλλαγή σε περιορισμένους συνδέσμους",
            enableSwitcherDesc: "Δοκιμάζει αυτόματα όλους τους συνδεδεμένους λογαριασμούς Google (/u/0/, /u/1/, …) όταν δεν υπάρχει πρόσβαση και αποθηκεύει τον λειτουργικό.",
            cachedMappingsHint: "Αποθηκευμένες αντιστοιχίσεις prompt → λογαριασμός",
            clearCache: "Εκκαθάριση cache λογαριασμών",
            footerHint: "Αυτόματη αποθήκευση · Alt+Shift+S",
            applyNow: "Εφαρμογή τώρα",
            done: "Τέλος",
            closeSettingsAria: "Κλείσιμο ρυθμίσεων",
            closeNoticeAria: "Κλείσιμο ειδοποίησης",
            toastModelsLoaded: (n) => `Φορτώθηκαν ${n} μοντέλα.`,
            toastModelsFailed: "Αδυναμία ανάγνωσης λίστας μοντέλων σε αυτή τη σελίδα.",
            toastScanDone: (n) => `Σαρώθηκαν ${n} μοντέλα και αποθηκεύτηκαν τα Thinking Levels.`,
            toastCacheCleared: "Η cache συνδέσμων λογαριασμών εκκαθαρίστηκε.",
            toastModelUpdated: (name) => `Ενημερώθηκε το μοντέλο του preset: ${name}`,
            toastThinkingUpdated: (lvl) => `Ενημερώθηκε το Thinking Level του preset: ${lvl}`,
            toastSwitchedAccount: (idx) => `Εναλλαγή στον λογαριασμό Google /u/${idx}/`,
            toastOpenChatFirst: "Ανοίξτε πρώτα μια συνομιλία AI Studio για σάρωση μοντέλων.",
            toastPresetCreated: (name) => `Δημιουργήθηκε το ${name}`,
            toastPresetUpdatedFromPage: (name) => `Ενημερώθηκε το ${name} από την τρέχουσα σελίδα`,
            toastPresetCaptureFailed: "Αδυναμία ανάγνωσης ενεργού μοντέλου από τη σελίδα.",
            toastPresetDeleted: "Το preset διαγράφηκε.",
            scanPreparing: "Προετοιμασία σάρωσης μοντέλων…",
            scanReading: "Ανάγνωση καταλόγου μοντέλων…",
            scanStep: (i, total, name) => `Σάρωση (${i}/${total}): ${name}`,
            scanRestoring: "Επαναφορά αρχικού μοντέλου…",
            cancel: "Ακύρωση",
            deniedTitle: "Άρνηση πρόσβασης σε όλους τους λογαριασμούς",
            deniedSubtitle: (tried) => `Δοκιμάστηκαν: ${tried}`,
            deniedBody: "Το Power Suite έλεγξε κάθε συνδεδεμένο λογαριασμό Google σε αυτό το προφίλ και κανένας δεν μπόρεσε να ανοίξει τον σύνδεσμο.",
            deniedReason1Title: "Μη συνδεδεμένος: ",
            deniedReason1Body: "Ο λογαριασμός Google που έχει πρόσβαση σε αυτό το στοιχείο δεν είναι συνδεδεμένος σε αυτό το προφίλ.",
            deniedReason2Title: "Διαγραμμένο ή μη κοινόχρηστο: ",
            deniedReason2Body: "Το prompt ή η συνομιλία διαγράφηκε, ή τα δικαιώματα κοινοποίησης ανακλήθηκαν.",
            retryFromZero: "Επανάληψη από /u/0/",
            dismiss: "Κλείσιμο",
            menuOpen: "Άνοιγμα ρυθμίσεων Power Suite",
            menuApply: "Εφαρμογή ενεργού preset τώρα",
            menuNextPreset: "Μετάβαση στο επόμενο preset (Alt+Shift+P)",
            menuScan: "Σάρωση Thinking Levels όλων των μοντέλων (AI Studio)"
        },
        sv: {
            dir: "ltr",
            langLabel: "Språk",
            subtitleAi: "AI Studio-förval · Thinking Level · Kontoväxlare",
            subtitleGemini: "Gemini-förval · Chat/Task · Verktyg · Kontoväxlare",
            launcherPaused: "Standardvärden pausade",
            launcherTooltip: "Öppna Power Suite-inställningar (Alt+Shift+S)",
            nextPresetTooltip: "Nästa förval (Alt+Shift+P)",
            captureTooltip: "Spara sidans nuvarande inställningar som förval",
            presetSwitchTooltip: (n, name) => `Byt till ${name} (Alt+Shift+${n})`,
            secPresets: "Förval",
            activePresetLabel: "Aktivt förval",
            presetNameLabel: "Namn på förval",
            presetDefaultBadge: "Standard",
            newPresetBtn: "+ Nytt förval",
            saveFromPageBtn: "Spara sid-UI → Förval",
            saveAsNewFromPageBtn: "+ Spara sid-UI som nytt",
            updateActiveFromPageBtn: "Uppdatera aktivt förval",
            nextPresetBtn: "Nästa ↻",
            deletePresetBtn: "Ta bort",
            presetShortcutsHint: "Genvägar: Alt+Shift+1..3 (hoppa) · Alt+Shift+P (nästa)",
            secDefaults: "AI Studio-standarder",
            secGeminiDefaults: "Gemini Web-standarder",
            enableDefaultsTitle: "Tillämpa aktivt förval automatiskt (AI Studio)",
            enableDefaultsDesc: "Tillämpar det aktiva förvalet (modell, Thinking Level & Grounding) vid omladdning och nya chattar.",
            enableGeminiTitle: "Tillämpa aktivt förval automatiskt (Gemini)",
            enableGeminiDesc: "Tillämpar Chat/Task-läge, modell, Thinking Level och verktyg i nya Gemini-chattar.",
            defaultModelLabel: "Modell",
            searchPlaceholder: "Sök modeller efter namn eller slug...",
            refreshList: "Uppdatera lista",
            loading: "Laddar...",
            noModelsOnPage: "Inga matchande modeller hittades. Klicka på \"Uppdatera lista\" för att läsa AI Studio.",
            openAiStudioForModels: "Öppna aistudio.google.com för att ladda modellistan.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skanna alla modeller",
            detectingLevels: "Identifierar nivåer för denna modell…",
            levelsSavedSuffix: "(sparat — välj eller Skanna alla)",
            levelsUnknown: "Okänd (välj i AI Studio eller Skanna alla)",
            stickyTitle: "Kom ihåg senaste val (Sticky Sync)",
            stickyDesc: "Uppdaterar det aktiva förvalet automatiskt när du ändrar modell eller Thinking Level manuellt.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Styr om Grounding with Google Search är På, Av eller AI Studio-standard.",
            groundingDefault: "Standard",
            groundingOn: "På",
            groundingOff: "Av",
            geminiModeLabel: "Startläge (nya chattar)",
            geminiChatDefaultTitle: "Chat-standard",
            geminiTaskDefaultTitle: "Task-standard",
            geminiToolLabel: "+ Menyverktyg (Chat-läge)",
            geminiToolNone: "Inget",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Vid manuellt byte till Task",
            geminiChatSwitchLabel: "Vid manuellt byte till Chat",
            geminiKeepCurrent: "Behåll nuvarande",
            geminiSwitchToTaskDefault: "Byt till Task-standard",
            geminiSwitchToChatDefault: "Byt till Chat-standard",
            fallbackModelsLabel: "Reservordning (om begränsad)",
            addFallbackOption: "+ Lägg till reservmodell…",
            restrictedTag: "Begränsad",
            scopeLabel: "Tillämpa ändringar på",
            scopeTierBtn: "Endast denna nivå",
            scopeGlobalBtn: "Alla konton",
            scopeTierDesc: (n) => `Sparar endast för konton med dessa ${n} upplåsta modeller`,
            scopeGlobalDesc: "Uppdaterar global standard för alla tillgängliga konton",
            tierOverrideBadge: "Nivååsidosättning aktiv",
            resetTierOverride: "Använd global",
            toastModelRestrictedKeep: (name) => `${name} är begränsad på detta konto — behåller nuvarande modell.`,
            toastModelFallback: (wanted, used) => `${wanted} är begränsad — använder reserv: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} är begränsad eller otillgänglig på detta konto.`,
            toastTierOverrideReset: "Nivååsidosättning rensad; använder globalt förval.",
            showLauncherTitle: "Visa flytande snabbinställningsfält",
            showLauncherDesc: "Visar fältet längst ned till höger med förvalsknappar (alltid nåbart via Alt+Shift+S eller Tampermonkey-menyn).",
            secSwitcher: "Google-kontoväxlare",
            enableSwitcherTitle: "Byt konto automatiskt för begränsade länkar",
            enableSwitcherDesc: "Provar automatiskt alla inloggade Google-konton (/u/0/, /u/1/, …) när åtkomst saknas och sparar fungerande konto.",
            cachedMappingsHint: "Cachade prompt → konto-kopplingar",
            clearCache: "Rensa kontocache",
            footerHint: "Sparas automatiskt · Alt+Shift+S",
            applyNow: "Tillämpa nu",
            done: "Klar",
            closeSettingsAria: "Stäng inställningar",
            closeNoticeAria: "Stäng meddelande",
            toastModelsLoaded: (n) => `Laddade ${n} modeller.`,
            toastModelsFailed: "Kunde inte läsa modellistan på denna sida.",
            toastScanDone: (n) => `Skannade ${n} modeller och sparade Thinking Levels.`,
            toastCacheCleared: "Kontolänk-cache rensad.",
            toastModelUpdated: (name) => `Förvalsmodell uppdaterad: ${name}`,
            toastThinkingUpdated: (lvl) => `Förvalets Thinking Level uppdaterad: ${lvl}`,
            toastSwitchedAccount: (idx) => `Bytte till Google-konto /u/${idx}/`,
            toastOpenChatFirst: "Öppna en AI Studio-chatt först för att skanna modeller.",
            toastPresetCreated: (name) => `Skapade ${name}`,
            toastPresetUpdatedFromPage: (name) => `Uppdaterade ${name} från nuvarande sida`,
            toastPresetCaptureFailed: "Kunde inte läsa aktiv modell från sidan.",
            toastPresetDeleted: "Förval borttaget.",
            scanPreparing: "Förbereder modellskanning…",
            scanReading: "Läser modellkatalog…",
            scanStep: (i, total, name) => `Skannar (${i}/${total}): ${name}`,
            scanRestoring: "Återställer ursprunglig modell…",
            cancel: "Avbryt",
            deniedTitle: "Åtkomst nekad på alla konton",
            deniedSubtitle: (tried) => `Provade: ${tried}`,
            deniedBody: "Power Suite kontrollerade alla inloggade Google-konton i den här webbläsarprofilen och inget kunde öppna länken.",
            deniedReason1Title: "Inte inloggad: ",
            deniedReason1Body: "Google-kontot som äger eller har åtkomst till detta objekt är inte inloggat i denna profil.",
            deniedReason2Title: "Borttagen eller ej delad: ",
            deniedReason2Body: "Prompten eller konversationen har tagits bort eller så har delningsbehörigheten återkallats.",
            retryFromZero: "Försök igen från /u/0/",
            dismiss: "Stäng",
            menuOpen: "Öppna Power Suite-inställningar",
            menuApply: "Tillämpa aktivt förval nu",
            menuNextPreset: "Byt till nästa förval (Alt+Shift+P)",
            menuScan: "Skanna alla modellers Thinking Levels (AI Studio)"
        },
        da: {
            dir: "ltr",
            langLabel: "Sprog",
            subtitleAi: "AI Studio-forudindstillinger · Thinking Level · Kontoskifter",
            subtitleGemini: "Gemini-forudindstillinger · Chat/Task · Værktøjer · Kontoskifter",
            launcherPaused: "Standarder sat på pause",
            launcherTooltip: "Åbn Power Suite-indstillinger (Alt+Shift+S)",
            nextPresetTooltip: "Næste forudindstilling (Alt+Shift+P)",
            captureTooltip: "Gem aktuelle sideindstillinger som forudindstilling",
            presetSwitchTooltip: (n, name) => `Skift til ${name} (Alt+Shift+${n})`,
            secPresets: "Forudindstillinger",
            activePresetLabel: "Aktiv forudindstilling",
            presetNameLabel: "Navn på forudindstilling",
            presetDefaultBadge: "Standard",
            newPresetBtn: "+ Ny forudindstilling",
            saveFromPageBtn: "Gem side-UI → Forudindstilling",
            saveAsNewFromPageBtn: "+ Gem side-UI som ny",
            updateActiveFromPageBtn: "Opdater aktiv forudindstilling",
            nextPresetBtn: "Næste ↻",
            deletePresetBtn: "Slet",
            presetShortcutsHint: "Genveje: Alt+Shift+1..3 (hop) · Alt+Shift+P (næste)",
            secDefaults: "AI Studio-standarder",
            secGeminiDefaults: "Gemini Web-standarder",
            enableDefaultsTitle: "Anvend aktiv forudindstilling automatisk (AI Studio)",
            enableDefaultsDesc: "Anvender den aktive forudindstilling (model, Thinking Level & Grounding) ved genindlæsning og nye chats.",
            enableGeminiTitle: "Anvend aktiv forudindstilling automatisk (Gemini)",
            enableGeminiDesc: "Anvender Chat/Task-tilstand, model, Thinking Level og værktøjer i nye Gemini-chats.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Søg modeller efter navn eller slug...",
            refreshList: "Opdater liste",
            loading: "Indlæser...",
            noModelsOnPage: "Ingen matchende modeller fundet. Klik på \"Opdater liste\" for at læse AI Studio.",
            openAiStudioForModels: "Åbn aistudio.google.com for at indlæse modellisten.",
            thinkingLabel: "Thinking Level",
            scanAll: "Scan alle modeller",
            detectingLevels: "Registrerer niveauer for denne model…",
            levelsSavedSuffix: "(gemt — vælg eller Scan alle)",
            levelsUnknown: "Ukendt (vælg på AI Studio eller Scan alle)",
            stickyTitle: "Husk seneste valg (Sticky Sync)",
            stickyDesc: "Opdaterer automatisk den aktive forudindstilling, når du ændrer model eller Thinking Level manuelt.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Styr om Grounding with Google Search er Til, Fra eller AI Studio-standard.",
            groundingDefault: "Standard",
            groundingOn: "Til",
            groundingOff: "Fra",
            geminiModeLabel: "Starttilstand (nye chats)",
            geminiChatDefaultTitle: "Chat-standard",
            geminiTaskDefaultTitle: "Task-standard",
            geminiToolLabel: "+ Menuværktøj (Chat-tilstand)",
            geminiToolNone: "Ingen",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Ved manuelt skift til Task",
            geminiChatSwitchLabel: "Ved manuelt skift til Chat",
            geminiKeepCurrent: "Behold nuværende",
            geminiSwitchToTaskDefault: "Skift til Task-standard",
            geminiSwitchToChatDefault: "Skift til Chat-standard",
            fallbackModelsLabel: "Reserve-rækkefølge (hvis begrænset)",
            addFallbackOption: "+ Tilføj reservemodel…",
            restrictedTag: "Begrænset",
            scopeLabel: "Anvend ændringer på",
            scopeTierBtn: "Kun dette niveau",
            scopeGlobalBtn: "Alle konti",
            scopeTierDesc: (n) => `Gemmer kun for konti med disse ${n} oplåste modeller`,
            scopeGlobalDesc: "Opdaterer global standard på tværs af alle tilgængelige konti",
            tierOverrideBadge: "Niveautilsidesættelse aktiv",
            resetTierOverride: "Brug global",
            toastModelRestrictedKeep: (name) => `${name} er begrænset på denne konto — beholder nuværende model.`,
            toastModelFallback: (wanted, used) => `${wanted} er begrænset — bruger reserve: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} er begrænset eller utilgængelig på denne konto.`,
            toastTierOverrideReset: "Niveautilsidesættelse ryddet; bruger global forudindstilling.",
            showLauncherTitle: "Vis svævende hurtigindstillings-bar",
            showLauncherDesc: "Viser baren nederst til højre med knapper (altid tilgængelig via Alt+Shift+S eller Tampermonkey-menu).",
            secSwitcher: "Google-kontoskifter",
            enableSwitcherTitle: "Skift automatisk på begrænsede links",
            enableSwitcherDesc: "Prøver automatisk alle loggede Google-konti (/u/0/, /u/1/, …) ved manglende adgang og gemmer den fungerende konto.",
            cachedMappingsHint: "Cachede prompt → konto-tilknytninger",
            clearCache: "Ryd kontocache",
            footerHint: "Gemmes automatisk · Alt+Shift+S",
            applyNow: "Anvend nu",
            done: "Færdig",
            closeSettingsAria: "Luk indstillinger",
            closeNoticeAria: "Luk meddelelse",
            toastModelsLoaded: (n) => `Indlæste ${n} modeller.`,
            toastModelsFailed: "Kunne ikke læse modellisten på denne side.",
            toastScanDone: (n) => `Scannede ${n} modeller og gemte Thinking Levels.`,
            toastCacheCleared: "Kontolink-cache ryddet.",
            toastModelUpdated: (name) => `Forudindstillingsmodel opdateret: ${name}`,
            toastThinkingUpdated: (lvl) => `Forudindstillingens Thinking Level opdateret: ${lvl}`,
            toastSwitchedAccount: (idx) => `Skiftede til Google-konto /u/${idx}/`,
            toastOpenChatFirst: "Åbn en AI Studio-chat først for at scanne modeller.",
            toastPresetCreated: (name) => `Oprettede ${name}`,
            toastPresetUpdatedFromPage: (name) => `Opdaterede ${name} fra aktuelle side`,
            toastPresetCaptureFailed: "Kunne ikke læse aktiv model fra siden.",
            toastPresetDeleted: "Forudindstilling slettet.",
            scanPreparing: "Forbereder modelscanning…",
            scanReading: "Læser modelkatalog…",
            scanStep: (i, total, name) => `Scanner (${i}/${total}): ${name}`,
            scanRestoring: "Gendanner oprindelig model…",
            cancel: "Annuller",
            deniedTitle: "Adgang nægtet på alle konti",
            deniedSubtitle: (tried) => `Prøvede: ${tried}`,
            deniedBody: "Power Suite tjekkede alle loggede Google-konti i denne browserprofil, og ingen kunne åbne dette link.",
            deniedReason1Title: "Ikke logget ind: ",
            deniedReason1Body: "Google-kontoen, der ejer eller har adgang til dette element, er ikke logget ind i denne profil.",
            deniedReason2Title: "Slettet eller ikke delt: ",
            deniedReason2Body: "Prompten eller samtalen er slettet, eller delingstilladelser er tilbagekaldt.",
            retryFromZero: "Prøv igen fra /u/0/",
            dismiss: "Luk",
            menuOpen: "Åbn Power Suite-indstillinger",
            menuApply: "Anvend aktiv forudindstilling nu",
            menuNextPreset: "Skift til næste forudindstilling (Alt+Shift+P)",
            menuScan: "Scan alle modellers Thinking Levels (AI Studio)"
        },
        no: {
            dir: "ltr",
            langLabel: "Språk",
            subtitleAi: "AI Studio-forhåndsvalg · Thinking Level · Kontobytter",
            subtitleGemini: "Gemini-forhåndsvalg · Chat/Task · Verktøy · Kontobytter",
            launcherPaused: "Standarder pauset",
            launcherTooltip: "Åpne Power Suite-innstillinger (Alt+Shift+S)",
            nextPresetTooltip: "Neste forhåndsvalg (Alt+Shift+P)",
            captureTooltip: "Lagre gjeldende sideinnstillinger som forhåndsvalg",
            presetSwitchTooltip: (n, name) => `Bytt til ${name} (Alt+Shift+${n})`,
            secPresets: "Forhåndsvalg",
            activePresetLabel: "Aktivt forhåndsvalg",
            presetNameLabel: "Navn på forhåndsvalg",
            presetDefaultBadge: "Standard",
            newPresetBtn: "+ Nytt forhåndsvalg",
            saveFromPageBtn: "Lagre side-UI → Forhåndsvalg",
            saveAsNewFromPageBtn: "+ Lagre side-UI som nytt",
            updateActiveFromPageBtn: "Oppdater aktivt forhåndsvalg",
            nextPresetBtn: "Neste ↻",
            deletePresetBtn: "Slett",
            presetShortcutsHint: "Snarveier: Alt+Shift+1..3 (hopp) · Alt+Shift+P (neste)",
            secDefaults: "AI Studio-standarder",
            secGeminiDefaults: "Gemini Web-standarder",
            enableDefaultsTitle: "Bruk aktivt forhåndsvalg automatisk (AI Studio)",
            enableDefaultsDesc: "Bruker det aktive forhåndsvalget (modell, Thinking Level og Grounding) ved oppdatering og nye chatter.",
            enableGeminiTitle: "Bruk aktivt forhåndsvalg automatisk (Gemini)",
            enableGeminiDesc: "Bruker Chat/Task-modus, modell, Thinking Level og verktøy i nye Gemini-chatter.",
            defaultModelLabel: "Modell",
            searchPlaceholder: "Søk modeller etter navn eller slug...",
            refreshList: "Oppdater liste",
            loading: "Laster...",
            noModelsOnPage: "Ingen matchende modeller funnet. Klikk «Oppdater liste» for å lese AI Studio.",
            openAiStudioForModels: "Åpne aistudio.google.com for å laste inn modellisten.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skann alle modeller",
            detectingLevels: "Oppdager nivåer for denne modellen…",
            levelsSavedSuffix: "(lagret — velg eller Skann alle)",
            levelsUnknown: "Ukjent (velg i AI Studio eller Skann alle)",
            stickyTitle: "Husk siste valg (Sticky Sync)",
            stickyDesc: "Oppdaterer aktivt forhåndsvalg automatisk når du endrer modell eller Thinking Level manuelt.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Velg om Grounding with Google Search skal være På, Av eller AI Studio-standard.",
            groundingDefault: "Standard",
            groundingOn: "På",
            groundingOff: "Av",
            geminiModeLabel: "Startmodus (nye chatter)",
            geminiChatDefaultTitle: "Chat-standard",
            geminiTaskDefaultTitle: "Task-standard",
            geminiToolLabel: "+ Menyverktøy (Chat-modus)",
            geminiToolNone: "Ingen",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Ved manuelt bytte til Task",
            geminiChatSwitchLabel: "Ved manuelt bytte til Chat",
            geminiKeepCurrent: "Behold gjeldende",
            geminiSwitchToTaskDefault: "Bytt til Task-standard",
            geminiSwitchToChatDefault: "Bytt til Chat-standard",
            fallbackModelsLabel: "Reservereekkefølge (hvis begrenset)",
            addFallbackOption: "+ Legg til reservemodell…",
            restrictedTag: "Begrenset",
            scopeLabel: "Bruk endringer på",
            scopeTierBtn: "Kun dette nivået",
            scopeGlobalBtn: "Alle kontoer",
            scopeTierDesc: (n) => `Lagrer kun for kontoer med disse ${n} opplåste modellene`,
            scopeGlobalDesc: "Oppdaterer global standard på tvers av tilgjengelige kontoer",
            tierOverrideBadge: "Nivåoverstyring aktiv",
            resetTierOverride: "Bruk global",
            toastModelRestrictedKeep: (name) => `${name} er begrenset på denne kontoen — beholder gjeldende modell.`,
            toastModelFallback: (wanted, used) => `${wanted} er begrenset — bruker reserve: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} er begrenset eller utilgjengelig på denne kontoen.`,
            toastTierOverrideReset: "Nivåoverstyring fjernet; bruker globalt forhåndsvalg.",
            showLauncherTitle: "Vis flytende hurtiginnstillingslinje",
            showLauncherDesc: "Viser linjen nederst til høyre med forhåndsvalgknapper (alltid tilgjengelig via Alt+Shift+S eller Tampermonkey-menyen).",
            secSwitcher: "Google-kontobytter",
            enableSwitcherTitle: "Bytt automatisk på begrensede lenker",
            enableSwitcherDesc: "Prøver automatisk alle påloggede Google-kontoer (/u/0/, /u/1/, …) når tilgang mangler og lagrer fungerende konto.",
            cachedMappingsHint: "Hurtigbufrede prompt → konto-koblinger",
            clearCache: "Tøm kontohurtigbuffer",
            footerHint: "Lagres automatisk · Alt+Shift+S",
            applyNow: "Bruk nå",
            done: "Ferdig",
            closeSettingsAria: "Lukk innstillinger",
            closeNoticeAria: "Lukk varsel",
            toastModelsLoaded: (n) => `Lastet ${n} modeller.`,
            toastModelsFailed: "Kunne ikke lese modellisten på denne siden.",
            toastScanDone: (n) => `Skannet ${n} modeller og lagret Thinking Levels.`,
            toastCacheCleared: "Hurtigbuffer for kontolenker tømt.",
            toastModelUpdated: (name) => `Forhåndsvalgsmodell oppdatert: ${name}`,
            toastThinkingUpdated: (lvl) => `Forhåndsvalgets Thinking Level oppdatert: ${lvl}`,
            toastSwitchedAccount: (idx) => `Byttet til Google-konto /u/${idx}/`,
            toastOpenChatFirst: "Åpne en AI Studio-chat først for å skanne modeller.",
            toastPresetCreated: (name) => `Opprettet ${name}`,
            toastPresetUpdatedFromPage: (name) => `Oppdaterte ${name} fra gjeldende side`,
            toastPresetCaptureFailed: "Kunne ikke lese aktiv modell fra siden.",
            toastPresetDeleted: "Forhåndsvalg slettet.",
            scanPreparing: "Forbereder modellskanning…",
            scanReading: "Leser modellkatalog…",
            scanStep: (i, total, name) => `Skanner (${i}/${total}): ${name}`,
            scanRestoring: "Gjenoppretter opprinnelig modell…",
            cancel: "Avbryt",
            deniedTitle: "Tilgang nektet på alle kontoer",
            deniedSubtitle: (tried) => `Prøvde: ${tried}`,
            deniedBody: "Power Suite sjekket alle påloggede Google-kontoer i denne nettleserprofilen, og ingen kunne åpne lenken.",
            deniedReason1Title: "Ikke logget inn: ",
            deniedReason1Body: "Google-kontoen som eier eller har tilgang til dette elementet er ikke logget inn i denne profilen.",
            deniedReason2Title: "Slettet eller ikke delt: ",
            deniedReason2Body: "Prompten eller samtalen er slettet, eller delingstillatelser er trukket tilbake.",
            retryFromZero: "Prøv igjen fra /u/0/",
            dismiss: "Lukk",
            menuOpen: "Åpne Power Suite-innstillinger",
            menuApply: "Bruk aktivt forhåndsvalg nå",
            menuNextPreset: "Bytt til neste forhåndsvalg (Alt+Shift+P)",
            menuScan: "Skann alle modellers Thinking Levels (AI Studio)"
        },
        fi: {
            dir: "ltr",
            langLabel: "Kieli",
            subtitleAi: "AI Studio -esiasetukset · Thinking Level · Tilinvaihtaja",
            subtitleGemini: "Gemini-esiasetukset · Chat/Task · Työkalut · Tilinvaihtaja",
            launcherPaused: "Oletukset tauotettu",
            launcherTooltip: "Avaa Power Suite -asetukset (Alt+Shift+S)",
            nextPresetTooltip: "Seuraava esiasetus (Alt+Shift+P)",
            captureTooltip: "Tallenna sivun nykyiset asetukset esiasetukseksi",
            presetSwitchTooltip: (n, name) => `Vaihda esiasetukseen ${name} (Alt+Shift+${n})`,
            secPresets: "Esiasetukset",
            activePresetLabel: "Aktiivinen esiasetus",
            presetNameLabel: "Esiasetuksen nimi",
            presetDefaultBadge: "Oletus",
            newPresetBtn: "+ Uusi esiasetus",
            saveFromPageBtn: "Tallenna sivun UI → Esiasetus",
            saveAsNewFromPageBtn: "+ Tallenna sivun UI uutena",
            updateActiveFromPageBtn: "Päivitä aktiivinen esiasetus",
            nextPresetBtn: "Seuraava ↻",
            deletePresetBtn: "Poista",
            presetShortcutsHint: "Pikanäppäimet: Alt+Shift+1..3 (valitse) · Alt+Shift+P (seuraava)",
            secDefaults: "AI Studio -oletukset",
            secGeminiDefaults: "Gemini Web -oletukset",
            enableDefaultsTitle: "Käytä aktiivista esiasetusta automaattisesti (AI Studio)",
            enableDefaultsDesc: "Ottaa aktiivisen esiasetuksen (malli, Thinking Level ja Grounding) käyttöön päivityksessä ja uusissa keskusteluissa.",
            enableGeminiTitle: "Käytä aktiivista esiasetusta automaattisesti (Gemini)",
            enableGeminiDesc: "Ottaa Chat/Task-tilan, mallin, Thinking Levelin ja työkalut käyttöön uusissa Gemini-keskusteluissa.",
            defaultModelLabel: "Malli",
            searchPlaceholder: "Etsi malleja nimellä tai slugilla...",
            refreshList: "Päivitä lista",
            loading: "Ladataan...",
            noModelsOnPage: "Vastaavia malleja ei löytynyt. Klikkaa \"Päivitä lista\" lukeaksesi AI Studion.",
            openAiStudioForModels: "Avaa aistudio.google.com ladataksesi mallilistan.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skannaa kaikki mallit",
            detectingLevels: "Tunnistetaan tämän mallin tasoja…",
            levelsSavedSuffix: "(tallennettu — valitse tai Skannaa kaikki)",
            levelsUnknown: "Tuntematon (valitse AI Studiossa tai Skannaa kaikki)",
            stickyTitle: "Muista viimeisin valinta (Sticky Sync)",
            stickyDesc: "Päivittää aktiivisen esiasetuksen automaattisesti, kun vaihdat mallia tai Thinking Leveliä käsin.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Valitse, onko Grounding with Google Search Päällä, Pois vai AI Studion oletus.",
            groundingDefault: "Oletus",
            groundingOn: "Päällä",
            groundingOff: "Pois",
            geminiModeLabel: "Aloitustila (uudet keskustelut)",
            geminiChatDefaultTitle: "Chat-oletus",
            geminiTaskDefaultTitle: "Task-oletus",
            geminiToolLabel: "+ Valikon työkalu (Chat-tila)",
            geminiToolNone: "Ei mitään",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Kun vaihdetaan käsin Task-tilaan",
            geminiChatSwitchLabel: "Kun vaihdetaan käsin Chat-tilaan",
            geminiKeepCurrent: "Pidä nykyinen",
            geminiSwitchToTaskDefault: "Vaihda Task-oletukseen",
            geminiSwitchToChatDefault: "Vaihda Chat-oletukseen",
            fallbackModelsLabel: "Varajärjestys (jos rajoitettu)",
            addFallbackOption: "+ Lisää varamalli…",
            restrictedTag: "Rajoitettu",
            scopeLabel: "Käytä muutoksia kohteeseen",
            scopeTierBtn: "Vain tämä taso",
            scopeGlobalBtn: "Kaikki tilit",
            scopeTierDesc: (n) => `Tallentaa vain tileille, joilla on nämä ${n} avattua mallia`,
            scopeGlobalDesc: "Päivittää yleisen oletuksen kaikille saatavilla oleville tileille",
            tierOverrideBadge: "Tason ohitus käytössä",
            resetTierOverride: "Käytä yleistä",
            toastModelRestrictedKeep: (name) => `${name} on rajoitettu tällä tilillä — pidetään nykyinen malli.`,
            toastModelFallback: (wanted, used) => `${wanted} on rajoitettu — käytetään varamallia: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} on rajoitettu tai ei saatavilla tällä tilillä.`,
            toastTierOverrideReset: "Tason ohitus tyhjennetty; käytetään yleistä esiasetusta.",
            showLauncherTitle: "Näytä kelluva pika-asetuspalkki",
            showLauncherDesc: "Näyttää oikeassa alakulmassa palkin ja esiasetuspainikkeet (aina avattavissa Alt+Shift+S tai Tampermonkey-valikosta).",
            secSwitcher: "Google-tilin vaihtaja",
            enableSwitcherTitle: "Vaihda tiliä automaattisesti rajoitetuissa linkeissä",
            enableSwitcherDesc: "Kokeilee automaattisesti kaikkia kirjautuneita Google-tilejä (/u/0/, /u/1/, …), kun käyttö estyy, ja tallentaa toimivan tilin.",
            cachedMappingsHint: "Tallennetut prompt → tili -yhdistelmät",
            clearCache: "Tyhjennä tilivälimuisti",
            footerHint: "Tallennetaan automaattisesti · Alt+Shift+S",
            applyNow: "Käytä nyt",
            done: "Valmis",
            closeSettingsAria: "Sulje asetukset",
            closeNoticeAria: "Sulje ilmoitus",
            toastModelsLoaded: (n) => `Ladattiin ${n} mallia.`,
            toastModelsFailed: "Mallilistaa ei voitu lukea tältä sivulta.",
            toastScanDone: (n) => `Skannattiin ${n} mallia ja tallennettiin Thinking Levelit.`,
            toastCacheCleared: "Tililinkkien välimuisti tyhjennetty.",
            toastModelUpdated: (name) => `Esiasetuksen malli päivitetty: ${name}`,
            toastThinkingUpdated: (lvl) => `Esiasetuksen Thinking Level päivitetty: ${lvl}`,
            toastSwitchedAccount: (idx) => `Vaihdettiin Google-tiliin /u/${idx}/`,
            toastOpenChatFirst: "Avaa ensin AI Studio -keskustelu skannataksesi malleja.",
            toastPresetCreated: (name) => `Luotiin ${name}`,
            toastPresetUpdatedFromPage: (name) => `Päivitettiin ${name} nykyiseltä sivulta`,
            toastPresetCaptureFailed: "Aktiivista mallia ei voitu lukea sivulta.",
            toastPresetDeleted: "Esiasetus poistettu.",
            scanPreparing: "Valmistellaan mallien skannausta…",
            scanReading: "Luetaan malliluetteloa…",
            scanStep: (i, total, name) => `Skannataan (${i}/${total}): ${name}`,
            scanRestoring: "Palautetaan alkuperäistä mallia…",
            cancel: "Peruuta",
            deniedTitle: "Pääsy estetty kaikilla tileillä",
            deniedSubtitle: (tried) => `Kokeiltu: ${tried}`,
            deniedBody: "Power Suite tarkisti kaikki tähän selainprofiiliin kirjautuneet Google-tilit, eikä yksikään voinut avata linkkiä.",
            deniedReason1Title: "Ei kirjautunut: ",
            deniedReason1Body: "Google-tili, jolla on oikeus tähän kohteeseen, ei ole kirjautuneena tähän profiiliin.",
            deniedReason2Title: "Poistettu tai jako peruttu: ",
            deniedReason2Body: "Prompt tai keskustelu on poistettu tai jakamisoikeudet on kumottu.",
            retryFromZero: "Yritä uudelleen /u/0/ alkaen",
            dismiss: "Sulje",
            menuOpen: "Avaa Power Suite -asetukset",
            menuApply: "Käytä aktiivista esiasetusta nyt",
            menuNextPreset: "Vaihda seuraavaan esiasetukseen (Alt+Shift+P)",
            menuScan: "Skannaa kaikkien mallien Thinking Levelit (AI Studio)"
        },
        hi: {
            dir: "ltr",
            langLabel: "भाषा",
            subtitleAi: "AI Studio प्रीसेट · Thinking Level · खाता स्विचर",
            subtitleGemini: "Gemini प्रीसेट · Chat/Task · टूल्स · खाता स्विचर",
            launcherPaused: "डिफ़ॉल्ट रुका हुआ है",
            launcherTooltip: "Power Suite सेटिंग्स खोलें (Alt+Shift+S)",
            nextPresetTooltip: "अगला प्रीसेट (Alt+Shift+P)",
            captureTooltip: "मौजूदा पेज सेटिंग्स को प्रीसेट के रूप में सहेजें",
            presetSwitchTooltip: (n, name) => `${name} पर स्विच करें (Alt+Shift+${n})`,
            secPresets: "प्रीसेट",
            activePresetLabel: "सक्रिय प्रीसेट",
            presetNameLabel: "प्रीसेट नाम",
            presetDefaultBadge: "डिफ़ॉल्ट",
            newPresetBtn: "+ नया प्रीसेट",
            saveFromPageBtn: "पेज UI सहेजें → प्रीसेट",
            saveAsNewFromPageBtn: "+ पेज UI को नए रूप में सहेजें",
            updateActiveFromPageBtn: "सक्रिय प्रीसेट अपडेट करें",
            nextPresetBtn: "अगला ↻",
            deletePresetBtn: "हटाएं",
            presetShortcutsHint: "शॉर्टकट: Alt+Shift+1..3 (सीधा जाएं) · Alt+Shift+P (अगला)",
            secDefaults: "AI Studio डिफ़ॉल्ट",
            secGeminiDefaults: "Gemini Web डिफ़ॉल्ट",
            enableDefaultsTitle: "सक्रिय प्रीसेट स्वतः लागू करें (AI Studio)",
            enableDefaultsDesc: "रीफ़्रेश और नई चैट पर सक्रिय प्रीसेट (मॉडल, Thinking Level और Grounding) लागू करता है।",
            enableGeminiTitle: "सक्रिय प्रीसेट स्वतः लागू करें (Gemini)",
            enableGeminiDesc: "नई Gemini चैट पर Chat/Task मोड, मॉडल, Thinking Level और टूल्स लागू करता है।",
            defaultModelLabel: "मॉडल",
            searchPlaceholder: "नाम या slug से मॉडल खोजें...",
            refreshList: "सूची रीफ़्रेश करें",
            loading: "लोड हो रहा है...",
            noModelsOnPage: "कोई मिलान मॉडल नहीं मिला। AI Studio से पढ़ने के लिए \"सूची रीफ़्रेश करें\" पर क्लिक करें।",
            openAiStudioForModels: "मॉडल सूची लोड करने के लिए aistudio.google.com खोलें।",
            thinkingLabel: "Thinking Level",
            scanAll: "सभी मॉडल स्कैन करें",
            detectingLevels: "इस मॉडल के स्तर पता लगाए जा रहे हैं…",
            levelsSavedSuffix: "(सहेजा गया — चुनें या सभी स्कैन करें)",
            levelsUnknown: "अज्ञात (AI Studio पर चुनें या सभी स्कैन करें)",
            stickyTitle: "अंतिम चयन याद रखें (Sticky Sync)",
            stickyDesc: "जब आप मैन्युअल रूप से मॉडल या Thinking Level बदलते हैं, तो सक्रिय प्रीसेट स्वतः अपडेट होता है।",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "नियंत्रित करें कि Grounding with Google Search चालू, बंद या AI Studio डिफ़ॉल्ट पर रहे।",
            groundingDefault: "डिफ़ॉल्ट",
            groundingOn: "चालू",
            groundingOff: "बंद",
            geminiModeLabel: "प्रारंभिक मोड (नई चैट)",
            geminiChatDefaultTitle: "Chat डिफ़ॉल्ट",
            geminiTaskDefaultTitle: "Task डिफ़ॉल्ट",
            geminiToolLabel: "+ मेनू टूल (Chat मोड)",
            geminiToolNone: "कोई नहीं",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "मैन्युअल रूप से Task पर स्विच करते समय",
            geminiChatSwitchLabel: "मैन्युअल रूप से Chat पर स्विच करते समय",
            geminiKeepCurrent: "वर्तमान बनाए रखें",
            geminiSwitchToTaskDefault: "Task डिफ़ॉल्ट पर स्विच करें",
            geminiSwitchToChatDefault: "Chat डिफ़ॉल्ट पर स्विच करें",
            fallbackModelsLabel: "फ़ॉलबैक क्रम (यदि प्रतिबंधित हो)",
            addFallbackOption: "+ फ़ॉलबैक मॉडल जोड़ें…",
            restrictedTag: "प्रतिबंधित",
            scopeLabel: "परिवर्तन लागू करें",
            scopeTierBtn: "केवल यह स्तर",
            scopeGlobalBtn: "सभी खाते",
            scopeTierDesc: (n) => `केवल इन ${n} अनलॉक किए गए मॉडल वाले खातों के लिए सहेजता है`,
            scopeGlobalDesc: "उपलब्ध सभी खातों में वैश्विक डिफ़ॉल्ट अपडेट करता है",
            tierOverrideBadge: "स्तर ओवरराइड सक्रिय",
            resetTierOverride: "वैश्विक उपयोग करें",
            toastModelRestrictedKeep: (name) => `${name} इस खाते में प्रतिबंधित है — वर्तमान मॉडल रखा जा रहा है।`,
            toastModelFallback: (wanted, used) => `${wanted} प्रतिबंधित है — फ़ॉलबैक उपयोग किया गया: ${used}।`,
            toastOptionRestricted: (opt) => `${opt} इस खाते में प्रतिबंधित या अनुपलब्ध है।`,
            toastTierOverrideReset: "स्तर ओवरराइड हटाया गया; वैश्विक प्रीसेट उपयोग किया जा रहा है।",
            showLauncherTitle: "फ़्लोटिंग क्विक-सेटिंग्स पिल दिखाएं",
            showLauncherDesc: "नीचे दाईं ओर पिल और त्वरित प्रीसेट बटन दिखाता है (Alt+Shift+S या Tampermonkey मेनू से हमेशा उपलब्ध)।",
            secSwitcher: "Google खाता स्विचर",
            enableSwitcherTitle: "प्रतिबंधित लिंक पर स्वतः खाता बदलें",
            enableSwitcherDesc: "पहुंच न होने पर सभी साइन-इन किए गए Google खातों (/u/0/, /u/1/, …) को स्वतः आज़माता है और सही खाता कैश करता है।",
            cachedMappingsHint: "कैश किए गए प्रॉम्प्ट → खाता मैपिंग",
            clearCache: "खाता कैश साफ़ करें",
            footerHint: "स्वतः सहेजा गया · Alt+Shift+S",
            applyNow: "अभी लागू करें",
            done: "हो गया",
            closeSettingsAria: "सेटिंग्स बंद करें",
            closeNoticeAria: "सूचना बंद करें",
            toastModelsLoaded: (n) => `${n} मॉडल लोड हुए।`,
            toastModelsFailed: "इस पेज पर मॉडल सूची नहीं पढ़ी जा सकी।",
            toastScanDone: (n) => `${n} मॉडल स्कैन किए गए और Thinking Levels सहेजे गए।`,
            toastCacheCleared: "खाता लिंक कैश साफ़ किया गया।",
            toastModelUpdated: (name) => `प्रीसेट मॉडल अपडेट हुआ: ${name}`,
            toastThinkingUpdated: (lvl) => `प्रीसेट Thinking Level अपडेट हुआ: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google खाते /u/${idx}/ पर स्विच किया गया`,
            toastOpenChatFirst: "मॉडल स्कैन करने के लिए पहले AI Studio चैट व्यू खोलें।",
            toastPresetCreated: (name) => `${name} बनाया गया`,
            toastPresetUpdatedFromPage: (name) => `वर्तमान पेज से ${name} अपडेट किया गया`,
            toastPresetCaptureFailed: "पेज से सक्रिय मॉडल नहीं पढ़ा जा सका।",
            toastPresetDeleted: "प्रीसेट हटाया गया।",
            scanPreparing: "मॉडल स्कैन तैयार किया जा रहा है…",
            scanReading: "मॉडल कैटलॉग पढ़ा जा रहा है…",
            scanStep: (i, total, name) => `स्कैन हो रहा है (${i}/${total}): ${name}`,
            scanRestoring: "मूल मॉडल बहाल किया जा रहा है…",
            cancel: "रद्द करें",
            deniedTitle: "सभी खातों में पहुँच अस्वीकृत",
            deniedSubtitle: (tried) => `प्रयास किया गया: ${tried}`,
            deniedBody: "Power Suite ने इस ब्राउज़र प्रोफ़ाइल में साइन-इन किए गए सभी Google खातों की जाँच की, लेकिन कोई भी यह लिंक नहीं खोल सका।",
            deniedReason1Title: "साइन इन नहीं है: ",
            deniedReason1Body: "इस आइटम का स्वामी या पहुँच रखने वाला Google खाता इस प्रोफ़ाइल में साइन इन नहीं है।",
            deniedReason2Title: "हटाया गया या साझा नहीं किया गया: ",
            deniedReason2Body: "प्रॉम्प्ट या बातचीत हटा दी गई है, या साझा करने की अनुमतियाँ वापस ले ली गई हैं।",
            retryFromZero: "/u/0/ से पुनः प्रयास करें",
            dismiss: "बंद करें",
            menuOpen: "Power Suite सेटिंग्स खोलें",
            menuApply: "सक्रिय प्रीसेट अभी लागू करें",
            menuNextPreset: "अगले प्रीसेट पर जाएं (Alt+Shift+P)",
            menuScan: "सभी मॉडल Thinking Levels स्कैन करें (AI Studio)"
        },
        bn: {
            dir: "ltr",
            langLabel: "ভাষা",
            subtitleAi: "AI Studio প্রিসেট · Thinking Level · অ্যাকাউন্ট সুইচার",
            subtitleGemini: "Gemini প্রিসেট · Chat/Task · টুলস · অ্যাকাউন্ট সুইচার",
            launcherPaused: "ডিফল্ট বিরতিতে আছে",
            launcherTooltip: "Power Suite সেটিংস খুলুন (Alt+Shift+S)",
            nextPresetTooltip: "পরবর্তী প্রিসেট (Alt+Shift+P)",
            captureTooltip: "বর্তমান পেজের সেটিংস প্রিসেট হিসেবে সংরক্ষণ করুন",
            presetSwitchTooltip: (n, name) => `${name}-এ পরিবর্তন করুন (Alt+Shift+${n})`,
            secPresets: "প্রিসেটসমূহ",
            activePresetLabel: "সক্রিয় প্রিসেট",
            presetNameLabel: "প্রিসেটের নাম",
            presetDefaultBadge: "ডিফল্ট",
            newPresetBtn: "+ নতুন প্রিসেট",
            saveFromPageBtn: "পেজ UI সংরক্ষণ → প্রিসেট",
            saveAsNewFromPageBtn: "+ পেজ UI নতুন হিসেবে সংরক্ষণ",
            updateActiveFromPageBtn: "সক্রিয় প্রিসেট আপডেট করুন",
            nextPresetBtn: "পরবর্তী ↻",
            deletePresetBtn: "মুছুন",
            presetShortcutsHint: "শর্টকাট: Alt+Shift+1..3 (সরাসরি) · Alt+Shift+P (পরবর্তী)",
            secDefaults: "AI Studio ডিফল্ট",
            secGeminiDefaults: "Gemini Web ডিফল্ট",
            enableDefaultsTitle: "সক্রিয় প্রিসেট স্বয়ংক্রিয়ভাবে প্রয়োগ করুন (AI Studio)",
            enableDefaultsDesc: "রিফ্রেশ এবং নতুন চ্যাটে সক্রিয় প্রিসেট (মডেল, Thinking Level ও Grounding) প্রয়োগ করে।",
            enableGeminiTitle: "সক্রিয় প্রিসেট স্বয়ংক্রিয়ভাবে প্রয়োগ করুন (Gemini)",
            enableGeminiDesc: "নতুন Gemini চ্যাটে Chat/Task মোড, মডেল, Thinking Level এবং টুলস প্রয়োগ করে।",
            defaultModelLabel: "মডেল",
            searchPlaceholder: "নাম বা slug দিয়ে মডেল খুঁজুন...",
            refreshList: "তালিকা রিফ্রেশ করুন",
            loading: "লোড হচ্ছে...",
            noModelsOnPage: "কোনো মিল পাওয়া যায়নি। AI Studio থেকে পড়তে \"তালিকা রিফ্রেশ করুন\"-এ ক্লিক করুন।",
            openAiStudioForModels: "মডেল তালিকা লোড করতে aistudio.google.com খুলুন।",
            thinkingLabel: "Thinking Level",
            scanAll: "সব মডেল স্ক্যান করুন",
            detectingLevels: "এই মডেলের স্তর শনাক্ত করা হচ্ছে…",
            levelsSavedSuffix: "(সংরক্ষিত — নির্বাচন করুন বা সব স্ক্যান করুন)",
            levelsUnknown: "অজানা (AI Studio-তে নির্বাচন করুন বা সব স্ক্যান করুন)",
            stickyTitle: "সর্বশেষ নির্বাচন মনে রাখুন (Sticky Sync)",
            stickyDesc: "ম্যানুয়ালি মডেল বা Thinking Level পরিবর্তন করলে স্বয়ংক্রিয়ভাবে সক্রিয় প্রিসেট আপডেট হয়।",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search চালু, বন্ধ নাকি AI Studio ডিফল্ট থাকবে তা নিয়ন্ত্রণ করুন।",
            groundingDefault: "ডিফল্ট",
            groundingOn: "চালু",
            groundingOff: "বন্ধ",
            geminiModeLabel: "শুরুর মোড (নতুন চ্যাট)",
            geminiChatDefaultTitle: "Chat ডিফল্ট",
            geminiTaskDefaultTitle: "Task ডিফল্ট",
            geminiToolLabel: "+ মেনু টুল (Chat মোড)",
            geminiToolNone: "কিছুই নয়",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "ম্যানুয়ালি Task-এ পরিবর্তন করলে",
            geminiChatSwitchLabel: "ম্যানুয়ালি Chat-এ পরিবর্তন করলে",
            geminiKeepCurrent: "বর্তমানটি রাখুন",
            geminiSwitchToTaskDefault: "Task ডিফল্টে যান",
            geminiSwitchToChatDefault: "Chat ডিফল্টে যান",
            fallbackModelsLabel: "বিকল্প ক্রম (সীমাবদ্ধ হলে)",
            addFallbackOption: "+ বিকল্প মডেল যোগ করুন…",
            restrictedTag: "সীমাবদ্ধ",
            scopeLabel: "পরিবর্তন প্রয়োগ করুন",
            scopeTierBtn: "শুধু এই স্তর",
            scopeGlobalBtn: "সব অ্যাকাউন্ট",
            scopeTierDesc: (n) => `শুধুমাত্র এই ${n}টি আনলক করা মডেলসহ অ্যাকাউন্টের জন্য সংরক্ষণ করে`,
            scopeGlobalDesc: "উপলব্ধ সব অ্যাকাউন্টে গ্লোবাল ডিফল্ট আপডেট করে",
            tierOverrideBadge: "স্তর ওভাররাইড সক্রিয়",
            resetTierOverride: "গ্লোবাল ব্যবহার করুন",
            toastModelRestrictedKeep: (name) => `${name} এই অ্যাকাউন্টে সীমাবদ্ধ — বর্তমান মডেল রাখা হচ্ছে।`,
            toastModelFallback: (wanted, used) => `${wanted} সীমাবদ্ধ — বিকল্প ব্যবহৃত হচ্ছে: ${used}।`,
            toastOptionRestricted: (opt) => `${opt} এই অ্যাকাউন্টে সীমাবদ্ধ বা অনুপলব্ধ।`,
            toastTierOverrideReset: "স্তর ওভাররাইড মুছে ফেলা হয়েছে; গ্লোবাল প্রিসেট ব্যবহৃত হচ্ছে।",
            showLauncherTitle: "ভাসমান কুইক-সেটিংস পিল দেখান",
            showLauncherDesc: "নিচের ডানদিকে পিল এবং প্রিসেট বোতাম দেখায় (Alt+Shift+S বা Tampermonkey মেনু থেকে সর্বদা খোলা যায়)।",
            secSwitcher: "Google অ্যাকাউন্ট সুইচার",
            enableSwitcherTitle: "সীমাবদ্ধ লিংকে স্বয়ংক্রিয়ভাবে অ্যাকাউন্ট বদলান",
            enableSwitcherDesc: "অ্যাক্সেস না থাকলে সাইন-ইন করা সব Google অ্যাকাউন্ট (/u/0/, /u/1/, …) স্বয়ংক্রিয়ভাবে চেষ্টা করে এবং কার্যকর অ্যাকাউন্ট ক্যাশ করে।",
            cachedMappingsHint: "ক্যাশ করা প্রম্পট → অ্যাকাউন্ট ম্যাপিং",
            clearCache: "অ্যাকাউন্ট ক্যাশ সাফ করুন",
            footerHint: "স্বয়ংক্রিয়ভাবে সংরক্ষিত · Alt+Shift+S",
            applyNow: "এখনই প্রয়োগ করুন",
            done: "সম্পন্ন",
            closeSettingsAria: "সেটিংস বন্ধ করুন",
            closeNoticeAria: "বিজ্ঞপ্তি বন্ধ করুন",
            toastModelsLoaded: (n) => `${n}টি মডেল লোড হয়েছে।`,
            toastModelsFailed: "এই পেজ থেকে মডেলের তালিকা পড়া যায়নি।",
            toastScanDone: (n) => `${n}টি মডেল স্ক্যান করা হয়েছে এবং Thinking Levels সংরক্ষিত হয়েছে।`,
            toastCacheCleared: "অ্যাকাউন্ট লিংক ক্যাশ সাফ করা হয়েছে।",
            toastModelUpdated: (name) => `প্রিসেট মডেল আপডেট হয়েছে: ${name}`,
            toastThinkingUpdated: (lvl) => `প্রিসেট Thinking Level আপডেট হয়েছে: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google অ্যাকাউন্ট /u/${idx}/-এ পরিবর্তন করা হয়েছে`,
            toastOpenChatFirst: "মডেল স্ক্যান করতে প্রথমে একটি AI Studio চ্যাট খুলুন।",
            toastPresetCreated: (name) => `${name} তৈরি হয়েছে`,
            toastPresetUpdatedFromPage: (name) => `বর্তমান পেজ থেকে ${name} আপডেট হয়েছে`,
            toastPresetCaptureFailed: "পেজ থেকে সক্রিয় মডেল পড়া যায়নি।",
            toastPresetDeleted: "প্রিসেট মুছে ফেলা হয়েছে।",
            scanPreparing: "মডেল স্ক্যান প্রস্তুত হচ্ছে…",
            scanReading: "মডেল ক্যাটালগ পড়া হচ্ছে…",
            scanStep: (i, total, name) => `স্ক্যান হচ্ছে (${i}/${total}): ${name}`,
            scanRestoring: "মূল মডেল পুনরুদ্ধার করা হচ্ছে…",
            cancel: "বাতিল",
            deniedTitle: "সব অ্যাকাউন্টেই অ্যাক্সেস প্রত্যাখ্যাত",
            deniedSubtitle: (tried) => `চেষ্টা করা হয়েছে: ${tried}`,
            deniedBody: "Power Suite এই ব্রাউজার প্রোফাইলে সাইন-ইন করা সব Google অ্যাকাউন্ট পরীক্ষা করেছে, কিন্তু কোনোটিই লিংকটি খুলতে পারেনি।",
            deniedReason1Title: "সাইন ইন করা নেই: ",
            deniedReason1Body: "এই আইটেমের মালিক বা অ্যাক্সেস থাকা Google অ্যাকাউন্টটি এই প্রোফাইলে সাইন ইন করা নেই।",
            deniedReason2Title: "মুছে ফেলা বা শেয়ার বন্ধ: ",
            deniedReason2Body: "প্রম্পট বা কথোপকথনটি মুছে ফেলা হয়েছে, অথবা শেয়ার করার অনুমতি প্রত্যাহার করা হয়েছে।",
            retryFromZero: "/u/0/ থেকে পুনরায় চেষ্টা করুন",
            dismiss: "বন্ধ করুন",
            menuOpen: "Power Suite সেটিংস খুলুন",
            menuApply: "সক্রিয় প্রিসেট এখনই প্রয়োগ করুন",
            menuNextPreset: "পরবর্তী প্রিসেটে যান (Alt+Shift+P)",
            menuScan: "সব মডেলের Thinking Levels স্ক্যান করুন (AI Studio)"
        },
        ur: {
            dir: "rtl",
            langLabel: "زبان",
            subtitleAi: "AI Studio Presets · Thinking Level · اکاؤنٹ سوئچر",
            subtitleGemini: "Gemini Presets · Chat/Task · ٹولز · اکاؤنٹ سوئچر",
            launcherPaused: "ڈیفالٹس موقوف ہیں",
            launcherTooltip: "Power Suite سیٹنگز کھولیں (Alt+Shift+S)",
            nextPresetTooltip: "اگلا Preset (Alt+Shift+P)",
            captureTooltip: "موجودہ صفحے کی سیٹنگز بطور Preset محفوظ کریں",
            presetSwitchTooltip: (n, name) => `${name} پر جائیں (Alt+Shift+${n})`,
            secPresets: "محفوظ Presets",
            activePresetLabel: "فعال Preset",
            presetNameLabel: "Preset کا نام",
            presetDefaultBadge: "بنیادی",
            newPresetBtn: "+ نیا Preset",
            saveFromPageBtn: "صفحہ UI محفوظ کریں ← Preset",
            saveAsNewFromPageBtn: "+ صفحہ UI بطور نیا محفوظ کریں",
            updateActiveFromPageBtn: "فعال Preset اپڈیٹ کریں",
            nextPresetBtn: "اگلا ↻",
            deletePresetBtn: "حذف کریں",
            presetShortcutsHint: "شارٹ کٹس: Alt+Shift+1..3 (براہِ راست) · Alt+Shift+P (اگلا)",
            secDefaults: "AI Studio ڈیفالٹس",
            secGeminiDefaults: "Gemini Web ڈیفالٹس",
            enableDefaultsTitle: "فعال Preset خودکار لاگو کریں (AI Studio)",
            enableDefaultsDesc: "ری فریش اور نئی چیٹ پر فعال Preset (ماڈل، Thinking Level اور Grounding) لاگو کرتا ہے۔",
            enableGeminiTitle: "فعال Preset خودکار لاگو کریں (Gemini)",
            enableGeminiDesc: "نئی Gemini چیٹ پر Chat/Task موڈ، ماڈل، Thinking Level اور ٹولز لاگو کرتا ہے۔",
            defaultModelLabel: "ماڈل",
            searchPlaceholder: "نام یا slug کے ذریعے ماڈل تلاش کریں...",
            refreshList: "فہرست تازہ کریں",
            loading: "لوڈ ہو رہا ہے...",
            noModelsOnPage: "کوئی مماثل ماڈل نہیں ملا۔ AI Studio سے پڑھنے کے لیے \"فہرست تازہ کریں\" دبائیں۔",
            openAiStudioForModels: "ماڈل فہرست لوڈ کرنے کے لیے aistudio.google.com کھولیں۔",
            thinkingLabel: "Thinking Level",
            scanAll: "تمام ماڈلز اسکین کریں",
            detectingLevels: "اس ماڈل کی سطحیں معلوم کی جا رہی ہیں…",
            levelsSavedSuffix: "(محفوظ — منتخب کریں یا تمام اسکین کریں)",
            levelsUnknown: "نامعلوم (AI Studio میں منتخب کریں یا تمام اسکین کریں)",
            stickyTitle: "آخری انتخاب یاد رکھیں (Sticky Sync)",
            stickyDesc: "جب آپ خود ماڈل یا Thinking Level تبدیل کرتے ہیں تو فعال Preset خودکار اپڈیٹ ہو جاتا ہے۔",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "کنٹرول کریں کہ Grounding with Google Search آن رہے، آف رہے یا AI Studio کے ڈیفالٹ پر رہے۔",
            groundingDefault: "ڈیفالٹ",
            groundingOn: "آن",
            groundingOff: "آف",
            geminiModeLabel: "آغاز کا موڈ (نئی چیٹس)",
            geminiChatDefaultTitle: "Chat ڈیفالٹ",
            geminiTaskDefaultTitle: "Task ڈیفالٹ",
            geminiToolLabel: "+ مینو ٹول (Chat موڈ)",
            geminiToolNone: "کوئی نہیں",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "خود Task پر سوئچ کرتے وقت",
            geminiChatSwitchLabel: "خود Chat پر سوئچ کرتے وقت",
            geminiKeepCurrent: "موجودہ برقرار رکھیں",
            geminiSwitchToTaskDefault: "Task ڈیفالٹ پر جائیں",
            geminiSwitchToChatDefault: "Chat ڈیفالٹ پر جائیں",
            fallbackModelsLabel: "متبادل ترتیب (اگر محدود ہو)",
            addFallbackOption: "+ متبادل ماڈل شامل کریں…",
            restrictedTag: "محدود",
            scopeLabel: "تبدیلیاں لاگو کریں",
            scopeTierBtn: "صرف یہی درجہ",
            scopeGlobalBtn: "تمام اکاؤنٹس",
            scopeTierDesc: (n) => `صرف ان اکاؤنٹس کے لیے محفوظ کرتا ہے جن میں یہ ${n} ماڈلز دستیاب ہیں`,
            scopeGlobalDesc: "دستیاب تمام اکاؤنٹس میں عالمی ڈیفالٹ اپڈیٹ کرتا ہے",
            tierOverrideBadge: "درجے کی تخصیص فعال",
            resetTierOverride: "عالمی استعمال کریں",
            toastModelRestrictedKeep: (name) => `${name} اس اکاؤنٹ پر محدود ہے — موجودہ ماڈل برقرار رکھا گیا۔`,
            toastModelFallback: (wanted, used) => `${wanted} محدود ہے — متبادل استعمال ہو رہا ہے: ${used}۔`,
            toastOptionRestricted: (opt) => `${opt} اس اکاؤنٹ پر محدود یا دستیاب نہیں ہے۔`,
            toastTierOverrideReset: "درجے کی تخصیص ختم کر دی گئی؛ عالمی Preset استعمال ہو رہا ہے۔",
            showLauncherTitle: "تیرتا ہوا کوئیک سیٹنگز بٹن دکھائیں",
            showLauncherDesc: "نیچے دائیں جانب فوری پٹی اور Preset بٹن دکھاتا ہے (Alt+Shift+S یا Tampermonkey مینو سے ہمیشہ دستیاب)۔",
            secSwitcher: "Google اکاؤنٹ سوئچر",
            enableSwitcherTitle: "محدود لنکس پر خودکار اکاؤنٹ تبدیل کریں",
            enableSwitcherDesc: "رسائی نہ ہونے پر تمام لاگ ان Google اکاؤنٹس (/u/0/, /u/1/, …) خودکار آزماتا ہے اور درست اکاؤنٹ کیش میں محفوظ کرتا ہے۔",
            cachedMappingsHint: "کیش شدہ پرامپٹ ← اکاؤنٹ ربط",
            clearCache: "اکاؤنٹ کیش صاف کریں",
            footerHint: "خودکار محفوظ · Alt+Shift+S",
            applyNow: "ابھی لاگو کریں",
            done: "مکمل",
            closeSettingsAria: "سیٹنگز بند کریں",
            closeNoticeAria: "اطلاع بند کریں",
            toastModelsLoaded: (n) => `${n} ماڈلز لوڈ ہو گئے۔`,
            toastModelsFailed: "اس صفحے سے ماڈلز کی فہرست نہیں پڑھی جا سکی۔",
            toastScanDone: (n) => `${n} ماڈلز اسکین کیے گئے اور Thinking Levels محفوظ ہو گئے۔`,
            toastCacheCleared: "اکاؤنٹ لنک کیش صاف کر دیا گیا۔",
            toastModelUpdated: (name) => `Preset ماڈل اپڈیٹ ہو گیا: ${name}`,
            toastThinkingUpdated: (lvl) => `Preset Thinking Level اپڈیٹ ہو گیا: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google اکاؤنٹ /u/${idx}/ پر منتقل ہو گیا`,
            toastOpenChatFirst: "ماڈلز اسکین کرنے کے لیے پہلے AI Studio چیٹ کھولیں۔",
            toastPresetCreated: (name) => `${name} بنا دیا گیا`,
            toastPresetUpdatedFromPage: (name) => `موجودہ صفحے سے ${name} اپڈیٹ ہو گیا`,
            toastPresetCaptureFailed: "صفحے سے فعال ماڈل نہیں پڑھا جا سکا۔",
            toastPresetDeleted: "Preset حذف کر دیا گیا۔",
            scanPreparing: "ماڈل اسکین کی تیاری ہو رہی ہے…",
            scanReading: "ماڈل کی فہرست پڑھی جا رہی ہے…",
            scanStep: (i, total, name) => `اسکین جاری (${i}/${total}): ${name}`,
            scanRestoring: "اصل ماڈل بحال کیا جا رہا ہے…",
            cancel: "منسوخ کریں",
            deniedTitle: "تمام اکاؤنٹس پر رسائی مسترد",
            deniedSubtitle: (tried) => `آزمائے گئے: ${tried}`,
            deniedBody: "Power Suite نے اس براؤزر پروفائل میں لاگ ان تمام Google اکاؤنٹس چیک کیے، لیکن کوئی بھی یہ لنک نہیں کھول سکا۔",
            deniedReason1Title: "لاگ ان نہیں: ",
            deniedReason1Body: "اس آئٹم کا مالک یا مجاز Google اکاؤنٹ اس پروفائل میں لاگ ان نہیں ہے۔",
            deniedReason2Title: "حذف شدہ یا شیئرنگ بند: ",
            deniedReason2Body: "پرامپٹ یا گفتگو حذف کر دی گئی ہے، یا شیئرنگ کی اجازت منسوخ کر دی گئی ہے۔",
            retryFromZero: "/u/0/ سے دوبارہ کوشش کریں",
            dismiss: "بند کریں",
            menuOpen: "Power Suite سیٹنگز کھولیں",
            menuApply: "فعال Preset ابھی لاگو کریں",
            menuNextPreset: "اگلے Preset پر جائیں (Alt+Shift+P)",
            menuScan: "تمام ماڈلز کے Thinking Levels اسکین کریں (AI Studio)"
        },
        fa: {
            dir: "rtl",
            langLabel: "زبان",
            subtitleAi: "پریست‌های AI Studio · Thinking Level · تغییر حساب",
            subtitleGemini: "پریست‌های Gemini · Chat/Task · ابزارها · تغییر حساب",
            launcherPaused: "پیش‌فرض‌ها متوقف است",
            launcherTooltip: "باز کردن تنظیمات Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "پریست بعدی (Alt+Shift+P)",
            captureTooltip: "ذخیره تنظیمات فعلی صفحه به‌عنوان Preset",
            presetSwitchTooltip: (n, name) => `تغییر به ${name} (Alt+Shift+${n})`,
            secPresets: "پریست‌ها",
            activePresetLabel: "پریست فعال",
            presetNameLabel: "نام پریست",
            presetDefaultBadge: "پیش‌فرض",
            newPresetBtn: "+ پریست جدید",
            saveFromPageBtn: "ذخیره تنظیمات صفحه ← پریست",
            saveAsNewFromPageBtn: "+ ذخیره صفحه به‌عنوان جدید",
            updateActiveFromPageBtn: "به‌روزرسانی پریست فعال",
            nextPresetBtn: "بعدی ↻",
            deletePresetBtn: "حذف",
            presetShortcutsHint: "میانبرها: Alt+Shift+1..3 (انتخاب سریع) · Alt+Shift+P (بعدی)",
            secDefaults: "پیش‌فرض‌های AI Studio",
            secGeminiDefaults: "پیش‌فرض‌های Gemini Web",
            enableDefaultsTitle: "اعمال خودکار پریست فعال (AI Studio)",
            enableDefaultsDesc: "پریست فعال (مدل، Thinking Level و Grounding) را هنگام بارگذاری مجدد و گفتگوهای جدید اعمال می‌کند.",
            enableGeminiTitle: "اعمال خودکار پریست فعال (Gemini)",
            enableGeminiDesc: "حالت Chat/Task، مدل، Thinking Level و ابزارها را در گفتگوهای جدید Gemini اعمال می‌کند.",
            defaultModelLabel: "مدل",
            searchPlaceholder: "جستجوی مدل بر اساس نام یا slug...",
            refreshList: "به‌روزرسانی فهرست",
            loading: "در حال بارگذاری...",
            noModelsOnPage: "مدلی یافت نشد. برای خواندن از AI Studio روی «به‌روزرسانی فهرست» کلیک کنید.",
            openAiStudioForModels: "برای بارگذاری فهرست مدل‌ها، aistudio.google.com را باز کنید.",
            thinkingLabel: "Thinking Level",
            scanAll: "اسکن همه مدل‌ها",
            detectingLevels: "در حال تشخیص سطوح این مدل…",
            levelsSavedSuffix: "(ذخیره شد — انتخاب کنید یا همه را اسکن کنید)",
            levelsUnknown: "نامشخص (در AI Studio انتخاب کنید یا همه را اسکن کنید)",
            stickyTitle: "به خاطر سپردن آخرین انتخاب (Sticky Sync)",
            stickyDesc: "هنگام تغییر دستی مدل یا Thinking Level، پریست فعال به‌صورت خودکار به‌روزرسانی می‌شود.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "کنترل می‌کند که Grounding with Google Search روشن، خاموش یا روی پیش‌فرض AI Studio باشد.",
            groundingDefault: "پیش‌فرض",
            groundingOn: "روشن",
            groundingOff: "خاموش",
            geminiModeLabel: "حالت شروع (گفتگوهای جدید)",
            geminiChatDefaultTitle: "پیش‌فرض Chat",
            geminiTaskDefaultTitle: "پیش‌فرض Task",
            geminiToolLabel: "ابزار منوی + (حالت Chat)",
            geminiToolNone: "هیچ‌کدام",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "هنگام تغییر دستی به Task",
            geminiChatSwitchLabel: "هنگام تغییر دستی به Chat",
            geminiKeepCurrent: "نگهداری فعلی",
            geminiSwitchToTaskDefault: "تغییر به پیش‌فرض Task",
            geminiSwitchToChatDefault: "تغییر به پیش‌فرض Chat",
            fallbackModelsLabel: "ترتیب جایگزین (در صورت محدودیت)",
            addFallbackOption: "+ افزودن مدل جایگزین…",
            restrictedTag: "محدود",
            scopeLabel: "اعمال تغییرات برای",
            scopeTierBtn: "فقط همین سطح",
            scopeGlobalBtn: "همه حساب‌ها",
            scopeTierDesc: (n) => `فقط برای حساب‌هایی با این ${n} مدل بازشده ذخیره می‌شود`,
            scopeGlobalDesc: "پیش‌فرض سراسری را در همه حساب‌های در دسترس به‌روزرسانی می‌کند",
            tierOverrideBadge: "بازنویسی سطح فعال است",
            resetTierOverride: "استفاده از سراسری",
            toastModelRestrictedKeep: (name) => `${name} در این حساب محدود است — مدل فعلی حفظ شد.`,
            toastModelFallback: (wanted, used) => `${wanted} محدود است — استفاده از جایگزین: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} در این حساب محدود یا ناموجود است.`,
            toastTierOverrideReset: "بازنویسی سطح پاک شد؛ استفاده از پریست سراسری.",
            showLauncherTitle: "نمایش نوار شناور تنظیمات سریع",
            showLauncherDesc: "نوار پایین سمت راست و دکمه‌های پریست را نمایش می‌دهد (همیشه با Alt+Shift+S یا منوی Tampermonkey در دسترس است).",
            secSwitcher: "تغییردهنده حساب Google",
            enableSwitcherTitle: "تغییر خودکار حساب در لینک‌های محدود",
            enableSwitcherDesc: "هنگام نبود دسترسی، همه حساب‌های واردشده Google (/u/0/, /u/1/, …) را خودکار امتحان و حساب سالم را ذخیره می‌کند.",
            cachedMappingsHint: "نگاشت‌های کش‌شده پرامپت ← حساب",
            clearCache: "پاک کردن کش حساب‌ها",
            footerHint: "ذخیره خودکار · Alt+Shift+S",
            applyNow: "اعمال اکنون",
            done: "انجام شد",
            closeSettingsAria: "بستن تنظیمات",
            closeNoticeAria: "بستن اعلان",
            toastModelsLoaded: (n) => `${n} مدل بارگذاری شد.`,
            toastModelsFailed: "خواندن فهرست مدل‌ها از این صفحه ممکن نشد.",
            toastScanDone: (n) => `${n} مدل اسکن شد و Thinking Levelها ذخیره شدند.`,
            toastCacheCleared: "کش لینک حساب‌ها پاک شد.",
            toastModelUpdated: (name) => `مدل پریست به‌روزرسانی شد: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level پریست به‌روزرسانی شد: ${lvl}`,
            toastSwitchedAccount: (idx) => `تغییر به حساب Google /u/${idx}/`,
            toastOpenChatFirst: "برای اسکن مدل‌ها ابتدا یک گفتگوی AI Studio باز کنید.",
            toastPresetCreated: (name) => `${name} ایجاد شد`,
            toastPresetUpdatedFromPage: (name) => `${name} از صفحه فعلی به‌روزرسانی شد`,
            toastPresetCaptureFailed: "خواندن مدل فعال از صفحه ممکن نشد.",
            toastPresetDeleted: "پریست حذف شد.",
            scanPreparing: "آماده‌سازی اسکن مدل‌ها…",
            scanReading: "در حال خواندن فهرست مدل‌ها…",
            scanStep: (i, total, name) => `در حال اسکن (${i}/${total}): ${name}`,
            scanRestoring: "بازگرداندن مدل اصلی…",
            cancel: "لغو",
            deniedTitle: "دسترسی در همه حساب‌ها رد شد",
            deniedSubtitle: (tried) => `آزمایش‌شده: ${tried}`,
            deniedBody: "Power Suite همه حساب‌های Google واردشده در این نمایه مرورگر را بررسی کرد و هیچ‌کدام نتوانستند این لینک را باز کنند.",
            deniedReason1Title: "وارد نشده: ",
            deniedReason1Body: "حساب Google مالک یا دارای دسترسی، در این نمایه وارد نشده است.",
            deniedReason2Title: "حذف‌شده یا اشتراک لغوشده: ",
            deniedReason2Body: "پرامپت یا گفتگو حذف شده یا مجوزهای اشتراک‌گذاری لغو شده است.",
            retryFromZero: "تلاش مجدد از /u/0/",
            dismiss: "بستن",
            menuOpen: "باز کردن تنظیمات Power Suite",
            menuApply: "اعمال پریست فعال هم‌اکنون",
            menuNextPreset: "تغییر به پریست بعدی (Alt+Shift+P)",
            menuScan: "اسکن Thinking Level همه مدل‌ها (AI Studio)"
        },
        he: {
            dir: "rtl",
            langLabel: "שפה",
            subtitleAi: "פריסטים של AI Studio · Thinking Level · מחליף חשבונות",
            subtitleGemini: "פריסטים של Gemini · Chat/Task · כלים · מחליף חשבונות",
            launcherPaused: "ברירות מחדל מושהות",
            launcherTooltip: "פתיחת הגדרות Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "הפריסט הבא (Alt+Shift+P)",
            captureTooltip: "שמירת הגדרות הדף הנוכחי כפריסט",
            presetSwitchTooltip: (n, name) => `מעבר אל ${name} (Alt+Shift+${n})`,
            secPresets: "פריסטים",
            activePresetLabel: "פריסט פעיל",
            presetNameLabel: "שם הפריסט",
            presetDefaultBadge: "ברירת מחדל",
            newPresetBtn: "+ פריסט חדש",
            saveFromPageBtn: "שמור ממשק דף ← פריסט",
            saveAsNewFromPageBtn: "+ שמור ממשק דף כחדש",
            updateActiveFromPageBtn: "עדכון הפריסט הפעיל",
            nextPresetBtn: "הבא ↻",
            deletePresetBtn: "מחיקה",
            presetShortcutsHint: "קיצורים: Alt+Shift+1..3 (בחירה ישירה) · Alt+Shift+P (הבא)",
            secDefaults: "ברירות מחדל של AI Studio",
            secGeminiDefaults: "ברירות מחדל של Gemini Web",
            enableDefaultsTitle: "החלה אוטומטית של הפריסט הפעיל (AI Studio)",
            enableDefaultsDesc: "מחיל את הפריסט הפעיל (מודל, Thinking Level ו-Grounding) ברענון ובשיחות חדשות.",
            enableGeminiTitle: "החלה אוטומטית של הפריסט הפעיל (Gemini)",
            enableGeminiDesc: "מחיל מצב Chat/Task, מודל, Thinking Level וכלים בשיחות Gemini חדשות.",
            defaultModelLabel: "מודל",
            searchPlaceholder: "חיפוש מודלים לפי שם או slug...",
            refreshList: "רענן רשימה",
            loading: "טוען...",
            noModelsOnPage: "לא נמצאו מודלים תואמים. לחץ על \"רענן רשימה\" לקריאה מ-AI Studio.",
            openAiStudioForModels: "פתח את aistudio.google.com כדי לטעון את רשימת המודלים.",
            thinkingLabel: "Thinking Level",
            scanAll: "סרוק את כל המודלים",
            detectingLevels: "מזהה רמות עבור מודל זה…",
            levelsSavedSuffix: "(נשמר — בחר או סרוק הכול)",
            levelsUnknown: "לא ידוע (בחר ב-AI Studio או סרוק הכול)",
            stickyTitle: "זכור בחירה אחרונה (Sticky Sync)",
            stickyDesc: "בעת שינוי ידני של מודל או Thinking Level, הפריסט הפעיל יתעדכן אוטומטית.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "קובע אם Grounding with Google Search יהיה מופעל, כבוי או ברירת המחדל של AI Studio.",
            groundingDefault: "ברירת מחדל",
            groundingOn: "מופעל",
            groundingOff: "כבוי",
            geminiModeLabel: "מצב פתיחה (שיחות חדשות)",
            geminiChatDefaultTitle: "ברירת מחדל Chat",
            geminiTaskDefaultTitle: "ברירת מחדל Task",
            geminiToolLabel: "כלי תפריט + (מצב Chat)",
            geminiToolNone: "ללא",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "במעבר ידני אל Task",
            geminiChatSwitchLabel: "במעבר ידני אל Chat",
            geminiKeepCurrent: "השאר נוכחי",
            geminiSwitchToTaskDefault: "עבור לברירת מחדל Task",
            geminiSwitchToChatDefault: "עבור לברירת מחדל Chat",
            fallbackModelsLabel: "סדר גיבוי (אם מוגבל)",
            addFallbackOption: "+ הוסף מודל גיבוי…",
            restrictedTag: "מוגבל",
            scopeLabel: "החל שינויים על",
            scopeTierBtn: "רמה זו בלבד",
            scopeGlobalBtn: "כל החשבונות",
            scopeTierDesc: (n) => `שומר רק לחשבונות עם ${n} המודלים הפתוחים האלה`,
            scopeGlobalDesc: "מעדכן את ברירת המחדל הגלובלית בכל החשבונות הזמינים",
            tierOverrideBadge: "עקיפת רמה פעילה",
            resetTierOverride: "השתמש בגלובלי",
            toastModelRestrictedKeep: (name) => `${name} מוגבל בחשבון זה — משאיר את המודל הנוכחי.`,
            toastModelFallback: (wanted, used) => `${wanted} מוגבל — משתמש בגיבוי: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} מוגבל או לא זמין בחשבון זה.`,
            toastTierOverrideReset: "עקיפת הרמה נוקתה; נעשה שימוש בפריסט הגלובלי.",
            showLauncherTitle: "הצג סרגל הגדרות מהירות צף",
            showLauncherDesc: "מציג סרגל בפינה התחתונה עם כפתורי פריסטים (נגיש תמיד דרך Alt+Shift+S או תפריט Tampermonkey).",
            secSwitcher: "מחליף חשבונות Google",
            enableSwitcherTitle: "החלפה אוטומטית בקישורים מוגבלים",
            enableSwitcherDesc: "מנסה אוטומטית את כל חשבונות Google המחוברים (/u/0/, /u/1/, …) כשאין גישה ושומר את החשבון הפעיל.",
            cachedMappingsHint: "מיפויים שמורים פרומפט ← חשבון",
            clearCache: "נקה מטמון חשבונות",
            footerHint: "נשמר אוטומטית · Alt+Shift+S",
            applyNow: "החל כעת",
            done: "סיום",
            closeSettingsAria: "סגור הגדרות",
            closeNoticeAria: "סגור הודעה",
            toastModelsLoaded: (n) => `נטענו ${n} מודלים.`,
            toastModelsFailed: "לא ניתן לקרוא את רשימת המודלים בדף זה.",
            toastScanDone: (n) => `נסרקו ${n} מודלים ורמות ה-Thinking Level נשמרו.`,
            toastCacheCleared: "מטמון קישורי החשבונות נוקה.",
            toastModelUpdated: (name) => `מודל הפריסט עודכן: ${name}`,
            toastThinkingUpdated: (lvl) => `רמת Thinking Level בפריסט עודכנה: ${lvl}`,
            toastSwitchedAccount: (idx) => `עבר לחשבון Google /u/${idx}/`,
            toastOpenChatFirst: "פתח תחילה תצוגת צ׳אט של AI Studio כדי לסרוק מודלים.",
            toastPresetCreated: (name) => `נוצר ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} עודכן מהדף הנוכחי`,
            toastPresetCaptureFailed: "לא ניתן לקרוא את המודל הפעיל מהדף.",
            toastPresetDeleted: "הפריסט נמחק.",
            scanPreparing: "מכין סריקת מודלים…",
            scanReading: "קורא קטלוג מודלים…",
            scanStep: (i, total, name) => `סורק (${i}/${total}): ${name}`,
            scanRestoring: "משחזר את המודל המקורי…",
            cancel: "ביטול",
            deniedTitle: "הגישה נדחתה בכל החשבונות",
            deniedSubtitle: (tried) => `נוסו: ${tried}`,
            deniedBody: "Power Suite בדק כל חשבון Google מחובר בפרופיל דפדפן זה ואף אחד מהם לא הצליח לפתוח קישור זה.",
            deniedReason1Title: "לא מחובר: ",
            deniedReason1Body: "חשבון ה-Google שבבעלותו או בעל גישה לפריט זה אינו מחובר בפרופיל זה.",
            deniedReason2Title: "נמחק או לא משותף: ",
            deniedReason2Body: "הפרומפט או השיחה נמחקו, או שהרשאות השיתוף בוטלו.",
            retryFromZero: "נסה שוב מ-/u/0/",
            dismiss: "סגור",
            menuOpen: "פתיחת הגדרות Power Suite",
            menuApply: "החל פריסט פעיל כעת",
            menuNextPreset: "עבור לפריסט הבא (Alt+Shift+P)",
            menuScan: "סרוק Thinking Levels לכל המודלים (AI Studio)"
        },
        tr: {
            dir: "ltr",
            langLabel: "Dil",
            subtitleAi: "AI Studio Ön Ayarları · Thinking Level · Hesap Değiştirici",
            subtitleGemini: "Gemini Ön Ayarları · Chat/Task · Araçlar · Hesap Değiştirici",
            launcherPaused: "Varsayılanlar duraklatıldı",
            launcherTooltip: "Power Suite Ayarlarını Aç (Alt+Shift+S)",
            nextPresetTooltip: "Sonraki Ön Ayar (Alt+Shift+P)",
            captureTooltip: "Mevcut sayfa ayarlarını Ön Ayar olarak kaydet",
            presetSwitchTooltip: (n, name) => `${name} ön ayarına geç (Alt+Shift+${n})`,
            secPresets: "Ön Ayarlar",
            activePresetLabel: "Etkin Ön Ayar",
            presetNameLabel: "Ön Ayar Adı",
            presetDefaultBadge: "Varsayılan",
            newPresetBtn: "+ Yeni Ön Ayar",
            saveFromPageBtn: "Sayfa Arayüzünü Kaydet → Ön Ayar",
            saveAsNewFromPageBtn: "+ Sayfa Arayüzünü Yeni Kaydet",
            updateActiveFromPageBtn: "Etkin Ön Ayarı Güncelle",
            nextPresetBtn: "Sonraki ↻",
            deletePresetBtn: "Sil",
            presetShortcutsHint: "Kısayollar: Alt+Shift+1..3 (geçiş) · Alt+Shift+P (sonraki)",
            secDefaults: "AI Studio Varsayılanları",
            secGeminiDefaults: "Gemini Web Varsayılanları",
            enableDefaultsTitle: "Etkin ön ayarı otomatik uygula (AI Studio)",
            enableDefaultsDesc: "Yenilemede ve yeni sohbetlerde etkin ön ayarı (model, Thinking Level ve Grounding) uygular.",
            enableGeminiTitle: "Etkin ön ayarı otomatik uygula (Gemini)",
            enableGeminiDesc: "Yeni Gemini sohbetlerinde Chat/Task modunu, modeli, Thinking Level’ı ve araçları uygular.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Modelleri ada veya slug’a göre ara...",
            refreshList: "Listeyi Yenile",
            loading: "Yükleniyor...",
            noModelsOnPage: "Eşleşen model bulunamadı. AI Studio’yu okumak için \"Listeyi Yenile\"ye tıklayın.",
            openAiStudioForModels: "Model listesini yüklemek için aistudio.google.com adresini açın.",
            thinkingLabel: "Thinking Level",
            scanAll: "Tüm Modelleri Tara",
            detectingLevels: "Bu model için seviyeler algılanıyor…",
            levelsSavedSuffix: "(kaydedildi — seçin veya Tümünü Tara)",
            levelsUnknown: "Bilinmiyor (AI Studio’da seçin veya Tümünü Tara)",
            stickyTitle: "Son seçimi hatırla (Sticky Sync)",
            stickyDesc: "Modeli veya Thinking Level’ı elle değiştirdiğinizde etkin ön ayarı otomatik günceller.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search’ün Açık, Kapalı veya AI Studio varsayılanı olmasını kontrol edin.",
            groundingDefault: "Varsayılan",
            groundingOn: "Açık",
            groundingOff: "Kapalı",
            geminiModeLabel: "Başlangıç Modu (Yeni Sohbetler)",
            geminiChatDefaultTitle: "Chat Varsayılanı",
            geminiTaskDefaultTitle: "Task Varsayılanı",
            geminiToolLabel: "+ Menü Aracı (Chat Modu)",
            geminiToolNone: "Yok",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Elle Task moduna geçerken",
            geminiChatSwitchLabel: "Elle Chat moduna geçerken",
            geminiKeepCurrent: "Mevcudu koru",
            geminiSwitchToTaskDefault: "Task varsayılanına geç",
            geminiSwitchToChatDefault: "Chat varsayılanına geç",
            fallbackModelsLabel: "Yedek sırası (kısıtlıysa)",
            addFallbackOption: "+ Yedek model ekle…",
            restrictedTag: "Kısıtlı",
            scopeLabel: "Düzenlemeleri uygula",
            scopeTierBtn: "Yalnızca bu seviye",
            scopeGlobalBtn: "Tüm hesaplar",
            scopeTierDesc: (n) => `Yalnızca bu ${n} açık modele sahip hesaplar için kaydeder`,
            scopeGlobalDesc: "Uygun olan tüm hesaplarda genel varsayılanı günceller",
            tierOverrideBadge: "Seviye geçersiz kılma etkin",
            resetTierOverride: "Geneli kullan",
            toastModelRestrictedKeep: (name) => `${name} bu hesapta kısıtlı — mevcut model korunuyor.`,
            toastModelFallback: (wanted, used) => `${wanted} kısıtlı — yedek kullanılıyor: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} bu hesapta kısıtlı veya kullanılamıyor.`,
            toastTierOverrideReset: "Seviye geçersiz kılma temizlendi; genel ön ayar kullanılıyor.",
            showLauncherTitle: "Yüzen Hızlı Ayarlar Çubuğunu Göster",
            showLauncherDesc: "Sağ altta çubuğu ve hızlı ön ayar düğmelerini gösterir (Alt+Shift+S veya Tampermonkey menüsünden her zaman açılabilir).",
            secSwitcher: "Google Hesap Değiştirici",
            enableSwitcherTitle: "Kısıtlı bağlantılarda otomatik hesap değiştir",
            enableSwitcherDesc: "Erişim olmadığında oturum açık tüm Google hesaplarını (/u/0/, /u/1/, …) otomatik dener ve çalışan hesabı önbelleğe alır.",
            cachedMappingsHint: "Önbellekteki istem → hesap eşlemeleri",
            clearCache: "Hesap Önbelleğini Temizle",
            footerHint: "Otomatik kaydedilir · Alt+Shift+S",
            applyNow: "Şimdi Uygula",
            done: "Bitti",
            closeSettingsAria: "Ayarları kapat",
            closeNoticeAria: "Bildirimi kapat",
            toastModelsLoaded: (n) => `${n} model yüklendi.`,
            toastModelsFailed: "Bu sayfadaki model listesi okunamadı.",
            toastScanDone: (n) => `${n} model tarandı ve Thinking Level’lar kaydedildi.`,
            toastCacheCleared: "Hesap bağlantı önbelleği temizlendi.",
            toastModelUpdated: (name) => `Ön ayar modeli güncellendi: ${name}`,
            toastThinkingUpdated: (lvl) => `Ön ayar Thinking Level güncellendi: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google hesabına geçildi: /u/${idx}/`,
            toastOpenChatFirst: "Modelleri taramak için önce bir AI Studio sohbeti açın.",
            toastPresetCreated: (name) => `${name} oluşturuldu`,
            toastPresetUpdatedFromPage: (name) => `${name} mevcut sayfadan güncellendi`,
            toastPresetCaptureFailed: "Sayfadan etkin model okunamadı.",
            toastPresetDeleted: "Ön ayar silindi.",
            scanPreparing: "Model taraması hazırlanıyor…",
            scanReading: "Model kataloğu okunuyor…",
            scanStep: (i, total, name) => `Taranıyor (${i}/${total}): ${name}`,
            scanRestoring: "Özgün model geri yükleniyor…",
            cancel: "İptal",
            deniedTitle: "Tüm Hesaplarda Erişim Reddedildi",
            deniedSubtitle: (tried) => `Denenen: ${tried}`,
            deniedBody: "Power Suite bu tarayıcı profilinde oturum açık tüm Google hesaplarını kontrol etti ve hiçbiri bu bağlantıyı açamadı.",
            deniedReason1Title: "Oturum açılmamış: ",
            deniedReason1Body: "Bu öğenin sahibi olan veya erişimi bulunan Google hesabı bu profilde açık değil.",
            deniedReason2Title: "Silinmiş veya paylaşım kapalı: ",
            deniedReason2Body: "İstem ya da sohbet silinmiş veya paylaşım izinleri iptal edilmiş.",
            retryFromZero: "/u/0/ ile yeniden dene",
            dismiss: "Kapat",
            menuOpen: "Power Suite Ayarlarını Aç",
            menuApply: "Etkin Ön Ayarı Şimdi Uygula",
            menuNextPreset: "Sonraki Ön Ayara Geç (Alt+Shift+P)",
            menuScan: "Tüm Model Thinking Level’larını Tara (AI Studio)"
        },
        id: {
            dir: "ltr",
            langLabel: "Bahasa",
            subtitleAi: "Preset AI Studio · Thinking Level · Pengalih Akun",
            subtitleGemini: "Preset Gemini · Chat/Task · Alat · Pengalih Akun",
            launcherPaused: "Default dijeda",
            launcherTooltip: "Buka Pengaturan Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Preset Berikutnya (Alt+Shift+P)",
            captureTooltip: "Simpan pengaturan halaman saat ini sebagai Preset",
            presetSwitchTooltip: (n, name) => `Pindah ke ${name} (Alt+Shift+${n})`,
            secPresets: "Preset",
            activePresetLabel: "Preset Aktif",
            presetNameLabel: "Nama Preset",
            presetDefaultBadge: "Default",
            newPresetBtn: "+ Preset Baru",
            saveFromPageBtn: "Simpan UI Halaman → Preset",
            saveAsNewFromPageBtn: "+ Simpan UI sebagai Baru",
            updateActiveFromPageBtn: "Perbarui Preset Aktif",
            nextPresetBtn: "Berikutnya ↻",
            deletePresetBtn: "Hapus",
            presetShortcutsHint: "Pintasan: Alt+Shift+1..3 (langsung) · Alt+Shift+P (berikutnya)",
            secDefaults: "Default AI Studio",
            secGeminiDefaults: "Default Gemini Web",
            enableDefaultsTitle: "Terapkan otomatis Preset Aktif (AI Studio)",
            enableDefaultsDesc: "Menerapkan preset aktif (model, Thinking Level & Grounding) saat muat ulang dan obrolan baru.",
            enableGeminiTitle: "Terapkan otomatis Preset Aktif (Gemini)",
            enableGeminiDesc: "Menerapkan mode Chat/Task, model, Thinking Level, dan alat pada obrolan Gemini baru.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Cari model menurut nama atau slug...",
            refreshList: "Muat Ulang Daftar",
            loading: "Memuat...",
            noModelsOnPage: "Tidak ada model yang cocok. Klik \"Muat Ulang Daftar\" untuk membaca AI Studio.",
            openAiStudioForModels: "Buka aistudio.google.com untuk memuat daftar model.",
            thinkingLabel: "Thinking Level",
            scanAll: "Pindai Semua Model",
            detectingLevels: "Mendeteksi level untuk model ini…",
            levelsSavedSuffix: "(tersimpan — pilih atau Pindai Semua)",
            levelsUnknown: "Tidak diketahui (pilih di AI Studio atau Pindai Semua)",
            stickyTitle: "Ingat Pilihan Terakhir (Sticky Sync)",
            stickyDesc: "Saat Anda mengubah model atau Thinking Level secara manual, preset aktif otomatis diperbarui.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Atur apakah Grounding with Google Search Nyala, Mati, atau mengikuti default AI Studio.",
            groundingDefault: "Default",
            groundingOn: "Nyala",
            groundingOff: "Mati",
            geminiModeLabel: "Mode Awal (Obrolan Baru)",
            geminiChatDefaultTitle: "Default Chat",
            geminiTaskDefaultTitle: "Default Task",
            geminiToolLabel: "+ Alat Menu (Mode Chat)",
            geminiToolNone: "Tidak ada",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Saat beralih manual ke Task",
            geminiChatSwitchLabel: "Saat beralih manual ke Chat",
            geminiKeepCurrent: "Pertahankan saat ini",
            geminiSwitchToTaskDefault: "Pindah ke default Task",
            geminiSwitchToChatDefault: "Pindah ke default Chat",
            fallbackModelsLabel: "Urutan cadangan (jika dibatasi)",
            addFallbackOption: "+ Tambah model cadangan…",
            restrictedTag: "Dibatasi",
            scopeLabel: "Terapkan edit ke",
            scopeTierBtn: "Tingkat ini saja",
            scopeGlobalBtn: "Semua akun",
            scopeTierDesc: (n) => `Menyimpan hanya untuk akun dengan ${n} model terbuka ini`,
            scopeGlobalDesc: "Memperbarui default global di semua akun yang tersedia",
            tierOverrideBadge: "Penggantian tingkat aktif",
            resetTierOverride: "Gunakan global",
            toastModelRestrictedKeep: (name) => `${name} dibatasi di akun ini — mempertahankan model saat ini.`,
            toastModelFallback: (wanted, used) => `${wanted} dibatasi — menggunakan cadangan: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} dibatasi atau tidak tersedia di akun ini.`,
            toastTierOverrideReset: "Penggantian tingkat dihapus; menggunakan preset global.",
            showLauncherTitle: "Tampilkan Bilah Pengaturan Cepat Mengambang",
            showLauncherDesc: "Menampilkan bilah kanan bawah + tombol preset cepat (selalu bisa diakses via Alt+Shift+S atau menu Tampermonkey).",
            secSwitcher: "Pengalih Akun Google",
            enableSwitcherTitle: "Alihkan otomatis tautan terbatas",
            enableSwitcherDesc: "Otomatis mencoba semua akun Google yang masuk (/u/0/, /u/1/, …) saat akses ditolak dan menyimpan akun yang berhasil.",
            cachedMappingsHint: "Pemetaan prompt → akun tersimpan",
            clearCache: "Bersihkan Cache Akun",
            footerHint: "Tersimpan otomatis · Alt+Shift+S",
            applyNow: "Terapkan Sekarang",
            done: "Selesai",
            closeSettingsAria: "Tutup pengaturan",
            closeNoticeAria: "Tutup pemberitahuan",
            toastModelsLoaded: (n) => `${n} model dimuat.`,
            toastModelsFailed: "Tidak dapat membaca daftar model di halaman ini.",
            toastScanDone: (n) => `${n} model dipindai dan Thinking Level disimpan.`,
            toastCacheCleared: "Cache tautan akun dibersihkan.",
            toastModelUpdated: (name) => `Model preset diperbarui: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level preset diperbarui: ${lvl}`,
            toastSwitchedAccount: (idx) => `Beralih ke akun Google /u/${idx}/`,
            toastOpenChatFirst: "Buka tampilan obrolan AI Studio terlebih dahulu untuk memindai model.",
            toastPresetCreated: (name) => `${name} dibuat`,
            toastPresetUpdatedFromPage: (name) => `${name} diperbarui dari halaman saat ini`,
            toastPresetCaptureFailed: "Tidak dapat membaca model aktif dari halaman.",
            toastPresetDeleted: "Preset dihapus.",
            scanPreparing: "Menyiapkan pemindaian model…",
            scanReading: "Membaca katalog model…",
            scanStep: (i, total, name) => `Memindai (${i}/${total}): ${name}`,
            scanRestoring: "Memulihkan model asli…",
            cancel: "Batal",
            deniedTitle: "Akses Ditolak di Semua Akun",
            deniedSubtitle: (tried) => `Dicoba: ${tried}`,
            deniedBody: "Power Suite memeriksa setiap akun Google yang masuk di profil browser ini, dan tidak ada yang dapat membuka tautan ini.",
            deniedReason1Title: "Belum masuk: ",
            deniedReason1Body: "Akun Google yang memiliki atau berwenang atas item ini belum masuk di profil ini.",
            deniedReason2Title: "Dihapus atau tidak dibagikan: ",
            deniedReason2Body: "Prompt atau percakapan telah dihapus, atau izin berbagi telah dicabut.",
            retryFromZero: "Coba lagi dari /u/0/",
            dismiss: "Tutup",
            menuOpen: "Buka Pengaturan Power Suite",
            menuApply: "Terapkan Preset Aktif Sekarang",
            menuNextPreset: "Pindah ke Preset Berikutnya (Alt+Shift+P)",
            menuScan: "Pindai Semua Thinking Level Model (AI Studio)"
        },
        ms: {
            dir: "ltr",
            langLabel: "Bahasa",
            subtitleAi: "Pratetap AI Studio · Thinking Level · Penukar Akaun",
            subtitleGemini: "Pratetap Gemini · Chat/Task · Alat · Penukar Akaun",
            launcherPaused: "Lalai dijeda",
            launcherTooltip: "Buka Tetapan Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Pratetap Seterusnya (Alt+Shift+P)",
            captureTooltip: "Simpan tetapan halaman semasa sebagai Pratetap",
            presetSwitchTooltip: (n, name) => `Tukar ke ${name} (Alt+Shift+${n})`,
            secPresets: "Pratetap",
            activePresetLabel: "Pratetap Aktif",
            presetNameLabel: "Nama Pratetap",
            presetDefaultBadge: "Lalai",
            newPresetBtn: "+ Pratetap Baharu",
            saveFromPageBtn: "Simpan UI Halaman → Pratetap",
            saveAsNewFromPageBtn: "+ Simpan UI sebagai Baharu",
            updateActiveFromPageBtn: "Kemas Kini Pratetap Aktif",
            nextPresetBtn: "Seterusnya ↻",
            deletePresetBtn: "Padam",
            presetShortcutsHint: "Pintasan: Alt+Shift+1..3 (terus) · Alt+Shift+P (seterusnya)",
            secDefaults: "Lalai AI Studio",
            secGeminiDefaults: "Lalai Gemini Web",
            enableDefaultsTitle: "Guna automatik Pratetap Aktif (AI Studio)",
            enableDefaultsDesc: "Menggunakan pratetap aktif (model, Thinking Level & Grounding) semasa muat semula dan sembang baharu.",
            enableGeminiTitle: "Guna automatik Pratetap Aktif (Gemini)",
            enableGeminiDesc: "Menggunakan mod Chat/Task, model, Thinking Level, dan alat pada sembang Gemini baharu.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Cari model mengikut nama atau slug...",
            refreshList: "Muat Semula Senarai",
            loading: "Memuatkan...",
            noModelsOnPage: "Tiada model sepadan ditemui. Klik \"Muat Semula Senarai\" untuk membaca AI Studio.",
            openAiStudioForModels: "Buka aistudio.google.com untuk memuatkan senarai model.",
            thinkingLabel: "Thinking Level",
            scanAll: "Imbas Semua Model",
            detectingLevels: "Mengesan tahap untuk model ini…",
            levelsSavedSuffix: "(disimpan — pilih atau Imbas Semua)",
            levelsUnknown: "Tidak diketahui (pilih di AI Studio atau Imbas Semua)",
            stickyTitle: "Ingat Pilihan Terakhir (Sticky Sync)",
            stickyDesc: "Apabila anda menukar model atau Thinking Level secara manual, pratetap aktif dikemas kini automatik.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Kawal sama ada Grounding with Google Search Dihidupkan, Dimatikan atau lalai AI Studio.",
            groundingDefault: "Lalai",
            groundingOn: "Hidup",
            groundingOff: "Mati",
            geminiModeLabel: "Mod Permulaan (Sembang Baharu)",
            geminiChatDefaultTitle: "Lalai Chat",
            geminiTaskDefaultTitle: "Lalai Task",
            geminiToolLabel: "+ Alat Menu (Mod Chat)",
            geminiToolNone: "Tiada",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Apabila bertukar manual ke Task",
            geminiChatSwitchLabel: "Apabila bertukar manual ke Chat",
            geminiKeepCurrent: "Kekalkan semasa",
            geminiSwitchToTaskDefault: "Tukar ke lalai Task",
            geminiSwitchToChatDefault: "Tukar ke lalai Chat",
            fallbackModelsLabel: "Susunan sandaran (jika terhad)",
            addFallbackOption: "+ Tambah model sandaran…",
            restrictedTag: "Terhad",
            scopeLabel: "Gunakan suntingan pada",
            scopeTierBtn: "Tahap ini sahaja",
            scopeGlobalBtn: "Semua akaun",
            scopeTierDesc: (n) => `Menyimpan hanya untuk akaun dengan ${n} model terbuka ini`,
            scopeGlobalDesc: "Mengemas kini lalai global merentas semua akaun yang tersedia",
            tierOverrideBadge: "Penggantian tahap aktif",
            resetTierOverride: "Guna global",
            toastModelRestrictedKeep: (name) => `${name} terhad pada akaun ini — mengekalkan model semasa.`,
            toastModelFallback: (wanted, used) => `${wanted} terhad — menggunakan sandaran: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} terhad atau tidak tersedia pada akaun ini.`,
            toastTierOverrideReset: "Penggantian tahap dikosongkan; menggunakan pratetap global.",
            showLauncherTitle: "Tunjukkan Bar Tetapan Pantas Terapung",
            showLauncherDesc: "Menunjukkan bar kanan bawah + butang pratetap pantas (sentiasa boleh diakses melalui Alt+Shift+S atau menu Tampermonkey).",
            secSwitcher: "Penukar Akaun Google",
            enableSwitcherTitle: "Tukar automatik pautan terhad",
            enableSwitcherDesc: "Cuba semua akaun Google yang log masuk (/u/0/, /u/1/, …) secara automatik apabila tiada akses dan simpan akaun yang berjaya.",
            cachedMappingsHint: "Pemetaan prompt → akaun dalam cache",
            clearCache: "Kosongkan Cache Akaun",
            footerHint: "Disimpan automatik · Alt+Shift+S",
            applyNow: "Guna Sekarang",
            done: "Selesai",
            closeSettingsAria: "Tutup tetapan",
            closeNoticeAria: "Tutup notis",
            toastModelsLoaded: (n) => `${n} model dimuatkan.`,
            toastModelsFailed: "Tidak dapat membaca senarai model di halaman ini.",
            toastScanDone: (n) => `${n} model diimbas dan Thinking Level disimpan.`,
            toastCacheCleared: "Cache pautan akaun dikosongkan.",
            toastModelUpdated: (name) => `Model pratetap dikemas kini: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level pratetap dikemas kini: ${lvl}`,
            toastSwitchedAccount: (idx) => `Bertukar ke akaun Google /u/${idx}/`,
            toastOpenChatFirst: "Buka paparan sembang AI Studio dahulu untuk mengimbas model.",
            toastPresetCreated: (name) => `${name} dicipta`,
            toastPresetUpdatedFromPage: (name) => `${name} dikemas kini daripada halaman semasa`,
            toastPresetCaptureFailed: "Tidak dapat membaca model aktif daripada halaman.",
            toastPresetDeleted: "Pratetap dipadamkan.",
            scanPreparing: "Menyediakan imbasan model…",
            scanReading: "Membaca katalog model…",
            scanStep: (i, total, name) => `Mengimbas (${i}/${total}): ${name}`,
            scanRestoring: "Memulihkan model asal…",
            cancel: "Batal",
            deniedTitle: "Akses Ditolak Merentas Akaun",
            deniedSubtitle: (tried) => `Dicuba: ${tried}`,
            deniedBody: "Power Suite telah menyemak setiap akaun Google yang log masuk dalam profil pelayar ini dan tiada yang dapat membuka pautan ini.",
            deniedReason1Title: "Tidak log masuk: ",
            deniedReason1Body: "Akaun Google yang memiliki atau mempunyai akses kepada item ini tidak log masuk dalam profil ini.",
            deniedReason2Title: "Dipadam atau tidak dikongsi: ",
            deniedReason2Body: "Prompt atau perbualan telah dipadamkan, atau kebenaran perkongsian telah dibatalkan.",
            retryFromZero: "Cuba semula dari /u/0/",
            dismiss: "Tutup",
            menuOpen: "Buka Tetapan Power Suite",
            menuApply: "Guna Pratetap Aktif Sekarang",
            menuNextPreset: "Tukar ke Pratetap Seterusnya (Alt+Shift+P)",
            menuScan: "Imbas Semua Thinking Level Model (AI Studio)"
        },
        vi: {
            dir: "ltr",
            langLabel: "Ngôn ngữ",
            subtitleAi: "Preset AI Studio · Thinking Level · Chuyển tài khoản",
            subtitleGemini: "Preset Gemini · Chat/Task · Công cụ · Chuyển tài khoản",
            launcherPaused: "Mặc định đang tạm dừng",
            launcherTooltip: "Mở cài đặt Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Preset tiếp theo (Alt+Shift+P)",
            captureTooltip: "Lưu cài đặt trang hiện tại thành Preset",
            presetSwitchTooltip: (n, name) => `Chuyển sang ${name} (Alt+Shift+${n})`,
            secPresets: "Preset",
            activePresetLabel: "Preset đang dùng",
            presetNameLabel: "Tên Preset",
            presetDefaultBadge: "Mặc định",
            newPresetBtn: "+ Preset mới",
            saveFromPageBtn: "Lưu UI trang → Preset",
            saveAsNewFromPageBtn: "+ Lưu UI trang thành mới",
            updateActiveFromPageBtn: "Cập nhật Preset đang dùng",
            nextPresetBtn: "Tiếp ↻",
            deletePresetBtn: "Xóa",
            presetShortcutsHint: "Phím tắt: Alt+Shift+1..3 (chuyển nhanh) · Alt+Shift+P (tiếp)",
            secDefaults: "Mặc định AI Studio",
            secGeminiDefaults: "Mặc định Gemini Web",
            enableDefaultsTitle: "Tự động áp dụng Preset đang dùng (AI Studio)",
            enableDefaultsDesc: "Áp dụng preset đang dùng (mô hình, Thinking Level & Grounding) khi tải lại và tạo đoạn chat mới.",
            enableGeminiTitle: "Tự động áp dụng Preset đang dùng (Gemini)",
            enableGeminiDesc: "Áp dụng chế độ Chat/Task, mô hình, Thinking Level và công cụ cho đoạn chat Gemini mới.",
            defaultModelLabel: "Mô hình",
            searchPlaceholder: "Tìm mô hình theo tên hoặc slug...",
            refreshList: "Làm mới danh sách",
            loading: "Đang tải...",
            noModelsOnPage: "Không tìm thấy mô hình phù hợp. Nhấp \"Làm mới danh sách\" để đọc từ AI Studio.",
            openAiStudioForModels: "Mở aistudio.google.com để tải danh sách mô hình.",
            thinkingLabel: "Thinking Level",
            scanAll: "Quét tất cả mô hình",
            detectingLevels: "Đang dò các mức cho mô hình này…",
            levelsSavedSuffix: "(đã lưu — chọn hoặc Quét tất cả)",
            levelsUnknown: "Chưa rõ (chọn trên AI Studio hoặc Quét tất cả)",
            stickyTitle: "Ghi nhớ lựa chọn cuối (Sticky Sync)",
            stickyDesc: "Khi bạn tự thay đổi mô hình hoặc Thinking Level, tự động cập nhật preset đang dùng.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Chọn Bật, Tắt hoặc giữ mặc định AI Studio cho Grounding with Google Search.",
            groundingDefault: "Mặc định",
            groundingOn: "Bật",
            groundingOff: "Tắt",
            geminiModeLabel: "Chế độ khởi đầu (Chat mới)",
            geminiChatDefaultTitle: "Mặc định Chat",
            geminiTaskDefaultTitle: "Mặc định Task",
            geminiToolLabel: "Công cụ menu + (Chế độ Chat)",
            geminiToolNone: "Không có",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Khi tự chuyển sang Task",
            geminiChatSwitchLabel: "Khi tự chuyển sang Chat",
            geminiKeepCurrent: "Giữ nguyên hiện tại",
            geminiSwitchToTaskDefault: "Chuyển sang mặc định Task",
            geminiSwitchToChatDefault: "Chuyển sang mặc định Chat",
            fallbackModelsLabel: "Thứ tự dự phòng (nếu bị giới hạn)",
            addFallbackOption: "+ Thêm mô hình dự phòng…",
            restrictedTag: "Bị giới hạn",
            scopeLabel: "Áp dụng thay đổi cho",
            scopeTierBtn: "Chỉ bậc này",
            scopeGlobalBtn: "Tất cả tài khoản",
            scopeTierDesc: (n) => `Chỉ lưu cho các tài khoản có ${n} mô hình đã mở khóa này`,
            scopeGlobalDesc: "Cập nhật mặc định chung trên tất cả tài khoản khả dụng",
            tierOverrideBadge: "Ghi đè theo bậc đang bật",
            resetTierOverride: "Dùng chung",
            toastModelRestrictedKeep: (name) => `${name} bị giới hạn trên tài khoản này — giữ mô hình hiện tại.`,
            toastModelFallback: (wanted, used) => `${wanted} bị giới hạn — dùng dự phòng: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} bị giới hạn hoặc không khả dụng trên tài khoản này.`,
            toastTierOverrideReset: "Đã xóa ghi đè bậc; quay về dùng preset chung.",
            showLauncherTitle: "Hiện thanh cài đặt nhanh nổi",
            showLauncherDesc: "Hiện thanh ở góc dưới bên phải cùng các nút preset (luôn mở được bằng Alt+Shift+S hoặc menu Tampermonkey).",
            secSwitcher: "Trình chuyển tài khoản Google",
            enableSwitcherTitle: "Tự động chuyển tài khoản với liên kết bị hạn chế",
            enableSwitcherDesc: "Tự động thử tất cả tài khoản Google đã đăng nhập (/u/0/, /u/1/, …) khi không có quyền truy cập và lưu tài khoản mở được.",
            cachedMappingsHint: "Ánh xạ đã lưu prompt → tài khoản",
            clearCache: "Xóa bộ nhớ đệm tài khoản",
            footerHint: "Tự động lưu · Alt+Shift+S",
            applyNow: "Áp dụng ngay",
            done: "Xong",
            closeSettingsAria: "Đóng cài đặt",
            closeNoticeAria: "Đóng thông báo",
            toastModelsLoaded: (n) => `Đã tải ${n} mô hình.`,
            toastModelsFailed: "Không thể đọc danh sách mô hình trên trang này.",
            toastScanDone: (n) => `Đã quét ${n} mô hình và lưu Thinking Levels.`,
            toastCacheCleared: "Đã xóa bộ nhớ đệm liên kết tài khoản.",
            toastModelUpdated: (name) => `Đã cập nhật mô hình preset: ${name}`,
            toastThinkingUpdated: (lvl) => `Đã cập nhật Thinking Level preset: ${lvl}`,
            toastSwitchedAccount: (idx) => `Đã chuyển sang tài khoản Google /u/${idx}/`,
            toastOpenChatFirst: "Hãy mở một đoạn chat AI Studio trước để quét mô hình.",
            toastPresetCreated: (name) => `Đã tạo ${name}`,
            toastPresetUpdatedFromPage: (name) => `Đã cập nhật ${name} từ trang hiện tại`,
            toastPresetCaptureFailed: "Không thể đọc mô hình đang dùng từ trang.",
            toastPresetDeleted: "Đã xóa preset.",
            scanPreparing: "Đang chuẩn bị quét mô hình…",
            scanReading: "Đang đọc danh mục mô hình…",
            scanStep: (i, total, name) => `Đang quét (${i}/${total}): ${name}`,
            scanRestoring: "Đang khôi phục mô hình ban đầu…",
            cancel: "Hủy",
            deniedTitle: "Bị từ chối truy cập trên mọi tài khoản",
            deniedSubtitle: (tried) => `Đã thử: ${tried}`,
            deniedBody: "Power Suite đã kiểm tra mọi tài khoản Google đã đăng nhập trên hồ sơ trình duyệt này và không tài khoản nào mở được liên kết này.",
            deniedReason1Title: "Chưa đăng nhập: ",
            deniedReason1Body: "Tài khoản Google sở hữu hoặc có quyền truy cập mục này chưa đăng nhập trên hồ sơ này.",
            deniedReason2Title: "Đã xóa hoặc hủy chia sẻ: ",
            deniedReason2Body: "Prompt hoặc cuộc trò chuyện đã bị xóa, hoặc quyền chia sẻ đã bị thu hồi.",
            retryFromZero: "Thử lại từ /u/0/",
            dismiss: "Đóng",
            menuOpen: "Mở cài đặt Power Suite",
            menuApply: "Áp dụng Preset đang dùng ngay",
            menuNextPreset: "Chuyển sang Preset tiếp theo (Alt+Shift+P)",
            menuScan: "Quét Thinking Levels tất cả mô hình (AI Studio)"
        },
        th: {
            dir: "ltr",
            langLabel: "ภาษา",
            subtitleAi: "พรีเซ็ต AI Studio · Thinking Level · ตัวสลับบัญชี",
            subtitleGemini: "พรีเซ็ต Gemini · Chat/Task · เครื่องมือ · ตัวสลับบัญชี",
            launcherPaused: "หยุดค่าเริ่มต้นชั่วคราว",
            launcherTooltip: "เปิดการตั้งค่า Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "พรีเซ็ตถัดไป (Alt+Shift+P)",
            captureTooltip: "บันทึกการตั้งค่าหน้าปัจจุบันเป็นพรีเซ็ต",
            presetSwitchTooltip: (n, name) => `สลับไปยัง ${name} (Alt+Shift+${n})`,
            secPresets: "พรีเซ็ต",
            activePresetLabel: "พรีเซ็ตที่ใช้งานอยู่",
            presetNameLabel: "ชื่อพรีเซ็ต",
            presetDefaultBadge: "ค่าเริ่มต้น",
            newPresetBtn: "+ พรีเซ็ตใหม่",
            saveFromPageBtn: "บันทึก UI หน้า → พรีเซ็ต",
            saveAsNewFromPageBtn: "+ บันทึก UI เป็นอันใหม่",
            updateActiveFromPageBtn: "อัปเดตพรีเซ็ตที่ใช้งาน",
            nextPresetBtn: "ถัดไป ↻",
            deletePresetBtn: "ลบ",
            presetShortcutsHint: "ทางลัด: Alt+Shift+1..3 (เลือกตรง) · Alt+Shift+P (ถัดไป)",
            secDefaults: "ค่าเริ่มต้น AI Studio",
            secGeminiDefaults: "ค่าเริ่มต้น Gemini Web",
            enableDefaultsTitle: "ใช้พรีเซ็ตที่ใช้งานอัตโนมัติ (AI Studio)",
            enableDefaultsDesc: "บังคับใช้พรีเซ็ตที่ใช้งาน (โมเดล, Thinking Level และ Grounding) เมื่อรีเฟรชและแชทใหม่",
            enableGeminiTitle: "ใช้พรีเซ็ตที่ใช้งานอัตโนมัติ (Gemini)",
            enableGeminiDesc: "ใช้โหมด Chat/Task, โมเดล, Thinking Level และเครื่องมือในแชท Gemini ใหม่",
            defaultModelLabel: "โมเดล",
            searchPlaceholder: "ค้นหาโมเดลด้วยชื่อหรือ slug...",
            refreshList: "รีเฟรชรายการ",
            loading: "กำลังโหลด...",
            noModelsOnPage: "ไม่พบโมเดลที่ตรงกัน คลิก \"รีเฟรชรายการ\" เพื่อดึงข้อมูลจาก AI Studio",
            openAiStudioForModels: "เปิด aistudio.google.com เพื่อโหลดรายการโมเดล",
            thinkingLabel: "Thinking Level",
            scanAll: "สแกนโมเดลทั้งหมด",
            detectingLevels: "กำลังตรวจหาระดับของโมเดลนี้…",
            levelsSavedSuffix: "(บันทึกแล้ว — เลือกหรือสแกนทั้งหมด)",
            levelsUnknown: "ไม่ทราบ (เลือกใน AI Studio หรือสแกนทั้งหมด)",
            stickyTitle: "จำตัวเลือกล่าสุด (Sticky Sync)",
            stickyDesc: "เมื่อคุณเปลี่ยนโมเดลหรือ Thinking Level ด้วยตนเอง ระบบจะอัปเดตพรีเซ็ตที่ใช้งานอัตโนมัติ",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "ควบคุมให้ Grounding with Google Search เปิด ปิด หรือใช้ค่าเริ่มต้นของ AI Studio",
            groundingDefault: "ค่าเริ่มต้น",
            groundingOn: "เปิด",
            groundingOff: "ปิด",
            geminiModeLabel: "โหมดเริ่มต้น (แชทใหม่)",
            geminiChatDefaultTitle: "ค่าเริ่มต้น Chat",
            geminiTaskDefaultTitle: "ค่าเริ่มต้น Task",
            geminiToolLabel: "เครื่องมือเมนู + (โหมด Chat)",
            geminiToolNone: "ไม่มี",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "เมื่อสลับเป็น Task ด้วยตนเอง",
            geminiChatSwitchLabel: "เมื่อสลับเป็น Chat ด้วยตนเอง",
            geminiKeepCurrent: "คงค่าปัจจุบันไว้",
            geminiSwitchToTaskDefault: "สลับเป็นค่าเริ่มต้น Task",
            geminiSwitchToChatDefault: "สลับเป็นค่าเริ่มต้น Chat",
            fallbackModelsLabel: "ลำดับสำรอง (หากถูกจำกัด)",
            addFallbackOption: "+ เพิ่มโมเดลสำรอง…",
            restrictedTag: "จำกัดสิทธิ์",
            scopeLabel: "ใช้การแก้ไขกับ",
            scopeTierBtn: "เฉพาะระดับนี้",
            scopeGlobalBtn: "ทุกบัญชี",
            scopeTierDesc: (n) => `บันทึกเฉพาะบัญชีที่มีโมเดลที่ปลดล็อก ${n} รายการนี้`,
            scopeGlobalDesc: "อัปเดตค่าเริ่มต้นส่วนกลางในทุกบัญชีที่ใช้ได้",
            tierOverrideBadge: "เปิดใช้การกำหนดเฉพาะระดับ",
            resetTierOverride: "ใช้ส่วนกลาง",
            toastModelRestrictedKeep: (name) => `${name} ถูกจำกัดในบัญชีนี้ — คงโมเดลปัจจุบันไว้`,
            toastModelFallback: (wanted, used) => `${wanted} ถูกจำกัด — ใช้โมเดลสำรอง: ${used}`,
            toastOptionRestricted: (opt) => `${opt} ถูกจำกัดหรือไม่พร้อมใช้งานในบัญชีนี้`,
            toastTierOverrideReset: "ล้างการกำหนดเฉพาะระดับแล้ว ใช้พรีเซ็ตส่วนกลาง",
            showLauncherTitle: "แสดงแถบตั้งค่าด่วนแบบลอย",
            showLauncherDesc: "แสดงแถบมุมขวาล่างและปุ่มพรีเซ็ตด่วน (เปิดได้เสมอผ่าน Alt+Shift+S หรือเมนู Tampermonkey)",
            secSwitcher: "ตัวสลับบัญชี Google",
            enableSwitcherTitle: "สลับบัญชีอัตโนมัติสำหรับลิงก์ที่ถูกจำกัด",
            enableSwitcherDesc: "ลองทุกบัญชี Google ที่ลงชื่อเข้าใช้ (/u/0/, /u/1/, …) อัตโนมัติเมื่อไม่มีสิทธิ์เข้าถึงและจำบัญชีที่ใช้ได้",
            cachedMappingsHint: "การจับคู่ที่แคชไว้ พรอมต์ → บัญชี",
            clearCache: "ล้างแคชบัญชี",
            footerHint: "บันทึกอัตโนมัติ · Alt+Shift+S",
            applyNow: "ใช้ตอนนี้",
            done: "เสร็จสิ้น",
            closeSettingsAria: "ปิดการตั้งค่า",
            closeNoticeAria: "ปิดการแจ้งเตือน",
            toastModelsLoaded: (n) => `โหลด ${n} โมเดลแล้ว`,
            toastModelsFailed: "ไม่สามารถอ่านรายการโมเดลในหน้านี้ได้",
            toastScanDone: (n) => `สแกน ${n} โมเดลและบันทึก Thinking Levels แล้ว`,
            toastCacheCleared: "ล้างแคชลิงก์บัญชีแล้ว",
            toastModelUpdated: (name) => `อัปเดตโมเดลพรีเซ็ตแล้ว: ${name}`,
            toastThinkingUpdated: (lvl) => `อัปเดต Thinking Level พรีเซ็ตแล้ว: ${lvl}`,
            toastSwitchedAccount: (idx) => `สลับไปยังบัญชี Google /u/${idx}/ แล้ว`,
            toastOpenChatFirst: "เปิดหน้าต่างแชท AI Studio ก่อนเพื่อสแกนโมเดล",
            toastPresetCreated: (name) => `สร้าง ${name} แล้ว`,
            toastPresetUpdatedFromPage: (name) => `อัปเดต ${name} จากหน้าปัจจุบันแล้ว`,
            toastPresetCaptureFailed: "ไม่สามารถอ่านโมเดลที่ใช้งานจากหน้าได้",
            toastPresetDeleted: "ลบพรีเซ็ตแล้ว",
            scanPreparing: "กำลังเตรียมการสแกนโมเดล…",
            scanReading: "กำลังอ่านแคตตาล็อกโมเดล…",
            scanStep: (i, total, name) => `กำลังสแกน (${i}/${total}): ${name}`,
            scanRestoring: "กำลังคืนค่าโมเดลเดิม…",
            cancel: "ยกเลิก",
            deniedTitle: "ถูกปฏิเสธการเข้าถึงในทุกบัญชี",
            deniedSubtitle: (tried) => `ลองแล้ว: ${tried}`,
            deniedBody: "Power Suite ตรวจสอบทุกบัญชี Google ที่ลงชื่อเข้าใช้ในโปรไฟล์เบราว์เซอร์นี้แล้ว และไม่มีบัญชีใดเปิดลิงก์นี้ได้",
            deniedReason1Title: "ไม่ได้ลงชื่อเข้าใช้: ",
            deniedReason1Body: "บัญชี Google ที่เป็นเจ้าของหรือมีสิทธิ์เข้าถึงรายการนี้ไม่ได้ลงชื่อเข้าใช้ในโปรไฟล์นี้",
            deniedReason2Title: "ถูกลบหรือเลิกแชร์: ",
            deniedReason2Body: "พรอมต์หรือการสนทนาถูกลบ หรือสิทธิ์การแชร์ถูกเพิกถอนแล้ว",
            retryFromZero: "ลองใหม่จาก /u/0/",
            dismiss: "ปิด",
            menuOpen: "เปิดการตั้งค่า Power Suite",
            menuApply: "ใช้พรีเซ็ตที่ใช้งานตอนนี้",
            menuNextPreset: "สลับไปยังพรีเซ็ตถัดไป (Alt+Shift+P)",
            menuScan: "สแกน Thinking Levels ของทุกโมเดล (AI Studio)"
        },
        fil: {
            dir: "ltr",
            langLabel: "Wika",
            subtitleAi: "Mga Preset ng AI Studio · Thinking Level · Tagapagpalit ng Account",
            subtitleGemini: "Mga Preset ng Gemini · Chat/Task · Mga Tool · Tagapagpalit ng Account",
            launcherPaused: "Naka-pause ang mga default",
            launcherTooltip: "Buksan ang Mga Setting ng Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Susunod na Preset (Alt+Shift+P)",
            captureTooltip: "I-save ang kasalukuyang setting ng page bilang Preset",
            presetSwitchTooltip: (n, name) => `Lumipat sa ${name} (Alt+Shift+${n})`,
            secPresets: "Mga Preset",
            activePresetLabel: "Aktibong Preset",
            presetNameLabel: "Pangalan ng Preset",
            presetDefaultBadge: "Default",
            newPresetBtn: "+ Bagong Preset",
            saveFromPageBtn: "I-save ang UI ng Page → Preset",
            saveAsNewFromPageBtn: "+ I-save ang UI bilang Bago",
            updateActiveFromPageBtn: "I-update ang Aktibong Preset",
            nextPresetBtn: "Susunod ↻",
            deletePresetBtn: "Tanggalin",
            presetShortcutsHint: "Mga Shortcut: Alt+Shift+1..3 (direkta) · Alt+Shift+P (susunod)",
            secDefaults: "Mga Default ng AI Studio",
            secGeminiDefaults: "Mga Default ng Gemini Web",
            enableDefaultsTitle: "Awtomatikong ilapat ang Aktibong Preset (AI Studio)",
            enableDefaultsDesc: "Ipinapatupad ang aktibong preset (modelo, Thinking Level at Grounding) sa pag-refresh at mga bagong chat.",
            enableGeminiTitle: "Awtomatikong ilapat ang Aktibong Preset (Gemini)",
            enableGeminiDesc: "Ipinapatupad ang Chat/Task mode, modelo, Thinking Level, at mga tool sa mga bagong Gemini chat.",
            defaultModelLabel: "Modelo",
            searchPlaceholder: "Maghanap ng modelo ayon sa pangalan o slug...",
            refreshList: "I-refresh ang Listahan",
            loading: "Naglo-load...",
            noModelsOnPage: "Walang nahanap na modelo. I-click ang \"I-refresh ang Listahan\" para basahin ang AI Studio.",
            openAiStudioForModels: "Buksan ang aistudio.google.com para ma-load ang listahan ng modelo.",
            thinkingLabel: "Thinking Level",
            scanAll: "I-scan Lahat ng Modelo",
            detectingLevels: "Tinutukoy ang mga antas para sa modelong ito…",
            levelsSavedSuffix: "(na-save — pumili o I-scan Lahat)",
            levelsUnknown: "Hindi alam (pumili sa AI Studio o I-scan Lahat)",
            stickyTitle: "Tandaan ang Huling Pinili (Sticky Sync)",
            stickyDesc: "Kapag manu-mano mong binago ang modelo o Thinking Level, awtomatikong maa-update ang aktibong preset.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Kontrolin kung Naka-on, Naka-off, o default ng AI Studio ang Grounding with Google Search.",
            groundingDefault: "Default",
            groundingOn: "Naka-on",
            groundingOff: "Naka-off",
            geminiModeLabel: "Startup Mode (Mga Bagong Chat)",
            geminiChatDefaultTitle: "Default ng Chat",
            geminiTaskDefaultTitle: "Default ng Task",
            geminiToolLabel: "+ Tool sa Menu (Chat Mode)",
            geminiToolNone: "Wala",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Kapag manu-manong lumipat sa Task",
            geminiChatSwitchLabel: "Kapag manu-manong lumipat sa Chat",
            geminiKeepCurrent: "Panatilihin ang kasalukuyan",
            geminiSwitchToTaskDefault: "Lumipat sa default ng Task",
            geminiSwitchToChatDefault: "Lumipat sa default ng Chat",
            fallbackModelsLabel: "Pagkakasunod ng fallback (kung pinaghihigpitan)",
            addFallbackOption: "+ Magdagdag ng fallback na modelo…",
            restrictedTag: "Pinaghihigpitan",
            scopeLabel: "Ilapat ang mga pagbabago sa",
            scopeTierBtn: "Tier na ito lang",
            scopeGlobalBtn: "Lahat ng account",
            scopeTierDesc: (n) => `Nagse-save lang para sa mga account na may ganitong ${n} naka-unlock na modelo`,
            scopeGlobalDesc: "Ina-update ang global default sa lahat ng available na account",
            tierOverrideBadge: "Aktibo ang tier override",
            resetTierOverride: "Gamitin ang global",
            toastModelRestrictedKeep: (name) => `Pinaghihigpitan ang ${name} sa account na ito — pinapanatili ang kasalukuyang modelo.`,
            toastModelFallback: (wanted, used) => `Pinaghihigpitan ang ${wanted} — gumagamit ng fallback: ${used}.`,
            toastOptionRestricted: (opt) => `Pinaghihigpitan o hindi available ang ${opt} sa account na ito.`,
            toastTierOverrideReset: "Na-clear ang tier override; ginagamit ang global preset.",
            showLauncherTitle: "Ipakita ang Lumulutang na Quick-Settings Pill",
            showLauncherDesc: "Ipinapakita ang pill sa ibabang-kanan at mabilisang preset button (laging bukas sa Alt+Shift+S o menu ng Tampermonkey).",
            secSwitcher: "Tagapagpalit ng Google Account",
            enableSwitcherTitle: "Awtomatikong magpalit sa mga pinaghihigpitang link",
            enableSwitcherDesc: "Awtomatikong sinusubukan ang lahat ng naka-sign in na Google account (/u/0/, /u/1/, …) kapag walang access at sine-save ang gumaganang account.",
            cachedMappingsHint: "Naka-cache na ugnayan ng prompt → account",
            clearCache: "I-clear ang Cache ng Account",
            footerHint: "Awtomatikong na-save · Alt+Shift+S",
            applyNow: "Ilapat Ngayon",
            done: "Tapos na",
            closeSettingsAria: "Isara ang mga setting",
            closeNoticeAria: "Isara ang abiso",
            toastModelsLoaded: (n) => `Na-load ang ${n} modelo.`,
            toastModelsFailed: "Hindi mabasa ang listahan ng modelo sa page na ito.",
            toastScanDone: (n) => `Na-scan ang ${n} modelo at na-save ang mga Thinking Level.`,
            toastCacheCleared: "Na-clear ang cache ng link ng account.",
            toastModelUpdated: (name) => `Na-update ang modelo ng preset: ${name}`,
            toastThinkingUpdated: (lvl) => `Na-update ang Thinking Level ng preset: ${lvl}`,
            toastSwitchedAccount: (idx) => `Lumipat sa Google account /u/${idx}/`,
            toastOpenChatFirst: "Magbukas muna ng AI Studio chat view para ma-scan ang mga modelo.",
            toastPresetCreated: (name) => `Nagawa ang ${name}`,
            toastPresetUpdatedFromPage: (name) => `Na-update ang ${name} mula sa kasalukuyang page`,
            toastPresetCaptureFailed: "Hindi mabasa ang aktibong modelo mula sa page.",
            toastPresetDeleted: "Tinanggal ang preset.",
            scanPreparing: "Inihahanda ang pag-scan ng modelo…",
            scanReading: "Binabasa ang katalogo ng modelo…",
            scanStep: (i, total, name) => `Ini-scan (${i}/${total}): ${name}`,
            scanRestoring: "Ibinabalik ang orihinal na modelo…",
            cancel: "Kanselahin",
            deniedTitle: "Tinanggihan ang Access sa Lahat ng Account",
            deniedSubtitle: (tried) => `Sinubukan: ${tried}`,
            deniedBody: "Sinuri ng Power Suite ang bawat naka-sign in na Google account sa browser profile na ito, at walang nakapagbukas ng link na ito.",
            deniedReason1Title: "Hindi naka-sign in: ",
            deniedReason1Body: "Hindi naka-sign in sa profile na ito ang Google account na nagmamay-ari o may access sa item na ito.",
            deniedReason2Title: "Tinanggal o hindi naka-share: ",
            deniedReason2Body: "Tinanggal ang prompt o usapan, o binawi ang mga pahintulot sa pagbabahagi.",
            retryFromZero: "Subukan muli mula /u/0/",
            dismiss: "Isara",
            menuOpen: "Buksan ang Mga Setting ng Power Suite",
            menuApply: "Ilapat ang Aktibong Preset Ngayon",
            menuNextPreset: "Lumipat sa Susunod na Preset (Alt+Shift+P)",
            menuScan: "I-scan Lahat ng Thinking Level ng Modelo (AI Studio)"
        },
        bg: {
            dir: "ltr",
            langLabel: "Език",
            subtitleAi: "Пресети за AI Studio · Thinking Level · Превключвател на акаунти",
            subtitleGemini: "Пресети за Gemini · Chat/Task · Инструменти · Превключвател на акаунти",
            launcherPaused: "Настройките са на пауза",
            launcherTooltip: "Отваряне на настройките на Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Следващ пресет (Alt+Shift+P)",
            captureTooltip: "Запазване на текущите настройки на страницата като пресет",
            presetSwitchTooltip: (n, name) => `Превключване към ${name} (Alt+Shift+${n})`,
            secPresets: "Пресети",
            activePresetLabel: "Активен пресет",
            presetNameLabel: "Име на пресета",
            presetDefaultBadge: "По подразбиране",
            newPresetBtn: "+ Нов пресет",
            saveFromPageBtn: "Запази UI на страницата → Пресет",
            saveAsNewFromPageBtn: "+ Запази UI като нов",
            updateActiveFromPageBtn: "Обнови активния пресет",
            nextPresetBtn: "Следващ ↻",
            deletePresetBtn: "Изтрий",
            presetShortcutsHint: "Клавишни комбинации: Alt+Shift+1..3 (директно) · Alt+Shift+P (следващ)",
            secDefaults: "Настройки за AI Studio",
            secGeminiDefaults: "Настройки за Gemini Web",
            enableDefaultsTitle: "Автоматично прилагане на активния пресет (AI Studio)",
            enableDefaultsDesc: "Прилага активния пресет (модел, Thinking Level и Grounding) при презареждане и нови чатове.",
            enableGeminiTitle: "Автоматично прилагане на активния пресет (Gemini)",
            enableGeminiDesc: "Прилага режим Chat/Task, модел, Thinking Level и инструменти в нови чатове на Gemini.",
            defaultModelLabel: "Модел",
            searchPlaceholder: "Търсене на модели по име или slug...",
            refreshList: "Обнови списъка",
            loading: "Зареждане...",
            noModelsOnPage: "Няма намерени модели. Натиснете „Обнови списъка“, за да прочетете AI Studio.",
            openAiStudioForModels: "Отворете aistudio.google.com, за да заредите списъка с модели.",
            thinkingLabel: "Thinking Level",
            scanAll: "Сканирай всички модели",
            detectingLevels: "Откриване на нивата за този модел…",
            levelsSavedSuffix: "(запазено — изберете или Сканирай всички)",
            levelsUnknown: "Неизвестно (изберете в AI Studio или Сканирай всички)",
            stickyTitle: "Запомняне на последния избор (Sticky Sync)",
            stickyDesc: "При ръчна промяна на модела или Thinking Level активният пресет се обновява автоматично.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Определя дали Grounding with Google Search да е Включено, Изключено или по подразбиране за AI Studio.",
            groundingDefault: "По подразбиране",
            groundingOn: "Вкл.",
            groundingOff: "Изкл.",
            geminiModeLabel: "Начален режим (нови чатове)",
            geminiChatDefaultTitle: "По подразбиране за Chat",
            geminiTaskDefaultTitle: "По подразбиране за Task",
            geminiToolLabel: "Инструмент от меню + (режим Chat)",
            geminiToolNone: "Няма",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "При ръчно превключване към Task",
            geminiChatSwitchLabel: "При ръчно превключване към Chat",
            geminiKeepCurrent: "Запази текущото",
            geminiSwitchToTaskDefault: "Превключи към настройки за Task",
            geminiSwitchToChatDefault: "Превключи към настройки за Chat",
            fallbackModelsLabel: "Резервен ред (ако е ограничен)",
            addFallbackOption: "+ Добави резервен модел…",
            restrictedTag: "Ограничен",
            scopeLabel: "Приложи промените за",
            scopeTierBtn: "Само това ниво",
            scopeGlobalBtn: "Всички акаунти",
            scopeTierDesc: (n) => `Запазва само за акаунти с тези ${n} отключени модела`,
            scopeGlobalDesc: "Обновява глобалната настройка за всички налични акаунти",
            tierOverrideBadge: "Активно заместване за ниво",
            resetTierOverride: "Използвай глобално",
            toastModelRestrictedKeep: (name) => `${name} е ограничен в този акаунт — запазва се текущият модел.`,
            toastModelFallback: (wanted, used) => `${wanted} е ограничен — използва се резервен: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} е ограничен или недостъпен в този акаунт.`,
            toastTierOverrideReset: "Заместването за ниво е изчистено; използва се глобалният пресет.",
            showLauncherTitle: "Показване на плаващата лента за бързи настройки",
            showLauncherDesc: "Показва лентата долу вдясно с бутони за пресети (винаги достъпна чрез Alt+Shift+S или менюто на Tampermonkey).",
            secSwitcher: "Превключвател на Google акаунти",
            enableSwitcherTitle: "Автоматично превключване на ограничени връзки",
            enableSwitcherDesc: "Автоматично пробва всички влезли Google акаунти (/u/0/, /u/1/, …) при липса на достъп и кешира работещия акаунт.",
            cachedMappingsHint: "Кеширани връзки промпт → акаунт",
            clearCache: "Изчисти кеша на акаунтите",
            footerHint: "Запазва се автоматично · Alt+Shift+S",
            applyNow: "Приложи сега",
            done: "Готово",
            closeSettingsAria: "Затвори настройките",
            closeNoticeAria: "Затвори известието",
            toastModelsLoaded: (n) => `Заредени са ${n} модела.`,
            toastModelsFailed: "Неуспешно прочитане на списъка с модели от страницата.",
            toastScanDone: (n) => `Сканирани са ${n} модела и нивата Thinking Levels са запазени.`,
            toastCacheCleared: "Кешът на връзките към акаунти е изчистен.",
            toastModelUpdated: (name) => `Моделът на пресета е обновен: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level на пресета е обновен: ${lvl}`,
            toastSwitchedAccount: (idx) => `Превключено към Google акаунт /u/${idx}/`,
            toastOpenChatFirst: "Първо отворете чат в AI Studio, за да сканирате моделите.",
            toastPresetCreated: (name) => `Създаден е ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} е обновен от текущата страница`,
            toastPresetCaptureFailed: "Неуспешно прочитане на активния модел от страницата.",
            toastPresetDeleted: "Пресетът е изтрит.",
            scanPreparing: "Подготовка за сканиране на модели…",
            scanReading: "Четене на каталога с модели…",
            scanStep: (i, total, name) => `Сканиране (${i}/${total}): ${name}`,
            scanRestoring: "Възстановяване на първоначалния модел…",
            cancel: "Отказ",
            deniedTitle: "Достъпът е отказан във всички акаунти",
            deniedSubtitle: (tried) => `Пробвани: ${tried}`,
            deniedBody: "Power Suite провери всички влезли Google акаунти в този профил на браузъра и никой не можа да отвори връзката.",
            deniedReason1Title: "Не сте влезли: ",
            deniedReason1Body: "Google акаунтът, който притежава или има достъп до този елемент, не е влязъл в този профил.",
            deniedReason2Title: "Изтрито или спряно споделяне: ",
            deniedReason2Body: "Промптът или разговорът е изтрит, или правата за споделяне са отнети.",
            retryFromZero: "Опитай отново от /u/0/",
            dismiss: "Затвори",
            menuOpen: "Отвори настройките на Power Suite",
            menuApply: "Приложи активния пресет сега",
            menuNextPreset: "Превключи към следващ пресет (Alt+Shift+P)",
            menuScan: "Сканирай Thinking Levels на всички модели (AI Studio)"
        },
        sr: {
            dir: "ltr",
            langLabel: "Језик",
            subtitleAi: "AI Studio пресети · Thinking Level · Пребацивач налога",
            subtitleGemini: "Gemini пресети · Chat/Task · Алатке · Пребацивач налога",
            launcherPaused: "Подразумевано паузирано",
            launcherTooltip: "Отвори Power Suite подешавања (Alt+Shift+S)",
            nextPresetTooltip: "Следећи пресет (Alt+Shift+P)",
            captureTooltip: "Сачувај тренутна подешавања странице као пресет",
            presetSwitchTooltip: (n, name) => `Пребаци на ${name} (Alt+Shift+${n})`,
            secPresets: "Пресети",
            activePresetLabel: "Активни пресет",
            presetNameLabel: "Назив пресета",
            presetDefaultBadge: "Подразумевано",
            newPresetBtn: "+ Нови пресет",
            saveFromPageBtn: "Сачувај UI странице → Пресет",
            saveAsNewFromPageBtn: "+ Сачувај UI као нови",
            updateActiveFromPageBtn: "Ажурирај активни пресет",
            nextPresetBtn: "Следећи ↻",
            deletePresetBtn: "Обриши",
            presetShortcutsHint: "Пречице: Alt+Shift+1..3 (директно) · Alt+Shift+P (следећи)",
            secDefaults: "AI Studio подразумевано",
            secGeminiDefaults: "Gemini Web подразумевано",
            enableDefaultsTitle: "Аутоматски примени активни пресет (AI Studio)",
            enableDefaultsDesc: "Примењује активни пресет (модел, Thinking Level и Grounding) при освежавању и у новим четовима.",
            enableGeminiTitle: "Аутоматски примени активни пресет (Gemini)",
            enableGeminiDesc: "Примењује Chat/Task режим, модел, Thinking Level и алатке у новим Gemini четовима.",
            defaultModelLabel: "Модел",
            searchPlaceholder: "Претражи моделе по имену или slug-у...",
            refreshList: "Освежи листу",
            loading: "Учитавање...",
            noModelsOnPage: "Нису пронађени модели. Кликните „Освежи листу“ да бисте учитали AI Studio.",
            openAiStudioForModels: "Отворите aistudio.google.com да бисте учитали листу модела.",
            thinkingLabel: "Thinking Level",
            scanAll: "Скенирај све моделе",
            detectingLevels: "Откривање нивоа за овај модел…",
            levelsSavedSuffix: "(сачувано — изаберите или Скенирај све)",
            levelsUnknown: "Непознато (изаберите у AI Studio или Скенирај све)",
            stickyTitle: "Запамти последњи избор (Sticky Sync)",
            stickyDesc: "Када ручно промените модел или Thinking Level, активни пресет се аутоматски ажурира.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Одређује да ли је Grounding with Google Search укључен, искључен или подразумеван у AI Studio.",
            groundingDefault: "Подразумевано",
            groundingOn: "Укључено",
            groundingOff: "Искључено",
            geminiModeLabel: "Почетни режим (нови четови)",
            geminiChatDefaultTitle: "Подразумевано за Chat",
            geminiTaskDefaultTitle: "Подразумевано за Task",
            geminiToolLabel: "+ Алатка менија (режим Chat)",
            geminiToolNone: "Ниједна",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "При ручном преласку на Task",
            geminiChatSwitchLabel: "При ручном преласку на Chat",
            geminiKeepCurrent: "Задржи тренутно",
            geminiSwitchToTaskDefault: "Пребаци на подразумевано за Task",
            geminiSwitchToChatDefault: "Пребаци на подразумевано за Chat",
            fallbackModelsLabel: "Резервни редослед (ако је ограничено)",
            addFallbackOption: "+ Додај резервни модел…",
            restrictedTag: "Ограничено",
            scopeLabel: "Примени измене на",
            scopeTierBtn: "Само овај ниво",
            scopeGlobalBtn: "Сви налози",
            scopeTierDesc: (n) => `Чува само за налоге са ових ${n} откључаних модела`,
            scopeGlobalDesc: "Ажурира глобално подразумевано на свим доступним налозима",
            tierOverrideBadge: "Надјачавање нивоа активно",
            resetTierOverride: "Користи глобално",
            toastModelRestrictedKeep: (name) => `${name} је ограничен на овом налогу — задржан тренутни модел.`,
            toastModelFallback: (wanted, used) => `${wanted} је ограничен — користи се резерва: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} је ограничено или недоступно на овом налогу.`,
            toastTierOverrideReset: "Надјачавање нивоа обрисано; користи се глобални пресет.",
            showLauncherTitle: "Прикажи плутајућу траку за брза подешавања",
            showLauncherDesc: "Приказује траку доле десно са дугмадима пресета (увек доступно преко Alt+Shift+S или Tampermonkey менија).",
            secSwitcher: "Пребацивач Google налога",
            enableSwitcherTitle: "Аутоматски пребаци ограничене линкове",
            enableSwitcherDesc: "Аутоматски испробава све пријављене Google налоге (/u/0/, /u/1/, …) када нема приступа и кешира исправан налог.",
            cachedMappingsHint: "Кеширане везе промпт → налог",
            clearCache: "Обриши кеш налога",
            footerHint: "Аутоматски сачувано · Alt+Shift+S",
            applyNow: "Примени одмах",
            done: "Готово",
            closeSettingsAria: "Затвори подешавања",
            closeNoticeAria: "Затвори обавештење",
            toastModelsLoaded: (n) => `Учитано ${n} модела.`,
            toastModelsFailed: "Није могуће прочитати листу модела на овој страници.",
            toastScanDone: (n) => `Скенирано ${n} модела и сачувани Thinking Levels.`,
            toastCacheCleared: "Кеш линкова налога је обрисан.",
            toastModelUpdated: (name) => `Модел пресета ажуриран: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level пресета ажуриран: ${lvl}`,
            toastSwitchedAccount: (idx) => `Пребачено на Google налог /u/${idx}/`,
            toastOpenChatFirst: "Прво отворите AI Studio чет за скенирање модела.",
            toastPresetCreated: (name) => `Направљен ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} ажуриран са тренутне странице`,
            toastPresetCaptureFailed: "Није могуће прочитати активни модел са странице.",
            toastPresetDeleted: "Пресет обрисан.",
            scanPreparing: "Припрема скенирања модела…",
            scanReading: "Читање каталога модела…",
            scanStep: (i, total, name) => `Скенирање (${i}/${total}): ${name}`,
            scanRestoring: "Враћање првобитног модела…",
            cancel: "Откажи",
            deniedTitle: "Приступ одбијен на свим налозима",
            deniedSubtitle: (tried) => `Испробано: ${tried}`,
            deniedBody: "Power Suite је проверио све пријављене Google налоге у овом профилу прегледача и ниједан није могао да отвори овај линк.",
            deniedReason1Title: "Није пријављен: ",
            deniedReason1Body: "Google налог који поседује или има приступ овој ставци није пријављен у овом профилу.",
            deniedReason2Title: "Обрисано или недељено: ",
            deniedReason2Body: "Промпт или разговор је обрисан, или су дозволе за дељење опозване.",
            retryFromZero: "Покушај поново од /u/0/",
            dismiss: "Затвори",
            menuOpen: "Отвори Power Suite подешавања",
            menuApply: "Примени активни пресет одмах",
            menuNextPreset: "Пређи на следећи пресет (Alt+Shift+P)",
            menuScan: "Скенирај Thinking Levels свих модела (AI Studio)"
        },
        hr: {
            dir: "ltr",
            langLabel: "Jezik",
            subtitleAi: "AI Studio predlošci · Thinking Level · Prebacivač računa",
            subtitleGemini: "Gemini predlošci · Chat/Task · Alati · Prebacivač računa",
            launcherPaused: "Zadano pauzirano",
            launcherTooltip: "Otvori postavke Power Suitea (Alt+Shift+S)",
            nextPresetTooltip: "Sljedeći predložak (Alt+Shift+P)",
            captureTooltip: "Spremi trenutne postavke stranice kao predložak",
            presetSwitchTooltip: (n, name) => `Prebaci na ${name} (Alt+Shift+${n})`,
            secPresets: "Predlošci",
            activePresetLabel: "Aktivni predložak",
            presetNameLabel: "Naziv predloška",
            presetDefaultBadge: "Zadano",
            newPresetBtn: "+ Novi predložak",
            saveFromPageBtn: "Spremi UI stranice → Predložak",
            saveAsNewFromPageBtn: "+ Spremi UI kao novi",
            updateActiveFromPageBtn: "Ažuriraj aktivni predložak",
            nextPresetBtn: "Sljedeći ↻",
            deletePresetBtn: "Obriši",
            presetShortcutsHint: "Prečaci: Alt+Shift+1..3 (izravno) · Alt+Shift+P (sljedeći)",
            secDefaults: "AI Studio zadano",
            secGeminiDefaults: "Gemini Web zadano",
            enableDefaultsTitle: "Automatski primijeni aktivni predložak (AI Studio)",
            enableDefaultsDesc: "Primjenjuje aktivni predložak (model, Thinking Level i Grounding) pri osvježavanju i novim razgovorima.",
            enableGeminiTitle: "Automatski primijeni aktivni predložak (Gemini)",
            enableGeminiDesc: "Primjenjuje način Chat/Task, model, Thinking Level i alate u novim Gemini razgovorima.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Pretraži modele po nazivu ili slugu...",
            refreshList: "Osvježi popis",
            loading: "Učitavanje...",
            noModelsOnPage: "Nema podudarnih modela. Kliknite \"Osvježi popis\" za čitanje AI Studija.",
            openAiStudioForModels: "Otvorite aistudio.google.com za učitavanje popisa modela.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skeniraj sve modele",
            detectingLevels: "Otkrivanje razina za ovaj model…",
            levelsSavedSuffix: "(spremljeno — odaberite ili Skeniraj sve)",
            levelsUnknown: "Nepoznato (odaberite na AI Studiju ili Skeniraj sve)",
            stickyTitle: "Zapamti zadnji odabir (Sticky Sync)",
            stickyDesc: "Kada ručno promijenite model ili Thinking Level, automatski se ažurira aktivni predložak.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Određuje je li Grounding with Google Search Uključen, Isključen ili na zadanom AI Studija.",
            groundingDefault: "Zadano",
            groundingOn: "Uključeno",
            groundingOff: "Isključeno",
            geminiModeLabel: "Početni način (novi razgovori)",
            geminiChatDefaultTitle: "Zadano za Chat",
            geminiTaskDefaultTitle: "Zadano za Task",
            geminiToolLabel: "+ Alat izbornika (Chat način)",
            geminiToolNone: "Nijedan",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Pri ručnom prebacivanju na Task",
            geminiChatSwitchLabel: "Pri ručnom prebacivanju na Chat",
            geminiKeepCurrent: "Zadrži trenutno",
            geminiSwitchToTaskDefault: "Prebaci na zadano za Task",
            geminiSwitchToChatDefault: "Prebaci na zadano za Chat",
            fallbackModelsLabel: "Redoslijed pričuve (ako je ograničeno)",
            addFallbackOption: "+ Dodaj pričuvni model…",
            restrictedTag: "Ograničeno",
            scopeLabel: "Primijeni izmjene na",
            scopeTierBtn: "Samo ova razina",
            scopeGlobalBtn: "Svi računi",
            scopeTierDesc: (n) => `Sprema samo za račune s ovih ${n} otključanih modela`,
            scopeGlobalDesc: "Ažurira globalno zadano na svim dostupnim računima",
            tierOverrideBadge: "Nadjačavanje razine aktivno",
            resetTierOverride: "Koristi globalno",
            toastModelRestrictedKeep: (name) => `${name} je ograničen na ovom računu — zadržan trenutni model.`,
            toastModelFallback: (wanted, used) => `${wanted} je ograničen — koristi se pričuva: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} je ograničeno ili nedostupno na ovom računu.`,
            toastTierOverrideReset: "Nadjačavanje razine očišćeno; koristi se globalni predložak.",
            showLauncherTitle: "Prikaži plutajuću traku brzih postavki",
            showLauncherDesc: "Prikazuje traku dolje desno s gumbima predložaka (uvijek dostupno putem Alt+Shift+S ili izbornika Tampermonkey).",
            secSwitcher: "Prebacivač Google računa",
            enableSwitcherTitle: "Automatski prebaci ograničene poveznice",
            enableSwitcherDesc: "Automatski isprobava sve prijavljene Google račune (/u/0/, /u/1/, …) kad nema pristupa i sprema račun koji radi.",
            cachedMappingsHint: "Predmemorirana mapiranja prompt → račun",
            clearCache: "Očisti predmemoriju računa",
            footerHint: "Automatski spremljeno · Alt+Shift+S",
            applyNow: "Primijeni sada",
            done: "Gotovo",
            closeSettingsAria: "Zatvori postavke",
            closeNoticeAria: "Zatvori obavijest",
            toastModelsLoaded: (n) => `Učitano ${n} modela.`,
            toastModelsFailed: "Nije moguće pročitati popis modela na ovoj stranici.",
            toastScanDone: (n) => `Skenirano ${n} modela i spremljene Thinking Levels razine.`,
            toastCacheCleared: "Predmemorija poveznica računa očišćena.",
            toastModelUpdated: (name) => `Model predloška ažuriran: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level predloška ažuriran: ${lvl}`,
            toastSwitchedAccount: (idx) => `Prebačeno na Google račun /u/${idx}/`,
            toastOpenChatFirst: "Prvo otvorite AI Studio razgovor za skeniranje modela.",
            toastPresetCreated: (name) => `Stvoren ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} ažuriran s trenutne stranice`,
            toastPresetCaptureFailed: "Nije moguće pročitati aktivni model sa stranice.",
            toastPresetDeleted: "Predložak obrisan.",
            scanPreparing: "Priprema skeniranja modela…",
            scanReading: "Čitanje kataloga modela…",
            scanStep: (i, total, name) => `Skeniranje (${i}/${total}): ${name}`,
            scanRestoring: "Vraćanje izvornog modela…",
            cancel: "Odustani",
            deniedTitle: "Pristup odbijen na svim računima",
            deniedSubtitle: (tried) => `Isprobano: ${tried}`,
            deniedBody: "Power Suite je provjerio svaki prijavljeni Google račun u ovom profilu preglednika i nijedan nije mogao otvoriti ovu poveznicu.",
            deniedReason1Title: "Niste prijavljeni: ",
            deniedReason1Body: "Google račun koji posjeduje ili ima pristup ovoj stavci nije prijavljen u ovom profilu.",
            deniedReason2Title: "Obrisano ili nedijeljeno: ",
            deniedReason2Body: "Prompt ili razgovor je obrisan ili su dozvole dijeljenja opozvane.",
            retryFromZero: "Pokušaj ponovo od /u/0/",
            dismiss: "Zatvori",
            menuOpen: "Otvori postavke Power Suitea",
            menuApply: "Primijeni aktivni predložak sada",
            menuNextPreset: "Prebaci na sljedeći predložak (Alt+Shift+P)",
            menuScan: "Skeniraj Thinking Levels svih modela (AI Studio)"
        },
        sk: {
            dir: "ltr",
            langLabel: "Jazyk",
            subtitleAi: "Predvoľby AI Studio · Thinking Level · Prepínač účtov",
            subtitleGemini: "Predvoľby Gemini · Chat/Task · Nástroje · Prepínač účtov",
            launcherPaused: "Predvolené pozastavené",
            launcherTooltip: "Otvoriť nastavenia Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Ďalšia predvoľba (Alt+Shift+P)",
            captureTooltip: "Uložiť aktuálne nastavenia stránky ako predvoľbu",
            presetSwitchTooltip: (n, name) => `Prepnúť na ${name} (Alt+Shift+${n})`,
            secPresets: "Predvoľby",
            activePresetLabel: "Aktívna predvoľba",
            presetNameLabel: "Názov predvoľby",
            presetDefaultBadge: "Predvolená",
            newPresetBtn: "+ Nová predvoľba",
            saveFromPageBtn: "Uložiť UI stránky → Predvoľba",
            saveAsNewFromPageBtn: "+ Uložiť UI ako novú",
            updateActiveFromPageBtn: "Aktualizovať aktívnu predvoľbu",
            nextPresetBtn: "Ďalšia ↻",
            deletePresetBtn: "Odstrániť",
            presetShortcutsHint: "Skratky: Alt+Shift+1..3 (priamo) · Alt+Shift+P (ďalšia)",
            secDefaults: "Predvolené AI Studio",
            secGeminiDefaults: "Predvolené Gemini Web",
            enableDefaultsTitle: "Automaticky použiť aktívnu predvoľbu (AI Studio)",
            enableDefaultsDesc: "Použije aktívnu predvoľbu (model, Thinking Level a Grounding) pri obnovení a v nových chatoch.",
            enableGeminiTitle: "Automaticky použiť aktívnu predvoľbu (Gemini)",
            enableGeminiDesc: "Použije režim Chat/Task, model, Thinking Level a nástroje v nových chatoch Gemini.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Hľadať modely podľa názvu alebo slugu...",
            refreshList: "Obnoviť zoznam",
            loading: "Načítava sa...",
            noModelsOnPage: "Nenašli sa žiadne modely. Kliknite na „Obnoviť zoznam“ na načítanie z AI Studio.",
            openAiStudioForModels: "Otvorte aistudio.google.com pre načítanie zoznamu modelov.",
            thinkingLabel: "Thinking Level",
            scanAll: "Skenovať všetky modely",
            detectingLevels: "Zisťujú sa úrovne pre tento model…",
            levelsSavedSuffix: "(uložené — vyberte alebo Skenovať všetky)",
            levelsUnknown: "Neznáme (vyberte v AI Studio alebo Skenovať všetky)",
            stickyTitle: "Zapamätať posledný výber (Sticky Sync)",
            stickyDesc: "Pri ručnej zmene modelu alebo Thinking Level sa aktívna predvoľba automaticky aktualizuje.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Určuje, či je Grounding with Google Search Zapnuté, Vypnuté alebo predvolené v AI Studio.",
            groundingDefault: "Predvolené",
            groundingOn: "Zapnuté",
            groundingOff: "Vypnuté",
            geminiModeLabel: "Úvodný režim (nové chaty)",
            geminiChatDefaultTitle: "Predvolené Chat",
            geminiTaskDefaultTitle: "Predvolené Task",
            geminiToolLabel: "+ Nástroj ponuky (režim Chat)",
            geminiToolNone: "Žiadny",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Pri ručnom prepnutí na Task",
            geminiChatSwitchLabel: "Pri ručnom prepnutí na Chat",
            geminiKeepCurrent: "Ponechať aktuálne",
            geminiSwitchToTaskDefault: "Prepnúť na predvolené Task",
            geminiSwitchToChatDefault: "Prepnúť na predvolené Chat",
            fallbackModelsLabel: "Záložné poradie (ak je obmedzené)",
            addFallbackOption: "+ Pridať záložný model…",
            restrictedTag: "Obmedzené",
            scopeLabel: "Použiť úpravy na",
            scopeTierBtn: "Iba táto úroveň",
            scopeGlobalBtn: "Všetky účty",
            scopeTierDesc: (n) => `Uloží iba pre účty s týmito ${n} odomknutými modelmi`,
            scopeGlobalDesc: "Aktualizuje globálne predvolené nastavenie na všetkých dostupných účtoch",
            tierOverrideBadge: "Aktívne prepísanie úrovne",
            resetTierOverride: "Použiť globálne",
            toastModelRestrictedKeep: (name) => `${name} je na tomto účte obmedzený — ponechaný aktuálny model.`,
            toastModelFallback: (wanted, used) => `${wanted} je obmedzený — použitý záložný: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} je na tomto účte obmedzené alebo nedostupné.`,
            toastTierOverrideReset: "Prepísanie úrovne vymazané; používa sa globálna predvoľba.",
            showLauncherTitle: "Zobraziť plávajúci panel rýchlych nastavení",
            showLauncherDesc: "Zobrazí panel vpravo dole s tlačidlami predvolieb (vždy dostupné cez Alt+Shift+S alebo ponuku Tampermonkey).",
            secSwitcher: "Prepínač účtov Google",
            enableSwitcherTitle: "Automaticky prepínať obmedzené odkazy",
            enableSwitcherDesc: "Automaticky vyskúša všetky prihlásené účty Google (/u/0/, /u/1/, …) pri chýbajúcom prístupe a uloží funkčný účet.",
            cachedMappingsHint: "Uložené prepojenia prompt → účet",
            clearCache: "Vymazať vyrovnávaciu pamäť účtov",
            footerHint: "Automaticky uložené · Alt+Shift+S",
            applyNow: "Použiť teraz",
            done: "Hotovo",
            closeSettingsAria: "Zavrieť nastavenia",
            closeNoticeAria: "Zavrieť oznámenie",
            toastModelsLoaded: (n) => `Načítaných ${n} modelov.`,
            toastModelsFailed: "Nepodarilo sa prečítať zoznam modelov na tejto stránke.",
            toastScanDone: (n) => `Naskenovaných ${n} modelov a uložené Thinking Levels.`,
            toastCacheCleared: "Vyrovnávacia pamäť odkazov účtov vymazaná.",
            toastModelUpdated: (name) => `Model predvoľby aktualizovaný: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level predvoľby aktualizovaný: ${lvl}`,
            toastSwitchedAccount: (idx) => `Prepnuté na účet Google /u/${idx}/`,
            toastOpenChatFirst: "Najskôr otvorte chat AI Studio na skenovanie modelov.",
            toastPresetCreated: (name) => `Vytvorené ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} aktualizovaná z aktuálnej stránky`,
            toastPresetCaptureFailed: "Nepodarilo sa prečítať aktívny model zo stránky.",
            toastPresetDeleted: "Predvoľba odstránená.",
            scanPreparing: "Príprava skenovania modelov…",
            scanReading: "Čítanie katalógu modelov…",
            scanStep: (i, total, name) => `Skenovanie (${i}/${total}): ${name}`,
            scanRestoring: "Obnovuje sa pôvodný model…",
            cancel: "Zrušiť",
            deniedTitle: "Prístup odmietnutý na všetkých účtoch",
            deniedSubtitle: (tried) => `Vyskúšané: ${tried}`,
            deniedBody: "Power Suite skontroloval všetky prihlásené účty Google v tomto profile prehliadača a žiadny nemohol tento odkaz otvoriť.",
            deniedReason1Title: "Neprihlásený: ",
            deniedReason1Body: "Účet Google, ktorý vlastní alebo má prístup k tejto položke, nie je v tomto profile prihlásený.",
            deniedReason2Title: "Odstránené alebo nezdieľané: ",
            deniedReason2Body: "Prompt alebo konverzácia boli odstránené alebo boli zrušené povolenia na zdieľanie.",
            retryFromZero: "Skúsiť znova od /u/0/",
            dismiss: "Zavrieť",
            menuOpen: "Otvoriť nastavenia Power Suite",
            menuApply: "Použiť aktívnu predvoľbu teraz",
            menuNextPreset: "Prepnúť na ďalšiu predvoľbu (Alt+Shift+P)",
            menuScan: "Skenovať Thinking Levels všetkých modelov (AI Studio)"
        },
        ca: {
            dir: "ltr",
            langLabel: "Idioma",
            subtitleAi: "Predefinicions d’AI Studio · Thinking Level · Canvi de compte",
            subtitleGemini: "Predefinicions de Gemini · Chat/Task · Eines · Canvi de compte",
            launcherPaused: "Valors predeterminats en pausa",
            launcherTooltip: "Obre la configuració de Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Predefinició següent (Alt+Shift+P)",
            captureTooltip: "Desa la configuració actual de la pàgina com a predefinició",
            presetSwitchTooltip: (n, name) => `Canvia a ${name} (Alt+Shift+${n})`,
            secPresets: "Predefinicions",
            activePresetLabel: "Predefinició activa",
            presetNameLabel: "Nom de la predefinició",
            presetDefaultBadge: "Predeterminada",
            newPresetBtn: "+ Nova predefinició",
            saveFromPageBtn: "Desa UI de pàgina → Predefinició",
            saveAsNewFromPageBtn: "+ Desa UI com a nova",
            updateActiveFromPageBtn: "Actualitza la predefinició activa",
            nextPresetBtn: "Següent ↻",
            deletePresetBtn: "Suprimeix",
            presetShortcutsHint: "Dreceres: Alt+Shift+1..3 (salta) · Alt+Shift+P (següent)",
            secDefaults: "Predeterminats d’AI Studio",
            secGeminiDefaults: "Predeterminats de Gemini Web",
            enableDefaultsTitle: "Aplica automàticament la predefinició activa (AI Studio)",
            enableDefaultsDesc: "Aplica la predefinició activa (model, Thinking Level i Grounding) en recarregar i en xats nous.",
            enableGeminiTitle: "Aplica automàticament la predefinició activa (Gemini)",
            enableGeminiDesc: "Aplica el mode Chat/Task, model, Thinking Level i eines en xats nous de Gemini.",
            defaultModelLabel: "Model",
            searchPlaceholder: "Cerca models per nom o slug...",
            refreshList: "Actualitza la llista",
            loading: "S’està carregant...",
            noModelsOnPage: "No s’han trobat models. Fes clic a «Actualitza la llista» per llegir AI Studio.",
            openAiStudioForModels: "Obre aistudio.google.com per carregar la llista de models.",
            thinkingLabel: "Thinking Level",
            scanAll: "Escaneja tots els models",
            detectingLevels: "S’estan detectant els nivells d’aquest model…",
            levelsSavedSuffix: "(desat — selecciona o Escaneja tots)",
            levelsUnknown: "Desconegut (selecciona a AI Studio o Escaneja tots)",
            stickyTitle: "Recorda l’última selecció (Sticky Sync)",
            stickyDesc: "Quan canvies manualment el model o Thinking Level, actualitza automàticament la predefinició activa.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Controla si Grounding with Google Search queda Activat, Desactivat o per defecte d’AI Studio.",
            groundingDefault: "Per defecte",
            groundingOn: "Activat",
            groundingOff: "Desactivat",
            geminiModeLabel: "Mode d’inici (xats nous)",
            geminiChatDefaultTitle: "Predeterminat de Chat",
            geminiTaskDefaultTitle: "Predeterminat de Task",
            geminiToolLabel: "Eina del menú + (mode Chat)",
            geminiToolNone: "Cap",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "En canviar manualment a Task",
            geminiChatSwitchLabel: "En canviar manualment a Chat",
            geminiKeepCurrent: "Mantén l’actual",
            geminiSwitchToTaskDefault: "Canvia al predeterminat de Task",
            geminiSwitchToChatDefault: "Canvia al predeterminat de Chat",
            fallbackModelsLabel: "Ordre de reserva (si està restringit)",
            addFallbackOption: "+ Afegeix un model de reserva…",
            restrictedTag: "Restringit",
            scopeLabel: "Aplica els canvis a",
            scopeTierBtn: "Només aquest nivell",
            scopeGlobalBtn: "Tots els comptes",
            scopeTierDesc: (n) => `Desa només per a comptes amb aquests ${n} models desbloquejats`,
            scopeGlobalDesc: "Actualitza el valor global a tots els comptes disponibles",
            tierOverrideBadge: "Sobreescriptura de nivell activa",
            resetTierOverride: "Usa global",
            toastModelRestrictedKeep: (name) => `${name} està restringit en aquest compte — es manté el model actual.`,
            toastModelFallback: (wanted, used) => `${wanted} està restringit — s’usa la reserva: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} està restringit o no disponible en aquest compte.`,
            toastTierOverrideReset: "Sobreescriptura de nivell netejada; s’usa la predefinició global.",
            showLauncherTitle: "Mostra la barra flotant d’accés ràpid",
            showLauncherDesc: "Mostra la barra inferior dreta amb botons de predefinició (sempre accessible amb Alt+Shift+S o menú Tampermonkey).",
            secSwitcher: "Canviador de comptes de Google",
            enableSwitcherTitle: "Canvia automàticament en enllaços restringits",
            enableSwitcherDesc: "Prova automàticament tots els comptes de Google iniciats (/u/0/, /u/1/, …) quan manca accés i desa el compte que funciona.",
            cachedMappingsHint: "Associacions en memòria cau prompt → compte",
            clearCache: "Buida la memòria cau de comptes",
            footerHint: "Desat automàticament · Alt+Shift+S",
            applyNow: "Aplica ara",
            done: "Fet",
            closeSettingsAria: "Tanca la configuració",
            closeNoticeAria: "Tanca l’avís",
            toastModelsLoaded: (n) => `S’han carregat ${n} models.`,
            toastModelsFailed: "No s’ha pogut llegir la llista de models en aquesta pàgina.",
            toastScanDone: (n) => `S’han escanejat ${n} models i desat els Thinking Levels.`,
            toastCacheCleared: "S’ha buidat la memòria cau d’enllaços de comptes.",
            toastModelUpdated: (name) => `Model de la predefinició actualitzat: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level de la predefinició actualitzat: ${lvl}`,
            toastSwitchedAccount: (idx) => `Canviat al compte de Google /u/${idx}/`,
            toastOpenChatFirst: "Obre primer un xat d’AI Studio per escanejar models.",
            toastPresetCreated: (name) => `Creat ${name}`,
            toastPresetUpdatedFromPage: (name) => `${name} actualitzada des de la pàgina actual`,
            toastPresetCaptureFailed: "No s’ha pogut llegir el model actiu de la pàgina.",
            toastPresetDeleted: "Predefinició suprimida.",
            scanPreparing: "S’està preparant l’escaneig de models…",
            scanReading: "S’està llegint el catàleg de models…",
            scanStep: (i, total, name) => `Escanejant (${i}/${total}): ${name}`,
            scanRestoring: "S’està restaurant el model original…",
            cancel: "Cancel·la",
            deniedTitle: "Accés denegat a tots els comptes",
            deniedSubtitle: (tried) => `Provat: ${tried}`,
            deniedBody: "Power Suite ha comprovat tots els comptes de Google iniciats en aquest perfil del navegador i cap ha pogut obrir aquest enllaç.",
            deniedReason1Title: "Sessió no iniciada: ",
            deniedReason1Body: "El compte de Google propietari o amb accés a aquest element no té la sessió iniciada en aquest perfil.",
            deniedReason2Title: "Suprimit o no compartit: ",
            deniedReason2Body: "El prompt o la conversa s’ha suprimit, o s’han revocat els permisos per compartir.",
            retryFromZero: "Torna a provar des de /u/0/",
            dismiss: "Tanca",
            menuOpen: "Obre la configuració de Power Suite",
            menuApply: "Aplica la predefinició activa ara",
            menuNextPreset: "Canvia a la predefinició següent (Alt+Shift+P)",
            menuScan: "Escaneja tots els Thinking Levels (AI Studio)"
        },
        ta: {
            dir: "ltr",
            langLabel: "மொழி",
            subtitleAi: "AI Studio முன்னமைவுகள் · Thinking Level · கணக்கு மாற்றி",
            subtitleGemini: "Gemini முன்னமைவுகள் · Chat/Task · கருவிகள் · கணக்கு மாற்றி",
            launcherPaused: "இயல்புநிலைகள் இடைநிறுத்தப்பட்டன",
            launcherTooltip: "Power Suite அமைப்புகளைத் திற (Alt+Shift+S)",
            nextPresetTooltip: "அடுத்த முன்னமைவு (Alt+Shift+P)",
            captureTooltip: "தற்போதைய பக்க அமைப்புகளை முன்னமைவாகச் சேமி",
            presetSwitchTooltip: (n, name) => `${name}-க்கு மாறு (Alt+Shift+${n})`,
            secPresets: "முன்னமைவுகள்",
            activePresetLabel: "செயலில் உள்ள முன்னமைவு",
            presetNameLabel: "முன்னமைவுப் பெயர்",
            presetDefaultBadge: "இயல்புநிலை",
            newPresetBtn: "+ புதிய முன்னமைவு",
            saveFromPageBtn: "பக்க UI சேமி → முன்னமைவு",
            saveAsNewFromPageBtn: "+ பக்க UI புதியதாகச் சேமி",
            updateActiveFromPageBtn: "செயலில் உள்ள முன்னமைவைப் புதுப்பி",
            nextPresetBtn: "அடுத்தது ↻",
            deletePresetBtn: "நீக்கு",
            presetShortcutsHint: "குறுக்குவழிகள்: Alt+Shift+1..3 (நேரடி) · Alt+Shift+P (அடுத்தது)",
            secDefaults: "AI Studio இயல்புநிலைகள்",
            secGeminiDefaults: "Gemini Web இயல்புநிலைகள்",
            enableDefaultsTitle: "செயலில் உள்ள முன்னமைவைத் தானாகப் பயன்படுத்து (AI Studio)",
            enableDefaultsDesc: "புதுப்பித்தலிலும் புதிய உரையாடல்களிலும் செயலில் உள்ள முன்னமைவை (மாடல், Thinking Level & Grounding) பயன்படுத்துகிறது.",
            enableGeminiTitle: "செயலில் உள்ள முன்னமைவைத் தானாகப் பயன்படுத்து (Gemini)",
            enableGeminiDesc: "புதிய Gemini உரையாடல்களில் Chat/Task முறை, மாடல், Thinking Level மற்றும் கருவிகளைப் பயன்படுத்துகிறது.",
            defaultModelLabel: "மாடல்",
            searchPlaceholder: "பெயர் அல்லது slug மூலம் மாடல்களைத் தேடு...",
            refreshList: "பட்டியலைப் புதுப்பி",
            loading: "ஏற்றுகிறது...",
            noModelsOnPage: "பொருந்தும் மாடல்கள் இல்லை. AI Studio-வைப் படிக்க \"பட்டியலைப் புதுப்பி\" என்பதைக் கிளிக் செய்யவும்.",
            openAiStudioForModels: "மாடல் பட்டியலை ஏற்ற aistudio.google.com-ஐத் திறக்கவும்.",
            thinkingLabel: "Thinking Level",
            scanAll: "அனைத்து மாடல்களையும் ஸ்கேன் செய்",
            detectingLevels: "இந்த மாடலுக்கான நிலைகள் கண்டறியப்படுகின்றன…",
            levelsSavedSuffix: "(சேமிக்கப்பட்டது — தேர்ந்தெடுக்கவும் அல்லது அனைத்தையும் ஸ்கேன் செய்யவும்)",
            levelsUnknown: "தெரியவில்லை (AI Studio-வில் தேர்ந்தெடுக்கவும் அல்லது அனைத்தையும் ஸ்கேன் செய்யவும்)",
            stickyTitle: "கடைசி தேர்வை நினைவில் கொள் (Sticky Sync)",
            stickyDesc: "மாடல் அல்லது Thinking Level-ஐ கைமுறையாக மாற்றும்போது செயலில் உள்ள முன்னமைவைத் தானாகப் புதுப்பிக்கும்.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search இயக்கத்தில், முடக்கத்தில் அல்லது AI Studio இயல்புநிலையில் இருக்க வேண்டுமா எனக் கட்டுப்படுத்தவும்.",
            groundingDefault: "இயல்புநிலை",
            groundingOn: "இயக்கு",
            groundingOff: "முடக்கு",
            geminiModeLabel: "தொடக்க முறை (புதிய உரையாடல்கள்)",
            geminiChatDefaultTitle: "Chat இயல்புநிலை",
            geminiTaskDefaultTitle: "Task இயல்புநிலை",
            geminiToolLabel: "+ மெனு கருவி (Chat முறை)",
            geminiToolNone: "ஏதுமில்லை",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "கைமுறையாக Task-க்கு மாறும்போது",
            geminiChatSwitchLabel: "கைமுறையாக Chat-க்கு மாறும்போது",
            geminiKeepCurrent: "தற்போதையதை வைத்திரு",
            geminiSwitchToTaskDefault: "Task இயல்புநிலைக்கு மாறு",
            geminiSwitchToChatDefault: "Chat இயல்புநிலைக்கு மாறு",
            fallbackModelsLabel: "மாற்று வரிசை (கட்டுப்படுத்தப்பட்டால்)",
            addFallbackOption: "+ மாற்று மாடலைச் சேர்…",
            restrictedTag: "கட்டுப்படுத்தப்பட்டது",
            scopeLabel: "திருத்தங்களைப் பயன்படுத்து",
            scopeTierBtn: "இந்த நிலை மட்டும்",
            scopeGlobalBtn: "அனைத்துக் கணக்குகள்",
            scopeTierDesc: (n) => `இந்த ${n} திறக்கப்பட்ட மாடல்கள் கொண்ட கணக்குகளுக்கு மட்டுமே சேமிக்கும்`,
            scopeGlobalDesc: "கிடைக்கும் அனைத்துக் கணக்குகளிலும் உலகளாவிய இயல்புநிலையைப் புதுப்பிக்கும்",
            tierOverrideBadge: "நிலை மேலெழுதல் செயலில்",
            resetTierOverride: "உலகளாவியதைப் பயன்படுத்து",
            toastModelRestrictedKeep: (name) => `${name} இந்தக் கணக்கில் கட்டுப்படுத்தப்பட்டுள்ளது — தற்போதைய மாடல் தொடர்கிறது.`,
            toastModelFallback: (wanted, used) => `${wanted} கட்டுப்படுத்தப்பட்டுள்ளது — மாற்று பயன்படுத்தப்படுகிறது: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} இந்தக் கணக்கில் கட்டுப்படுத்தப்பட்டுள்ளது அல்லது கிடைக்கவில்லை.`,
            toastTierOverrideReset: "நிலை மேலெழுதல் நீக்கப்பட்டது; உலகளாவிய முன்னமைவு பயன்படுத்தப்படுகிறது.",
            showLauncherTitle: "மிதக்கும் விரைவு அமைப்புப் பட்டையைக் காட்டு",
            showLauncherDesc: "கீழ் வலது மூலையில் விரைவுப் பட்டை + முன்னமைவு பொத்தான்களைக் காட்டும் (Alt+Shift+S அல்லது Tampermonkey மெனு வழியாக எப்போதும் திறக்கலாம்).",
            secSwitcher: "Google கணக்கு மாற்றி",
            enableSwitcherTitle: "கட்டுப்படுத்தப்பட்ட இணைப்புகளில் தானாகக் கணக்கை மாற்று",
            enableSwitcherDesc: "அணுகல் இல்லாதபோது உள்நுழைந்த அனைத்து Google கணக்குகளையும் (/u/0/, /u/1/, …) தானாக முயற்சித்து வேலை செய்யும் கணக்கைச் சேமிக்கும்.",
            cachedMappingsHint: "சேமிக்கப்பட்ட prompt → கணக்கு இணைப்புகள்",
            clearCache: "கணக்கு தற்காலிக நினைவகத்தை அழி",
            footerHint: "தானாகச் சேமிக்கப்பட்டது · Alt+Shift+S",
            applyNow: "இப்போதே பயன்படுத்து",
            done: "முடிந்தது",
            closeSettingsAria: "அமைப்புகளை மூடு",
            closeNoticeAria: "அறிவிப்பை மூடு",
            toastModelsLoaded: (n) => `${n} மாடல்கள் ஏற்றப்பட்டன.`,
            toastModelsFailed: "இந்தப் பக்கத்தில் மாடல் பட்டியலைப் படிக்க முடியவில்லை.",
            toastScanDone: (n) => `${n} மாடல்கள் ஸ்கேன் செய்யப்பட்டு Thinking Levels சேமிக்கப்பட்டன.`,
            toastCacheCleared: "கணக்கு இணைப்பு தற்காலிக நினைவகம் அழிக்கப்பட்டது.",
            toastModelUpdated: (name) => `முன்னமைவு மாடல் புதுப்பிக்கப்பட்டது: ${name}`,
            toastThinkingUpdated: (lvl) => `முன்னமைவு Thinking Level புதுப்பிக்கப்பட்டது: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google கணக்கு /u/${idx}/-க்கு மாற்றப்பட்டது`,
            toastOpenChatFirst: "மாடல்களை ஸ்கேன் செய்ய முதலில் AI Studio உரையாடலைத் திறக்கவும்.",
            toastPresetCreated: (name) => `${name} உருவாக்கப்பட்டது`,
            toastPresetUpdatedFromPage: (name) => `தற்போதைய பக்கத்திலிருந்து ${name} புதுப்பிக்கப்பட்டது`,
            toastPresetCaptureFailed: "பக்கத்திலிருந்து செயலில் உள்ள மாடலைப் படிக்க முடியவில்லை.",
            toastPresetDeleted: "முன்னமைவு நீக்கப்பட்டது.",
            scanPreparing: "மாடல் ஸ்கேன் தயாராகிறது…",
            scanReading: "மாடல் பட்டியலைப் படிக்கிறது…",
            scanStep: (i, total, name) => `ஸ்கேன் செய்கிறது (${i}/${total}): ${name}`,
            scanRestoring: "அசல் மாடலை மீட்டெடுக்கிறது…",
            cancel: "ரத்து செய்",
            deniedTitle: "அனைத்துக் கணக்குகளிலும் அணுகல் மறுக்கப்பட்டது",
            deniedSubtitle: (tried) => `முயற்சித்தது: ${tried}`,
            deniedBody: "இந்த உலாவி சுயவிவரத்தில் உள்நுழைந்த அனைத்து Google கணக்குகளையும் Power Suite சரிபார்த்தது; எதிலும் இந்த இணைப்பைத் திறக்க முடியவில்லை.",
            deniedReason1Title: "உள்நுழையவில்லை: ",
            deniedReason1Body: "இந்த உருப்படிக்கு உரிமையுள்ள அல்லது அணுகல் உள்ள Google கணக்கு இந்தச் சுயவிவரத்தில் உள்நுழையவில்லை.",
            deniedReason2Title: "நீக்கப்பட்டது அல்லது பகிரப்படவில்லை: ",
            deniedReason2Body: "prompt அல்லது உரையாடல் நீக்கப்பட்டது, அல்லது பகிர்வு அனுமதிகள் திரும்பப் பெறப்பட்டன.",
            retryFromZero: "/u/0/ இலிருந்து மீண்டும் முயற்சி செய்",
            dismiss: "மூடு",
            menuOpen: "Power Suite அமைப்புகளைத் திற",
            menuApply: "செயலில் உள்ள முன்னமைவை இப்போதே பயன்படுத்து",
            menuNextPreset: "அடுத்த முன்னமைவுக்கு மாறு (Alt+Shift+P)",
            menuScan: "அனைத்து மாடல் Thinking Levels-ஐ ஸ்கேன் செய் (AI Studio)"
        },
        te: {
            dir: "ltr",
            langLabel: "భాష",
            subtitleAi: "AI Studio ప్రీసెట్‌లు · Thinking Level · ఖాతా మార్పిడి",
            subtitleGemini: "Gemini ప్రీసెట్‌లు · Chat/Task · సాధనాలు · ఖాతా మార్పిడి",
            launcherPaused: "డిఫాల్ట్‌లు నిలిపివేయబడ్డాయి",
            launcherTooltip: "Power Suite సెట్టింగ్‌లను తెరవండి (Alt+Shift+S)",
            nextPresetTooltip: "తదుపరి ప్రీసెట్ (Alt+Shift+P)",
            captureTooltip: "ప్రస్తుత పేజీ సెట్టింగ్‌లను ప్రీసెట్‌గా సేవ్ చేయండి",
            presetSwitchTooltip: (n, name) => `${name}కి మారండి (Alt+Shift+${n})`,
            secPresets: "ప్రీసెట్‌లు",
            activePresetLabel: "యాక్టివ్ ప్రీసెట్",
            presetNameLabel: "ప్రీసెట్ పేరు",
            presetDefaultBadge: "డిఫాల్ట్",
            newPresetBtn: "+ కొత్త ప్రీసెట్",
            saveFromPageBtn: "పేజీ UI సేవ్ → ప్రీసెట్",
            saveAsNewFromPageBtn: "+ పేజీ UI కొత్తదిగా సేవ్",
            updateActiveFromPageBtn: "యాక్టివ్ ప్రీసెట్‌ను అప్‌డేట్ చేయి",
            nextPresetBtn: "తదుపరి ↻",
            deletePresetBtn: "తొలగించు",
            presetShortcutsHint: "షార్ట్‌కట్‌లు: Alt+Shift+1..3 (నేరుగా) · Alt+Shift+P (తదుపరి)",
            secDefaults: "AI Studio డిఫాల్ట్‌లు",
            secGeminiDefaults: "Gemini Web డిఫాల్ట్‌లు",
            enableDefaultsTitle: "యాక్టివ్ ప్రీసెట్‌ను ఆటో-అప్లై చేయి (AI Studio)",
            enableDefaultsDesc: "రిఫ్రెష్ మరియు కొత్త చాట్‌లలో యాక్టివ్ ప్రీసెట్‌ను (మోడల్, Thinking Level & Grounding) వర్తింపజేస్తుంది.",
            enableGeminiTitle: "యాక్టివ్ ప్రీసెట్‌ను ఆటో-అప్లై చేయి (Gemini)",
            enableGeminiDesc: "కొత్త Gemini చాట్‌లలో Chat/Task మోడ్, మోడల్, Thinking Level మరియు సాధనాలను వర్తింపజేస్తుంది.",
            defaultModelLabel: "మోడల్",
            searchPlaceholder: "పేరు లేదా slug ద్వారా మోడల్‌లను వెతకండి...",
            refreshList: "జాబితాను రిఫ్రెష్ చేయి",
            loading: "లోడ్ అవుతోంది...",
            noModelsOnPage: "సరిపోలే మోడల్‌లు లేవు. AI Studio నుండి చదవడానికి \"జాబితాను రిఫ్రెష్ చేయి\" క్లిక్ చేయండి.",
            openAiStudioForModels: "మోడల్ జాబితాను లోడ్ చేయడానికి aistudio.google.com తెరవండి.",
            thinkingLabel: "Thinking Level",
            scanAll: "అన్ని మోడల్‌లను స్కాన్ చేయి",
            detectingLevels: "ఈ మోడల్ కోసం స్థాయిలను గుర్తిస్తోంది…",
            levelsSavedSuffix: "(సేవ్ చేయబడింది — ఎంచుకోండి లేదా అన్నీ స్కాన్ చేయండి)",
            levelsUnknown: "తెలియదు (AI Studioలో ఎంచుకోండి లేదా అన్నీ స్కాన్ చేయండి)",
            stickyTitle: "చివరి ఎంపికను గుర్తుంచుకో (Sticky Sync)",
            stickyDesc: "మీరు మాన్యువల్‌గా మోడల్ లేదా Thinking Level మార్చినప్పుడు, యాక్టివ్ ప్రీసెట్ ఆటోమేటిక్‌గా అప్‌డేట్ అవుతుంది.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search ఆన్, ఆఫ్ లేదా AI Studio డిఫాల్ట్‌గా ఉండాలో నియంత్రించండి.",
            groundingDefault: "డిఫాల్ట్",
            groundingOn: "ఆన్",
            groundingOff: "ఆఫ్",
            geminiModeLabel: "ప్రారంభ మోడ్ (కొత్త చాట్‌లు)",
            geminiChatDefaultTitle: "Chat డిఫాల్ట్",
            geminiTaskDefaultTitle: "Task డిఫాల్ట్",
            geminiToolLabel: "+ మెను సాధనం (Chat మోడ్)",
            geminiToolNone: "ఏదీ లేదు",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "మాన్యువల్‌గా Taskకి మారినప్పుడు",
            geminiChatSwitchLabel: "మాన్యువల్‌గా Chatకి మారినప్పుడు",
            geminiKeepCurrent: "ప్రస్తుతది ఉంచండి",
            geminiSwitchToTaskDefault: "Task డిఫాల్ట్‌కు మారండి",
            geminiSwitchToChatDefault: "Chat డిఫాల్ట్‌కు మారండి",
            fallbackModelsLabel: "ఫాల్‌బ్యాక్ క్రమం (పరిమితమైతే)",
            addFallbackOption: "+ ఫాల్‌బ్యాక్ మోడల్ జోడించు…",
            restrictedTag: "పరిమితం",
            scopeLabel: "మార్పులను వర్తింపజేయి",
            scopeTierBtn: "ఈ స్థాయి మాత్రమే",
            scopeGlobalBtn: "అన్ని ఖాతాలు",
            scopeTierDesc: (n) => `ఈ ${n} అన్‌లాక్ చేసిన మోడల్‌లు ఉన్న ఖాతాలకు మాత్రమే సేవ్ చేస్తుంది`,
            scopeGlobalDesc: "అందుబాటులో ఉన్న అన్ని ఖాతాలలో గ్లోబల్ డిఫాల్ట్‌ను అప్‌డేట్ చేస్తుంది",
            tierOverrideBadge: "స్థాయి ఓవర్‌రైడ్ యాక్టివ్",
            resetTierOverride: "గ్లోబల్ వాడు",
            toastModelRestrictedKeep: (name) => `${name} ఈ ఖాతాలో పరిమితం — ప్రస్తుత మోడల్ ఉంచబడుతోంది.`,
            toastModelFallback: (wanted, used) => `${wanted} పరిమితం — ఫాల్‌బ్యాక్ వాడుతోంది: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} ఈ ఖాతాలో పరిమితం లేదా అందుబాటులో లేదు.`,
            toastTierOverrideReset: "స్థాయి ఓవర్‌రైడ్ క్లియర్ చేయబడింది; గ్లోబల్ ప్రీసెట్ వాడుతోంది.",
            showLauncherTitle: "ఫ్లోటింగ్ క్విక్-సెట్టింగ్స్ పిల్ చూపు",
            showLauncherDesc: "కుడి దిగువన పిల్ మరియు శీఘ్ర ప్రీసెట్ బటన్లను చూపుతుంది (Alt+Shift+S లేదా Tampermonkey మెను ద్వారా ఎల్లప్పుడూ అందుబాటులో ఉంటుంది).",
            secSwitcher: "Google ఖాతా మార్పిడి",
            enableSwitcherTitle: "పరిమిత లింక్‌లలో ఆటో-స్విచ్ చేయి",
            enableSwitcherDesc: "యాక్సెస్ లేనప్పుడు సైన్ ఇన్ చేసిన అన్ని Google ఖాతాలను (/u/0/, /u/1/, …) ఆటోమేటిక్‌గా ప్రయత్నించి పనిచేసే ఖాతాను సేవ్ చేస్తుంది.",
            cachedMappingsHint: "క్యాష్ చేసిన ప్రాంప్ట్ → ఖాతా మ్యాపింగ్‌లు",
            clearCache: "ఖాతా క్యాష్ క్లియర్ చేయి",
            footerHint: "ఆటోమేటిక్‌గా సేవ్ అయింది · Alt+Shift+S",
            applyNow: "ఇప్పుడే వర్తింపజేయి",
            done: "పూర్తయింది",
            closeSettingsAria: "సెట్టింగ్‌లను మూసివేయి",
            closeNoticeAria: "గమనికను మూసివేయి",
            toastModelsLoaded: (n) => `${n} మోడల్‌లు లోడ్ అయ్యాయి.`,
            toastModelsFailed: "ఈ పేజీలో మోడల్ జాబితాను చదవలేకపోయింది.",
            toastScanDone: (n) => `${n} మోడల్‌లను స్కాన్ చేసి Thinking Levels సేవ్ చేసింది.`,
            toastCacheCleared: "ఖాతా లింక్ క్యాష్ క్లియర్ చేయబడింది.",
            toastModelUpdated: (name) => `ప్రీసెట్ మోడల్ అప్‌డేట్ అయింది: ${name}`,
            toastThinkingUpdated: (lvl) => `ప్రీసెట్ Thinking Level అప్‌డేట్ అయింది: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google ఖాతా /u/${idx}/కి మారింది`,
            toastOpenChatFirst: "మోడల్‌లను స్కాన్ చేయడానికి ముందుగా AI Studio చాట్ వీక్షణను తెరవండి.",
            toastPresetCreated: (name) => `${name} సృష్టించబడింది`,
            toastPresetUpdatedFromPage: (name) => `ప్రస్తుత పేజీ నుండి ${name} అప్‌డేట్ అయింది`,
            toastPresetCaptureFailed: "పేజీ నుండి యాక్టివ్ మోడల్‌ను చదవలేకపోయింది.",
            toastPresetDeleted: "ప్రీసెట్ తొలగించబడింది.",
            scanPreparing: "మోడల్ స్కాన్ సిద్ధమవుతోంది…",
            scanReading: "మోడల్ కేటలాగ్ చదువుతోంది…",
            scanStep: (i, total, name) => `స్కాన్ చేస్తోంది (${i}/${total}): ${name}`,
            scanRestoring: "అసలు మోడల్‌ను పునరుద్ధరిస్తోంది…",
            cancel: "రద్దు చేయి",
            deniedTitle: "అన్ని ఖాతాలలో యాక్సెస్ నిరాకరించబడింది",
            deniedSubtitle: (tried) => `ప్రయత్నించినవి: ${tried}`,
            deniedBody: "Power Suite ఈ బ్రౌజర్ ప్రొఫైల్‌లో సైన్ ఇన్ చేసిన ప్రతి Google ఖాతాను తనిఖీ చేసింది మరియు ఏదీ ఈ లింక్‌ను తెరవలేకపోయింది.",
            deniedReason1Title: "సైన్ ఇన్ చేయలేదు: ",
            deniedReason1Body: "ఈ అంశానికి యజమాని లేదా యాక్సెస్ ఉన్న Google ఖాతా ఈ ప్రొఫైల్‌లో సైన్ ఇన్ చేయబడలేదు.",
            deniedReason2Title: "తొలగించబడింది లేదా షేర్ చేయలేదు: ",
            deniedReason2Body: "ప్రాంప్ట్ లేదా సంభాషణ తొలగించబడింది, లేదా షేరింగ్ అనుమతులు రద్దు చేయబడ్డాయి.",
            retryFromZero: "/u/0/ నుండి మళ్లీ ప్రయత్నించు",
            dismiss: "మూసివేయి",
            menuOpen: "Power Suite సెట్టింగ్‌లను తెరవండి",
            menuApply: "యాక్టివ్ ప్రీసెట్‌ను ఇప్పుడే వర్తింపజేయి",
            menuNextPreset: "తదుపరి ప్రీసెట్‌కు మారు (Alt+Shift+P)",
            menuScan: "అన్ని మోడల్ Thinking Levels స్కాన్ చేయి (AI Studio)"
        },
        mr: {
            dir: "ltr",
            langLabel: "भाषा",
            subtitleAi: "AI Studio प्रीसेट · Thinking Level · खाते स्विचर",
            subtitleGemini: "Gemini प्रीसेट · Chat/Task · साधने · खाते स्विचर",
            launcherPaused: "डिफॉल्ट थांबवले आहे",
            launcherTooltip: "Power Suite सेटिंग्ज उघडा (Alt+Shift+S)",
            nextPresetTooltip: "पुढील प्रीसेट (Alt+Shift+P)",
            captureTooltip: "सध्याच्या पेजच्या सेटिंग्ज प्रीसेट म्हणून सेव्ह करा",
            presetSwitchTooltip: (n, name) => `${name} वर स्विच करा (Alt+Shift+${n})`,
            secPresets: "प्रीसेट्स",
            activePresetLabel: "सक्रिय प्रीसेट",
            presetNameLabel: "प्रीसेट नाव",
            presetDefaultBadge: "डिफॉल्ट",
            newPresetBtn: "+ नवीन प्रीसेट",
            saveFromPageBtn: "पेज UI सेव्ह करा → प्रीसेट",
            saveAsNewFromPageBtn: "+ पेज UI नवीन म्हणून सेव्ह करा",
            updateActiveFromPageBtn: "सक्रिय प्रीसेट अपडेट करा",
            nextPresetBtn: "पुढील ↻",
            deletePresetBtn: "हटवा",
            presetShortcutsHint: "शॉर्टकट्स: Alt+Shift+1..3 (थेट) · Alt+Shift+P (पुढील)",
            secDefaults: "AI Studio डिफॉल्ट्स",
            secGeminiDefaults: "Gemini Web डिफॉल्ट्स",
            enableDefaultsTitle: "सक्रिय प्रीसेट आपोआप लागू करा (AI Studio)",
            enableDefaultsDesc: "रिफ्रेशवर आणि नवीन चॅटमध्ये सक्रिय प्रीसेट (मॉडेल, Thinking Level आणि Grounding) लागू करते.",
            enableGeminiTitle: "सक्रिय प्रीसेट आपोआप लागू करा (Gemini)",
            enableGeminiDesc: "नवीन Gemini चॅटमध्ये Chat/Task मोड, मॉडेल, Thinking Level आणि साधने लागू करते.",
            defaultModelLabel: "मॉडेल",
            searchPlaceholder: "नाव किंवा slug ने मॉडेल्स शोधा...",
            refreshList: "यादी रिफ्रेश करा",
            loading: "लोड होत आहे...",
            noModelsOnPage: "जुळणारे मॉडेल सापडले नाहीत. AI Studio वाचण्यासाठी \"यादी रिफ्रेश करा\" वर क्लिक करा.",
            openAiStudioForModels: "मॉडेल यादी लोड करण्यासाठी aistudio.google.com उघडा.",
            thinkingLabel: "Thinking Level",
            scanAll: "सर्व मॉडेल्स स्कॅन करा",
            detectingLevels: "या मॉडेलचे स्तर शोधत आहे…",
            levelsSavedSuffix: "(सेव्ह केलेले — निवडा किंवा सर्व स्कॅन करा)",
            levelsUnknown: "अज्ञात (AI Studio वर निवडा किंवा सर्व स्कॅन करा)",
            stickyTitle: "शेवटची निवड लक्षात ठेवा (Sticky Sync)",
            stickyDesc: "तुम्ही स्वतः मॉडेल किंवा Thinking Level बदलल्यास सक्रिय प्रीसेट आपोआप अपडेट होतो.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Grounding with Google Search चालू, बंद किंवा AI Studio डिफॉल्ट राहावे हे नियंत्रित करा.",
            groundingDefault: "डिफॉल्ट",
            groundingOn: "चालू",
            groundingOff: "बंद",
            geminiModeLabel: "सुरुवातीचा मोड (नवीन चॅट्स)",
            geminiChatDefaultTitle: "Chat डिफॉल्ट",
            geminiTaskDefaultTitle: "Task डिफॉल्ट",
            geminiToolLabel: "+ मेनू साधन (Chat मोड)",
            geminiToolNone: "काहीही नाही",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "स्वतः Task वर स्विच करताना",
            geminiChatSwitchLabel: "स्वतः Chat वर स्विच करताना",
            geminiKeepCurrent: "सध्याचे ठेवा",
            geminiSwitchToTaskDefault: "Task डिफॉल्टवर स्विच करा",
            geminiSwitchToChatDefault: "Chat डिफॉल्टवर स्विच करा",
            fallbackModelsLabel: "पर्यायी क्रम (मर्यादित असल्यास)",
            addFallbackOption: "+ पर्यायी मॉडेल जोडा…",
            restrictedTag: "मर्यादित",
            scopeLabel: "बदल लागू करा",
            scopeTierBtn: "फक्त हा स्तर",
            scopeGlobalBtn: "सर्व खाती",
            scopeTierDesc: (n) => `फक्त हे ${n} अनलॉक केलेले मॉडेल्स असलेल्या खात्यांसाठी सेव्ह करते`,
            scopeGlobalDesc: "उपलब्ध सर्व खात्यांवर जागतिक डिफॉल्ट अपडेट करते",
            tierOverrideBadge: "स्तर ओव्हरराइड सक्रिय",
            resetTierOverride: "जागतिक वापरा",
            toastModelRestrictedKeep: (name) => `${name} या खात्यावर मर्यादित आहे — सध्याचे मॉडेल कायम ठेवले आहे.`,
            toastModelFallback: (wanted, used) => `${wanted} मर्यादित आहे — पर्याय वापरला: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} या खात्यावर मर्यादित किंवा अनुपलब्ध आहे.`,
            toastTierOverrideReset: "स्तर ओव्हरराइड साफ केले; जागतिक प्रीसेट वापरत आहे.",
            showLauncherTitle: "तरंगणारी क्विक-सेटिंग्ज पिल दाखवा",
            showLauncherDesc: "तळाशी उजवीकडे पिल आणि झटपट प्रीसेट बटणे दाखवते (Alt+Shift+S किंवा Tampermonkey मेनूद्वारे नेहमी उपलब्ध).",
            secSwitcher: "Google खाते स्विचर",
            enableSwitcherTitle: "मर्यादित लिंक्सवर आपोआप खाते बदला",
            enableSwitcherDesc: "प्रवेश नसताना साइन-इन केलेली सर्व Google खाती (/u/0/, /u/1/, …) आपोआप तपासते आणि कार्यरत खाते कॅश करते.",
            cachedMappingsHint: "कॅश केलेले प्रॉम्प्ट → खाते मॅपिंग",
            clearCache: "खाते कॅश साफ करा",
            footerHint: "आपोआप सेव्ह · Alt+Shift+S",
            applyNow: "आत्ता लागू करा",
            done: "पूर्ण",
            closeSettingsAria: "सेटिंग्ज बंद करा",
            closeNoticeAria: "सूचना बंद करा",
            toastModelsLoaded: (n) => `${n} मॉडेल्स लोड झाले.`,
            toastModelsFailed: "या पेजवर मॉडेल यादी वाचता आली नाही.",
            toastScanDone: (n) => `${n} मॉडेल्स स्कॅन केले आणि Thinking Levels सेव्ह केले.`,
            toastCacheCleared: "खाते लिंक कॅश साफ केला.",
            toastModelUpdated: (name) => `प्रीसेट मॉडेल अपडेट झाले: ${name}`,
            toastThinkingUpdated: (lvl) => `प्रीसेट Thinking Level अपडेट झाले: ${lvl}`,
            toastSwitchedAccount: (idx) => `Google खाते /u/${idx}/ वर स्विच केले`,
            toastOpenChatFirst: "मॉडेल्स स्कॅन करण्यासाठी आधी AI Studio चॅट दृश्य उघडा.",
            toastPresetCreated: (name) => `${name} तयार केले`,
            toastPresetUpdatedFromPage: (name) => `सध्याच्या पेजवरून ${name} अपडेट केले`,
            toastPresetCaptureFailed: "पेजवरून सक्रिय मॉडेल वाचता आले नाही.",
            toastPresetDeleted: "प्रीसेट हटवले.",
            scanPreparing: "मॉडेल स्कॅन तयार होत आहे…",
            scanReading: "मॉडेल कॅटलॉग वाचत आहे…",
            scanStep: (i, total, name) => `स्कॅन करत आहे (${i}/${total}): ${name}`,
            scanRestoring: "मूळ मॉडेल पुनर्संचयित करत आहे…",
            cancel: "रद्द करा",
            deniedTitle: "सर्व खात्यांवर प्रवेश नाकारला",
            deniedSubtitle: (tried) => `प्रयत्न केले: ${tried}`,
            deniedBody: "Power Suite ने या ब्राउझर प्रोफाइलमधील प्रत्येक साइन-इन केलेले Google खाते तपासले, आणि कोणीही ही लिंक उघडू शकले नाही.",
            deniedReason1Title: "साइन इन नाही: ",
            deniedReason1Body: "या आयटमचा मालक किंवा प्रवेश असलेले Google खाते या प्रोफाइलमध्ये साइन इन केलेले नाही.",
            deniedReason2Title: "हटवले किंवा शेअरिंग बंद: ",
            deniedReason2Body: "प्रॉम्प्ट किंवा संभाषण हटवले गेले आहे, किंवा शेअरिंग परवानग्या रद्द केल्या आहेत.",
            retryFromZero: "/u/0/ वरून पुन्हा प्रयत्न करा",
            dismiss: "बंद करा",
            menuOpen: "Power Suite सेटिंग्ज उघडा",
            menuApply: "सक्रिय प्रीसेट आत्ता लागू करा",
            menuNextPreset: "पुढील प्रीसेटवर स्विच करा (Alt+Shift+P)",
            menuScan: "सर्व मॉडेल Thinking Levels स्कॅन करा (AI Studio)"
        },
        sw: {
            dir: "ltr",
            langLabel: "Lugha",
            subtitleAi: "Mipangilio ya AI Studio · Thinking Level · Kibadilisha Akaunti",
            subtitleGemini: "Mipangilio ya Gemini · Chat/Task · Zana · Kibadilisha Akaunti",
            launcherPaused: "Chaguomsingi zimesitishwa",
            launcherTooltip: "Fungua Mipangilio ya Power Suite (Alt+Shift+S)",
            nextPresetTooltip: "Mpangilio Unaofuata (Alt+Shift+P)",
            captureTooltip: "Hifadhi mipangilio ya ukurasa wa sasa kama Mpangilio",
            presetSwitchTooltip: (n, name) => `Badili hadi ${name} (Alt+Shift+${n})`,
            secPresets: "Mipangilio (Presets)",
            activePresetLabel: "Mpangilio Unaotumika",
            presetNameLabel: "Jina la Mpangilio",
            presetDefaultBadge: "Chaguomsingi",
            newPresetBtn: "+ Mpangilio Mpya",
            saveFromPageBtn: "Hifadhi UI ya Ukurasa → Mpangilio",
            saveAsNewFromPageBtn: "+ Hifadhi UI kama Mpya",
            updateActiveFromPageBtn: "Sasisha Mpangilio Unaotumika",
            nextPresetBtn: "Unaofuata ↻",
            deletePresetBtn: "Futa",
            presetShortcutsHint: "Njia za mkato: Alt+Shift+1..3 (moja kwa moja) · Alt+Shift+P (unaofuata)",
            secDefaults: "Chaguomsingi za AI Studio",
            secGeminiDefaults: "Chaguomsingi za Gemini Web",
            enableDefaultsTitle: "Tumia Mpangilio Unaotumika kiotomatiki (AI Studio)",
            enableDefaultsDesc: "Hutumia mpangilio unaotumika (modeli, Thinking Level na Grounding) unapopakia upya na kwenye gumzo jipya.",
            enableGeminiTitle: "Tumia Mpangilio Unaotumika kiotomatiki (Gemini)",
            enableGeminiDesc: "Hutumia hali ya Chat/Task, modeli, Thinking Level, na zana kwenye gumzo jipya la Gemini.",
            defaultModelLabel: "Modeli",
            searchPlaceholder: "Tafuta modeli kwa jina au slug...",
            refreshList: "Onyesha Upya Orodha",
            loading: "Inapakia...",
            noModelsOnPage: "Hakuna modeli zinazolingana zilizopatikana. Bofya \"Onyesha Upya Orodha\" kusoma AI Studio.",
            openAiStudioForModels: "Fungua aistudio.google.com ili kupakia orodha ya modeli.",
            thinkingLabel: "Thinking Level",
            scanAll: "Changanua Modeli Zote",
            detectingLevels: "Inatambua viwango vya modeli hii…",
            levelsSavedSuffix: "(imehifadhiwa — chagua au Changanua Zote)",
            levelsUnknown: "Haijulikani (chagua kwenye AI Studio au Changanua Zote)",
            stickyTitle: "Kumbuka Chaguo la Mwisho (Sticky Sync)",
            stickyDesc: "Unapobadilisha modeli au Thinking Level kwa mkono, mpangilio unaotumika husasishwa kiotomatiki.",
            groundingTitle: "Google Search Grounding",
            groundingDesc: "Dhibiti kama Grounding with Google Search iwe Imewashwa, Imezimwa, au chaguomsingi ya AI Studio.",
            groundingDefault: "Chaguomsingi",
            groundingOn: "Washa",
            groundingOff: "Zima",
            geminiModeLabel: "Hali ya Kuanza (Gumzo Jipya)",
            geminiChatDefaultTitle: "Chaguomsingi ya Chat",
            geminiTaskDefaultTitle: "Chaguomsingi ya Task",
            geminiToolLabel: "+ Zana ya Menyu (Hali ya Chat)",
            geminiToolNone: "Hakuna",
            geminiPersonalIntelLabel: "Personal Intelligence",
            geminiTaskSwitchLabel: "Unapobadilisha kwa mkono kwenda Task",
            geminiChatSwitchLabel: "Unapobadilisha kwa mkono kwenda Chat",
            geminiKeepCurrent: "Weka ya sasa",
            geminiSwitchToTaskDefault: "Badili hadi chaguomsingi ya Task",
            geminiSwitchToChatDefault: "Badili hadi chaguomsingi ya Chat",
            fallbackModelsLabel: "Mpangilio mbadala (ikiwa imewekewa kikomo)",
            addFallbackOption: "+ Ongeza modeli mbadala…",
            restrictedTag: "Imewekewa kikomo",
            scopeLabel: "Tumia mabadiliko kwa",
            scopeTierBtn: "Kiwango hiki pekee",
            scopeGlobalBtn: "Akaunti zote",
            scopeTierDesc: (n) => `Huhifadhi tu kwa akaunti zenye modeli hizi ${n} zilizofunguliwa`,
            scopeGlobalDesc: "Husasisha chaguomsingi ya jumla kwenye akaunti zote zinazopatikana",
            tierOverrideBadge: "Ubatilishaji wa kiwango unatumika",
            resetTierOverride: "Tumia ya jumla",
            toastModelRestrictedKeep: (name) => `${name} imewekewa kikomo kwenye akaunti hii — inaweka modeli ya sasa.`,
            toastModelFallback: (wanted, used) => `${wanted} imewekewa kikomo — inatumia mbadala: ${used}.`,
            toastOptionRestricted: (opt) => `${opt} imewekewa kikomo au haipatikani kwenye akaunti hii.`,
            toastTierOverrideReset: "Ubatilishaji wa kiwango umefutwa; inatumia mpangilio wa jumla.",
            showLauncherTitle: "Onyesha Upau Unaoelea wa Mipangilio ya Haraka",
            showLauncherDesc: "Huonyesha upau chini kulia pamoja na vitufe vya haraka (inapatikana daima kupitia Alt+Shift+S au menyu ya Tampermonkey).",
            secSwitcher: "Kibadilisha Akaunti ya Google",
            enableSwitcherTitle: "Badilisha kiotomatiki viungo vilivyowekewa kikomo",
            enableSwitcherDesc: "Hujaribu kiotomatiki akaunti zote za Google zilizoingia (/u/0/, /u/1/, …) wakati hakuna idhini na huhifadhi akaunti inayofanya kazi.",
            cachedMappingsHint: "Mahusiano yaliyohifadhiwa ya prompt → akaunti",
            clearCache: "Futa Akiba ya Akaunti",
            footerHint: "Imehifadhiwa kiotomatiki · Alt+Shift+S",
            applyNow: "Tumia Sasa",
            done: "Imekamilika",
            closeSettingsAria: "Funga mipangilio",
            closeNoticeAria: "Funga arifa",
            toastModelsLoaded: (n) => `Modeli ${n} zimepakiwa.`,
            toastModelsFailed: "Haikuweza kusoma orodha ya modeli kwenye ukurasa huu.",
            toastScanDone: (n) => `Modeli ${n} zimechanganuliwa na Thinking Levels zimehifadhiwa.`,
            toastCacheCleared: "Akiba ya viungo vya akaunti imefutwa.",
            toastModelUpdated: (name) => `Modeli ya mpangilio imesasishwa: ${name}`,
            toastThinkingUpdated: (lvl) => `Thinking Level ya mpangilio imesasishwa: ${lvl}`,
            toastSwitchedAccount: (idx) => `Imebadilishiwa hadi akaunti ya Google /u/${idx}/`,
            toastOpenChatFirst: "Fungua kwanza mwonekano wa gumzo la AI Studio ili kuchanganua modeli.",
            toastPresetCreated: (name) => `${name} imeundwa`,
            toastPresetUpdatedFromPage: (name) => `${name} imesasishwa kutoka ukurasa wa sasa`,
            toastPresetCaptureFailed: "Haikuweza kusoma modeli inayotumika kutoka kwenye ukurasa.",
            toastPresetDeleted: "Mpangilio umefutwa.",
            scanPreparing: "Inaandaa uchanganuzi wa modeli…",
            scanReading: "Inasoma katalogi ya modeli…",
            scanStep: (i, total, name) => `Inachanganua (${i}/${total}): ${name}`,
            scanRestoring: "Inarejesha modeli asili…",
            cancel: "Ghairi",
            deniedTitle: "Idhini Imekataliwa Kwenye Akaunti Zote",
            deniedSubtitle: (tried) => `Imejaribiwa: ${tried}`,
            deniedBody: "Power Suite ilikagua kila akaunti ya Google iliyoingia kwenye wasifu huu wa kivinjari, na hakuna iliyoweza kufungua kiungo hiki.",
            deniedReason1Title: "Haijaingia: ",
            deniedReason1Body: "Akaunti ya Google inayomiliki au yenye idhini ya kipengee hiki haijaingia kwenye wasifu huu.",
            deniedReason2Title: "Imefutwa au haijashirikiwa: ",
            deniedReason2Body: "Prompt au mazungumzo yamefutwa, au ruhusa za kushiriki zimebatilishwa.",
            retryFromZero: "Jaribu tena kutoka /u/0/",
            dismiss: "Funga",
            menuOpen: "Fungua Mipangilio ya Power Suite",
            menuApply: "Tumia Mpangilio Unaotumika Sasa",
            menuNextPreset: "Badili hadi Mpangilio Unaofuata (Alt+Shift+P)",
            menuScan: "Changanua Thinking Levels za Modeli Zote (AI Studio)"
        }
    };

    const ORIGIN = location.origin;
    const IS_AI_STUDIO = ORIGIN === 'https://aistudio.google.com';
    const IS_GEMINI = ORIGIN === 'https://gemini.google.com';

    // =========================================================================
    // 2. PERSISTENT & SESSION STORAGE HELPERS
    // =========================================================================

    function normalizeFallbackList(list) {
        if (!Array.isArray(list)) return [];
        const seen = new Set();
        const out = [];
        for (const item of list) {
            const modelId = item?.modelId || item?.id || item?.modeId;
            const modelName = item?.modelName || item?.shortName || item?.name;
            if (!modelId || !modelName || seen.has(modelId)) continue;
            seen.add(modelId);
            out.push({ modelId, modelName });
        }
        return out;
    }

    function buildModelCandidates({ primaryId, primaryName, fallbacks, defaultId, defaultName, availableModels = [] }) {
        const out = [];
        const seenIds = new Set();
        const push = (modelId, modelName, kind) => {
            const key = modelId || modelName;
            if (!key || seenIds.has(key)) return;
            seenIds.add(key);
            out.push({
                modelId: modelId || '',
                modelName: modelName || modelId || '',
                kind
            });
        };
        push(primaryId, primaryName, 'primary');
        for (const fb of normalizeFallbackList(fallbacks)) {
            push(fb.modelId, fb.modelName, 'fallback');
        }
        push(defaultId, defaultName, 'auto-default');
        for (const m of availableModels) {
            push(m.modelId, m.modelName, 'auto-available');
        }
        return out;
    }

    function normalizeAiPreset(p, idx) {
        return {
            id: p?.id || `preset-${idx + 1}`,
            name: p?.name || `Preset ${idx + 1}`,
            modelName: p?.modelName || DEFAULT_AI_PRESET_1.modelName,
            modelId: p?.modelId || DEFAULT_AI_PRESET_1.modelId,
            fallbackModels: normalizeFallbackList(p?.fallbackModels),
            thinkingLevel: p?.thinkingLevel || DEFAULT_AI_PRESET_1.thinkingLevel,
            groundingMode: p?.groundingMode || 'off'
        };
    }

    function normalizeGeminiPreset(p, idx) {
        const mode = p?.mode === 'task' ? 'task' : 'chat';
        const legacyId = p?.modelId;
        const legacyName = p?.modelName;
        const chatModelId = p?.chatModelId
            || (mode !== 'task' && legacyId ? legacyId : DEFAULT_GEMINI_PRESET_1.chatModelId);
        const rawChatModelName = p?.chatModelName
            || (mode !== 'task' && legacyName ? legacyName : DEFAULT_GEMINI_PRESET_1.chatModelName);
        const chatModelName = /\bhydrogen\b/i.test(rawChatModelName)
            ? DEFAULT_GEMINI_PRESET_1.chatModelName
            : rawChatModelName;
        const taskModelId = p?.taskModelId
            || (legacyId && legacyId !== '8c46e95b1a07cecc' ? legacyId : chatModelId !== '8c46e95b1a07cecc' ? chatModelId : DEFAULT_GEMINI_PRESET_1.taskModelId);
        const rawTaskModelName = p?.taskModelName
            || (legacyId && legacyId !== '8c46e95b1a07cecc' && legacyName ? legacyName : chatModelId !== '8c46e95b1a07cecc' ? chatModelName : DEFAULT_GEMINI_PRESET_1.taskModelName);
        const taskModelName = /\bhydrogen\b/i.test(rawTaskModelName)
            ? DEFAULT_GEMINI_PRESET_1.taskModelName
            : rawTaskModelName;

        return {
            id: p?.id || `gpreset-${idx + 1}`,
            name: p?.name || `Preset ${idx + 1}`,
            mode,
            chatModelId,
            chatModelName,
            chatFallbackModels: normalizeFallbackList(p?.chatFallbackModels),
            taskModelId,
            taskModelName,
            taskFallbackModels: normalizeFallbackList(p?.taskFallbackModels),
            thinkingLevel: p?.thinkingLevel || DEFAULT_GEMINI_PRESET_1.thinkingLevel,
            tool: p?.tool || 'none',
            personalIntelligence: p?.personalIntelligence || 'default'
        };
    }

    function fnv1aHex(str) {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return (h >>> 0).toString(16).padStart(8, '0');
    }

    function getAccountIndexFromPath(pathname = location.pathname) {
        const m = String(pathname || '').match(/\/u\/(\d+)(?:\/|$)/);
        return m ? parseInt(m[1], 10) : 0;
    }

    function getCurrentAccountKey(scope) {
        return `${scope}:u${getAccountIndexFromPath()}`;
    }

    function isGeminiModelLocked(m) {
        return Boolean(m?.locked || /^upsell_/i.test(m?.modeId || ''));
    }

    function isAiModelRestricted(m) {
        return Boolean(m?.restricted || m?.locked);
    }

    function computeCapKey(scope, models) {
        if (!Array.isArray(models) || models.length === 0) return null;
        if (scope === 'gemini') {
            const unlocked = models.filter((m) => !isGeminiModelLocked(m));
            // Exclude chatOnly models (like Auto) unless they are the only unlocked models,
            // so Chat mode and Task mode on the same account share the exact same capKey.
            const nonChatOnly = unlocked.filter((m) => !m.chatOnly);
            const effective = nonChatOnly.length > 0 ? nonChatOnly : unlocked;
            const ids = effective.map((m) => m.modeId).filter(Boolean).sort();
            return ids.length > 0 ? ids.join('|') : 'none';
        }
        const unlockedIds = models
            .filter((m) => !isAiModelRestricted(m))
            .map((m) => m.id)
            .filter(Boolean)
            .sort();
        if (unlockedIds.length === 0) return 'none';
        const joined = unlockedIds.join('|');
        return `ai_${unlockedIds.length}_${fnv1aHex(joined)}`;
    }

    function getModelDisplaySummary(scope, p) {
        if (scope === 'gemini') {
            const mName = p.mode === 'task' ? p.taskModelName : p.chatModelName;
            return `${p.mode === 'task' ? 'Task' : 'Chat'} · ${mName}${p.mode === 'chat' ? ` · ${p.thinkingLevel}` : ''}`;
        }
        return `${p.modelName} · ${p.thinkingLevel}`;
    }

    const Store = {
        getSettings() {
            try {
                let raw = StorageBridge.get(STORAGE_KEYS.SETTINGS, null);
                if (!raw) {
                    const v3 = StorageBridge.get(STORAGE_KEYS.LEGACY_V3, null);
                    if (v3 && typeof v3 === 'object') raw = v3;
                }
                if (!raw || typeof raw !== 'object') {
                    return {
                        ...DEFAULT_SETTINGS,
                        presets: [{ ...DEFAULT_AI_PRESET_1 }],
                        geminiPresets: [{ ...DEFAULT_GEMINI_PRESET_1 }],
                        paidAccessAccounts: {},
                        tierOverrides: { aistudio: {}, gemini: {} }
                    };
                }
                const presets = Array.isArray(raw.presets) && raw.presets.length > 0
                    ? raw.presets.map(normalizeAiPreset)
                    : [{ ...DEFAULT_AI_PRESET_1 }];
                const geminiPresets = Array.isArray(raw.geminiPresets) && raw.geminiPresets.length > 0
                    ? raw.geminiPresets.map(normalizeGeminiPreset)
                    : [{ ...DEFAULT_GEMINI_PRESET_1 }];

                // Migrate legacy geminiTaskModeModel / geminiChatModeModel once if new fields absent
                let geminiTaskSwitchBehavior = raw.geminiTaskSwitchBehavior;
                let geminiChatSwitchBehavior = raw.geminiChatSwitchBehavior;
                if (!geminiTaskSwitchBehavior) {
                    if (raw.geminiTaskModeModel && raw.geminiTaskModeModel !== 'keep') {
                        geminiTaskSwitchBehavior = 'default';
                        const legacyM = this.getGeminiModels().find((m) => m.modeId === raw.geminiTaskModeModel);
                        if (legacyM && !raw.geminiPresets?.[0]?.taskModelId) {
                            geminiPresets[0].taskModelId = legacyM.modeId;
                            geminiPresets[0].taskModelName = legacyM.shortName;
                        }
                    } else {
                        geminiTaskSwitchBehavior = 'keep';
                    }
                }
                if (!geminiChatSwitchBehavior) {
                    if (raw.geminiChatModeModel && raw.geminiChatModeModel !== 'keep') {
                        geminiChatSwitchBehavior = 'default';
                        const legacyM = this.getGeminiModels().find((m) => m.modeId === raw.geminiChatModeModel);
                        if (legacyM && !raw.geminiPresets?.[0]?.chatModelId) {
                            geminiPresets[0].chatModelId = legacyM.modeId;
                            geminiPresets[0].chatModelName = legacyM.shortName;
                        }
                    } else {
                        geminiChatSwitchBehavior = 'keep';
                    }
                }

                const activePresetId = presets.some((p) => p.id === raw.activePresetId)
                    ? raw.activePresetId
                    : presets[0].id;
                const geminiActivePresetId = geminiPresets.some((p) => p.id === raw.geminiActivePresetId)
                    ? raw.geminiActivePresetId
                    : geminiPresets[0].id;

                const paidAccessAccounts = raw.paidAccessAccounts && typeof raw.paidAccessAccounts === 'object'
                    ? raw.paidAccessAccounts
                    : {};
                const tierOverrides = {
                    aistudio: raw.tierOverrides?.aistudio && typeof raw.tierOverrides.aistudio === 'object' ? raw.tierOverrides.aistudio : {},
                    gemini: raw.tierOverrides?.gemini && typeof raw.tierOverrides.gemini === 'object' ? raw.tierOverrides.gemini : {}
                };

                return {
                    ...DEFAULT_SETTINGS,
                    ...raw,
                    presets,
                    activePresetId,
                    geminiPresets,
                    geminiActivePresetId,
                    geminiTaskSwitchBehavior: geminiTaskSwitchBehavior === 'default' ? 'default' : 'keep',
                    geminiChatSwitchBehavior: geminiChatSwitchBehavior === 'default' ? 'default' : 'keep',
                    paidAccessAccounts,
                    tierOverrides
                };
            } catch {
                return {
                    ...DEFAULT_SETTINGS,
                    presets: [{ ...DEFAULT_AI_PRESET_1 }],
                    geminiPresets: [{ ...DEFAULT_GEMINI_PRESET_1 }],
                    paidAccessAccounts: {},
                    tierOverrides: { aistudio: {}, gemini: {} }
                };
            }
        },
        saveSettings(partial) {
            const next = { ...this.getSettings(), ...partial };
            StorageBridge.set(STORAGE_KEYS.SETTINGS, next);
            return next;
        },

        isPaidAllowedForAccount(scope = 'aistudio', accountKey = getCurrentAccountKey(scope), settings = this.getSettings()) {
            return Boolean(settings.paidAccessAccounts?.[accountKey]);
        },
        setPaidAllowedForAccount(allowed, scope = 'aistudio', accountKey = getCurrentAccountKey(scope)) {
            const s = this.getSettings();
            const nextMap = { ...(s.paidAccessAccounts || {}) };
            if (allowed) nextMap[accountKey] = true;
            else delete nextMap[accountKey];
            const nextSettings = this.saveSettings({ paidAccessAccounts: nextMap });
            if (scope === 'aistudio') {
                const curCapKey = this.getEffectiveCapKey('aistudio');
                const currentModels = this.getModelsForCap('aistudio', curCapKey);
                if (Array.isArray(currentModels) && currentModels.length > 0) {
                    const updated = currentModels.map((m) => {
                        if (!m.paid) return m;
                        const hard = Boolean(m.hardRestricted || m.locked);
                        return { ...m, restricted: hard || !allowed };
                    });
                    const snap = this.recordCapabilitySnapshot('aistudio', updated);
                    const ctrl = activeController('aistudio');
                    if (ctrl) ctrl.liveCapKey = snap ? snap.capKey : null;
                }
            }
            return nextSettings;
        },

        // Capability registry (tracks unlocked models per capability signature)
        getCapRegistry() {
            try {
                const raw = StorageBridge.get(STORAGE_KEYS.CAP_REGISTRY, null);
                return {
                    aistudio: raw?.aistudio && typeof raw.aistudio === 'object' ? raw.aistudio : {},
                    gemini: raw?.gemini && typeof raw.gemini === 'object' ? raw.gemini : {},
                    accountCaps: raw?.accountCaps && typeof raw.accountCaps === 'object' ? raw.accountCaps : {}
                };
            } catch {
                return { aistudio: {}, gemini: {}, accountCaps: {} };
            }
        },
        saveCapRegistry(reg) {
            StorageBridge.set(STORAGE_KEYS.CAP_REGISTRY, reg);
        },
        recordCapabilitySnapshot(scope, models) {
            if (!Array.isArray(models) || models.length === 0) return null;
            const capKey = computeCapKey(scope, models);
            if (!capKey) return null;
            const reg = this.getCapRegistry();
            let storedModels = models;
            // When scraping Gemini in Task mode, Auto (chatOnly) isn't in the menu; preserve known chatOnly entries.
            if (scope === 'gemini' && !models.some((m) => m.chatOnly)) {
                const prevSnapModels = reg.gemini?.[capKey]?.models || this.getGeminiModels();
                const chatOnlyModels = prevSnapModels.filter((m) => m.chatOnly);
                if (chatOnlyModels.length > 0) {
                    storedModels = [...chatOnlyModels, ...models];
                }
            }
            const unlockedCount = storedModels.filter((m) => (scope === 'gemini' ? !isGeminiModelLocked(m) : !isAiModelRestricted(m))).length;
            reg[scope][capKey] = {
                capKey,
                unlockedCount,
                totalCount: storedModels.length,
                models: storedModels,
                updatedAt: Date.now()
            };
            reg.accountCaps[getCurrentAccountKey(scope)] = capKey;
            this.saveCapRegistry(reg);
            if (scope === 'gemini') this.saveGeminiModels(storedModels);
            else this.saveKnownModels(storedModels);
            return { capKey, unlockedCount, totalCount: storedModels.length, models: storedModels };
        },
        getEffectiveCapKey(scope) {
            const ctrl = activeController(scope);
            if (ctrl?.liveCapKey) return ctrl.liveCapKey;
            const reg = this.getCapRegistry();
            return reg.accountCaps[getCurrentAccountKey(scope)] || null;
        },
        getCapSnapshot(scope, capKey = this.getEffectiveCapKey(scope)) {
            if (!capKey) return null;
            const reg = this.getCapRegistry();
            return reg[scope]?.[capKey] || null;
        },
        getKnownCapKeys(scope) {
            const reg = this.getCapRegistry();
            return Object.keys(reg[scope] || {});
        },
        getModelsForCap(scope, capKey = this.getEffectiveCapKey(scope)) {
            const snap = this.getCapSnapshot(scope, capKey);
            if (snap && Array.isArray(snap.models) && snap.models.length > 0) {
                return snap.models;
            }
            return scope === 'gemini' ? this.getGeminiModels() : this.getKnownModels();
        },
        isModelAvailableInCap(scope, modelId, capKey) {
            if (!modelId) return false;
            const models = this.getModelsForCap(scope, capKey);
            if (!models || models.length === 0) return true;
            const found = models.find((m) => (scope === 'gemini' ? m.modeId === modelId : m.id === modelId));
            if (!found) return false;
            return scope === 'gemini' ? !isGeminiModelLocked(found) : !isAiModelRestricted(found);
        },

        // Scope-agnostic preset helpers ('aistudio' | 'gemini')
        getPresetList(scope, settings = this.getSettings()) {
            return scope === 'gemini' ? settings.geminiPresets : settings.presets;
        },
        getActivePresetId(scope, settings = this.getSettings()) {
            return scope === 'gemini' ? settings.geminiActivePresetId : settings.activePresetId;
        },
        getActivePreset(scope = IS_GEMINI ? 'gemini' : 'aistudio', settings = this.getSettings(), capKey = undefined) {
            const list = this.getPresetList(scope, settings);
            const id = this.getActivePresetId(scope, settings);
            const base = list.find((p) => p.id === id) || list[0];
            const resolvedCap = capKey === undefined ? this.getEffectiveCapKey(scope) : capKey;
            const override = resolvedCap ? settings.tierOverrides?.[scope]?.[resolvedCap]?.[base.id] : null;
            const merged = override ? { ...base, ...override, _hasTierOverride: true, _capKey: resolvedCap } : { ...base, _hasTierOverride: false, _capKey: resolvedCap };
            if (scope === 'gemini') {
                merged.modelId = merged.mode === 'task' ? merged.taskModelId : merged.chatModelId;
                merged.modelName = merged.mode === 'task' ? merged.taskModelName : merged.chatModelName;
            }
            return merged;
        },
        getActivePresetIndex(scope = IS_GEMINI ? 'gemini' : 'aistudio', settings = this.getSettings()) {
            const list = this.getPresetList(scope, settings);
            const id = this.getActivePresetId(scope, settings);
            const idx = list.findIndex((p) => p.id === id);
            return idx >= 0 ? idx : 0;
        },
        updateActivePreset(scope, patch, options = {}) {
            const s = this.getSettings();
            const activeId = this.getActivePresetId(scope, s);
            const saveScope = options.saveScope || 'global';
            const capKey = options.capKey !== undefined ? options.capKey : this.getEffectiveCapKey(scope);

            if (saveScope === 'tier' && capKey) {
                const nextOverrides = {
                    ...s.tierOverrides,
                    [scope]: {
                        ...(s.tierOverrides[scope] || {}),
                        [capKey]: {
                            ...(s.tierOverrides[scope]?.[capKey] || {}),
                            [activeId]: {
                                ...(s.tierOverrides[scope]?.[capKey]?.[activeId] || {}),
                                ...patch
                            }
                        }
                    }
                };
                return this.saveSettings({ tierOverrides: nextOverrides });
            }

            // Global save: update Global Base preset, and propagate to compatible tiers
            // while preserving tier overrides where the patched model is restricted.
            const list = this.getPresetList(scope, s).map((p) => (p.id === activeId ? { ...p, ...patch } : p));
            const scopeOverrides = { ...(s.tierOverrides?.[scope] || {}) };
            const modelKey = scope === 'gemini'
                ? (patch.chatModelId ? 'chatModelId' : patch.taskModelId ? 'taskModelId' : null)
                : (patch.modelId ? 'modelId' : null);

            for (const tk of Object.keys(scopeOverrides)) {
                const entry = scopeOverrides[tk]?.[activeId];
                if (!entry) continue;
                const nextEntry = { ...entry };
                if (modelKey) {
                    const newModelId = patch[modelKey];
                    if (this.isModelAvailableInCap(scope, newModelId, tk)) {
                        delete nextEntry[modelKey];
                        if (modelKey === 'chatModelId') delete nextEntry.chatModelName;
                        else if (modelKey === 'taskModelId') delete nextEntry.taskModelName;
                        else delete nextEntry.modelName;
                    }
                }
                for (const k of Object.keys(patch)) {
                    if (k === 'modelId' || k === 'modelName' || k === 'chatModelId' || k === 'chatModelName' || k === 'taskModelId' || k === 'taskModelName') continue;
                    delete nextEntry[k];
                }
                if (Object.keys(nextEntry).length === 0) {
                    const nextTierMap = { ...scopeOverrides[tk] };
                    delete nextTierMap[activeId];
                    if (Object.keys(nextTierMap).length === 0) delete scopeOverrides[tk];
                    else scopeOverrides[tk] = nextTierMap;
                } else {
                    scopeOverrides[tk] = { ...scopeOverrides[tk], [activeId]: nextEntry };
                }
            }

            const nextOverrides = { ...s.tierOverrides, [scope]: scopeOverrides };
            return this.saveSettings(
                scope === 'gemini'
                    ? { geminiPresets: list, tierOverrides: nextOverrides }
                    : { presets: list, tierOverrides: nextOverrides }
            );
        },
        clearTierOverride(scope, capKey, presetId) {
            const s = this.getSettings();
            if (!capKey || !s.tierOverrides?.[scope]?.[capKey]?.[presetId]) return s;
            const nextTierMap = { ...s.tierOverrides[scope][capKey] };
            delete nextTierMap[presetId];
            const nextScopeMap = { ...s.tierOverrides[scope] };
            if (Object.keys(nextTierMap).length === 0) delete nextScopeMap[capKey];
            else nextScopeMap[capKey] = nextTierMap;
            return this.saveSettings({
                tierOverrides: { ...s.tierOverrides, [scope]: nextScopeMap }
            });
        },
        addPreset(scope, presetFields) {
            const s = this.getSettings();
            const list = this.getPresetList(scope, s);
            const active = this.getActivePreset(scope, s);
            const nextNum = list.length + 1;
            const id = `${scope === 'gemini' ? 'gpreset' : 'preset'}-${Date.now().toString(36)}`;
            const newPreset = scope === 'gemini'
                ? normalizeGeminiPreset({ ...active, ...presetFields, id, name: presetFields?.name || `Preset ${nextNum}` }, list.length)
                : normalizeAiPreset({ ...active, ...presetFields, id, name: presetFields?.name || `Preset ${nextNum}` }, list.length);
            const nextList = [...list, newPreset];
            const patch = scope === 'gemini'
                ? { geminiPresets: nextList, geminiActivePresetId: newPreset.id }
                : { presets: nextList, activePresetId: newPreset.id };
            return { settings: this.saveSettings(patch), preset: newPreset };
        },
        deletePreset(scope, presetId) {
            const s = this.getSettings();
            const list = this.getPresetList(scope, s);
            if (list.length <= 1 || presetId === list[0].id) return s;
            const nextList = list.filter((p) => p.id !== presetId);
            const activeId = this.getActivePresetId(scope, s);
            const nextActive = activeId === presetId ? nextList[0].id : activeId;
            const scopeOverrides = { ...(s.tierOverrides?.[scope] || {}) };
            for (const tk of Object.keys(scopeOverrides)) {
                if (scopeOverrides[tk]?.[presetId]) {
                    const nextTierMap = { ...scopeOverrides[tk] };
                    delete nextTierMap[presetId];
                    if (Object.keys(nextTierMap).length === 0) delete scopeOverrides[tk];
                    else scopeOverrides[tk] = nextTierMap;
                }
            }
            const nextOverrides = { ...s.tierOverrides, [scope]: scopeOverrides };
            return this.saveSettings(
                scope === 'gemini'
                    ? { geminiPresets: nextList, geminiActivePresetId: nextActive, tierOverrides: nextOverrides }
                    : { presets: nextList, activePresetId: nextActive, tierOverrides: nextOverrides }
            );
        },
        switchToPresetIndex(scope, index) {
            const s = this.getSettings();
            const list = this.getPresetList(scope, s);
            if (index < 0 || index >= list.length) return null;
            const target = list[index];
            const next = this.saveSettings(
                scope === 'gemini' ? { geminiActivePresetId: target.id } : { activePresetId: target.id }
            );
            return { settings: next, preset: this.getActivePreset(scope, next), index };
        },
        cycleNextPreset(scope) {
            const s = this.getSettings();
            const list = this.getPresetList(scope, s);
            if (list.length === 0) return null;
            const cur = this.getActivePresetIndex(scope, s);
            return this.switchToPresetIndex(scope, (cur + 1) % list.length);
        },

        getLang() {
            const lang = this.getSettings().language;
            return I18N[lang] ? lang : 'en';
        },
        t() {
            const lang = this.getLang();
            if (!this._tCache) this._tCache = {};
            if (!this._tCache[lang]) {
                this._tCache[lang] = lang === 'en' ? I18N.en : { ...I18N.en, ...I18N[lang] };
            }
            return this._tCache[lang];
        },
        getKnownModels() {
            try {
                const data = StorageBridge.get(STORAGE_KEYS.KNOWN_MODELS, []);
                return Array.isArray(data) ? data : [];
            } catch {
                return [];
            }
        },
        saveKnownModels(models) {
            StorageBridge.set(STORAGE_KEYS.KNOWN_MODELS, models);
        },
        getKnownLevels() {
            try {
                const data = StorageBridge.get(STORAGE_KEYS.KNOWN_LEVELS, {});
                return data && typeof data === 'object' ? data : {};
            } catch {
                return {};
            }
        },
        saveKnownLevels(levelsMap) {
            StorageBridge.set(STORAGE_KEYS.KNOWN_LEVELS, levelsMap);
        },
        getGeminiModels() {
            try {
                const data = StorageBridge.get(STORAGE_KEYS.GEMINI_MODELS, null);
                return Array.isArray(data) && data.length > 0 ? data : DEFAULT_GEMINI_MODELS;
            } catch {
                return DEFAULT_GEMINI_MODELS;
            }
        },
        saveGeminiModels(models) {
            if (Array.isArray(models) && models.length > 0) {
                StorageBridge.set(STORAGE_KEYS.GEMINI_MODELS, models);
            }
        },
        getCachedAccount(type, id) {
            try {
                const cache = StorageBridge.get(STORAGE_KEYS.ACCOUNT_CACHE, {});
                const entry = cache?.[`${type}:${id}`];
                return typeof entry?.index === 'number' ? entry.index : undefined;
            } catch {
                return undefined;
            }
        },
        setCachedAccount(type, id, index) {
            try {
                const cache = StorageBridge.get(STORAGE_KEYS.ACCOUNT_CACHE, {}) || {};
                cache[`${type}:${id}`] = { index, ts: Date.now() };
                const entries = Object.entries(cache);
                if (entries.length > ACCOUNT_CACHE_MAX) {
                    entries.sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
                    StorageBridge.set(STORAGE_KEYS.ACCOUNT_CACHE, Object.fromEntries(entries.slice(entries.length - ACCOUNT_CACHE_MAX)));
                } else {
                    StorageBridge.set(STORAGE_KEYS.ACCOUNT_CACHE, cache);
                }
            } catch (err) {
                console.warn('[ASPS] Failed saving account cache:', err);
            }
        },
        clearAccountCache() {
            StorageBridge.set(STORAGE_KEYS.ACCOUNT_CACHE, {});
        }
    };

    const SessionIntent = {
        read() {
            try {
                const raw = sessionStorage.getItem(SESSION_INTENT_KEY);
                if (!raw) return null;
                const parsed = JSON.parse(raw);
                if (!parsed || Date.now() - (parsed.ts || 0) > INTENT_TTL_MS) {
                    sessionStorage.removeItem(SESSION_INTENT_KEY);
                    return null;
                }
                return parsed;
            } catch {
                return null;
            }
        },
        write(intent) {
            try {
                sessionStorage.setItem(SESSION_INTENT_KEY, JSON.stringify({ ...intent, ts: Date.now() }));
            } catch {
                // Ignore
            }
        },
        clear() {
            try {
                sessionStorage.removeItem(SESSION_INTENT_KEY);
            } catch {
                // Ignore
            }
        }
    };

    // =========================================================================
    // 3. TRUSTED-TYPES-SAFE DOM UTILITIES
    // =========================================================================

    function el(tag, attrs = {}, children = []) {
        const node = document.createElement(tag);
        for (const [key, val] of Object.entries(attrs)) {
            if (val === undefined || val === null || val === false) continue;
            if (key === 'className') {
                node.className = val;
            } else if (key === 'textContent') {
                node.textContent = val;
            } else if (key === 'value' && (tag === 'input' || tag === 'select')) {
                node.value = val;
            } else if (key === 'style' && typeof val === 'object') {
                Object.assign(node.style, val);
            } else if (key.startsWith('on') && typeof val === 'function') {
                node.addEventListener(key.slice(2).toLowerCase(), val);
            } else if (val === true) {
                node.setAttribute(key, '');
            } else {
                node.setAttribute(key, String(val));
            }
        }
        const childArr = Array.isArray(children) ? children : [children];
        for (const child of childArr) {
            if (child === null || child === undefined || child === false) continue;
            node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
        }
        return node;
    }

    function svgEl(viewBox, paths, attrs = {}) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', viewBox);
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        for (const [k, v] of Object.entries(attrs)) {
            svg.setAttribute(k, String(v));
        }
        for (const spec of paths) {
            const p = document.createElementNS(ns, spec.tag || 'path');
            for (const [k, v] of Object.entries(spec)) {
                if (k !== 'tag') p.setAttribute(k, String(v));
            }
            svg.appendChild(p);
        }
        return svg;
    }

    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    function waitForBody() {
        if (document.body) return Promise.resolve(document.body);
        return new Promise((resolve) => {
            const obs = new MutationObserver(() => {
                if (document.body) {
                    obs.disconnect();
                    resolve(document.body);
                }
            });
            obs.observe(document.documentElement, { childList: true });
        });
    }

    function waitForElement(selector, timeout = 3000, root = document) {
        return new Promise((resolve) => {
            const existing = root.querySelector(selector);
            if (existing) return resolve(existing);

            const target = root === document ? (document.body || document.documentElement) : root;
            if (!target) return resolve(null);

            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                observer.disconnect();
                resolve(null);
            }, timeout);

            const observer = new MutationObserver(() => {
                const found = root.querySelector(selector);
                if (found && !settled) {
                    settled = true;
                    clearTimeout(timer);
                    observer.disconnect();
                    resolve(found);
                }
            });
            observer.observe(target, { childList: true, subtree: true });
        });
    }

    function isElementVisible(node) {
        if (!node || !node.isConnected) return false;
        if (node.closest('[hidden], [inert], [popover]:not(:popover-open)')) return false;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function waitForCondition(predicate, timeout = 2500, interval = 45) {
        return new Promise((resolve) => {
            const first = predicate();
            if (first) return resolve(first);

            const deadline = Date.now() + timeout;
            const timer = setInterval(() => {
                const res = predicate();
                if (res) {
                    clearInterval(timer);
                    resolve(res);
                } else if (Date.now() >= deadline) {
                    clearInterval(timer);
                    resolve(null);
                }
            }, interval);
        });
    }

    function pressEscape() {
        document.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Escape',
            code: 'Escape',
            keyCode: 27,
            bubbles: true,
            cancelable: true
        }));
    }

    // =========================================================================
    // 4. TOP-LAYER DIALOG ANIMATION & LIGHT-DISMISS HELPERS
    // =========================================================================

    let supportsDisplayTransitionCache;
    function canTransitionDisplay() {
        if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
        if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
            return false;
        }
        const probe = document.createElement('div');
        probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
        document.body.appendChild(probe);
        getComputedStyle(probe).display;
        probe.style.display = 'none';
        supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block';
        probe.remove();
        return supportsDisplayTransitionCache;
    }

    function supportsTopLayerExit() {
        return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
    }

    async function closeTopLayerDialog(dialog, returnVal = '') {
        if (!dialog?.open) return;
        if (dialog.hasAttribute('data-closing')) return;

        if (!supportsTopLayerExit()) {
            dialog.setAttribute('data-closing', '');
            const animations = dialog.getAnimations({ subtree: true });
            if (animations.length > 0) {
                await Promise.race([
                    Promise.allSettled(animations.map((a) => a.finished)),
                    delay(450)
                ]);
            }
            if (!dialog.hasAttribute('data-closing')) return;
            dialog.removeAttribute('data-closing');
        }
        dialog.close(returnVal);
    }

    function attachDialogBehavior(dialog, onBeforeCancel) {
        dialog.addEventListener('cancel', (event) => {
            if (onBeforeCancel && onBeforeCancel(event) === false) {
                event.preventDefault();
                return;
            }
            event.preventDefault();
            closeTopLayerDialog(dialog);
        });

        dialog.addEventListener('close', () => {
            dialog.removeAttribute('data-closing');
            dialog.returnValue = '';
        });

        if (!('closedBy' in HTMLDialogElement.prototype)) {
            const outside = (e) => {
                const r = dialog.getBoundingClientRect();
                return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
            };
            let pressedOutside = false;
            dialog.addEventListener('pointerdown', (e) => {
                pressedOutside = outside(e);
            });
            dialog.addEventListener('pointerup', (e) => {
                if (dialog.getAttribute('closedby') === 'closerequest') return;
                if (pressedOutside && outside(e) && (!onBeforeCancel || onBeforeCancel(e) !== false)) {
                    closeTopLayerDialog(dialog);
                }
            });
        }
    }

    // =========================================================================
    // 5. SHADOW DOM UI SYSTEM
    // =========================================================================

    const UI_STYLES = `
        :host {
            --asps-bg: #ffffff;
            --asps-surface: #f6f8fc;
            --asps-surface-hover: #edf2fa;
            --asps-border: rgba(15, 23, 42, 0.12);
            --asps-text: #111827;
            --asps-muted: #5f6368;
            --asps-accent: #1a73e8;
            --asps-accent-soft: rgba(26, 115, 232, 0.12);
            --asps-accent-text: #ffffff;
            --asps-success: #16a34a;
            --asps-danger: #dc2626;
            --asps-danger-soft: rgba(220, 38, 38, 0.12);
            --asps-shadow: 0 20px 50px rgba(15, 23, 42, 0.22);
            --asps-radius: 14px;
            font-family: 'Google Sans', 'Segoe UI', Tahoma, Roboto, system-ui, -apple-system, sans-serif;
            color-scheme: light dark;
        }

        @media (prefers-color-scheme: dark) {
            :host {
                --asps-bg: #181a1f;
                --asps-surface: #22252c;
                --asps-surface-hover: #2b2f38;
                --asps-border: rgba(255, 255, 255, 0.12);
                --asps-text: #f3f4f6;
                --asps-muted: #9ca3af;
                --asps-accent: #60a5fa;
                --asps-accent-soft: rgba(96, 165, 250, 0.16);
                --asps-accent-text: #0b1120;
                --asps-success: #4ade80;
                --asps-danger: #f87171;
                --asps-danger-soft: rgba(248, 113, 113, 0.16);
                --asps-shadow: 0 24px 56px rgba(0, 0, 0, 0.6);
            }
        }

        :host([data-theme="dark"]) {
            --asps-bg: #181a1f;
            --asps-surface: #22252c;
            --asps-surface-hover: #2b2f38;
            --asps-border: rgba(255, 255, 255, 0.12);
            --asps-text: #f3f4f6;
            --asps-muted: #9ca3af;
            --asps-accent: #60a5fa;
            --asps-accent-soft: rgba(96, 165, 250, 0.16);
            --asps-accent-text: #0b1120;
            --asps-success: #4ade80;
            --asps-danger: #f87171;
            --asps-danger-soft: rgba(248, 113, 113, 0.16);
            --asps-shadow: 0 24px 56px rgba(0, 0, 0, 0.6);
        }

        * { box-sizing: border-box; }
        [hidden] { display: none !important; }

        /* Floating Quick-Settings & Preset Dock */
        .asps-dock {
            position: fixed;
            bottom: 16px;
            inset-inline-end: 16px;
            z-index: 2147483000;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 4px;
            border-radius: 999px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
        }
        .asps-launcher {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 5px 10px;
            border-radius: 999px;
            border: none;
            background: transparent;
            color: var(--asps-text);
            font-size: 12.5px;
            font-weight: 500;
            font-family: inherit;
            cursor: pointer;
            transition: background-color 0.15s ease;
        }
        .asps-launcher:hover {
            background: var(--asps-surface);
        }
        .asps-launcher:focus-visible,
        .asps-dock-btn:focus-visible {
            outline: 2px solid var(--asps-accent);
            outline-offset: 1px;
        }
        .asps-launcher svg {
            width: 14px;
            height: 14px;
            color: var(--asps-accent);
            flex-shrink: 0;
        }
        .asps-launcher-badge {
            max-width: 210px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .asps-launcher-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: var(--asps-success);
            flex-shrink: 0;
        }
        .asps-launcher-dot.off {
            background: var(--asps-muted);
        }
        .asps-dock-sep {
            width: 1px;
            height: 18px;
            background: var(--asps-border);
            margin-inline: 1px;
        }
        .asps-dock-btn {
            min-width: 26px;
            height: 26px;
            padding: 0 7px;
            border-radius: 999px;
            border: none;
            background: transparent;
            color: var(--asps-muted);
            font-size: 12px;
            font-weight: 700;
            font-family: inherit;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            transition: background-color 0.15s ease, color 0.15s ease;
        }
        .asps-dock-btn:hover {
            background: var(--asps-surface-hover);
            color: var(--asps-text);
        }
        .asps-dock-btn[aria-pressed="true"] {
            background: var(--asps-accent);
            color: var(--asps-accent-text);
        }
        .asps-dock-btn svg {
            width: 14px;
            height: 14px;
        }

        /* Capture Popover Menu above Dock */
        .asps-capture-menu {
            position: fixed;
            bottom: 58px;
            inset-inline-end: 16px;
            z-index: 2147483002;
            display: flex;
            flex-direction: column;
            gap: 4px;
            padding: 6px;
            min-width: 210px;
            border-radius: 12px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
        }
        .asps-capture-item {
            width: 100%;
            border: none;
            background: transparent;
            color: var(--asps-text);
            text-align: start;
            padding: 8px 10px;
            border-radius: 8px;
            font-size: 12.5px;
            font-weight: 500;
            font-family: inherit;
            cursor: pointer;
        }
        .asps-capture-item:hover {
            background: var(--asps-surface-hover);
        }

        /* Toast / Status Stack */
        .asps-toast-stack {
            position: fixed;
            bottom: 64px;
            inset-inline-end: 18px;
            z-index: 2147483001;
            display: flex;
            flex-direction: column;
            gap: 8px;
            max-width: 340px;
            pointer-events: none;
        }
        .asps-toast {
            pointer-events: auto;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 14px;
            border-radius: 12px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22);
            font-size: 12.5px;
            line-height: 1.4;
        }
        .asps-toast-progress {
            display: flex;
            flex-direction: column;
            gap: 6px;
            width: 100%;
        }
        .asps-toast-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
        }
        progress.asps-progress {
            width: 100%;
            height: 5px;
            border: none;
            border-radius: 99px;
            overflow: hidden;
            background: var(--asps-surface);
            accent-color: var(--asps-accent);
        }
        progress.asps-progress::-webkit-progress-bar {
            background: var(--asps-surface);
            border-radius: 99px;
        }
        progress.asps-progress::-webkit-progress-value {
            background: var(--asps-accent);
            border-radius: 99px;
            transition: width 0.2s ease;
        }

        /* Native Top-Layer Dialogs */
        dialog.asps-dialog {
            margin: auto;
            padding: 0;
            width: min(510px, calc(100vw - 28px));
            max-height: min(88vh, 800px);
            border: 1px solid var(--asps-border);
            border-radius: 18px;
            background: var(--asps-bg);
            color: var(--asps-text);
            box-shadow: var(--asps-shadow);
            overflow: visible;
            opacity: 0;
            text-align: start;
            transition-property: opacity, transform, display, overlay;
            transition-duration: 0.22s;
            transition-timing-function: ease-out;
            transition-behavior: allow-discrete;
        }
        @media (prefers-reduced-motion: no-preference) {
            dialog.asps-dialog {
                transform: scale(0.95) translateY(6px);
            }
        }
        @media (prefers-reduced-motion: reduce) {
            dialog.asps-dialog,
            dialog.asps-dialog::backdrop {
                transition-duration: 0.08s;
            }
        }

        dialog.asps-dialog:modal {
            overscroll-behavior: contain;
        }
        dialog.asps-dialog::backdrop {
            background-color: rgba(0, 0, 0, 0);
            backdrop-filter: blur(5px);
            overflow: hidden;
            overscroll-behavior: contain;
            transition-property: background-color, display, overlay;
            transition-duration: 0.22s;
            transition-timing-function: ease-out;
            transition-behavior: allow-discrete;
        }

        dialog.asps-dialog[open] {
            display: flex;
            flex-direction: column;
        }
        dialog.asps-dialog[open]:where(:not([data-closing])) {
            opacity: 1;
        }
        @starting-style {
            dialog.asps-dialog[open]:where(:not([data-closing])) {
                opacity: 0;
            }
        }
        @media (prefers-reduced-motion: no-preference) {
            dialog.asps-dialog[open]:where(:not([data-closing])) {
                transform: scale(1) translateY(0);
            }
            @starting-style {
                dialog.asps-dialog[open]:where(:not([data-closing])) {
                    transform: scale(0.95) translateY(6px);
                }
            }
        }
        dialog.asps-dialog[open]:where(:not([data-closing]))::backdrop {
            background-color: rgba(0, 0, 0, 0.52);
        }
        @starting-style {
            dialog.asps-dialog[open]:where(:not([data-closing]))::backdrop {
                background-color: rgba(0, 0, 0, 0);
            }
        }

        .asps-dlg-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 18px 20px 14px;
            border-bottom: 1px solid var(--asps-border);
        }
        .asps-dlg-title-wrap {
            display: flex;
            align-items: center;
            gap: 10px;
        }
        .asps-dlg-icon {
            width: 34px;
            height: 34px;
            border-radius: 10px;
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        .asps-dlg-icon.danger {
            background: var(--asps-danger-soft);
            color: var(--asps-danger);
        }
        .asps-dlg-icon svg {
            width: 18px;
            height: 18px;
        }
        .asps-dlg-title {
            margin: 0;
            font-size: 16px;
            font-weight: 600;
            letter-spacing: -0.01em;
        }
        .asps-dlg-subtitle {
            margin: 2px 0 0;
            font-size: 12px;
            color: var(--asps-muted);
        }

        .asps-icon-btn {
            width: 32px;
            height: 32px;
            border-radius: 8px;
            border: 1px solid transparent;
            background: transparent;
            color: var(--asps-muted);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background-color 0.15s ease, color 0.15s ease;
        }
        .asps-icon-btn:hover {
            background: var(--asps-surface);
            color: var(--asps-text);
        }
        .asps-icon-btn:focus-visible {
            outline: 2px solid var(--asps-accent);
            outline-offset: 2px;
        }
        .asps-icon-btn svg { width: 17px; height: 17px; }

        .asps-dlg-body {
            padding: 16px 20px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 14px;
            overscroll-behavior: contain;
        }

        .asps-card {
            background: var(--asps-surface);
            border: 1px solid var(--asps-border);
            border-radius: var(--asps-radius);
            padding: 13px 14px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .asps-section-label {
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.06em;
            color: var(--asps-muted);
        }

        .asps-field {
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .asps-field-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            flex-wrap: wrap;
        }
        .asps-label {
            font-size: 13px;
            font-weight: 500;
            color: var(--asps-text);
        }

        .asps-input, .asps-select {
            width: 100%;
            padding: 9px 11px;
            border-radius: 10px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            font-size: 13.5px;
            font-family: inherit;
            transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .asps-input:focus, .asps-select:focus {
            outline: none;
            border-color: var(--asps-accent);
            box-shadow: 0 0 0 3px var(--asps-accent-soft);
        }

        .asps-combobox {
            position: relative;
        }
        .asps-dropdown {
            position: absolute;
            top: calc(100% + 4px);
            inset-inline: 0;
            max-height: 210px;
            overflow-y: auto;
            background: var(--asps-bg);
            border: 1px solid var(--asps-border);
            border-radius: 12px;
            box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
            z-index: 20;
            padding: 4px;
        }

        .asps-opt {
            width: 100%;
            border: none;
            background: transparent;
            color: var(--asps-text);
            text-align: start;
            padding: 8px 10px;
            border-radius: 8px;
            cursor: pointer;
            display: flex;
            flex-direction: column;
            gap: 2px;
            font-family: inherit;
        }
        .asps-opt:hover:not(:disabled), .asps-opt.active:not(:disabled) {
            background: var(--asps-surface-hover);
        }
        .asps-opt:disabled, .asps-opt.restricted {
            opacity: 0.52;
            cursor: not-allowed;
        }
        .asps-opt.selected {
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
        }
        .asps-opt-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            width: 100%;
        }
        .asps-badge-locked {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            padding: 2px 6px;
            border-radius: 999px;
            background: var(--asps-danger-soft);
            color: var(--asps-danger);
            flex-shrink: 0;
        }
        .asps-badge-tier {
            font-size: 10.5px;
            font-weight: 600;
            padding: 2px 8px;
            border-radius: 999px;
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
        }
        .asps-subgroup {
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            border-radius: 11px;
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .asps-subgroup-title {
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: var(--asps-accent);
        }
        .asps-scope-bar {
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            border-radius: 10px;
            padding: 8px 10px;
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .asps-select-sm {
            padding: 5px 8px;
            font-size: 12px;
            border-radius: 8px;
        }
        .asps-fallback-row {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 5px;
        }
        .asps-fallback-chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 3px 8px;
            border-radius: 999px;
            border: 1px solid var(--asps-border);
            background: var(--asps-surface);
            color: var(--asps-text);
            font-size: 11.5px;
            direction: ltr;
            unicode-bidi: isolate;
        }
        .asps-fallback-chip.restricted {
            border-color: var(--asps-danger-soft);
            color: var(--asps-muted);
            text-decoration: line-through;
        }
        .asps-fallback-rm {
            border: none;
            background: transparent;
            color: var(--asps-muted);
            cursor: pointer;
            padding: 0 2px;
            font-size: 13px;
            line-height: 1;
        }
        .asps-fallback-rm:hover {
            color: var(--asps-danger);
        }
        .asps-opt-name {
            font-size: 13px;
            font-weight: 500;
            direction: ltr;
            unicode-bidi: isolate;
        }
        .asps-opt-code {
            font-size: 11px;
            color: var(--asps-muted);
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            direction: ltr;
            unicode-bidi: isolate;
        }

        .asps-pill-row {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
        }
        .asps-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 4px 10px;
            border-radius: 999px;
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
            font-size: 12px;
            font-weight: 500;
            direction: ltr;
            unicode-bidi: isolate;
        }

        .asps-btn-row {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
        }

        .asps-segmented {
            display: inline-flex;
            padding: 3px;
            border-radius: 10px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            gap: 3px;
        }
        .asps-seg-btn {
            border: none;
            background: transparent;
            color: var(--asps-muted);
            padding: 5px 10px;
            border-radius: 7px;
            font-size: 12px;
            font-weight: 600;
            font-family: inherit;
            cursor: pointer;
            min-height: 28px;
            transition: background-color 0.15s ease, color 0.15s ease;
        }
        .asps-seg-btn:hover {
            color: var(--asps-text);
            background: var(--asps-surface-hover);
        }
        .asps-seg-btn[aria-pressed="true"] {
            background: var(--asps-accent);
            color: var(--asps-accent-text);
        }
        .asps-seg-btn[aria-pressed="true"].seg-off {
            background: var(--asps-danger);
            color: #ffffff;
        }
        .asps-seg-btn[aria-pressed="true"].seg-on {
            background: var(--asps-success);
            color: #052e16;
        }

        .asps-toggle-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            cursor: pointer;
        }
        .asps-toggle-text {
            display: flex;
            flex-direction: column;
            gap: 2px;
        }
        .asps-toggle-title {
            font-size: 13px;
            font-weight: 500;
        }
        .asps-toggle-desc {
            font-size: 11.5px;
            color: var(--asps-muted);
            line-height: 1.4;
        }
        .asps-switch {
            appearance: none;
            width: 38px;
            height: 22px;
            border-radius: 999px;
            background: var(--asps-border);
            position: relative;
            cursor: pointer;
            flex-shrink: 0;
            transition: background-color 0.18s ease;
        }
        .asps-switch::after {
            content: '';
            position: absolute;
            top: 3px;
            inset-inline-start: 3px;
            width: 16px;
            height: 16px;
            border-radius: 50%;
            background: #ffffff;
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
            transition: transform 0.18s ease;
        }
        .asps-switch:checked {
            background: var(--asps-accent);
        }
        .asps-switch:checked::after {
            transform: translateX(16px);
        }
        [dir="rtl"] .asps-switch:checked::after {
            transform: translateX(-16px);
        }

        .asps-btn {
            padding: 8px 13px;
            border-radius: 9px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            font-size: 12.5px;
            font-weight: 600;
            font-family: inherit;
            cursor: pointer;
            min-height: 32px;
            transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
        }
        .asps-btn:hover:not(:disabled) {
            background: var(--asps-surface-hover);
        }
        .asps-btn:active:not(:disabled) {
            transform: scale(0.98);
        }
        .asps-btn:disabled {
            opacity: 0.45;
            cursor: not-allowed;
        }
        .asps-btn-primary {
            background: var(--asps-accent);
            border-color: transparent;
            color: var(--asps-accent-text);
        }
        .asps-btn-primary:hover:not(:disabled) {
            filter: brightness(1.06);
            background: var(--asps-accent);
        }
        .asps-btn-danger {
            background: var(--asps-danger);
            border-color: transparent;
            color: #ffffff;
        }
        .asps-btn-danger:hover:not(:disabled) {
            filter: brightness(1.08);
            background: var(--asps-danger);
        }
        .asps-btn-sm {
            padding: 5px 10px;
            font-size: 11.5px;
            min-height: 28px;
        }

        .asps-dlg-footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 12px 20px 16px;
            border-top: 1px solid var(--asps-border);
        }
        .asps-hint {
            font-size: 11.5px;
            color: var(--asps-muted);
        }

        .asps-list {
            margin: 0;
            padding-inline-start: 18px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            font-size: 13px;
            line-height: 1.5;
            color: var(--asps-muted);
        }
        .asps-list strong { color: var(--asps-text); }

        .asps-visually-hidden:where(:not(:focus-within, :active)) {
            position: absolute !important;
            clip-path: inset(50%) !important;
            overflow: hidden !important;
            width: 1px !important;
            height: 1px !important;
            margin: -1px !important;
            padding: 0 !important;
            border: 0 !important;
            white-space: nowrap !important;
        }
        .asps-lang-grid {
            display: flex;
            flex-direction: column;
            gap: 7px;
            max-height: min(50vh, 380px);
            overflow-y: auto;
            padding-inline-end: 2px;
            overscroll-behavior: contain;
        }
        .asps-lang-card {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 11px 14px;
            border-radius: 11px;
            border: 1px solid var(--asps-border);
            background: var(--asps-surface);
            color: var(--asps-text);
            cursor: pointer;
            text-align: start;
            font-family: inherit;
            transition: border-color 0.15s ease, background-color 0.15s ease;
        }
        .asps-lang-card:hover,
        .asps-lang-card:focus-visible {
            border-color: var(--asps-accent);
            background: var(--asps-surface-hover);
            outline: none;
        }
        .asps-lang-card-meta {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .asps-lang-card-name {
            font-size: 14px;
            font-weight: 600;
        }
        .asps-lang-card-en {
            font-size: 11.5px;
            color: var(--asps-muted);
        }
        .asps-lang-card-sub {
            font-size: 11.5px;
            color: var(--asps-muted);
            text-align: end;
        }
        .asps-lang-badge {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            padding: 2px 6px;
            border-radius: 999px;
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
        }
        .asps-lang-select-wrap {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 2px 8px;
            border-radius: 10px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-muted);
        }
        .asps-lang-select-wrap svg {
            width: 15px;
            height: 15px;
            flex-shrink: 0;
        }
        .asps-lang-select {
            border: none;
            background: transparent;
            padding: 4px 2px;
            min-height: 26px;
            width: auto;
            max-width: 195px;
            font-size: 12px;
            font-weight: 600;
        }
        .asps-lang-select:focus {
            box-shadow: none;
        }

        .asps-author-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 8px 12px;
            padding: 10px 14px;
            border-radius: var(--asps-radius);
            border: 1px solid var(--asps-border);
            background: var(--asps-surface);
        }
        .asps-author-credit {
            font-size: 12px;
            font-weight: 600;
            color: var(--asps-muted);
            direction: ltr;
            unicode-bidi: isolate;
        }
        .asps-author-links {
            display: inline-flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            direction: ltr;
            unicode-bidi: isolate;
        }
        .asps-author-link {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 4px 9px;
            border-radius: 999px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            font-size: 11.5px;
            font-weight: 600;
            text-decoration: none;
            transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
        }
        .asps-author-link:hover,
        .asps-author-link:focus-visible {
            border-color: var(--asps-accent);
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
            outline: none;
        }
        .asps-author-link svg {
            width: 13px;
            height: 13px;
            flex-shrink: 0;
        }

        .asps-dlg-title-line {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
        }
        .asps-header-pill-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 4px 10px;
            border-radius: 999px;
            border: 1px solid var(--asps-border);
            background: var(--asps-surface);
            color: var(--asps-text);
            font-size: 11.5px;
            font-weight: 600;
            font-family: inherit;
            cursor: pointer;
            line-height: 1.2;
            transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
        }
        .asps-header-pill-btn:hover,
        .asps-header-pill-btn:focus-visible {
            border-color: var(--asps-accent);
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
            outline: none;
        }
        .asps-header-pill-btn svg {
            width: 13px;
            height: 13px;
            flex-shrink: 0;
        }

        .asps-feedback-dialog {
            width: min(560px, calc(100vw - 24px));
        }
        .asps-fb-form {
            display: flex;
            flex-direction: column;
            min-height: 0;
            flex: 1 1 auto;
        }
        .asps-fb-fieldset {
            border: 0;
            margin: 0;
            padding: 0;
        }
        .asps-fb-fieldset legend {
            display: block;
            width: 100%;
            padding: 0;
            margin-bottom: 6px;
        }
        .asps-sr-only {
            position: absolute !important;
            clip-path: inset(50%) !important;
            overflow: hidden !important;
            width: 1px !important;
            height: 1px !important;
            margin: -1px !important;
            padding: 0 !important;
            border: 0 !important;
            white-space: nowrap !important;
        }
        .asps-fb-type-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
        }
        .asps-fb-type-opt {
            position: relative;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 7px;
            padding: 9px 12px;
            border-radius: 10px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            min-height: 40px;
            transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
        }
        .asps-fb-type-opt:hover {
            background: var(--asps-surface-hover);
        }
        .asps-fb-type-opt:has(input:checked) {
            border-color: var(--asps-accent);
            background: var(--asps-accent-soft);
            color: var(--asps-accent);
        }
        .asps-fb-type-opt:has(input:focus-visible) {
            outline: 2px solid var(--asps-accent);
            outline-offset: 2px;
        }
        .asps-fb-type-opt svg {
            width: 15px;
            height: 15px;
            flex-shrink: 0;
        }
        .asps-fb-editor-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            flex-wrap: wrap;
        }
        .asps-fb-editor {
            min-height: 150px;
            max-height: 290px;
            overflow-y: auto;
            padding: 10px 12px;
            border-radius: 10px;
            border: 1px solid var(--asps-border);
            background: var(--asps-bg);
            color: var(--asps-text);
            font-size: 13.5px;
            font-family: inherit;
            line-height: 1.55;
            white-space: pre-wrap;
            word-break: break-word;
            overscroll-behavior: contain;
            transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .asps-fb-editor:focus {
            outline: none;
            border-color: var(--asps-accent);
            box-shadow: 0 0 0 3px var(--asps-accent-soft);
        }
        .asps-fb-editor[aria-invalid="true"],
        .asps-input[aria-invalid="true"] {
            border-color: var(--asps-danger);
        }
        .asps-fb-editor.drag-over {
            border-color: var(--asps-accent);
            background: var(--asps-accent-soft);
        }
        .asps-fb-editor.is-empty::before {
            content: attr(data-placeholder);
            color: var(--asps-muted);
            pointer-events: none;
        }
        .asps-fb-img-wrap {
            position: relative;
            display: inline-block;
            vertical-align: middle;
            margin: 6px 2px;
            max-width: 100%;
            border-radius: 8px;
            border: 1px solid var(--asps-border);
            background: var(--asps-surface);
            padding: 4px;
            user-select: none;
        }
        .asps-fb-img-wrap img {
            display: block;
            max-width: 100%;
            max-height: 220px;
            border-radius: 6px;
            object-fit: contain;
        }
        .asps-fb-img-rm {
            position: absolute;
            top: 8px;
            inset-inline-end: 8px;
            width: 24px;
            height: 24px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.25);
            background: rgba(15, 23, 42, 0.82);
            color: #ffffff;
            font-size: 15px;
            line-height: 1;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .asps-fb-img-rm:hover,
        .asps-fb-img-rm:focus-visible {
            background: var(--asps-danger);
            outline: 2px solid #ffffff;
        }
        .asps-fb-status {
            padding: 10px 12px;
            border-radius: 10px;
            border: 1px solid var(--asps-border);
            background: var(--asps-surface);
            font-size: 12.5px;
            line-height: 1.45;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .asps-fb-status.error {
            border-color: var(--asps-danger);
            background: var(--asps-danger-soft);
            color: var(--asps-danger);
        }
        .asps-fb-status.success {
            border-color: var(--asps-success);
            background: rgba(16, 185, 129, 0.12);
            color: var(--asps-success);
        }
        .asps-fb-email-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            text-decoration: none;
        }
        .asps-fb-email-btn svg,
        .asps-fb-insert-btn svg {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }
        .asps-fb-insert-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }
    `;

    function currentScope() {
        return IS_GEMINI ? 'gemini' : 'aistudio';
    }

    function activeController(scope = currentScope()) {
        return scope === 'gemini' ? GeminiApp : Defaults;
    }

    const FEEDBACK_MAX_IMAGES = 10;
    const FEEDBACK_MAX_BYTES = 4 * 1024 * 1024;

    function loadFileAsImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Could not decode image'));
            };
            img.src = url;
        });
    }

    async function compressFeedbackImage(file, imgId) {
        const img = await loadFileAsImage(file);
        const maxDim = 1400;
        let width = img.naturalWidth || img.width || 1;
        let height = img.naturalHeight || img.height || 1;
        if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let dataUrl = mimeType === 'image/png'
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.84);

        // Keep screenshots compact for Apps Script payload limits
        if (mimeType === 'image/png' && dataUrl.length > 480_000) {
            mimeType = 'image/jpeg';
            dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        }

        const commaIdx = dataUrl.indexOf(',');
        const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
        const cleanName = (file.name || `${imgId}.${mimeType === 'image/png' ? 'png' : 'jpg'}`)
            .replace(/[^\w.\-]/g, '_');

        return {
            id: imgId,
            name: cleanName,
            mimeType,
            dataUrl,
            dataBase64,
            approxBytes: Math.floor((dataBase64.length * 3) / 4)
        };
    }

    function extractFeedbackBlocks(editor, imageMap) {
        const rawBlocks = [];
        const appendText = (str) => {
            const cleaned = str.replace(/\u200B/g, '');
            if (!cleaned) return;
            const prev = rawBlocks[rawBlocks.length - 1];
            if (prev && prev.kind === 'text') {
                prev.value += cleaned;
            } else {
                rawBlocks.push({ kind: 'text', value: cleaned });
            }
        };

        const walk = (node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                appendText(node.nodeValue || '');
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;

            const tag = node.tagName;
            if (node.classList?.contains('asps-fb-img-wrap')) {
                const imgId = node.getAttribute('data-img-id');
                const meta = imgId ? imageMap.get(imgId) : null;
                if (meta) {
                    rawBlocks.push({
                        kind: 'image',
                        id: meta.id,
                        name: meta.name,
                        mimeType: meta.mimeType,
                        dataBase64: meta.dataBase64,
                        dataUrl: meta.dataUrl
                    });
                }
                return;
            }
            if (tag === 'BR') {
                appendText('\n');
                return;
            }
            const isBlock = tag === 'DIV' || tag === 'P' || tag === 'LI';
            if (isBlock && rawBlocks.length > 0) {
                const last = rawBlocks[rawBlocks.length - 1];
                if (last.kind !== 'text' || !last.value.endsWith('\n')) {
                    appendText('\n');
                }
            }
            for (const child of node.childNodes) {
                walk(child);
            }
        };

        for (const child of editor.childNodes) {
            walk(child);
        }

        // Trim leading/trailing empty whitespace blocks
        return rawBlocks.filter((b) => (b.kind === 'image') || (b.kind === 'text' && b.value.length > 0));
    }

    function buildFeedbackClipboardPayload(type, blocks, replyTo) {
        const esc = (s) => String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        const label = type === 'bug' ? 'Bug Report' : 'Suggestion';
        const htmlParts = [`<p><strong>Type:</strong> ${esc(label)}</p>`];
        const textParts = [`Type: ${label}`];
        if (replyTo) {
            htmlParts.push(`<p><strong>Reply-To:</strong> ${esc(replyTo)}</p>`);
            textParts.push(`Reply-To: ${replyTo}`);
        }
        let imgIdx = 0;
        for (const b of blocks) {
            if (b.kind === 'text') {
                htmlParts.push(`<div style="white-space:pre-wrap;">${esc(b.value)}</div>`);
                textParts.push(b.value);
            } else if (b.kind === 'image') {
                imgIdx++;
                htmlParts.push(`<p><img src="${b.dataUrl}" alt="${esc(b.name)}" style="max-width:100%;height:auto;"></p>`);
                textParts.push(`[Image ${imgIdx}: ${b.name}]`);
            }
        }
        return {
            html: htmlParts.join('\n'),
            text: textParts.join('\n\n')
        };
    }

    async function submitFeedbackToEndpoint(endpointUrl, payload) {
        if (IS_EXTENSION && EXT_API?.runtime?.sendMessage) {
            const res = await EXT_API.runtime.sendMessage({
                type: 'ASPS_SUBMIT_FEEDBACK',
                url: endpointUrl,
                payload
            });
            if (!res?.ok) {
                throw new Error(res?.error || 'Submission failed');
            }
            return res.data;
        }

        if (typeof GM_xmlhttpRequest === 'function') {
            return new Promise((resolve, reject) => {
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: endpointUrl,
                    anonymous: true,
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    data: JSON.stringify(payload),
                    onload: (resp) => {
                        let parsed = null;
                        try { parsed = JSON.parse(resp.responseText || '{}'); } catch { /* ignore */ }
                        if (resp.status >= 200 && resp.status < 300 && parsed?.ok !== false) {
                            resolve(parsed);
                        } else {
                            reject(new Error(parsed?.error || `HTTP ${resp.status}`));
                        }
                    },
                    onerror: () => reject(new Error('Network error'))
                });
            });
        }

        const resp = await fetch(endpointUrl, {
            method: 'POST',
            credentials: 'omit',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload),
            redirect: 'follow'
        });
        const parsed = await resp.json().catch(() => null);
        if (!resp.ok || parsed?.ok === false) {
            throw new Error(parsed?.error || `HTTP ${resp.status}`);
        }
        return parsed;
    }

    const UI = {
        host: null,
        shadow: null,
        dock: null,
        launcher: null,
        launcherDot: null,
        launcherBadge: null,
        dockPresetsWrap: null,
        captureMenu: null,
        toastStack: null,
        settingsDialog: null,
        feedbackDialog: null,
        accessDialog: null,
        langDialog: null,

        async ensureMounted() {
            if (this.shadow) return this.shadow;
            await waitForBody();
            if (this.shadow) return this.shadow;

            this.host = document.createElement('div');
            this.host.id = 'asps-shadow-host';
            this.shadow = this.host.attachShadow({ mode: 'open' });

            const style = document.createElement('style');
            style.textContent = UI_STYLES;
            this.shadow.appendChild(style);

            this.toastStack = el('div', { className: 'asps-toast-stack', role: 'status', 'aria-live': 'polite' });
            this.shadow.appendChild(this.toastStack);

            this.syncTheme();
            document.body.appendChild(this.host);

            document.addEventListener('click', (e) => {
                if (this.captureMenu && !this.captureMenu.hidden && !e.target.closest('#asps-shadow-host')) {
                    this.captureMenu.hidden = true;
                }
            });

            return this.shadow;
        },

        syncTheme() {
            if (!this.host) return;
            const candidates = [document.body, document.documentElement].filter(Boolean);
            for (const target of candidates) {
                const bg = getComputedStyle(target).backgroundColor;
                const m = bg.match(/[\d.]+/g);
                if (m && m.length >= 3) {
                    const alpha = m.length >= 4 ? parseFloat(m[3]) : 1;
                    if (alpha === 0) continue;
                    const lum = (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) / 255;
                    if (lum < 0.45) {
                        this.host.setAttribute('data-theme', 'dark');
                    } else {
                        this.host.removeAttribute('data-theme');
                    }
                    return;
                }
            }
        },

        async mountLauncher() {
            const settings = Store.getSettings();
            if ((!IS_AI_STUDIO && !IS_GEMINI) || !settings.showLauncher) {
                if (this.dock) this.dock.hidden = true;
                if (this.captureMenu) this.captureMenu.hidden = true;
                return;
            }
            const shadow = await this.ensureMounted();
            if (!this.dock) {
                this.launcherDot = el('span', { className: 'asps-launcher-dot' });
                this.launcherBadge = el('span', { className: 'asps-launcher-badge' });
                const sparkIcon = svgEl('0 0 24 24', [
                    { d: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z' }
                ]);
                this.launcher = el('button', {
                    type: 'button',
                    className: 'asps-launcher',
                    onClick: () => this.openSettingsModal()
                }, [sparkIcon, this.launcherDot, this.launcherBadge]);

                this.dockPresetsWrap = el('div', {
                    style: { display: 'inline-flex', alignItems: 'center', gap: '3px' }
                });

                this.captureMenu = el('div', { className: 'asps-capture-menu', hidden: true });
                this.dock = el('div', { className: 'asps-dock' }, [
                    this.launcher,
                    el('span', { className: 'asps-dock-sep' }),
                    this.dockPresetsWrap
                ]);
                shadow.appendChild(this.captureMenu);
                shadow.appendChild(this.dock);
            }
            this.dock.hidden = false;
            this.refreshLauncherText();
        },

        refreshLauncherText() {
            if (!this.dock || !this.launcherBadge || !this.launcherDot || !this.dockPresetsWrap) return;
            const scope = currentScope();
            const s = Store.getSettings();
            const list = Store.getPresetList(scope, s);
            const active = Store.getActivePreset(scope, s);
            const activeIdx = Store.getActivePresetIndex(scope, s);
            const enabled = scope === 'gemini' ? s.enableGeminiDefaults : s.enableDefaults;
            const t = Store.t();
            const lang = Store.getLang();

            this.dock.setAttribute('dir', t.dir);
            this.dock.setAttribute('lang', lang);
            this.launcher.title = t.launcherTooltip;
            this.launcherDot.className = enabled ? 'asps-launcher-dot' : 'asps-launcher-dot off';

            if (!enabled) {
                this.launcherBadge.textContent = t.launcherPaused;
            } else if (scope === 'gemini') {
                const detail = active.mode === 'task'
                    ? `${t.geminiModeTask} · ${active.modelName}`
                    : `${active.modelName} · ${active.thinkingLevel}${active.tool && active.tool !== 'none' ? ` · ${active.tool}` : ''}`;
                this.launcherBadge.textContent = `P${activeIdx + 1} · ${detail}`;
            } else {
                this.launcherBadge.textContent = `P${activeIdx + 1} · ${active.modelName} · ${active.thinkingLevel}`;
            }

            this.dockPresetsWrap.replaceChildren();
            const visibleCount = Math.min(list.length, 3);
            for (let i = 0; i < visibleCount; i++) {
                const p = list[i];
                this.dockPresetsWrap.appendChild(el('button', {
                    type: 'button',
                    className: 'asps-dock-btn',
                    'aria-pressed': i === activeIdx ? 'true' : 'false',
                    title: t.presetSwitchTooltip(i + 1, p.name),
                    textContent: String(i + 1),
                    onClick: () => activeController(scope).activatePresetByIndex(i)
                }));
            }

            if (list.length > 1) {
                const nextIcon = svgEl('0 0 24 24', [
                    { d: 'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' },
                    { d: 'M3 3v5h5' },
                    { d: 'M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16' },
                    { d: 'M16 16h5v5' }
                ]);
                this.dockPresetsWrap.appendChild(el('button', {
                    type: 'button',
                    className: 'asps-dock-btn',
                    title: t.nextPresetTooltip,
                    'aria-label': t.nextPresetTooltip,
                    onClick: () => activeController(scope).cycleNextPreset()
                }, [nextIcon]));
            }

            const saveIcon = svgEl('0 0 24 24', [
                { d: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z' },
                { tag: 'polyline', points: '17 21 17 13 7 13 7 21' },
                { tag: 'polyline', points: '7 3 7 8 15 8' }
            ]);
            this.dockPresetsWrap.appendChild(el('button', {
                type: 'button',
                className: 'asps-dock-btn',
                title: t.captureTooltip,
                'aria-label': t.captureTooltip,
                onClick: (e) => {
                    e.stopPropagation();
                    this.toggleCaptureMenu();
                }
            }, [saveIcon]));
        },

        toggleCaptureMenu() {
            if (!this.captureMenu) return;
            if (!this.captureMenu.hidden) {
                this.captureMenu.hidden = true;
                return;
            }
            const scope = currentScope();
            const t = Store.t();
            const lang = Store.getLang();
            const active = Store.getActivePreset(scope);

            this.captureMenu.setAttribute('dir', t.dir);
            this.captureMenu.setAttribute('lang', lang);
            this.captureMenu.replaceChildren(
                el('button', {
                    type: 'button',
                    className: 'asps-capture-item',
                    textContent: `${t.updateActiveFromPageBtn} (${active.name})`,
                    onClick: () => {
                        this.captureMenu.hidden = true;
                        activeController(scope).capturePageToPreset(false);
                    }
                }),
                el('button', {
                    type: 'button',
                    className: 'asps-capture-item',
                    textContent: t.saveAsNewFromPageBtn,
                    onClick: () => {
                        this.captureMenu.hidden = true;
                        activeController(scope).capturePageToPreset(true);
                    }
                })
            );
            this.captureMenu.hidden = false;
        },

        async showToast(message, durationMs = 2800, action = null) {
            await this.ensureMounted();
            const t = Store.t();
            const lang = Store.getLang();
            this.toastStack.setAttribute('dir', t.dir);
            this.toastStack.setAttribute('lang', lang);

            const children = [el('span', { textContent: message })];
            if (action) {
                children.push(el('button', {
                    type: 'button',
                    className: 'asps-btn asps-btn-sm',
                    textContent: action.label,
                    onClick: () => {
                        action.onClick();
                        toast.remove();
                    }
                }));
            }
            const toast = el('div', { className: 'asps-toast' }, children);
            this.toastStack.appendChild(toast);
            if (durationMs > 0) {
                setTimeout(() => toast.remove(), durationMs);
            }
            return toast;
        },

        async showScanToast(onCancel) {
            const shadow = await this.ensureMounted();
            const t = Store.t();
            const lang = Store.getLang();

            const label = el('span', { textContent: t.scanPreparing });
            const cancelBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.cancel,
                onClick: () => onCancel()
            });
            const progress = el('progress', { className: 'asps-progress', max: 100, value: 0 });
            const toast = el('div', {
                className: 'asps-toast',
                dir: t.dir,
                lang,
                style: {
                    position: 'fixed',
                    bottom: '64px',
                    insetInlineEnd: '18px',
                    zIndex: '2147483002',
                    width: '320px'
                }
            }, [
                el('div', { className: 'asps-toast-progress' }, [
                    el('div', { className: 'asps-toast-row' }, [label, cancelBtn]),
                    progress
                ])
            ]);
            shadow.appendChild(toast);
            return {
                update(text, pct) {
                    label.textContent = text;
                    progress.value = Math.max(0, Math.min(100, pct));
                },
                close() {
                    toast.remove();
                }
            };
        },

        async openLanguagePickerModal(onPicked) {
            const shadow = await this.ensureMounted();
            this.syncTheme();

            if (this.langDialog) {
                this.langDialog.remove();
                this.langDialog = null;
            }

            const globeIcon = svgEl('0 0 24 24', [
                { tag: 'circle', cx: '12', cy: '12', r: '10' },
                { d: 'M2 12h20' },
                { d: 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' }
            ]);

            let pickedFired = false;
            const notifyPicked = (langCode) => {
                if (pickedFired) return;
                pickedFired = true;
                if (onPicked) onPicked(langCode);
            };

            const choose = async (langCode) => {
                Store.saveSettings({ language: langCode });
                this.refreshLauncherText();
                await closeTopLayerDialog(dialog);
                notifyPicked(langCode);
            };

            const suggested = detectBrowserLanguage();
            const orderedCatalog = [
                ...LANGUAGE_CATALOG.filter((item) => item.code === suggested),
                ...LANGUAGE_CATALOG.filter((item) => item.code !== suggested && item.code === 'en'),
                ...LANGUAGE_CATALOG.filter((item) => item.code !== suggested && item.code !== 'en')
            ];

            const langSearch = el('input', {
                type: 'search',
                id: 'asps-lang-search',
                className: 'asps-input',
                placeholder: 'Search languages (e.g. English, Español, العربية, 日本語)...',
                autocomplete: 'off'
            });
            const langGrid = el('div', { className: 'asps-lang-grid' });

            const renderLangCards = (query = '') => {
                langGrid.replaceChildren();
                const q = query.trim().toLowerCase();
                const matches = q
                    ? orderedCatalog.filter((item) =>
                        item.name.toLowerCase().includes(q)
                        || item.englishName.toLowerCase().includes(q)
                        || item.code.toLowerCase().includes(q)
                        || item.sub.toLowerCase().includes(q)
                    )
                    : orderedCatalog;

                if (matches.length === 0) {
                    langGrid.appendChild(el('p', {
                        className: 'asps-hint',
                        style: { margin: '8px 2px' },
                        textContent: 'No matching language found.'
                    }));
                    return;
                }

                matches.forEach((item, idx) => {
                    const isSuggested = item.code === suggested;
                    langGrid.appendChild(el('button', {
                        type: 'button',
                        className: 'asps-lang-card',
                        dir: item.dir,
                        lang: item.code,
                        autofocus: !q && idx === 0,
                        onClick: () => choose(item.code)
                    }, [
                        el('span', { className: 'asps-lang-card-meta' }, [
                            el('span', { className: 'asps-lang-card-name', textContent: item.name }),
                            item.name !== item.englishName
                                ? el('span', { className: 'asps-lang-card-en', textContent: item.englishName })
                                : null,
                            isSuggested
                                ? el('span', { className: 'asps-lang-badge', textContent: 'Suggested' })
                                : null
                        ]),
                        el('span', { className: 'asps-lang-card-sub', textContent: item.sub })
                    ]));
                });
            };

            langSearch.addEventListener('input', () => renderLangCards(langSearch.value));
            renderLangCards();

            const dialog = el('dialog', {
                className: 'asps-dialog',
                closedby: 'closerequest',
                'aria-labelledby': 'asps-lang-title'
            }, [
                el('div', { className: 'asps-dlg-header' }, [
                    el('div', { className: 'asps-dlg-title-wrap' }, [
                        el('div', { className: 'asps-dlg-icon' }, [globeIcon]),
                        el('div', {}, [
                            el('h1', { className: 'asps-dlg-title', id: 'asps-lang-title', textContent: 'AI Studio & Gemini Power Suite' }),
                            el('p', { className: 'asps-dlg-subtitle', textContent: `Choose your preferred language (${LANGUAGE_CATALOG.length} languages available)` })
                        ])
                    ])
                ]),
                el('div', { className: 'asps-dlg-body' }, [
                    el('label', { className: 'asps-visually-hidden', for: 'asps-lang-search', textContent: 'Search languages' }),
                    langSearch,
                    langGrid
                ]),
                el('div', { className: 'asps-dlg-footer' }, [
                    el('span', { className: 'asps-hint', textContent: 'You can change this anytime in Settings.' })
                ])
            ]);

            dialog.addEventListener('cancel', () => {
                if (!Store.getSettings().language) {
                    Store.saveSettings({ language: 'en' });
                }
            });
            dialog.addEventListener('close', () => {
                notifyPicked(Store.getLang());
            });
            attachDialogBehavior(dialog);

            shadow.appendChild(dialog);
            this.langDialog = dialog;
            dialog.showModal();
        },

        async openSettingsModal(forcedScope = null) {
            const shadow = await this.ensureMounted();
            this.syncTheme();

            if (this.settingsDialog) {
                this.settingsDialog.remove();
                this.settingsDialog = null;
            }

            let settings = Store.getSettings();
            if (!settings.language) {
                settings = Store.saveSettings({ language: 'en' });
            }
            const scope = forcedScope || currentScope();
            const lang = Store.getLang();
            const t = Store.t();
            let activeCapKey = Store.getEffectiveCapKey(scope);
            let saveScope = activeCapKey ? (settings.editScopePreference === 'global' ? 'global' : 'tier') : 'global';
            let activePreset = Store.getActivePreset(scope, settings, activeCapKey);
            let knownModels = Store.getModelsForCap('aistudio', scope === 'aistudio' ? activeCapKey : Store.getEffectiveCapKey('aistudio'));
            let knownLevels = Store.getKnownLevels();
            let geminiModels = Store.getModelsForCap('gemini', scope === 'gemini' ? activeCapKey : Store.getEffectiveCapKey('gemini'));

            let dropdownOpen = false;
            let filteredModels = [...knownModels];
            let activeIndex = -1;

            function saveActivePresetPatch(patch) {
                settings = Store.updateActivePreset(scope, patch, {
                    saveScope: activeCapKey ? saveScope : 'global',
                    capKey: activeCapKey
                });
                syncPresetEditor();
            }

            function renderFallbackEditor(container, modelsList, currentFallbacks, primaryModelId, { allowChatOnly = true, isGemini = false, onUpdate }) {
                container.replaceChildren();
                const isRestricted = (m) => (isGemini ? isGeminiModelLocked(m) : isAiModelRestricted(m));
                const getId = (m) => (isGemini ? m.modeId : m.id);
                const getName = (m) => (isGemini ? m.shortName : m.name);

                const list = normalizeFallbackList(currentFallbacks);
                const chipRow = el('div', { className: 'asps-fallback-row' });
                list.forEach((fb, idx) => {
                    const live = modelsList.find((m) => getId(m) === fb.modelId);
                    const locked = modelsList.length > 0 ? (!live || isRestricted(live)) : false;
                    chipRow.appendChild(el('span', {
                        className: `asps-fallback-chip${locked ? ' restricted' : ''}`,
                        title: locked ? t.restrictedTag : fb.modelName
                    }, [
                        el('span', { textContent: `${idx + 1}. ${fb.modelName}` }),
                        el('button', {
                            type: 'button',
                            className: 'asps-fallback-rm',
                            'aria-label': `Remove ${fb.modelName}`,
                            textContent: '×',
                            onClick: () => {
                                const next = list.filter((x) => x.modelId !== fb.modelId);
                                onUpdate(next);
                            }
                        })
                    ]));
                });

                const usedIds = new Set([primaryModelId, ...list.map((x) => x.modelId)]);
                const addable = modelsList.filter((m) => {
                    if (!allowChatOnly && m.chatOnly) return false;
                    if (isRestricted(m)) return false;
                    return !usedIds.has(getId(m));
                });

                const addSelect = el('select', { className: 'asps-select asps-select-sm' }, [
                    el('option', { value: '', textContent: t.addFallbackOption, selected: true }),
                    ...addable.map((m) => el('option', { value: getId(m), textContent: getName(m) }))
                ]);
                addSelect.disabled = addable.length === 0;
                addSelect.addEventListener('change', () => {
                    const chosen = addable.find((m) => getId(m) === addSelect.value);
                    if (!chosen) return;
                    onUpdate([...list, { modelId: getId(chosen), modelName: getName(chosen) }]);
                });

                container.appendChild(el('span', { className: 'asps-hint', textContent: t.fallbackModelsLabel }));
                if (list.length > 0) container.appendChild(chipRow);
                if (addable.length > 0) container.appendChild(addSelect);
                container.appendChild(el('span', { className: 'asps-hint', textContent: t.autoFallbackNote }));
            }

            const closeIcon = svgEl('0 0 24 24', [
                { d: 'M18 6L6 18' },
                { d: 'M6 6l12 12' }
            ]);
            const headerIcon = svgEl('0 0 24 24', [
                { d: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z' }
            ]);

            const closeBtn = el('button', {
                type: 'button',
                className: 'asps-icon-btn',
                autofocus: true,
                'aria-label': t.closeSettingsAria,
                onClick: () => closeTopLayerDialog(dialog)
            }, [closeIcon]);

            // Scope Switcher (AI Studio vs Gemini) + Language Switcher
            const siteSwitcher = el('div', { className: 'asps-segmented', role: 'group' }, [
                { key: 'aistudio', label: t.siteAiStudio },
                { key: 'gemini', label: t.siteGemini }
            ].map((item) => el('button', {
                type: 'button',
                className: 'asps-seg-btn',
                'aria-pressed': scope === item.key ? 'true' : 'false',
                textContent: item.label,
                onClick: async () => {
                    if (item.key === scope) return;
                    await closeTopLayerDialog(dialog);
                    this.openSettingsModal(item.key);
                }
            })));

            const globeMiniIcon = svgEl('0 0 24 24', [
                { tag: 'circle', cx: '12', cy: '12', r: '10' },
                { d: 'M2 12h20' },
                { d: 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' }
            ]);
            const langSelect = el('select', {
                className: 'asps-select asps-select-sm asps-lang-select',
                id: 'asps-lang-select',
                'aria-label': t.langLabel
            }, LANGUAGE_CATALOG.map((item) => el('option', {
                value: item.code,
                lang: item.code,
                selected: lang === item.code,
                textContent: item.name === item.englishName ? item.name : `${item.name} (${item.englishName})`
            })));
            langSelect.addEventListener('change', async () => {
                const nextLang = langSelect.value;
                if (!nextLang || nextLang === Store.getLang()) return;
                Store.saveSettings({ language: nextLang });
                this.refreshLauncherText();
                await closeTopLayerDialog(dialog);
                this.openSettingsModal(scope);
            });
            const langSwitcher = el('div', { className: 'asps-lang-select-wrap' }, [
                el('label', { className: 'asps-visually-hidden', for: 'asps-lang-select', textContent: t.langLabel }),
                globeMiniIcon,
                langSelect
            ]);

            // Shared Preset Card controls
            const presetQuickRow = el('div', { className: 'asps-btn-row' });
            const presetSelect = el('select', { className: 'asps-select', id: 'asps-preset-select' });
            const presetNameInput = el('input', {
                type: 'text',
                className: 'asps-input',
                id: 'asps-preset-name',
                value: activePreset.name
            });
            const deletePresetBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.deletePresetBtn
            });

            // Scope / Tier bar (All accounts vs This tier only)
            const scopeBar = el('div', { className: 'asps-scope-bar' });
            const tierOverrideBadge = el('span', { className: 'asps-badge-tier', textContent: t.tierOverrideBadge });
            const resetOverrideBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.resetTierOverride,
                onClick: () => {
                    if (!activeCapKey) return;
                    settings = Store.clearTierOverride(scope, activeCapKey, activePreset.id);
                    syncPresetEditor();
                    UI.showToast(t.toastTierOverrideReset);
                    if (scope === currentScope()) activeController(scope).applyNow(true);
                }
            });
            const scopeTierBtn = el('button', {
                type: 'button',
                className: 'asps-seg-btn',
                textContent: t.scopeTierBtn,
                onClick: () => {
                    saveScope = 'tier';
                    settings = Store.saveSettings({ editScopePreference: 'tier' });
                    syncScopeBar();
                }
            });
            const scopeGlobalBtn = el('button', {
                type: 'button',
                className: 'asps-seg-btn',
                textContent: t.scopeGlobalBtn,
                onClick: () => {
                    saveScope = 'global';
                    settings = Store.saveSettings({ editScopePreference: 'global' });
                    syncScopeBar();
                }
            });
            const scopeHint = el('span', { className: 'asps-hint' });
            scopeBar.append(
                el('div', { className: 'asps-field-head' }, [
                    el('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
                        el('span', { className: 'asps-label', textContent: t.scopeLabel }),
                        tierOverrideBadge,
                        resetOverrideBtn
                    ]),
                    el('div', { className: 'asps-segmented', role: 'group', 'aria-label': t.scopeLabel }, [
                        scopeTierBtn,
                        scopeGlobalBtn
                    ])
                ]),
                scopeHint
            );

            function syncScopeBar() {
                if (!activeCapKey) {
                    scopeBar.hidden = true;
                    return;
                }
                scopeBar.hidden = false;
                const snap = Store.getCapSnapshot(scope, activeCapKey);
                const unlockedCount = snap?.unlockedCount ?? 0;
                scopeTierBtn.setAttribute('aria-pressed', saveScope === 'tier' ? 'true' : 'false');
                scopeGlobalBtn.setAttribute('aria-pressed', saveScope === 'global' ? 'true' : 'false');
                scopeHint.textContent = saveScope === 'tier' ? t.scopeTierDesc(unlockedCount) : t.scopeGlobalDesc;
                const hasOverride = Boolean(activePreset?._hasTierOverride);
                tierOverrideBadge.hidden = !hasOverride;
                resetOverrideBtn.hidden = !hasOverride;
            }

            // AI Studio controls
            const searchInput = el('input', {
                type: 'text',
                className: 'asps-input',
                id: 'asps-model-search',
                placeholder: t.searchPlaceholder,
                autocomplete: 'off',
                'aria-autocomplete': 'list',
                'aria-expanded': 'false'
            });
            const dropdown = el('div', { className: 'asps-dropdown', role: 'listbox', hidden: true });
            const selectedPill = el('span', { className: 'asps-pill', textContent: activePreset.modelName });
            const selectedRestrictedBadge = el('span', { className: 'asps-badge-locked', textContent: t.restrictedTag, hidden: true });
            const aiFallbackWrap = el('div', { className: 'asps-field' });
            const thinkingSelect = el('select', { className: 'asps-select', id: 'asps-thinking-select' });
            const scanBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.scanAll
            });
            const refreshAiModelsBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.refreshList
            });
            const groundingButtons = [
                { val: 'default', label: t.groundingDefault, extraClass: '' },
                { val: 'on', label: t.groundingOn, extraClass: 'seg-on' },
                { val: 'off', label: t.groundingOff, extraClass: 'seg-off' }
            ].map((item) => el('button', {
                type: 'button',
                className: `asps-seg-btn ${item.extraClass}`.trim(),
                'aria-pressed': activePreset.groundingMode === item.val ? 'true' : 'false',
                textContent: item.label,
                onClick: () => {
                    saveActivePresetPatch({ groundingMode: item.val });
                    if (IS_AI_STUDIO && item.val !== 'default') {
                        Defaults.applyGrounding(item.val);
                    }
                }
            }));

            // Gemini controls
            const geminiModeButtons = [
                { val: 'chat', label: t.geminiModeChat },
                { val: 'task', label: t.geminiModeTask }
            ].map((item) => el('button', {
                type: 'button',
                className: 'asps-seg-btn',
                'aria-pressed': activePreset.mode === item.val ? 'true' : 'false',
                textContent: item.label,
                onClick: () => {
                    saveActivePresetPatch({ mode: item.val });
                    if (IS_GEMINI) GeminiApp.applyNow(true);
                }
            }));

            const geminiChatModelSelect = el('select', { className: 'asps-select', id: 'asps-gemini-chat-model' });
            const geminiChatFallbackWrap = el('div', { className: 'asps-field' });
            const geminiTaskModelSelect = el('select', { className: 'asps-select', id: 'asps-gemini-task-model' });
            const geminiTaskFallbackWrap = el('div', { className: 'asps-field' });
            const geminiThinkingWrap = el('div', { className: 'asps-field' });
            const geminiThinkingSelect = el('select', { className: 'asps-select', id: 'asps-gemini-thinking' },
                GEMINI_THINKING_LEVELS.map((lvl) => el('option', { value: lvl, textContent: lvl }))
            );
            const geminiToolWrap = el('div', { className: 'asps-field' });
            const geminiToolSelect = el('select', { className: 'asps-select', id: 'asps-gemini-tool' },
                GEMINI_TOOLS.map((tool) => el('option', {
                    value: tool,
                    textContent: tool === 'none' ? t.geminiToolNone : tool
                }))
            );
            const geminiPiWrap = el('div', { className: 'asps-field-head' });
            const geminiPiButtons = [
                { val: 'default', label: t.groundingDefault, extraClass: '' },
                { val: 'on', label: t.groundingOn, extraClass: 'seg-on' },
                { val: 'off', label: t.groundingOff, extraClass: 'seg-off' }
            ].map((item) => el('button', {
                type: 'button',
                className: `asps-seg-btn ${item.extraClass}`.trim(),
                'aria-pressed': activePreset.personalIntelligence === item.val ? 'true' : 'false',
                textContent: item.label,
                onClick: () => {
                    saveActivePresetPatch({ personalIntelligence: item.val });
                    if (IS_GEMINI) GeminiApp.applyNow(true);
                }
            }));

            const refreshGeminiModelsBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.refreshList
            });

            const taskSwitchBehaviorSelect = el('select', { className: 'asps-select', style: { width: '195px' } }, [
                el('option', { value: 'keep', textContent: t.geminiKeepCurrent }),
                el('option', { value: 'default', textContent: t.geminiSwitchToTaskDefault })
            ]);
            const chatSwitchBehaviorSelect = el('select', { className: 'asps-select', style: { width: '195px' } }, [
                el('option', { value: 'keep', textContent: t.geminiKeepCurrent }),
                el('option', { value: 'default', textContent: t.geminiSwitchToChatDefault })
            ]);

            function populateGeminiModelDropdowns() {
                const buildModelOptions = (selectEl, selectedId, selectedName, allowChatOnly) => {
                    selectEl.replaceChildren();
                    let foundSelected = false;
                    for (const m of geminiModels) {
                        if (!allowChatOnly && m.chatOnly) continue;
                        const locked = isGeminiModelLocked(m);
                        const baseText = m.label === m.shortName ? m.label : `${m.shortName} (${m.label})`;
                        const isSelected = m.modeId === selectedId;
                        if (isSelected) foundSelected = true;
                        selectEl.appendChild(el('option', {
                            value: m.modeId,
                            textContent: locked ? `${baseText} — ${t.restrictedTag}` : baseText,
                            disabled: locked,
                            selected: isSelected
                        }));
                    }
                    if (!foundSelected && selectedId) {
                        selectEl.appendChild(el('option', {
                            value: selectedId,
                            textContent: `${selectedName || selectedId} — ${t.restrictedTag}`,
                            disabled: true,
                            selected: true
                        }));
                    }
                };

                buildModelOptions(geminiChatModelSelect, activePreset.chatModelId, activePreset.chatModelName, true);
                buildModelOptions(geminiTaskModelSelect, activePreset.taskModelId, activePreset.taskModelName, false);
                taskSwitchBehaviorSelect.value = settings.geminiTaskSwitchBehavior === 'default' ? 'default' : 'keep';
                chatSwitchBehaviorSelect.value = settings.geminiChatSwitchBehavior === 'default' ? 'default' : 'keep';
            }

            taskSwitchBehaviorSelect.addEventListener('change', () => {
                settings = Store.saveSettings({ geminiTaskSwitchBehavior: taskSwitchBehaviorSelect.value });
            });
            chatSwitchBehaviorSelect.addEventListener('change', () => {
                settings = Store.saveSettings({ geminiChatSwitchBehavior: chatSwitchBehaviorSelect.value });
            });

            geminiChatModelSelect.addEventListener('change', () => {
                const chosen = geminiModels.find((m) => m.modeId === geminiChatModelSelect.value);
                if (!chosen || isGeminiModelLocked(chosen)) return;
                saveActivePresetPatch({
                    chatModelId: chosen.modeId,
                    chatModelName: chosen.shortName
                });
                if (IS_GEMINI && GeminiApp.getCurrentMode() === 'chat') GeminiApp.applyNow(true);
            });

            geminiTaskModelSelect.addEventListener('change', () => {
                const chosen = geminiModels.find((m) => m.modeId === geminiTaskModelSelect.value);
                if (!chosen || isGeminiModelLocked(chosen)) return;
                saveActivePresetPatch({
                    taskModelId: chosen.modeId,
                    taskModelName: chosen.shortName
                });
                if (IS_GEMINI && GeminiApp.getCurrentMode() === 'task') GeminiApp.applyNow(true);
            });

            geminiThinkingSelect.addEventListener('change', () => {
                saveActivePresetPatch({ thinkingLevel: geminiThinkingSelect.value });
                if (IS_GEMINI && GeminiApp.getCurrentMode() === 'chat') GeminiApp.applyNow(true);
            });

            geminiToolSelect.addEventListener('change', () => {
                saveActivePresetPatch({ tool: geminiToolSelect.value });
                if (IS_GEMINI && GeminiApp.getCurrentMode() === 'chat') GeminiApp.applyNow(true);
            });

            refreshGeminiModelsBtn.addEventListener('click', async () => {
                if (!IS_GEMINI) return;
                refreshGeminiModelsBtn.disabled = true;
                refreshGeminiModelsBtn.textContent = t.loading;
                const list = await GeminiApp.scrapeModels();
                if (list.length > 0) {
                    activeCapKey = Store.getEffectiveCapKey('gemini');
                    if (activeCapKey && saveScope === 'global' && settings.editScopePreference !== 'global') {
                        saveScope = 'tier';
                    }
                    geminiModels = list;
                    syncPresetEditor();
                    UI.showToast(t.toastModelsLoaded(list.length));
                } else {
                    UI.showToast(t.toastModelsFailed);
                }
                refreshGeminiModelsBtn.disabled = false;
                refreshGeminiModelsBtn.textContent = t.refreshList;
            });

            function setDropdownOpen(open) {
                dropdownOpen = open;
                dropdown.hidden = !open;
                searchInput.setAttribute('aria-expanded', open ? 'true' : 'false');
                if (!open) activeIndex = -1;
            }

            function renderThinkingOptions(modelId, selectedLevel, loading = false) {
                thinkingSelect.replaceChildren();
                if (loading) {
                    thinkingSelect.appendChild(el('option', { value: '', textContent: t.detectingLevels }));
                    return;
                }
                const levels = knownLevels[modelId] || [];
                if (levels.length === 0) {
                    thinkingSelect.appendChild(el('option', {
                        value: selectedLevel || '',
                        textContent: selectedLevel
                            ? `${selectedLevel} ${t.levelsSavedSuffix}`
                            : t.levelsUnknown
                    }));
                    return;
                }
                for (const lvl of levels) {
                    const opt = el('option', { value: lvl, textContent: lvl });
                    if (lvl === selectedLevel) opt.selected = true;
                    thinkingSelect.appendChild(opt);
                }
                if (!levels.includes(selectedLevel) && levels.length > 0) {
                    thinkingSelect.value = levels[0];
                    settings = Store.updateActivePreset('aistudio', { thinkingLevel: levels[0] }, {
                        saveScope: activeCapKey ? saveScope : 'global',
                        capKey: activeCapKey
                    });
                    activePreset = Store.getActivePreset('aistudio', settings, activeCapKey);
                    UI.refreshLauncherText();
                }
            }

            function syncPresetEditor() {
                settings = Store.getSettings();
                const list = Store.getPresetList(scope, settings);
                activeCapKey = Store.getEffectiveCapKey(scope);
                activePreset = Store.getActivePreset(scope, settings, activeCapKey);
                const activeIdx = Store.getActivePresetIndex(scope, settings);

                presetQuickRow.replaceChildren();
                const quickCount = Math.min(list.length, 3);
                for (let i = 0; i < quickCount; i++) {
                    const p = list[i];
                    presetQuickRow.appendChild(el('button', {
                        type: 'button',
                        className: `asps-btn asps-btn-sm${i === activeIdx ? ' asps-btn-primary' : ''}`,
                        'aria-pressed': i === activeIdx ? 'true' : 'false',
                        textContent: `${i + 1}`,
                        title: p.name,
                        onClick: () => selectPresetInModal(i)
                    }));
                }
                if (list.length > 1) {
                    presetQuickRow.appendChild(el('button', {
                        type: 'button',
                        className: 'asps-btn asps-btn-sm',
                        textContent: t.nextPresetBtn,
                        onClick: () => selectPresetInModal((activeIdx + 1) % list.length)
                    }));
                }

                presetSelect.replaceChildren();
                list.forEach((p, idx) => {
                    const effective = Store.getActivePreset(scope, {
                        ...settings,
                        [scope === 'gemini' ? 'geminiActivePresetId' : 'activePresetId']: p.id
                    }, activeCapKey);
                    const summary = getModelDisplaySummary(scope, effective);
                    presetSelect.appendChild(el('option', {
                        value: String(idx),
                        textContent: `${idx + 1}. ${effective.name}${idx === 0 ? ` (${t.presetDefaultBadge})` : ''} — ${summary}`,
                        selected: idx === activeIdx
                    }));
                });

                presetNameInput.value = activePreset.name;
                deletePresetBtn.disabled = activeIdx === 0 || list.length <= 1;
                syncScopeBar();

                if (scope === 'gemini') {
                    geminiModels = Store.getModelsForCap('gemini', activeCapKey);
                    geminiModeButtons.forEach((b, idx) => {
                        b.setAttribute('aria-pressed', ['chat', 'task'][idx] === activePreset.mode ? 'true' : 'false');
                    });
                    populateGeminiModelDropdowns();
                    renderFallbackEditor(geminiChatFallbackWrap, geminiModels, activePreset.chatFallbackModels, activePreset.chatModelId, {
                        allowChatOnly: true,
                        isGemini: true,
                        onUpdate: (next) => saveActivePresetPatch({ chatFallbackModels: next })
                    });
                    renderFallbackEditor(geminiTaskFallbackWrap, geminiModels, activePreset.taskFallbackModels, activePreset.taskModelId, {
                        allowChatOnly: false,
                        isGemini: true,
                        onUpdate: (next) => saveActivePresetPatch({ taskFallbackModels: next })
                    });
                    geminiThinkingSelect.value = activePreset.thinkingLevel || 'Low';
                    geminiToolSelect.value = activePreset.tool || 'none';
                    const piVals = ['default', 'on', 'off'];
                    geminiPiButtons.forEach((b, idx) => {
                        b.setAttribute('aria-pressed', piVals[idx] === activePreset.personalIntelligence ? 'true' : 'false');
                    });
                } else {
                    knownModels = Store.getModelsForCap('aistudio', activeCapKey);
                    selectedPill.textContent = activePreset.modelName;
                    const curLiveModel = knownModels.find((m) => m.id === activePreset.modelId);
                    const isUnavailable = knownModels.length > 0 && (!curLiveModel || isAiModelRestricted(curLiveModel));
                    selectedRestrictedBadge.textContent = (curLiveModel?.paid && !Store.isPaidAllowedForAccount('aistudio'))
                        ? `${t.paidTag} · ${t.restrictedTag}`
                        : t.restrictedTag;
                    selectedRestrictedBadge.hidden = !isUnavailable;
                    renderFallbackEditor(aiFallbackWrap, knownModels, activePreset.fallbackModels, activePreset.modelId, {
                        allowChatOnly: true,
                        isGemini: false,
                        onUpdate: (next) => saveActivePresetPatch({ fallbackModels: next })
                    });
                    renderThinkingOptions(activePreset.modelId, activePreset.thinkingLevel);
                    const gVals = ['default', 'on', 'off'];
                    groundingButtons.forEach((b, idx) => {
                        b.setAttribute('aria-pressed', gVals[idx] === activePreset.groundingMode ? 'true' : 'false');
                    });
                }

                UI.refreshLauncherText();
            }

            function selectPresetInModal(idx) {
                const res = Store.switchToPresetIndex(scope, idx);
                if (!res) return;
                syncPresetEditor();
                if (scope === currentScope()) {
                    activeController(scope).applyNow(true);
                }
            }

            presetSelect.addEventListener('change', () => {
                selectPresetInModal(parseInt(presetSelect.value, 10));
            });

            presetNameInput.addEventListener('input', () => {
                const val = presetNameInput.value.trim();
                if (val) {
                    Store.updateActivePreset(scope, { name: val }, { saveScope: 'global' });
                    const idx = Store.getActivePresetIndex(scope);
                    const p = Store.getActivePreset(scope);
                    if (presetSelect.options[idx]) {
                        const summary = getModelDisplaySummary(scope, p);
                        presetSelect.options[idx].textContent = `${idx + 1}. ${p.name}${idx === 0 ? ` (${t.presetDefaultBadge})` : ''} — ${summary}`;
                    }
                    UI.refreshLauncherText();
                }
            });

            const newPresetBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.newPresetBtn,
                onClick: () => {
                    const res = Store.addPreset(scope);
                    syncPresetEditor();
                    UI.showToast(t.toastPresetCreated(res.preset.name));
                }
            });

            const canCaptureThisScope = (scope === 'aistudio' && IS_AI_STUDIO) || (scope === 'gemini' && IS_GEMINI);
            const captureToActiveBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.saveFromPageBtn,
                onClick: () => {
                    activeController(scope).capturePageToPreset(false);
                    syncPresetEditor();
                }
            });
            const captureAsNewBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.saveAsNewFromPageBtn,
                onClick: () => {
                    activeController(scope).capturePageToPreset(true);
                    syncPresetEditor();
                }
            });

            deletePresetBtn.addEventListener('click', () => {
                Store.deletePreset(scope, activePreset.id);
                syncPresetEditor();
                UI.showToast(t.toastPresetDeleted);
            });

            function renderModelList(list) {
                dropdown.replaceChildren();
                if (list.length === 0) {
                    dropdown.appendChild(el('div', {
                        className: 'asps-hint',
                        style: { padding: '10px' },
                        textContent: IS_AI_STUDIO ? t.noModelsOnPage : t.openAiStudioForModels
                    }));
                    return;
                }
                list.forEach((m, idx) => {
                    const restricted = isAiModelRestricted(m);
                    const item = el('button', {
                        type: 'button',
                        role: 'option',
                        disabled: restricted,
                        'aria-disabled': restricted ? 'true' : undefined,
                        className: `asps-opt${m.id === activePreset.modelId ? ' selected' : ''}${idx === activeIndex ? ' active' : ''}${restricted ? ' restricted' : ''}`,
                        onClick: () => {
                            if (!restricted) pickAiModel(m);
                        }
                    }, [
                        el('span', { className: 'asps-opt-head' }, [
                            el('span', { className: 'asps-opt-name', textContent: m.name }),
                            restricted
                                ? el('span', {
                                    className: 'asps-badge-locked',
                                    textContent: (m.paid && !Store.isPaidAllowedForAccount('aistudio'))
                                        ? `${t.paidTag} · ${t.restrictedTag}`
                                        : t.restrictedTag
                                })
                                : null
                        ]),
                        el('span', { className: 'asps-opt-code', textContent: m.code })
                    ]);
                    dropdown.appendChild(item);
                });
            }

            async function pickAiModel(model) {
                if (!model || isAiModelRestricted(model)) return;
                saveActivePresetPatch({
                    modelName: model.name,
                    modelId: model.id
                });
                searchInput.value = '';
                setDropdownOpen(false);

                const existingLevels = knownLevels[model.id] || [];
                if (existingLevels.length > 0 || !IS_AI_STUDIO) {
                    if (IS_AI_STUDIO) Defaults.applyNow(true);
                } else {
                    renderThinkingOptions(model.id, activePreset.thinkingLevel, true);
                    await Defaults.applyNow(true);
                    knownLevels = Store.getKnownLevels();
                    syncPresetEditor();
                }
            }

            function moveActiveIndex(delta) {
                if (filteredModels.length === 0) return;
                for (let step = 1; step <= filteredModels.length; step++) {
                    const next = (activeIndex + delta * step + filteredModels.length) % filteredModels.length;
                    if (!isAiModelRestricted(filteredModels[next])) {
                        activeIndex = next;
                        renderModelList(filteredModels);
                        return;
                    }
                }
            }

            searchInput.addEventListener('click', () => {
                filteredModels = [...knownModels];
                renderModelList(filteredModels);
                setDropdownOpen(true);
            });
            searchInput.addEventListener('input', () => {
                const q = searchInput.value.toLowerCase().trim();
                filteredModels = knownModels.filter(
                    (m) => m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q)
                );
                activeIndex = filteredModels.findIndex((m) => !isAiModelRestricted(m));
                renderModelList(filteredModels);
                setDropdownOpen(true);
            });
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && dropdownOpen) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDropdownOpen(false);
                    return;
                }
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!dropdownOpen) {
                        filteredModels = [...knownModels];
                        setDropdownOpen(true);
                    }
                    moveActiveIndex(1);
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    moveActiveIndex(-1);
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const list = filteredModels.length > 0 ? filteredModels : knownModels;
                    const target = (activeIndex >= 0 ? list[activeIndex] : null) || list.find((m) => !isAiModelRestricted(m));
                    if (target && !isAiModelRestricted(target)) pickAiModel(target);
                }
            });

            thinkingSelect.addEventListener('change', () => {
                saveActivePresetPatch({ thinkingLevel: thinkingSelect.value });
                if (IS_AI_STUDIO) Defaults.applyNow(true);
            });

            refreshAiModelsBtn.addEventListener('click', async () => {
                if (!IS_AI_STUDIO) return;
                refreshAiModelsBtn.disabled = true;
                refreshAiModelsBtn.textContent = t.loading;
                const models = await Defaults.scrapeModels();
                if (models.length > 0) {
                    activeCapKey = Store.getEffectiveCapKey('aistudio');
                    if (activeCapKey && saveScope === 'global' && settings.editScopePreference !== 'global') {
                        saveScope = 'tier';
                    }
                    knownModels = models;
                    filteredModels = [...models];
                    syncPresetEditor();
                    renderModelList(filteredModels);
                    setDropdownOpen(true);
                    UI.showToast(t.toastModelsLoaded(models.length));
                } else {
                    UI.showToast(t.toastModelsFailed);
                }
                refreshAiModelsBtn.disabled = false;
                refreshAiModelsBtn.textContent = t.refreshList;
            });

            scanBtn.addEventListener('click', async () => {
                if (!IS_AI_STUDIO) return;
                await closeTopLayerDialog(dialog);
                const res = await Defaults.scanAllModels();
                if (res?.success) {
                    UI.showToast(t.toastScanDone(res.count));
                }
            });

            const makeToggle = (labelText, descText, key, onToggle) => {
                const input = el('input', {
                    type: 'checkbox',
                    className: 'asps-switch',
                    checked: Boolean(settings[key]),
                    onChange: () => {
                        settings = Store.saveSettings({ [key]: input.checked });
                        UI.refreshLauncherText();
                        if (onToggle) onToggle(input.checked);
                    }
                });
                return el('label', { className: 'asps-toggle-row' }, [
                    el('span', { className: 'asps-toggle-text' }, [
                        el('span', { className: 'asps-toggle-title', textContent: labelText }),
                        el('span', { className: 'asps-toggle-desc', textContent: descText })
                    ]),
                    input
                ]);
            };

            const groundingRow = el('div', { className: 'asps-field' }, [
                el('div', { className: 'asps-field-head' }, [
                    el('span', { className: 'asps-label', textContent: t.groundingTitle }),
                    el('div', { className: 'asps-segmented', role: 'group', 'aria-label': t.groundingTitle }, groundingButtons)
                ]),
                el('span', { className: 'asps-toggle-desc', textContent: t.groundingDesc })
            ]);

            // Assemble scope-specific defaults card
            let defaultsCard;
            if (scope === 'gemini') {
                geminiThinkingWrap.append(
                    el('label', { className: 'asps-label', for: 'asps-gemini-thinking', textContent: t.thinkingLabel }),
                    geminiThinkingSelect
                );
                geminiToolWrap.append(
                    el('label', { className: 'asps-label', for: 'asps-gemini-tool', textContent: t.geminiToolLabel }),
                    geminiToolSelect
                );
                geminiPiWrap.append(
                    el('span', { className: 'asps-label', textContent: t.geminiPersonalIntelLabel }),
                    el('div', { className: 'asps-segmented', role: 'group', 'aria-label': t.geminiPersonalIntelLabel }, geminiPiButtons)
                );

                defaultsCard = el('div', { className: 'asps-card' }, [
                    el('div', { className: 'asps-section-label', textContent: t.secGeminiDefaults }),
                    makeToggle(t.enableGeminiTitle, t.enableGeminiDesc, 'enableGeminiDefaults'),
                    scopeBar,
                    el('div', { className: 'asps-field-head' }, [
                        el('span', { className: 'asps-label', textContent: t.geminiModeLabel }),
                        el('div', { className: 'asps-segmented', role: 'group', 'aria-label': t.geminiModeLabel }, geminiModeButtons)
                    ]),
                    el('div', { className: 'asps-subgroup' }, [
                        el('div', { className: 'asps-field-head' }, [
                            el('span', { className: 'asps-subgroup-title', textContent: t.geminiChatDefaultTitle }),
                            IS_GEMINI ? refreshGeminiModelsBtn : null
                        ]),
                        el('div', { className: 'asps-field' }, [
                            el('label', { className: 'asps-label', for: 'asps-gemini-chat-model', textContent: t.defaultModelLabel }),
                            geminiChatModelSelect
                        ]),
                        geminiChatFallbackWrap,
                        geminiThinkingWrap,
                        geminiToolWrap,
                        geminiPiWrap
                    ]),
                    el('div', { className: 'asps-subgroup' }, [
                        el('span', { className: 'asps-subgroup-title', textContent: t.geminiTaskDefaultTitle }),
                        el('div', { className: 'asps-field' }, [
                            el('label', { className: 'asps-label', for: 'asps-gemini-task-model', textContent: t.defaultModelLabel }),
                            geminiTaskModelSelect
                        ]),
                        geminiTaskFallbackWrap
                    ]),
                    el('div', { className: 'asps-field-head' }, [
                        el('span', { className: 'asps-label', textContent: t.geminiTaskSwitchLabel }),
                        taskSwitchBehaviorSelect
                    ]),
                    el('div', { className: 'asps-field-head' }, [
                        el('span', { className: 'asps-label', textContent: t.geminiChatSwitchLabel }),
                        chatSwitchBehaviorSelect
                    ]),
                    makeToggle(t.stickyTitle, t.stickyDesc, 'stickySync'),
                    makeToggle(t.showLauncherTitle, t.showLauncherDesc, 'showLauncher', () => UI.mountLauncher())
                ]);
            } else {
                defaultsCard = el('div', { className: 'asps-card' }, [
                    el('div', { className: 'asps-section-label', textContent: t.secDefaults }),
                    makeToggle(t.enableDefaultsTitle, t.enableDefaultsDesc, 'enableDefaults'),
                    scopeBar,
                    el('div', { className: 'asps-field' }, [
                        el('div', { className: 'asps-field-head' }, [
                            el('label', { className: 'asps-label', for: 'asps-model-search', textContent: t.defaultModelLabel }),
                            IS_AI_STUDIO ? refreshAiModelsBtn : null
                        ]),
                        el('div', { className: 'asps-combobox' }, [searchInput, dropdown]),
                        el('div', { className: 'asps-pill-row' }, [selectedPill, selectedRestrictedBadge])
                    ]),
                    aiFallbackWrap,
                    el('div', { className: 'asps-field' }, [
                        el('div', { className: 'asps-field-head' }, [
                            el('label', { className: 'asps-label', for: 'asps-thinking-select', textContent: t.thinkingLabel }),
                            IS_AI_STUDIO ? scanBtn : null
                        ]),
                        thinkingSelect
                    ]),
                    groundingRow,
                    (() => {
                        const paidInput = el('input', {
                            type: 'checkbox',
                            className: 'asps-switch',
                            checked: Store.isPaidAllowedForAccount('aistudio'),
                            onChange: () => {
                                settings = Store.setPaidAllowedForAccount(paidInput.checked, 'aistudio');
                                activeCapKey = Store.getEffectiveCapKey('aistudio');
                                syncPresetEditor();
                                filteredModels = [...knownModels];
                                if (dropdownOpen) renderModelList(filteredModels);
                            }
                        });
                        return el('label', { className: 'asps-toggle-row' }, [
                            el('span', { className: 'asps-toggle-text' }, [
                                el('span', { className: 'asps-toggle-title', textContent: t.allowPaidTitle }),
                                el('span', { className: 'asps-toggle-desc', textContent: t.allowPaidDesc })
                            ]),
                            paidInput
                        ]);
                    })(),
                    makeToggle(t.stickyTitle, t.stickyDesc, 'stickySync'),
                    makeToggle(t.showLauncherTitle, t.showLauncherDesc, 'showLauncher', () => UI.mountLauncher())
                ]);
            }

            const clearCacheBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm',
                textContent: t.clearCache,
                onClick: () => {
                    Store.clearAccountCache();
                    UI.showToast(t.toastCacheCleared);
                }
            });

            const applyNowBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-primary',
                textContent: (scope === currentScope()) ? t.applyNow : t.done,
                onClick: async () => {
                    if (scope === currentScope()) {
                        await activeController(scope).applyNow(true);
                    }
                    closeTopLayerDialog(dialog);
                }
            });

            const authorIcon = (id) => {
                if (id === 'linkedin') {
                    return svgEl('0 0 24 24', [
                        { d: 'M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z' },
                        { tag: 'rect', width: '4', height: '12', x: '2', y: '9' },
                        { tag: 'circle', cx: '4', cy: '4', r: '2' }
                    ]);
                }
                if (id === 'github') {
                    return svgEl('0 0 24 24', [
                        { d: 'M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4' },
                        { d: 'M9 18c-4.51 2-5-2-7-2' }
                    ]);
                }
                if (id === 'x') {
                    return svgEl('0 0 24 24', [
                        { d: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z' }
                    ], { fill: 'currentColor', stroke: 'none' });
                }
                return svgEl('0 0 24 24', [
                    { d: 'M22.539 8.242H1.46V5.406h21.08v2.836zM1.46 10.812V24L12 18.11 22.54 24V10.812H1.46zM22.54 0H1.46v2.836h21.08V0z' }
                ], { fill: 'currentColor', stroke: 'none' });
            };

            const feedbackIcon = svgEl('0 0 24 24', [
                { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
                { d: 'M12 7v4' },
                { d: 'M12 15h.01' }
            ]);
            const feedbackHeaderBtn = el('button', {
                type: 'button',
                className: 'asps-header-pill-btn',
                onClick: () => this.openFeedbackModal(scope)
            }, [feedbackIcon, el('span', { textContent: t.feedbackBtn })]);

            const authorBar = el('div', { className: 'asps-author-bar' }, [
                el('span', { className: 'asps-author-credit', textContent: AUTHOR_INFO.label }),
                el('div', { className: 'asps-author-links' }, AUTHOR_INFO.links.map((lnk) => el('a', {
                    className: 'asps-author-link',
                    href: lnk.url,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    title: lnk.title || lnk.label
                }, [authorIcon(lnk.id), el('span', { textContent: lnk.label })])))
            ]);

            const dialog = el('dialog', {
                className: 'asps-dialog',
                closedby: 'any',
                dir: t.dir,
                lang,
                'aria-labelledby': 'asps-settings-title'
            }, [
                el('div', { className: 'asps-dlg-header' }, [
                    el('div', { className: 'asps-dlg-title-wrap' }, [
                        el('div', { className: 'asps-dlg-icon' }, [headerIcon]),
                        el('div', {}, [
                            el('div', { className: 'asps-dlg-title-line' }, [
                                el('h1', { className: 'asps-dlg-title', id: 'asps-settings-title', textContent: t.appTitle }),
                                feedbackHeaderBtn
                            ]),
                            el('p', { className: 'asps-dlg-subtitle', textContent: scope === 'gemini' ? t.subtitleGemini : t.subtitleAi })
                        ])
                    ]),
                    closeBtn
                ]),

                el('div', { className: 'asps-dlg-body' }, [
                    el('div', { className: 'asps-field-head', style: { paddingInline: '2px' } }, [
                        siteSwitcher,
                        langSwitcher
                    ]),

                    el('div', { className: 'asps-card' }, [
                        el('div', { className: 'asps-field-head' }, [
                            el('div', { className: 'asps-section-label', textContent: t.secPresets }),
                            presetQuickRow
                        ]),
                        el('div', { className: 'asps-field' }, [
                            el('label', { className: 'asps-label', for: 'asps-preset-select', textContent: t.activePresetLabel }),
                            presetSelect
                        ]),
                        el('div', { className: 'asps-field' }, [
                            el('label', { className: 'asps-label', for: 'asps-preset-name', textContent: t.presetNameLabel }),
                            presetNameInput
                        ]),
                        el('div', { className: 'asps-btn-row' }, [
                            newPresetBtn,
                            canCaptureThisScope ? captureToActiveBtn : null,
                            canCaptureThisScope ? captureAsNewBtn : null,
                            deletePresetBtn
                        ]),
                        el('span', { className: 'asps-hint', textContent: t.presetShortcutsHint })
                    ]),

                    defaultsCard,

                    el('div', { className: 'asps-card' }, [
                        el('div', { className: 'asps-section-label', textContent: t.secSwitcher }),
                        makeToggle(t.enableSwitcherTitle, t.enableSwitcherDesc, 'enableSwitcher'),
                        el('div', { className: 'asps-field-head' }, [
                            el('span', { className: 'asps-hint', textContent: t.cachedMappingsHint }),
                            clearCacheBtn
                        ])
                    ]),

                    authorBar
                ]),

                el('div', { className: 'asps-dlg-footer' }, [
                    el('span', { className: 'asps-hint', textContent: t.footerHint }),
                    applyNowBtn
                ])
            ]);

            dialog.addEventListener('click', (e) => {
                if (dropdownOpen && !e.target.closest('.asps-combobox')) {
                    setDropdownOpen(false);
                }
            });

            attachDialogBehavior(dialog, () => {
                if (dropdownOpen) {
                    setDropdownOpen(false);
                    return false;
                }
                return true;
            });

            syncPresetEditor();
            shadow.appendChild(dialog);
            this.settingsDialog = dialog;
            dialog.showModal();

            if (scope === 'aistudio' && IS_AI_STUDIO && (knownModels.length === 0 || !activeCapKey)) {
                Defaults.scrapeModels().then((models) => {
                    if (models.length > 0 && this.settingsDialog === dialog) {
                        activeCapKey = Store.getEffectiveCapKey('aistudio');
                        if (activeCapKey && settings.editScopePreference !== 'global') saveScope = 'tier';
                        knownModels = models;
                        filteredModels = [...models];
                        syncPresetEditor();
                        if (dropdownOpen) renderModelList(filteredModels);
                    }
                });
            } else if (scope === 'gemini' && IS_GEMINI && !activeCapKey && !GeminiApp.isApplying) {
                GeminiApp.scrapeModels().then((list) => {
                    if (list.length > 0 && this.settingsDialog === dialog) {
                        activeCapKey = Store.getEffectiveCapKey('gemini');
                        if (activeCapKey && settings.editScopePreference !== 'global') saveScope = 'tier';
                        geminiModels = list;
                        syncPresetEditor();
                    }
                });
            }
        },

        async openFeedbackModal(scope = currentScope()) {
            const shadow = await this.ensureMounted();
            this.syncTheme();

            if (this.feedbackDialog) {
                this.feedbackDialog.remove();
                this.feedbackDialog = null;
            }

            const t = Store.t();
            const lang = Store.getLang();
            const imageMap = new Map();
            let imageSeq = 0;
            let savedRange = null;
            let isSubmitting = false;

            const closeIcon = svgEl('0 0 24 24', [
                { d: 'M18 6L6 18' },
                { d: 'M6 6l12 12' }
            ]);
            const feedbackHeaderIcon = svgEl('0 0 24 24', [
                { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
                { d: 'M12 7v4' },
                { d: 'M12 15h.01' }
            ]);
            const suggestionIcon = svgEl('0 0 24 24', [
                { d: 'M9 18h6' },
                { d: 'M10 22h4' },
                { d: 'M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14' }
            ]);
            const bugIcon = svgEl('0 0 24 24', [
                { d: 'm8 2 1.88 1.88' },
                { d: 'M14.12 3.88 16 2' },
                { d: 'M9 7.13v-1a3.003 3.003 0 1 1 6 0v1' },
                { d: 'M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6' },
                { d: 'M12 20v-9' },
                { d: 'M6.53 9C4.6 8.8 3 7.1 3 5' },
                { d: 'M6 13H2' },
                { d: 'M3 21c0-2.1 1.7-3.9 3.8-4' },
                { d: 'M20.97 5c0 2.1-1.6 3.8-3.5 4' },
                { d: 'M22 13h-4' },
                { d: 'M17.2 17c2.1.1 3.8 1.9 3.8 4' }
            ]);
            const imageIcon = svgEl('0 0 24 24', [
                { tag: 'rect', width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' },
                { tag: 'circle', cx: '9', cy: '9', r: '2' },
                { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }
            ]);
            const mailIcon = svgEl('0 0 24 24', [
                { tag: 'rect', width: '20', height: '16', x: '2', y: '4', rx: '2' },
                { d: 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7' }
            ]);

            const radioSuggestion = el('input', {
                type: 'radio',
                name: 'feedbackType',
                value: 'suggestion',
                id: 'asps-fb-type-suggestion',
                className: 'asps-sr-only',
                checked: true,
                autofocus: true
            });
            const radioBug = el('input', {
                type: 'radio',
                name: 'feedbackType',
                value: 'bug',
                id: 'asps-fb-type-bug',
                className: 'asps-sr-only'
            });

            const editor = el('div', {
                id: 'asps-fb-editor',
                className: 'asps-fb-editor is-empty',
                contenteditable: 'true',
                role: 'textbox',
                'aria-multiline': 'true',
                'aria-labelledby': 'asps-fb-desc-label',
                'aria-describedby': 'asps-fb-desc-help asps-fb-status',
                'data-placeholder': t.feedbackDescPlaceholder
            });

            const fileInput = el('input', {
                type: 'file',
                accept: 'image/*',
                multiple: true,
                className: 'asps-sr-only',
                'aria-label': t.feedbackInsertImage
            });

            const replyInput = el('input', {
                type: 'email',
                id: 'asps-fb-reply',
                name: 'replyTo',
                className: 'asps-input',
                autocomplete: 'email',
                autocorrect: 'off',
                autocapitalize: 'none',
                spellcheck: 'false',
                placeholder: t.feedbackEmailOptionalPlaceholder,
                'aria-describedby': 'asps-fb-status'
            });

            const statusBox = el('div', {
                id: 'asps-fb-status',
                className: 'asps-fb-status',
                role: 'status',
                'aria-live': 'polite',
                hidden: true
            });

            const submitBtn = el('button', {
                type: 'submit',
                className: 'asps-btn asps-btn-primary',
                textContent: t.feedbackSendBtn
            });

            const syncEmptyState = () => {
                const hasImg = Boolean(editor.querySelector('.asps-fb-img-wrap'));
                const hasText = editor.textContent.replace(/\u200B/g, '').trim().length > 0;
                editor.classList.toggle('is-empty', !hasImg && !hasText);
                if (hasImg || hasText) {
                    editor.removeAttribute('aria-invalid');
                }
            };

            const getSelectionInShadow = () => {
                try {
                    if (typeof shadow.getSelection === 'function') {
                        const s = shadow.getSelection();
                        if (s) return s;
                    }
                } catch { /* fallback below */ }
                return document.getSelection();
            };

            const saveSelection = () => {
                const sel = getSelectionInShadow();
                if (!sel || sel.rangeCount === 0) return;
                const range = sel.getRangeAt(0);
                if (editor.contains(range.commonAncestorContainer)) {
                    savedRange = range.cloneRange();
                }
            };

            const showStatus = (kind, message, extraNode = null) => {
                statusBox.className = `asps-fb-status${kind ? ` ${kind}` : ''}`;
                const nodes = [el('span', { textContent: message })];
                if (extraNode) nodes.push(extraNode);
                statusBox.replaceChildren(...nodes);
                statusBox.hidden = false;
            };

            const clearStatus = () => {
                statusBox.hidden = true;
                statusBox.replaceChildren();
            };

            const insertImageAtCaret = (imgMeta) => {
                editor.focus({ preventScroll: true });
                const sel = getSelectionInShadow();
                let range = savedRange && editor.contains(savedRange.commonAncestorContainer) ? savedRange : null;
                if (!range && sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
                    range = sel.getRangeAt(0);
                }
                if (!range) {
                    range = document.createRange();
                    range.selectNodeContents(editor);
                    range.collapse(false);
                }

                range.deleteContents();
                const wrap = el('span', {
                    className: 'asps-fb-img-wrap',
                    contenteditable: 'false',
                    'data-img-id': imgMeta.id
                }, [
                    el('img', { src: imgMeta.dataUrl, alt: imgMeta.name }),
                    el('button', {
                        type: 'button',
                        className: 'asps-fb-img-rm',
                        'aria-label': `Remove ${imgMeta.name}`,
                        title: `Remove ${imgMeta.name}`,
                        textContent: '×',
                        onClick: (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            imageMap.delete(imgMeta.id);
                            wrap.remove();
                            syncEmptyState();
                            editor.focus();
                        }
                    })
                ]);

                const spacerAfter = document.createTextNode('\u200B');
                range.insertNode(spacerAfter);
                range.insertNode(wrap);

                const nextRange = document.createRange();
                nextRange.setStartAfter(spacerAfter);
                nextRange.collapse(true);
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(nextRange);
                }
                savedRange = nextRange.cloneRange();
                syncEmptyState();
            };

            const handleImageFiles = async (files) => {
                const imgFiles = Array.from(files || []).filter((f) => f && f.type.startsWith('image/'));
                if (imgFiles.length === 0) return;

                clearStatus();
                for (const file of imgFiles) {
                    const activeImgCount = editor.querySelectorAll('.asps-fb-img-wrap').length;
                    if (activeImgCount >= FEEDBACK_MAX_IMAGES) {
                        showStatus('error', t.feedbackErrTooManyImages);
                        break;
                    }
                    try {
                        imageSeq++;
                        const imgId = `img_${Date.now()}_${imageSeq}`;
                        const meta = await compressFeedbackImage(file, imgId);
                        let currentBytes = 0;
                        editor.querySelectorAll('.asps-fb-img-wrap').forEach((node) => {
                            const m = imageMap.get(node.getAttribute('data-img-id'));
                            if (m) currentBytes += m.approxBytes;
                        });
                        if (currentBytes + meta.approxBytes > FEEDBACK_MAX_BYTES) {
                            showStatus('error', t.feedbackErrPayloadTooLarge);
                            break;
                        }
                        imageMap.set(imgId, meta);
                        insertImageAtCaret(meta);
                    } catch {
                        // Ignore unreadable image file
                    }
                }
            };

            const insertTextAtCaret = (text) => {
                const sel = getSelectionInShadow();
                let range = sel && sel.rangeCount > 0 && editor.contains(sel.getRangeAt(0).commonAncestorContainer)
                    ? sel.getRangeAt(0)
                    : null;
                if (!range) {
                    range = document.createRange();
                    range.selectNodeContents(editor);
                    range.collapse(false);
                }
                range.deleteContents();
                const node = document.createTextNode(text);
                range.insertNode(node);
                range.setStartAfter(node);
                range.collapse(true);
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(range);
                }
                savedRange = range.cloneRange();
                syncEmptyState();
            };

            editor.addEventListener('keyup', saveSelection);
            editor.addEventListener('mouseup', saveSelection);
            editor.addEventListener('input', () => {
                saveSelection();
                syncEmptyState();
                if (!statusBox.hidden && statusBox.classList.contains('error')) {
                    clearStatus();
                }
            });
            editor.addEventListener('paste', async (e) => {
                const dt = e.clipboardData;
                if (!dt) return;
                const pastedImages = [];
                if (dt.items) {
                    for (const item of dt.items) {
                        if (item.kind === 'file' && item.type.startsWith('image/')) {
                            const f = item.getAsFile();
                            if (f) pastedImages.push(f);
                        }
                    }
                } else if (dt.files) {
                    for (const f of dt.files) {
                        if (f.type.startsWith('image/')) pastedImages.push(f);
                    }
                }
                if (pastedImages.length > 0) {
                    e.preventDefault();
                    await handleImageFiles(pastedImages);
                    return;
                }
                const plain = dt.getData('text/plain');
                if (plain) {
                    e.preventDefault();
                    insertTextAtCaret(plain);
                }
            });
            editor.addEventListener('dragover', (e) => {
                if (e.dataTransfer?.types?.includes('Files')) {
                    e.preventDefault();
                    editor.classList.add('drag-over');
                }
            });
            editor.addEventListener('dragleave', () => {
                editor.classList.remove('drag-over');
            });
            editor.addEventListener('drop', async (e) => {
                editor.classList.remove('drag-over');
                const files = e.dataTransfer?.files;
                if (!files || files.length === 0) return;
                e.preventDefault();
                await handleImageFiles(files);
            });

            const insertImgBtn = el('button', {
                type: 'button',
                className: 'asps-btn asps-btn-sm asps-fb-insert-btn',
                onClick: () => {
                    saveSelection();
                    fileInput.click();
                }
            }, [imageIcon, el('span', { textContent: t.feedbackInsertImage })]);

            fileInput.addEventListener('change', async () => {
                if (fileInput.files?.length) {
                    await handleImageFiles(fileInput.files);
                }
                fileInput.value = '';
            });

            const isValidOptionalEmail = (val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
            replyInput.addEventListener('blur', () => {
                const val = replyInput.value.trim();
                if (!isValidOptionalEmail(val)) {
                    replyInput.setAttribute('aria-invalid', 'true');
                    showStatus('error', t.feedbackErrInvalidEmail);
                }
            });
            replyInput.addEventListener('input', () => {
                replyInput.removeAttribute('aria-invalid');
                if (!statusBox.hidden && statusBox.classList.contains('error')) {
                    clearStatus();
                }
            });

            const buildMailtoHref = (subjectText = `AI Studio & Gemini Power Suite — ${t.feedbackTitle}`) => (
                `mailto:${FEEDBACK_CONFIG.email}?subject=${encodeURIComponent(subjectText)}`
            );

            const copyAndOpenEmailFallback = async (kind, blocks, replyTo) => {
                const clip = buildFeedbackClipboardPayload(kind, blocks, replyTo);
                try {
                    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
                        await navigator.clipboard.write([
                            new ClipboardItem({
                                'text/html': new Blob([clip.html], { type: 'text/html' }),
                                'text/plain': new Blob([clip.text], { type: 'text/plain' })
                            })
                        ]);
                    } else if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(clip.text);
                    }
                    this.showToast(t.feedbackCopiedReportToast);
                } catch {
                    // Ignore clipboard permission errors
                }
                const label = kind === 'bug' ? 'Bug Report' : 'Suggestion';
                const mailLink = el('a', { href: buildMailtoHref(`AI Studio & Gemini Power Suite — ${label}`) });
                mailLink.click();
            };

            const directEmailBtn = el('a', {
                className: 'asps-btn asps-fb-email-btn',
                href: buildMailtoHref(),
                title: FEEDBACK_CONFIG.email,
                onClick: async () => {
                    try {
                        if (navigator.clipboard?.writeText) {
                            await navigator.clipboard.writeText(FEEDBACK_CONFIG.email);
                            this.showToast(t.feedbackCopiedEmailToast(FEEDBACK_CONFIG.email));
                        }
                    } catch {
                        // Ignore clipboard errors
                    }
                }
            }, [mailIcon, el('span', { textContent: `${t.feedbackEmailBtnPrefix} ${FEEDBACK_CONFIG.email}` })]);

            const cancelBtn = el('button', {
                type: 'button',
                className: 'asps-btn',
                textContent: t.cancel,
                onClick: () => closeTopLayerDialog(dialog)
            });

            const closeBtn = el('button', {
                type: 'button',
                className: 'asps-icon-btn',
                'aria-label': t.feedbackCloseAria,
                onClick: () => closeTopLayerDialog(dialog)
            }, [closeIcon]);

            const form = el('form', { className: 'asps-fb-form', novalidate: true }, [
                el('div', { className: 'asps-dlg-body' }, [
                    el('fieldset', { className: 'asps-fb-fieldset' }, [
                        el('legend', { className: 'asps-label', textContent: t.feedbackTypeLegend }),
                        el('div', { className: 'asps-fb-type-grid' }, [
                            el('label', { className: 'asps-fb-type-opt', for: 'asps-fb-type-suggestion' }, [
                                radioSuggestion,
                                suggestionIcon,
                                el('span', { textContent: t.feedbackTypeSuggestion })
                            ]),
                            el('label', { className: 'asps-fb-type-opt', for: 'asps-fb-type-bug' }, [
                                radioBug,
                                bugIcon,
                                el('span', { textContent: t.feedbackTypeBug })
                            ])
                        ])
                    ]),
                    el('div', { className: 'asps-field' }, [
                        el('div', { className: 'asps-fb-editor-toolbar' }, [
                            el('label', { id: 'asps-fb-desc-label', className: 'asps-label', textContent: t.feedbackDescLabel }),
                            insertImgBtn,
                            fileInput
                        ]),
                        editor,
                        el('span', { id: 'asps-fb-desc-help', className: 'asps-hint', textContent: t.feedbackDescHint })
                    ]),
                    el('div', { className: 'asps-field' }, [
                        el('label', { className: 'asps-label', for: 'asps-fb-reply', textContent: t.feedbackEmailOptionalLabel }),
                        replyInput
                    ]),
                    statusBox
                ]),
                el('div', { className: 'asps-dlg-footer' }, [
                    directEmailBtn,
                    el('div', { className: 'asps-btn-row' }, [
                        cancelBtn,
                        submitBtn
                    ])
                ])
            ]);

            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (isSubmitting) return;

                const kind = radioBug.checked ? 'bug' : 'suggestion';
                const replyTo = replyInput.value.trim();
                const blocks = extractFeedbackBlocks(editor, imageMap);
                const hasContent = blocks.some((b) => b.kind === 'image' || b.value.trim().length > 0);

                if (!hasContent) {
                    editor.setAttribute('aria-invalid', 'true');
                    showStatus('error', t.feedbackErrEmpty);
                    editor.focus();
                    return;
                }
                if (!isValidOptionalEmail(replyTo)) {
                    replyInput.setAttribute('aria-invalid', 'true');
                    showStatus('error', t.feedbackErrInvalidEmail);
                    replyInput.focus();
                    return;
                }

                const endpointUrl = (FEEDBACK_CONFIG.endpointUrl || '').trim();
                if (!endpointUrl.startsWith('https://script.google.com/macros/')) {
                    const fallbackBtn = el('button', {
                        type: 'button',
                        className: 'asps-btn asps-btn-sm',
                        textContent: t.feedbackCopyEmailBtn,
                        onClick: () => copyAndOpenEmailFallback(kind, blocks, replyTo)
                    });
                    showStatus('', t.feedbackNoEndpoint, el('div', { className: 'asps-btn-row' }, [fallbackBtn]));
                    return;
                }

                isSubmitting = true;
                submitBtn.disabled = true;
                submitBtn.textContent = t.feedbackSendingBtn;
                clearStatus();

                const payload = {
                    type: kind,
                    replyTo,
                    blocks: blocks.map((b) => (b.kind === 'image'
                        ? { kind: 'image', id: b.id, name: b.name, mimeType: b.mimeType, dataBase64: b.dataBase64 }
                        : { kind: 'text', value: b.value })),
                    meta: {
                        scope,
                        version: APP_VERSION,
                        language: lang,
                        url: `${location.origin}${location.pathname}`
                    }
                };

                try {
                    await submitFeedbackToEndpoint(endpointUrl, payload);
                    showStatus('success', t.feedbackSentOk);
                    this.showToast(t.feedbackSentOk);
                    setTimeout(() => closeTopLayerDialog(dialog), 900);
                } catch (err) {
                    const fallbackBtn = el('button', {
                        type: 'button',
                        className: 'asps-btn asps-btn-sm',
                        textContent: t.feedbackCopyEmailBtn,
                        onClick: () => copyAndOpenEmailFallback(kind, blocks, replyTo)
                    });
                    showStatus('error', t.feedbackSendFailed(err?.message || 'error'), el('div', { className: 'asps-btn-row' }, [fallbackBtn]));
                } finally {
                    isSubmitting = false;
                    submitBtn.disabled = false;
                    submitBtn.textContent = t.feedbackSendBtn;
                }
            });

            const dialog = el('dialog', {
                className: 'asps-dialog asps-feedback-dialog',
                closedby: 'closerequest',
                dir: t.dir,
                lang,
                'aria-labelledby': 'asps-feedback-title'
            }, [
                el('div', { className: 'asps-dlg-header' }, [
                    el('div', { className: 'asps-dlg-title-wrap' }, [
                        el('div', { className: 'asps-dlg-icon' }, [feedbackHeaderIcon]),
                        el('div', {}, [
                            el('h1', { className: 'asps-dlg-title', id: 'asps-feedback-title', textContent: t.feedbackTitle }),
                            el('p', { className: 'asps-dlg-subtitle', textContent: t.feedbackSubtitle })
                        ])
                    ]),
                    closeBtn
                ]),
                form
            ]);

            attachDialogBehavior(dialog);
            shadow.appendChild(dialog);
            this.feedbackDialog = dialog;
            dialog.showModal();
        },

        async showAccessDeniedModal(info) {
            const shadow = await this.ensureMounted();
            this.syncTheme();

            if (this.accessDialog) {
                this.accessDialog.remove();
                this.accessDialog = null;
            }

            const t = Store.t();
            const lang = Store.getLang();

            const warnIcon = svgEl('0 0 24 24', [
                { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z' },
                { d: 'M12 9v4' },
                { d: 'M12 17h.01' }
            ]);
            const closeIcon = svgEl('0 0 24 24', [
                { d: 'M18 6L6 18' },
                { d: 'M6 6l12 12' }
            ]);

            const triedText = (info.tried || []).map((i) => `/u/${i}/`).join(', ') || '/u/0/';

            const dialog = el('dialog', {
                className: 'asps-dialog',
                closedby: 'any',
                dir: t.dir,
                lang,
                'aria-labelledby': 'asps-denied-title'
            }, [
                el('div', { className: 'asps-dlg-header' }, [
                    el('div', { className: 'asps-dlg-title-wrap' }, [
                        el('div', { className: 'asps-dlg-icon danger' }, [warnIcon]),
                        el('div', {}, [
                            el('h1', { className: 'asps-dlg-title', id: 'asps-denied-title', textContent: t.deniedTitle }),
                            el('p', { className: 'asps-dlg-subtitle', textContent: t.deniedSubtitle(triedText) })
                        ])
                    ]),
                    el('button', {
                        type: 'button',
                        className: 'asps-icon-btn',
                        'aria-label': t.closeNoticeAria,
                        onClick: () => closeTopLayerDialog(dialog)
                    }, [closeIcon])
                ]),
                el('div', { className: 'asps-dlg-body' }, [
                    el('p', {
                        style: { margin: '0', fontSize: '13.5px', lineHeight: '1.5', color: 'var(--asps-muted)' },
                        textContent: t.deniedBody
                    }),
                    el('ul', { className: 'asps-list' }, [
                        el('li', {}, [
                            el('strong', { textContent: t.deniedReason1Title }),
                            t.deniedReason1Body
                        ]),
                        el('li', {}, [
                            el('strong', { textContent: t.deniedReason2Title }),
                            t.deniedReason2Body
                        ])
                    ])
                ]),
                el('div', { className: 'asps-dlg-footer' }, [
                    el('button', {
                        type: 'button',
                        className: 'asps-btn',
                        textContent: t.retryFromZero,
                        onClick: () => {
                            const url = info.type === 'aistudio'
                                ? `https://aistudio.google.com/u/0/prompts/${info.id}`
                                : `https://gemini.google.com/u/0/app/${info.id}`;
                            SessionIntent.clear();
                            location.replace(url);
                        }
                    }),
                    el('button', {
                        type: 'button',
                        className: 'asps-btn asps-btn-danger',
                        autofocus: true,
                        textContent: t.dismiss,
                        onClick: () => closeTopLayerDialog(dialog)
                    })
                ])
            ]);

            attachDialogBehavior(dialog);
            shadow.appendChild(dialog);
            this.accessDialog = dialog;
            dialog.showModal();
        }
    };

    // =========================================================================
    // 6. ACCOUNT SWITCHER ENGINE (AI Studio + Gemini)
    // =========================================================================

    const Switcher = {
        stabilityTimer: null,

        cancelPending() {
            if (this.stabilityTimer) {
                clearTimeout(this.stabilityTimer);
                this.stabilityTimer = null;
            }
            SessionIntent.clear();
        },

        parseUrl(urlStr) {
            let u;
            try {
                u = new URL(urlStr);
            } catch {
                return null;
            }
            const path = u.pathname;
            const uMatch = path.match(/\/u\/(\d+)(?:\/|$)/);
            const index = uMatch ? parseInt(uMatch[1], 10) : 0;

            if (u.hostname === 'aistudio.google.com') {
                const promptMatch = path.match(/\/prompts\/([a-zA-Z0-9_-]+)/);
                const id = promptMatch && promptMatch[1] !== 'new_chat' ? promptMatch[1] : null;
                return {
                    type: 'aistudio',
                    id,
                    index,
                    isRestricted: path.includes('/prompt-access-restricted')
                };
            }

            if (u.hostname === 'gemini.google.com') {
                const chatMatch = path.match(/\/app\/([a-zA-Z0-9_-]+)/);
                const isDashboard = /^\/(?:u\/\d+\/)?app\/?$/.test(path);
                return {
                    type: 'gemini',
                    id: chatMatch ? chatMatch[1] : null,
                    index,
                    isRestricted: isDashboard
                };
            }
            return null;
        },

        buildUrl(type, index, id) {
            return type === 'aistudio'
                ? `https://aistudio.google.com/u/${index}/prompts/${id}`
                : `https://gemini.google.com/u/${index}/app/${id}`;
        },

        findNextUntriedIndex(tried, upperBound) {
            let candidate = 0;
            while (upperBound === null || candidate < upperBound) {
                if (!tried.includes(candidate)) return candidate;
                candidate += 1;
            }
            return null;
        },

        advance(intent, nonExistentIndex = null) {
            if (this.stabilityTimer) {
                clearTimeout(this.stabilityTimer);
                this.stabilityTimer = null;
            }

            let upperBound = typeof intent.upperBound === 'number' ? intent.upperBound : null;
            if (nonExistentIndex !== null) {
                upperBound = upperBound === null ? nonExistentIndex : Math.min(upperBound, nonExistentIndex);
            }

            const tried = Array.isArray(intent.tried) ? [...intent.tried] : [];
            if (typeof intent.requestedIndex === 'number' && !tried.includes(intent.requestedIndex)) {
                tried.push(intent.requestedIndex);
            }

            const nextIndex = this.findNextUntriedIndex(tried, upperBound);
            if (nextIndex === null) {
                SessionIntent.clear();
                UI.showAccessDeniedModal({
                    type: intent.type,
                    id: intent.id,
                    tried: upperBound !== null ? tried.filter((i) => i < upperBound) : tried
                });
                return;
            }

            SessionIntent.write({
                ...intent,
                requestedIndex: nextIndex,
                tried,
                upperBound,
                switchedFrom: intent.requestedIndex
            });

            location.replace(this.buildUrl(intent.type, nextIndex, intent.id));
        },

        evaluateCurrentUrl() {
            const settings = Store.getSettings();
            if (!settings.enableSwitcher) return;

            const parsed = this.parseUrl(location.href);
            if (!parsed) return;

            const intent = SessionIntent.read();

            if (parsed.isRestricted) {
                if (!intent || intent.type !== parsed.type) return;
                const nonExistent = (parsed.index === 0 && intent.requestedIndex > 0)
                    ? intent.requestedIndex
                    : null;
                this.advance(intent, nonExistent);
                return;
            }

            if (parsed.id) {
                if (intent && intent.type === parsed.type && intent.id === parsed.id &&
                    parsed.index === 0 && intent.requestedIndex > 0) {
                    this.advance(intent, intent.requestedIndex);
                    return;
                }

                const cachedIndex = Store.getCachedAccount(parsed.type, parsed.id);
                if (cachedIndex !== undefined && cachedIndex !== parsed.index) {
                    if (!intent || intent.id !== parsed.id || !intent.cacheUsed) {
                        SessionIntent.write({
                            type: parsed.type,
                            id: parsed.id,
                            requestedIndex: cachedIndex,
                            tried: [],
                            upperBound: null,
                            cacheUsed: true
                        });
                        location.replace(this.buildUrl(parsed.type, cachedIndex, parsed.id));
                        return;
                    }
                }

                SessionIntent.write({
                    type: parsed.type,
                    id: parsed.id,
                    requestedIndex: parsed.index,
                    tried: intent?.id === parsed.id ? (intent.tried || []) : [],
                    upperBound: intent?.id === parsed.id && typeof intent.upperBound === 'number' ? intent.upperBound : null,
                    cacheUsed: intent?.id === parsed.id ? Boolean(intent.cacheUsed) : false,
                    switchedFrom: intent?.id === parsed.id ? intent.switchedFrom : undefined
                });

                if (this.stabilityTimer) clearTimeout(this.stabilityTimer);
                this.stabilityTimer = setTimeout(() => {
                    const stillHere = this.parseUrl(location.href);
                    if (stillHere && stillHere.id === parsed.id && !stillHere.isRestricted) {
                        const activeIntent = SessionIntent.read();
                        if (activeIntent?.switchedFrom !== undefined && activeIntent.switchedFrom !== stillHere.index) {
                            UI.showToast(Store.t().toastSwitchedAccount(stillHere.index));
                        }
                        Store.setCachedAccount(parsed.type, parsed.id, stillHere.index);
                        SessionIntent.clear();
                    }
                }, 2500);
            }
        }
    };

    // =========================================================================
    // 7. GEMINI WEB APP ENGINE (Chat/Task, Model, Thinking Level, + Tools)
    // =========================================================================

    const GeminiApp = {
        sessionConfigured: false,
        userOverrodeSession: false,
        isApplying: false,
        thinkingRecheckTimer: null,
        lastUrl: location.href,
        lastAccountIndex: getAccountIndexFromPath(),
        liveCapKey: null,

        isExistingChat() {
            return /\/app\/[a-zA-Z0-9_-]+/.test(location.pathname);
        },

        isNewChatUrl() {
            return /^\/(?:u\/\d+\/)?app\/?$/.test(location.pathname);
        },

        getModeButton(mode) {
            const val = mode === 'task' ? '40' : '0';
            return document.querySelector(`gem-segmented-button[data-value="${val}"] button.gem-segmented-button-action`);
        },

        getCurrentMode() {
            const taskBtn = this.getModeButton('task');
            if (taskBtn && taskBtn.getAttribute('aria-pressed') === 'true') return 'task';
            return 'chat';
        },

        getModeMenuButton() {
            return document.querySelector('button[data-test-id="bard-mode-menu-button"]');
        },

        isMenuItemLocked(item) {
            if (!item) return true;
            if (item.hasAttribute('disabled') || item.getAttribute('aria-disabled') === 'true') return true;
            if (item.querySelector('mat-icon[fonticon="lock"], mat-icon[data-mat-icon-name="lock"], [data-test-id*="lock"], .lock-icon')) return true;
            return /^upsell_/i.test(item.getAttribute('data-mode-id') || '');
        },

        syncModelsFromMenu(menu) {
            if (!menu) return [];
            const items = Array.from(menu.querySelectorAll('gem-menu-item[role="menuitemradio"]'))
                .filter((item) => !item.closest('.submenu-container'));
            const models = items.map((item) => {
                const modeId = item.getAttribute('data-mode-id') || '';
                const label = item.querySelector('.label')?.textContent?.trim() || '';
                const sublabel = item.querySelector('.sublabel')?.textContent?.trim() || '';
                const isAuto = label.toLowerCase() === 'auto';
                const shortName = isAuto ? label : (sublabel || label);
                if (!modeId || !shortName) return null;
                return {
                    modeId,
                    label,
                    sublabel,
                    shortName,
                    chatOnly: isAuto,
                    locked: this.isMenuItemLocked(item)
                };
            }).filter(Boolean);
            if (models.length > 0) {
                const snap = Store.recordCapabilitySnapshot('gemini', models);
                if (snap) this.liveCapKey = snap.capKey;
            }
            return models;
        },

        getVisibleModeMenu() {
            const menu = document.querySelector('gem-menu[data-test-id="gem-mode-menu"]');
            return isElementVisible(menu) ? menu : null;
        },

        findPeriodicTableContainer() {
            const candidates = document.querySelectorAll(
                'bard-mode-switcher [popover]:popover-open, .cdk-overlay-container .cdk-overlay-pane, [popover]:popover-open, [class*="periodic" i], [data-test-id*="periodic" i]'
            );
            for (const node of candidates) {
                if (!isElementVisible(node)) continue;
                const innerMenu = node.querySelector('gem-menu[data-test-id="gem-mode-menu"]');
                if (innerMenu && isElementVisible(innerMenu)) continue;
                const txt = node.textContent || '';
                if (/periodic\s+table/i.test(txt) || (/\bFull\s+table\b/i.test(txt) && /\bList\s+view\b/i.test(txt))) {
                    return node;
                }
                const cells = node.querySelectorAll('button, [role="button"], [class*="element" i], [class*="tile" i], [class*="cell" i]');
                let symbolHits = 0;
                for (const cell of cells) {
                    const sym = (cell.textContent || '').replace(/\d+/g, '').trim();
                    if (/^(H|He|Li|Be|B|C|N|O|F|Ne|Na|Mg|Al|Si|P|S|Cl|Ar|K|Ca)$/.test(sym)) {
                        symbolHits += 1;
                        if (symbolHits >= 8) return node;
                    }
                }
            }
            return null;
        },

        findPeriodicTableListViewButton(container = null) {
            const root = container || this.findPeriodicTableContainer();
            if (!root) return null;
            const buttons = Array.from(root.querySelectorAll('button, [role="button"], [role="tab"]'))
                .filter((btn) => isElementVisible(btn));

            const byLabel = buttons.find((btn) => {
                const testId = (btn.getAttribute('data-test-id') || '').toLowerCase();
                const aria = (btn.getAttribute('aria-label') || '').trim();
                const text = (btn.textContent || '').trim();
                if (testId.includes('list-view') || testId.includes('list_view') || testId.includes('listview')) return true;
                const listRe = /^(list\s*view|عرض القائمة|vista de lista|vue liste|listenansicht|visualização em lista|visualizzazione elenco|список|列表视图|清單檢視|リスト表示|목록 보기)$/i;
                if (listRe.test(text) || listRe.test(aria)) return true;
                const icon = btn.querySelector('mat-icon');
                const iconName = (
                    icon?.getAttribute('fonticon')
                    || icon?.getAttribute('data-mat-icon-name')
                    || icon?.textContent
                    || ''
                ).trim().toLowerCase();
                return iconName === 'view_list' || iconName === 'format_list_bulleted' || iconName === 'list';
            });
            if (byLabel) return byLabel;

            const rootTop = root.getBoundingClientRect().top;
            for (const btn of buttons) {
                const parent = btn.parentElement;
                if (!parent) continue;
                const siblings = Array.from(parent.children).filter(
                    (ch) => (ch.matches('button, [role="button"], [role="tab"]') || ch.querySelector('button')) && isElementVisible(ch)
                );
                if (siblings.length === 2) {
                    const second = siblings[1].matches('button, [role="button"], [role="tab"]')
                        ? siblings[1]
                        : siblings[1].querySelector('button, [role="button"], [role="tab"]');
                    if (second && second !== btn && second.getBoundingClientRect().top - rootTop < 90) {
                        return second;
                    }
                }
            }
            return null;
        },

        closeMenus() {
            // 1. Gemini bard-mode-switcher uses a one-way click shield inside popover="manual"
            // (never use pressEscape + trigger.click together, which can double-toggle it back open).
            const shields = document.querySelectorAll('.popover-click-shield');
            shields.forEach((s) => s.click());

            // 2. Angular CDK overlay backdrop (used by + Upload & tools menu)
            const backdrops = document.querySelectorAll('.cdk-overlay-backdrop');
            backdrops.forEach((b) => b.click());

            // 3. Fallback: if mode menu or Periodic Table overlay is still open, close/Escape it
            const trigger = this.getModeMenuButton();
            const activeMenu = document.querySelector('gem-menu[data-test-id="gem-mode-menu"], .cdk-overlay-container gem-menu[role="menu"]');
            const ptContainer = this.findPeriodicTableContainer();
            const menuVisible = isElementVisible(activeMenu) || Boolean(ptContainer);
            if ((trigger && trigger.getAttribute('aria-expanded') === 'true') || menuVisible) {
                const openPopover = document.querySelector('bard-mode-switcher [popover]:popover-open');
                if (openPopover && typeof openPopover.hidePopover === 'function') {
                    try { openPopover.hidePopover(); } catch {}
                }
                (activeMenu || ptContainer || document.activeElement || document).dispatchEvent(new KeyboardEvent('keydown', {
                    key: 'Escape',
                    code: 'Escape',
                    keyCode: 27,
                    bubbles: true,
                    cancelable: true
                }));
            }
        },

        async ensureMode(targetMode) {
            const btn = this.getModeButton(targetMode);
            if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return false;
            if (btn.getAttribute('aria-pressed') === 'true') return true;
            btn.click();
            await delay(300);
            return true;
        },

        async openModelMenu() {
            const trigger = await waitForElement('button[data-test-id="bard-mode-menu-button"]', 4000);
            if (!trigger) return null;

            const probeOpenPicker = () => {
                const menu = this.getVisibleModeMenu();
                if (menu) return { type: 'menu', el: menu };
                const pt = this.findPeriodicTableContainer();
                if (pt) return { type: 'table', el: pt };
                return null;
            };

            let state = probeOpenPicker();
            if (!state) {
                if (trigger.getAttribute('aria-expanded') === 'true') {
                    state = await waitForCondition(probeOpenPicker, 350);
                }
                if (!state) {
                    trigger.click();
                    state = await waitForCondition(probeOpenPicker, 2500);
                }
            }

            if (state?.type === 'table') {
                const listBtn = await waitForCondition(() => this.findPeriodicTableListViewButton(state.el), 1200);
                if (listBtn) {
                    listBtn.click();
                    const menu = await waitForCondition(() => this.getVisibleModeMenu(), 2000);
                    if (menu) {
                        await delay(120);
                        return menu;
                    }
                }
                return null;
            }

            if (state?.type === 'menu') {
                await delay(120);
                return state.el;
            }
            return null;
        },

        async scrapeModels() {
            const menu = await this.openModelMenu();
            if (!menu) return [];
            const models = this.syncModelsFromMenu(menu);
            this.closeMenus();
            return models;
        },

        findModelMenuItem(menu, modelId, modelName) {
            const items = Array.from(menu.querySelectorAll('gem-menu-item[role="menuitemradio"]'))
                .filter((item) => !item.closest('.submenu-container'));
            const nameLower = (modelName || '').toLowerCase().trim();
            const norm = nameLower.replace(/^4\s+/, '').trim();
            if (modelId) {
                const byId = items.find((item) => item.getAttribute('data-mode-id') === modelId);
                if (byId) {
                    const byIdSub = byId.querySelector('.sublabel')?.textContent?.trim().toLowerCase() || '';
                    if (!norm || !byIdSub || byIdSub === nameLower || byIdSub.includes(norm)) {
                        return byId;
                    }
                }
            }
            const byName = items.find((item) => {
                const lbl = item.querySelector('.label')?.textContent?.trim().toLowerCase() || '';
                const sub = item.querySelector('.sublabel')?.textContent?.trim().toLowerCase() || '';
                return sub === nameLower || (norm && sub.includes(norm)) || lbl === nameLower;
            });
            if (byName) return byName;
            if (modelId) {
                return items.find((item) => item.getAttribute('data-mode-id') === modelId) || null;
            }
            return null;
        },

        resolveTargetModel(menu, primaryId, primaryName, fallbackModels = [], currentMode = 'chat') {
            const menuItems = Array.from(menu.querySelectorAll('gem-menu-item[role="menuitemradio"]'))
                .filter((item) => !item.closest('.submenu-container'));
            const availableModels = menuItems
                .filter((item) => !this.isMenuItemLocked(item))
                .map((item) => {
                    const modeId = item.getAttribute('data-mode-id') || '';
                    const label = item.querySelector('.label')?.textContent?.trim() || '';
                    const sublabel = item.querySelector('.sublabel')?.textContent?.trim() || '';
                    const isAuto = label.toLowerCase() === 'auto';
                    return {
                        modelId: modeId,
                        modelName: isAuto ? label : (sublabel || label),
                        isAuto
                    };
                })
                .filter((m) => m.modelId && (currentMode !== 'task' || !m.isAuto))
                .sort((a, b) => (a.isAuto ? 1 : 0) - (b.isAuto ? 1 : 0));

            const defaultId = currentMode === 'task'
                ? DEFAULT_GEMINI_PRESET_1.taskModelId
                : DEFAULT_GEMINI_PRESET_1.chatModelId;
            const defaultName = currentMode === 'task'
                ? DEFAULT_GEMINI_PRESET_1.taskModelName
                : DEFAULT_GEMINI_PRESET_1.chatModelName;

            const candidates = buildModelCandidates({
                primaryId,
                primaryName,
                fallbacks: fallbackModels,
                defaultId,
                defaultName,
                availableModels
            });

            for (let i = 0; i < candidates.length; i++) {
                const c = candidates[i];
                if (currentMode === 'task' && c.modelName.toLowerCase() === 'auto') continue;
                const item = this.findModelMenuItem(menu, c.modelId, c.modelName);
                if (item && !this.isMenuItemLocked(item)) {
                    return {
                        item,
                        chosen: c,
                        fellBackFrom: i > 0 ? (primaryName || primaryId) : null
                    };
                }
            }
            return {
                item: null,
                chosen: null,
                restrictedName: primaryName || primaryId
            };
        },

        async setModelAndThinking(primaryModel, fallbackModels, thinkingLevel, currentMode, resolvePresetForLiveCap = null) {
            const trigger = await waitForElement('button[data-test-id="bard-mode-menu-button"]', 5000);
            if (!trigger) return { modelApplied: false };

            const menu = await this.openModelMenu();
            if (!menu) return { modelApplied: false };

            const prevCap = this.liveCapKey;
            this.syncModelsFromMenu(menu);

            let targetPrimary = primaryModel;
            let targetFallbacks = fallbackModels;
            let targetThinking = thinkingLevel;
            if (resolvePresetForLiveCap && this.liveCapKey && this.liveCapKey !== prevCap) {
                const refreshed = resolvePresetForLiveCap(this.liveCapKey);
                if (refreshed) {
                    targetPrimary = refreshed.primaryModel;
                    targetFallbacks = refreshed.fallbackModels;
                    targetThinking = refreshed.thinkingLevel;
                }
            }

            const resolved = this.resolveTargetModel(menu, targetPrimary?.modelId, targetPrimary?.modelName, targetFallbacks, currentMode);
            let needReopen = false;
            let modelApplied = false;

            if (resolved.item) {
                modelApplied = true;
                if (resolved.item.getAttribute('aria-checked') !== 'true') {
                    resolved.item.click();
                    await delay(320);
                    needReopen = true;
                }
                if (resolved.fellBackFrom) {
                    UI.showToast(Store.t().toastModelFallback(resolved.fellBackFrom, resolved.chosen.modelName));
                }
            } else if (resolved.restrictedName) {
                UI.showToast(Store.t().toastModelRestrictedKeep(resolved.restrictedName));
            }

            // Set Thinking Level (only exists in Chat mode)
            if (currentMode === 'chat' && targetThinking) {
                const activeMenu = needReopen ? await this.openModelMenu() : menu;
                if (activeMenu) {
                    const tlTrigger = activeMenu.querySelector('gem-menu-item[value="thinking_level"]');
                    if (tlTrigger && !this.isMenuItemLocked(tlTrigger)) {
                        tlTrigger.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
                        tlTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                        let submenu = await waitForElement('div.submenu-container gem-menu[role="menu"]', 450, activeMenu.parentElement || document);
                        if (!submenu) {
                            tlTrigger.click();
                            submenu = await waitForElement('div.submenu-container gem-menu[role="menu"]', 900, activeMenu.parentElement || document);
                        }
                        if (submenu) {
                            await delay(80);
                            const options = Array.from(submenu.querySelectorAll('gem-menu-item[role="menuitemradio"]'));
                            const normTarget = targetThinking.trim().toLowerCase();
                            const targetOpt = options.find((o) => {
                                const lbl = o.querySelector('.label')?.textContent?.trim().toLowerCase() || o.textContent.trim().toLowerCase();
                                return lbl === normTarget || lbl.startsWith(normTarget);
                            });
                            if (targetOpt) {
                                if (this.isMenuItemLocked(targetOpt)) {
                                    UI.showToast(Store.t().toastOptionRestricted(targetThinking));
                                } else if (targetOpt.getAttribute('aria-checked') !== 'true') {
                                    targetOpt.click();
                                    await delay(220);
                                }
                            }
                        }
                    }
                }
            }

            await delay(100);
            this.closeMenus();
            return { modelApplied };
        },

        getActiveToolChipButton() {
            return document.querySelector('gem-button[data-test-id="deselect-drawer-item-gem-button"] button, button[aria-label^="Deselect "]');
        },

        async setToolAndPersonalIntel(toolName, piMode) {
            const wantTool = toolName && toolName !== 'none' ? toolName : null;
            const wantPi = piMode === 'on' || piMode === 'off' ? piMode : null;

            const activeChip = this.getActiveToolChipButton();
            const activeChipLabel = activeChip?.getAttribute('aria-label') || '';

            if (!wantTool && activeChip) {
                activeChip.click();
                await delay(180);
            }

            const alreadyHasTool = wantTool && activeChipLabel.toLowerCase() === `deselect ${wantTool.toLowerCase()}`;
            if ((!wantTool || alreadyHasTool) && !wantPi) {
                return;
            }

            if (wantTool && !alreadyHasTool && activeChip) {
                activeChip.click();
                await delay(180);
            }

            const plusBtn = await waitForElement('button[aria-label="Upload & tools"]', 3000);
            if (!plusBtn || plusBtn.disabled || plusBtn.getAttribute('aria-disabled') === 'true') return;
            plusBtn.click();

            const menu = await waitForElement('.cdk-overlay-container gem-menu[role="menu"]', 2000);
            if (!menu) return;
            await delay(100);

            const findToolInMenu = (rootMenu, name) => {
                const items = Array.from(rootMenu.querySelectorAll('gem-menu-item[role="menuitemcheckbox"]'));
                return items.find((it) => {
                    const txt = it.querySelector('.menu-entry-with-badge span')?.textContent?.trim() || it.textContent.trim();
                    return txt.toLowerCase().includes(name.toLowerCase());
                }) || null;
            };

            let toolHandled = false;
            if (wantTool && !alreadyHasTool) {
                const direct = findToolInMenu(menu, wantTool);
                if (direct) {
                    if (this.isMenuItemLocked(direct)) {
                        UI.showToast(Store.t().toastOptionRestricted(wantTool));
                    } else if (direct.getAttribute('aria-checked') !== 'true') {
                        direct.click();
                        await delay(200);
                    }
                    toolHandled = true;
                }
            }

            const needMoreTools = Boolean((wantTool && !alreadyHasTool && !toolHandled) || wantPi);
            if (needMoreTools) {
                let curMain = document.querySelector('.cdk-overlay-container gem-menu[role="menu"]');
                if (!curMain) {
                    plusBtn.click();
                    curMain = await waitForElement('.cdk-overlay-container gem-menu[role="menu"]', 2000);
                    await delay(80);
                }
                if (curMain) {
                    const moreTrigger = Array.from(curMain.querySelectorAll('gem-menu-item[aria-haspopup="menu"]'))
                        .find((elItem) => elItem.textContent.toLowerCase().includes('more tools'));
                    if (moreTrigger && !this.isMenuItemLocked(moreTrigger)) {
                        moreTrigger.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
                        moreTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                        await delay(200);
                        let panes = Array.from(document.querySelectorAll('.cdk-overlay-container .cdk-overlay-pane gem-menu[role="menu"]'));
                        if (panes.length < 2) {
                            moreTrigger.click();
                            await delay(250);
                            panes = Array.from(document.querySelectorAll('.cdk-overlay-container .cdk-overlay-pane gem-menu[role="menu"]'));
                        }
                        const subMenu = panes[panes.length - 1];
                        if (subMenu) {
                            if (wantTool && !alreadyHasTool && !toolHandled) {
                                const subItem = findToolInMenu(subMenu, wantTool);
                                if (subItem) {
                                    if (this.isMenuItemLocked(subItem)) {
                                        UI.showToast(Store.t().toastOptionRestricted(wantTool));
                                    } else if (subItem.getAttribute('aria-checked') !== 'true') {
                                        subItem.click();
                                        await delay(200);
                                    }
                                    toolHandled = true;
                                }
                            }
                            if (wantPi) {
                                const piBtn = subMenu.querySelector('button[role="switch"][aria-label="Personal Intelligence"]');
                                if (piBtn) {
                                    if (piBtn.disabled || piBtn.getAttribute('aria-disabled') === 'true') {
                                        UI.showToast(Store.t().toastOptionRestricted('Personal Intelligence'));
                                    } else {
                                        const checked = piBtn.getAttribute('aria-checked') === 'true';
                                        if ((wantPi === 'on' && !checked) || (wantPi === 'off' && checked)) {
                                            piBtn.click();
                                            await delay(150);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (wantTool && !alreadyHasTool && !toolHandled) {
                UI.showToast(Store.t().toastOptionRestricted(wantTool));
            }

            this.closeMenus();
        },

        async applyNow(force = false) {
            const settings = Store.getSettings();
            if (!settings.enableGeminiDefaults || this.isApplying) return;
            if (!force && (this.sessionConfigured || this.userOverrodeSession)) return;
            if (!force && this.isExistingChat()) {
                this.sessionConfigured = true;
                return;
            }

            let preset = Store.getActivePreset('gemini', settings);
            this.isApplying = true;

            try {
                const trigger = await waitForElement('button[data-test-id="bard-mode-menu-button"]', 6000);
                if (!trigger || (!force && this.userOverrodeSession)) return;

                if (preset.mode === 'task' || preset.mode === 'chat') {
                    await this.ensureMode(preset.mode);
                }

                const activeMode = this.getCurrentMode();
                const getForMode = (p) => (activeMode === 'task'
                    ? {
                        primaryModel: { modelId: p.taskModelId, modelName: p.taskModelName },
                        fallbackModels: p.taskFallbackModels,
                        thinkingLevel: null
                    }
                    : {
                        primaryModel: { modelId: p.chatModelId, modelName: p.chatModelName },
                        fallbackModels: p.chatFallbackModels,
                        thinkingLevel: p.thinkingLevel
                    });

                const initial = getForMode(preset);
                await this.setModelAndThinking(
                    initial.primaryModel,
                    initial.fallbackModels,
                    initial.thinkingLevel,
                    activeMode,
                    (newCapKey) => {
                        preset = Store.getActivePreset('gemini', settings, newCapKey);
                        return getForMode(preset);
                    }
                );

                if (activeMode === 'chat') {
                    await this.setToolAndPersonalIntel(preset.tool, preset.personalIntelligence);
                }
            } catch (err) {
                console.error('[ASPS] Gemini applyNow failed:', err);
            } finally {
                this.sessionConfigured = true;
                this.isApplying = false;
                this.closeMenus();
            }
        },

        async applyModeSwitchOverride(targetMode) {
            const settings = Store.getSettings();
            const behavior = targetMode === 'task'
                ? settings.geminiTaskSwitchBehavior
                : settings.geminiChatSwitchBehavior;
            if (behavior !== 'default') return;

            this.isApplying = true;
            try {
                await delay(280);
                const getForTarget = (capKey) => {
                    const p = Store.getActivePreset('gemini', settings, capKey);
                    return targetMode === 'task'
                        ? {
                            primaryModel: { modelId: p.taskModelId, modelName: p.taskModelName },
                            fallbackModels: p.taskFallbackModels,
                            thinkingLevel: null
                        }
                        : {
                            primaryModel: { modelId: p.chatModelId, modelName: p.chatModelName },
                            fallbackModels: p.chatFallbackModels,
                            thinkingLevel: p.thinkingLevel
                        };
                };
                const initial = getForTarget(undefined);
                await this.setModelAndThinking(
                    initial.primaryModel,
                    initial.fallbackModels,
                    initial.thinkingLevel,
                    targetMode,
                    (newCapKey) => getForTarget(newCapKey)
                );
            } finally {
                this.closeMenus();
                this.isApplying = false;
            }
        },

        capturePageToPreset(asNew = false) {
            const t = Store.t();
            const mode = this.getCurrentMode();
            const modeBtn = this.getModeMenuButton();
            const aria = modeBtn?.getAttribute('aria-label') || '';
            const primaryText = modeBtn?.querySelector('.picker-primary-text')?.textContent?.trim() || '';
            const rawName = primaryText || aria.replace(/^Open mode picker, currently\s*/i, '').trim();

            if (!rawName) {
                UI.showToast(t.toastPresetCaptureFailed);
                return;
            }

            const models = Store.getModelsForCap('gemini', this.liveCapKey);
            const match = models.find((m) =>
                m.shortName.toLowerCase().includes(rawName.toLowerCase()) ||
                rawName.toLowerCase().includes(m.shortName.toLowerCase().replace(/^4\s+/, ''))
            );

            const activePreset = Store.getActivePreset('gemini');
            const chipBtn = this.getActiveToolChipButton();
            const chipLabel = chipBtn?.getAttribute('aria-label')?.replace(/^Deselect\s+/i, '').trim();

            const captured = {
                mode,
                ...(mode === 'task'
                    ? {
                        taskModelId: match?.modeId || activePreset.taskModelId,
                        taskModelName: match?.shortName || rawName
                    }
                    : {
                        chatModelId: match?.modeId || activePreset.chatModelId,
                        chatModelName: match?.shortName || rawName,
                        thinkingLevel: activePreset.thinkingLevel,
                        tool: chipLabel || 'none',
                        personalIntelligence: activePreset.personalIntelligence
                    })
            };

            const settings = Store.getSettings();
            const saveScope = this.liveCapKey && settings.editScopePreference !== 'global' ? 'tier' : 'global';

            if (asNew) {
                const res = Store.addPreset('gemini', captured);
                UI.refreshLauncherText();
                UI.showToast(t.toastPresetCreated(`${res.preset.name} (${mode === 'task' ? res.preset.taskModelName : res.preset.chatModelName})`));
            } else {
                Store.updateActivePreset('gemini', captured, { saveScope, capKey: this.liveCapKey });
                const updated = Store.getActivePreset('gemini');
                UI.refreshLauncherText();
                UI.showToast(t.toastPresetUpdatedFromPage(updated.name));
            }
        },

        activatePresetByIndex(index) {
            const res = Store.switchToPresetIndex('gemini', index);
            if (!res) return;
            UI.refreshLauncherText();
            UI.showToast(Store.t().toastPresetSwitched(res.index + 1, res.preset));
            this.userOverrodeSession = false;
            this.sessionConfigured = false;
            this.applyNow(true);
        },

        cycleNextPreset() {
            const res = Store.cycleNextPreset('gemini');
            if (!res) return;
            UI.refreshLauncherText();
            UI.showToast(Store.t().toastPresetSwitched(res.index + 1, res.preset));
            this.userOverrodeSession = false;
            this.sessionConfigured = false;
            this.applyNow(true);
        },

        onRouteChange() {
            const curAccount = getAccountIndexFromPath();
            const accountChanged = curAccount !== this.lastAccountIndex;
            if (accountChanged) {
                this.lastAccountIndex = curAccount;
                this.liveCapKey = null;
                this.sessionConfigured = false;
                this.userOverrodeSession = false;
            }
            if (!accountChanged && location.href === this.lastUrl) return;
            this.lastUrl = location.href;
            if (this.isNewChatUrl()) {
                this.sessionConfigured = false;
                this.userOverrodeSession = false;
                setTimeout(() => this.applyNow(false), 500);
            } else {
                this.sessionConfigured = true;
            }
        },

        attachListeners() {
            document.addEventListener('click', (e) => {
                if (!e.isTrusted || this.isApplying) return;
                if (e.target.closest('#asps-shadow-host')) return;

                // Manual Chat <-> Task mode switch
                const segBtn = e.target.closest('gem-segmented-button[data-value]');
                if (segBtn) {
                    const val = segBtn.getAttribute('data-value');
                    if (val === '40') this.applyModeSwitchOverride('task');
                    else if (val === '0') this.applyModeSwitchOverride('chat');
                    return;
                }

                // Manual model selection inside bard-mode-menu
                const modeOpt = e.target.closest('gem-menu[data-test-id="gem-mode-menu"] gem-menu-item[role="menuitemradio"]');
                if (modeOpt) {
                    this.userOverrodeSession = true;
                    this.sessionConfigured = true;
                    const menu = modeOpt.closest('gem-menu[data-test-id="gem-mode-menu"]');
                    if (menu && !modeOpt.closest('.submenu-container')) {
                        this.syncModelsFromMenu(menu);
                    }
                    const modeId = modeOpt.getAttribute('data-mode-id');
                    const sub = modeOpt.querySelector('.sublabel')?.textContent?.trim();
                    const lbl = modeOpt.querySelector('.label')?.textContent?.trim();
                    const name = sub || lbl;
                    const settings = Store.getSettings();
                    const saveScope = this.liveCapKey && settings.editScopePreference !== 'global' ? 'tier' : 'global';

                    if (settings.stickySync && modeId && name && !modeOpt.closest('.submenu-container') && !this.isMenuItemLocked(modeOpt)) {
                        const curMode = this.getCurrentMode();
                        const patch = curMode === 'task'
                            ? { taskModelId: modeId, taskModelName: name }
                            : { chatModelId: modeId, chatModelName: name };
                        Store.updateActivePreset('gemini', patch, { saveScope, capKey: this.liveCapKey });
                        UI.refreshLauncherText();
                        UI.showToast(Store.t().toastModelUpdated(name));
                    } else if (settings.stickySync && modeOpt.closest('.submenu-container') && lbl && !this.isMenuItemLocked(modeOpt)) {
                        Store.updateActivePreset('gemini', { thinkingLevel: lbl }, { saveScope, capKey: this.liveCapKey });
                        UI.refreshLauncherText();
                        UI.showToast(Store.t().toastThinkingUpdated(lbl));
                    }
                    return;
                }

                if (e.target.closest('button[data-test-id="bard-mode-menu-button"]')) {
                    this.userOverrodeSession = true;
                    this.sessionConfigured = true;
                    setTimeout(() => {
                        const openMenu = this.getVisibleModeMenu();
                        if (openMenu) this.syncModelsFromMenu(openMenu);
                    }, 180);
                    return;
                }

                // If user manually clicks inside the Periodic Table (e.g. toggling to List view or picking an element)
                const ptContainer = this.findPeriodicTableContainer();
                if (ptContainer && ptContainer.contains(e.target)) {
                    this.userOverrodeSession = true;
                    this.sessionConfigured = true;
                    setTimeout(() => {
                        const openMenu = this.getVisibleModeMenu();
                        if (openMenu) this.syncModelsFromMenu(openMenu);
                    }, 220);
                    return;
                }

                // New chat button
                if (e.target.closest('gem-nav-list-item[data-test-id="new-chat-button"], a[data-test-id="side-nav-sparkle-button"], a[href="/app"], button[aria-label*="New chat" i]')) {
                    this.sessionConfigured = false;
                    this.userOverrodeSession = false;
                    setTimeout(() => this.applyNow(false), 750);
                }
            }, true);
        }
    };

    // =========================================================================
    // 8. AI STUDIO DEFAULT ENFORCER & SCANNER
    // =========================================================================

    const Defaults = {
        sessionConfigured: false,
        userOverrodeSession: false,
        isScanning: false,
        scanCancelled: false,
        isApplying: false,
        thinkingRecheckTimer: null,
        lastUrl: location.href,
        lastAccountIndex: getAccountIndexFromPath(),
        lastModelSlug: null,
        liveCapKey: null,
        runtimeBlockedIds: new Set(),

        isOldChat() {
            const path = location.pathname;
            return path.includes('/prompts/') && !path.includes('new_chat');
        },

        getModelSlugFromUrl() {
            return new URLSearchParams(location.search).get('model');
        },

        getModelIdFromUrl() {
            const slug = this.getModelSlugFromUrl();
            return slug ? `model-carousel-row-models/${slug}` : null;
        },

        hasDifferentUrlModel(preset) {
            const urlSlug = this.getModelSlugFromUrl();
            if (!urlSlug) return false;
            const targetSlug = (preset.modelId || '').split('/').pop();
            return Boolean(targetSlug) && urlSlug !== targetSlug;
        },

        isCurrentModel(modelBtn, targetId, targetName) {
            const targetSlug = (targetId || '').split('/').pop();
            const currentSlug = this.getModelSlugFromUrl();
            if (targetSlug && currentSlug) {
                return currentSlug === targetSlug;
            }
            const rawText = modelBtn?.textContent || '';
            if (targetSlug) {
                const esc = targetSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                if (new RegExp(`${esc}(?![-0-9])`, 'i').test(rawText)) return true;
            }
            if (targetName) {
                const normTarget = targetName.trim().toLowerCase();
                const titleText = modelBtn?.querySelector('.model-title-text, .name')?.textContent?.trim().toLowerCase();
                if (titleText && titleText === normTarget) return true;
                const lines = rawText.split('\n').map((s) => s.trim().toLowerCase()).filter(Boolean);
                if (lines.includes(normTarget)) return true;
            }
            return false;
        },

        hasCarouselPaidBadge(btn) {
            if (!btn) return false;
            const row = btn.closest('ms-model-carousel-row') || btn;
            if (row.querySelector('.paid-badge, .billing-badge, [data-test-id*="paid" i], [class*="paid-badge" i], [class*="paid_badge" i]')) {
                return true;
            }
            const candidates = row.querySelectorAll('span, div, mat-chip, [class*="badge" i], [class*="chip" i], [class*="tag" i], [class*="pill" i]');
            for (const node of candidates) {
                if (node.closest('.model-title-text, .model-subtitle, .model-description')) continue;
                if (node.children.length > 2) continue;
                const raw = (node.textContent || '').replace(/[•·\u2022]/g, ' ').trim().toLowerCase();
                if (raw === 'paid' || raw === 'paid only' || raw === 'requires billing') return true;
                const aria = (node.getAttribute('aria-label') || '').trim().toLowerCase();
                if (/\bpaid\b/.test(aria) && !/\binput\b|\boutput\b/.test(aria)) return true;
            }
            return false;
        },

        isCarouselDeprecated(btn) {
            if (!btn) return false;
            const row = btn.closest('ms-model-carousel-row') || btn;
            const warnEl = row.querySelector('[class*="deprecat" i], [class*="warning" i], mat-icon[fonticon="warning"], mat-icon[fonticon="warning_amber"]');
            if (warnEl) return true;
            const nodes = row.querySelectorAll('span, div, p');
            for (const node of nodes) {
                if (node.closest('.model-title-text, .model-subtitle, .model-description')) continue;
                if (node.children.length > 3) continue;
                const txt = (node.textContent || '').trim();
                if (/\bdeprecated\b|\bwill be removed\b/i.test(txt)) return true;
            }
            return false;
        },

        isCarouselBtnRestricted(btn, { includePaid = !Store.isPaidAllowedForAccount('aistudio') } = {}) {
            if (!btn) return true;
            if (btn.id && this.runtimeBlockedIds.has(btn.id)) return true;
            if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return true;
            const row = btn.closest('ms-model-carousel-row') || btn;
            if (row.getAttribute('aria-disabled') === 'true') return true;
            if (row.matches('[class*="locked"], [class*="restricted"]')) return true;
            const hasLock = Boolean(row.querySelector(
                'mat-icon[fonticon="lock"], mat-icon[fonticon="lock_outline"], mat-icon[data-mat-icon-name="lock"], [data-test-id*="lock"], [class*="locked"], [class*="restricted"]'
            ));
            if (hasLock) return true;
            return includePaid && this.hasCarouselPaidBadge(btn);
        },

        hasAiStudioUnavailableGate() {
            const dialogs = Array.from(document.querySelectorAll('mat-dialog-container, .mat-mdc-dialog-surface, [role="dialog"], [role="alertdialog"]'));
            if (dialogs.some((d) => isElementVisible(d) && !d.closest('#asps-shadow-host') && !d.querySelector('ms-model-carousel'))) {
                return true;
            }
            const snackbars = Array.from(document.querySelectorAll('mat-snack-bar-container, .mat-mdc-snack-bar-container'));
            for (const sb of snackbars) {
                if (!isElementVisible(sb)) continue;
                const txt = (sb.textContent || '').trim();
                if (/(link.*api\s*key|billing|paid\s*(tier|model|plan)|upgrade|not\s*available|unavailable|restricted|permission|no\s*longer\s*available)/i.test(txt)) {
                    return true;
                }
            }
            const scopedAreas = document.querySelectorAll('ms-prompt-input-wrapper, ms-run-button, ms-model-selector, ms-chunk-editor, [role="alert"]');
            for (const area of scopedAreas) {
                if (!isElementVisible(area) || area.closest('ms-navbar, nav, #asps-shadow-host')) continue;
                const txt = (area.textContent || '').trim();
                if (/(link\s+(an?\s+)?(paid\s+)?api\s*key|set\s*up\s*billing|upgrade\s+to\s+google\s+ai|model\s+(is\s+)?(not\s+available|unavailable|deprecated\s+and\s+removed)|access\s+restricted)/i.test(txt)) {
                    return true;
                }
            }
            return false;
        },

        readModelsFromCarousel(carousel) {
            if (!carousel) return [];
            const allowPaid = Store.isPaidAllowedForAccount('aistudio');
            const rows = Array.from(carousel.querySelectorAll('ms-model-carousel-row button.content-button'));
            const models = rows.map((btn) => {
                const name = btn.querySelector('.model-title-text')?.textContent?.trim();
                const code = btn.querySelector('.model-subtitle')?.textContent?.trim();
                if (!name || !code) return null;
                const lower = name.toLowerCase();
                if (DEFAULT_MODEL_EXCLUDE.some((ex) => lower.includes(ex))) return null;
                const hardRestricted = this.isCarouselBtnRestricted(btn, { includePaid: false });
                const paid = this.hasCarouselPaidBadge(btn);
                const deprecated = this.isCarouselDeprecated(btn);
                return {
                    id: btn.id,
                    name,
                    code,
                    paid,
                    deprecated,
                    hardRestricted,
                    restricted: hardRestricted || (paid && !allowPaid)
                };
            }).filter(Boolean);
            if (models.length > 0) {
                const snap = Store.recordCapabilitySnapshot('aistudio', models);
                if (snap) this.liveCapKey = snap.capKey;
            }
            return models;
        },

        markModelRestricted(modelId) {
            if (!modelId) return;
            this.runtimeBlockedIds.add(modelId);
            const models = Store.getModelsForCap('aistudio', this.liveCapKey);
            if (!models || models.length === 0) return;
            let changed = false;
            const updated = models.map((m) => {
                if (m.id === modelId && (!m.restricted || !m.hardRestricted)) {
                    changed = true;
                    return { ...m, hardRestricted: true, restricted: true };
                }
                return m;
            });
            if (changed) {
                const snap = Store.recordCapabilitySnapshot('aistudio', updated);
                if (snap) this.liveCapKey = snap.capKey;
            }
        },

        closeOverlays() {
            const backdrop = document.querySelector('.cdk-overlay-backdrop');
            if (backdrop) {
                backdrop.click();
                return;
            }
            const closeBtn = document.querySelector('ms-model-carousel')?.closest('.mat-mdc-dialog-surface')?.querySelector('button[data-test-close-button]');
            if (closeBtn) {
                closeBtn.click();
                return;
            }
            if (document.querySelector('ms-model-carousel, .mat-mdc-select-panel, mat-dialog-container, .mat-mdc-dialog-surface')) {
                pressEscape();
            }
        },

        async switchCarouselCategory(carousel, labelName) {
            const buttons = Array.from(carousel.querySelectorAll('button[data-test-category-button]'));
            const match = buttons.find((b) => b.textContent.trim().toLowerCase() === labelName.toLowerCase());
            if (match && match.getAttribute('aria-selected') !== 'true') {
                match.click();
                await delay(180);
                return true;
            }
            return false;
        },

        async findCarouselRowBtn(carousel, modelId) {
            if (!carousel || !modelId) return null;
            let btn = document.getElementById(modelId);
            if (!btn) {
                await this.switchCarouselCategory(carousel, 'Gemini');
                btn = document.getElementById(modelId);
            }
            if (!btn) {
                await this.switchCarouselCategory(carousel, 'All');
                btn = document.getElementById(modelId);
            }
            return btn;
        },

        async selectCarouselModel(carousel, modelId, modelName) {
            const targetBtn = await this.findCarouselRowBtn(carousel, modelId);
            if (!targetBtn || this.isCarouselBtnRestricted(targetBtn)) {
                if (targetBtn) this.markModelRestricted(modelId);
                return { ok: false, reason: 'restricted' };
            }

            const targetSlug = (modelId || '').split('/').pop();
            const beforeSlug = this.getModelSlugFromUrl();
            const beforeText = document.querySelector('ms-model-selector button')?.textContent?.trim() || '';

            targetBtn.click();
            await delay(550);

            const hasGate = this.hasAiStudioUnavailableGate();
            const afterSlug = this.getModelSlugFromUrl();
            const afterText = document.querySelector('ms-model-selector button')?.textContent?.trim() || '';

            const switchedToTarget = (targetSlug && afterSlug)
                ? afterSlug === targetSlug
                : (!hasGate && (this.isCurrentModel(document.querySelector('ms-model-selector button'), modelId, modelName) || afterSlug !== beforeSlug || afterText !== beforeText));

            if (hasGate || !switchedToTarget) {
                this.closeOverlays();
                this.markModelRestricted(modelId);
                return { ok: false, reason: 'restricted' };
            }
            return { ok: true };
        },

        async scrapeModels({ keepOpen = false } = {}) {
            if (this.isScanning) return [];
            const selectorBtn = document.querySelector('ms-model-selector button');
            if (!selectorBtn) return [];

            let opened = false;
            let carousel = document.querySelector('ms-model-carousel');
            if (!carousel) {
                selectorBtn.click();
                opened = true;
                carousel = await waitForElement('ms-model-carousel', 3000);
            }
            if (!carousel) return [];

            await this.switchCarouselCategory(carousel, 'Gemini');
            await delay(200);

            const models = this.readModelsFromCarousel(carousel);
            if (opened && !keepOpen) {
                this.closeOverlays();
                await waitForCondition(() => !document.querySelector('ms-model-carousel'), 800);
            }
            return models;
        },

        async scrapeCurrentThinkingLevels() {
            const thinkingSelect = document.querySelector('mat-select[aria-label="Thinking Level"]');
            if (!thinkingSelect || thinkingSelect.getAttribute('aria-disabled') === 'true') return [];

            thinkingSelect.click();
            const panel = await waitForElement('.mat-mdc-select-panel', 2000);
            if (!panel) return [];

            await delay(80);
            const options = Array.from(document.querySelectorAll('.mat-mdc-select-panel mat-option'))
                .filter((opt) => opt.getAttribute('aria-disabled') !== 'true')
                .map((opt) => opt.textContent.trim())
                .filter(Boolean);

            this.closeOverlays();
            await delay(120);
            return options;
        },

        async scanAllModels() {
            const t = Store.t();
            if (this.isScanning) return { error: 'Scan already running.' };
            const modelBtn = await waitForElement('ms-model-selector button', 4000);
            if (!modelBtn) {
                UI.showToast(t.toastOpenChatFirst);
                return { error: 'No model selector.' };
            }

            this.isScanning = true;
            this.scanCancelled = false;
            const toastCtrl = await UI.showScanToast(() => {
                this.scanCancelled = true;
            });

            const originalModelId = this.getModelIdFromUrl() || Store.getActivePreset('aistudio').modelId;
            const knownLevels = Store.getKnownLevels();

            try {
                toastCtrl.update(t.scanReading, 5);
                modelBtn.click();
                const carousel = await waitForElement('ms-model-carousel', 3000);
                if (!carousel) {
                    toastCtrl.close();
                    return { error: 'Could not open model carousel.' };
                }

                await this.switchCarouselCategory(carousel, 'Gemini');
                await delay(200);

                const models = this.readModelsFromCarousel(carousel);
                this.closeOverlays();
                await delay(300);

                const unlockedModels = models.filter((m) => !m.restricted);
                let scannedCount = 0;

                for (let i = 0; i < unlockedModels.length; i++) {
                    if (this.scanCancelled) break;
                    const model = unlockedModels[i];
                    const pct = Math.round(((i + 1) / Math.max(1, unlockedModels.length)) * 90) + 5;
                    toastCtrl.update(t.scanStep(i + 1, unlockedModels.length, model.name), pct);

                    const openBtn = document.querySelector('ms-model-selector button');
                    if (!openBtn) break;
                    openBtn.click();

                    const modal = await waitForElement('ms-model-carousel', 2500);
                    if (!modal) continue;

                    const sel = await this.selectCarouselModel(modal, model.id, model.name);
                    if (sel.ok) {
                        await delay(250);
                        knownLevels[model.id] = await this.scrapeCurrentThinkingLevels();
                        scannedCount += 1;
                    } else {
                        this.closeOverlays();
                    }
                    await delay(200);
                }

                if (originalModelId) {
                    toastCtrl.update(t.scanRestoring, 98);
                    const openBtn = document.querySelector('ms-model-selector button');
                    if (openBtn) {
                        openBtn.click();
                        const modal = await waitForElement('ms-model-carousel', 2000);
                        if (modal) {
                            const origBtn = await this.findCarouselRowBtn(modal, originalModelId);
                            if (origBtn && !this.isCarouselBtnRestricted(origBtn)) origBtn.click();
                            else this.closeOverlays();
                        }
                    }
                }

                Store.saveKnownLevels(knownLevels);
                return { success: !this.scanCancelled, count: scannedCount, knownLevels };
            } finally {
                toastCtrl.close();
                this.isScanning = false;
                this.scanCancelled = false;
            }
        },

        capturePageToPreset(asNew = false) {
            const t = Store.t();
            const knownModels = Store.getModelsForCap('aistudio', this.liveCapKey);
            const selectorBtn = document.querySelector('ms-model-selector button');
            const btnText = selectorBtn?.textContent?.trim() || '';

            let modelId = this.getModelIdFromUrl();
            let modelName = '';

            if (modelId) {
                const match = knownModels.find((m) => m.id === modelId);
                modelName = match?.name || '';
            }
            if (!modelName && btnText) {
                const match = knownModels.find((m) => btnText.includes(m.name));
                if (match) {
                    modelId = match.id;
                    modelName = match.name;
                } else {
                    modelName = btnText.split('\n').map((s) => s.trim()).filter(Boolean)[0] || '';
                }
            }

            if (!modelId && !modelName) {
                UI.showToast(t.toastPresetCaptureFailed);
                return;
            }

            const activePreset = Store.getActivePreset('aistudio');
            const thinkingEl = document.querySelector('mat-select[aria-label="Thinking Level"] .mat-mdc-select-value-text');
            const thinkingLevel = thinkingEl?.textContent?.trim() || activePreset.thinkingLevel;

            const groundingBtn = document.querySelector('button[aria-label="Grounding with Google Search"]');
            const groundingMode = groundingBtn
                ? (groundingBtn.getAttribute('aria-checked') === 'true' ? 'on' : 'off')
                : activePreset.groundingMode;

            const captured = {
                modelId: modelId || activePreset.modelId,
                modelName: modelName || activePreset.modelName,
                thinkingLevel,
                groundingMode
            };

            const settings = Store.getSettings();
            const saveScope = this.liveCapKey && settings.editScopePreference !== 'global' ? 'tier' : 'global';

            if (asNew) {
                const res = Store.addPreset('aistudio', captured);
                UI.refreshLauncherText();
                UI.showToast(t.toastPresetCreated(`${res.preset.name} (${res.preset.modelName} · ${res.preset.thinkingLevel})`));
            } else {
                Store.updateActivePreset('aistudio', captured, { saveScope, capKey: this.liveCapKey });
                const updated = Store.getActivePreset('aistudio');
                UI.refreshLauncherText();
                UI.showToast(t.toastPresetUpdatedFromPage(updated.name));
            }
        },

        activatePresetByIndex(index) {
            const res = Store.switchToPresetIndex('aistudio', index);
            if (!res) return;
            if (this.thinkingRecheckTimer) {
                clearTimeout(this.thinkingRecheckTimer);
                this.thinkingRecheckTimer = null;
            }
            UI.refreshLauncherText();
            UI.showToast(Store.t().toastPresetSwitched(res.index + 1, res.preset));
            if (IS_AI_STUDIO) {
                this.userOverrodeSession = false;
                this.sessionConfigured = false;
                this.applyNow(true);
            }
        },

        cycleNextPreset() {
            const res = Store.cycleNextPreset('aistudio');
            if (!res) return;
            if (this.thinkingRecheckTimer) {
                clearTimeout(this.thinkingRecheckTimer);
                this.thinkingRecheckTimer = null;
            }
            UI.refreshLauncherText();
            UI.showToast(Store.t().toastPresetSwitched(res.index + 1, res.preset));
            if (IS_AI_STUDIO) {
                this.userOverrodeSession = false;
                this.sessionConfigured = false;
                this.applyNow(true);
            }
        },

        async applyGrounding(mode) {
            if (mode !== 'on' && mode !== 'off') return;
            const groundingBtn = await waitForElement('button[aria-label="Grounding with Google Search"]', 2500);
            if (!groundingBtn || groundingBtn.disabled || groundingBtn.getAttribute('aria-disabled') === 'true') return;
            const isChecked = groundingBtn.getAttribute('aria-checked') === 'true';
            if ((mode === 'off' && isChecked) || (mode === 'on' && !isChecked)) {
                groundingBtn.click();
                await delay(200);
            }
        },

        async applyThinkingLevel(targetLevel, force = false, { fallbackToDefault = false } = {}) {
            const thinkingSelect = await waitForElement('mat-select[aria-label="Thinking Level"]', 5000);
            if (!thinkingSelect || thinkingSelect.getAttribute('aria-disabled') === 'true' || (!force && this.userOverrodeSession) || this.isScanning) {
                return { ok: false, appliedLevel: null };
            }

            const readCurrent = () =>
                thinkingSelect.querySelector('.mat-mdc-select-value-text')?.textContent?.trim() || '';

            const knownMap = Store.getKnownLevels();
            const curModelId = this.getModelIdFromUrl() || Store.getActivePreset('aistudio').modelId;
            const needLevelsLearned = curModelId && (!knownMap[curModelId] || knownMap[curModelId].length === 0);

            if (!needLevelsLearned && readCurrent().toLowerCase() === targetLevel.toLowerCase()) {
                return { ok: true, appliedLevel: readCurrent() || targetLevel };
            }

            thinkingSelect.click();
            const panel = await waitForElement('.mat-mdc-select-panel', 2000);
            if (!panel) return { ok: false, appliedLevel: null };

            await delay(60);
            const options = Array.from(document.querySelectorAll('.mat-mdc-select-panel mat-option'));
            const enabledOptions = options.filter((o) => o.getAttribute('aria-disabled') !== 'true');
            const levels = enabledOptions.map((o) => o.textContent.trim()).filter(Boolean);

            if (curModelId && levels.length > 0) {
                knownMap[curModelId] = levels;
                Store.saveKnownLevels(knownMap);
            }

            const normTarget = targetLevel.trim().toLowerCase();
            if (readCurrent().toLowerCase() === normTarget) {
                this.closeOverlays();
                return { ok: true, appliedLevel: readCurrent() || targetLevel };
            }

            const exact = options.find((o) => o.textContent.trim().toLowerCase() === normTarget)
                || options.find((o) => o.textContent.trim().toLowerCase().includes(normTarget));

            if (exact && exact.getAttribute('aria-disabled') !== 'true') {
                const chosenLabel = exact.textContent.trim();
                exact.click();
                await delay(300);
                return { ok: true, appliedLevel: chosenLabel };
            }

            if (fallbackToDefault && enabledOptions.length > 0) {
                const defaultNorm = DEFAULT_AI_PRESET_1.thinkingLevel.toLowerCase();
                const fallbackOpt = enabledOptions.find((o) => o.textContent.trim().toLowerCase() === defaultNorm)
                    || enabledOptions[0];
                const chosenLabel = fallbackOpt.textContent.trim();
                if (readCurrent().toLowerCase() !== chosenLabel.toLowerCase()) {
                    fallbackOpt.click();
                    await delay(300);
                } else {
                    this.closeOverlays();
                }
                return { ok: true, appliedLevel: chosenLabel };
            }

            if (exact && exact.getAttribute('aria-disabled') === 'true') {
                this.closeOverlays();
                UI.showToast(Store.t().toastOptionRestricted(targetLevel));
                return { ok: false, appliedLevel: null };
            }

            this.closeOverlays();
            return { ok: false, appliedLevel: null };
        },

        async applyNow(force = false) {
            const settings = Store.getSettings();
            let preset = Store.getActivePreset('aistudio', settings);
            if (!settings.enableDefaults || this.isScanning || this.isApplying) return;
            if (!force && (this.sessionConfigured || this.userOverrodeSession)) return;
            if (!force && this.isOldChat()) {
                this.sessionConfigured = true;
                return;
            }

            this.isApplying = true;
            let configuredOk = false;
            let modelAllowed = true;

            try {
                if (preset.groundingMode === 'on' || preset.groundingMode === 'off') {
                    await this.applyGrounding(preset.groundingMode);
                }

                const modelBtn = await waitForElement('ms-model-selector button', 6000);
                if (!modelBtn || (!force && this.userOverrodeSession) || this.isScanning) return;

                if (Store.getModelsForCap('aistudio', this.liveCapKey).length === 0 || !this.liveCapKey) {
                    const prevCap = this.liveCapKey;
                    await this.scrapeModels({ keepOpen: true });
                    if (this.liveCapKey && this.liveCapKey !== prevCap) {
                        preset = Store.getActivePreset('aistudio', settings, this.liveCapKey);
                    }
                }

                const knownList = Store.getModelsForCap('aistudio', this.liveCapKey);
                if (!force && this.hasDifferentUrlModel(preset)) {
                    const urlModelId = this.getModelIdFromUrl();
                    const urlMeta = urlModelId ? knownList.find((m) => m.id === urlModelId) : null;
                    if (urlMeta && !isAiModelRestricted(urlMeta) && !this.hasAiStudioUnavailableGate()) {
                        this.sessionConfigured = true;
                        return;
                    }
                }

                const autoAvailable = knownList
                    .filter((m) => !isAiModelRestricted(m))
                    .sort((a, b) => {
                        const aScore = (a.deprecated ? 2 : 0) + (a.paid ? 1 : 0);
                        const bScore = (b.deprecated ? 2 : 0) + (b.paid ? 1 : 0);
                        return aScore - bScore;
                    })
                    .map((m) => ({ modelId: m.id, modelName: m.name }));

                const candidates = buildModelCandidates({
                    primaryId: preset.modelId,
                    primaryName: preset.modelName,
                    fallbacks: preset.fallbackModels,
                    defaultId: DEFAULT_AI_PRESET_1.modelId,
                    defaultName: DEFAULT_AI_PRESET_1.modelName,
                    availableModels: autoAvailable
                });

                let appliedCandidate = null;
                let fellBackFrom = null;

                for (let i = 0; i < candidates.length; i++) {
                    const c = candidates[i];
                    const knownMeta = knownList.find((m) => m.id === c.modelId);
                    if (knownMeta && isAiModelRestricted(knownMeta)) continue;
                    if (knownList.length > 0 && !knownMeta && c.kind !== 'primary' && c.kind !== 'fallback') continue;

                    if (this.isCurrentModel(modelBtn, c.modelId, c.modelName)) {
                        if (knownMeta && !isAiModelRestricted(knownMeta) && !this.hasAiStudioUnavailableGate()) {
                            appliedCandidate = c;
                            if (i > 0) fellBackFrom = preset.modelName;
                            break;
                        }
                        // If not in Gemini tab list (e.g. non-Gemini model or removed model), verify in carousel
                        let verifyCarousel = document.querySelector('ms-model-carousel');
                        if (!verifyCarousel) {
                            modelBtn.click();
                            verifyCarousel = await waitForElement('ms-model-carousel', 2500);
                        }
                        if (verifyCarousel) {
                            const rowBtn = await this.findCarouselRowBtn(verifyCarousel, c.modelId);
                            if (rowBtn && !this.isCarouselBtnRestricted(rowBtn) && !this.hasAiStudioUnavailableGate()) {
                                appliedCandidate = c;
                                if (i > 0) fellBackFrom = preset.modelName;
                                break;
                            }
                            if (rowBtn) this.markModelRestricted(c.modelId);
                        }
                        continue;
                    }

                    let carousel = document.querySelector('ms-model-carousel');
                    if (!carousel) {
                        modelBtn.click();
                        carousel = await waitForElement('ms-model-carousel', 2500);
                    }
                    if (!carousel) break;

                    this.readModelsFromCarousel(carousel);
                    const sel = await this.selectCarouselModel(carousel, c.modelId, c.modelName);
                    if (sel.ok) {
                        appliedCandidate = c;
                        if (i > 0) fellBackFrom = preset.modelName;
                        break;
                    } else {
                        this.closeOverlays();
                        await waitForCondition(() => !document.querySelector('ms-model-carousel'), 600);
                    }
                }

                if (document.querySelector('ms-model-carousel')) {
                    this.closeOverlays();
                    await waitForCondition(() => !document.querySelector('ms-model-carousel'), 600);
                }

                if (!appliedCandidate && candidates.length > 0) {
                    modelAllowed = false;
                    UI.showToast(Store.t().toastModelRestrictedKeep(preset.modelName));
                } else if (fellBackFrom && appliedCandidate) {
                    UI.showToast(Store.t().toastModelFallback(fellBackFrom, appliedCandidate.modelName));
                }

                if (modelAllowed && preset.thinkingLevel && (force || !this.userOverrodeSession)) {
                    const useFallbackLevel = Boolean(fellBackFrom);
                    const tlRes = await this.applyThinkingLevel(preset.thinkingLevel, force, {
                        fallbackToDefault: useFallbackLevel
                    });
                    configuredOk = tlRes.ok;
                    const expectedLevel = tlRes.appliedLevel || preset.thinkingLevel;
                    if (configuredOk && expectedLevel) {
                        if (this.thinkingRecheckTimer) clearTimeout(this.thinkingRecheckTimer);
                        this.thinkingRecheckTimer = setTimeout(() => {
                            this.thinkingRecheckTimer = null;
                            if (!this.isApplying && !this.userOverrodeSession && !this.isScanning && !this.isOldChat()) {
                                const sel = document.querySelector('mat-select[aria-label="Thinking Level"] .mat-mdc-select-value-text');
                                if (sel && sel.textContent.trim().toLowerCase() !== expectedLevel.toLowerCase()) {
                                    this.applyThinkingLevel(expectedLevel, false, { fallbackToDefault: useFallbackLevel });
                                }
                            }
                        }, 900);
                    }
                }
            } catch (err) {
                console.error('[ASPS] Failed applying preset defaults:', err);
            } finally {
                if (configuredOk || !modelAllowed) this.sessionConfigured = true;
                this.isApplying = false;
                if (!this.userOverrodeSession && !this.isScanning) {
                    this.closeOverlays();
                }
            }
        },

        onRouteChange() {
            const curAccount = getAccountIndexFromPath();
            const accountChanged = curAccount !== this.lastAccountIndex;
            if (accountChanged) {
                this.lastAccountIndex = curAccount;
                this.liveCapKey = null;
                this.runtimeBlockedIds.clear();
                this.lastModelSlug = null;
                this.sessionConfigured = false;
                this.userOverrodeSession = false;
            }
            if (!accountChanged && location.href === this.lastUrl) return;
            const currentSlug = this.getModelSlugFromUrl();
            if (!accountChanged && this.lastModelSlug && currentSlug && this.lastModelSlug !== currentSlug) {
                this.userOverrodeSession = true;
                this.sessionConfigured = true;
            }
            this.lastUrl = location.href;
            this.lastModelSlug = currentSlug;

            const active = Store.getActivePreset('aistudio');
            if (!this.isOldChat() && (accountChanged || !this.hasDifferentUrlModel(active)) && !this.isScanning) {
                this.sessionConfigured = false;
                this.userOverrodeSession = false;
                setTimeout(() => this.applyNow(false), 450);
            } else {
                this.sessionConfigured = true;
            }
        },

        attachListeners() {
            let awaitingThinkingChoice = false;

            document.addEventListener('click', (e) => {
                if (!e.isTrusted || this.isScanning) return;
                if (e.target.closest('#asps-shadow-host')) return;

                const modelRow = e.target.closest('button[id^="model-carousel-row-"]');
                if (modelRow) {
                    this.userOverrodeSession = true;
                    this.sessionConfigured = true;
                    const carousel = modelRow.closest('ms-model-carousel');
                    if (carousel) this.readModelsFromCarousel(carousel);
                    const settings = Store.getSettings();
                    if (settings.stickySync && !this.isCarouselBtnRestricted(modelRow)) {
                        const name = modelRow.querySelector('.model-title-text')?.textContent?.trim();
                        if (name) {
                            const saveScope = this.liveCapKey && settings.editScopePreference !== 'global' ? 'tier' : 'global';
                            Store.updateActivePreset('aistudio', { modelId: modelRow.id, modelName: name }, { saveScope, capKey: this.liveCapKey });
                            UI.refreshLauncherText();
                            UI.showToast(Store.t().toastModelUpdated(name));
                        }
                    }
                    return;
                }

                if (e.target.closest('ms-model-selector button')) {
                    this.userOverrodeSession = true;
                    this.sessionConfigured = true;
                    setTimeout(() => {
                        const carousel = document.querySelector('ms-model-carousel');
                        if (carousel) this.readModelsFromCarousel(carousel);
                    }, 300);
                    return;
                }

                if (e.target.closest('mat-select[aria-label="Thinking Level"]')) {
                    awaitingThinkingChoice = true;
                    setTimeout(() => { awaitingThinkingChoice = false; }, 10000);
                    return;
                }

                const matOpt = e.target.closest('.mat-mdc-select-panel mat-option');
                if (matOpt && awaitingThinkingChoice) {
                    awaitingThinkingChoice = false;
                    this.userOverrodeSession = true;
                    this.sessionConfigured = true;

                    const chosen = matOpt.textContent.trim();
                    const allLevels = Array.from(document.querySelectorAll('.mat-mdc-select-panel mat-option'))
                        .filter((o) => o.getAttribute('aria-disabled') !== 'true')
                        .map((o) => o.textContent.trim())
                        .filter(Boolean);
                    const curModelId = this.getModelIdFromUrl() || Store.getActivePreset('aistudio').modelId;
                    if (curModelId && allLevels.length > 0) {
                        const map = Store.getKnownLevels();
                        map[curModelId] = allLevels;
                        Store.saveKnownLevels(map);
                    }

                    const settings = Store.getSettings();
                    if (chosen && settings.stickySync && matOpt.getAttribute('aria-disabled') !== 'true') {
                        const saveScope = this.liveCapKey && settings.editScopePreference !== 'global' ? 'tier' : 'global';
                        Store.updateActivePreset('aistudio', { thinkingLevel: chosen }, { saveScope, capKey: this.liveCapKey });
                        UI.refreshLauncherText();
                        UI.showToast(Store.t().toastThinkingUpdated(chosen));
                    }
                    return;
                }

                if (e.target.closest('button[aria-label="New chat"]')) {
                    this.sessionConfigured = false;
                    this.userOverrodeSession = false;
                    this.lastModelSlug = null;
                    setTimeout(() => this.applyNow(false), 900);
                    return;
                }

                if (e.target.closest('a.prompt-link')) {
                    this.sessionConfigured = true;
                }
            }, true);
        }
    };

    // =========================================================================
    // 9. SPA ROUTE HOOK & INITIALIZATION
    // =========================================================================

    function installRouteHooks() {
        const handleRoute = () => {
            Switcher.evaluateCurrentUrl();
            if (IS_AI_STUDIO) Defaults.onRouteChange();
            else if (IS_GEMINI) GeminiApp.onRouteChange();
        };

        const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

        if (IS_EXTENSION) {
            window.addEventListener('message', (event) => {
                if (event.source === window && event.origin === location.origin && event.data?.__aspsRouteHref) {
                    queueMicrotask(handleRoute);
                }
            });
            window.addEventListener('popstate', handleRoute);
            if (EXT_API?.runtime?.onMessage) {
                EXT_API.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
                    if (!msg || typeof msg.type !== 'string') return false;
                    if (msg.type === 'ASPS_ROUTE_CHANGE') {
                        queueMicrotask(handleRoute);
                        sendResponse({ ok: true });
                        return false;
                    }
                    if (msg.type === 'ASPS_GET_STATUS') {
                        const scope = currentScope();
                        sendResponse({
                            ok: true,
                            scope,
                            capKey: activeController(scope).liveCapKey || Store.getEffectiveCapKey(scope),
                            isScanning: Defaults.isScanning
                        });
                        return false;
                    }
                    if (msg.type === 'ASPS_OPEN_SETTINGS') {
                        UI.openSettingsModal(msg.scope || null);
                        sendResponse({ ok: true });
                        return false;
                    }
                    if (msg.type === 'ASPS_APPLY_NOW') {
                        activeController().applyNow(true);
                        sendResponse({ ok: true });
                        return false;
                    }
                    if (msg.type === 'ASPS_NEXT_PRESET') {
                        activeController().cycleNextPreset();
                        sendResponse({ ok: true });
                        return false;
                    }
                    if (msg.type === 'ASPS_ACTIVATE_PRESET' && typeof msg.index === 'number') {
                        activeController().activatePresetByIndex(msg.index);
                        sendResponse({ ok: true });
                        return false;
                    }
                    if (msg.type === 'ASPS_SCAN_MODELS' && IS_AI_STUDIO) {
                        Defaults.scanAllModels();
                        sendResponse({ ok: true });
                        return false;
                    }
                    return false;
                });
            }
        } else if (pageWin.navigation && typeof pageWin.navigation.addEventListener === 'function') {
            pageWin.navigation.addEventListener('currententrychange', () => {
                queueMicrotask(handleRoute);
            });
        } else {
            const wrapHistory = (method) => {
                const orig = pageWin.history[method];
                pageWin.history[method] = function (...args) {
                    const res = orig.apply(this, args);
                    queueMicrotask(handleRoute);
                    return res;
                };
            };
            wrapHistory('pushState');
            wrapHistory('replaceState');
            pageWin.addEventListener('popstate', handleRoute);
        }

        document.addEventListener('pointerdown', (e) => {
            if (!e.isTrusted) return;
            if (e.target.closest('#asps-shadow-host')) return;
            // Any user click inside the loaded page cancels pending restriction-watch timers
            // so intentional SPA navigation (e.g. clicking "New chat") is never hijacked back.
            Switcher.cancelPending();
        }, true);

        document.addEventListener('keydown', (e) => {
            if (!e.isTrusted) return;
            // Cancel pending restriction-watch on navigation shortcuts (e.g. Ctrl+Shift+O New chat)
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyO') {
                Switcher.cancelPending();
            }
        }, true);
    }

    function registerShortcutsAndMenu() {
        const t = Store.t();
        if (!IS_EXTENSION && typeof GM_registerMenuCommand === 'function') {
            try {
                GM_registerMenuCommand(t.menuOpen, () => {
                    UI.openSettingsModal();
                });
                GM_registerMenuCommand(t.menuApply, () => {
                    activeController().applyNow(true);
                });
                GM_registerMenuCommand(t.menuNextPreset, () => {
                    activeController().cycleNextPreset();
                });
                if (IS_AI_STUDIO) {
                    GM_registerMenuCommand(t.menuScan, () => {
                        Defaults.scanAllModels();
                    });
                }
            } catch {
                // Ignore if GM_registerMenuCommand is unavailable
            }
        }

        window.addEventListener('keydown', (e) => {
            if (!e.altKey || !e.shiftKey) return;

            if (e.code === 'KeyS') {
                e.preventDefault();
                UI.openSettingsModal();
                return;
            }
            if (e.code === 'KeyP') {
                e.preventDefault();
                activeController().cycleNextPreset();
                return;
            }
            if (/^Digit[1-9]$/.test(e.code)) {
                const idx = parseInt(e.code.slice(5), 10) - 1;
                const scope = currentScope();
                if (idx < Store.getPresetList(scope).length) {
                    e.preventDefault();
                    activeController(scope).activatePresetByIndex(idx);
                }
            }
        });
    }

    async function bootstrap() {
        await StorageBridge.init();
        if (IS_EXTENSION) {
            StorageBridge.onChange((changedKeys) => {
                if (changedKeys.includes(STORAGE_KEYS.SETTINGS)) {
                    UI.mountLauncher();
                }
            });
        }

        // Run switcher immediately once storage cache is hydrated
        Switcher.evaluateCurrentUrl();
        installRouteHooks();
        registerShortcutsAndMenu();

        const onReady = () => {
            const startSiteApp = () => {
                UI.mountLauncher();
                if (IS_AI_STUDIO) {
                    Defaults.attachListeners();
                    setTimeout(() => Defaults.applyNow(false), 1100);
                } else if (IS_GEMINI) {
                    GeminiApp.attachListeners();
                    setTimeout(() => GeminiApp.applyNow(false), 1100);
                }
            };

            const settings = Store.getSettings();
            if (!settings.language) {
                UI.openLanguagePickerModal(() => {
                    startSiteApp();
                });
            } else {
                startSiteApp();
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', onReady, { once: true });
        } else {
            onReady();
        }
    }

    bootstrap();
})();
