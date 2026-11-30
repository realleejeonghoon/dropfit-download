// 결제 경로 끊김 점검 (2026-11-30, 존속 판정 P1): 실제 결제는 하지 않는다. 이메일·카드 칸에 아무것도 넣지 않는다.
// 한·영·일 × (사이트 첫 화면, 앱 'Pro 구입' 주소 /pro?from=app) 6갈래를 실제 사람처럼 연다:
//   도착 주소 → 첫 화면에 구입 버튼이 보이는지 → 가격 칸 금액 → 구입 버튼을 실제로 클릭 → Paddle 결제창이 뜨는 시간·금액·칸
// 결제창 안 나라 칸을 KR·US·JP로 바꿔 나라별 금액을 읽는다(고객 정보 입력 없음).
// 방문 집계(script.google.com)는 막아 KPI 방문 수에 섞이지 않게 한다.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const SITE = process.env.SITE || 'https://dropfit.kr';
const OUT = process.env.OUT || 'shots';
fs.mkdirSync(OUT, { recursive: true });
const rows = [];
const log = (s) => { console.log(s); rows.push(s); };

const LANGS = [
  { k: 'ko', locale: 'ko-KR', tz: 'Asia/Seoul', base: '/', app: '/pro?from=app' },
  { k: 'en', locale: 'en-US', tz: 'America/Los_Angeles', base: '/en/', app: '/en/pro?from=app' },
  { k: 'ja', locale: 'ja-JP', tz: 'Asia/Tokyo', base: '/ja/', app: '/ja/pro?from=app' },
];
const VIEWS = [{ k: 'mac', w: 1440, h: 900 }, { k: 'mac13', w: 1280, h: 720 }];

// 사이트 새 판이 퍼질 때까지 기다림(WAIT_FOR 문자열이 /en/pro에 보일 때까지, 최대 5분)
if (process.env.WAIT_FOR) {
  for (let i = 0; i < 30; i++) {
    const t = await fetch(SITE + (process.env.WAIT_PATH || '/en/pro/') + '?v=' + Date.now()).then(r => r.text()).catch(() => '');
    if (t.includes(process.env.WAIT_FOR)) { log('■ 새 판 확인: ' + (process.env.WAIT_PATH || '/en/pro/') + '에 ' + process.env.WAIT_FOR); break; }
    await new Promise(r => setTimeout(r, 10000));
  }
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });

async function readFrame(page, maxSec) {
  const el = await page.waitForSelector('iframe[name="paddle_frame"], iframe.paddle-frame', { timeout: 30000 });
  const f = await el.contentFrame();
  let text = '';
  for (let i = 0; i < maxSec; i++) {
    text = await f.locator('body').innerText().catch(() => '');
    if (/[₩$¥]\s?[0-9]|[0-9]\s?(円|원)/.test(text)) break;
    await page.waitForTimeout(500);
  }
  return { f, text };
}
const amt = (t) => ((t || '').match(/(US)?[₩$¥]\s?[0-9][0-9,.]*|[0-9][0-9,.]*\s?(円|원)/g) || []).slice(0, 4).join(' / ');

