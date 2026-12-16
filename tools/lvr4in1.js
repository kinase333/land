// ==========================================
// 🏘️ 實價登錄 四合一自動下載（買賣／租賃／預售屋／預售屋建案）
//    在 https://lvr.land.moi.gov.tw/ 任一頁的主控台貼一次即可。
//    程式開「工作視窗」→ 切到對應分頁 → 設條件 → 搜尋 → 在結果頁逐縣市（或逐區）抓取，直接存 JSON。
//    ・買賣、租賃：每區一個檔（例：買賣_臺北市中正區.json）
//    ・預售屋、預售屋建案：每縣市一個檔（例：預售屋_臺北市.json）；預售屋可合併「解約註記」
//    ・可勾選要跑的類別、縣市、交易標的；面板可拖曳/縮小、進度條、暫停/停止、續傳
// ==========================================
(() => {

const LS_KEY = 'lvr_all_in_one_v1';
const CITY_LIST = [
    ['A','臺北市'],['F','新北市'],['C','基隆市'],['H','桃園市'],['O','新竹市'],['J','新竹縣'],['K','苗栗縣'],
    ['B','臺中市'],['M','南投縣'],['N','彰化縣'],['P','雲林縣'],['I','嘉義市'],['Q','嘉義縣'],['D','臺南市'],
    ['E','高雄市'],['T','屏東縣'],['G','宜蘭縣'],['U','花蓮縣'],['V','臺東縣'],['X','澎湖縣'],['W','金門縣'],['Z','連江縣'],
];
// 四種查詢的設定
const CATS = [
    { key: 'biz',        name: '買賣',       tab: '#pills-sale-tab',       level: 'town', typeKind: 'ptype', defaultTypes: ['房地', '土地', '建物', '車位'] },
    { key: 'rent',       name: '租賃',       tab: '#pills-rent-tab',       level: 'town', typeKind: 'rent',  defaultTypes: ['整棟(戶)出租', '分層出租', '獨立套房', '分租套房', '分租雅房'] },
    { key: 'sale',       name: '預售屋',     tab: '#pills-presale-tab',    level: 'city', typeKind: 'ptype', defaultTypes: ['房地', '建物', '車位'], cancelMerge: true },
    { key: 'saleRemark', name: '預售屋建案', tab: '#pills-saleremark-tab', level: 'city', typeKind: null,    defaultTypes: [] },
];
const TIMING = {
    cityWait: 4000,        // 切換縣市後等待鄉鎮選單載入 (ms)
    townWait: 2000,        // 切換鄉鎮後等待 (ms)
    maxWaitSec: 180,       // 單次查詢最長等待秒數
    fallbackAfterSec: 8,   // 看到網址但攔不到內容時，幾秒後改用網址自行下載
    retry: 1,              // 逾時後重試次數
    gapAfterSave: 1500,    // 每次存檔後休息 (ms)
};
const TARGET = /\/SERVICE\/QueryPrice\//i;

const delay = (ms) => new Promise(r => setTimeout(r, ms));
const norm = (s) => (s || '').replace(/\s/g, '').replace(/台/g, '臺');
const safeName = (s) => s.replace(/[\\/:*?"<>|\s]/g, '_');
async function waitFor(fn, ms, step = 300) {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = fn(); if (v) return v; } catch (e) {} await delay(step); }
    return null;
}
const catOf = (k) => CATS.find(c => c.key === k);

// ---------- 設定與進度（存在瀏覽器，重新貼上仍保留） ----------
const store = Object.assign({
    cats: ['biz', 'rent', 'sale', 'saleRemark'],
    cities: CITY_LIST.map(c => c[0]),
    startYear: 101, startMonth: 1,
    checkCancel: true,
    skipExisting: true,
    subFolders: true,
    rareFont: true,        // 同時下載罕字字型
    types: {},             // { biz: { '房地': true }, rent: { '分租套房': true } ... }
    done: [],              // 'biz:臺北市中正區'
}, (() => { try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { return {}; } })());
const persist = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) {} };
// 交易標的預設：買賣/預售屋全勾；租賃全不勾（= 網站預設不限）
const wantType = (cat, label) => {
    const v = (store.types[cat] || {})[label];
    if (v !== undefined) return v;
    return cat !== 'rent';
};
const setType = (cat, label, v) => { (store.types[cat] = store.types[cat] || {})[label] = v; persist(); };

const st = window.__lvrAll = {
    running: false, paused: false, stopped: false,
    waiter: null, token: 0,
    doneSet: new Set(store.done),
    saved: [], skipped: [], dirHandle: null,
    startTime: 0, frame: null, W: null, curCat: null,
};

// ==========================================
// 🎨 控制面板
// ==========================================
['_lvr_all_panel', '_lvr_all_frame', '_lvr_one_panel', '_lvr_pre_panel', '_lvr_work_frame', '_lvr_pre_frame'].forEach(id => document.getElementById(id)?.remove());

