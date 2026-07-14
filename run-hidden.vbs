' Launch daily-post.js with a fully hidden window.
' Used by the scheduled task so Interactive-logon tasks never flash a CMD box.
' Keep this file ASCII-only: wscript reads .vbs in the ANSI codepage.
Option Explicit
Dim fso, sh, dir, node, code
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
node = dir & "\node.exe"
If Not fso.FileExists(node) Then node = "node"
' 0 = hidden window, True = wait so Task Scheduler tracks completion/timeout
' Pass node's exit code through so the scheduler records failures, not always 0
code = sh.Run("""" & node & """ """ & dir & "\daily-post.js""", 0, True)
WScript.Quit code
