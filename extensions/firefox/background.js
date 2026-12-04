(() => {
    'use strict';

    const extApi = globalThis.browser ?? globalThis.chrome;
    const TARGET_ORIGINS = new Set([
        'https://aistudio.google.com',
        'https://gemini.google.com'
    ]);

    function isTargetUrl(urlStr) {
        if (!urlStr) return false;
        try {
            return TARGET_ORIGINS.has(new URL(urlStr).origin);
        } catch {
            return false;
        }
    }

    extApi.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
        if (!changeInfo.url || !isTargetUrl(changeInfo.url)) return;
        try {
            await extApi.tabs.sendMessage(tabId, {
                type: 'ASPS_ROUTE_CHANGE',
                url: changeInfo.url
            });
        } catch {
            // Content script may not be mounted yet during initial navigation
        }
    });

    extApi.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (!msg || msg.type !== 'ASPS_SUBMIT_FEEDBACK') return false;
        (async () => {
            try {
                const url = typeof msg.url === 'string' ? msg.url.trim() : '';
                if (!url.startsWith('https://script.google.com/macros/')) {
                    sendResponse({ ok: false, error: 'Feedback endpoint is not configured.' });
                    return;
                }
                const res = await fetch(url, {
                    method: 'POST',
                    credentials: 'omit',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify(msg.payload),
                    redirect: 'follow'
                });
                const text = await res.text();
                let data = null;
                try { data = JSON.parse(text); } catch { /* Non-JSON response */ }
                if (!res.ok || (data && data.ok === false)) {
                    sendResponse({
                        ok: false,
                        error: data?.error || `HTTP ${res.status}`
                    });
                    return;
                }
                sendResponse({ ok: true, data });
            } catch (err) {
                sendResponse({ ok: false, error: err?.message || 'Network error' });
            }
        })();
        return true;
    });
})();
