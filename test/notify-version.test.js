// notify 版本標記回歸測試:重現 2026-07-21 的「通知分不出新舊版」情境
// 情境1: buildMessage 精確格式 [ID vX.Y.Z],版本與 package.json 一致
// 情境2: 未設定 GAME_ID → (未設定ID) 但版本仍在
// 情境3: success/failure/warn 三個正式出口實發(攔截 https),內容逐字比對;
//        notifyOnSuccess=false 時 success 不送
// 情境4: 版本 fallback 兩分支(package.json 無 version / require 直接拋錯)→ v?
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');
const Module = require('module');

const NOTIFY_PATH = require.resolve('../notify.js');
const PKG_PATH = require.resolve('../package.json');
const STATE_FILE = path.join(__dirname, '..', 'logs', '.notify-state.json');
const pkgVersion = require('../package.json').version;
let failed = 0;

function freshNotify() {
  delete require.cache[NOTIFY_PATH];
  return require(NOTIFY_PATH);
}

function check(name, ok, detail) {
  console.log(`${name}: ${ok ? 'PASS' : 'FAIL'}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed++;
}

// 攔截 https.request:不真的外送,捕捉會送到 Discord 的 content
function stubHttps(captured) {
  return function fakeRequest(opts, cb) {
    const req = new EventEmitter();
    req.setTimeout = () => {};
    req.write = (body) => captured.push(JSON.parse(body).content);
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 204;
      cb(res);
      res.emit('end');
    };
    return req;
  };
}

(async () => {
  const savedGameId = process.env.GAME_ID;
  // 情境 3 會走到 rate limiter 寫 logs/.notify-state.json,先備份、跑完還原,
  // 測試才不會吃掉本機真通知的每小時額度
  const savedState = fs.existsSync(STATE_FILE)
    ? fs.readFileSync(STATE_FILE)
    : null;
  const origRequest = https.request;
  const origLoad = Module._load;

  try {
    // 情境 1:精確格式(不是 includes,避免格式壞掉仍過關);ID 用通用的
    // 中文假名,只為覆蓋 unicode,不對應任何真實使用者
    {
      process.env.GAME_ID = '測試用戶';
      const { buildMessage } = freshNotify();
      const msg = buildMessage('❌', '2026-07-21 失敗於「168 論壇回覆」：Timeout');
      const ok =
        msg === `❌ [測試用戶 v${pkgVersion}] 2026-07-21 失敗於「168 論壇回覆」：Timeout` &&
        /^\d+\.\d+\.\d+$/.test(pkgVersion);
      check('情境1(buildMessage 精確格式)', ok, msg);
    }

    // 情境 2:沒設 GAME_ID 也不能讓版本消失
    {
      delete process.env.GAME_ID;
      const { buildMessage } = freshNotify();
      const msg = buildMessage('✅', '推文完成');
      check(
        '情境2(無 GAME_ID 仍帶版本)',
        msg === `✅ [(未設定ID) v${pkgVersion}] 推文完成`,
        msg,
      );
    }

    // 情境 3:三個正式出口實發(這才證明生產路徑真的帶版本,而非只有 helper)
    {
      process.env.GAME_ID = 'tester';
      const notify = freshNotify();
      // _config 是模組載入時的設定物件,直接改它讓 post 走到 https 這一步
      notify._config.discordWebhookUrl = 'https://discord.test/api/webhooks/x';
      notify._config.maxNotifiesPerHour = 1000;
      notify._config.notifyOnSuccess = true;
      const captured = [];
      https.request = stubHttps(captured);

      await notify.success('推文完成');
      await notify.failure('locator.waitFor: Timeout 15000ms exceeded');
      await notify.warn('已提交但結果不確定');
      notify._config.notifyOnSuccess = false;
      await notify.success('這則不該送出');

      let ok = true;
      try {
        assert.deepStrictEqual(captured, [
          `✅ [tester v${pkgVersion}] 推文完成`,
          `❌ [tester v${pkgVersion}] locator.waitFor: Timeout 15000ms exceeded`,
          `⚠️ [tester v${pkgVersion}] 已提交但結果不確定`,
        ]);
      } catch (e) {
        ok = false;
      }
      check('情境3(三出口實發+關閉心跳不送)', ok, `共送出 ${captured.length} 則`);
    }

    // 情境 4a:package.json 讀得到但沒有 version 欄位 → v?
    {
      process.env.GAME_ID = 'tester';
      const savedPkgCache = require.cache[PKG_PATH];
      require.cache[PKG_PATH] = {
        id: PKG_PATH,
        filename: PKG_PATH,
        loaded: true,
        exports: {},
      };
      const { buildMessage } = freshNotify();
      const msg = buildMessage('✅', 'x');
      require.cache[PKG_PATH] = savedPkgCache;
      check('情境4a(無 version 欄位 → v?)', msg === '✅ [tester v?] x', msg);
    }

    // 情境 4b:require package.json 直接拋錯 → v?,且通知照常組出來
    {
      delete require.cache[PKG_PATH];
      Module._load = function (request, parent, isMain) {
        if (request === './package.json' && parent && parent.filename === NOTIFY_PATH) {
          throw new Error('模擬 package.json 損毀');
        }
        return origLoad.call(this, request, parent, isMain);
      };
      const { buildMessage } = freshNotify();
      Module._load = origLoad;
      const msg = buildMessage('❌', 'y');
      check('情境4b(require 拋錯 → v?)', msg === '❌ [tester v?] y', msg);
    }
  } finally {
    Module._load = origLoad;
    https.request = origRequest;
    if (savedGameId === undefined) delete process.env.GAME_ID;
    else process.env.GAME_ID = savedGameId;
    if (savedState != null) fs.writeFileSync(STATE_FILE, savedState);
    else if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
    delete require.cache[NOTIFY_PATH];
    delete require.cache[PKG_PATH];
  }

  console.log(failed === 0 ? '\n✅ 全部通過' : `\n❌ ${failed} 個情境失敗`);
  process.exit(failed === 0 ? 0 : 1);
})();
