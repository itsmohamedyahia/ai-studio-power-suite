import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const EXT_SRC = path.join(SRC, 'extension');

const header = fs.readFileSync(path.join(SRC, 'userscript-header.txt'), 'utf8');
const core = fs.readFileSync(path.join(SRC, 'power-suite-core.js'), 'utf8');

// 1. Rebuild canonical Tampermonkey userscript
const userscriptOut = path.join(ROOT, 'ai-studio-power-suite.user.js');
fs.writeFileSync(userscriptOut, header + core, 'utf8');

// 2. Shared manifest base
const baseManifest = {
    manifest_version: 3,
    name: 'AI Studio & Gemini Power Suite',
    version: '3.3.0',
    description: 'Presets (model, thinking level, Grounding / Gemini tools & Chat/Task mode), account switcher, and 44-language UI.',
    author: 'Mohamed Yahia',
    homepage_url: 'https://github.com/itsmohamedyahia',
    icons: {
        '16': 'icons/icon-16.png',
        '32': 'icons/icon-32.png',
        '48': 'icons/icon-48.png',
        '128': 'icons/icon-128.png'
    },
    permissions: ['storage'],
    host_permissions: [
        'https://aistudio.google.com/*',
        'https://gemini.google.com/*',
        'https://script.google.com/*',
        'https://script.googleusercontent.com/*'
    ],
    action: {
        default_popup: 'popup.html',
        default_title: 'AI Studio & Gemini Power Suite',
        default_icon: {
            '16': 'icons/icon-16.png',
            '32': 'icons/icon-32.png',
            '48': 'icons/icon-48.png'
        }
    },
    content_scripts: [
        {
            matches: [
                'https://aistudio.google.com/*',
                'https://gemini.google.com/*'
            ],
            js: ['route-hook.js'],
            run_at: 'document_start',
            world: 'MAIN'
        },
        {
            matches: [
                'https://aistudio.google.com/*',
                'https://gemini.google.com/*'
            ],
            js: ['content.js'],
            run_at: 'document_start',
            world: 'ISOLATED'
        }
    ]
};

const targets = [
    {
        dir: path.join(ROOT, 'extensions', 'chrome'),
        manifest: {
            ...baseManifest,
            background: {
                service_worker: 'background.js'
            }
        }
    },
    {
        dir: path.join(ROOT, 'extensions', 'firefox'),
        manifest: {
            ...baseManifest,
            background: {
                scripts: ['background.js']
            },
            browser_specific_settings: {
                gecko: {
                    id: 'ai-studio-power-suite@myahia.dev',
                    strict_min_version: '128.0',
                    data_collection_permissions: {
                        required: ['none']
                    }
                }
            }
        }
    }
];

const staticFiles = ['background.js', 'route-hook.js', 'popup.html', 'popup.css', 'popup.js'];
const iconFiles = ['icon-16.png', 'icon-32.png', 'icon-48.png', 'icon-128.png'];

for (const target of targets) {
    fs.mkdirSync(path.join(target.dir, 'icons'), { recursive: true });
    fs.writeFileSync(path.join(target.dir, 'content.js'), core, 'utf8');
    for (const file of staticFiles) {
        fs.copyFileSync(path.join(EXT_SRC, file), path.join(target.dir, file));
    }
    for (const icon of iconFiles) {
        fs.copyFileSync(path.join(EXT_SRC, 'icons', icon), path.join(target.dir, 'icons', icon));
    }
    fs.writeFileSync(
        path.join(target.dir, 'manifest.json'),
        JSON.stringify(target.manifest, null, 2) + '\n',
        'utf8'
    );
}

console.log('Built userscript + extensions/chrome + extensions/firefox cleanly.');
