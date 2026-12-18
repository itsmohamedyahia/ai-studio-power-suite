import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const coreSrc = fs.readFileSync(path.join(ROOT, 'src', 'power-suite-core.js'), 'utf8');
const popupSrc = fs.readFileSync(path.join(ROOT, 'src', 'extension', 'popup.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function extractFn(src, regex, label) {
    const match = src.match(regex);
    assert.ok(match, `Could not extract ${label}`);
    return match[0];
}

test('versions stay aligned across source, manifests, userscript, and package.json', () => {
    const appVer = coreSrc.match(/const APP_VERSION = '([^']+)'/)?.[1];
    const headerVer = fs.readFileSync(path.join(ROOT, 'src', 'userscript-header.txt'), 'utf8').match(/@version\s+(\S+)/)?.[1];
    const userVer = fs.readFileSync(path.join(ROOT, 'ai-studio-power-suite.user.js'), 'utf8').match(/@version\s+(\S+)/)?.[1];
    const chromeVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'extensions', 'chrome', 'manifest.json'), 'utf8')).version;
    const firefoxVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'extensions', 'firefox', 'manifest.json'), 'utf8')).version;

    assert.equal(appVer, pkg.version);
    assert.equal(headerVer, pkg.version);
    assert.equal(userVer, pkg.version);
    assert.equal(chromeVer, pkg.version);
    assert.equal(firefoxVer, pkg.version);
});

test('fresh install defaults use verified live Gemini Helium models', () => {
    assert.match(coreSrc, /modelName:\s*'Gemini Helium'/);
    assert.match(coreSrc, /modelId:\s*'model-carousel-row-models\/gemini-helium'/);
    assert.match(coreSrc, /chatModelName:\s*'Helium'/);
    assert.match(coreSrc, /taskModelName:\s*'Helium'/);
    assert.match(coreSrc, /thinkingLevel:\s*'Low'/);

    assert.match(popupSrc, /modelName:\s*'Gemini Helium'/);
    assert.match(popupSrc, /modelId:\s*'model-carousel-row-models\/gemini-helium'/);
    assert.match(popupSrc, /chatModelName:\s*'Helium'/);
    assert.match(popupSrc, /taskModelName:\s*'Helium'/);
    assert.match(popupSrc, /thinkingLevel:\s*'Low'/);
});

test('Gemini preset normalization migrates Hydrogen names to Helium without touching other models', () => {
    const fnBody = extractFn(coreSrc, /function normalizeGeminiPreset\(p, idx\) \{[\s\S]*?\r?\n    \}/, 'normalizeGeminiPreset');
    const DEFAULT_GEMINI_PRESET_1 = {
        chatModelId: '56fdd199312815e2',
        chatModelName: 'Helium',
        taskModelId: '56fdd199312815e2',
        taskModelName: 'Helium',
        thinkingLevel: 'Low'
    };
    const normalizeGeminiPreset = new Function(
        'DEFAULT_GEMINI_PRESET_1',
        'normalizeFallbackList',
        `return ${fnBody}`
    )(DEFAULT_GEMINI_PRESET_1, (x) => (Array.isArray(x) ? x : []));

    const migrated = normalizeGeminiPreset({
        id: 'gpreset-1',
        chatModelName: '4 Hydrogen',
        chatModelId: '56fdd199312815e2',
        taskModelName: 'Gemini 4 Hydrogen',
        taskModelId: '56fdd199312815e2'
    }, 0);
    assert.equal(migrated.chatModelName, 'Helium');
    assert.equal(migrated.taskModelName, 'Helium');

    const untouched = normalizeGeminiPreset({
        id: 'gpreset-2',
        chatModelName: 'Neon',
        chatModelId: 'e6fa609c3fa255c0',
        taskModelName: 'Neon',
        taskModelId: 'e6fa609c3fa255c0'
    }, 1);
    assert.equal(untouched.chatModelName, 'Neon');
    assert.equal(untouched.taskModelName, 'Neon');
});

test('Gemini model lookup prefers matching name over reused mode ID, with ID fallback', () => {
    const methodBody = extractFn(coreSrc, /findModelMenuItem\(menu, modelId, modelName\) \{[\s\S]*?\r?\n        \},/, 'findModelMenuItem');
    const findModelMenuItem = new Function(`return ({${methodBody}}).findModelMenuItem`)();

    const makeItem = (id, label, sub) => ({
        closest: () => null,
        getAttribute: (k) => (k === 'data-mode-id' ? id : null),
        querySelector: (sel) => (sel === '.label' ? { textContent: label } : sel === '.sublabel' ? { textContent: sub } : null)
    });

    const reusedIdMenu = {
        querySelectorAll: () => [
            makeItem('56fdd199312815e2', 'Everyday help', 'Different Model'),
            makeItem('new_helium_id', 'Everyday help', 'Helium')
        ]
    };
    assert.equal(findModelMenuItem(reusedIdMenu, '56fdd199312815e2', 'Helium')?.getAttribute('data-mode-id'), 'new_helium_id');

    const sameIdMenu = {
        querySelectorAll: () => [
            makeItem('56fdd199312815e2', 'Everyday help', 'Helium'),
            makeItem('e6fa609c3fa255c0', 'Deeper analysis', 'Neon')
        ]
    };
    assert.equal(findModelMenuItem(sameIdMenu, '56fdd199312815e2', 'Helium')?.getAttribute('data-mode-id'), '56fdd199312815e2');

    const renamedInPlaceMenu = {
        querySelectorAll: () => [
            makeItem('e6fa609c3fa255c0', 'Deeper analysis', 'Renamed Future Model')
        ]
    };
    assert.equal(findModelMenuItem(renamedInPlaceMenu, 'e6fa609c3fa255c0', 'Neon')?.getAttribute('data-mode-id'), 'e6fa609c3fa255c0');
});

