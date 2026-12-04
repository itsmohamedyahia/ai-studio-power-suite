(() => {
    'use strict';

    if (window.__aspsMainRouteHookInstalled) return;
    window.__aspsMainRouteHookInstalled = true;

    const notify = () => {
        try {
            window.postMessage({ __aspsRouteHref: location.href }, location.origin);
        } catch {
            // Ignore cross-origin or restricted postMessage failures
        }
    };

    if (window.navigation && typeof window.navigation.addEventListener === 'function') {
        window.navigation.addEventListener('currententrychange', () => {
            queueMicrotask(notify);
        });
    } else {
        for (const method of ['pushState', 'replaceState']) {
            const orig = history[method];
            if (typeof orig !== 'function') continue;
            history[method] = function (...args) {
                const res = orig.apply(this, args);
                queueMicrotask(notify);
                return res;
            };
        }
        window.addEventListener('popstate', notify);
    }
})();
