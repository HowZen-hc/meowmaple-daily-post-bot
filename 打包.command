#!/bin/bash
# 在 Mac 上打包發行給朋友的 zip。雙擊即可，或於終端機執行。
# 產出：dist/貓貓谷每日推文.zip（含 node_modules，朋友端零安裝、免網路）
set -euo pipefail
cd "$(dirname "$0")"

NAME="貓貓谷每日推文"
OUT="dist"
STAGE="${OUT}/${NAME}"

echo "== 清理舊的打包 =="
rm -rf "${STAGE}" "${OUT}/${NAME}.zip"
mkdir -p "${STAGE}"

echo "== 複製必要檔案 =="
# 程式與設定
cp daily-post.js check-credentials.js notify.js setup.js register-task.ps1 unregister-task.ps1 run-hidden.vbs config.js "${STAGE}"/
cp package.json package-lock.json "${STAGE}"/
# 朋友端的雙擊啟動器與說明
cp "① 設定.bat" "② 立即測試.bat" "③ 移除.bat" "④ 檢查帳密.bat" "說明.txt" "${STAGE}"/
# Windows cmd 需要 CRLF 換行，否則 .bat 一開就閃退；保險起見打包時強制正規化
for b in "${STAGE}"/*.bat; do perl -i -pe 's/\r?\n/\r\n/' "$b"; done
# PowerShell 5.1 在繁中系統會用 Big5 讀無 BOM 的 .ps1，中文註解會弄壞解析；
# 強制加 UTF-8 BOM + CRLF，PowerShell 才會正確以 UTF-8 讀取
for p in "${STAGE}"/*.ps1; do
  perl -i -pe 's/\r?\n/\r\n/' "$p"
  perl -0777 -i -pe 's/^\xEF\xBB\xBF//; $_ = "\xEF\xBB\xBF" . $_' "$p"
done
# .vbs 保持純 ASCII（wscript 用 ANSI 讀檔）+ CRLF
for v in "${STAGE}"/*.vbs; do
  perl -i -pe 's/\r?\n/\r\n/' "$v"
done

# 依賴（Mac 上安裝的 node_modules 可直接在 Windows 用；唯一原生檔 fsevents 為
# macOS 專用的 optional 依賴，本專案未使用，Windows 會自動略過）
echo "== 複製 node_modules（約 15M）=="
cp -R node_modules "${STAGE}"/node_modules
rm -rf "${STAGE}"/node_modules/fsevents 2>/dev/null || true

# 可攜版 Node
if [ -f node.exe ]; then
  echo "== 複製 node.exe =="
  cp node.exe "${STAGE}"/
else
  echo "❌ 找不到 node.exe（Windows 可攜版 Node）——缺了它朋友端完全無法執行，打包中止。"
  echo "   請到 https://nodejs.org 下載 Windows Binary (.zip)，解壓後把裡面的"
  echo "   node.exe 放進本專案根目錄，再重跑一次打包。"
  exit 1
fi

echo "== 安全檢查：確認機密沒被打包 =="
FAIL=0
for f in secrets.json secrets.candidate.json .env .env.example .git .claude logs screenshots config.example.js; do
  if [ -e "${STAGE}/${f}" ]; then echo "❌ 不該出現：${f}"; FAIL=1; fi
done
if [ "${FAIL}" = "1" ]; then echo "打包中止。"; exit 1; fi
echo "   OK（config.js 含 webhook 為刻意保留，僅私下傳給朋友）"

# 用 Python 壓縮：非 ASCII 檔名會自動設 UTF-8 旗標，Windows 才不會變亂碼
echo "== 壓縮（UTF-8 檔名）=="
python3 - "${OUT}" "${NAME}" <<'PY'
import os, sys, zipfile
out, name = sys.argv[1], sys.argv[2]
stage = os.path.join(out, name)
zpath = os.path.join(out, name + ".zip")
with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk(stage):
        dirs.sort(); files.sort()
        for f in files:
            full = os.path.join(root, f)
            if os.path.islink(full) and not os.path.exists(full):
                continue  # 跳過斷掉的 symlink
            # 平放:zip 根目錄直接是檔案,不再包一層資料夾。Windows「解壓縮全部」
            # 本來就會用 zip 檔名建一層資料夾,zip 內再帶一層會變雙層巢狀,
            # 使用者容易更新到外層空殼(需求單 2026-08-07-zip-flat-structure)
            z.write(full, os.path.relpath(full, stage))
print(f"  size={os.path.getsize(zpath)/1048576:.1f}M")
PY

rm -rf "${STAGE}"
echo ""
echo "✅ 完成：${OUT}/${NAME}.zip"
echo "   私下傳給朋友即可，請勿上傳到公開網路（內含 Discord webhook）。"
