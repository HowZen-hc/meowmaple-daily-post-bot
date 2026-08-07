// 排程隨機延遲回歸測試(需求單 2026-08-07-random-schedule-delay)
// 情境1: register-task.ps1 的 Daily 觸發器帶 -RandomDelay 0–59 分
// 情境2: setup.js 完成頁文案含「隨機」與「補跑」但書(與排程行為一致)
// 情境3: 說明.txt 含隨機時段說明與補跑但書
// 情境4: 說明.txt 帳密聲明不再是過寬的「不會上傳到任何地方」
// macOS 無法實測 Windows 排程,這裡守的是「旗標/文案被改掉或漏掉」的回歸;
// 實際註冊行為由發放前 Windows 實機 Export-ScheduledTask 驗證(見需求單 AC)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ps1 = fs.readFileSync(path.join(ROOT, 'register-task.ps1'), 'utf8');
const setupJs = fs.readFileSync(path.join(ROOT, 'setup.js'), 'utf8');
const readme = fs.readFileSync(path.join(ROOT, '說明.txt'), 'utf8');
let failed = 0;

function check(name, ok, detail) {
  console.log(`${name}: ${ok ? 'PASS' : 'FAIL'}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed++;
}

// 情境1:生效的 $trigger 指派行本身帶 RandomDelay。錨定「未註解的指派」
// 而非任意出現 —— 註解掉的舊觸發器行不得讓測試通過(review 發現)
{
  const triggerLine = ps1
    .split(/\r?\n/)
    .find((l) => /^\s*\$trigger\s*=\s*New-ScheduledTaskTrigger\s+-Daily/.test(l));
  check(
    '情境1(生效的 Daily 觸發器帶 RandomDelay 59 分)',
    !!triggerLine &&
      /-RandomDelay\s*\(New-TimeSpan\s+-Minutes\s+59\)/.test(triggerLine),
    triggerLine ? triggerLine.trim() : '(找不到 $trigger 指派行)',
  );
}

// 情境1b:文案承諾的「關機補跑」依賴 -StartWhenAvailable。擷取實際的
// $settings 指派敘述:逐行去掉 # 註解後,沿反引號續行收集到敘述結束,
// 註解掉的旗標不得讓測試通過(review 以反例驗證過)
{
  const lines = ps1.split(/\r?\n/);
  const start = lines.findIndex((l) =>
    /^\s*\$settings\s*=\s*New-ScheduledTaskSettingsSet/.test(l),
  );
  let stmt = '';
  for (let i = start; i >= 0 && i < lines.length; i++) {
    const code = lines[i].replace(/#.*$/, '');
    stmt += `${code}\n`;
    if (!/`\s*$/.test(code)) break;
  }
  check(
    '情境1b($settings 敘述帶 -StartWhenAvailable,排除註解)',
    /-StartWhenAvailable/.test(stmt),
  );
}

// 情境2:「完成頁」必須同時講「隨機」和「補跑」。範圍限定在 renderDone
// 函式本體 —— setup.js 其他地方(如表單 hint)本來就有「補跑」字樣,
// 全檔比對會讓完成頁漏寫但書時測試仍過(test review 發現)
{
  const start = setupJs.indexOf('function renderDone');
  const end = setupJs.indexOf('\nfunction ', start + 1);
  const renderDone = start >= 0 ? setupJs.slice(start, end > 0 ? end : undefined) : '';
  check(
    '情境2(setup 完成頁含隨機+補跑但書)',
    /隨機時間/.test(renderDone) && /補跑/.test(renderDone),
  );
}

// 情境3:說明.txt 的「完成後」段落(步驟 4 到下一個小節)要有具體時段示例
// 與補跑但書,使用者才對得上自己的設定
{
  const start = readme.indexOf('4. 完成後');
  const end = readme.indexOf('●', Math.max(start, 0));
  const step4 = start >= 0 ? readme.slice(start, end > 0 ? end : undefined) : '';
  check(
    '情境3(說明.txt 完成後段落含隨機時段+補跑但書)',
    /一小時內的隨機時間/.test(step4) && /補跑/.test(step4),
  );
}

// 情境4:帳密聲明過寬問題(review 發現)不得回歸 —— 三個語義子句都要在:
// 只存本機 secrets.json、僅用於登入兩網站、不進通知/發行包
check(
  '情境4(說明.txt 帳密聲明已修正)',
  !/不會上傳到任何地方/.test(readme) &&
    /只會存在自己電腦的 secrets\.json/.test(readme) &&
    /只會用來登入/.test(readme) &&
    /不會出現在通知訊息/.test(readme) &&
    /不會被打包/.test(readme),
);

if (failed) {
  console.error(`\n❌ ${failed} 項失敗`);
  process.exit(1);
}
console.log('\n✅ 全部通過');