for (const L of LANGS) for (const path of [L.base, L.app]) for (const V of (path === L.app ? VIEWS : VIEWS.slice(0, 1))) {
  const ctx = await browser.newContext({ locale: L.locale, timezoneId: L.tz, viewport: { width: V.w, height: V.h } });
  await ctx.route(/script\.google\.com/, r => r.abort());
  const page = await ctx.newPage();
  const errs = [], netFail = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)); });
  page.on('requestfailed', r => { if (!/script\.google/.test(r.url())) netFail.push(r.url().slice(0, 90) + ' ' + (r.failure() || {}).errorText); });
  const tag = `${L.k} ${path} ${V.k}`;
  try {
    await page.goto(SITE + path, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(1500);
    const land = await page.evaluate(() => {
      const vis = [...document.querySelectorAll('[data-buy]')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight; });
      const pr = document.querySelector('#pricing'); const pt = pr ? Math.round(pr.getBoundingClientRect().top) : null;
      return { url: location.pathname + location.search + location.hash, buyInView: vis.length, buyAll: document.querySelectorAll('[data-buy]').length, pricingTop: pt, scrollY: Math.round(scrollY) };
    });
    log(`■ ${tag}: 도착 ${land.url} · 첫 화면 구입 버튼 ${land.buyInView}/${land.buyAll} · 가격 칸 위치 ${land.pricingTop}px(창 높이 ${V.h}) · scrollY ${land.scrollY}`);
    await page.screenshot({ path: `${OUT}/${L.k}-${path === L.app ? 'app' : 'site'}-${V.k}-1도착.png` });
    const btn = page.locator('[data-buy]:visible').first();
    await btn.scrollIntoViewIfNeeded();
    const t0 = Date.now();
    const ready = await page.waitForSelector('html[data-price-ready]', { timeout: 20000 }).then(() => Date.now() - t0, () => -1);
    const btext = (await btn.innerText()).replace(/\s+/g, ' ').trim();
    const ptext = (await page.locator('[data-price="pro"]').first().textContent().catch(() => '') || '').trim();
    log(`  가격 칸 '${ptext}' (${ready < 0 ? '20초 안에 안 채워짐' : ready + 'ms'}) · 버튼 '${btext}'`);
    const t1 = Date.now();
    // ?from=app 주소는 도착하면 결제창이 저절로 열린다(11/30 #92). 이미 열려 있으면 클릭하지 않고 읽는다
    const auto = await page.waitForSelector('iframe[name="paddle_frame"], iframe.paddle-frame', { timeout: path === L.app ? 8000 : 1 }).then(() => true, () => false);
    if (auto) log('  결제창이 도착하자마자 저절로 열림(클릭 없음)'); else await btn.click();
    const { f, text } = await readFrame(page, 40);
    const ms = Date.now() - t1;
    log(`  클릭→결제창 금액 ${ms}ms · 금액 ${amt(text) || '없음'}`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/${L.k}-${path === L.app ? 'app' : 'site'}-${V.k}-2결제창.png` });
    // 결제창 칸 구성(입력하지 않음)
    const fields = await f.locator('input, select').evaluateAll(es => es.map(e => (e.name || e.id || e.type) + (e.required ? '*' : '')).slice(0, 12)).catch(() => []);
    const first = (await f.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 260);
    log(`  결제창 칸 [${fields.join(', ')}]`);
    log(`  결제창 글 "${first}"`);
    // 나라 칸 바꿔 금액 읽기 (첫 갈래만)
    if (path === L.base) {
      const sel = f.locator('select').first();
      if (await sel.count()) {
        for (const c of ['KR', 'US', 'JP']) {
          try {
            await sel.selectOption(c, { timeout: 5000 });
            await page.waitForTimeout(3500);
            const tt = await f.locator('body').innerText().catch(() => '');
            log(`  나라 ${c} → ${amt(tt) || '금액 없음'}`);
            await page.screenshot({ path: `${OUT}/${L.k}-site-${V.k}-3나라${c}.png` });
          } catch (e) { log(`  나라 ${c} 바꾸기 실패: ${String(e.message).split('\n')[0].slice(0, 100)}`); }
        }
      } else log('  나라 칸(select) 없음');
    }
  } catch (e) {
    log(`  ✗ 끊김: ${String(e.message || e).split('\n')[0].slice(0, 160)}`);
    await page.screenshot({ path: `${OUT}/${L.k}-${path === L.app ? 'app' : 'site'}-${V.k}-x오류.png` }).catch(() => {});
  }
  errs.slice(0, 5).forEach(e => log(`  콘솔 오류: ${e}`));
  netFail.slice(0, 5).forEach(e => log(`  요청 실패: ${e}`));
  await ctx.close();
}

// 팀 결제 링크(/?buy=team5|team10): 링크만으로 그 가격 결제창이 뜨는지(입력 없음)
for (const [path, label] of [['/?buy=team5', '팀 5명'], ['/?buy=team10', '팀 10명'], ['/en/?buy=team5', '영 팀 5명'], ['/ja/?buy=team10', '일 팀 10명']]) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 } });
  await ctx.route(/script\.google\.com/, r => r.abort());
  const page = await ctx.newPage();
  try {
    await page.goto(SITE + path, { waitUntil: 'load', timeout: 60000 });
    const { text } = await readFrame(page, 40);
    log(`■ ${label} ${path}: 결제창 금액 ${amt(text) || '없음'} · "${text.replace(/\s+/g, ' ').slice(0, 120)}"`);
    await page.screenshot({ path: `${OUT}/team-${path.replace(/[^a-z0-9]/g, '')}.png` });
  } catch (e) { log(`■ ${label} ${path}: ✗ ${String(e.message).split('\n')[0].slice(0, 120)}`); }
  await ctx.close();
}


// 팀 기념가 할인(11/30): 사이트와 같은 팀 가격 + 팀 할인 ID로, 한국 주소를 미리 넣은 결제창이 기념가로 뜨는지
{
  const TD = { team5: ['pri_01m7sr2y1fm9vtshqd6xcfzmr3', 'dsc_01m8nnvfp8gxq6434k053m335g'], team10: ['pri_01m7sr3rj5b3t6rcx81319pw7w', 'dsc_01m8np0e00gw9kccv5t322329x'] };
  for (const k of Object.keys(TD)) {
    const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 } });
    await ctx.route(/script\.google\.com/, r => r.abort());
    const p = await ctx.newPage();
    try {
      await p.goto(SITE + '/', { waitUntil: 'load', timeout: 60000 });
      await p.locator('[data-price="pro"]').first().scrollIntoViewIfNeeded();
      await p.waitForFunction(() => window.Paddle && window.Paddle.PricePreview, null, { timeout: 30000 });
      const pv = await p.evaluate(async ([pri, dsc]) => {
        const x = await window.Paddle.PricePreview({ items: [{ priceId: pri, quantity: 1 }], address: { countryCode: 'KR' }, discountId: dsc });
        return x.data.details.lineItems[0].formattedTotals.total;
      }, TD[k]);
      // 결제창 자체는 한국 주소를 넣으려면 메일이 필요해 열지 않는다(실계정 고객 생성 방지). 한국 IP 방문자는 원화 결제창 → 사이트가 이 할인을 붙임
      log(`■ 팀 기념가 ${k}: 한국 금액(할인 적용 가격 조회) ${pv}`);
    } catch (e) { log(`■ 팀 기념가 ${k}: ✗ ${String(e.message).split('\n')[0].slice(0, 140)}`); }
    await ctx.close();
  }
}

// 나라별 금액(사이트와 같은 가격·할인 ID, 주소만 바꿈)
{
  const ctx = await browser.newContext({ locale: 'ko-KR' });
  await ctx.route(/script\.google\.com/, r => r.abort());
  const p = await ctx.newPage();
  await p.goto(SITE + '/', { waitUntil: 'load' });
  await p.locator('[data-price="pro"]').first().scrollIntoViewIfNeeded();
  await p.waitForSelector('html[data-price-ready]', { timeout: 30000 }).catch(() => {});
  const r = await p.evaluate(async () => {
    const C = window.DROPFIT_PADDLE, out = {};
    const m = { KR: C.discountId, US: C.discountByCurrency.USD, JP: C.discountByCurrency.JPY };
    for (const c of Object.keys(m)) {
      try {
        const x = await window.Paddle.PricePreview({ items: [{ priceId: C.priceId, quantity: 1 }], address: { countryCode: c }, discountId: m[c] });
        const y = await window.Paddle.PricePreview({ items: [{ priceId: C.priceId, quantity: 1 }], address: { countryCode: c } });
        out[c] = x.data.details.lineItems[0].formattedTotals.total + ' (정가 ' + y.data.details.lineItems[0].formattedTotals.total + ')';
      } catch (e) { out[c] = '오류 ' + String(e && (e.message || JSON.stringify(e))).slice(0, 80); }
    }
    for (const k of Object.keys(C.plans || {})) {
      if (!C.plans[k]) continue;
      try {
        const x = await window.Paddle.PricePreview({ items: [{ priceId: C.plans[k], quantity: 1 }], address: { countryCode: 'KR' } });
        out[k] = x.data.details.lineItems[0].formattedTotals.total + ' (세금 ' + x.data.details.lineItems[0].formattedTotals.tax + ')';
      } catch (e) { out[k] = '오류'; }
    }
    return out;
  });
  const rows2 = await p.evaluate(() => [...document.querySelectorAll('#team .team-row')].filter(e => e.offsetParent).map(e => [...e.children].filter(c => getComputedStyle(c).display !== 'none').map(c => c.innerText.replace(/\s+/g, ' ')).join(' ')));
  log(`■ 사이트 팀 칸(보이는 글): ${rows2.join(' | ')}`);
  log(`■ 팀 가격 한국(PricePreview): 5명 ${r.team5} · 10명 ${r.team10}`);
  log(`■ 나라별 금액(PricePreview): KR ${r.KR} · US ${r.US} · JP ${r.JP}`);
  await ctx.close();
}
await browser.close();
fs.writeFileSync(`${OUT}/결과.txt`, rows.join('\n') + '\n');
