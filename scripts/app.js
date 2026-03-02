const url = "https://www.cineby.gd/";

const { chromium } = require('playwright');
const s = (v) => {
  const seen = new WeakSet();
  const walk = (val) => {
    if (val === null || typeof val !== 'object') return typeof val === 'bigint' ? val.toString() : val;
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

const log = (tag, obj) => console.log(tag, s(obj));
const consoleArgs = (msg) => Promise.all(msg.args().map((a) => a.jsonValue().catch(() => a.toString())));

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
    '--disable-features=PreconnectToOrigins,PrefetchPrivacyChanges,DnsOverHttps,AsyncDns,VizDisplayCompositor',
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
    '--ignore-certificate-errors'
  ];

  const browser = await chromium.launch({
    headless: false,
    args
  });

  const context = await browser.newContext({
    headless: false,
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Runtime.enable');
  await session.send('Page.enable');
  await session.send('Network.enable');
  await session.send('Log.enable');

  session.on('Network.requestWillBeSent', (e) => {
    if (e.type === 'Document') log('[cdp-doc]', { url: e.request.url, initiator: e.initiator });
  });

  session.on('Runtime.consoleAPICalled', (e) => {
    log('[cdp-console]', { type: e.type, args: e.args?.map((a) => a.value ?? a.description), stack: e.stackTrace });
  });

  session.on('Runtime.exceptionThrown', (e) => {
    log('[cdp-exception]', { text: e.exceptionDetails?.text, url: e.exceptionDetails?.url, stack: e.exceptionDetails?.stackTrace });
  });

  let lastGoodUrl = url;
  session.on('Page.frameRequestedNavigation', async (e) => {
    log('[cdp-frameRequestedNav]', { frameId: e.frameId, reason: e.reason, url: e.url });
    const isMeme = e.url.includes('youtube.com/watch?v=jy4qYmf3TxA');
    const isAboutBlank = e.url === 'about:blank' && e.reason === 'scriptInitiated';
    
    if (isMeme || isAboutBlank) {
      console.log(`[stealth] BLOCKING navigation to ${isMeme ? 'YouTube meme' : 'about:blank'}, restoring:`, lastGoodUrl);
      try {
        await session.send('Page.stopLoading');
        await page.goto(lastGoodUrl, { waitUntil: 'commit' }).catch(() => {});
      } catch (err) {
        console.log('[stealth] restore failed:', err.message);
      }
    }
  });

  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) {
      const url = f.url();
      log('[nav]', { url });
      if (!url.includes('about:blank') && !url.includes('youtube.com')) lastGoodUrl = url;
    }
  });

  page.on('pageerror', (err) => log('[pageerror]', { message: err.message, stack: err.stack }));

  await context.addInitScript(() => {
    const navLog = (label, url) => {
      try { console.warn('[nav-hook]', label, url, new Error().stack); } catch { console.warn('[nav-hook]', label, url); }
    };

    // Stealth basics
    const define = (obj, key, descriptor) => {
      try { Object.defineProperty(obj, key, descriptor); } catch {}
    };
    const spoofedSize = () => ({
      width: Math.max(1024, innerWidth + 16),
      height: Math.max(768, innerHeight + 92)
    });

    try { Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true }); } catch {}
    try {
      define(window, 'outerWidth', { get: () => spoofedSize().width, configurable: true });
      define(window, 'outerHeight', { get: () => spoofedSize().height, configurable: true });
      define(window, 'screenX', { get: () => 0, configurable: true });
      define(window, 'screenY', { get: () => 0, configurable: true });
      define(screen, 'width', { get: () => spoofedSize().width - 16, configurable: true });
      define(screen, 'height', { get: () => spoofedSize().height - 92, configurable: true });
      define(screen, 'availWidth', { get: () => spoofedSize().width - 20, configurable: true });
      define(screen, 'availHeight', { get: () => spoofedSize().height - 108, configurable: true });
    } catch {}

    // Disable devtool detection
    const origToString = Function.prototype.toString;
    try {
      const newToString = function () {
        if (this === newToString) return 'function toString() { [native code] }';
        const s = origToString.call(this);
        return s.replace(/\bdebugger\b/g, '/*debugger*/');
      };
      Function.prototype.toString = newToString;
      // Neuter the toString check itself
      origToString.call(newToString); 
    } catch {}

    const blockList = [/devtools/i, /debugger/i, /isOpen/i, /disable-devtool/i, /type = 6/i, /You don't have permission/i, /ondevtoolopen/i, /detect/i];
    const shouldBlock = (fn) => {
      try {
        const src = typeof fn === 'string' ? fn : (fn?.toString?.() || '');
        return blockList.some(r => r.test(src));
      } catch { return false; }
    };

    const wrapTimer = (orig) => function (fn, t, ...args) {
      if (shouldBlock(fn)) {
        console.log('[stealth] Blocked suspicious timer');
        return -1;
      }
      return orig.call(this, fn, t, ...args);
    };

    const safeStringify = (arg) => {
      if (arg && typeof arg === 'object') {
        try { return JSON.parse(JSON.stringify(arg)); } catch {}
      }
      return arg;
    };

    const wrapConsoleMethod = (method) => {
      const original = console[method];
      const wrapped = function (...args) {
        return original.apply(this, args.map(safeStringify));
      };
      wrapped.toString = () => origToString.call(original);
      return wrapped;
    };

    ['log', 'debug', 'info', 'warn', 'error', 'table', 'clear'].forEach((method) => {
      console[method] = wrapConsoleMethod(method);
    });

    window.setInterval = wrapTimer(window.setInterval);
    window.setTimeout = wrapTimer(window.setTimeout);

    ['Firebug', 'callPhantom', '__fxdriver_evaluate', '__webdriver_evaluate', '__webdriver_script_fn', '__webdriver_unwrapped', '__selenium_evaluate', '__selenium_unwrapped', '_phantom', '_Selenium_IDE_Recorder', '_selenium', 'domAutomation', 'domAutomationController'].forEach((name) => {
      define(window, name, { get: () => undefined, configurable: true });
    });

    // Patch history and location methods safely
    const wrapNav = (obj, prop, label) => {
      try {
        const orig = obj[prop].bind(obj);
        obj[prop] = (...args) => {
          const url = args[prop === 'pushState' || prop === 'replaceState' ? 2 : 0];
          navLog(label, url);
          if (typeof url === 'string' && (url.includes('about:blank') || url.includes('youtube.com'))) {
             console.log('[stealth] Blocked navigation in', label, url);
             return;
          }
          return orig(...args);
        };
      } catch {}
    };

    wrapNav(history, 'pushState', 'pushState');
    wrapNav(history, 'replaceState', 'replaceState');
    wrapNav(history, 'go', 'history.go');
    wrapNav(window, 'open', 'window.open');

    // Safe location patching
    try {
      const loc = window.location;
      ['assign', 'replace'].forEach(method => {
        const orig = loc[method].bind(loc);
        loc[method] = (url) => {
          navLog(method, url);
          if (typeof url === 'string' && (url.includes('about:blank') || url.includes('youtube.com'))) {
            console.log('[stealth] Blocked location.' + method, url);
            return;
          }
          return orig(url);
        };
      });
    } catch {}

    // Suppress console.clear and some warnings
    try { console.clear = () => {}; } catch {}
    const origWarn = console.warn;
    console.warn = function(...args) {
      if (shouldBlock(args.join(' '))) return;
      return origWarn.apply(this, args);
    };

    // Deep object check for console detection
    const wrapConsole = (method) => {
      const orig = console[method];
      console[method] = function(...args) {
        for (const arg of args) {
          if (arg && typeof arg === 'object') {
            // Some scripts use getters on objects passed to console.log to detect if devtools is open
            // because devtools will access those getters to display the object.
          }
        }
        return orig.apply(this, args);
      };
    };
    ['log', 'debug', 'info', 'warn', 'error', 'table', 'clear'].forEach(wrapConsole);

    // Fix for the audio.muted issue
    try {
      const origGetId = document.getElementById.bind(document);
      document.getElementById = function(id) {
        const el = origGetId(id);
        if (id === 'intro-audio' && !el) {
          console.log('[stealth] Returning dummy element for intro-audio');
          return {
            set muted(v) {},
            get muted() { return true; },
            play() { return Promise.resolve(); },
            pause() {},
            addEventListener() {},
            removeEventListener() {},
            style: {},
            tagName: 'AUDIO'
          };
        }
        return el;
      };
    } catch {}

    // Neuter ondevtoolopen if it's set on window
    let _ondevtoolopen = undefined;
    Object.defineProperty(window, 'ondevtoolopen', {
      get: () => _ondevtoolopen,
      set: (val) => {
        console.log('[stealth] Someone tried to set window.ondevtoolopen, neutering.');
        _ondevtoolopen = () => {};
      },
      configurable: true
    });

  });

  await context.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.goto(process.env.PLAYWRIGHT_TARGET_URL || url, { waitUntil: 'domcontentloaded' });
  console.log('DevTools launched; press Ctrl+C to exit');
})();
