// Discord webhook 通知：只送文字、會濾掉帳密、每小時自我限量。
const https = require('https');
const fs = require('fs');
const path = require('path');

// config.js 被 .gitignore 忽略；公開 repo 的乾淨 clone 可能沒有它，
// 缺檔時用空設定（等同未設定 webhook，自動略過通知，不影響推文）。
// 用「檔案是否存在」判斷缺檔 vs 載入錯誤，避免 config.js 內部相依缺失（也是
// MODULE_NOT_FOUND）被誤判成「config.js 不存在」。
let config = {};
const CONFIG_PATH = path.join(__dirname, 'config.js');
if (!fs.existsSync(CONFIG_PATH)) {
  console.log('[notify] 找不到 config.js，通知略過（可複製 config.example.js）');
} else {
  try {
    config = require(CONFIG_PATH);
  } catch (e) {
    // config.js 存在但有語法/相依/執行錯誤：明確報出來，不要偽裝成「缺檔」
    console.error('[notify] config.js 載入失敗，通知功能停用:', e.message);
    config = {};
  }
}

const STATE_FILE = path.join(__dirname, 'logs', '.notify-state.json');

// 版本號跟著每則通知走：Discord 上直接看得出各機器跑的是哪一版。
// 2026-07-21 實案：三台朋友機器跑舊版重現已修好的 bug，通知長得跟新版
// 失敗一模一樣，得逐台人工確認版本才定案 —— 帶上版本號就不用再猜
let VERSION = '?';
try {
  VERSION = require('./package.json').version || '?';
} catch (e) {
  /* 讀不到版本就顯示 v?，不影響通知本身 */
}

function buildMessage(icon, msg) {
  const id = process.env.GAME_ID || '(未設定ID)';
  return `${icon} [${id} v${VERSION}] ${msg}`;
}

// 把訊息裡可能出現的帳號 / 密碼替換成 ***，避免外送到 Discord
function redact(text) {
  let t = String(text == null ? '' : text);
  // 去重、由長到短替換：避免「短字串先換」造成較長密鑰的部分外洩（例 abc / abcdef）
  const secrets = [
    ...new Set(
      [
        process.env.MEOW_PASSWORD,
        process.env.FORUM_PASSWORD,
        process.env.MEOW_USERNAME,
        process.env.FORUM_USERNAME,
      ].filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length);
  for (const s of secrets) {
    t = t.split(s).join('***');
  }
  return t;
}

// 讀取近一小時的送出時間戳，判斷是否還在限量內
function checkRateLimit() {
  const max = config.maxNotifiesPerHour || 10;
  let arr = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (Array.isArray(parsed)) arr = parsed;
  } catch (e) {
    arr = [];
  }
  const now = Date.now();
  arr = arr.filter((t) => now - t < 3600 * 1000);
  if (arr.length >= max) return { ok: false, arr };
  arr.push(now);
  return { ok: true, arr };
}

function saveState(arr) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(arr));
  } catch (e) {
    /* 忽略：通知狀態寫入失敗不該影響主流程 */
  }
}

function post(content) {
  return new Promise((resolve) => {
    const url = config.discordWebhookUrl;
    if (!url) {
      console.log('[notify] 未設定 webhook，略過通知');
      return resolve(false);
    }

    const rl = checkRateLimit();
    if (!rl.ok) {
      console.log('[notify] 已達每小時通知上限，略過');
      return resolve(false);
    }
    saveState(rl.arr);

    let u;
    try {
      u = new URL(url);
    } catch (e) {
      console.log('[notify] webhook 網址格式錯誤，略過');
      return resolve(false);
    }

    const body = JSON.stringify({ content: redact(content).slice(0, 1900) });
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            console.log('[notify] 已送出通知');
            resolve(true);
          } else {
            console.log(`[notify] 通知失敗 status=${res.statusCode}`);
            resolve(false);
          }
        });
      },
    );
    req.on('error', (e) => {
      console.log(`[notify] 通知錯誤: ${e.message}`);
      resolve(false);
    });
    // 排程是無人值守的：連線卡住時不能無限等，10 秒逾時就放棄
    req.setTimeout(10000, () => req.destroy(new Error('timeout')));
    req.write(body);
    req.end();
  });
}

async function success(msg) {
  if (config.notifyOnSuccess === false) return;
  await post(buildMessage('✅', msg));
}

async function failure(msg) {
  await post(buildMessage('❌', msg));
}

async function warn(msg) {
  await post(buildMessage('⚠️', msg));
}

// _config 僅供測試覆寫 webhook / 開關,正式程式碼一律讀 config.js
module.exports = { success, failure, warn, post, redact, buildMessage, _config: config };
