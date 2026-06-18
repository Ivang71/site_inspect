const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();

chromium.use(stealth);

const url = "https://sflix.ps/watch-movie/free-hamnet-hd-138796.12864427";

(async () => {
  const browser = await chromium.launch({
    headless: false, // Recommended to run headful if possible
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--window-position=0,0',
      '--ignore-certifcate-errors',
      '--ignore-certifcate-errors-spki-list',
    ]
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    locale: 'en-US',
    timezoneId: 'America/New_York',
    permissions: ['notifications'],
    // Explicitly spoof Client Hints to avoid "HeadlessChrome" leak
    userAgentMetadata: {
      brands: [
        { brand: 'Google Chrome', version: '120' },
        { brand: 'Chromium', version: '120' },
        { brand: 'Not?A_Brand', version: '24' }
      ],
      fullVersionList: [
        { brand: 'Google Chrome', version: '120.0.6099.109' },
        { brand: 'Chromium', version: '120.0.6099.109' },
        { brand: 'Not?A_Brand', version: '24.0.0.0' }
      ],
      mobile: false,
      model: '',
      platform: 'Windows',
      platformVersion: '10.0.0',
      architecture: 'x86',
      bitness: '64',
      wow64: false
    }
  });

  const page = await context.newPage();

  // Additional manual stealth for specific detections
  await page.addInitScript(() => {
    // Remove Selenium/Automation variables
    const keys = Object.getOwnPropertyNames(window).filter(k => k.startsWith('cdc_') || k.startsWith('__'));
    keys.forEach(k => delete window[k]);
    
    // Mock permissions query if stealth plugin doesn't cover it fully
    const originalQuery = window.navigator.permissions.query;
    window.navigator.permissions.query = (parameters) => (
      parameters.name === 'notifications' ?
        Promise.resolve({ state: Notification.permission }) :
        originalQuery(parameters)
    );
  });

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
