# 註冊 Windows 工作排程：每天固定時間跑 daily-post.js，跑完自己結束。
# 由 setup.js 呼叫，也可手動：powershell -ExecutionPolicy Bypass -File register-task.ps1 -Hour 9
param([ValidateRange(0, 23)][int]$Hour = 9)

$ErrorActionPreference = 'Stop'
try {
  $root    = $PSScriptRoot
  $nodeExe = Join-Path $root 'node.exe'
  $script  = Join-Path $root 'daily-post.js'
  $taskName = '貓貓谷每日推文'

  if (-not (Test-Path $nodeExe)) {
    # 資料夾沒有可攜版 node.exe 時，退回系統 PATH 上的 node
    $nodeExe = 'node'
  }

  $time = '{0:D2}:00' -f $Hour
  $action  = New-ScheduledTaskAction -Execute $nodeExe -Argument "`"$script`"" -WorkingDirectory $root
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
