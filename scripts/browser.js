const path = require('path');

// `camoufox-js fetch` wipes its install dir first, and the default (~/.cache/camoufox) is
// shared with the Python camoufox package, so keep the JS port's browser project-local.
process.env.CAMOUFOX_INSTALL_DIR ||= path.join(__dirname, '..', '.camoufox');

// Fingerprint spoofing (UA, screen, navigator.webdriver, fonts, WebGL, ...) is done by
// Camoufox natively. Don't layer JS patches or userAgent/viewport/locale context options
// on top of it: they contradict the injected fingerprint and are themselves detectable.
const launch = async (opts = {}) => {
  const { Camoufox } = await import('camoufox-js');
  const proxy = process.env.PROXY;
  return Camoufox({
    os: 'windows',
    locale: 'en-US',
    humanize: true,
    ...(proxy ? { proxy, geoip: true } : {}),
    // Lets Playwright click inside cross-origin iframes, but is detectable by stricter WAFs; opt-in
    ...(process.env.DISABLE_COOP === '1' ? { disable_coop: true, i_know_what_im_doing: true } : {}),
    ...opts
  });
};

// Camoufox runs init scripts in an isolated world unless launched with `main_world_eval`
// and the script is prefixed with "mw:". Needed for anything that patches page globals.
const mainWorld = (fn) => `mw:(${fn.toString()})()`;

module.exports = { launch, mainWorld };