const panel = document.createElement('div');
panel.id = '_lvr_all_panel';
panel.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;background:#1e293b;color:#f8fafc;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.5);font-family:sans-serif;font-size:13px;width:450px;line-height:1.5;';
const btnCss = (bg) => `background:${bg};color:#fff;border:none;padding:7px 10px;border-radius:4px;cursor:pointer;font-size:13px;flex:1;`;
const boxCss = 'background:#0f172a;border:1px solid #475569;border-radius:6px;padding:8px 10px;margin-bottom:8px;';
const CAT_COLOR = { biz: '#ef4444', rent: '#d97706', sale: '#14b8a6', saleRemark: '#a855f7' };
panel.innerHTML = `
  <div id="_lva_head" style="cursor:move;padding:9px 14px;background:#0f172a;border-radius:8px 8px 0 0;display:flex;justify-content:space-between;align-items:center;user-select:none;">
    <span style="font-weight:bold;font-size:14px;">🏘️ 實價登錄 四合一自動下載</span>
    <span>
      <button id="_lva_min" title="縮小/展開" style="background:#334155;color:#fff;border:none;width:24px;height:22px;border-radius:4px;cursor:pointer;">–</button>
      <button id="_lva_close" title="關閉" style="background:#334155;color:#fff;border:none;width:24px;height:22px;border-radius:4px;cursor:pointer;">✕</button>
    </span>
  </div>
  <div id="_lva_body" style="padding:10px 14px;max-height:calc(100vh - 80px);overflow-y:auto;">
    <div id="_lva_settings">
      <div style="${boxCss}display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button id="_lva_folder" style="${btnCss('#0f766e')}flex:none;">📁 選擇存檔資料夾</button>
        <span id="_lva_folder_name" style="color:#fbbf24;font-size:12px;word-break:break-all;">尚未選擇（未選則用一般下載）</span>
        <label style="cursor:pointer;flex-basis:100%;"><input id="_lva_sub" type="checkbox"> 各類別存到子資料夾（買賣／租賃／預售屋／預售屋建案）</label>
      </div>

      <div style="${boxCss}">
        <div style="display:flex;justify-content:space-between;"><b>查詢類別</b>
          <span><a id="_lva_catall" style="color:#38bdf8;cursor:pointer;">全選</a> <a id="_lva_catnone" style="color:#38bdf8;cursor:pointer;margin-left:6px;">全不選</a></span></div>
        <div id="_lva_cats"></div>
      </div>

      <details id="_lva_city_det" style="${boxCss}">
        <summary style="cursor:pointer;"><b>縣市</b> <span id="_lva_city_sum" style="color:#94a3b8;"></span>
          <a id="_lva_all" style="color:#38bdf8;cursor:pointer;margin-left:10px;">全選</a>
          <a id="_lva_none" style="color:#38bdf8;cursor:pointer;margin-left:6px;">全不選</a>
        </summary>
        <div id="_lva_cities" style="display:grid;grid-template-columns:repeat(4,1fr);gap:2px 6px;margin-top:6px;"></div>
      </details>

      <div style="${boxCss}">
        <b>期間</b>：民國 <input id="_lva_sy" type="number" min="101" style="width:52px;"> 年
        <input id="_lva_sm" type="number" min="1" max="12" style="width:40px;"> 月 ～ 最新月份
        <div style="color:#94a3b8;font-size:12px;">買賣/預售屋＝交易期間、租賃＝訂約日期、預售屋建案＝申報備查期間（起迄皆符合才列出）</div>
      </div>

      <label style="display:block;cursor:pointer;margin-bottom:4px;"><input id="_lva_skip" type="checkbox"> 略過資料夾中已存在的檔案（續傳）</label>
      <label style="display:block;cursor:pointer;margin-bottom:8px;"><input id="_lva_font" type="checkbox"> 同時下載各縣市「罕字字型」（存到「罕字字型」資料夾，儀表板顯示罕字用）</label>
    </div>

    <div id="_lva_status1" style="color:#fbbf24;font-weight:bold;">準備中...</div>
    <div id="_lva_status2" style="color:#38bdf8;font-size:12px;word-break:break-all;">&nbsp;</div>
    <div id="_lva_status3" style="color:#94a3b8;font-size:12px;margin-bottom:6px;">&nbsp;</div>
    <div style="background:#334155;height:10px;border-radius:5px;overflow:hidden;margin-bottom:4px;">
      <div id="_lva_bar" style="background:#22c55e;width:0%;height:100%;transition:width .3s;"></div>
    </div>
    <div style="display:flex;justify-content:space-between;color:#94a3b8;font-size:12px;margin-bottom:8px;">
      <span id="_lva_pct">0%</span><span id="_lva_eta"></span>
    </div>

    <div id="_lva_btns" style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;"></div>

    <details>
      <summary style="cursor:pointer;color:#94a3b8;">執行紀錄</summary>
      <div id="_lva_log" style="background:#0f172a;border-radius:4px;padding:6px;height:170px;overflow-y:auto;font-family:Consolas,monospace;font-size:11px;white-space:pre-wrap;margin-top:4px;"></div>
    </details>
  </div>`;
document.body.appendChild(panel);
const $ = (id) => document.getElementById(id);

// 拖曳、縮小、關閉
(() => {
    const head = $('_lva_head');
    let sx, sy, ox, oy, dragging = false;
    head.addEventListener('mousedown', (e) => {
        if (e.target.tagName === 'BUTTON') return;
        dragging = true;
        const r = panel.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
        panel.style.right = 'auto'; panel.style.left = ox + 'px'; panel.style.top = oy + 'px';
        if (st.frame) st.frame.style.pointerEvents = 'none';
        e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        panel.style.left = Math.min(Math.max(0, ox + e.clientX - sx), innerWidth - 80) + 'px';
        panel.style.top = Math.min(Math.max(0, oy + e.clientY - sy), innerHeight - 30) + 'px';
    });
    document.addEventListener('mouseup', () => { dragging = false; if (st.frame) st.frame.style.pointerEvents = ''; });
})();
$('_lva_min').onclick = () => {
    const b = $('_lva_body'); const hide = b.style.display !== 'none';
    b.style.display = hide ? 'none' : 'block';
    $('_lva_min').textContent = hide ? '+' : '–';
};
$('_lva_close').onclick = () => {
    if (st.running && !confirm('程式仍在執行，關閉會停止抓取（已完成的會保留），確定嗎？')) return;
    st.stopped = true; panel.remove(); st.frame?.remove();
};

// 資料夾
$('_lva_folder').onclick = async () => {
    if (!window.showDirectoryPicker) { alert('此瀏覽器不支援選資料夾，將使用一般下載'); return; }
    try {
        st.dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        $('_lva_folder_name').textContent = `✅ ${st.dirHandle.name}`;
        $('_lva_folder_name').style.color = '#86efac';
        log(`📁 存檔資料夾：${st.dirHandle.name}`);
    } catch (e) {}
};

