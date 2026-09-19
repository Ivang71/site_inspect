const url = "https://google.com/";

const { launch, mainWorld } = require('./browser');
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

// Where detectors send you once they fire: the meme, disable-devtool's default 404 page, or a blank tab
const isTrapUrl = (u) => u.includes('youtube.com/watch?v=jy4qYmf3TxA') || u.includes('/disable-devtool/404');

(async () => {
  const browser = await launch({
    main_world_eval: true,
    // Pinned: with a random fingerprint window the spoofed outer size drifts from the real inner size
    // (measured outerHeight - innerHeight = 318), and > ~200 is what size-based detectors (disable-devtool's
    // opt-in "Size" detector and friends) read as "devtools docked". Pinned it's 0 x 55.
    window: [1280, 800],
    args: process.env.NO_DEVTOOLS ? [] : ['-devtools'],
    firefox_user_prefs: {
      // Undocked toolbox: a docked one shrinks innerWidth/innerHeight, which is the classic size-diff detection
      'devtools.toolbox.host': 'window', 'devtools.toolbox.selectedTool': process.env.TOOL || 'webconsole',
      'devtools.debugger.skip-pausing': process.env.SKIP_PAUSING === '1',
      'network.dns.disablePrefetch': true,
      'network.prefetch-next': false,
      'network.predictor.enabled': false,
      'network.http.speculative-parallel-limit': 0
    }
  });

  const context = await browser.newContext({ ignoreHTTPSErrors: true });

  // Redirect-on-detect targets; never let them load
  await context.route(/youtube\.com\/watch|\/disable-devtool\/404/, (route) => {
    const target = route.request().url();
    if (!isTrapUrl(target)) return route.continue();
    console.log('[stealth] BLOCKING navigation to', target);
    return route.abort();
  });

  const page = await context.newPage();

  page.on('response', async (r) => {
    const t = r.request().resourceType();
    if (t !== 'xhr' && t !== 'fetch' && t !== 'media' && t !== 'websocket') return;
    const body = t === 'media' ? '' : (await r.text().catch(() => '')).slice(0, 300);
    console.log('[diag-net]', r.status(), t, r.url().slice(0, 200), JSON.stringify(body));
  });
  let dn = 0;
  page.on('response', async (r) => {
    const u = r.url();
    if (!/vidsrc|cloudorchestranova|superfilmz.com\/player/.test(u)) return;
    if (!['document', 'script'].includes(r.request().resourceType())) return;
    const body = await r.text().catch(() => '');
    require('fs').writeFileSync('/tmp/claude-1000/-home-abq-p-site-inspect/b85a2b9e-659a-4872-9d8c-045c72d4d929/scratchpad/docs/' + (dn++) + '.txt', u + '\n' + body);
  });
  page.on('framenavigated', (f) => { if (f !== page.mainFrame()) console.log('[diag-subnav]', new Date().toISOString().slice(14, 23), f.url().slice(0, 110), '<- parent', f.parentFrame()?.url().slice(0, 60)); });
  page.on('requestfailed', (r) => console.log('[diag-fail]', r.resourceType(), r.url().slice(0, 200), r.failure()?.errorText));

  page.on('request', (r) => {
    if (r.resourceType() === 'document') log('[doc]', { url: r.url(), frame: r.frame().url(), main: r.frame() === page.mainFrame() });
  });

  // text()/location() only: jsonValue() on the args would walk page objects and trip getter traps
  page.on('console', (msg) => log('[console]', { type: msg.type(), text: msg.text(), location: msg.location() }));

  page.on('pageerror', (err) => log('[pageerror]', { message: err.message, stack: err.stack }));

  let lastGoodUrl = url;
  let restores = [];
  page.on('framenavigated', async (f) => {
    if (f !== page.mainFrame()) return;
    const url = f.url();
    log('[nav]', { url });
    if (!url.includes('about:blank') && !isTrapUrl(url)) {
      lastGoodUrl = url;
      return;
    }
    // location.assign/replace/href are unforgeable, so script-initiated about:blank can only be undone from here
    const now = Date.now();
    restores = restores.filter((t) => now - t < 10000);
    if (restores.length >= 3) return console.log('[stealth] restore loop detected, giving up on', lastGoodUrl);
    restores.push(now);
    console.log('[stealth] navigated away to', url, '- restoring:', lastGoodUrl);
    await page.goto(lastGoodUrl, { waitUntil: 'commit' }).catch((err) => console.log('[stealth] restore failed:', err.message));
  });

  // Devtools-detection countermeasures only. Fingerprint patches do NOT belong here (see browser.js).
  if (!process.env.NO_HOOKS) await context.addInitScript(mainWorld(() => {
    // Proxies keep `fn.toString()` native-looking without touching Function.prototype.toString
    const wrap = (obj, key, apply) => {
      try { obj[key] = new Proxy(obj[key], { apply }); } catch {}
    };

    const navLog = (label, url) => {
      try { console.warn('[nav-hook]', label, url, new Error().stack); } catch { console.warn('[nav-hook]', label, url); }
    };

    const blockList = [/devtools/i, /debugger/i, /isOpen/i, /disable-devtool/i, /type = 6/i, /You don't have permission/i, /ondevtoolopen/i, /detect/i];
    const shouldBlock = (fn) => {
      try {
        const src = typeof fn === 'string' ? fn : (fn?.toString?.() || '');
        return blockList.some(r => r.test(src));
      } catch { return false; }
    };

    // Logged objects are probed by the console (RegExp/Date/function toString, id getters) to detect devtools;
    // hand it inert copies instead.
    const inert = (arg) => {
      if (typeof arg === 'function') return '[function]';
      if (arg instanceof RegExp || arg instanceof Date) return '[' + Object.prototype.toString.call(arg).slice(8, -1) + ']';
      if (arg && typeof arg === 'object') {
        try { return JSON.parse(JSON.stringify(arg)); } catch { return '[object]'; }
      }
      return arg;
    };

    ['log', 'debug', 'info', 'warn', 'error', 'table', 'dir'].forEach((method) => {
      wrap(console, method, (target, self, args) => {
        if (method === 'warn' && args[0] !== '[nav-hook]' && shouldBlock(args.join(' '))) return;
        return Reflect.apply(target, self, args.map(inert));
      });
    });
    wrap(console, 'clear', () => {});

    ['setInterval', 'setTimeout'].forEach((timer) => {
      wrap(window, timer, (target, self, args) => {
        if (shouldBlock(args[0])) {
          console.log('[stealth] Blocked suspicious timer');
          return -1;
        }
        return Reflect.apply(target, self, args);
      });
    });

    const wrapNav = (obj, prop, label) => {
      wrap(obj, prop, (target, self, args) => {
        const url = args[prop === 'pushState' || prop === 'replaceState' ? 2 : 0];
        navLog(label, url);
        if (typeof url === 'string' && (url.includes('about:blank') || url.includes('youtube.com') || url.includes('disable-devtool'))) {
          console.log('[stealth] Blocked navigation in', label, url);
          return;
        }
        return Reflect.apply(target, self, args);
      });
    };

    wrapNav(history, 'pushState', 'pushState');
    wrapNav(history, 'replaceState', 'replaceState');
    wrapNav(history, 'go', 'history.go');
    wrapNav(window, 'open', 'window.open');

    // Fix for the audio.muted issue
    wrap(document, 'getElementById', (target, self, args) => {
      const el = Reflect.apply(target, self, args);
      if (args[0] === 'intro-audio' && !el) {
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
    });

    // Neuter ondevtoolopen if it's set on window
    let _ondevtoolopen = undefined;
    Object.defineProperty(window, 'ondevtoolopen', {
      get: () => _ondevtoolopen,
      set: () => {
        console.log('[stealth] Someone tried to set window.ondevtoolopen, neutering.');
        _ondevtoolopen = () => {};
      },
      configurable: true
    });
  }));

  await page.goto(process.env.PLAYWRIGHT_TARGET_URL || url, { waitUntil: 'domcontentloaded' });
  console.log('DevTools launched; press Ctrl+C to exit');
  await page.waitForSelector('.play-btn', { timeout: 40000 });
  await page.waitForTimeout(3000);
  console.log('[diag] clicking play');
  await page.click('.play-btn');
  await page.waitForTimeout(+process.env.WAIT || 15000);
  console.log('[diag] frames', JSON.stringify(page.frames().map((f) => f.url().slice(0, 200))));
  for (const f of page.frames()) {
    const t = await f.evaluate(() => ({ text: document.body.innerText.slice(0, 400), videos: [...document.querySelectorAll('video')].map((v) => ({ src: (v.currentSrc || v.src).slice(0, 120), err: v.error && v.error.message, rs: v.readyState })) })).catch((e) => 'EVAL FAIL ' + e.message.split('\n')[0]);
    if (f !== page.mainFrame()) console.log('[diag-frame]', f.url().slice(0, 120), JSON.stringify(t));
  }
  await page.screenshot({ path: '/tmp/claude-1000/-home-abq-p-site-inspect/b85a2b9e-659a-4872-9d8c-045c72d4d929/scratchpad/' + (process.env.TAG || 'x') + '.png' }).catch((e) => console.log('[diag] shot fail', e.message.split('\n')[0]));
  await browser.close();
})();
