// 發行包抽查自動化(需求單 2026-08-07-qqq-stale-install-v200-release AC)
// 打包完成後執行:npm run test:dist
// 檢查 dist/貓貓谷每日推文.zip:
//   1. 平放:所有項目直接在 zip 根目錄(允許 node_modules/ 子樹)
//   2. 必要檔案齊全(程式、bat、node.exe、說明)+ 關鍵依賴實際入包
//   3. 機密不得入包(secrets*.json / .env / logs / screenshots)
//   4. config.js 的 discordWebhookUrl 真的有設值(require 原始碼取匯出值驗證,
//      不輸出其值;zip 端由第 6 組的位元組一致性保證與原始碼相同)
//   5. 版本一致:zip 內 package.json + lockfile(頂層與 packages[""])= 原始碼版本
//   6. 內容一致性:js/json/txt 與原始碼逐位元組相同;bat/ps1/vbs 以「依打包
//      轉換規則從原始碼推導的預期位元組」直接比對 zip 原始位元組 ——
//      ps1 恰好一個 UTF-8 BOM + 全 CRLF、bat/vbs 純 ASCII 無 BOM + 全 CRLF,
//      任何 BOM/換行/內容偏差都會 FAIL(不做雙邊正規化,避免假通過)
//   7. node.exe 為非空 PE 檔
// 解析 zip 用 python3(zipfile 正確處理 UTF-8 檔名旗標;Mac 打包機必有 python3)
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const ZIP = path.join(ROOT, 'dist', '貓貓谷每日推文.zip');
let failed = 0;