// 查詢類別（含各自的標的勾選）
function renderCats() {
    const box = $('_lva_cats');
    box.innerHTML = '';
    CATS.forEach(c => {
        const wrap = document.createElement('div');
        wrap.style.cssText = `border-left:3px solid ${CAT_COLOR[c.key]};padding:3px 0 3px 8px;margin-top:5px;`;
        const unit = c.level === 'town' ? '每區一檔' : '每縣市一檔';
        wrap.innerHTML = `<label style="cursor:pointer;font-weight:bold;"><input type="checkbox" data-cat="${c.key}" ${store.cats.includes(c.key) ? 'checked' : ''}> ${c.name}</label>
            <span style="color:#94a3b8;font-size:12px;">（${unit}）</span>
            <div data-types="${c.key}" style="display:flex;flex-wrap:wrap;gap:0 12px;font-size:12px;"></div>
            ${c.cancelMerge ? `<label style="cursor:pointer;font-size:12px;display:block;"><input id="_lva_cancel" type="checkbox" ${store.checkCancel ? 'checked' : ''}> 合併「預售屋解約註記」（每縣市多查一次補漏）</label>` : ''}
            ${c.key === 'rent' ? '<div style="color:#94a3b8;font-size:11px;">租賃類型全不勾＝不限（網站預設）</div>' : ''}`;
        box.appendChild(wrap);
        renderTypes(c.key, c.defaultTypes);
    });
    box.querySelectorAll('input[data-cat]').forEach(i => i.onchange = () => {
        setCatAll(i.dataset.cat, i.checked);   // 大類勾/取消 → 細項一起連動
        store.cats = CATS.map(c => c.key).filter(k => box.querySelector(`input[data-cat="${k}"]`).checked); persist();
    });
    const cc = $('_lva_cancel');
    if (cc) cc.onchange = () => { store.checkCancel = cc.checked; if (cc.checked) checkCat('sale'); persist(); };
}
// 設定某一大類的所有細項
function setCatAll(cat, on) {
    const box = document.querySelector(`#_lva_cats [data-types="${cat}"]`);
    if (box) box.querySelectorAll('label').forEach(l => {
        const lb = norm(l.textContent);
        const cb = l.querySelector('input');
        if (cb) { cb.checked = on; setType(cat, lb, on); }
    });
    if (cat === 'sale') { store.checkCancel = on; const cc = $('_lva_cancel'); if (cc) cc.checked = on; }
    persist();
}
// 勾了細項就自動勾上它的大類
function checkCat(cat) {
    const i = document.querySelector(`#_lva_cats input[data-cat="${cat}"]`);
    if (i && !i.checked) { i.checked = true; store.cats = CATS.map(c => c.key).filter(k => document.querySelector(`#_lva_cats input[data-cat="${k}"]`).checked); persist(); }
}
function renderTypes(cat, labels) {
    const box = document.querySelector(`#_lva_cats [data-types="${cat}"]`);
    if (!box) return;
    box.innerHTML = labels.length ? '<span style="color:#94a3b8;">標的：</span>' : '';
    labels.forEach(lb => {
        const l = document.createElement('label');
        l.style.cssText = 'cursor:pointer;white-space:nowrap;';
        l.innerHTML = `<input type="checkbox" ${wantType(cat, lb) ? 'checked' : ''}> ${lb}`;
        l.querySelector('input').onchange = (e) => { setType(cat, lb, e.target.checked); if (e.target.checked) checkCat(cat); };
        box.appendChild(l);
    });
}
renderCats();
$('_lva_catall').onclick = () => { CATS.forEach(c => setCatAll(c.key, true)); store.cats = CATS.map(c => c.key); persist(); renderCats(); };
$('_lva_catnone').onclick = () => { CATS.forEach(c => setCatAll(c.key, false)); store.cats = []; persist(); renderCats(); };

// 縣市
const cityBox = $('_lva_cities');
CITY_LIST.forEach(([code, name]) => {
    const lb = document.createElement('label');
    lb.style.cssText = 'cursor:pointer;white-space:nowrap;';
    lb.innerHTML = `<input type="checkbox" value="${code}" ${store.cities.includes(code) ? 'checked' : ''}> ${name}`;
    cityBox.appendChild(lb);
});
function syncCities() {
    store.cities = CITY_LIST.map(c => c[0]).filter(c => cityBox.querySelector(`input[value="${c}"]`).checked);
    persist();
    $('_lva_city_sum').textContent = `（已選 ${store.cities.length}/${CITY_LIST.length}）`;
}
cityBox.addEventListener('change', syncCities);
$('_lva_all').onclick = (e) => { e.preventDefault(); cityBox.querySelectorAll('input').forEach(i => i.checked = true); syncCities(); };
$('_lva_none').onclick = (e) => { e.preventDefault(); cityBox.querySelectorAll('input').forEach(i => i.checked = false); syncCities(); };
syncCities();

// 其他設定
$('_lva_sy').value = store.startYear;
$('_lva_sm').value = store.startMonth;
$('_lva_skip').checked = store.skipExisting;
$('_lva_sub').checked = store.subFolders;
$('_lva_font').checked = store.rareFont;
['_lva_sy', '_lva_sm', '_lva_skip', '_lva_sub', '_lva_font'].forEach(id => $(id).addEventListener('change', () => {
    store.startYear = Number($('_lva_sy').value) || 101;
    store.startMonth = Number($('_lva_sm').value) || 1;
    store.skipExisting = $('_lva_skip').checked;
    store.subFolders = $('_lva_sub').checked;
    store.rareFont = $('_lva_font').checked;
    persist();
}));

