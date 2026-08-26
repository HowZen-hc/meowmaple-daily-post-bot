// 貓貓谷登入選擇器回歸測試 —— 2026-08-26 網站改版:全站 header 加入隱藏的註冊
// modal,其欄位在原始 HTML 中排在真正的登入表單之前。本機 HTTP 伺服器重現這個
// 結構,驗證三件事:
//   1) 帳密填進真欄位(而非隱藏的 #modal-username)、按到的是表單內的 submit
//   2) 登入判定不被「每頁都在的隱藏密碼欄」誤判成未登入
//   3) 推文頁 HTTP 錯誤仍會拋錯,不會退化成「今日已推文」的假成功
//   4) 兩個導頁點都真的走 safeGoto —— 首次連線失敗會自動重試而非整輪失敗
// 背景: docs/features/daily-post/requests/2026-08-26-meow-login-selector-modal.md
const http = require('http');
const assert = require('assert/strict');
const querystring = require('querystring');
const { chromium } = require('playwright');
const { CONFIG, checkMeowMaple } = require('../daily-post.js');

const USERNAME = 'meowtester01';
const PASSWORD = 'Pw!meow2026#x';

// 隱藏的註冊 modal —— 刻意排在登入表單「之前」,重現真站的 DOM 順序。
// Discord 按鈕也刻意排在 submit 之前,確保按鈕選擇器不是靠「第一顆」矇到的
const HIDDEN_MODAL = `
  <div id="modal-register" style="display:none">
    <form id="modal-register-form">
      <input type="text" name="username" id="modal-username" placeholder="5-16個英數字元">
      <input type="password" name="password" id="modal-password" placeholder="5-16個英數字元">
    </form>
  </div>`;

const SIGNIN_HTML = `<html><head><title>登入</title></head><body>${HIDDEN_MODAL}
  <form action="signin.php" method="post">
    <input type="text" name="username" id="username" placeholder="請輸入遊戲帳號">
    <input type="password" name="password" id="password" placeholder="請輸入遊戲密碼">
    <button type="button">使用 Discord 快速登入</button>
    <button type="submit">登入官網</button>
  </form></body></html>`;

// 改版到連登入表單都不見了 —— 只留隱藏 modal
const SIGNIN_NO_FORM_HTML = `<html><head><title>登入</title></head><body>${HIDDEN_MODAL}
  <p>網站維護中</p></body></html>`;

// 推文頁:同樣帶著隱藏的 #modal-password(真站每頁都有),外加「今日可提交」徽章
const REVIEW_HTML = `<html><head><title>推文</title></head><body>${HIDDEN_MODAL}
  <div class="daily-status"><span class="status-available">今日可提交</span></div>
  </body></html>`;

let mode = 'ok';
let submitted = null;
// 分別計數兩個導頁點的 GET 次數,用來證明重試真的發生在「貓貓谷」這兩個呼叫點,
// 而不是只靠 test/safe-goto.test.js 對共用 helper 的覆蓋
let signinGets = 0;
let reviewGets = 0;
// Chromium 對連線重置的 GET 自己會重試一次,所以「伺服器被打幾次」無法證明是誰重試的。
// safeGoto 重試時會印出帶呼叫點 label 的日誌,那才是可靠訊號 —— 攔下來供斷言。
const logLines = [];
const origLog = console.log;
console.log = (...a) => {
  logLines.push(a.join(' '));
  origLog(...a);
};
// 「safeGoto 已針對這個呼叫點重試過」—— 伺服器用它當恢復條件,測試用它當斷言。
// 不能用「被打了幾次」當條件:Chromium 對連線重置的 GET 自己也會重試,次數是
// 瀏覽器實作細節,寫死就變成隨版本翻臉的假測試(codex review 2026-08-26 P2)
const sawSafeGotoRetry = (label) =>
  logLines.some((l) => l.includes(`[safeGoto] ${label}: 換頁失敗`));

const server = http.createServer((req, res) => {
  const html = (body, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=UTF-8' });
    res.end(body);
  };
  if (req.url.startsWith('/signin.php')) {
    if (req.method === 'GET') {
      signinGets++;
      // 一直中斷,直到 safeGoto 真的重試過為止 —— 與瀏覽器內部重試幾次無關
      if (
        mode === 'signin-abort-until-retry' &&
        !sawSafeGotoRetry('貓貓谷登入頁')
      ) {
        return req.socket.destroy();
      }
    }
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        submitted = querystring.parse(raw);
        res.writeHead(302, { Location: '/post_review.php' });
        res.end();
      });
      return;
    }
    return html(mode === 'no-form' ? SIGNIN_NO_FORM_HTML : SIGNIN_HTML);
  }
  if (req.url.startsWith('/post_review.php')) {
    reviewGets++;
    // 登入 POST 後的 302 導向本身會先 GET 一次推文頁(第 1 次,必須成功),
    // safeGoto 從第 2 次開始;之後一直中斷,直到 safeGoto 重試過
    if (
      mode === 'review-abort-until-retry' &&
      reviewGets >= 2 &&
      !sawSafeGotoRetry('貓貓谷推文頁')
    ) {
      return req.socket.destroy();
    }
    // HTTP 錯誤頁刻意「不含」任何狀態徽章 —— 正是會被誤判成「已推文」的形狀
    if (mode === 'review-500') return html('<html><body>500</body></html>', 500);
    return html(REVIEW_HTML);
  }
  html('<html><body>not found</body></html>', 404);
});

