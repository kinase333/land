# 實價登錄洞察（手機版）

## 為什麼 3GB 也能放上 GitHub
手機版**不放原始 JSON**，只放桌面版事先算好的統計結果（中位數、筆數、報告表格、抽樣地圖點），全國資料通常只有 5～15MB。

| GitHub 限制 | 數值 | 本方案 |
|---|---|---|
| 單一檔案（網頁上傳） | 25MB | 每檔通常 < 5MB，超過時桌面版會警告 |
| 單一檔案（git） | 100MB | ✔ |
| GitHub Pages 網站 | 約 1GB | ✔ |

## 第一次上架（全程用瀏覽器，不用裝軟體）
1. 用桌面版 `實價登錄_洞察儀表板.html` 讀入全部 JSON。
2. 按右上角「📱 手機版資料包」（或在「資料」分頁），選一個空資料夾 → 會產生 `data/`（還有 `fonts/`，如果有罕字字型的話）。
3. 把本包的 `index.html` 放進同一個資料夾，結構如下：
   ```
   index.html
   data/meta.json、agg_biz.json …
   fonts/A.woff …（有罕字字型才有）
   ```
4. 到 GitHub → New repository（建議名稱 `lvr-mobile`）→ Create。
5. 在 repo 頁面點「Add file → Upload files」，把 **index.html、data 資料夾、fonts 資料夾** 一起拖進去 → Commit changes。
6. 到 Settings → Pages → Source 選「Deploy from a branch」，Branch 選 `main`、資料夾選 `/ (root)` → Save。
7. 等 1～2 分鐘，網址會是 `https://你的帳號.github.io/lvr-mobile/`，用手機打開後「加入主畫面」就像 App。

## 每月更新
桌面版重新匯出資料包 → GitHub 進到 `data` 資料夾 → Upload files 把新檔拖進去覆蓋 → Commit。手機重新整理即可看到新資料。

## ⚠️ 注意
- **免費帳號的 Pages 網站是公開的**，任何拿到網址的人都看得到。實價登錄本身是公開資料沒問題；但「例行報告」是否可以公開，請先確認。不行的話，匯出時取消勾選「包含例行報告」。
- 本包內附的 `data/` 是**隨機示範資料**，只是讓您先看看效果；正式上架前請用桌面版匯出的檔案覆蓋。
- 直接在電腦上雙擊 index.html 開啟時，瀏覽器會擋住讀檔，畫面上會出現「選擇資料夾」按鈕，選這個資料夾即可。
