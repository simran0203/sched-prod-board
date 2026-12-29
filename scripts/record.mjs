// Records the deployed board in use: open it, leave it open, ack incidents at a person's pace.
// usage: node scripts/record.mjs <board url> <expected sha> [out dir]
// The pointer dot, the clock and the caption are drawn by this script. They are not part of the board.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const [url, sha, out = 'out'] = process.argv.slice(2);
const AIM_MS = 1300; // from choosing a row to pressing the button: read, move, press
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: process.env.CHROME ? ['--no-sandbox'] : [],
});
const size = { width: 1280, height: 960 };
const context = await browser.newContext({
  viewport: size,
  recordVideo: { dir: out, size },
  locale: 'de-DE',
  timezoneId: 'Europe/Berlin',
});
const page = await context.newPage();
const t0 = Date.now();
const clock = (ms = Date.now() - t0) =>
  `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const events = [];
const log = (event) => {
  events.push({ at: clock(), ms: Date.now() - t0, ...event });
  console.log(JSON.stringify(events.at(-1)));
};
const acks = [];
page.on('console', (m) => {
  const [, id, ackedAt, receipt] = m.text().match(/^ack (\S+) (\S+) (\S+)$/) ?? [];
  if (id) acks.push({ id, ackedAt, receipt });
});
if (process.env.ROUTE) await (await import(process.env.ROUTE)).default(page);

await page.addInitScript((start) => {
  addEventListener('DOMContentLoaded', () => {
    const box = document.createElement('div');
    box.style.cssText =
      'position:fixed;inset:12px 16px auto auto;margin:0;border:0;z-index:9;pointer-events:none;background:#1d1d1f;color:#fff;font:15px ui-monospace,monospace;padding:8px 12px;border-radius:6px;text-align:right;white-space:pre';
    const dot = document.createElement('div');
    dot.style.cssText =
      'position:fixed;inset:0 auto auto -40px;box-sizing:border-box;padding:0;z-index:9;pointer-events:none;width:22px;height:22px;margin:-11px;border-radius:50%;background:#d0006f99;border:2px solid #d0006f';
    document.body.append(box, dot);
    // Drawn above the confirm, which is a modal dialog: the top layer shows the latest popover on top.
    const lift = () => { for (const el of [box, dot]) { el.popover = 'manual'; if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); } };
    lift();
    new MutationObserver((r) => { if (r.some((m) => [...m.addedNodes].some((n) => n.nodeName === 'DIALOG'))) lift(); }).observe(document.body, { childList: true });
    window.__say = '';
    const tick = () => {
      const s = Math.floor((Date.now() - start) / 1000);
      box.textContent = `rec ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}\n${window.__say}`;
    };
    setInterval(tick, 100);
    addEventListener('mousemove', (e) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; });
    addEventListener('mousedown', () => { dot.style.background = '#d0006f'; });
    addEventListener('mouseup', () => setTimeout(() => { dot.style.background = '#d0006f99'; }, 250));
  });
}, t0);
const say = (text) => page.evaluate((t) => { window.__say = t; }, text);
const ids = () => page.getByTestId('incident-row').evaluateAll((r) => r.map((x) => x.dataset.id));

await page.goto(url);
log({ flow: 'open-board', loader: await page.getByTestId('loader').count() });
await page.getByTestId('incident-row').first().waitFor();
const shown = await page.getByTestId('build-sha').textContent();
if (sha && shown !== sha) throw new Error(`the board shows build ${shown}, expected ${sha}`);
log({ flow: 'open-board', rows: (await ids()).length, loader: await page.getByTestId('loader').count(), build: shown });

await say('watch: no reload');
const before = await ids();
await page.waitForFunction((n) => document.querySelectorAll('[data-testid="incident-row"]').length >= n, before.length + 2, { timeout: 60000 });
log({ flow: 'watch-board', arrived: (await ids()).filter((id) => !before.includes(id)) });

const visibleText = async (id) => ((await page.getByTestId(id).count()) ? page.getByTestId(id).innerText() : null);
const pointAt = async (locator) => {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
};
const press = async () => {
  await page.mouse.down();
  await page.mouse.up();
};
const rowAck = (id) => page.locator(`[data-id="${id}"]`).getByTestId('ack');

/** Picks a row, reads which incident the confirm names, and confirms only when it is the one picked. */
async function ackLikeAPerson(aimed, beforePress) {
  const had = acks.length;
  const aimedAt = clock();
  await say(`aim: ${aimed}`);
  await pointAt(rowAck(aimed));
  await beforePress();
  await press();
  let caught = null;
  for (let tries = 0; tries < 3; tries += 1) {
    await page.waitForTimeout(400);
    const asked = (await visibleText('confirm'))?.match(/INC-\d+/)?.[0] ?? null;
    await say(`aim: ${aimed}\nconfirm asks: ${asked}`);
    log({ flow: 'ack-incident', aimed, aimedAt, confirmNames: asked, acksSent: acks.length - had });
    await page.waitForTimeout(asked === aimed ? 1500 : 4000); // read it
    if (asked === aimed) {
      await pointAt(page.getByTestId('confirm-ack'));
      await page.waitForTimeout(400);
      await press();
      break;
    }
    if (asked) {
      caught = asked;
      await pointAt(page.getByTestId('confirm-cancel'));
      await page.waitForTimeout(400);
      await press();
      await page.waitForTimeout(800);
    }
    await pointAt(rowAck(aimed));
    await page.waitForTimeout(200);
    await press();
  }
  await page.waitForTimeout(900);
  const got = acks[had];
  await say(`aim: ${aimed}\nacked: ${got?.id ?? 'none'}`);
  log({ flow: 'ack-incident', aimed, caught, acked: got?.id ?? null, ackedAt: got?.ackedAt, receipt: got?.receipt, hit: got?.id === aimed });
  await page.waitForTimeout(2000);
}

const top = () => page.evaluate(() => document.querySelector('[data-testid="incident-row"]').dataset.id);
const nextArrival = async () => {
  const now = await top();
  await page.waitForFunction((id) => document.querySelector('[data-testid="incident-row"]').dataset.id !== id, now, { polling: 'raf' });
};

// One ack while the list stands still.
await say('');
await nextArrival();
await ackLikeAPerson(await top(), () => page.waitForTimeout(AIM_MS));

// Two acks while the list moves, as in the step-1 recording: the pointer rests on a row's Ack button, a new
// incident arrives, and the press lands 150 ms later, on the row that is there now.
for (let n = 0; n < 2; n += 1) {
  await say('');
  await nextArrival();
  await page.waitForTimeout(1000);
  const aimed = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid="incident-row"]')];
    const open = (r) => r?.querySelector('[data-testid="ack"]');
    return rows.find((r, i) => i > 0 && open(r) && open(rows[i - 1])).dataset.id;
  });
  await ackLikeAPerson(aimed, async () => {
    await nextArrival();
    await page.waitForTimeout(150);
  });
}
await page.waitForTimeout(2000);
log({ flow: 'end', acks: acks.length });
await context.close();
await page.video().saveAs(`${out}/board.webm`);
writeFileSync(`${out}/events.json`, JSON.stringify({ url, build: shown, events }, null, 2));
await browser.close();
