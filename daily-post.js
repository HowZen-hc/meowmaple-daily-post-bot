require('dotenv').config();
const path = require('path');
const fs = require('fs');

// 讀取設定精靈產生的 secrets.json（JSON 能安全容納任何特殊字元的密碼，
// 不像 .env 對 " 和 \ 有跳脫限制）。存在時覆蓋到 process.env。
// SECRETS_FILE 可指定別的檔案：setup.js 驗證「候選帳密」時用，
// 驗證通過前不動原本可用的 secrets.json。
(function loadSecrets() {
  try {
    const p = process.env.SECRETS_FILE || path.join(__dirname, 'secrets.json');
    if (fs.existsSync(p)) {
      const s = JSON.parse(fs.readFileSync(p, 'utf8'));
      for (const k of Object.keys(s)) {
        if (s[k] != null && s[k] !== '') process.env[k] = String(s[k]);
      }
    }
  } catch (e) {
    console.error('讀取 secrets.json 失敗:', e.message);
  }
})();

const { chromium } = require('playwright');
const notify = require('./notify');

// ====== 設定區 ======
const CONFIG = {
  // 168 論壇
  forum: {
    baseUrl: 'http://www.168gamesf.com',
    username: process.env.FORUM_USERNAME || '',
    password: process.env.FORUM_PASSWORD || '',
    threadUrl: 'http://www.168gamesf.com/thread-1029993-1-1.html',
    tid: '1029993',
    fid: '32',
  },
  // 貓貓谷
  meow: {
    baseUrl: 'https://meowms.net',
    username: process.env.MEOW_USERNAME || '',
    password: process.env.MEOW_PASSWORD || '',
  },
  // 使用者遊戲 ID（不是機密，用來在通知中識別是誰）
  gameId: process.env.GAME_ID || '',
  // 截圖存放路徑
  screenshotDir: path.join(__dirname, 'screenshots'),
  // 是否 headless
  headless: process.env.HEADLESS !== 'false',
  // debug 模式：不送出，暫停讓你檢查
  dryRun: process.env.DRY_RUN === 'true',
};

