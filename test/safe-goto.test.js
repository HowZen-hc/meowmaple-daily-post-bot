// safeGoto 端對端驗證:本機 HTTP 伺服器模擬 168 論壇的三種狀況
// 1) 第一次回守門頁(1 秒後自動 reload)、第二次回真頁面 → 應自動放行
// 2) 第一次直接斷線(導航錯誤)、第二次回真頁面 → 應自動重試成功
// 3) 每次都斷線 → 應重試 3 次後拋錯,錯誤訊息含 label
const http = require('http');
const { chromium } = require('playwright');
const { safeGoto } = require('../daily-post.js');

const GATE_HTML =
  '<html><head><title></title></head><body bgcolor="#FFFFFF">' +
  '<script language="JavaScript">function reload() {\tdocument.location.reload();}' +
  'setTimeout("reload()", 1001);</script></body></html>';
const REAL_HTML =
  '<html><head><title>thread</title></head><body>' +
  '<input name="formhash" value="abc123" />' +
  '<div id="real-content">真頁面內容</div></body></html>';

let mode = 'gate';
let hits = 0;

const server = http.createServer((req, res) => {
  hits++;
  if (mode === 'gate') {
    if (hits === 1) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(GATE_HTML);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(REAL_HTML);
    }
  } else if (mode === 'abort-once') {
    if (hits === 1) {
      req.socket.destroy(); // 模擬連線被中斷 → 導航錯誤
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(REAL_HTML);
    }
  } else if (mode === 'abort-always') {
    req.socket.destroy();
  }
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/thread-1-1-1.html`;
  const browser = await chromium.launch({ headless: true });
  let failed = 0;

  // --- 情境 1:守門頁 → 自動放行 ---
  mode = 'gate';
  hits = 0;
  {
    const page = await browser.newPage();
    const t0 = Date.now();
    await safeGoto(page, url, '[測試] 守門頁情境');
    const content = await page.content();
    const ok = content.includes('real-content') && hits >= 2;
    console.log(
      `情境1(守門頁自動放行): ${ok ? 'PASS' : 'FAIL'} — hits=${hits}, ${Date.now() - t0}ms`,
    );
    if (!ok) failed++;
    await page.close();
  }

  // --- 情境 2:第一次斷線 → 重試成功 ---
  mode = 'abort-once';
  hits = 0;
  {
    const page = await browser.newPage();
    const t0 = Date.now();
    await safeGoto(page, url, '[測試] 斷線重試情境');
    const content = await page.content();
    const ok = content.includes('real-content') && hits === 2;
    console.log(
      `情境2(導航錯誤自動重試): ${ok ? 'PASS' : 'FAIL'} — hits=${hits}, ${Date.now() - t0}ms`,
    );
    if (!ok) failed++;
    await page.close();
  }

  // --- 情境 3:永遠斷線 → 重試耗盡後拋錯,訊息含 label ---
  mode = 'abort-always';
  hits = 0;
  {
    const page = await browser.newPage();
    let err = null;
    try {
      await safeGoto(page, url, '[測試] 永久失敗情境');
    } catch (e) {
      err = e;
    }
    const ok =
      err &&
      err.message.includes('[測試] 永久失敗情境') &&
      err.message.includes('已重試 3 次') &&
      err.message.includes(url) && // 錯誤訊息必須帶網址(AC:通知可辨識失敗網址)
      err.cause && // 原始錯誤保留在 cause
      hits === 4; // 首次 + 3 次重試 = 4 次嘗試
    console.log(
      `情境3(重試耗盡拋錯含label): ${ok ? 'PASS' : 'FAIL'} — hits=${hits}, err=${err ? err.message.split('\n')[0] : '(未拋錯)'}`,
    );
    if (!ok) failed++;
    await page.close();
  }

  await browser.close();
  server.close();
  console.log(failed === 0 ? '\n✅ 全部通過' : `\n❌ ${failed} 個情境失敗`);
  process.exit(failed === 0 ? 0 : 1);
})();
