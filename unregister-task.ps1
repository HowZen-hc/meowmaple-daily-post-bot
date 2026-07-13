# 移除每日推文的 Windows 工作排程。由「③ 移除.bat」呼叫。
$ErrorActionPreference = 'Stop'
$taskName = '貓貓谷每日推文'
try {
  $t = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($t) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output '排程已移除。若要完全清除，把整個資料夾丟到垃圾桶即可。'
  }
  else {
    Write-Output '沒有找到排程（可能尚未設定過，或已經移除）。'
  }
  Write-Output '此視窗將自動關閉。'
}
catch {
  Write-Output '移除失敗，請把這個視窗截圖、回報給提供工具的人；按任意鍵可關閉視窗。'
  Write-Error $_.Exception.Message
  exit 1
}