test('popup applies tierOverrides via live capKey and capRegistry, and migrates Gemini Hydrogen names', () => {
    const fnAccount = extractFn(popupSrc, /function getAccountIndexFromUrl\(urlStr\) \{[\s\S]*?\r?\n    \}/, 'getAccountIndexFromUrl');
    const fnCap = extractFn(popupSrc, /function getEffectiveCapKey\(scope\) \{[\s\S]*?\r?\n    \}/, 'getEffectiveCapKey');
    const fnMig = extractFn(popupSrc, /function applyGeminiHeliumMigration\(preset\) \{[\s\S]*?\r?\n    \}/, 'applyGeminiHeliumMigration');
    const fnEff = extractFn(popupSrc, /function getEffectivePreset\(scope, basePreset\) \{[\s\S]*?\r?\n    \}/, 'getEffectivePreset');

    const makeHarness = (state) => new Function(
        'state',
        'DEFAULT_GEMINI_PRESET',
        `${fnAccount}\n${fnCap}\n${fnMig}\n${fnEff}\nreturn { getEffectiveCapKey, getEffectivePreset };`
    )(state, { chatModelName: 'Helium', taskModelName: 'Helium' });

    // Regression case from Issue #01: base preset is stale Hydrogen, tier override is Helium Low
    const baseAiPreset = {
        id: 'preset-1',
        name: 'Preset 1',
        modelName: 'Gemini 4 Hydrogen',
        modelId: 'model-carousel-row-models/gemini-4-hydrogen',
        thinkingLevel: 'Low',
        groundingMode: 'off'
    };
    const liveState = {
        tabScope: 'aistudio',
        liveCapKey: 'cap-free-tier',
        activeTab: { url: 'https://aistudio.google.com/u/1/prompts/new_chat' },
        capRegistry: { accountCaps: {} },
        settings: {
            tierOverrides: {
                aistudio: {
                    'cap-free-tier': {
                        'preset-1': {
                            modelName: 'Gemini Helium',
                            modelId: 'model-carousel-row-models/gemini-helium',
                            thinkingLevel: 'Low'
                        }
                    }
                },
                gemini: {}
            }
        }
    };
    const hLive = makeHarness(liveState);
    assert.equal(hLive.getEffectiveCapKey('aistudio'), 'cap-free-tier');
    assert.equal(hLive.getEffectivePreset('aistudio', baseAiPreset).modelName, 'Gemini Helium');
    assert.equal(hLive.getEffectivePreset('aistudio', baseAiPreset).thinkingLevel, 'Low');

    // Stored registry fallback when liveCapKey is unavailable (e.g., popup opened on another tab)
    const offlineState = {
        tabScope: null,
        liveCapKey: null,
        activeTab: { url: 'https://example.com' },
        capRegistry: { accountCaps: { 'aistudio:u0': 'cap-free-tier' } },
        settings: liveState.settings
    };
    const hOffline = makeHarness(offlineState);
    assert.equal(hOffline.getEffectivePreset('aistudio', baseAiPreset).modelName, 'Gemini Helium');

    // Without matching tier override, base preset is returned unchanged
    const noOverrideState = {
        tabScope: 'aistudio',
        liveCapKey: 'cap-other-tier',
        activeTab: { url: 'https://aistudio.google.com/prompts/new_chat' },
        capRegistry: { accountCaps: {} },
        settings: liveState.settings
    };
    const hNone = makeHarness(noOverrideState);
    assert.equal(hNone.getEffectivePreset('aistudio', baseAiPreset).modelName, 'Gemini 4 Hydrogen');

    // Gemini Hydrogen legacy preset name migrates to Helium in popup too
    const geminiLegacy = { id: 'gpreset-1', chatModelName: '4 Hydrogen', taskModelName: '4 Hydrogen' };
    assert.equal(hNone.getEffectivePreset('gemini', geminiLegacy).chatModelName, 'Helium');
    assert.equal(hNone.getEffectivePreset('gemini', geminiLegacy).taskModelName, 'Helium');

    // Ensure init always queries ASPS_GET_STATUS even when detectScopeFromUrl already matched
    assert.doesNotMatch(popupSrc, /if \(!state\.tabScope && state\.activeTab\?\.id\)/);
    assert.match(popupSrc, /if \(state\.activeTab\?\.id\)/);
    assert.match(popupSrc, /storage\?\.onChanged\?\.addListener/);
});
