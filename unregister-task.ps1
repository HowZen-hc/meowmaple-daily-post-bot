# 移除每日推文的 Windows 工作排程。由「③ 移除.bat」呼叫。
$ErrorActionPreference = 'Stop'
$taskName = '貓貓谷每日推文'
try {
  $t = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($t) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output 'REMOVED'
  }
  else {
    Write-Output 'NOTFOUND'
  }
}
catch {
  Write-Error $_.Exception.Message
  exit 1
}
