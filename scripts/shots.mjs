import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

const shots = [
  ['form', 390, 900],
  ['quiz', 390, 1400],
  ['result', 390, 1500],
  ['result', 1100, 1400]
];

for (const [screen, w, h] of shots) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, isMobile: w < 500, hasTouch: w < 500, deviceScaleFactor: 2 });
  await page.goto(`http://localhost:5173/preview-screens.html?screen=${screen}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#app *');

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth
      ? document.documentElement.scrollWidth
      : 0
  );

  const name = `shot-${screen}-${w}.png`;
  await page.screenshot({ path: name, fullPage: screen !== 'result' });
  console.log(`${name}  overflow=${overflow || 'no'}`);
  await page.close();
}

await browser.close();
