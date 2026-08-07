# 註冊 Windows 工作排程：每天在設定時間後隨機延遲 0–59 分執行 daily-post.js，跑完自己結束。
# 由 setup.js 呼叫，也可手動：powershell -ExecutionPolicy Bypass -File register-task.ps1 -Hour 9
param([ValidateRange(0, 23)][int]$Hour = 9)

$ErrorActionPreference = 'Stop'
try {
  $root    = $PSScriptRoot
  $vbs     = Join-Path $root 'run-hidden.vbs'
  $taskName = '貓貓谷每日推文'

  # 解除「從網路下載」安全標記（Mark of the Web）：zip 下載解壓後每個檔案都帶標記，
  # 排程啟動 node.exe 時 Windows 會跳出「是否要執行？」警告視窗擋住背景執行。
  # 在這裡一次解除，之後排程觸發就完全無聲無息。
  Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue |
    Unblock-File -ErrorAction SilentlyContinue
  # 關鍵檔案逐一確認：這幾個沒解除成功，排程觸發時就會跳出警告視窗；
  # 失敗不中止註冊，但輸出 WARN 讓 setup.js 留下紀錄
  foreach ($name in @('node.exe', 'run-hidden.vbs', 'daily-post.js')) {
    $f = Join-Path $root $name
    if (Test-Path -LiteralPath $f) {
      try { Unblock-File -LiteralPath $f -ErrorAction Stop }
      catch { Write-Output "WARN: unblock failed for ${name}: $($_.Exception.Message)" }
    }
  }

  # 透過 wscript + VBS 以「完全隱藏視窗」啟動 node：
  # S4U 註冊失敗退回 Interactive 時，排程觸發才不會在桌面閃出 CMD 視窗。
  # （node.exe 缺檔時退回 PATH 上的 node 的邏輯在 run-hidden.vbs 內。）
  $time = '{0:D2}:00' -f $Hour
  $action  = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`"" -WorkingDirectory $root
  # RandomDelay:每天觸發時由排程器重抽 0–59 分延遲,錯開多台機器同時打論壇。
  # 不能在程式內 sleep:排程有 15 分鐘執行上限,RandomDelay 發生在啟動前不受限
  $trigger = New-ScheduledTaskTrigger -Daily -At $time -RandomDelay (New-TimeSpan -Minutes 59)
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable `
                -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
                -ExecutionTimeLimit (New-TimeSpan -Minutes 15)

  # 用 S4U「不論使用者是否登入都執行」→ 工作在背景 session 執行，不會跳出 CMD 視窗
  # （搭配 headless 瀏覽器，整個過程看不到）。少數環境不允許 S4U 時，退回互動式
  # （會顯示視窗）以確保仍能註冊成功。
  try {
    $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
      -Settings $settings -Principal $principal -Description '每日自動推文' -Force | Out-Null
  }
  catch {
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
      -Settings $settings -Description '每日自動推文' -Force | Out-Null
  }

  Write-Output 'OK'
}
catch {
  Write-Error $_.Exception.Message
  exit 1
}
