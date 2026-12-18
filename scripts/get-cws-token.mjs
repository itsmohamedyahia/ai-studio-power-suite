import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');

function readEnv() {
    if (!fs.existsSync(ENV_PATH)) throw new Error('Missing .env file.');
    const map = {};
    for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq === -1) continue;
        map[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
    return map;
}

function saveEnvKey(key, value) {
    const content = fs.readFileSync(ENV_PATH, 'utf8');
    const re = new RegExp(`^${key}=.*$`, 'm');
    const next = re.test(content)
        ? content.replace(re, `${key}=${value}`)
        : `${content.replace(/\s*$/, '')}\n${key}=${value}\n`;
    fs.writeFileSync(ENV_PATH, next, 'utf8');
}

const env = readEnv();
const clientId = env.CWS_CLIENT_ID;
const clientSecret = env.CWS_CLIENT_SECRET;
if (!clientId || !clientSecret) {
    console.error('Please fill CWS_CLIENT_ID and CWS_CLIENT_SECRET in .env first.');
    process.exit(1);
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${server.address().port}`);
    const code = url.searchParams.get('code');
    const err = url.searchParams.get('error');
    if (err) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end(`Authorization failed: ${err}`);
        server.close();
        process.exit(1);
    }
    if (!code) {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('Waiting for Google authorization callback...');
        return;
    }

    const redirectUri = `http://127.0.0.1:${server.address().port}`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code'
        })
    });
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.refresh_token) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Failed to get refresh token. Check terminal.');
        console.error('Token exchange failed:', tokenRes.status, tokenJson.error || tokenJson.error_description || '');
        server.close();
        process.exit(1);
    }

    saveEnvKey('CWS_REFRESH_TOKEN', tokenJson.refresh_token);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Success! CWS_REFRESH_TOKEN saved to .env. You can close this tab.');
    console.log('Saved CWS_REFRESH_TOKEN to .env successfully.');
    server.close();
});

server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    const redirectUri = `http://127.0.0.1:${port}`;
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/chromewebstore');
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');

    console.log('Opening browser for Google authorization...\nIf it does not open, visit:\n' + authUrl.toString());
    if (process.platform === 'win32') {
        exec(`start "" "${authUrl.toString()}"`);
    }
});
