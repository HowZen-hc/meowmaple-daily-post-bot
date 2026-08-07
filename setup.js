// 設定精靈：開一個本機網頁表單，填完寫入 .env 並註冊每日排程。
// 由「① 設定.bat」啟動，用系統瀏覽器打開 http://localhost:4747
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');

const PORT = 4747;
const ROOT = __dirname;
const SECRETS_FILE = path.join(ROOT, 'secrets.json');
// 驗證中的候選帳密暫存檔（殘檔清理在 server.listen 成功之後 —— 太早清會
// 誤刪「已經在跑的另一個 setup」正在驗證中的候選檔）
const CANDIDATE_FILE = path.join(ROOT, 'secrets.candidate.json');
// /save 處理中旗標：序列化設定請求，見 POST 處理處的說明
let saving = false;
// 設定已完成、程式進入關閉倒數：拒絕所有新請求，免得驗證跑到一半被 exit 砍掉
let closing = false;
// 每次啟動產生一個 CSRF token：嵌在表單裡、POST 時驗證，
// 擋掉「設定介面開著時，其他網頁偷偷 form-post 覆蓋帳密」的 CSRF 攻擊。
const CSRF = crypto.randomBytes(16).toString('hex');
const ALLOWED_ORIGINS = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
const ALLOWED_HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];

// 驗證排程時間：必須是 0–23 的整數（保留 0 點，不能被 || 吃掉變成 9）
function parseHour(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : null;
}

// 把表單送上來的小寫欄位轉成 renderForm 需要的大寫鍵，錯誤重繪時才不會清空欄位
function toFormShape(d) {
  return {
    GAME_ID: d.game_id,
    MEOW_USERNAME: d.meow_username,
    MEOW_PASSWORD: d.meow_password,
    FORUM_USERNAME: d.forum_username,
    FORUM_PASSWORD: d.forum_password,
    SCHEDULE_HOUR: d.hour,
  };
}

