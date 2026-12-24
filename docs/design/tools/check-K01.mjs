// Prototype checks for docs/design/screens/K01-demo.html only; no product/API coverage.
// Usage (from repo root): node docs/design/tools/check-K01.mjs [dir with node_modules/@playwright/test]
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(path.join(process.argv[2] || root, 'package.json'));
const { chromium } = require('@playwright/test');
const out = path.join(root, 'docs/design/screens/K01-evidence');
await fs.mkdir(out, { recursive: true });
const url = pathToFileURL(path.join(root, 'docs/design/screens/K01-demo.html')).href;
const browser = await chromium.launch({ headless: true });
const errors = [];
let checks = 0;
const SCREENS = ['overview', 'orders', 'create', 'counter', 'order', 'return', 'stock', 'variant', 'receipts', 'receipt_new', 'receipt', 'cashbook'];
const STATES = ['data', 'loading', 'empty', 'filtered', 'error', 'denied', 'offline', 'out_of_stock', 'no_opening', 'undo_conflict'];
async function sanity(page, label) {
  const r = await page.evaluate(() => {
    const app = document.getElementById('app');
    const text = app.innerText;
    const over = [...app.querySelectorAll('*')].filter((el) => {
      const b = el.getBoundingClientRect(), a = app.getBoundingClientRect();
      if (!b.width || el.closest('.gridwrap,.mscroll,.tabs,.quick,.conds,.plist')) return false;
      return b.right > a.right + 1;
    }).map((el) => el.className || el.tagName).slice(0, 3);
    return {
      h1: document.querySelectorAll('#app h1').length,
      keys: (text.match(/\b(?:orders|inventory|purchasing|cashbook|sales|catalog|admin|k01|kits)\.[a-z_]+(?:\.[a-z_]+)*\b/g) || []),
      dot: text.includes('·'),
      braces: /\{[a-z_]+\}/.test(text),
      over,
    };
  });
  assert.equal(r.h1, 1, `${label}: h1 count ${r.h1}`);
  assert.deepEqual(r.keys, [], `${label}: untranslated ${r.keys}`);
  assert.equal(r.dot, false, `${label}: middle dot`);
  assert.equal(r.braces, false, `${label}: placeholder left`);
  assert.deepEqual(r.over, [], `${label}: overflow ${r.over}`);
  checks += 5;
}
try {
  for (const width of [360, 768, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: 'reduce' });
    page.on('pageerror', (e) => errors.push(`${width}: ${e.message}`));
    await page.goto(url);
    for (const role of ['owner', 'staff']) {
      await page.locator('#rl').selectOption(role);
      for (const scr of SCREENS) {
        for (const st of STATES) {
          await page.locator('#st').selectOption(st);
          await page.locator('#scr').selectOption(scr);
          await page.keyboard.press('Escape');
          await sanity(page, `${width} ${role} ${scr} ${st}`);
        }
      }
    }
    await page.locator('#rl').selectOption('owner');
    await page.locator('#st').selectOption('data');
    for (const scr of SCREENS) {
      await page.locator('#scr').selectOption(scr);
      await page.keyboard.press('Escape');
      await page.screenshot({ path: path.join(out, `${scr}-${width}.png`), fullPage: false });
    }
    await page.close();
  }

  // Luồng chính trên 360px: tạo đơn 2 dòng, xác nhận, giao đi, giao thành công, thu tiền, trả hàng
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => errors.push(`flow: ${e.message}`));
  await page.goto(url);
  await page.locator('#scr').selectOption('create');
  await page.locator('#addItem').click();
  await page.locator('#pq').fill('den m');
  await page.waitForTimeout(250);
  await page.locator('[data-pv="3"]').click();
  await page.locator('[data-pv="3"]').click();
  await page.locator('#pq').fill('tt-01');
  await page.waitForTimeout(250);
  await page.locator('[data-pv="10"]').click();
  await page.screenshot({ path: path.join(out, 'flow-picker-360.png') });
  await page.locator('#pickOk').click();
  assert.equal(await page.locator('.oline').count(), 2); checks++;
  await page.locator('#custBtn').click();
  await page.locator('#cq').fill('minh');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#recipient').inputValue(), 'Phạm Quang Minh'); checks++;
  await page.locator('#fee').fill('30000');
  await page.locator('#fee').blur();
  await page.screenshot({ path: path.join(out, 'flow-create-360.png'), fullPage: true });
  await page.locator('[data-act="submitorder"]').click();
  await page.waitForSelector('h1:has-text("DH000019")');
  checks++;
  for (const cmd of ['confirm']) { await page.locator(`[data-cmd="${cmd}"]`).click(); }
  await page.locator('[data-cmd="ship"]').click();
  await page.locator('#tracking').fill('S999');
  await page.locator('[data-dlg="ok"]').click();
  await page.locator('[data-cmd="delivered"]').click();
  await page.locator('[data-cmd="collect"]').click();
  await page.locator('[data-dlg="ok"]').click();
  assert.equal(await page.locator('.badge.success').count(), 2); checks++;
  await page.screenshot({ path: path.join(out, 'flow-order-done-360.png'), fullPage: true });
  await page.locator('[data-act="omore"]').click();
  await page.locator('[data-mi="return"]').click();
  await page.locator('[data-rstep="3:1"]').click();
  await page.screenshot({ path: path.join(out, 'flow-return-360.png'), fullPage: true });
  await page.locator('[data-act="submitreturn"]').click();
  await page.waitForSelector('text=TH000002'); checks++;

  // Bán tại quầy: chọn một món, vừa đủ, xong
  await page.locator('#scr').selectOption('counter');
  await page.locator('#pq').fill('trang l');
  await page.waitForTimeout(250);
  await page.locator('[data-pv="2"]').click();
  await page.locator('#pickOk').click();
  await page.locator('[data-given="200000"]').click();
  await page.screenshot({ path: path.join(out, 'flow-counter-360.png'), fullPage: true });
  await page.locator('[data-act="submitorder"]').click();
  await page.waitForSelector('.toast:has-text("Trả lại khách 50.000")'); checks++;

  // Không đủ hàng khi xác nhận
  await page.locator('#st').selectOption('out_of_stock');
  await page.locator('#scr').selectOption('order');
  await page.locator('[data-cmd="confirm"]').click();
  await page.waitForSelector('.dlg:has-text("cần 1, có thể bán 0")'); checks++;
  await page.screenshot({ path: path.join(out, 'flow-out-of-stock-360.png') });
  await page.keyboard.press('Escape');

  // Điều chỉnh tồn: đặt số đếm thấp hơn đang giữ
  await page.locator('#st').selectOption('data');
  await page.locator('#scr').selectOption('variant');
  await page.locator('#adjBtn').click();
  const cur = +(await page.locator('.dlg-b p').first().innerText()).match(/(\d+)/)[1];
  await page.locator('#aval').fill(String(cur - 1));
  assert.match(await page.locator('#aval-m').innerText(), /Chênh lệch: −1/); checks++;
  await page.screenshot({ path: path.join(out, 'flow-adjust-360.png') });
  await page.locator('#aOk').click();
  await page.waitForSelector(`.toast:has-text("tồn thực còn ${cur - 1}")`); checks++;
  await page.close();

  // ADR-026 Q4(a): Khách đã mua là view trong Đơn hàng, sắp theo tổng mua
  for (const width of [360, 1280]) {
    const pg = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'reduce' });
    pg.on('pageerror', (e) => errors.push(`customers ${width}: ${e.message}`));
    await pg.goto(url);
    await pg.locator('#scr').selectOption('orders');
    if (width < 768) await pg.locator('[data-view="customers"]').click();
    else { await pg.locator('[data-act="views"]').click(); await pg.getByRole('menuitem', { name: /Khách đã mua/ }).click(); }
    const txt = await pg.locator('#main').innerText();
    assert.ok(txt.includes('Khách đã mua') && txt.includes('₫'), `customers view ${width}`); checks++;
    const ow = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.ok(!ow, `customers overflow ${width}`); checks++;
    await pg.screenshot({ path: path.join(out, `orders-customers-${width}.png`) });
    await pg.close();
  }
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
console.log(`K01 prototype checks passed: ${checks}`);
