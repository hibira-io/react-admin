const { chromium } = require('playwright');
const out = process.argv[2] || '/home/user/shots';
const base = 'http://127.0.0.1:5173';
(async () => {
  const browser = await chromium.launch();
  const mk = async (user, scheme = 'light') => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 720 }, deviceScaleFactor: 2, colorScheme: scheme });
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' || m.type() === 'warning' ? console.log(user, m.type(), m.text().slice(0, 300)) : null);
    page.on('pageerror', (e) => console.log(user, 'pageerror', e.message));
    return page;
  };
  const aiko = await mk('aiko');
  const lin = await mk('lin');
  await lin.goto(`${base}/?user=lin#/orders`);
  await lin.getByText('Chloé Dubois').waitFor();
  await aiko.goto(`${base}/?user=aiko#/orders/1007`);
  await aiko.getByLabel('Status').waitFor();
  await lin.screenshot({ path: `${out}/list-before.png` });

  // 1. Aiko changes status → Lin's list updates by itself.
  await aiko.getByLabel('Status').click();
  await aiko.getByRole('option', { name: 'Paid' }).click();
  await aiko.getByRole('button', { name: 'Save' }).click();
  await lin.waitForFunction(() => [...document.querySelectorAll('tr')].some((r) => r.textContent.includes('Chloé Dubois') && r.textContent.includes('Paid')), null, { timeout: 8000 });
  await lin.screenshot({ path: `${out}/list-after.png` });
  console.log('live list OK');

  // 2. Aiko opens 1005 first, then Lin: Lin sees the lock and Aiko's avatar.
  await aiko.goto(`${base}/?user=aiko#/orders/1005`);
  await aiko.getByLabel('Customer').waitFor();
  await aiko.waitForTimeout(500);
  await lin.goto(`${base}/?user=lin#/orders/1005`);
  await lin.getByText('Aiko Tanaka is editing this record').waitFor({ timeout: 8000 });
  await aiko.getByText('Also here').waitFor({ timeout: 8000 });
  const disabled = await lin.getByLabel('Customer').isDisabled();
  console.log('lin customer input disabled:', disabled);
  await lin.screenshot({ path: `${out}/lock-lin.png` });
  await aiko.getByText('Element updated').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await aiko.screenshot({ path: `${out}/lock-aiko.png` });

  // 3. Aiko saves: Lin's locked form reloads by itself (nothing unsaved).
  await aiko.getByLabel('Total').fill('329');
  await aiko.getByRole('button', { name: 'Save' }).click();
  await lin.waitForFunction(() => document.querySelector('input[name=total]')?.value === '329', null, { timeout: 8000 });
  console.log('locked form auto-reloaded');

  // 4. Aiko leaves: Lin's form unlocks.
  await aiko.goto(`${base}/?user=aiko#/orders`);
  await lin.getByText('Aiko Tanaka is editing this record').waitFor({ state: 'detached', timeout: 8000 });
  console.log('unlocked; lin input disabled now:', await lin.getByLabel('Customer').isDisabled());

  // 5. A backend job changes the order while Lin edits it: notice with Reload.
  await fetch('http://127.0.0.1:3001/api/orders/1005', { method: 'PUT', body: JSON.stringify({ status: 'shipped' }) });
  await lin.getByText('Someone else just saved this record.').waitFor({ timeout: 8000 });
  await lin.waitForTimeout(800);
  await lin.screenshot({ path: `${out}/updated-notice.png` });
  await lin.getByRole('button', { name: 'Reload' }).click();
  await lin.getByText('Shipped').waitFor({ timeout: 8000 });
  await lin.getByText('Someone else just saved this record.').waitFor({ state: 'detached', timeout: 8000 });
  console.log('notice + reload OK');

  // 6. A new order while Lin is on a record: badge in the menu.
  await fetch('http://127.0.0.1:3001/api/orders', { method: 'POST', body: JSON.stringify({ customer: 'Ava Wilson', item: 'Trekking backpack', status: 'pending', total: 159 }) });
  await lin.locator('.HibiraNewRecordsBadge').waitFor({ timeout: 8000 });
  await lin.screenshot({ path: `${out}/badge.png` });
  console.log('badge OK');

  // Dark mode: Sam joins Lin on the record.
  const sam = await mk('sam', 'dark');
  await sam.goto(`${base}/?user=sam#/orders/1005`);
  await sam.getByText('Lin Wei is editing this record').waitFor({ timeout: 8000 });
  await sam.waitForTimeout(300);
  await sam.screenshot({ path: `${out}/lock-sam-dark.png` });
  await lin.getByRole('img', { name: 'Sam Carter' }).waitFor({ timeout: 8000 });
  await lin.screenshot({ path: `${out}/viewers-lin.png` });
  console.log('dark OK');

  // Close-ups for the README: two viewers, and the menu badge.
  await aiko.goto(`${base}/?user=aiko#/orders/1005`);
  await lin.getByRole('img', { name: 'Aiko Tanaka' }).waitFor({ timeout: 8000 });
  await lin.waitForTimeout(300);
  const box = await lin.locator('.HibiraRecordViewers').boundingBox();
  await lin.screenshot({ path: `${out}/viewers-close.png`, clip: { x: box.x - 16, y: box.y - 12, width: box.width + 32, height: box.height + 24 } });
  await lin.locator('.HibiraNewRecordsBadge').locator('xpath=ancestor::a[1]').screenshot({ path: `${out}/badge-close.png` });
  console.log('close-ups OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
