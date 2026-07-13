// 測試連線：登入貓貓谷檢查今日狀態 + 發一則測試訊息到 Discord。
// 全程「不發文、不提交、不留言」，只做唯讀檢查，適合第一次裝好時安全驗證。
const { CONFIG, launchBrowser, checkMeowMaple } = require('./daily-post');
const notify = require('./notify');

(async () => {
  console.log('====== 測試連線 ======\n');

  // 1. 帳密是否已設定
  if (
    !CONFIG.meow.username ||
    !CONFIG.meow.password ||
    !CONFIG.forum.username ||
    !CONFIG.forum.password
  ) {
    console.error('❌ 尚未設定帳號密碼，請先雙擊「① 設定.bat」填寫。');
    process.exitCode = 1;
    return;
  }

  // 2. 登入貓貓谷、唯讀檢查今日狀態（checkMeowMaple 只登入看狀態，不會提交）
  let browser = null;
  let meowOk = false;
  let meowStatus = '';
  try {
    console.log('→ 啟動瀏覽器並登入貓貓谷檢查今日狀態（不會發文）...');
    browser = await launchBrowser();
    const context = await browser.newContext();
    const session = await checkMeowMaple(context);
    if (session) {
      // 回傳 { page } 代表「今天還沒推、可提交」——關掉頁面，絕不按提交
      if (session.page) await session.page.close();
      meowStatus = '今天尚未推文（可提交）';
    } else {
      // 回傳 null 代表今天已推過
      meowStatus = '今天已推過文';
    }
    meowOk = true;
    console.log(`✅ 貓貓谷登入成功，狀態：${meowStatus}`);
  } catch (e) {
    meowStatus = '登入或連線失敗：' + e.message;
    console.error(`❌ 貓貓谷${meowStatus}`);
  } finally {
    if (browser) await browser.close();
  }

  // 3. 發一則測試訊息到 Discord（用 post，不受 notifyOnSuccess 開關影響）
  console.log('\n→ 發送測試訊息到 Discord...');
  const id = process.env.GAME_ID || '(未設定ID)';
  const icon = meowOk ? '🧪✅' : '🧪❌';
  const sent = await notify.post(`${icon} [${id}] 測試連線：${meowStatus}`);
  if (sent) {
    console.log('✅ Discord 測試訊息已送出，請到頻道確認有收到。');
  } else {
    console.log(
      '⚠️ Discord 未送出（可能未設定 webhook、或已達每小時上限），請確認 config.js。',
    );
  }

  console.log('\n====== 測試結束 ======');
  if (!meowOk) process.exitCode = 1;
})();
