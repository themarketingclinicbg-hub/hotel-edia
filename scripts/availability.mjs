// Reads live room availability from the Quendoo booking page and writes availability.json
import { chromium } from 'playwright-core';
import fs from 'fs';

const BASE = 'https://booking.quendoo.com/semeen-hotel-edia-SWa5os4JZN/search/';
const ROOMS = [
  { key: 'double', name: 'Двойна стая', max: 4 },
  { key: 'junior', name: 'Джуниър сюит', max: 1 },
  { key: 'twin', name: 'Двойна стая с отделни легла', max: 1 },
];
const GUESTS = encodeURIComponent('[{"adults":2,"children":0,"children_ages":[]}]');

function sofiaDate(offsetDays) {
  const d = new Date(Date.now() + offsetDays * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(d); // YYYY-MM-DD
}

async function readDay(page, from, to) {
  await page.goto(`${BASE}?dates=${from}%7E${to}&guests=${GUESTS}`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2500);
  return await page.evaluate(() => {
    const body = document.body.innerText;
    const cards = [...document.querySelectorAll('.block__item')].map((c) => {
      const title = (c.querySelector('.title')?.textContent || '').trim();
      const t = c.innerText;
      let left = null;
      let m = t.match(/Остават само (\d+) стаи/);
      if (m) left = parseInt(m[1], 10);
      else if (/Остава само 1 стая/.test(t)) left = 1;
      return { title, left, hasBook: /Резервирай/.test(t) };
    });
    return { cards, none: /не открихме никакви резултати/.test(body) };
  });
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ locale: 'bg-BG' });
let result = null;
try {
  // Tonight first; if the engine refuses same-day, fall back to tomorrow night.
  for (const [a, b] of [[0, 1], [1, 2]]) {
    const from = sofiaDate(a), to = sofiaDate(b);
    const r = await readDay(page, from, to);
    if (r.cards.length || r.none) { result = { from, to, ...r }; break; }
  }
} finally {
  await browser.close();
}
if (!result) { console.error('No usable result, keeping previous file'); process.exit(1); }

const rooms = {};
for (const room of ROOMS) {
  const card = result.cards.find((c) => c.title === room.name);
  let left = 0;
  if (card) left = card.left ?? room.max; // card shown without counter => plenty
  rooms[room.key] = { left: Math.min(left, room.max), max: room.max };
}
const out = { updated: new Date().toISOString(), night: result.from, rooms };

let prev = null;
try { prev = JSON.parse(fs.readFileSync('availability.json', 'utf8')); } catch {}
const same = prev && JSON.stringify(prev.rooms) === JSON.stringify(out.rooms);
const ageMin = prev ? (Date.now() - new Date(prev.updated).getTime()) / 6e4 : 1e9;
if (same && ageMin < 55) { console.log('No change'); process.exit(0); }
fs.writeFileSync('availability.json', JSON.stringify(out, null, 2) + '\n');
console.log('Updated', JSON.stringify(out));
