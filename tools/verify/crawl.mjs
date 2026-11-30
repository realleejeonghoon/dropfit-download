// 2.0 대외 요소 교차검증 1차(2026-12-01): 공개 사이트·안내 페이지·appcast·채널 글을 실제 브라우저로 읽어 글만 저장한다.
// 읽기만 한다. 로그인·입력·클릭(결제)은 하지 않는다. 방문 집계(script.google.com)는 막아 KPI에 섞이지 않게 한다.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = process.env.OUT || 'out';
fs.mkdirSync(`${OUT}/raw`, { recursive: true });
fs.mkdirSync(`${OUT}/text`, { recursive: true });
const idx = [];
const safe = (u) => u.replace(/^https?:\/\//, '').replace(/[^A-Za-z0-9가-힣._-]+/g, '_').slice(0, 150);

// 1) 사이트 주소: sitemap + 저장소에 있는 html 경로 목록(SITE_PATHS 파일) + 고정 주소
const urls = new Set();
const sm = await fetch('https://dropfit.kr/sitemap.xml?v=' + Date.now()).then(r => r.text()).catch(() => '');
for (const m of sm.matchAll(/<loc>([^<]+)<\/loc>/g)) urls.add(m[1].trim());
if (process.env.SITE_PATHS && fs.existsSync(process.env.SITE_PATHS)) {
  for (const p of fs.readFileSync(process.env.SITE_PATHS, 'utf8').split('\n').filter(Boolean)) urls.add('https://dropfit.kr/' + p.replace(/index\.html$/, ''));
}
for (const u of ['https://dropfit.kr/llms.txt', 'https://dropfit.kr/robots.txt', 'https://dropfit.kr/pro?from=app', 'https://dropfit.kr/en/pro?from=app', 'https://dropfit.kr/ja/pro?from=app',
  'https://realleejeonghoon.github.io/dropfit-download/', 'https://realleejeonghoon.github.io/dropfit-download/appcast.xml', 'https://realleejeonghoon.github.io/dropfit-download/appcast-now.xml',
  'https://realleejeonghoon.github.io/dropfit-download/privacy.html', 'https://raw.githubusercontent.com/realleejeonghoon/dropfit-download/main/README.md']) urls.add(u);
const siteUrls = [...urls];

// 2) 채널 글(공유 폴더 게시기록·채널 수정 목록에 있는 공개 주소)
const channels = (process.env.CHANNELS || '').split('\n').map(s => s.trim()).filter(Boolean);

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
async function grab(u, kind, locale) {
  const ctx = await browser.newContext({ locale: locale || 'ko-KR', viewport: { width: 1440, height: 900 }, userAgent: undefined });
  await ctx.route(/script\.google\.com/, r => r.abort());
  const page = await ctx.newPage();
  const row = { kind, url: u, status: '', final: '', bytes: 0, file: safe(u) };
  try {
    const resp = await page.goto(u, { waitUntil: 'load', timeout: 45000 });
    row.status = resp ? resp.status() : 'none';
    await page.waitForTimeout(kind === 'site' ? 2500 : 4000);
    row.final = page.url();
    const ct = resp ? (resp.headers()['content-type'] || '') : '';
    let text;
    if (/xml|plain|markdown/.test(ct) || /\.(xml|txt|md)$/.test(u)) { text = await resp.text(); fs.writeFileSync(`${OUT}/raw/${row.file}`, text); }
    else {
      fs.writeFileSync(`${OUT}/raw/${row.file}.html`, await page.content());
      text = await page.evaluate(() => document.body ? document.body.innerText : '');
      // 숨은 글(메타 설명·OG·구조화 데이터)도 함께
      const meta = await page.evaluate(() => [...document.querySelectorAll('title, meta[name="description"], meta[property^="og:"], meta[name^="twitter:"], script[type="application/ld+json"]')].map(e => e.tagName === 'META' ? (e.getAttribute('name') || e.getAttribute('property')) + ': ' + e.getAttribute('content') : e.tagName + ': ' + e.textContent.trim()).join('\n'));
      text = text + '\n\n=== 메타 ===\n' + meta;
    }
    row.bytes = text.length;
    fs.writeFileSync(`${OUT}/text/${row.file}.txt`, `URL ${u}\nFINAL ${row.final}\nSTATUS ${row.status}\n\n` + text);
  } catch (e) { row.status = 'ERR ' + String(e.message || e).split('\n')[0].slice(0, 120); }
  idx.push(row);
  console.log(`${kind}\t${row.status}\t${row.bytes}\t${u}`);
  await ctx.close();
}
for (const u of siteUrls) await grab(u, 'site', u.includes('/en/') ? 'en-US' : u.includes('/ja/') ? 'ja-JP' : 'ko-KR');
for (const u of channels) await grab(u, 'channel');
await browser.close();
fs.writeFileSync(`${OUT}/index.tsv`, 'kind\tstatus\tbytes\turl\tfinal\tfile\n' + idx.map(r => [r.kind, r.status, r.bytes, r.url, r.final, r.file].join('\t')).join('\n') + '\n');