function getPromotionText() {
  const now = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }),
  );
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}/${dd} 貓貓谷推廣領獎勵`;
}

function getReplyText() {
  // 168 論壇回覆內容 - Discuz 不支援 4-byte emoji
  const text = getPromotionText();
  return `${text}\n${text}\n${text}`;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ====== 換頁保險絲(需求單 2026-07-18-safe-goto-retry)======
// 168 論壇前面有一層防 CC 守門頁:無 cookie 的第一次請求只回 ~611B 空白頁,
// 內含 setTimeout("reload()", 1001) 一秒後自動重新整理,第二次才給真頁面。
// 守門頁的自動 reload 與腳本下一個 goto 撞車時,導航會被作廢(net::ERR_ABORTED)。
const GOTO_RETRIES = 3; // 首次失敗後最多再重試 3 次(總共最多嘗試 4 次)
const GOTO_RETRY_DELAY_MS = 5000;
const GOTO_TIMEOUT_MS = 30000;
const GATE_HTML_MAX_LEN = 2000; // 守門頁實測 611B,真頁面 >100KB,2000 是安全分界
const GATE_POLL_ATTEMPTS = 6; // 守門頁約 1 秒後自動 reload,輪詢最多等 6×1.5=9 秒
const GATE_POLL_INTERVAL_MS = 1500;
const GATE_LOADSTATE_TIMEOUT_MS = 10000; // 放行後等真頁面 DCL 的上限
// 貓貓谷登入表單。全站 header 另有一組隱藏的註冊 modal,欄位排在登入表單之前,
// 所以填帳密一律限縮在這個表單內,不能用 input[type=text].first()
const MEOW_SIGNIN_FORM = 'form[action*="signin"]';

// 判斷目前頁面是否為守門頁:內容極短且帶自動 reload 腳本。
// 特徵同時涵蓋 document.location.reload 與 setTimeout("reload()") 兩種寫法,
// 守門頁改版時才不會漏判。reload 進行中 evaluate 會丟「execution context
// destroyed」→ 視為尚未放行,交給輪詢再確認
async function isGatePage(page) {
  try {
    return await page.evaluate((maxLen) => {
      const html = document.documentElement
        ? document.documentElement.outerHTML
        : '';
      return (
        html.length < maxLen &&
        (/location\.reload/.test(html) || /setTimeout\([^)]*reload/i.test(html))
      );
    }, GATE_HTML_MAX_LEN);
  } catch (e) {
    // 只有「reload 進行中」類的錯誤才視為尚未放行;其他錯誤(頁面關閉、
    // 崩潰等)直接往外丟,讓 safeGoto 立刻重試,不要空等 9 秒還誤報守門逾時
    if (/destroyed|navigat/i.test(String(e && e.message))) return true;
    throw e;
  }
}

// goto 失敗(ERR_ABORTED 等)自動重試;成功但載到守門頁則等它自動刷新成真頁面。
// 回傳最終導航的 Response,讓呼叫端能驗 HTTP 狀態;守門頁放行後回傳 null。
// label 會出現在 log 與最終錯誤訊息裡,讓失敗通知仍能辨識是哪一步。
// maxRetries 可調低:呼叫端自己有重試迴圈時(如 locateOwnPost 的多候選網址),
// 兩層重試相乘會把最壞耗時放大到撞上排程的 15 分鐘上限,外層有重試就把內層調小
async function safeGoto(page, url, label, maxRetries = GOTO_RETRIES) {
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: GOTO_TIMEOUT_MS,
      });
      if (!(await isGatePage(page))) return resp;
      console.log(`[safeGoto] ${label}: 遇到防 CC 守門頁，等待自動放行...`);
      let released = false;
      for (let i = 0; i < GATE_POLL_ATTEMPTS; i++) {
        await sleep(GATE_POLL_INTERVAL_MS);
        if (!(await isGatePage(page))) {
          released = true;
          break;
        }
      }
      if (!released) throw new Error(`防 CC 守門頁逾時未放行: ${url}`);
      // 確保 reload 後的真頁面至少到 domcontentloaded,後續抓 DOM 才不會抓到
      // 半張頁;逾時就拋錯讓外層重試,不能默默放行
      await page.waitForLoadState('domcontentloaded', {
        timeout: GATE_LOADSTATE_TIMEOUT_MS,
      });
      console.log(`[safeGoto] ${label}: 守門頁已放行`);
      // 守門頁自行 reload 後,原 response 已不對應眼前這張頁面,回傳它會讓呼叫端
      // 拿過期狀態碼做判斷。取不到可信的 response 就回 null,由呼叫端維持
      // 「取不到就不擋」的既有寬鬆語意
      return null;
    } catch (e) {
      lastErr = e;
      if (attempt < maxRetries) {
        console.log(
          `[safeGoto] ${label}: 換頁失敗（${String((e && e.message) || e).split('\n')[0]}），${GOTO_RETRY_DELAY_MS / 1000} 秒後重試 (${attempt + 1}/${maxRetries})...`,
        );
        await sleep(GOTO_RETRY_DELAY_MS);
      }
    }
  }
  // 保留原始錯誤(cause)供 stack 追蹤;訊息帶 label + 網址,失敗通知可直接辨識
  throw new Error(
    `${label} 換頁失敗（已重試 ${maxRetries} 次，網址: ${url}）：${String((lastErr && lastErr.message) || lastErr)}`,
    { cause: lastErr },
  );
}

// 依序嘗試使用系統已安裝的瀏覽器：Chrome → Edge → 內建 Chromium（開發用）
// 這樣使用者不必額外下載 170MB 的 Chromium
async function launchBrowser() {
  // 新版 Chrome 的 headless 其實會建一個「應該隱藏」的真實視窗，部分 Windows
  // 環境會漏出一個空白視窗（實測）。根治要等 Chrome 修；先把它擺到螢幕外，
  // 視覺上等同不存在。headless 的畫面渲染不依賴視窗位置，截圖不受影響。
  const args = ['--disable-blink-features=AutomationControlled'];
  args.push(
    CONFIG.headless
      ? '--window-position=-32000,-32000'
      : '--window-position=116,130',
  );
  const base = {
    headless: CONFIG.headless,
    args,
  };
  const attempts = [
    { channel: 'chrome', label: 'Chrome' },
    { channel: 'msedge', label: 'Edge' },
    { channel: null, label: '內建 Chromium' },
  ];
  for (const a of attempts) {
    try {
      const opts = a.channel ? { ...base, channel: a.channel } : base;
      const browser = await chromium.launch(opts);
      console.log(`[browser] 使用 ${a.label}`);
      return browser;
    } catch (e) {
      console.log(`[browser] ${a.label} 無法啟動，改試下一個...`);
    }
  }
  throw new Error('找不到可用的瀏覽器（Chrome / Edge / Chromium 都無法啟動）');
}

// 登入 168 論壇（只登入，不留言）。正式流程與「檢查帳密」都用這個；
// 登入失敗就丟錯，不再默默繼續（未登入狀態跑到後面只會炸得更難懂）。
async function loginTo168Forum(page) {
  // 1. 前往論壇首頁觸發 cookie
  console.log('[168] 前往論壇首頁...');
  await safeGoto(page, CONFIG.forum.baseUrl, '[168] 首頁');
  console.log('[168] 首頁已載入');
  await sleep(1000);

  // 2. 登入 - 用 Playwright request API 直接 POST（不受頁面跳轉影響）
  console.log('[168] 送出登入請求...');
  const loginResponse = await page.request.post(
    `${CONFIG.forum.baseUrl}/member.php?mod=logging&action=login&loginsubmit=yes&infloat=yes&lssubmit=yes&inajax=1`,
    {
      form: {
        username: CONFIG.forum.username,
        password: CONFIG.forum.password,
        quickforward: 'yes',
        handlekey: 'ls',
      },
    },
  );
  const loginText = await loginResponse.text();
  console.log(`[168] 登入結果: status=${loginResponse.status()}`);
  // Discuz 登入成功有兩種回應：呼叫 succeedhandle_ls(...)，或（quickforward 時）
  // 回 window.location.href='...' 跳轉指令 —— 兩種都算成功（Windows 實測踩到後者）。
  // 失敗回應則呼叫 errorhandle_ls(...)，就算同時帶跳轉也要視為失敗。
  // 用「確切的呼叫形狀」比對，維護頁/防火牆頁湊巧含相關字樣才不會被誤判。
  const failed = /errorhandle_\w+\s*\(/.test(loginText);
  const loginOk =
    loginResponse.ok() &&
    !failed &&
    (/succeedhandle_\w+\s*\(/.test(loginText) ||
      /location\.href\s*=/.test(loginText));
  if (!loginOk) {
    console.log('[168] 登入回應:', loginText.substring(0, 200));
    // Discuz 的回應會帶原因（例：登錄失敗，您還可以嘗試 4 次 → 錯 5 次會被暫時鎖定），
    // 直接轉告使用者，比籠統的「可能錯誤」有用。原因在 errorhandle_ls('...') 的
    // 參數裡；CDATA 後面接的是 <script>，不能從那裡撈
    const m =
      loginText.match(/errorhandle_\w+\s*\(\s*'((?:\\'|[^'])*)'/) ||
      loginText.match(/errorhandle_\w+\s*\(\s*"((?:\\"|[^"])*)"/);
    const siteMsg = m && m[1].trim() ? `：${m[1].trim()}` : '（帳號或密碼可能錯誤）';
    throw new Error('168 論壇登入失敗' + siteMsg);
  }
  // 回應形狀對還不夠 —— 真的載一頁確認 cookie 是登入狀態，異常跳轉頁
  // 才不會被當成登入成功、之後每天默默用未登入身分發文失敗
  await safeGoto(page, `${CONFIG.forum.baseUrl}/forum.php`, '[168] 登入驗證頁');
  const authedHtml = await page.content();
  if (!authedHtml.includes('action=logout')) {
    throw new Error('168 論壇登入失敗（登入回應正常但 session 未生效，請檢查帳號密碼）');
  }
  console.log('[168] 登入成功（session 已確認）');
}

// 依序嘗試候選網址,直到某一頁上真的出現 #post_{pid} 為止;每次落空都印出
// 實際落地網址與該頁留言 pid(診斷用),最後一個候選仍落空才拋錯
const POST_LOCATE_TIMEOUT_MS = 15000;
const POST_LOCATE_RETRY_DELAY_MS = 5000;
async function locateOwnPost(page, pid, candidateUrls) {
  if (!candidateUrls || !candidateUrls.length) {
    throw new Error('locateOwnPost: 沒有候選網址');
  }
  const locator = page.locator(`#post_${pid}`);
  for (let i = 0; i < candidateUrls.length; i++) {
    try {
      // safeGoto 也要包進來:某個候選網址連導航都失敗時,應該換下一個候選,
      // 而不是直接放棄。maxRetries=0:這裡的多候選迴圈本身就是重試機制,
      // 內層不再各自重試,避免最壞耗時撞上排程 15 分鐘上限
      await safeGoto(page, candidateUrls[i], '[168] 截圖頁', 0);
      await locator.waitFor({
        state: 'visible',
        timeout: POST_LOCATE_TIMEOUT_MS,
      });
      return locator;
    } catch (e) {
      const landed = page.url();
      const pidsOnPage = await page
        .evaluate(() =>
          [...document.querySelectorAll('div[id^="post_"]')]
            .map((d) => d.id)
            .filter((id) => /^post_\d+$/.test(id)),
        )
        .catch(() => []);
      console.log(
        `[168] ⚠️ 找不到 #post_${pid}（第 ${i + 1}/${candidateUrls.length} 次），實際落地: ${landed}`,
      );
      console.log(`[168] ⚠️ 本頁留言: ${pidsOnPage.join(', ') || '(無)'}`);
      if (i === candidateUrls.length - 1) throw e;
      console.log(
        `[168] ${POST_LOCATE_RETRY_DELAY_MS / 1000} 秒後換下一個網址重試...`,
      );
      await sleep(POST_LOCATE_RETRY_DELAY_MS);
    }
  }
}