function check(name, ok, detail) {
  console.log(`${name}: ${ok ? 'PASS' : 'FAIL'}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed++;
}

if (!fs.existsSync(ZIP)) {
  console.error(`❌ 找不到 ${ZIP},請先跑 打包.command`);
  process.exit(1);
}

// 與原始碼逐位元組比對的檔案(打包時 cp 不轉換)
const EXACT_FILES = [
  'daily-post.js', 'check-credentials.js', 'notify.js', 'setup.js',
  'config.js', 'package.json', 'package-lock.json', '說明.txt',
];
// 打包時會轉換的檔案與其規則(對照 打包.command):
// bat/vbs: CRLF、不加 BOM(且原始碼必須純 ASCII,cmd/wscript 用 ANSI 讀檔)
// ps1: CRLF + 補上恰好一個 UTF-8 BOM
const TRANSFORMED_FILES = {
  'register-task.ps1': 'ps1',
  'unregister-task.ps1': 'ps1',
  'run-hidden.vbs': 'ascii-crlf',
  '① 設定.bat': 'ascii-crlf',
  '② 立即測試.bat': 'ascii-crlf',
  '③ 移除.bat': 'ascii-crlf',
  '④ 檢查帳密.bat': 'ascii-crlf',
};

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// 依打包規則從原始碼推導 zip 內應有的位元組。編碼不變量在這裡嚴格把關:
// - bat/vbs:對「原始位元組」檢查純 ASCII(原始碼帶 BOM 也會因非 ASCII 被抓)
// - ps1:剝掉「所有」前導 BOM 再補回恰好一個(雙 BOM 原始碼不得矇混)
// - 換行:\r\n、lone \r、\n 一律推導為 CRLF —— 原始碼若含 lone \r,打包器
//   不會轉換,zip 端會與預期不符而 FAIL,異常換行因此浮上來而非默默放行
function expectedBytes(file, kind) {
  let src = fs.readFileSync(path.join(ROOT, file));
  if (kind === 'ascii-crlf' && src.some((b) => b > 0x7f)) {
    return { error: '原始碼含非 ASCII 位元組' };
  }
  while (src[0] === 0xef && src[1] === 0xbb && src[2] === 0xbf) src = src.subarray(3);
  const crlf = src.toString('latin1').replace(/\r\n|\r|\n/g, '\r\n');
  const body = Buffer.from(crlf, 'latin1');
  return { bytes: kind === 'ps1' ? Buffer.concat([BOM, body]) : body };
}

// python 只負責萃取事實:檔名清單、各檔原始位元組 sha256、node.exe 檔頭、
// zip 內 package/lockfile 版本。所有判斷留在 node 端
const ALL_COMPARE = [...EXACT_FILES, ...Object.keys(TRANSFORMED_FILES)];
const py = `
import hashlib, json, sys, zipfile
zip_path, files_json = sys.argv[1], sys.argv[2]
files = json.loads(files_json)
z = zipfile.ZipFile(zip_path)
names = set(z.namelist())
out = {'names': sorted(names), 'sha': {}, 'node_exe': None,
       'pkg_version': None, 'lock_versions': None}
for f in files:
    out['sha'][f] = hashlib.sha256(z.read(f)).hexdigest() if f in names else None
if 'node.exe' in names:
    raw = z.read('node.exe')
    out['node_exe'] = {'mz': raw[:2] == b'MZ', 'size': len(raw)}
try:
    out['pkg_version'] = json.loads(z.read('package.json'))['version']
    lock = json.loads(z.read('package-lock.json'))
    out['lock_versions'] = [lock.get('version'),
                            lock.get('packages', {}).get('', {}).get('version')]
except KeyError:
    pass
print(json.dumps(out))
`;
const res = spawnSync('python3', ['-c', py, ZIP, JSON.stringify(ALL_COMPARE)], {
  encoding: 'utf8',
});
if (res.status !== 0) {
  console.error('❌ python3 解析 zip 失敗:', res.stderr);
  process.exit(1);
}
const m = JSON.parse(res.stdout);

// 1. 平放:根目錄不得有資料夾殼;唯一允許的子樹是 node_modules/
{
  const topDirs = new Set(
    m.names.filter((n) => n.includes('/')).map((n) => n.split('/')[0]),
  );
  const badDirs = [...topDirs].filter((d) => d !== 'node_modules');
  check('1(平放:除 node_modules 外無資料夾層)', badDirs.length === 0, badDirs.join(', '));
}

// 2. 必要檔案 + 關鍵依賴(缺 node_modules 的平放包能過清單卻跑不起來)
{
  const required = [
    ...ALL_COMPARE, 'node.exe',
    'node_modules/playwright/package.json',
    'node_modules/playwright-core/package.json',
    'node_modules/dotenv/package.json',
  ];
  const missing = required.filter((f) => !m.names.includes(f));
  check('2(必要檔案+依賴齊全)', missing.length === 0, missing.join(', '));
}

// 3. 機密不得入包
{
  const forbidden = m.names.filter((n) =>
    /^(secrets.*\.json|\.env|logs\/|screenshots\/|\.git\/|config\.example\.js)/.test(n),
  );
  check('3(無機密檔)', forbidden.length === 0, forbidden.join(', '));
}

// 4. webhook 真的有設值:require 實際取得匯出值(JS 引擎解析,註解/死字串
// 騙不過),只驗形狀不輸出。zip 端與原始碼相同由第 6 組保證
{
  const { discordWebhookUrl } = require('../config.js');
  check(
    '4(config.js webhook 已設定)',
    typeof discordWebhookUrl === 'string' &&
      /^https:\/\/discord\.com\/api\/webhooks\/\d{10,}\/[A-Za-z0-9_.-]{30,}$/.test(
        discordWebhookUrl,
      ),
  );
}

// 5. 版本一致(zip 內 package.json + lockfile 兩處 = 原始碼版本)
{
  const srcVersion = require('../package.json').version;
  check(
    '5(版本一致:pkg+lockfile×2)',
    m.pkg_version === srcVersion &&
      Array.isArray(m.lock_versions) &&
      m.lock_versions.every((v) => v === srcVersion),
    `zip pkg=${m.pkg_version} lock=${JSON.stringify(m.lock_versions)} src=${srcVersion}`,
  );
}

// 6. 內容與原始碼一致:cp 檔逐位元組;轉換檔比對「預期位元組」,
// BOM/換行/ASCII 規則一併把關
{
  const bad = [];
  for (const f of EXACT_FILES) {
    if (m.sha[f] !== sha256(fs.readFileSync(path.join(ROOT, f)))) bad.push(f);
  }
  for (const [f, kind] of Object.entries(TRANSFORMED_FILES)) {
    const exp = expectedBytes(f, kind);
    if (exp.error) bad.push(`${f}(${exp.error})`);
    else if (m.sha[f] !== sha256(exp.bytes)) bad.push(f);
  }
  check('6(zip 內容=原始碼經打包規則)', bad.length === 0, bad.join(', '));
}

// 7. node.exe 為非空 PE 檔
check(
  '7(node.exe 為非空 PE 檔)',
  !!m.node_exe && m.node_exe.mz && m.node_exe.size > 10 * 1024 * 1024,
  m.node_exe ? `size=${m.node_exe.size}` : '(缺)',
);

if (failed) {
  console.error(`\n❌ ${failed} 項失敗`);
  process.exit(1);
}
console.log('\n✅ 發行包抽查全部通過');