// 狀態
function log(msg, color) {
    const box = $('_lva_log');
    if (box) {
        const line = document.createElement('div');
        line.textContent = `${new Date().toLocaleTimeString()} ${msg}`;
        if (color) line.style.color = color;
        box.appendChild(line);
        while (box.childNodes.length > 500) box.removeChild(box.firstChild);
        box.scrollTop = box.scrollHeight;
    }
    console.log(msg);
}
const setStatus = (n, text) => { const el = $('_lva_status' + n); if (el) el.textContent = text; };
const fmtTime = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}時${m}分` : `${m}分${s % 60}秒`; };
function setProgress(frac) {
    const pct = Math.max(0, Math.min(100, frac * 100));
    if ($('_lva_bar')) $('_lva_bar').style.width = pct.toFixed(1) + '%';
    if ($('_lva_pct')) $('_lva_pct').textContent = pct.toFixed(1) + '%';
    if (st.startTime && frac > 0.002 && $('_lva_eta')) {
        const el = (Date.now() - st.startTime) / 1000;
        $('_lva_eta').textContent = `已執行 ${fmtTime(el)}｜預估剩餘 ${fmtTime(el / frac - el)}`;
    }
}
const updateCounts = () => setStatus(3, `本次存檔 ${st.saved.length} 檔｜跳過 ${st.skipped.length} 項｜累計完成 ${st.doneSet.size} 項`);
function setButtons(defs) {
    const box = $('_lva_btns'); box.innerHTML = '';
    defs.forEach(([text, color, fn, full]) => {
        const b = document.createElement('button');
        b.textContent = text; b.style.cssText = btnCss(color) + (full ? 'flex-basis:100%;' : '');
        b.onclick = fn; box.appendChild(b);
    });
}

// ==========================================
// 🔧 頁面操作工具
// ==========================================
const strictShown = (e) => !!e && e.getClientRects().length > 0;
function isShown(el) {
    if (!el) return false;
    const vis = (e) => e && e.getClientRects().length > 0 && e.ownerDocument.defaultView.getComputedStyle(e).visibility !== 'hidden';
    return vis(el) || vis(el.parentElement);
}
const optTexts = (sel) => Array.from(sel.options).map(o => norm(o.text));
const numOf = (o) => Number(norm(o && o.text));
const isYearSel = (s) => optTexts(s).includes('101');
const isMonthSel = (s) => { const t = optTexts(s); const n = t.map(Number).filter(x => !isNaN(x)); return !t.includes('101') && n.length >= 1 && n.length <= 12 && Math.max(...n) <= 12 && n.includes(1); };
const selText = (s) => s ? norm(s.options[s.selectedIndex]?.text) : '?';
const realTown = (o) => o.value && o.value.trim() !== '' && !/鄉鎮市區|全部|請選擇/.test(o.text);
function setSelect(sel, matcher, force) {
    if (!sel) return false;
    const opt = Array.from(sel.options).find(matcher);
    if (!opt) return false;
    if (force || sel.value !== opt.value) {
        sel.value = opt.value;
        const win = sel.ownerDocument.defaultView;
        if (win.jQuery) win.jQuery(sel).trigger('change');
        else sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    }
    return true;
}
async function setCheck(cb, want) {
    if (!cb || cb.checked === want) return;
    try { cb.click(); } catch (e) {}
    await delay(150);
    if (cb.checked !== want) {
        cb.checked = want;
        const win = cb.ownerDocument.defaultView;
        if (win.jQuery) win.jQuery(cb).trigger('change');
        else cb.dispatchEvent(new win.Event('change', { bubbles: true }));
    }
}
function labelOf(cb) {
    const doc = cb.ownerDocument;
    let l = cb.id && doc.querySelector(`label[for="${cb.id}"]`);
    if (!l) l = cb.closest('label');
    return l ? norm(l.innerText || l.textContent) : '';
}
function inScope(anchor, selector, pred, need) {
    let el = anchor && anchor.parentElement;
    while (el) {
        const c = Array.from(el.querySelectorAll(selector)).filter(pred);
        if (c.length >= need) return c;
        el = el.parentElement;
    }
    return [];
}
// 找畫面上看得到的標的勾選框
function findTypeBoxes(doc, cat) {
    const c = catOf(cat), map = new Map();
    if (!c.typeKind) return map;
    let cbs;
    if (c.typeKind === 'rent') cbs = Array.from(doc.querySelectorAll('input[type=checkbox][name=rent_type]'));
    else cbs = Array.from(doc.querySelectorAll('input[type=checkbox]')).filter(cb => /^(房地|土地|建物|車位)/.test(labelOf(cb)));
    cbs.forEach(cb => { const lb = labelOf(cb); if (lb && isShown(cb) && !map.has(lb)) map.set(lb, cb); });
    return map;
}
async function applyTypes(map, cat) {
    for (const [lb, cb] of map) await setCheck(cb, wantType(cat, lb));
    const on = Array.from(map).filter(([, cb]) => cb.checked).map(([lb]) => lb);
    return on.length ? on.join('、') : (cat === 'rent' ? '不限' : '（全部未勾）');
}
async function applyPeriod(ys, ms, ye, me) {
    if (!(ys && ms && ye && me)) return '（無期間選單，沿用首頁設定）';
    const maxY = Math.max(...Array.from(ye.options).map(numOf).filter(n => !isNaN(n)));
    const endWasMax = numOf(ye.options[ye.selectedIndex]) === maxY;
    const minY = Math.min(...Array.from(ys.options).map(numOf).filter(n => !isNaN(n)));
    setSelect(ys, o => numOf(o) === Math.max(store.startYear, minY));
    await delay(300);
    setSelect(ms, o => numOf(o) === store.startMonth);
    setSelect(ye, o => numOf(o) === maxY);
    await delay(500);
    if (!endWasMax) {
        const maxM = Math.max(...Array.from(me.options).map(numOf).filter(n => !isNaN(n)));
        setSelect(me, o => numOf(o) === maxM);
    }
    return `${selText(ys)}年${selText(ms)}月 ～ ${selText(ye)}年${selText(me)}月`;
}

// ==========================================
// 🕵️ 攔截器：回傳內容交給「目前等待中的查詢」
// ==========================================
function deliver(token, text) {
    const w = st.waiter;
    if (!w || w.token !== token) return;
    if (text == null || text.length === 0) return;
    st.waiter = null;
    w.resolve(text);
}
function installHook(W) {
    if (W.__lvrAllHooked) return;
    W.__lvrAllHooked = true;
    const XP = W.XMLHttpRequest.prototype;
    const origOpen = XP.open, origSend = XP.send;
    XP.open = function (method, url, ...rest) { this.__lvrUrl = String(url); return origOpen.call(this, method, url, ...rest); };
    XP.send = function (...args) {
        if (this.__lvrUrl && TARGET.test(this.__lvrUrl) && st.waiter) {
            const token = st.waiter.token;
            this.addEventListener('load', async () => {
                try {
                    const t = this.responseType;
                    let text;
                    if (t === '' || t === 'text') text = this.responseText;
                    else if (t === 'json') text = JSON.stringify(this.response);
                    else if (this.response && typeof this.response.text === 'function') text = await this.response.text();
                    else if (this.response && this.response.byteLength !== undefined) text = new TextDecoder().decode(this.response);
                    deliver(token, text);
                } catch (e) {}
            });
        }
        return origSend.apply(this, args);
    };
    const origFetch = W.fetch;
    W.fetch = async function (input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const token = TARGET.test(url) && st.waiter && !(init && init.__lvrSelf) ? st.waiter.token : null;
        const res = await origFetch.call(this, input, init);
        if (token !== null) res.clone().text().then(t => deliver(token, t)).catch(() => {});
        return res;
    };
}

// 執行一次查詢，回傳 JSON 文字；失敗回傳 null
async function queryOnce(label) {
    const W = st.W, D = W.document;
    installHook(W);
    for (let attempt = 0; attempt <= TIMING.retry; attempt++) {
        if (st.stopped) return null;
        if (attempt) log(`🔄 重試：${label}`);
        W.performance.clearResourceTimings();
        const token = ++st.token;
        const result = new Promise(resolve => { st.waiter = { token, resolve }; });
        if (typeof W.loadQueryPrice2 === 'function') W.loadQueryPrice2();
        else { const b = D.querySelector('a[onclick*="loadQueryPrice2"]'); if (b) b.click(); else log('⚠️ 找不到 loadQueryPrice2', '#f87171'); }

        let text = null, urlSeenAt = null, fallbackTried = false;
        for (let sec = 0; sec < TIMING.maxWaitSec && text === null && !st.stopped; sec++) {
            text = await Promise.race([result, delay(1000).then(() => null)]);
            if (text !== null) break;
            setStatus(2, `${label}：等待伺服器回傳… ${sec + 1} 秒`);
            const e = W.performance.getEntriesByType('resource').find(x => TARGET.test(x.name));
            if (urlSeenAt === null && e) urlSeenAt = sec;
            if (urlSeenAt !== null && !fallbackTried && sec - urlSeenAt >= TIMING.fallbackAfterSec) {
                fallbackTried = true;
                try {
                    log(`🔁 備援下載：${label}`);
                    const res = await W.fetch(e.name, { credentials: 'include', __lvrSelf: true });
                    deliver(token, await res.text());
                } catch (err) { log('⚠️ 備援下載失敗', '#f87171'); }
            }
        }
        if (st.waiter && st.waiter.token === token) st.waiter = null;
        if (text !== null) return text;
    }
    return null;
}

// 預售屋：進階條件「預售屋解約註記」
async function setCancelMode(on) {
    const D = st.W.document;
    const qb41 = D.querySelector('#QB41');
    if (!qb41) { if (on) log('⚠️ 找不到 [預售屋解約註記]（#QB41）', '#fbbf24'); return false; }
    if (on) {
        const toggle = D.querySelector('#menuToggle');
        if (toggle && !toggle.classList.contains('active')) { toggle.click(); await delay(1000); }
    }
    if (qb41.checked !== on) {
        qb41.checked = on;
        qb41.dispatchEvent(new (D.defaultView.Event)('change', { bubbles: true }));
        await delay(500);
    }
    return true;
}
const KEY_FIELDS = ['city', 'town', 'a', 'bn', 'bu', 'e', 'tp', 'f', 's', 'cp', 'v'];
const keyOf = (r) => KEY_FIELDS.map(k => r[k] ?? '').join('|');
function mergeCancel(general, cancel) {
    const idx = new Map();
    general.forEach(r => idx.set(keyOf(r), r));
    let filled = 0, added = 0, already = 0;
    for (const c of cancel) {
        const g = idx.get(keyOf(c));
        if (g) { if (!g.cinfo && c.cinfo) { g.cinfo = c.cinfo; filled++; } else already++; }
        else { general.push(c); idx.set(keyOf(c), c); added++; }
    }
    return { filled, added, already };
}

// ==========================================
// 📁 存檔
// ==========================================
const fileNameOf = (cat, tag) => `${catOf(cat).name}_${safeName(tag)}.json`;
async function targetDir(cat) {
    if (!st.dirHandle) return null;
    if (!store.subFolders) return st.dirHandle;
    return st.dirHandle.getDirectoryHandle(catOf(cat).name, { create: true });
}
async function fileExists(cat, tag) {
    if (!st.dirHandle) return false;
    try { await (await targetDir(cat)).getFileHandle(fileNameOf(cat, tag)); return true; } catch (e) { return false; }
}
async function saveFile(cat, fileName, text, type = 'application/json;charset=utf-8') {
    const blob = text instanceof Blob ? text : new Blob([text], { type });
    const dir = cat ? await targetDir(cat) : st.dirHandle;
    if (dir) {
        const fh = await dir.getFileHandle(fileName, { create: true });
        const w = await fh.createWritable(); await w.write(blob); await w.close();
    } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none'; a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    return blob.size;
}
async function saveResult(cat, tag, text, note = '') {
    let count = '';
    try { const j = JSON.parse(text); if (Array.isArray(j)) count = `${j.length} 筆`; } catch (e) {}
    const size = await saveFile(cat, fileNameOf(cat, tag), text);
    const mb = (size / 1024 / 1024).toFixed(2);
    st.doneSet.add(`${cat}:${tag}`); store.done = Array.from(st.doneSet); persist();
    st.saved.push(`${catOf(cat).name}\t${fileNameOf(cat, tag)}\t${mb} MB\t${count}${note}`);
    log(`💾 [${catOf(cat).name}] ${tag}　${mb} MB　${count}${note}`, '#86efac');
    updateCounts();
}

// ==========================================
// 🪟 工作視窗：首頁切分頁 → 設條件 → 搜尋 → 結果頁
// ==========================================
const isListWin = (W) => { try { return /list\.jsp/i.test(W.location.pathname) && !!W.document.querySelector('#l_city2'); } catch (e) { return false; } };

async function openCategory(cat, firstCity) {
    const c = catOf(cat);
    setStatus(1, `🪟 ${c.name}：載入首頁…`);
    if (!st.frame) {
        st.frame = document.createElement('iframe');
        st.frame.id = '_lvr_all_frame';
        st.frame.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:2147483000;background:#fff;';
        document.body.appendChild(st.frame);
    }
    const frame = st.frame;
    try { if (frame.contentDocument) frame.contentDocument.__lvrOld = true; } catch (e) {}
    frame.src = '/jsp/index.jsp?_t=' + Date.now();
    const D = await waitFor(() => {
        const d = frame.contentDocument; if (!d || d.__lvrOld) return null;
        const s = d.querySelector('#p_city'); return s && s.options.length > 5 && d.readyState === 'complete' ? d : null;
    }, 45000);
    if (!D) { log('❌ 工作視窗載入首頁失敗', '#f87171'); return false; }
    await delay(1500);

    const tab = D.querySelector(c.tab);
    if (!tab) { log(`❌ 找不到「${c.name}查詢」分頁`, '#f87171'); return false; }
    tab.click();
    await delay(1800);
    log(`📑 已切換到「${norm(tab.innerText)}」`);

    if (cat === 'sale') await setCheck(D.querySelector('#QB41'), false);
    const typeMap = findTypeBoxes(D, cat);
    if (typeMap.size) log(`☑️ 首頁標的：${await applyTypes(typeMap, cat)}`);
    const period = await applyPeriod(D.querySelector('#p_startY'), D.querySelector('#p_startM'), D.querySelector('#p_endY'), D.querySelector('#p_endM'));
    log(`📅 期間：${period}`);

    // 縣市＋第一個區（首頁區域必填；結果頁會再切換）
    const pCity = D.querySelector('#p_city');
    let townOk = false;
    for (let t = 1; t <= 3 && !townOk; t++) {
        if (t > 1) {
            log(`🔄 首頁鄉鎮選單未載入，重選縣市（第 ${t} 次）`);
            const other = Array.from(pCity.options).find(o => o.value && o.value !== firstCity);
            if (other) { setSelect(pCity, o => o === other, true); await delay(2500); }
        }
        setSelect(pCity, o => o.value === firstCity, true);
        townOk = !!(await waitFor(() => Array.from(D.querySelector('#p_town').options).some(realTown), 12000));
    }
    if (townOk) {
        await delay(400);
        setSelect(D.querySelector('#p_town'), realTown, true);
        log(`📍 首頁已選：${selText(pCity)} ${selText(D.querySelector('#p_town'))}`);
    } else {
        const opts = Array.from(D.querySelector('#p_town').options).map(o => `${o.value}=${norm(o.text)}`).join(' | ');
        log(`⚠️ 首頁鄉鎮選單仍未載入（目前選項：${opts || '無'}），改為不選區直接搜尋`, '#fbbf24');
    }
    await delay(700);

    const form = D.querySelector('#main_form') || D;
    const btns = Array.from(form.querySelectorAll('a,button')).filter(e => norm(e.innerText) === '搜尋');
    const btn = btns.find(e => strictShown(e) && e.getAttribute('go_type') === 'list') || btns.find(strictShown) || btns[0];
    if (!btn) { log('❌ 找不到搜尋按鈕', '#f87171'); return false; }
    setStatus(1, `🔎 ${c.name}：搜尋中，等待結果頁…`);
    btn.click();

    let ok = await waitFor(() => isListWin(frame.contentWindow) && frame.contentDocument.querySelector('#l_city2').options.length > 5, 20000, 500);
    if (!ok) {
        try {
            const d = frame.contentDocument;
            const tips = Array.from(d.querySelectorAll('.invalid-tooltip,.jBox-content,.modal.show,.swal2-popup')).filter(strictShown).map(e => norm(e.innerText)).filter(Boolean);
            const invalid = Array.from(d.querySelectorAll('#main_form :invalid')).map(e => e.id || e.name);
            if (tips.length || invalid.length) log(`⚠️ 頁面提示：${tips.join('；') || '無'}｜未通過欄位：${invalid.join(',') || '無'}`, '#fbbf24');
        } catch (e) {}
        ok = await waitFor(() => isListWin(frame.contentWindow) && frame.contentDocument.querySelector('#l_city2').options.length > 5, 40000, 500);
    }
    if (!ok) { log('❌ 等不到結果頁（按「👁 顯示/隱藏工作視窗」看畫面並截圖給 Claude）', '#f87171'); return false; }
    st.W = frame.contentWindow;
    installHook(st.W);
    await delay(3000);
    log(`✅ ${c.name}：已進入結果頁`);
    return true;
}

// 結果頁：每個縣市套用標的與期間
async function applyOnList(cat, first) {
    const D = st.W.document;
    const typeMap = findTypeBoxes(D, cat);
    if (typeMap.size) {
        renderTypes(cat, Array.from(typeMap.keys()));
        const on = await applyTypes(typeMap, cat);
        if (first) log(`☑️ 結果頁標的：${on}`);
    }
    const city = D.querySelector('#l_city2');
    const years = inScope(city, 'select', isYearSel, 2);
    const months = inScope(city, 'select', isMonthSel, 2);
    if (years.length >= 2 && months.length >= 2) {
        const p = await applyPeriod(years[0], months[0], years[1], months[1]);
        if (first) log(`📅 結果頁期間：${p}`);
    }
}

// ==========================================
// ⏯ 按鈕
// ==========================================
async function checkPause() { while (st.paused && !st.stopped) await delay(500); return st.stopped; }
function runningButtons() {
    setButtons([
        [st.paused ? '▶ 繼續' : '⏸ 暫停', st.paused ? '#16a34a' : '#f59e0b', () => {
            st.paused = !st.paused; log(st.paused ? '⏸ 暫停（目前這筆查完後停住）' : '▶ 繼續'); runningButtons();
        }],
        ['⏹ 停止', '#ef4444', () => {
            if (!confirm('確定停止？已完成的會保留，下次可續傳。')) return;
            st.stopped = true; st.paused = false; log('⏹ 收到停止指令');
        }],
        ['👁 顯示/隱藏工作視窗', '#475569', () => { if (st.frame) st.frame.style.visibility = st.frame.style.visibility === 'hidden' ? 'visible' : 'hidden'; }, true],
    ]);
}
function idleButtons(first) {
    setButtons([
        [first ? '▶ 開始抓取' : '🔁 再跑一次（略過已完成）', '#c0392b', () => runAll(), true],
        [`🗑 清除續傳紀錄（${st.doneSet.size} 項）`, '#475569', () => {
            if (!confirm('清除後會重抓（勾選「略過已存在檔案」時，資料夾已有的仍會略過），確定嗎？')) return;
            st.doneSet.clear(); store.done = []; persist(); log('🗑 已清除續傳紀錄'); idleButtons(first); updateCounts();
        }],
    ]);
}

// ==========================================
// 🚀 主流程
// ==========================================
async function isDone(cat, tag) {
    if (st.doneSet.has(`${cat}:${tag}`)) return '已完成過';
    if (store.skipExisting && await fileExists(cat, tag)) {
        st.doneSet.add(`${cat}:${tag}`); store.done = Array.from(st.doneSet); persist();
        return '資料夾已有檔案';
    }
    return '';
}

// 逐區（買賣、租賃）
async function runTownLevel(cat, cityName, setProg) {
    const D = st.W.document;
    const towns = Array.from(D.querySelector('#l_town2')?.options || []).filter(realTown).map(o => ({ value: o.value, name: norm(o.text) }));
    if (!towns.length) { log(`⚠️ ${cityName} 鄉鎮清單是空的`, '#f87171'); st.skipped.push(`${catOf(cat).name} ${cityName}（無鄉鎮清單）`); return; }
    for (let ti = 0; ti < towns.length; ti++) {
        if (await checkPause()) return;
        const town = towns[ti], tag = `${cityName}${town.name}`;
        setProg(ti / towns.length);
        setStatus(1, `【${catOf(cat).name}】${cityName} ▶ ${town.name}（${ti + 1}/${towns.length}）`);
        const why = await isDone(cat, tag);
        if (why) { log(`⏭️ ${why}：${catOf(cat).name} ${tag}`); continue; }
        setSelect(D.querySelector('#l_town2'), o => o.value === town.value, true);
        await delay(TIMING.townWait);
        const text = await queryOnce(`${catOf(cat).name} ${tag}`);
        if (text === null) { if (!st.stopped) { log(`⚠️ 逾時：${tag}`, '#fbbf24'); st.skipped.push(`${catOf(cat).name} ${tag}`); updateCounts(); } continue; }
        try { await saveResult(cat, tag, text); } catch (e) { log(`❌ 存檔失敗：${tag}　${e.message}`, '#f87171'); st.skipped.push(`${catOf(cat).name} ${tag}（存檔失敗）`); }
        await delay(TIMING.gapAfterSave);
    }
}

// 整縣市（預售屋、預售屋建案）；若結果頁沒有「全部區域」選項，就逐區查再合併
async function queryWholeCity(cat, cityName) {
    const D = st.W.document;
    const town = D.querySelector('#l_town2');
    const allOpt = town && Array.from(town.options).find(o => !realTown(o));
    if (!town || allOpt) {
        if (allOpt) setSelect(town, o => o === allOpt, true);
        await delay(800);
        return queryOnce(`${catOf(cat).name} ${cityName}`);
    }
    // 沒有「全部」：逐區合併
    const towns = Array.from(town.options).filter(realTown);
    log(`ℹ️ ${cityName} 結果頁無「全部區域」，改為逐區查詢後合併（${towns.length} 區）`);
    let all = [];
    for (const t of towns) {
        if (st.stopped) return null;
        setSelect(town, o => o.value === t.value, true);
        await delay(TIMING.townWait);
        const txt = await queryOnce(`${catOf(cat).name} ${cityName}${norm(t.text)}`);
        if (txt === null) return null;
        try { const j = JSON.parse(txt); if (Array.isArray(j)) all = all.concat(j); } catch (e) { return null; }
    }
    return JSON.stringify(all);
}

async function runCityLevel(cat, cityName) {
    setStatus(1, `【${catOf(cat).name}】${cityName}`);
    if (cat === 'sale') await setCancelMode(false);
    const genText = await queryWholeCity(cat, cityName);
    if (genText === null) { if (!st.stopped) { log(`⚠️ 逾時：${catOf(cat).name} ${cityName}`, '#fbbf24'); st.skipped.push(`${catOf(cat).name} ${cityName}`); updateCounts(); } return; }
    let outText = genText, note = '';
    if (cat === 'sale' && store.checkCancel && !st.stopped) {
        let general = null;
        try { general = JSON.parse(genText); } catch (e) {}
        if (Array.isArray(general) && await setCancelMode(true)) {
            const cText = await queryWholeCity(cat, cityName + '（解約）');
            await setCancelMode(false);
            if (cText === null) { note = '｜解約查詢逾時，僅存一般資料'; st.skipped.push(`預售屋 ${cityName}（解約）`); }
            else {
                try {
                    const cancel = JSON.parse(cText);
                    const m = mergeCancel(general, cancel);
                    note = `｜解約 ${cancel.length} 筆（已含 ${m.already}、補 ${m.filled}、新增 ${m.added}）`;
                    if (m.filled || m.added) outText = JSON.stringify(general);
                } catch (e) { note = '｜解約資料解析失敗'; }
            }
        }
    }
    try { await saveResult(cat, cityName, outText, note); } catch (e) { log(`❌ 存檔失敗：${cityName}　${e.message}`, '#f87171'); st.skipped.push(`${catOf(cat).name} ${cityName}（存檔失敗）`); }
    await delay(TIMING.gapAfterSave);
}

// 罕字字型：網站以 /woff/{縣市代碼}.woff 顯示地址中的造字
async function downloadRareFonts(cities) {
    let dir = null;
    if (st.dirHandle) { try { dir = await st.dirHandle.getDirectoryHandle('罕字字型', { create: true }); } catch (e) {} }
    let ok = 0, skip = 0;
    for (const code of cities) {
        const fname = `${code}.woff`;
        try {
            if (dir) { try { await dir.getFileHandle(fname); skip++; continue; } catch (e) {} }
            const res = await fetch(`/woff/${code}.woff`, { credentials: 'include' });
            if (!res.ok) { log(`⚠️ 罕字字型 ${fname}：HTTP ${res.status}`, '#fbbf24'); continue; }
            const blob = await res.blob();
            if (dir) { const fh = await dir.getFileHandle(fname, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close(); }
            else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; document.body.appendChild(a); a.click(); a.remove(); }
            ok++;
        } catch (e) { log(`⚠️ 罕字字型 ${fname} 下載失敗：${e.message}`, '#fbbf24'); }
    }
    log(`🔤 罕字字型：下載 ${ok} 個${skip ? `、已存在 ${skip} 個` : ''}`);
}

async function runAll() {
    const cats = CATS.map(c => c.key).filter(k => store.cats.includes(k));
    const cities = store.cities.slice();
    if (!cats.length) { alert('請至少勾選一個查詢類別'); return; }
    if (!cities.length) { alert('請至少勾選一個縣市'); return; }
    if (!st.dirHandle && !confirm('尚未選擇存檔資料夾，將使用一般下載（每個檔一個下載，Chrome 可能詢問是否允許多個下載）。確定繼續？')) return;

    st.running = true; st.stopped = false; st.paused = false;
    st.saved = []; st.skipped = [];
    st.startTime = Date.now();
    $('_lva_city_det').open = false;
    $('_lva_settings').style.pointerEvents = 'none'; $('_lva_settings').style.opacity = '.55';
    runningButtons();
    log(`🚀 開始：${cats.map(k => catOf(k).name).join('、')}｜${cities.length} 個縣市`);
    if (store.rareFont) await downloadRareFonts(cities);

    for (let k = 0; k < cats.length && !st.stopped; k++) {
        const cat = cats[k], c = catOf(cat);
        st.curCat = cat;
        log(`=============== ${c.name} ===============`, CAT_COLOR[cat]);

        // 這一類全部都完成了就不必開頁面
        let pending = false;
        for (const code of cities) {
            const cityName = CITY_LIST.find(x => x[0] === code)[1];
            if (c.level === 'city' ? !(await isDone(cat, cityName)) : true) { pending = true; break; }
        }
        if (!pending) { log(`⏭️ ${c.name} 全部已完成，略過`); continue; }

        let opened = await openCategory(cat, cities[0]);
        if (!opened && !st.stopped) { log(`🔄 ${c.name}：重新開啟一次`); opened = await openCategory(cat, cities[0]); }
        if (!opened) { st.skipped.push(`${c.name}（無法進入結果頁）`); updateCounts(); continue; }

        for (let ci = 0; ci < cities.length; ci++) {
            if (await checkPause()) break;
            const code = cities[ci], cityName = CITY_LIST.find(x => x[0] === code)[1];
            const setProg = (f) => setProgress((k + (ci + f) / cities.length) / cats.length);
            setProg(0);

            if (c.level === 'city') {
                const why = await isDone(cat, cityName);
                if (why) { log(`⏭️ ${why}：${c.name} ${cityName}`); continue; }
            }
            const D = st.W.document;
            if (!setSelect(D.querySelector('#l_city2'), o => o.value === code, true)) {
                log(`⚠️ 結果頁找不到縣市 ${cityName}`, '#fbbf24'); st.skipped.push(`${c.name} ${cityName}（找不到縣市）`); continue;
            }
            log(`── ${c.name}｜${cityName}`, '#c084fc');
            await delay(TIMING.cityWait);
            await applyOnList(cat, ci === 0);

            if (c.level === 'town') await runTownLevel(cat, cityName, setProg);
            else await runCityLevel(cat, cityName);
        }
    }

    st.running = false;
    try { if (st.W && st.curCat === 'sale') await setCancelMode(false); } catch (e) {}
    const lines = [
        `執行時間：${new Date(st.startTime).toLocaleString()} ～ ${new Date().toLocaleString()}`,
        `類別：${cats.map(k => catOf(k).name).join('、')}`,
        `本次存檔 ${st.saved.length} 檔，跳過 ${st.skipped.length} 項${st.stopped ? '（手動停止）' : ''}`,
        '', '【存檔】', ...st.saved,
        '', '【跳過／逾時】', ...st.skipped,
    ];
    try { await saveFile(null, `實價登錄_執行紀錄_${new Date().toISOString().slice(0, 10)}.txt`, lines.join('\n'), 'text/plain;charset=utf-8'); } catch (e) {}

    $('_lva_settings').style.pointerEvents = ''; $('_lva_settings').style.opacity = '';
    if (!st.stopped) setProgress(1);
    setStatus(1, st.stopped ? '⏹ 已停止（已完成的下次會自動略過）' : '🎉 全部完成！');
    setStatus(2, st.skipped.length ? `有 ${st.skipped.length} 項逾時或失敗，可按「再跑一次」只補缺的` : '已輸出執行紀錄檔');
    updateCounts();
    log(st.stopped ? '⏹ 已停止' : '🎉 全部完成', '#86efac');
    idleButtons(false);
}

// ==========================================
// ▶️ 初始畫面
// ==========================================
setStatus(1, '勾選類別與縣市後按「開始抓取」');
setStatus(2, '只要貼這一次，過程中請不要重新整理頁面');
updateCounts();
idleButtons(true);
log(`面板已載入｜續傳紀錄 ${st.doneSet.size} 項`);

})();