async function scenario(name, fn) {
  try {
    await fn();
    console.log(`${name}: PASS`);
    return 0;
  } catch (e) {
    console.log(`${name}: FAIL — ${String((e && e.message) || e).split('\n')[0]}`);
    return 1;
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  CONFIG.meow.baseUrl = `http://127.0.0.1:${server.address().port}`;
  CONFIG.meow.username = USERNAME;
  CONFIG.meow.password = PASSWORD;

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  let failed = 0;

  // 情境1:隱藏 modal 排在登入表單之前 → 仍要填進真欄位並成功登入
  failed += await scenario(
    '情境1(帳密填進真欄位、隱藏 modal 不干擾登入判定)',
    async () => {
      mode = 'ok';
      submitted = null;
      signinGets = 0;
      reviewGets = 0;
      const session = await checkMeowMaple(context);
      // 伺服器收到的是真欄位的值 —— 若填進 #modal-username 會直接卡住不會送出
      assert.equal(submitted && submitted.username, USERNAME);
      assert.equal(submitted && submitted.password, PASSWORD);
      // 推文頁帶著隱藏的 #modal-password,仍須判定為「已登入且今日可推文」
      assert.ok(session && session.page, '應回傳可提交的 session');
      await session.page.close();
    },
  );

  // 情境2:推文頁回 500 → 必須拋錯,不得退化成「今日已推文」的假成功
  failed += await scenario('情境2(推文頁 HTTP 500 仍拋錯,不謊報已推文)', async () => {
    mode = 'review-500';
    let err = null;
    let session;
    try {
      session = await checkMeowMaple(context);
    } catch (e) {
      err = e;
    }
    assert.ok(err, '應拋錯而非回傳結果');
    assert.match(err.message, /HTTP 500/);
    assert.ok(!/已推文|已提交/.test(err.message), '錯誤訊息不得表示已推文');
    assert.equal(session, undefined);
  });

  // 情境3:登入表單消失(改版) → 錯誤訊息要指向改版,不能誤導成帳密錯誤
  failed += await scenario('情境3(找不到登入表單時錯誤訊息指向改版)', async () => {
    mode = 'no-form';
    let err = null;
    try {
      await checkMeowMaple(context);
    } catch (e) {
      err = e;
    }
    assert.ok(err, '應拋錯');
    assert.match(err.message, /找不到登入表單/);
    assert.match(err.message, /改版/);
    assert.ok(!/帳號或密碼錯誤/.test(err.message), '不得誤導為帳密錯誤');
  });

  // 情境4:登入頁連線中斷 → safeGoto(而非瀏覽器)自動重試,整輪不失敗
  failed += await scenario('情境4(登入頁走 safeGoto,導航失敗會重試)', async () => {
    mode = 'signin-abort-until-retry';
    signinGets = 0;
    reviewGets = 0;
    logLines.length = 0;
    const session = await checkMeowMaple(context);
    assert.ok(session && session.page, '重試後應照常取得 session');
    // 帶 label 的重試日誌只有 safeGoto 會印 —— 改回裸 page.goto 就不會出現
    assert.ok(
      sawSafeGotoRetry('貓貓谷登入頁'),
      '應出現貓貓谷登入頁的 safeGoto 重試日誌',
    );
    await session.page.close();
  });

  // 情境5:推文頁連線中斷 → 同樣由 safeGoto 重試
  failed += await scenario('情境5(推文頁走 safeGoto,導航失敗會重試)', async () => {
    mode = 'review-abort-until-retry';
    signinGets = 0;
    reviewGets = 0;
    logLines.length = 0;
    const session = await checkMeowMaple(context);
    assert.ok(session && session.page, '重試後應照常取得 session');
    assert.ok(
      sawSafeGotoRetry('貓貓谷推文頁'),
      '應出現貓貓谷推文頁的 safeGoto 重試日誌',
    );
    await session.page.close();
  });

  await context.close();
  await browser.close();
  server.close();
  console.log(failed === 0 ? '\n✅ 全部通過' : `\n❌ ${failed} 個情境失敗`);
  process.exit(failed === 0 ? 0 : 1);
})();
