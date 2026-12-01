// 2.0 디자인·사용감 검증 (2026-12-01 정훈 님 요청): 공개 사이트를 한·영·일 × 4폭(1440·1024·800·390)으로 찍고,
// 가로 넘침·같은 줄 버튼 폭·글꼴을 잰다. 결제창은 구입 버튼을 눌러 띄우기만 한다(입력·결제 없음). 방문 집계는 막는다.
// 그림은 JPG로 기록(로그)에 6만 자씩 나눠 남긴다(클라우드에서 아티팩트를 못 받음).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const SITE = 'https://dropfit.kr';
const OUT = process.env.OUT || 'web';
fs.mkdirSync(OUT, { recursive: true });
const LANGS = [
  { k: 'ko', locale: 'ko-KR', tz: 'Asia/Seoul', base: '/' },
  { k: 'en', locale: 'en-US', tz: 'America/Los_Angeles', base: '/en/' },
  { k: 'ja', locale: 'ja-JP', tz: 'Asia/Tokyo', base: '/ja/' },
];
const W = [1440, 1024, 800, 390];
const browser = await chromium.launch({ channel: 'chrome' });
const emit = (file) => {
  const b = fs.readFileSync(file).toString('base64');
  for (let i = 0, n = 1; i < b.length; i += 60000, n++) console.log(`IMGC ${file} ${n} ${b.slice(i, i + 60000)}`);
};
async function ctxFor(L, w, dark) {
  const mobile = w <= 430;
  const ctx = await browser.newContext({ locale: L.locale, timezoneId: L.tz, viewport: { width: w, height: mobile ? 844 : 900 },
    deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, colorScheme: dark ? 'dark' : 'light',
    userAgent: mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15' });
  await ctx.route(/script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { try { sessionStorage.setItem('dropfit-visit', '1'); } catch (e) {} });
  return ctx;
}
async function measure(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const over = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (r.width === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (r.right > vw + 1 || r.left < -1) {
        let p = el.parentElement, clipped = false;
        while (p) { const s = getComputedStyle(p); if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) { clipped = true; break; } p = p.parentElement; }
        if (!clipped) over.push((el.tagName + '.' + [...el.classList].join('.')).slice(0, 50) + ` ${Math.round(r.left)}~${Math.round(r.right)}`);
      }
    }
    const btns = [...document.querySelectorAll('a.btn, button, [data-buy], .cta a, .df-cta')].filter(b => b.getBoundingClientRect().width > 0);
    const rows = {};
    for (const b of btns) { const r = b.getBoundingClientRect(); const k = Math.round(r.top + scrollY); (rows[k] ||= []).push([Math.round(r.width), Math.round(r.height), b.innerText.trim().replace(/\s+/g, ' ').slice(0, 24)]); }
    const uneven = Object.entries(rows).filter(([, v]) => v.length > 1 && new Set(v.map(x => x[0])).size > 1).map(([k, v]) => `y${k}: ` + v.map(x => `${x[2]}(${x[0]}×${x[1]})`).join(' | '));
    const heights = Object.entries(rows).filter(([, v]) => v.length > 1 && new Set(v.map(x => x[1])).size > 1).map(([k, v]) => `y${k}: ` + v.map(x => `${x[2]}(${x[0]}×${x[1]})`).join(' | '));
    const h1 = document.querySelector('h1'); const f = h1 ? getComputedStyle(h1) : null;
    const body = getComputedStyle(document.body);
    return { scrollW: document.documentElement.scrollWidth, vw, over: over.slice(0, 8), overN: over.length, uneven: uneven.slice(0, 6), heights: heights.slice(0, 6),
      h1: f ? `${f.fontFamily.split(',')[0]} ${f.fontSize}/${f.lineHeight} ${f.fontWeight} ls ${f.letterSpacing}` : '-', body: body.fontFamily.split(',')[0] + ' ' + body.fontSize,
      fontsOk: document.fonts.check('16px "Pretendard Variable"'), docH: document.documentElement.scrollHeight };
  });
}
for (const L of LANGS) {
  for (const path of [L.base, L.base + 'pro/']) for (const w of (path === L.base ? W : [1440, 390])) for (const dark of [false]) {
    const ctx = await ctxFor(L, w, dark); const page = await ctx.newPage();
    const tag = `${L.k}${path === L.base ? '' : '-pro'}-${w}${dark ? '-dark' : ''}`;
    try {
      await page.goto(SITE + path, { waitUntil: 'load', timeout: 60000 });
      await page.waitForTimeout(4000);
      await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0); });
      await page.waitForTimeout(1500);
      const m = await measure(page);
      console.log(`■ ${tag} 문서 ${m.scrollW}/${m.vw}px 높이 ${m.docH} · 넘침 ${m.overN} ${m.over.join(' ; ')}`);
      console.log(`  글꼴 h1 ${m.h1} · 본문 ${m.body} · Pretendard ${m.fontsOk}`);
      if (m.uneven.length) console.log(`  같은 줄 버튼 폭 다름: ${m.uneven.join(' ;; ')}`);
      if (m.heights.length) console.log(`  같은 줄 버튼 높이 다름: ${m.heights.join(' ;; ')}`);
      const f1 = `${OUT}/${tag}-first.jpg`; await page.screenshot({ path: f1, type: 'jpeg', quality: 85 }); emit(f1);
      const f2 = `${OUT}/${tag}-full.jpg`; await page.screenshot({ path: f2, type: 'jpeg', quality: 70, fullPage: true }); emit(f2);
      if (path !== L.base) { await page.waitForTimeout(6000); const af = `${OUT}/${tag}-auto.jpg`; await page.screenshot({ path: af, type: 'jpeg', quality: 85 }); emit(af); }
      else if (w === 1440 || w === 390) {
        const btn = page.locator('[data-buy]:visible').first();
        if (await btn.count()) {
          await btn.scrollIntoViewIfNeeded(); await page.waitForSelector('html[data-price-ready]', { timeout: 20000 }).catch(() => {});
          const pre = `${OUT}/${tag}-buy0.jpg`; await page.screenshot({ path: pre, type: 'jpeg', quality: 85 }); emit(pre);
          const t = Date.now(); await btn.click();
          const el = await page.waitForSelector('iframe[name="paddle_frame"], iframe.paddle-frame', { timeout: 30000 }).catch(() => null);
          let txt = '';
          if (el) { const fr = await el.contentFrame(); for (let i = 0; i < 40; i++) { txt = await fr.locator('body').innerText().catch(() => ''); if (/[₩$¥]\s?[0-9]|[0-9]\s?(円|원)/.test(txt)) break; await page.waitForTimeout(500); } }
          console.log(`  결제창 ${el ? 'O' : 'X'} ${Date.now() - t}ms · ${txt.replace(/\s+/g, ' ').slice(0, 220)}`);
          await page.waitForTimeout(1500);
          const pf = `${OUT}/${tag}-buy1.jpg`; await page.screenshot({ path: pf, type: 'jpeg', quality: 85 }); emit(pf);
        } else console.log('  구입 버튼 없음');
      }
    } catch (e) { console.log(`✗ ${tag}: ${String(e).slice(0, 200)}`); }
    await ctx.close();
  }
}
await browser.close();
