## Access and inspect any website without it detecting that developer tools are open.

Runs on [Camoufox](https://camoufox.com/) (anti-detect Firefox) through `camoufox-js` + Playwright.

```
yarn
yarn camoufox:fetch   # ~650MB download, ~1.3GB unpacked into ./.camoufox
yarn dev              # or PLAYWRIGHT_TARGET_URL=https://... yarn dev
```

`yarn camoufox:fetch` installs into `./.camoufox` on purpose: a bare `npx camoufox-js fetch` wipes `~/.cache/camoufox` first, which is also where the Python `camoufox` package keeps its browser.

Env:
- `PLAYWRIGHT_TARGET_URL` - page to open
- `PROXY` - e.g. `http://user:pass@host:port`; also turns on geoip so timezone/locale/geolocation match the exit IP
- `SKIP_PAUSING=1` - start with the debugger ignoring breakpoints / `debugger` statements (for sites that time a `debugger` pause or spam it in a loop)
- `DISABLE_COOP=1` - lets Playwright click inside cross-origin iframes; off by default because stricter WAFs can detect it

Notes:
- Fingerprinting (UA, `navigator.webdriver`, screen, fonts, WebGL...) is handled natively by Camoufox. Don't add JS fingerprint patches, stealth plugins, or `userAgent`/`viewport`/`locale` context options - they contradict the injected fingerprint.
- Page-global patches (timers, console, history) only work from a main-world init script: `main_world_eval: true` + `mainWorld(fn)` from `scripts/browser.js`. Plain `addInitScript` runs in an isolated world the page never sees.
- DevTools open undocked so `innerWidth`/`innerHeight` stay untouched. Don't dock them on sites with size-based detection.
- Firefox only: no CDP sessions, no Chromium flags.
