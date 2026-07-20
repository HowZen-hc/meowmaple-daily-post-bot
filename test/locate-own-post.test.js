// locateOwnPost 回歸測試:重現 7/20 的「finalUrl 頁碼過期」情境
// 情境1: findpost 301 → 正確頁(含 #post_X)→ 第一個候選就找到
// 情境2: 第一個候選是過期頁(無 #post_X),第二個候選 findpost 找到 → 重試機制
// 情境3: 所有候選都找不到 → 拋錯(且印過診斷)
const http = require('http');
const { chromium } = require('playwright');
const { locateOwnPost } = require('../daily-post.js');

const PID = 31365667;
const STALE_PAGE =
  '<html><body>' +
  ['31364891', '31364895', '31365045']
    .map((p) => `<div id="post_${p}">old post ${p}</div>`)
    .join('') +
  '</body></html>';
const GOOD_PAGE =
  `<html><body><div id="post_${PID}">` +
  '<a href="space-uid-9999.html">tester</a>' +
  '<td id="postmessage_1">07/20 貓貓谷推廣領獎勵</td>' +
  '</div></body></html>';

const server = http.createServer((req, res) => {
  if (req.url.includes('goto=findpost')) {
    res.writeHead(301, { Location: `/thread-good.html#pid${PID}` });
    res.end();
  } else if (req.url.startsWith('/thread-good.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(GOOD_PAGE);
  } else {
    // 其他一律回過期頁(模擬 finalUrl 帶錯 page 落到舊頁)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(STALE_PAGE);
  }
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const findpostUrl = `${base}/forum.php?mod=redirect&goto=findpost&ptid=1&pid=${PID}`;
  const staleUrl = `${base}/forum.php?mod=viewthread&tid=1&pid=${PID}&page=23321`;
  const browser = await chromium.launch({ headless: true });
  let failed = 0;

  // 情境 1:findpost 優先 → 一次到位
  {
    const page = await browser.newPage();
    const t0 = Date.now();
    const loc = await locateOwnPost(page, PID, [findpostUrl, staleUrl]);
    const ok = (await loc.count()) === 1 && Date.now() - t0 < 10000;
    console.log(`情境1(findpost 一次到位): ${ok ? 'PASS' : 'FAIL'} — ${Date.now() - t0}ms`);
    if (!ok) failed++;
    await page.close();
  }

  // 情境 2:第一個候選是過期頁 → 換 findpost 找到(重試機制)
  {
    const page = await browser.newPage();
    const loc = await locateOwnPost(page, PID, [staleUrl, findpostUrl]);
    const ok = (await loc.count()) === 1 && page.url().includes('thread-good');
    console.log(`情境2(過期頁後重試 findpost): ${ok ? 'PASS' : 'FAIL'} — 落地=${page.url()}`);
    if (!ok) failed++;
    await page.close();
  }

  // 情境 3:全部候選都是過期頁 → 拋錯
  {
    const page = await browser.newPage();
    let err = null;
    try {
      await locateOwnPost(page, PID, [staleUrl, staleUrl]);
    } catch (e) {
      err = e;
    }
    const ok = err && /waitFor|Timeout/i.test(err.message);
    console.log(`情境3(全數落空拋錯): ${ok ? 'PASS' : 'FAIL'} — err=${err ? err.message.split('\n')[0] : '(未拋錯)'}`);
    if (!ok) failed++;
    await page.close();
  }

  await browser.close();
  server.close();
  console.log(failed === 0 ? '\n✅ 全部通過' : `\n❌ ${failed} 個情境失敗`);
  process.exit(failed === 0 ? 0 : 1);
})();
