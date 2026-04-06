require('dotenv').config();
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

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
    baseUrl: 'https://meowmaple.com',
    username: process.env.MEOW_USERNAME || '',
    password: process.env.MEOW_PASSWORD || '',
  },
  // 截圖存放路徑
  screenshotDir: path.join(__dirname, 'screenshots'),
  // 是否 headless
  headless: process.env.HEADLESS !== 'false',
  // debug 模式：不送出，暫停讓你檢查
  dryRun: process.env.DRY_RUN === 'true',
};

function getPromotionText() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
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
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ====== Step 2: 登入 168 論壇並回覆 ======
async function postTo168Forum(context) {
  console.log('[168] 開始登入論壇...');
  const page = await context.newPage();

  // 1. 前往論壇首頁觸發 cookie
  console.log('[168] 前往論壇首頁...');
  await page.goto(CONFIG.forum.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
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
    }
  );
  const loginText = await loginResponse.text();
  console.log(`[168] 登入結果: status=${loginResponse.status()}`);
  if (loginText.includes('succeedhandle')) {
    console.log('[168] 登入成功');
  } else {
    console.log('[168] 登入回應:', loginText.substring(0, 200));
  }
  await sleep(2000);

  // 3. 前往文章頁面
  console.log('[168] 前往文章頁面...');
  await page.goto(CONFIG.forum.threadUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log('[168] 文章頁面已載入');
  await sleep(2000);

  // 4. 抓取 formhash
  const formhash = await page.$eval('input[name="formhash"]', el => el.value);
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
        return { status: res.status, url: res.url };
      },
      { url: replyUrl, formhash, message: replyText }
  );
  console.log(`[168] 回覆結果: status=${response.status}`);

  // 6. 前往最後一頁，等新留言渲染完成再截圖
  await sleep(1000);
  const promotionLine = getPromotionText();

  // 重新載入最後一頁，確保看到最新留言
  console.log('[168] 載入最後一頁...');
  await page.goto(
      `${CONFIG.forum.baseUrl}/forum.php?mod=viewthread&tid=${CONFIG.forum.tid}&page=99999`,
      { waitUntil: 'domcontentloaded', timeout: 30000 }
  );

  // 等待自己的新留言出現在頁面上
  console.log('[168] 等待新留言渲染...');
  await page.locator('div[id^="post_"]').filter({ hasText: promotionLine }).last()
    .waitFor({ state: 'visible', timeout: 15000 });
  console.log('[168] 新留言已渲染');

  // 7. 截圖 - 截自己的最新留言
  if (!fs.existsSync(CONFIG.screenshotDir)) {
    fs.mkdirSync(CONFIG.screenshotDir, { recursive: true });
  }
  const screenshotPath = path.join(CONFIG.screenshotDir, '168_reply.png');
  const myPost = page.locator('div[id^="post_"]').filter({ hasText: promotionLine }).last();
  await myPost.screenshot({ path: screenshotPath });
  console.log(`[168] 截圖已儲存: ${screenshotPath}`);

  await page.close();
  return screenshotPath;
}

// ====== Step 1: 登入貓貓谷，檢查今日是否已推文 ======
async function checkMeowMaple(context) {
  console.log('[meow] 登入貓貓谷，檢查今日推文狀態...');
  const page = await context.newPage();

  // 1. 登入
  await page.goto(`${CONFIG.meow.baseUrl}/login.php`, { waitUntil: 'domcontentloaded' });
  await sleep(1000);

  const usernameInput = page.locator('input[type="text"]').first();
  const passwordInput = page.locator('input[type="password"]').first();

  await usernameInput.fill(CONFIG.meow.username);
  await passwordInput.fill(CONFIG.meow.password);

  await page.locator('button:has-text("登入"), input[type="submit"]').first().click();
  await sleep(3000);

  // 2. 前往推文頁面
  console.log('[meow] 前往推文頁面...');
  await page.goto(`${CONFIG.meow.baseUrl}/post_review.php`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);

  // 3. 確認今日可提交
  const canSubmit = await page.locator('.status-available').count();
  if (canSubmit === 0) {
    console.log('[meow] 今日已提交過，跳過全部流程');
    await page.close();
    return null;
  }

  console.log('[meow] 今日尚未推文，繼續執行');
  return { page };
}

// ====== Step 3: 在貓貓谷提交推文 ======
async function submitToMeowMaple({ page }, screenshotPath) {
  // 1. 選擇推文類型 (每日推文)
  await page.locator('input[name="post_type"][value="daily"]').check({ force: true });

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
    console.log('[meow] ⏸️  DRY RUN - 請檢查瀏覽器上的內容，確認沒問題後按 Ctrl+C 結束');
    await sleep(300000);
  } else {
    await page.locator('button[name="submit_post"]').click();
    console.log('[meow] 推文已提交');
  }

  await sleep(3000);

  // 5. 確認結果
  const successAlert = await page.locator('.alert-success').count();
  if (successAlert > 0) {
    console.log('[meow] ✅ 提交成功！');
  } else {
    console.log('[meow] ⚠️ 提交結果不確定，請手動確認');
    await page.screenshot({
      path: path.join(CONFIG.screenshotDir, 'meow_result.png'),
      fullPage: false,
    });
  }

  await page.close();
  return true;
}

// ====== Main ======
async function main() {
  // 設定 log 檔案
  const logDir = path.join(__dirname, 'logs');
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  const twNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  const dateStr = `${twNow.getFullYear()}-${String(twNow.getMonth() + 1).padStart(2, '0')}-${String(twNow.getDate()).padStart(2, '0')}`;
  const logFile = path.join(logDir, `${dateStr}.log`);
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const origLog = console.log;
  const origError = console.error;
  const timestamp = () => new Date().toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });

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
  if (!CONFIG.forum.username || !CONFIG.forum.password) {
    console.error('❌ 請設定 FORUM_USERNAME 和 FORUM_PASSWORD 環境變數');
    process.exit(1);
  }
  if (!CONFIG.meow.username || !CONFIG.meow.password) {
    console.error('❌ 請設定 MEOW_USERNAME 和 MEOW_PASSWORD 環境變數');
    process.exit(1);
  }

  const browser = await chromium.launch({
    headless: CONFIG.headless,
    // 如果需要慢動作 debug，取消下面這行的註解
    // slowMo: 500,
    args: ['--disable-blink-features=AutomationControlled', '--window-position=116,130'],
  });
  console.log('[browser] 瀏覽器已啟動');
  const context = await browser.newContext();

  try {
    // Step 1: 先檢查貓貓谷今日是否已推文
    const meowSession = await checkMeowMaple(context);
    if (!meowSession) {
      console.log('\n✅ 今日已推文，無需執行');
      return;
    }

    // Step 2: 168 論壇回覆（開新分頁）
    const screenshotPath = await postTo168Forum(context);

    // Step 3: 回到貓貓谷分頁提交推文
    await submitToMeowMaple(meowSession, screenshotPath);

    console.log('\n✅ 全部完成！');
  } catch (err) {
    console.error('\n❌ 執行失敗:', err.message);
    console.error(err.stack);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main();