// Browser tests for client round 12: Customer Name and WhatsApp number fill themselves (and can be changed), Xerox and Printout are
// separate services, and Bill Book, Letter Pad ... are services of their own.
import { signedIn, loginApi, watch, run, expect, shot, apiCall, BASE, pick, pickItem } from './ui_framework.mjs';

const ADMIN = ['admin@srijayam.com', process.env.UAT_ADMIN_PASSWORD || 'Admin@123'];
const U = 'UIR12' + Date.now().toString().slice(-6);
const phone = () => '9' + String(Math.random()).slice(2, 11).padEnd(9, '1');

export async function round12Tests(browser) {
  const admin = await loginApi(...ADMIN);
  const api = (m, p, b) => apiCall(m, p, b, admin.access_token);
  const ctx = await signedIn(browser, admin, { width: 1440, height: 1000 });
  const page = await ctx.newPage();
  const probs = watch(page);
  const go = async (path) => { await page.goto(BASE + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(900); };
  const billing = () => page.getByLabel('Billing Person Name', { exact: false }).first();
  const customer = () => page.getByTestId('customer-name');
  const phoneBox = () => page.locator('input[name="qo-phone"]');
  const whatsapp = () => page.locator('input[name="qo-whatsapp"]');
  const same = () => page.getByRole('checkbox', { name: 'WhatsApp same as phone' });
  const tile = (name) => page.getByTestId('service-tile').filter({ hasText: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&') + '$') });
  const start = async () => { await page.getByRole('button', { name: /start order/i }).click(); await page.waitForURL(/quotations\/new/, { timeout: 10000 }); await page.waitForTimeout(1200); };
  const byPhone = async (p) => (await api('GET', `/customers/?limit=1000`)).data.find((x) => x.phone === p);

  const M1 = 'Customer Name and WhatsApp fill themselves';
  const one = { name: `${U} Ravi`, phone: phone() };
  await run('UI-R12N', M1, 'Customer Name and WhatsApp follow the billing name and phone number, with "same as phone" ticked', 'Filled as typed', async () => {
    await go('/dashboard');
    await billing().fill(one.name);
    expect(await customer().inputValue() === one.name, 'customer name: ' + await customer().inputValue());
    await phoneBox().fill(one.phone);
    expect(await whatsapp().inputValue() === one.phone, 'whatsapp: ' + await whatsapp().inputValue());
    expect(await same().isChecked(), 'same-as-phone should be ticked');
    await shot(page, 'r12-autofill');
    await tile('Visiting Card').click();
    await start();
    const c = await byPhone(one.phone);
    expect(c && c.name === one.name && c.whatsapp_number === one.phone, JSON.stringify(c && [c.name, c.whatsapp_number]));
  }, page, probs);

  const two = { billing: `${U} Person`, shop: `${U} Traders`, phone: phone(), wa: phone() };
  await run('UI-R12N', M1, 'Both can be changed: another customer name stays, another WhatsApp number unticks the box', 'Edits kept and saved', async () => {
    await go('/dashboard');
    await billing().fill(two.billing);
    await customer().fill(two.shop);
    await phoneBox().fill(two.phone);
    await whatsapp().fill(two.wa);
    expect(!(await same().isChecked()), 'the box should untick');
    await billing().fill(two.billing + ' K');
    expect(await customer().inputValue() === two.shop, 'a typed customer name must stay');
    expect(await whatsapp().inputValue() === two.wa, 'a typed WhatsApp number must stay');
    await tile('Visiting Card').click();
    await start();
    const c = await byPhone(two.phone);
    expect(c && c.name === two.shop && c.whatsapp_number === two.wa && c.billing_person_name === two.billing + ' K', JSON.stringify(c && [c.name, c.billing_person_name, c.whatsapp_number]));
  }, page, probs);

  await run('UI-R12N', M1, 'A saved customer comes back with their own name and WhatsApp number (by phone and from the list)', 'Saved values, not overwritten', async () => {
    await go('/dashboard');
    await billing().fill(`${U} Someone`);
    await phoneBox().fill(two.phone);
    await phoneBox().blur();
    await page.waitForTimeout(900);
    expect(await customer().inputValue() === two.shop, 'saved customer name: ' + await customer().inputValue());
    expect(await whatsapp().inputValue() === two.wa && !(await same().isChecked()), 'saved WhatsApp number: ' + await whatsapp().inputValue());
    await page.getByRole('button', { name: 'New customer' }).click();
    expect(await same().isChecked() && await whatsapp().inputValue() === '', 'a new customer starts clean, box ticked');
  }, page, probs);

  await run('UI-R12N', M1, 'Only the WhatsApp number typed: it becomes the phone number too', 'Phone = WhatsApp, box ticked', async () => {
    const p = phone();
    await go('/dashboard');
    await billing().fill(`${U} Wa only`);
    await whatsapp().fill(p);
    await whatsapp().blur();
    await page.waitForTimeout(400);
    expect(await phoneBox().inputValue() === p && await same().isChecked(), 'phone: ' + await phoneBox().inputValue());
  }, page, probs);

  const M2 = 'Services: Xerox, Printout, Bill Book, Letter Pad';
  await run('UI-R12S', M2, 'The service list shows Xerox, Printout, Bill Book, Letter Pad ... each on its own', 'No "Photocopy", no combined Bill Books tile', async () => {
    await go('/dashboard');
    const names = (await page.getByTestId('service-tile').allInnerTexts()).map((t) => t.trim());
    for (const n of ['Xerox', 'Printout', 'Bill Book', 'Letter Pad', 'Delivery Challan', 'Cash Memo', 'Invoice', 'Visiting Card']) expect(names.includes(n), `missing ${n}: ${names}`);
    expect(!names.some((n) => /photocopy|stationery/i.test(n)), names.join(', '));
    await page.getByRole('textbox', { name: 'Service' }).fill('stationery');
    expect(await tile('Letter Pad').count() === 1, 'search by the family name should still find them');
    await page.getByRole('textbox', { name: 'Service' }).fill('');
    await shot(page, 'r12-services');
  }, page, probs);

  await run('UI-R12S', M2, 'Choosing Letter Pad opens its own form: no document list to choose from, and the order is a Letter Pad', 'Saved as Letter Pad', async () => {
    const p = phone();
    await go('/dashboard');
    await billing().fill(`${U} Pad`);
    await phoneBox().fill(p);
    await tile('Letter Pad').click();
    await start();
    const line = page.getByTestId('order-line-0');
    expect(await line.getAttribute('data-service') === 'Letter Pad', 'service: ' + await line.getAttribute('data-service'));
    expect((await page.locator('body').innerText()).includes('Letter Pad - items'), 'heading');
    expect(await page.getByLabel(/^Document type/).count() === 0, 'the document list must not be asked');
    await pick(page, 'Paper size', '1/4');
    await pick(page, 'GSM / grade', '80 GSM');
    await page.getByLabel(/^Quantity/).first().fill('100');
    await page.waitForTimeout(900);
    await shot(page, 'r12-letter-pad');
    await page.getByRole('button', { name: 'Add Line Item' }).click();
    await page.waitForTimeout(600);
    expect(await page.getByTestId('order-line-1').getAttribute('data-service') === 'Letter Pad', 'the added item starts with the same service');
    await page.getByTestId('line-service-1').getByLabel('Service for this item').click();
    await page.getByRole('option', { name: 'Bill Book', exact: true }).click();
    await page.waitForTimeout(600);
    expect(await page.getByTestId('order-line-1').getAttribute('data-service') === 'Bill Book', 'switch to Bill Book');
    await page.getByTestId('line-remove-1').click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /generate invoice/i }).click();
    await page.waitForURL(/invoices\/\d+/, { timeout: 15000 });
    await page.waitForTimeout(800);
    expect((await page.locator('body').innerText()).includes('Letter Pad - 1/4'), 'the invoice does not say Letter Pad');
  }, page, probs);

  await run('UI-R12S', M2, 'Black & white printout and Xerox: the drop-downs that are not needed start at "Nil"', 'Nil shown and offered', async () => {
    const p = phone();
    await go('/dashboard');
    await billing().fill(`${U} Print`);
    await phoneBox().fill(p);
    await tile('Printout').click();
    await start();
    await pickItem(page, 'A4 B/W Laser Printout');
    const colour = page.getByLabel(/^Colour \/ Paper Type/).first();
    await colour.waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    expect(await colour.inputValue() === 'Nil', 'colour drop-down: ' + await colour.inputValue());
    expect(await page.getByLabel('Binding', { exact: true }).first().inputValue() === 'Nil', 'binding should read Nil');
    await pick(page, 'Print Side', 'One Side');
    await page.getByLabel(/^Pages/).first().fill('10');
    await page.waitForTimeout(900);
    expect(await page.getByTestId('panel-total').count() === 1, 'priced with Nil');
    await shot(page, 'r12-nil');
    // the colour printout does price by colour, so it has no Nil
    await go('/dashboard');
    await billing().fill(`${U} Colour`);
    await tile('Printout').click();
    await start();
    await pickItem(page, 'A4 Colour Laser Printout');
    await page.waitForTimeout(600);
    expect(await page.getByLabel(/^Colour \/ Paper Type/).first().inputValue() === '', 'a colour printout must still ask the colour');
    // Xerox: the extras read Nil
    await go('/dashboard');
    await billing().fill(`${U} Xerox`);
    await tile('Xerox').click();
    await start();
    await pickItem(page, 'Xerox');
    await page.waitForTimeout(600);
    expect(await page.getByLabel('Binding', { exact: true }).first().inputValue() === 'Nil', 'xerox binding should read Nil');
  }, page, probs);

  await run('UI-R12S', M2, 'Bill books offer the new printing colours, Multicolor first', 'Multicolor ... Magenta, Custom', async () => {
    await go('/dashboard');
    await billing().fill(`${U} Colours`);
    await tile('Bill Book').click();
    await start();
    await pick(page, 'Paper size', '1/4');
    await pick(page, 'GSM / grade', '80 GSM');
    await page.getByLabel(/^Printing colour/).first().click();
    const names = (await page.getByRole('option').allInnerTexts()).map((t) => t.trim());
    expect(names.join() === 'Multicolor,Cyan,Yellow,Black,Blue,Royal,Magenta,Custom', names.join());
    await page.keyboard.press('Escape');
  }, page, probs);

  await ctx.close();
}
