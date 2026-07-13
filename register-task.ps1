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

  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
    -Settings $settings -Description '每日自動推文' -Force | Out-Null

  Write-Output 'OK'
}
catch {
  Write-Error $_.Exception.Message
  exit 1
}