// ====== Step 2: 登入 168 論壇並回覆 ======
async function postTo168Forum(context) {
  console.log('[168] 開始登入論壇...');
  const page = await context.newPage();
  await loginTo168Forum(page);
  await sleep(2000);

  // 3. 前往文章頁面
  console.log('[168] 前往文章頁面...');
  await safeGoto(page, CONFIG.forum.threadUrl, '[168] 文章頁');
  console.log('[168] 文章頁面已載入');
  await sleep(2000);

  // 4. 抓取 formhash
  const formhash = await page.$eval('input[name="formhash"]', (el) => el.value);
  console.log(`[168] formhash: ${formhash}`);

  // 5. 用 HTTP POST 直接回覆（比操作 DOM 更穩定）
  const replyText = getReplyText();
  console.log(`[168] 回覆內容: ${replyText.split('\n')[0]}...`);

  const replyUrl = `${CONFIG.forum.baseUrl}/forum.php?mod=post&action=reply&fid=${CONFIG.forum.fid}&tid=${CONFIG.forum.tid}&extra=page%3D1&replysubmit=yes&infloat=yes&handlekey=fastpost`;

  const response = await page.evaluate(
    async ({ url, formhash, message }) => {
      const formData = new FormData();
      formData.append('formhash', formhash);
      formData.append('message', message);
      formData.append('subject', '  ');
      formData.append('usesig', '');

      const res = await fetch(url, {
        method: 'POST',
        body: formData,
      });
      const text = await res.text();
      return { status: res.status, url: res.url, text };
    },
    { url: replyUrl, formhash, message: replyText },
  );
  console.log(`[168] 回覆結果: status=${response.status}, finalUrl=${response.url}`);

  // 5b. 從回應中解析剛貼那則的 pid（大家內容相同，只能靠 pid 認出自己）
  if (!fs.existsSync(CONFIG.screenshotDir)) {
    fs.mkdirSync(CONFIG.screenshotDir, { recursive: true });
  }
  if (process.env.DEBUG_REPLY === 'true') {
    fs.writeFileSync(
      path.join(CONFIG.screenshotDir, 'reply_response.html'),
      response.text || '',
    );
    console.log('[168] 已存回應到 screenshots/reply_response.html');
  }
  const pid =
    [
      (response.url.match(/[?&]pid=(\d+)/) || [])[1],
      (response.text.match(/[?&#]pid=?(\d+)/) || [])[1],
      (response.text.match(/post_(\d+)/) || [])[1],
    ].find(Boolean) || null;
  console.log(`[168] 解析到 pid: ${pid || '(失敗)'}`);

  // 6. 開新分頁，用 pid 精準跳到自己剛貼的那則（新分頁沒有待處理跳轉，不會撞車）
  await sleep(1000);
  const promotionLine = getPromotionText();
  const screenshotPath = path.join(CONFIG.screenshotDir, '168_reply.png');
  const viewPage = await context.newPage();

  let myPost;
  if (pid) {
    // 回覆回應的 finalUrl 帶的 page 是「回覆當下」算的頁碼,凌晨大量回覆湧入時
    // 會過期(7/20 實測:finalUrl 給 page=23321,實際貼文已在 23322,導致整頁
    // 都是別人較舊的留言、找不到自己而失敗)。findpost 是論壇在「載入當下」
    // 重新計算 pid 所在頁,才可靠 —— 優先用它,finalUrl 只當備援,最後隔 5 秒
    // 再給 findpost 一次機會,吸收論壇資料庫短暫的延遲。
    const findpostUrl = `${CONFIG.forum.baseUrl}/forum.php?mod=redirect&goto=findpost&ptid=${CONFIG.forum.tid}&pid=${pid}`;
    const finalUrl = /[?&]pid=\d+/.test(response.url || '') ? response.url : null;
    const candidates = finalUrl
      ? [findpostUrl, finalUrl, findpostUrl]
      : [findpostUrl, findpostUrl];
    console.log(`[168] 用 pid=${pid} 跳到自己的留言: ${findpostUrl}`);
    myPost = await locateOwnPost(viewPage, pid, candidates);

    // 驗證截到的確實是自己的留言（記錄作者 / uid / 內容）
    const info = await myPost.evaluate((el) => {
      const a = el.querySelector('a[href*="space-uid"]');
      const uidM = a ? a.getAttribute('href').match(/space-uid-(\d+)/) : null;
      const msg = el.querySelector('td[id^="postmessage_"], .t_f');
      return {
        author: a ? a.textContent.trim() : '(無)',
        uid: uidM ? uidM[1] : '(無)',
        msg: msg
          ? msg.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)
          : '(無)',
      };
    });
    console.log(
      `[168] 截圖目標 → pid=${pid} 作者=${info.author} uid=${info.uid} 內容=${info.msg}`,
    );
  } else {
    // 後備：抓不到 pid 時，退回「最後一頁 + 內容過濾 + 最後一則」（大家內容相同，可能不準）
    console.log('[168] ⚠️ 未抓到 pid，改用後備方式（最後一頁最後一則，可能不準）');
    await safeGoto(
      viewPage,
      `${CONFIG.forum.baseUrl}/forum.php?mod=viewthread&tid=${CONFIG.forum.tid}&page=99999`,
      '[168] 後備截圖頁',
    );
    myPost = viewPage
      .locator('div[id^="post_"]')
      .filter({ hasText: promotionLine })
      .last();
    await myPost.waitFor({ state: 'visible', timeout: 15000 });
  }

  // 7. 截圖
  await myPost.screenshot({ path: screenshotPath });
  console.log(`[168] 截圖已儲存: ${screenshotPath}`);

  await viewPage.close();
  await page.close();
  return screenshotPath;
}

// ====== Step 1: 登入貓貓谷，檢查今日是否已推文 ======
async function checkMeowMaple(context) {
  console.log('[meow] 登入貓貓谷，檢查今日推文狀態...');
  const page = await context.newPage();

  // 1. 登入。原本按下登入後固定等 3 秒就往下走 —— 網路慢/冷啟動時登入還沒完成
  //   就被當成「帳密錯誤」（Windows 實測第一次失敗、第二次成功）。改成等到真的
  //   跳轉離開登入頁（最多 15 秒），沒成功再自動重試一次。
  for (let attempt = 1; ; attempt++) {
    await safeGoto(page, `${CONFIG.meow.baseUrl}/signin.php`, '貓貓谷登入頁');
    await sleep(1000);

    // 2026-08-26 改版:全站 header 加了隱藏的註冊 modal,其 #modal-username 在原始
    // HTML 裡排在真正的 #username 之前,原本的 input[type=text].first() 會選到隱藏
    // 欄位而卡住。改為鎖定登入表單本身;不用 placeholder 文案當選擇器(改版易變)。
    // 背景: docs/features/daily-post/requests/2026-08-26-meow-login-selector-modal.md
    const signinForm = page.locator(MEOW_SIGNIN_FORM);
    if ((await signinForm.count()) === 0) {
      throw new Error('貓貓谷登入頁找不到登入表單（網站可能已改版，請回報）');
    }
    await signinForm
      .locator('input[name="username"]')
      .first()
      .fill(CONFIG.meow.username);
    await signinForm
      .locator('input[name="password"]')
      .first()
      .fill(CONFIG.meow.password);

    // 表單內只有「登入官網」是 submit(Discord 快速登入是 type=button)
    await signinForm.locator('button[type="submit"]').first().click();

    // 等待跳轉離開 signin（成功會導向站內頁）；逾時不丟錯，交給下面判定
    await page
      .waitForURL((u) => !/signin/.test(String(u)), { timeout: 15000 })
      .catch(() => {});

    // 只數「可見」的密碼欄:註冊 modal 的 #modal-password 每頁都在但永遠隱藏,
    // 拿它當證據會讓登入成功也被判成失敗
    const stillOnSignin =
      /signin/.test(page.url()) ||
      (await page.locator('input[type="password"]:visible').count()) > 0;
    if (!stillOnSignin) break;
    if (attempt >= 2) {
      throw new Error('貓貓谷登入失敗（可能帳號或密碼錯誤）');
    }
    console.log('[meow] 登入沒有完成（可能網路較慢），自動重試一次...');
  }

  // 2. 前往推文頁面
  console.log('[meow] 前往推文頁面...');
  const reviewResp = await safeGoto(
    page,
    `${CONFIG.meow.baseUrl}/post_review.php`,
    '貓貓谷推文頁',
  );
  // HTTP 錯誤頁也可能沒有 .status-available，會被誤判成「已推文」，先擋掉
  if (reviewResp && !reviewResp.ok()) {
    throw new Error(`貓貓谷推文頁載入異常 (HTTP ${reviewResp.status()})`);
  }
  await sleep(2000);

  // 2b. 確認真的登入成功，否則下面「找不到 .status-available」會被誤判成
  // 「今日已推文」而發出假成功通知。兩種登入失敗徵兆都擋：
  //   (1) 被導回 signin 網址；(2) 頁面上仍出現「可見的」密碼欄（被退回登入表單，
  //   網址沒變）—— 隱藏的註冊 modal 密碼欄不算,它每頁都在
  const bouncedToLogin =
    /signin/.test(page.url()) ||
    (await page.locator('input[type="password"]:visible').count()) > 0;
  if (bouncedToLogin) {
    throw new Error('貓貓谷登入失敗（可能帳號或密碼錯誤）');
  }

  // 3. 判斷今日狀態（已用真實 DOM 驗證）：
  //    可提交 → 出現 .status-available（「今日可提交」徽章，實測 count=1）
  //    已提交 → 徽章區 .daily-status 仍在但非 available，或出現「今日提交額度已用完/今日已提交」
  //    兩者皆非 → 頁面異常/改版，寧可報錯也不謊報成功（見 review P1）
  const canSubmit = await page.locator('.status-available').count();
  if (canSubmit > 0) {
    console.log('[meow] 今日尚未推文，繼續執行');
    return { page };
  }

  // 只用「已提交」才會出現的正向徵兆（.daily-status 兩種狀態都在，不能拿來當證據）
  const alreadyDone = await page.evaluate(() => {
    const box = document.querySelector('.daily-status');
    const boxText = box ? box.innerText : '';
    const body = document.body ? document.body.innerText : '';
    return (
      !!document.querySelector('.status-unavailable') || // 與 .status-available 對稱的已提交徽章
      /今日已提交/.test(boxText) || // 徽章區文字（限定在 .daily-status 內）
      /今日提交額度已用完/.test(body) // 中間面板文字（已提交才出現）
    );
  });
  if (alreadyDone) {
    console.log('[meow] 今日已提交過，跳過全部流程');
    await page.close();
    return null;
  }

  throw new Error('貓貓谷推文頁狀態無法判定（可能已改版，請人工確認）');
}

// ====== Step 3: 在貓貓谷提交推文 ======
async function submitToMeowMaple({ page }, screenshotPath) {
  // 1. 選擇推文類型 (每日推文)
  await page
    .locator('input[name="post_type"][value="daily"]')
    .check({ force: true });

  // 2. 填入推文內容
  const promotionText = getPromotionText();
  await page.fill('#content', promotionText);
  console.log(`[meow] 推文內容: ${promotionText}`);

  // 3. 上傳截圖
  const fileInput = page.locator('#images');
  await fileInput.setInputFiles(screenshotPath);
  console.log('[meow] 截圖已上傳');

  await sleep(1000);

  // 4. 提交
  if (CONFIG.dryRun) {
    console.log(
      '[meow] ⏸️  DRY RUN - 請檢查瀏覽器上的內容，確認沒問題後按 Ctrl+C 結束',
    );
    await sleep(300000);
  } else {
    await page.locator('button[name="submit_post"]').click();
    console.log('[meow] 推文已提交');
  }

  await sleep(3000);

  // 5. 確認結果
  const successAlert = await page.locator('.alert-success').count();
  const confirmed = successAlert > 0;
  if (confirmed) {
    console.log('[meow] ✅ 提交成功！');
  } else {
    console.log('[meow] ⚠️ 提交結果不確定，請手動確認');
    await page.screenshot({
      path: path.join(CONFIG.screenshotDir, 'meow_result.png'),
      fullPage: false,
    });
  }

  await page.close();
  // 回傳是否「確認成功」，讓主流程決定要發 ✅ 還是 ⚠️ 通知（不確定時不謊報成功）
  return confirmed;
}

// ====== Main ======
async function main() {
  // 設定 log 檔案
  const logDir = path.join(__dirname, 'logs');
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  const twNow = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }),
  );
  const dateStr = `${twNow.getFullYear()}-${String(twNow.getMonth() + 1).padStart(2, '0')}-${String(twNow.getDate()).padStart(2, '0')}`;
  const logFile = path.join(logDir, `${dateStr}.log`);
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const origLog = console.log;
  const origError = console.error;
  const timestamp = () =>
    new Date().toLocaleTimeString('zh-TW', {
      timeZone: 'Asia/Taipei',
      hour12: false,
    });

  console.log = (...args) => {
    const msg = `[${timestamp()}] ${args.join(' ')}`;
    origLog(...args);
    logStream.write(msg + '\n');
  };
  console.error = (...args) => {
    const msg = `[${timestamp()}] ${args.join(' ')}`;
    origError(...args);
    logStream.write(msg + '\n');
  };

  console.log('========================================');
  console.log(`  每日推文自動化 - ${dateStr}`);
  console.log('========================================\n');

  // 檢查必要設定
  if (
    !CONFIG.forum.username ||
    !CONFIG.forum.password ||
    !CONFIG.meow.username ||
    !CONFIG.meow.password
  ) {
    console.error('❌ 尚未設定帳號密碼，請先雙擊執行「① 設定.bat」填寫。');
    await notify.failure(`${dateStr} 尚未設定帳號密碼`);
    process.exitCode = 1;
    return;
  }

  let browser = null;
  let step = '啟動';
  try {
    // 瀏覽器啟動也放進 try：啟動失敗才會發失敗通知、且 finally 一定關得掉
    browser = await launchBrowser();
    console.log('[browser] 瀏覽器已啟動');
    const context = await browser.newContext();

    // Step 1: 先檢查貓貓谷今日是否已推文
    step = '檢查貓貓谷推文狀態';
    const meowSession = await checkMeowMaple(context);
    if (!meowSession) {
      console.log('\n✅ 今日已推文，無需執行');
      await notify.success(`${dateStr} 今日已推文（略過）`);
      return;
    }

    // Step 2: 168 論壇回覆（開新分頁）
    step = '168 論壇回覆';
    const screenshotPath = await postTo168Forum(context);

    // Step 3: 回到貓貓谷分頁提交推文
    step = '貓貓谷提交推文';
    const confirmed = await submitToMeowMaple(meowSession, screenshotPath);

    if (confirmed) {
      console.log('\n✅ 全部完成！');
      await notify.success(`${dateStr} 推文完成`);
    } else {
      console.log('\n⚠️ 已提交但結果不確定，請手動確認');
      await notify.warn(`${dateStr} 已提交但結果不確定，請手動確認`);
    }
  } catch (err) {
    console.error('\n❌ 執行失敗:', err.message);
    console.error(err.stack);
    await notify.failure(`${dateStr} 失敗於「${step}」：${err.message}`);
    // 手動執行（②，有視窗）才提示截圖；排程跑的 log 不用這行
    if (!CONFIG.headless) {
      console.error('請把這個視窗截圖、回報給提供工具的人；按任意鍵可關閉視窗。');
    }
    // 用 exitCode 而非 process.exit()，讓 finally 的 browser.close() 與 log 寫入能完成
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  CONFIG,
  launchBrowser,
  safeGoto,
  locateOwnPost,
  loginTo168Forum,
  postTo168Forum,
  checkMeowMaple,
  submitToMeowMaple,
};
