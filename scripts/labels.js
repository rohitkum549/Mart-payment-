import { chromium } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import { itemLabel, offerLabel } from '../shared/labels.js';
import { stores as pilotStores } from '../server/seed.js';
import { executablePath } from './browser.js';

const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  const platform = process.argv.includes('--kolkata');
  const stores = platform
    ? [...pilotStores, { ...pilotStores[0], name: 'City Grocers' }].map((store, i) => ({
        ...store,
        code: 'KOL' + (i + 1),
      }))
    : pilotStores;
  const [branch] = stores;
  const [banana, milk] = branch.products;
  const qr = (value) =>
    renderToStaticMarkup(createElement(QRCodeSVG, { value, marginSize: 4, size: 168, level: 'M' }));
  await page.setContent(`<!DOCTYPE html>
  <title>SwiftCart demo codes</title>
  <style>
  @page { size: A4; margin: 13mm }
  body{font: 14px sans-serif; color:#16392a;margin:0}
  h1{font-size:32px;margin:5px 0 8px}
  p{line-height:1.5;margin:6px 0 22px}
  section{display:grid;grid-template-columns:repeat(2,1fr);margin-bottom:22px}
  article{border:1px dashed #b3c6b8;padding:18px;text-align:center;break-inside:avoid}
  article b{display:block;margin-bottom:8px}
  main{display:grid;grid-template-columns:repeat(3,1fr)}
  main article{padding:14px 6px}
  main svg{width:190px;height:112px;display:block;margin:auto}
  .practice {break-before:page}
  .practice section {gap:10px}
  .practice article {padding:18px 8px}
  </style>
  <h1>SwiftCart · Demo codes</h1>
  <p>Select the mart or scan an entrance QR. Then tap Scan item for each pack below.
  ${platform ? 'Use a location inside the selected Kolkata mart. For FreshMart use 22.5726, 88.3639. Demo payments move no money.' : 'Compare the two stores using the same pack. The demo skips GPS and moves no money.'}</p>
  <section style="grid-template-columns:repeat(${stores.length},1fr)">${stores.map((s) => `<article><b>${s.name}</b>${renderToStaticMarkup(createElement(QRCodeSVG, { value: s.code, marginSize: 4, size: 124 }))}<div>${s.code}</div></article>`).join('')}</section>
  <main>${stores[0].products.map((p) => `<article><b>${p.name}</b>${p.pack}<br><svg data-value="${p.barcode}"></svg></article>`).join('')}</main>
  <p>After simulated payment, show the bill QR to a second device signed in through the staff portal as the same store’s exit operator. Confirm the goods once, then try scanning the same bill again.</p>
  <div class="practice">
  <h1>SwiftCart · FreshMart QR practice</h1>
  <p>Start with a fresh demo database. ${platform ? 'Sign in as a shopper. Tap Scan mart QR and use code 1.' : 'Sign in or use the guest demo. Tap Scan store QR and use code 1.'} Scan the packs with Scan item and Scan next item. Finish with the offer QR.</p>
  <section>
  <article><b>1 · FreshMart entrance</b>${qr(branch.code)}<div>${branch.code}</div></article>
  <article><b>2 · Robusta Banana</b>${qr(itemLabel(branch.code, banana.barcode))}<div>6 pcs · ₹48</div></article>
  <article><b>3 · Fresh Milk</b>${qr(itemLabel(branch.code, milk.barcode))}<div>500 ml · ₹32</div></article>
  <article><b>4 · Banana offer</b>${qr(offerLabel(branch.code, banana.barcode, banana.offer.code))}<div>SAVE8 · ₹40 per pack</div></article>
  </section>
  <p>Check the basket for two items and ₹72. Scan the offer again. The total should stay at ₹72. Complete a simulated payment and show the new bill QR to FreshMart exit staff.</p>
  <p>These labels identify demo products. Only the paid bill in the app can be checked at the exit.</p></div>`);
  await page.addScriptTag({ path: 'node_modules/jsbarcode/dist/JsBarcode.all.min.js' });
  await page.evaluate(() =>
    document.querySelectorAll('main svg').forEach((svg) =>
      window.JsBarcode(svg, svg.dataset.value, {
        format: 'EAN13',
        width: 3,
        height: 133,
        fontSize: 28,
        margin: 20,
      }),
    ),
  );
  await page.pdf({
    path: platform ? 'docs/kolkata-codes.pdf' : 'docs/demo-codes.pdf',
    preferCSSPageSize: true,
  });
} finally {
  await browser.close();
}
