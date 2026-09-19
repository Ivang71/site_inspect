const { launch } = require('./browser');

const url = "https://sflix.ps/watch-movie/free-hamnet-hd-138796.12864427";

(async () => {
  // Fingerprint (UA, screen, locale, webdriver, ...) comes from Camoufox; no stealth plugin, JS patches
  // or context overrides. Timezone follows the host, or the proxy's IP when PROXY is set (geoip).
  const browser = await launch();
  const page = await browser.newPage();

  console.log('Navigating to:', url);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // Wait for some time to mimic human reading
  await page.waitForTimeout(2000);

  console.log('Page title:', await page.title());

  // Check for iframe
  try {
    const iframeElement = await page.waitForSelector('iframe#iframe-embed', { timeout: 10000 });
    const src = await iframeElement.getAttribute('src');
    console.log('Iframe src:', src);
    
    const frame = await iframeElement.contentFrame();
    if (frame) {
        console.log('Waiting for player in iframe...');
        try {
            await frame.waitForSelector('.jwplayer', { timeout: 15000 });
            console.log('SUCCESS: JWPlayer found in iframe!');
        } catch {
            console.log('WARNING: JWPlayer NOT found in iframe yet.');
        }
    }
  } catch (e) {
    console.log('Iframe not found:', e.message);
  }

  // Keep browser open for a bit if running locally
  // await page.waitForTimeout(10000);

  await browser.close();
})();
