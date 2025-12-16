const { chromium } = require('playwright');
const s = (v) => {
  const seen = new WeakSet();
  const walk = (val) => {
    if (val === null || typeof val !== 'object') {
      if (typeof val === 'bigint') return val.toString();
      if (val instanceof Error) return { name: val.name, message: val.message, stack: val.stack };
      return val;
    }
    if (seen.has(val)) return '[Circular]';
    seen.add(val);
    if (Array.isArray(val)) return val.map(walk);
    if (val instanceof Date) return val.toISOString();
    const out = {};
    for (const [k, v2] of Object.entries(val)) out[k] = walk(v2);
    return out;
  };
  try {
    return JSON.stringify(walk(v));
  } catch {
    return String(v);
  }
};
// cineby.gd
(async () => {
  const args = [
    '--auto-open-devtools-for-tabs',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-domain-reliability',
    '--disable-sync',
    '--metrics-recording-only',
    '--no-first-run',
    '--safebrowsing-disable-auto-update',
    '--disable-client-side-phishing-detection',
    '--disable-default-apps',
    '--disable-variations',
    '--disable-quic',
    '--dns-prefetch-disable',
    '--disable-features=PreconnectToOrigins,PrefetchPrivacyChanges',
    '--disable-features=DnsOverHttps,AsyncDns',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-extensions',
    '--disable-web-security',
    '--fast-start',
    '--disable-blink-features=AutomationControlled',
    '--enable-blink-features=IdleDetection',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=VizDisplayCompositor',
    '--ignore-certificate-errors'
  ];

  const browser = await chromium.launch({
    headless: false,
    args
  });

  const context = await browser.newContext({
    headless: false,
    viewport: { width: 1280, height: 800 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Runtime.enable');
  await session.send('Page.enable');
  await session.send('Network.enable');
  await session.send('Log.enable');
  session.on('Network.requestWillBeSent', (e) => {
    if (e.type === 'Document') console.log('[cdp-doc]', s({ url: e.request.url, initiator: e.initiator }));
  });
  session.on('Runtime.consoleAPICalled', (e) => {
    console.log('[cdp-console]', s({ type: e.type, args: e.args?.map((a) => a.value ?? a.description), stack: e.stackTrace }));
  });
  session.on('Runtime.exceptionThrown', (e) => {
    console.log('[cdp-exception]', s({ text: e.exceptionDetails?.text, url: e.exceptionDetails?.url, stack: e.exceptionDetails?.stackTrace }));
  });
  let lastGoodUrl = 'https://cineby.gd';
  session.on('Page.frameRequestedNavigation', async (e) => {
    console.log('[cdp-frameRequestedNav]', s({ frameId: e.frameId, reason: e.reason, url: e.url }));
    if (e.url === 'about:blank' && e.reason === 'scriptInitiated') {
      console.log('[stealth] BLOCKING navigation to about:blank, restoring:', lastGoodUrl);
      try {
        await session.send('Page.stopLoading');
        await page.goto(lastGoodUrl, { waitUntil: 'commit' });
      } catch (err) {
        console.log('[stealth] restore failed:', err.message);
      }
    }
  });
  session.on('Page.frameDetached', (e) => {
    console.log('[cdp-frameDetached]', s({ frameId: e.frameId, reason: e.reason }));
  });
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) {
      console.log('[nav]', s({ url: f.url() }));
      if (!f.url().includes('about:blank')) {
        lastGoodUrl = f.url();
      }
    }
  });
  page.on('close', () => console.log('[page]', s({ event: 'closed' })));
  page.on('pageerror', (err) => console.log('[pageerror]', s({ message: err.message, stack: err.stack })));
  page.on('worker', (worker) => {
    console.log('[worker]', s({ url: worker.url() }));
    worker.on('console', async (msg) => {
      const args = await Promise.all(
        msg.args().map((a) =>
          a
            .jsonValue()
            .then((v) => v)
            .catch(() => a.toString())
        )
      );
      console.log('[worker-console]', s({ type: msg.type(), text: msg.text(), args }));
    });
    worker.on('close', () => console.log('[worker]', s({ url: worker.url(), event: 'closed' })));
  });
  context.on('serviceworker', (worker) => {
    console.log('[serviceworker]', s({ url: worker.url() }));
    worker.on('close', () => console.log('[serviceworker]', s({ url: worker.url(), event: 'closed' })));
  });
  page.on('console', async (msg) => {
    const args = await Promise.all(
      msg.args().map((a) =>
        a
          .jsonValue()
          .then((v) => v)
          .catch(() => a.toString())
      )
    );
  });

  await context.addInitScript(() => {
    const navLog = (label, url) => {
      try {
        console.warn('[nav-hook]', label, url, new Error().stack);
      } catch {
        console.warn('[nav-hook]', label, url);
      }
    };
    try {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
    } catch {}
    try {
      Object.defineProperty(window, 'outerWidth', { get: () => innerWidth, configurable: true });
      Object.defineProperty(window, 'outerHeight', { get: () => innerHeight, configurable: true });
    } catch {}
    try {
      Object.defineProperty(console, '_commandLineAPI', { get: () => undefined, configurable: true });
    } catch {}
    try {
      const nativeToString = Function.prototype.toString;
      Function.prototype.toString = function () {
        try {
          const s = nativeToString.call(this);
          return s.replace(/\bdebugger\b/g, '/*debugger*/');
        } catch {
          return 'function() { [native code] }';
        }
      };
    } catch {}
    try {
      const loc = window.location;
      const origAssign = loc.assign.bind(loc);
      const origReplace = loc.replace.bind(loc);
      const origReload = loc.reload.bind(loc);
      loc.assign = (url) => {
        try {
          const u = String(url || '');
          navLog('assign', u);
          if (u.includes('about:blank')) return;
        } catch {}
        return origAssign(url);
      };
      loc.replace = (url) => {
        try {
          const u = String(url || '');
          navLog('replace', u);
          if (u.includes('about:blank')) return;
        } catch {}
        return origReplace(url);
      };
      loc.reload = (...args) => {
        navLog('reload', loc.href);
        return origReload(...args);
      };
      try {
        const desc = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
        if (desc && desc.set) {
          Object.defineProperty(Location.prototype, 'href', {
            configurable: true,
            enumerable: desc.enumerable,
            get: desc.get,
            set(val) {
              const u = String(val || '');
              navLog('href', u);
              if (u.includes('about:blank')) return;
              return desc.set.call(this, val);
            }
          });
        }
      } catch {}
    } catch {}
    try {
      const origPush = history.pushState.bind(history);
      const origReplaceState = history.replaceState.bind(history);
      const origGo = history.go.bind(history);
      const origBack = history.back.bind(history);
      const origForward = history.forward.bind(history);
      history.pushState = (...args) => {
        navLog('pushState', args[2]);
        return origPush(...args);
      };
      history.replaceState = (...args) => {
        navLog('replaceState', args[2]);
        return origReplaceState(...args);
      };
      history.go = (...args) => {
        navLog('history.go', args[0]);
        return origGo(...args);
      };
      history.back = (...args) => {
        navLog('history.back', args[0]);
        return origBack(...args);
      };
      history.forward = (...args) => {
        navLog('history.forward', args[0]);
        return origForward(...args);
      };
    } catch {}
    try {
      const origOpen = window.open;
      window.open = function (...args) {
        navLog('open', args[0]);
        return origOpen.apply(this, args);
      };
    } catch {}
    try {
      const origWrite = document.write.bind(document);
      document.write = (...args) => {
        navLog('document.write', args.join(' '));
        return origWrite(...args);
      };
    } catch {}
    try {
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes || []) {
            if (node.tagName === 'META' && (node.httpEquiv || '').toLowerCase() === 'refresh') {
              navLog('meta-refresh', node.content || '');
            }
          }
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } catch {}
    try {
      console.clear = () => {};
    } catch {}
    try {
      const origSetInterval = window.setInterval;
      const origSetTimeout = window.setTimeout;
      window.setInterval = function (fn, t, ...args) {
        try {
          const src = (fn && fn.toString && fn.toString()) || '';
          if (/devtools|debugger|DevTools|isOpen/i.test(src)) return 0;
        } catch {}
        return origSetInterval(fn, t, ...args);
      };
      window.setTimeout = function (fn, t, ...args) {
        try {
          const src = (fn && fn.toString && fn.toString()) || '';
          if (/devtools|debugger|DevTools|isOpen/i.test(src)) return 0;
        } catch {}
        return origSetTimeout(fn, t, ...args);
      };
    } catch {}
    try {
      window.addEventListener(
        'beforeunload',
        (ev) => {
          try {
            ev.preventDefault();
            ev.returnValue = '';
          } catch {}
        },
        { capture: true }
      );
    } catch {}

    // Disable DevTool detection entirely by preventing the detection from running
    try {
      // Aggressive approach: prevent any setInterval from running detection
      const origSetInterval = window.setInterval;
      window.setInterval = function(callback, delay, ...args) {
        const callbackStr = callback?.toString() || '';
        // Block any interval that looks like devtool detection
        if (callbackStr.includes('DEVTOOL') ||
            callbackStr.includes('devtool') ||
            callbackStr.includes('disable-devtool') ||
            callbackStr.includes('You don\'t have permission') ||
            callbackStr.includes('type = 6')) {
          console.log('[stealth] Blocked devtool detection setInterval');
          return -1; // Return invalid ID
        }
        return origSetInterval.call(this, callback, delay, ...args);
      };

      // Also block setTimeout for similar detection
      const origSetTimeout = window.setTimeout;
      window.setTimeout = function(callback, delay, ...args) {
        const callbackStr = callback?.toString() || '';
        if (callbackStr.includes('DEVTOOL') ||
            callbackStr.includes('devtool') ||
            callbackStr.includes('disable-devtool') ||
            callbackStr.includes('You don\'t have permission') ||
            callbackStr.includes('type = 6')) {
          console.log('[stealth] Blocked devtool detection setTimeout');
          return -1;
        }
        return origSetTimeout.call(this, callback, delay, ...args);
      };

      // Pin performance.now to 0 (bypasses timing-based checks)
      performance.now = () => 0;

      // Override Blob to inject patches into worker scripts
      const window_Blob = window.Blob;
      window.Blob = class BlobOverride {
        constructor([script]) {
          script = `performance.now = () => 0;${script}`;
          return new window_Blob([script]);
        }
      };

      // Block console.warn that shows the devtool message
      const origWarn = console.warn;
      console.warn = function(...args) {
        const msg = args.join(' ');
        if (msg.includes('DEVTOOL') || msg.includes('devtool') || msg.includes('You don\'t have permission')) {
          console.log('[stealth] Suppressed devtool warning');
          return;
        }
        return origWarn.apply(this, args);
      };

      // Prevent location changes
      const origLocation = window.location;
      window.location = new Proxy(origLocation, {
        set(target, prop, value) {
          if (prop === 'href' && String(value).includes('about:blank')) {
            console.log('[stealth] Blocked location.href redirect');
            return true;
          }
          return Reflect.set(target, prop, value);
        }
      });

    } catch (e) {
      console.log('[stealth] Patch error:', e.message);
    }
  });

  await context.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.goto(process.env.PLAYWRIGHT_TARGET_URL || 'https://cineby.gd', { waitUntil: 'domcontentloaded' });
  console.log('DevTools launched; press Ctrl+C to exit');
})();

