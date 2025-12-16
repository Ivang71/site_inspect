const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
// cineby.gd
(async () => {
  const userDataDir = path.resolve(process.cwd(), 'playwright_profile');
  if (!fs.existsSync(userDataDir)) fs.mkdirSync(userDataDir, { recursive: true });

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

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args,
    viewport: { width: 1280, height: 800 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  });

  const page = context.pages()[0] || (await context.newPage());

  await context.addInitScript(() => {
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
      loc.assign = (url) => {
        try {
          const u = String(url || '');
          if (u.includes('about:blank')) return;
        } catch {}
        return origAssign(url);
      };
      loc.replace = (url) => {
        try {
          const u = String(url || '');
          if (u.includes('about:blank')) return;
        } catch {}
        return origReplace(url);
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
              if (u.includes('about:blank')) return;
              return desc.set.call(this, val);
            }
          });
        }
      } catch {}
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
  });

  await context.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.goto(process.env.PLAYWRIGHT_TARGET_URL || 'https://example.com', { waitUntil: 'domcontentloaded' });
  console.log('DevTools launched; press Ctrl+C to exit');
})();

