import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});

for (const screen of ['form', 'quiz', 'result']) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(`http://localhost:5173/preview-screens.html?screen=${screen}`, {
    waitUntil: 'networkidle0'
  });
  await page.waitForSelector('#app *');

  const report = await page.evaluate(() => {
    const docW = document.documentElement.clientWidth;
    const overflow = [];
    for (const node of document.querySelectorAll('body *')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > docW + 1) {
        overflow.push({
          tag: node.tagName.toLowerCase(),
          cls: (node.className && node.className.baseVal !== undefined ? node.className.baseVal : node.className) || '',
          right: Math.round(r.right),
          width: Math.round(r.width)
        });
      }
    }
    return {
      docW,
      scrollW: document.documentElement.scrollWidth,
      bodyScrollW: document.body.scrollWidth,
      overflow: overflow.slice(0, 8)
    };
  });

  console.log(`\n=== ${screen} (viewport ${report.docW}px) ===`);
  console.log(`scrollWidth: ${report.scrollW}  body: ${report.bodyScrollW}  ${report.scrollW > report.docW ? '← OVERFLOW' : 'ok'}`);
  for (const o of report.overflow) console.log(`  > <${o.tag}${o.cls ? '.' + String(o.cls).split(' ')[0] : ''}> w=${o.width} right=${o.right}`);

  await page.close();
}

await browser.close();