// 用 JSON 儲存憑證：任何特殊字元的密碼都能完整保存，不受 .env 跳脫限制
function readSecrets() {
  try {
    return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8')) || {};
  } catch (e) {
    return {};
  }
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderForm(env, opts = {}) {
  const parsed = parseHour(env.SCHEDULE_HOUR);
  const hour = parsed == null ? 9 : parsed;
  let hourOptions = '';
  for (let h = 0; h < 24; h++) {
    const label = String(h).padStart(2, '0') + ':00';
    hourOptions += `<option value="${h}"${h === hour ? ' selected' : ''}>${label}</option>`;
  }
  const banner = opts.error
    ? `<div class="msg err">${esc(opts.error)}</div>`
    : '';
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>貓貓谷每日推文 · 設定</title>
<style>
  :root{color-scheme:light dark}
  body{font-family:-apple-system,"Segoe UI","Microsoft JhengHei",sans-serif;background:#0f1115;color:#e6e6e6;margin:0;padding:32px}
  .card{max-width:520px;margin:0 auto;background:#1a1d24;border:1px solid #2a2f3a;border-radius:14px;padding:28px}
  h1{font-size:20px;margin:0 0 4px}
  .sub{color:#8b93a1;font-size:13px;margin:0 0 20px}
  fieldset{border:1px solid #2a2f3a;border-radius:10px;padding:16px;margin:0 0 16px}
  legend{padding:0 8px;color:#9fd0ff;font-size:13px;font-weight:600}
  label{display:block;font-size:13px;color:#c3c9d4;margin:12px 0 6px}
  label:first-of-type{margin-top:0}
  input,select{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #333a48;background:#0f1115;color:#e6e6e6;font-size:14px}
  button{width:100%;margin-top:8px;padding:12px;border:0;border-radius:9px;background:#3b82f6;color:#fff;font-size:15px;font-weight:600;cursor:pointer}
  button:hover{background:#2f6fe0}
  .msg{padding:10px 12px;border-radius:8px;font-size:13px;margin-bottom:16px}
  .err{background:#3a1d1d;color:#ffb4b4;border:1px solid #5a2a2a}
  .hint{color:#8b93a1;font-size:12px;margin-top:6px}
</style></head><body>
<form class="card" method="POST" action="/save">
  <h1>貓貓谷每日推文</h1>
  <p class="sub">填完按儲存，之後每天會自動執行。</p>
  ${banner}

  <fieldset>
    <legend>排程時間</legend>
    <label>每天幾點執行</label>
    <select name="hour">${hourOptions}</select>
    <div class="hint">若當下電腦沒開，開機後會自動補跑。</div>
  </fieldset>

  <fieldset>
    <legend>貓貓谷（遊戲帳號）</legend>
    <label>遊戲 ID</label>
    <input name="game_id" value="${esc(env.GAME_ID)}" placeholder="用來識別是誰" required>
    <label>帳號</label>
    <input name="meow_username" value="${esc(env.MEOW_USERNAME)}" required>
    <label>密碼</label>
    <input name="meow_password" type="password" value="${esc(env.MEOW_PASSWORD)}" required>
  </fieldset>

  <fieldset>
    <legend>Discuz（168 論壇）</legend>
    <label>帳號</label>
    <input name="forum_username" value="${esc(env.FORUM_USERNAME)}" required>
    <label>密碼</label>
    <input name="forum_password" type="password" value="${esc(env.FORUM_PASSWORD)}" required>
  </fieldset>

  <input type="hidden" name="csrf" value="${CSRF}">
  <button type="submit">儲存並設定排程</button>
</form>
<script>
  // 送出後會實際登入兩個網站驗證帳密（約 30–60 秒），先把按鈕鎖住並提示，
  // 避免使用者以為當機或重複送出
  document.querySelector('form').addEventListener('submit', function () {
    var b = document.querySelector('button[type="submit"]');
    setTimeout(function () {
      b.disabled = true;
      b.textContent = '正在驗證帳號密碼（約 30～60 秒），請稍候…';
    }, 0);
  });
</script>
</body></html>`;
}

function renderDone(hour) {
  const t = String(hour).padStart(2, '0') + ':00';
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>設定完成</title>
<style>
  body{font-family:-apple-system,"Segoe UI","Microsoft JhengHei",sans-serif;background:#0f1115;color:#e6e6e6;margin:0;padding:32px}
  .card{max-width:520px;margin:0 auto;background:#1a1d24;border:1px solid #2a2f3a;border-radius:14px;padding:28px;text-align:center}
  h1{font-size:22px}.big{font-size:40px;margin-bottom:8px}
  p{color:#c3c9d4}
</style></head><body>
<div class="card">
  <div class="big">✅</div>
  <h1>設定完成</h1>
  <p>帳號密碼已驗證通過，已排定每天 <b>${t}</b> 起一小時內的隨機時間自動執行
  （錯開大家同時執行；若那段時間電腦關機，開機後會自動補跑）。</p>
  <p>可以關閉這個視窗了。</p>
</div>
<script>
  // 嘗試自動關閉分頁（多數瀏覽器只允許關閉由指令碼開啟的分頁，失敗就留著）
  setTimeout(function () { window.close(); }, 2000);
</script>
</body></html>`;
}

// 用剛存好的 secrets.json 實際登入兩個網站驗證帳密（唯讀，不發文）。
// 開新的 node 程序跑，才會讀到最新寫入的 secrets.json。
function verifyCredentials(secretsFile) {
  return new Promise((resolve) => {
    const js = path.join(ROOT, 'check-credentials.js');
    const child = spawn(process.execPath, [js, '--json'], {
      cwd: ROOT,
      env: { ...process.env, SECRETS_FILE: secretsFile },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', () => {});
    // 兩個網站登入正常約 30–60 秒；120 秒還沒完就當失敗，避免表單卡死
    const timer = setTimeout(() => child.kill(), 120000);
    child.on('close', (code) => {
      clearTimeout(timer);
      // 只認 stdout 中「整行以 RESULT: 開頭」的最後一行。網站回應會被原樣
      // log 出來，寬鬆比對會讓遠端文字有機會偽造驗證結果。
      const lines = out.match(/^RESULT:(\{.*\})\s*$/gm);
      let result = null;
      try {
        result = lines
          ? JSON.parse(lines[lines.length - 1].replace(/^RESULT:/, ''))
          : null;
      } catch (e) {
        result = null;
      }
      // 結果說通過但程序卻以非 0 結束 → 互相矛盾，一律當失敗
      if (result && result.ok && code !== 0) result = null;
      resolve(result);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

// 呼叫 PowerShell 註冊 Windows 工作排程
function registerTask(hour) {
  return new Promise((resolve) => {
    const ps1 = path.join(ROOT, 'register-task.ps1');
    const child = spawn(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Hour', String(hour)],
      { cwd: ROOT },
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
    child.on('error', (e) => resolve({ code: -1, out: '', err: e.message }));
  });
}

function writeSecrets(data, file = SECRETS_FILE) {
  const obj = {
    GAME_ID: data.game_id,
    MEOW_USERNAME: data.meow_username,
    MEOW_PASSWORD: data.meow_password,
    FORUM_USERNAME: data.forum_username,
    FORUM_PASSWORD: data.forum_password,
    SCHEDULE_HOUR: parseHour(data.hour) ?? 9,
  };
  // mode 0o600：POSIX 上限制只有本人可讀（Windows 大多忽略，但無害）
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

const server = http.createServer((req, res) => {
  // 擋 DNS rebinding：只接受 Host 指向本機的請求（否則惡意網域重綁到 127.0.0.1
  // 後，就能 GET 到帶著帳密與 CSRF token 的表單）
  // fail closed：連沒帶 Host 的請求也擋（HTTP/1.1 正常瀏覽器一定會帶 Host）
  const host = req.headers.host;
  if (!ALLOWED_HOSTS.includes(host)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('forbidden (host)');
    return;
  }

  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(renderForm(readSecrets()));
    return;
  }

  if (req.method === 'POST' && req.url === '/save') {
    // CSRF 防護：拒絕跨來源 Origin（若有帶）
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1e6) req.destroy();
    });
    req.on('end', async () => {
      const p = new URLSearchParams(body);

      // CSRF token 驗證：只有我們自己發出的表單帶得到正確 token
      if (p.get('csrf') !== CSRF) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('forbidden (csrf)');
        return;
      }

      const data = {
        hour: p.get('hour') || '9',
        game_id: (p.get('game_id') || '').trim(),
        meow_username: (p.get('meow_username') || '').trim(),
        meow_password: p.get('meow_password') || '',
        forum_username: (p.get('forum_username') || '').trim(),
        forum_password: p.get('forum_password') || '',
      };

      const missing = [
        ['game_id', '遊戲 ID'],
        ['meow_username', '貓貓谷帳號'],
        ['meow_password', '貓貓谷密碼'],
        ['forum_username', '論壇帳號'],
        ['forum_password', '論壇密碼'],
      ].filter(([k]) => !data[k]);
      if (missing.length) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderForm(toFormShape(data), {
            error: '請填寫：' + missing.map(([, l]) => l).join('、'),
          }),
        );
        return;
      }

      const hour = parseHour(data.hour);
      if (hour == null) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderForm(toFormShape(data), { error: '排程時間不正確' }));
        return;
      }

      // 已完成、正在關閉倒數 → 不再收新設定（跑一半會被 exit 砍掉）
      if (closing) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderForm(toFormShape(data), {
            error: '設定已完成，程式即將關閉；要修改請重新開啟「① 設定.bat」',
          }),
        );
        return;
      }
      // 同一時間只處理一筆設定 —— 兩筆同時跑會共用同一個候選檔，
      // A 驗證成功時可能把 B 剛蓋上去的錯誤帳密轉正
      if (saving) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          renderForm(toFormShape(data), {
            error: '上一筆設定還在驗證中，請等它完成後再送出',
          }),
        );
        return;
      }
      saving = true;
      try {
        // 先寫進暫存檔驗證，通過才轉正 —— 重新設定時打錯帳密，
        // 不會把原本還在被排程使用的正確 secrets.json 蓋掉。
        try {
          writeSecrets(data, CANDIDATE_FILE);
        } catch (e) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderForm(toFormShape(data), { error: '寫入設定失敗：' + e.message }),
          );
          return;
        }

        // 當場驗證帳密（實際登入兩個網站，唯讀不發文）；錯了直接請使用者改，
        // 不註冊排程 —— 免得排到一個注定天天失敗的工作。遊戲 ID 不驗證。
        const v = await verifyCredentials(CANDIDATE_FILE);
        if (!v || !v.ok) {
          const msg = v
            ? [v.meow.ok ? null : v.meow.error, v.forum.ok ? null : v.forum.error]
                .filter(Boolean)
                .join('；')
            : '驗證程序未完成（逾時或中斷），請確認網路後再試一次';
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderForm(toFormShape(data), {
              error: '帳密驗證失敗 — ' + msg + '（尚未設定排程，原有設定未變動）',
            }),
          );
          return;
        }

        try {
          // rename 為原子操作，Windows/macOS 都會直接覆蓋既有檔案
          fs.renameSync(CANDIDATE_FILE, SECRETS_FILE);
        } catch (e) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderForm(toFormShape(data), { error: '寫入設定失敗：' + e.message }),
          );
          return;
        }

        const r = await registerTask(hour);
        // 排程腳本的 WARN 行（例如解除下載標記失敗）印出來留個紀錄
        if (/WARN:/.test(r.out)) console.log('[setup]', r.out);
        if (r.code !== 0 || !/OK/.test(r.out)) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderForm(toFormShape(data), {
              error: '帳密已存檔，但排程註冊失敗：' + (r.err || r.out || '未知錯誤'),
            }),
          );
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderDone(hour));
        closing = true;
        console.log('[setup] 設定完成，5 秒後關閉。');
        setTimeout(() => process.exit(0), 5000);
      } finally {
        saving = false;
        // 候選檔用完即丟（成功時已被 rename 走，unlink 失敗無妨）
        try {
          fs.unlinkSync(CANDIDATE_FILE);
        } catch (e) {}
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('not found');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`[setup] 連接埠 ${PORT} 已被占用，可能設定介面已經開著。請關掉舊視窗再試。`);
  } else {
    console.error('[setup] 無法開啟設定介面:', e.message);
  }
  console.error('請把這個視窗截圖、回報給提供工具的人；按任意鍵可關閉視窗。');
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  // 確定拿到連接埠（只有一個 setup 在跑）才清上次的候選殘檔
  try {
    fs.unlinkSync(CANDIDATE_FILE);
  } catch (e) {}
  const url = `http://localhost:${PORT}`;
  console.log(`[setup] 設定介面已開啟：${url}`);
  console.log('[setup] 若瀏覽器沒自動打開，請手動複製上面網址到瀏覽器。');
  exec(`start "" "${url}"`); // Windows：用預設瀏覽器打開
});
