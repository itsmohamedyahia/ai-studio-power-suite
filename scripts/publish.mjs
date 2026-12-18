import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadDotEnv() {
    const envPath = path.join(ROOT, '.env');
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq === -1) continue;
        const key = trimmed.slice(0, eq).trim();
        const val = trimmed.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
        if (!(key in process.env)) process.env[key] = val;
    }
}

function getVersion() {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
}

function requireEnv(keys) {
    const missing = keys.filter((k) => !process.env[k]);
    if (missing.length > 0) {
        throw new Error(`Missing required .env variables: ${missing.join(', ')}`);
    }
}

function base64Url(input) {
    return Buffer.from(input)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function createAmoJwt(issuer, secret) {
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64Url(JSON.stringify({
        iss: issuer,
        jti: crypto.randomUUID(),
        iat: now,
        exp: now + 60
    }));
    const sig = crypto
        .createHmac('sha256', secret)
        .update(`${header}.${payload}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
    return `${header}.${payload}.${sig}`;
}

async function publishChrome(version) {
    requireEnv(['CWS_EXTENSION_ID', 'CWS_CLIENT_ID', 'CWS_CLIENT_SECRET', 'CWS_REFRESH_TOKEN']);
    const zipPath = path.join(ROOT, 'dist', `ai-studio-power-suite-chrome-v${version}.zip`);
    if (!fs.existsSync(zipPath)) throw new Error(`Missing zip: ${zipPath}`);

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: process.env.CWS_CLIENT_ID,
            client_secret: process.env.CWS_CLIENT_SECRET,
            refresh_token: process.env.CWS_REFRESH_TOKEN,
            grant_type: 'refresh_token'
        })
    });
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(`CWS token exchange failed (${tokenRes.status}): ${JSON.stringify(tokenJson)}`);
    }

    const itemId = process.env.CWS_EXTENSION_ID;
    const headers = { Authorization: `Bearer ${tokenJson.access_token}` };
    const zipBuf = fs.readFileSync(zipPath);

    const uploadRes = await fetch(`https://www.googleapis.com/upload/chromewebstore/v1.1/items/${itemId}`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/zip' },
        body: zipBuf
    });
    const uploadJson = await uploadRes.json();
    console.log('[CWS] Upload:', uploadRes.status, JSON.stringify(uploadJson));
    if (!uploadRes.ok || uploadJson.uploadState === 'FAILURE') {
        throw new Error(`CWS upload failed: ${JSON.stringify(uploadJson)}`);
    }

    const pubRes = await fetch(`https://www.googleapis.com/chromewebstore/v1.1/items/${itemId}/publish`, {
        method: 'POST',
        headers
    });
    const pubJson = await pubRes.json();
    console.log('[CWS] Publish:', pubRes.status, JSON.stringify(pubJson));
    if (!pubRes.ok) {
        throw new Error(`CWS publish failed: ${JSON.stringify(pubJson)}`);
    }
}

async function publishFirefox(version) {
    requireEnv(['AMO_ADDON_ID', 'AMO_JWT_ISSUER', 'AMO_JWT_SECRET']);
    const zipPath = path.join(ROOT, 'dist', `ai-studio-power-suite-firefox-v${version}.zip`);
    if (!fs.existsSync(zipPath)) throw new Error(`Missing zip: ${zipPath}`);

    const authHeader = `JWT ${createAmoJwt(process.env.AMO_JWT_ISSUER, process.env.AMO_JWT_SECRET)}`;
    const form = new FormData();
    form.append('upload', new Blob([fs.readFileSync(zipPath)], { type: 'application/zip' }), path.basename(zipPath));
    form.append('channel', 'listed');

    const uploadRes = await fetch('https://addons.mozilla.org/api/v5/addons/upload/', {
        method: 'POST',
        headers: { Authorization: authHeader },
        body: form
    });
    const uploadJson = await uploadRes.json();
    if (!uploadRes.ok || !uploadJson.uuid) {
        throw new Error(`AMO upload failed (${uploadRes.status}): ${JSON.stringify(uploadJson)}`);
    }
    console.log('[AMO] Upload UUID:', uploadJson.uuid);

    let validated = uploadJson;
    for (let i = 0; i < 30 && !validated.processed; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const pollRes = await fetch(`https://addons.mozilla.org/api/v5/addons/upload/${uploadJson.uuid}/`, {
            headers: { Authorization: `JWT ${createAmoJwt(process.env.AMO_JWT_ISSUER, process.env.AMO_JWT_SECRET)}` }
        });
        validated = await pollRes.json();
    }
    if (!validated.valid) {
        throw new Error(`AMO validation failed: ${JSON.stringify(validated.validation || validated)}`);
    }

    const addonId = encodeURIComponent(process.env.AMO_ADDON_ID);
    const verRes = await fetch(`https://addons.mozilla.org/api/v5/addons/addon/${addonId}/versions/`, {
        method: 'POST',
        headers: {
            Authorization: `JWT ${createAmoJwt(process.env.AMO_JWT_ISSUER, process.env.AMO_JWT_SECRET)}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ upload: uploadJson.uuid })
    });
    const verJson = await verRes.json();
    console.log('[AMO] Version submit:', verRes.status, JSON.stringify({ id: verJson.id, version: verJson.version }));
    if (!verRes.ok) {
        throw new Error(`AMO version submit failed: ${JSON.stringify(verJson)}`);
    }
}

loadDotEnv();
const target = (process.argv[2] || 'all').toLowerCase();
const version = getVersion();

try {
    if (target === 'chrome' || target === 'all') await publishChrome(version);
    if (target === 'firefox' || target === 'all') await publishFirefox(version);
} catch (err) {
    console.error(err.message);
    process.exit(1);
}
