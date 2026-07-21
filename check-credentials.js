// 檢查帳密：實際登入「貓貓谷」與「168 論壇」驗證帳號密碼。
// 全程唯讀 —— 不發文、不留言、不提交，只確認登得進去。
// 用法：
//   node check-credentials.js          人工執行（④ 檢查帳密.bat）：結果會發一則 Discord 測試訊息
//   node check-credentials.js --json   設定精靈用：不發通知，最後印 RESULT:{...} 給 setup.js 解析
const {
  CONFIG,
  launchBrowser,
  checkMeowMaple,
  loginTo168Forum,
} = require('./daily-post');
const notify = require('./notify');

const asJson = process.argv.includes('--json');

(async () => {
  console.log('====== 檢查帳密（不會發文） ======\n');

  const result = {
    ok: false,
    meow: { ok: false, status: '', error: '' },
    forum: { ok: false, error: '' },
  };

  const configured = !!(
    CONFIG.meow.username &&
    CONFIG.meow.password &&
    CONFIG.forum.username &&
    CONFIG.forum.password
  );

  if (!configured) {
    const msg = '尚未設定帳號密碼，請先雙擊「① 設定.bat」填寫';
    console.error(`❌ ${msg}`);
    result.meow.error = msg;
    result.forum.error = msg;
  } else {
    let browser = null;
    try {
      console.log('→ 啟動瀏覽器（背景執行，不會有視窗）...');
      browser = await launchBrowser();
      const context = await browser.newContext();

      // 兩個檢查是不同網站、互不依賴 → 平行執行，等兩邊都完成才回報
      // （log 的 [meow]/[168] 行會交錯出現，屬正常）
      const meowCheck = (async () => {
        // 貓貓谷：登入 + 唯讀檢查今日狀態（絕不提交）
        try {
          const session = await checkMeowMaple(context);
          if (session && session.page) await session.page.close();
          result.meow.ok = true;
          result.meow.status = session ? '今天尚未推文' : '今天已推過文';
          console.log(`✅ 貓貓谷帳密正確（${result.meow.status}）`);
        } catch (e) {
          result.meow.error = e.message;
          console.error(`❌ 貓貓谷：${e.message}`);
        }
      })();

      const forumCheck = (async () => {
        // 168 論壇：只登入，不留言
        try {
          const page = await context.newPage();
          await loginTo168Forum(page);
          await page.close();
          result.forum.ok = true;
          console.log('✅ 論壇帳密正確');
        } catch (e) {
          result.forum.error = e.message;
          console.error(`❌ 論壇：${e.message}`);
        }
      })();

      await Promise.all([meowCheck, forumCheck]);
    } catch (e) {
      const msg = '瀏覽器啟動失敗：' + e.message;
      console.error(`❌ ${msg}`);
      if (!result.meow.ok && !result.meow.error) result.meow.error = msg;
      if (!result.forum.ok && !result.forum.error) result.forum.error = msg;
    } finally {
      if (browser) await browser.close();
    }
  }

  result.ok = result.meow.ok && result.forum.ok;

  if (asJson) {
    // 給 setup.js 的機器可讀結果（固定放最後一行）
    console.log('RESULT:' + JSON.stringify(result));
  } else if (!configured) {
    // 還沒設定就不發 Discord —— 「有人還沒跑 ①」對維護者不是有用資訊，別當噪音
  } else {
    // 人工執行：發一則 Discord 測試訊息（用 post，不受 notifyOnSuccess 開關影響；
    // 訊息格式仍走 buildMessage，才會跟其他通知一樣帶 ID 與版本號）
    console.log('\n→ 發送測試訊息到 Discord...');
    const summary = result.ok
      ? `帳密檢查通過（貓貓谷：${result.meow.status}）`
      : '帳密檢查失敗：' +
        [
          result.meow.ok ? null : `貓貓谷 ${result.meow.error}`,
          result.forum.ok ? null : `論壇 ${result.forum.error}`,
        ]
          .filter(Boolean)
          .join('；');
    const sent = await notify.post(
      notify.buildMessage(`🧪${result.ok ? '✅' : '❌'}`, summary),
    );
    if (sent) {
      console.log('✅ Discord 測試訊息已送出，請到頻道確認有收到。');
    } else {
      console.log('⚠️ Discord 未送出（未設定 webhook 或已達每小時上限），請確認 config.js。');
    }
    console.log('\n====== 檢查結束 ======');
    if (result.ok) {
      console.log('檢查通過，此視窗將自動關閉。');
    } else {
      console.log('請把這個視窗截圖、回報給提供工具的人；按任意鍵可關閉視窗。');
    }
  }

  if (!result.ok) process.exitCode = 1;
})();
