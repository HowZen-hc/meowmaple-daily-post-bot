# 註冊 Windows 工作排程：每天固定時間跑 daily-post.js，跑完自己結束。
# 由 setup.js 呼叫，也可手動：powershell -ExecutionPolicy Bypass -File register-task.ps1 -Hour 9
param([ValidateRange(0, 23)][int]$Hour = 9)

$ErrorActionPreference = 'Stop'
try {
  $root    = $PSScriptRoot
  $vbs     = Join-Path $root 'run-hidden.vbs'
  $taskName = '貓貓谷每日推文'

  # 透過 wscript + VBS 以「完全隱藏視窗」啟動 node：
  # S4U 註冊失敗退回 Interactive 時，排程觸發才不會在桌面閃出 CMD 視窗。
  # （node.exe 缺檔時退回 PATH 上的 node 的邏輯在 run-hidden.vbs 內。）
  $time = '{0:D2}:00' -f $Hour
  $action  = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`"" -WorkingDirectory $root
  $trigger = New-ScheduledTaskTrigger -Daily -At $time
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
