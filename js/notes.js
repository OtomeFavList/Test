// Notes 模式 UI 交互层：模块二树形笔记（游戏 / 日期 / 路线 / 记录）、筛选、记录编辑器、截图、关联、表情弹窗；
// 导出面板、备份入口、全局开关、悬浮滚动按钮沿用既有绑定。
import {
  gameTemplateList,
  getCombinedGameList,
  findGameById,
  getWebImageUrl,
  renderGameSelectItem,
  getEffectiveCharList,
  getCharShowHide,
  getCharNameList,
  getCharDisplayName,
  getAvailableCharImages,
  getTodayDateStr
} from "./main.js";
import NotesDB from "./notes-db.js";
import NotesBackup from "./notes-backup.js";
import NotesCloud from "./notes-cloud.js";
import { renderNotesExport } from "./notes-canvas-render.js";

// ---------- 常量清单 ----------
const RECORD_TYPES = [
  { key: "immediate", label: "即时感想" },
  { key: "plot", label: "剧情节点" },
  { key: "emotion", label: "情感发展" },
  { key: "heartbeat", label: "心动瞬间" },
  { key: "ending", label: "结局" },
  { key: "quote", label: "摘录" },
  { key: "question", label: "疑问" },
  { key: "foreshadow", label: "伏笔" },
  { key: "forecast", label: "预测" }
];

const PLOT_CATEGORIES = ["转折", "重要事件", "高潮", "反转", "意外展开", "矛盾冲突", "矛盾化解", "重要信息", "揭秘", "变化"];
const EMOTION_CATEGORIES = ["初遇", "重逢", "亲近", "熟悉", "好感", "深化", "信任", "暧昧", "矛盾冲突", "矛盾化解", "成长", "告白", "结局"];
const WORLDVIEW = ["现代", "近现代", "架空", "奇幻", "历史", "古代", "末世", "童话", "神话", "改编", "科幻"];
const GENRE = ["日常", "青春校园", "都市", "悬疑", "冒险", "推理", "职场", "恐怖", "战争"];
const ATMOSPHERE = ["喜剧", "悲剧", "治愈", "黑暗", "轻松", "欢乐", "压抑", "浪漫", "温馨", "荒诞", "史诗感"];
const RELATIONS = ["兄妹", "姐弟", "亲属", "朋友", "同事", "同学", "师生", "上下级", "婚约者", "搭档", "伙伴", "主从", "对手", "同盟", "宿敌", "青梅竹马"];

// 心情表情：按类别分组（弹窗里一组一行、自动换行，不显示分类名），组内去重排序
const MOOD_GROUPS = [
  ["😊", "😌", "🙂", "😇", "🤗", "😋", "🥰", "🥳", "🥹", "✨", "😆", "😂", "🤣", "😎"],
  ["🤩", "😲", "😮", "😯", "🤭", "🤔", "🧐", "🤨", "😧", "😵", "😵‍💫", "🫢", "🫪", "🫠", "😏"],
  ["😭", "😢", "😔", "🥺", "😞", "🙁", "☹️", "🥲", "😥", "🤕", "💔", "😖", "😓", "😟", "😩"],
  ["😣", "😡", "😠", "😤", "🙄", "😒", "😑", "😶", "😐", "🤡", "😫", "🤐", "😪", "😴", "🤧", "🥵", "🥱", "🤤", "🥶"],
  ["😨", "😱", "😰", "😦", "🫤", "🫩", "😬", "😮‍💨", "😳", "😅"]
];
const MOOD_EMOJIS = [...new Set(MOOD_GROUPS.flat())];

// 每类记录的字段布局：true 表示启用该控件；字符串表示文本框字段名
const RECORD_LAYOUT = {
  immediate:   { mood: true, favorite: true, shot: true, text: "text" },
  plot:        { category: PLOT_CATEGORIES, mood: true, star: true, favorite: true, shot: true, text: "text" },
  emotion:    { category: EMOTION_CATEGORIES, mood: true, star: true, favorite: true, shot: true, text: "text" },
  heartbeat:  { heart: true, favorite: true, shot: true, text: "text" },
  ending:     { endingName: true, mood: true, star: true, favorite: true, shot: true, text: "text" },
  quote:      { mood: true, star: true, favorite: true, shot: true, quote: "quote", impression: "impression" },
  question:   { firstPos: true, question: true, answerPos: true, answer: true, solved: true, star: true, favorite: true, shot: true, text: "text" },
  foreshadow: { firstPos: true, guess: true, recyclePos: true, actual: true, success: true, recovered: true, star: true, favorite: true, shot: true, text: "text" },
  forecast:   { guess: true, actual: true, success: true, star: true, favorite: true, shot: true, text: "text" }
};

const STAR_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.8 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z'/></svg>";
const HEART_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 21s-7.5-4.9-9.8-9.2C.6 8.6 2.4 5 5.7 5c2 0 3.4 1.1 4.3 2.4L12 9.3l2-1.9C14.9 6.1 16.3 5 18.3 5c3.3 0 5.1 3.6 3.5 6.8C19.5 16.1 12 21 12 21z'/></svg>";

// ---------- 运行态 ----------
let notesDoc = null;
let uiFilter = null;
const foldSet = new Set();
let notesAddTarget = null; // { kind: 'game' | 'route', gameId, dateId, routeId }
let activeMoodRecordId = null;
let activeLinkRecordId = null;
let saveTimer = null;
let notesInited = false;

function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

function todayStr() {
  if (typeof getTodayDateStr === "function") return getTodayDateStr();
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------- 持久化 ----------
async function loadDoc() {
  notesDoc = await NotesDB.getMainDoc();
  normalizeDoc(notesDoc);
  uiFilter = Object.assign({}, notesDoc.settings);
}

function normalizeDoc(doc) {
  if (!doc || !Array.isArray(doc.games)) return;
  doc.games.forEach((g) => {
    g.dates = Array.isArray(g.dates) ? g.dates : [];
    g.localFilter = Object.assign({ dateFrom: "", dateTo: "", routeChar: "", selectedTypes: [] }, g.localFilter || {});
    g.dates.forEach((d) => {
      d.routes = Array.isArray(d.routes) ? d.routes : [];
      d.routes.forEach((r) => {
        r.records = Array.isArray(r.records) ? r.records : [];
        r.records.forEach(normalizeRecord);
      });
    });
  });
}

function normalizeRecord(rec) {
  rec.mood = Array.isArray(rec.mood) ? rec.mood : [];
  rec.links = Array.isArray(rec.links) ? rec.links : [];
  rec.star = Number(rec.star) || 0;
  rec.heart = Number(rec.heart) || 0;
  rec.favorite = !!rec.favorite;
  rec.shot = rec.shot || "";
  ["text", "quote", "impression", "question", "answer", "endingName", "firstPos", "answerPos", "guess", "recyclePos", "actual", "category"].forEach((k) => {
    if (rec[k] == null) rec[k] = "";
  });
  if (rec.success === undefined) rec.success = false;
  if (rec.solved === undefined) rec.solved = false;
  if (rec.recovered === undefined) rec.recovered = false;
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await NotesDB.putMainDoc(notesDoc);
      NotesCloud.markDirty().catch(() => {});
    } catch (err) {
      console.error("[notes] 保存失败", err);
      alert("保存失败：" + (err.message || err));
    }
  }, 300);
}

function persistSettings() {
  notesDoc.settings = Object.assign({}, notesDoc.settings, uiFilter);
  scheduleSave();
}

function toggleList(list, key) {
  return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
}

// ---------- 树定位 ----------
function findGame(gameId) { return notesDoc.games.find((g) => g.id === gameId); }
function findDate(game, dateId) { return (game.dates || []).find((d) => d.id === dateId); }
function findRoute(date, routeId) { return (date.routes || []).find((r) => r.id === routeId); }
function findRecord(route, recordId) { return (route.records || []).find((r) => r.id === recordId); }

function locateDate(dateId) {
  for (const g of notesDoc.games) {
    const d = findDate(g, dateId);
    if (d) return d;
  }
  return null;
}

function locateRoute(routeId) {
  for (const g of notesDoc.games) for (const d of g.dates || []) {
    const r = findRoute(d, routeId);
    if (r) return r;
  }
  return null;
}

function locateRecord(recordId) {
  for (const g of notesDoc.games) for (const d of g.dates || []) for (const r of d.routes || []) {
    const rec = findRecord(r, recordId);
    if (rec) return { game: g, date: d, route: r, record: rec };
  }
  return null;
}

function gameIdOfDate(dateId) {
  for (const g of notesDoc.games) if ((g.dates || []).some((d) => d.id === dateId)) return g.id;
  return null;
}

function recordLabel(record) {
  const t = (RECORD_TYPES.find((x) => x.key === record.type) || {}).label || record.type;
  const excerpt = record.text || record.quote || record.question || record.guess || record.endingName || "";
  return excerpt ? `${t} · ${excerpt.slice(0, 18)}` : t;
}

// ---------- 筛选 ----------
function recordMatchesFilter(record, route, date, game, filter) {
  const f = filter || uiFilter;
  if (f.selectedTypes && f.selectedTypes.length && !f.selectedTypes.includes(record.type)) return false;
  if (f.moodFilter && f.moodFilter.length) {
    if (!(record.mood || []).some((m) => f.moodFilter.includes(m))) return false;
  }
  if (f.starFilter && record.star !== Number(f.starFilter)) return false;
  if (f.heartFilter && record.heart !== Number(f.heartFilter)) return false;
  if (f.favoriteOnly && !record.favorite) return false;
  if (f.shotOnly && !record.shot) return false;
  if (f.dateId && date.id !== f.dateId) return false;
  if (f.routeChar && route.id !== f.routeChar) return false;
  if (f.gameId && game.id !== f.gameId) return false;
  if (f.dateFrom && (date.dateStr || "") < f.dateFrom) return false;
  if (f.dateTo && (date.dateStr || "") > f.dateTo) return false;
  return true;
}

function filteredTree(filter) {
  const f = filter || uiFilter;
  return notesDoc.games
    .filter((g) => !f.gameId || g.id === f.gameId)
    .map((g) => {
      const lf = g.localFilter || {};
      const dates = (g.dates || [])
        .filter((d) => !(f.dateFrom || lf.dateFrom) || d.dateStr >= (lf.dateFrom || f.dateFrom))
        .filter((d) => !(f.dateTo || lf.dateTo) || d.dateStr <= (lf.dateTo || f.dateTo))
        .map((d) => {
          const routes = (d.routes || [])
            .filter((r) => !f.routeChar && !lf.routeChar ? true : (f.routeChar ? r.id === f.routeChar : r.id === lf.routeChar))
            .map((r) => ({
              ...r,
              records: (r.records || []).filter((rec) => {
                if (!recordMatchesFilter(rec, r, d, g, f)) return false;
                if (lf.selectedTypes && lf.selectedTypes.length && !lf.selectedTypes.includes(rec.type)) return false;
                return true;
              })
            }));
          return { ...d, routes };
        })
        .filter((d) => d.routes.length || (!f.routeChar && !lf.routeChar && d.routes.length === 0));
      return { ...g, dates };
    });
}

// ---------- 渲染 ----------
function renderNotes() {
  const container = $("#notes-list-container");
  if (!container) return;
  populateTopSelects();
  populateChips();
  if (!notesDoc.games.length) {
    container.innerHTML = `<div class="notes-empty-hint">还没有记录，点击上方「+ 添加游戏」开始。</div>`;
    return;
  }
  container.innerHTML = filteredTree().map(renderGameBlock).join("");
}

function populateTopSelects() {
  const gameSel = $('[data-filter="gameId"]');
  if (gameSel) {
    const cur = uiFilter.gameId || "";
    gameSel.innerHTML = `<option value="">全部游戏</option>` +
      [...notesDoc.games].sort((a, b) => (a.gameName || "").localeCompare(b.gameName || "", "zh-CN"))
        .map((g) => `<option value="${g.id}">${escapeHtml(g.gameName)}</option>`).join("");
    gameSel.value = cur;
  }
  const roleSel = $('[data-filter="routeChar"]');
  if (roleSel) {
    const seen = new Map();
    notesDoc.games.forEach((g) => (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => seen.set(r.id, r.charName || "共通线"))));
    roleSel.innerHTML = `<option value="">全部路线</option>` +
      [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1], "zh-CN"))
        .map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");
    roleSel.value = uiFilter.routeChar || "";
  }
}

function renderGameBlock(game) {
  const gameOpen = !foldSet.has("g:" + game.id);
  const totalRecords = countGameRecords(game);
  const totalFav = countGameFavorites(game);
  const cover = game.cover ? getWebImageUrl(game.cover) : "";
  return `
  <div class="notes-game-block" data-game-id="${game.id}">
    <div class="notes-game-header">
      <button class="notes-fold-btn" data-fold="g:${game.id}">${gameOpen ? "▼" : "▲"}</button>
      ${cover ? `<img class="notes-game-cover" src="${cover}" alt="">` : ""}
      <div class="notes-game-title">
        <span class="notes-game-name">${escapeHtml(game.gameName)}</span>
        <span class="notes-game-meta">${totalRecords} 条记录 · ${totalFav} 收藏点</span>
      </div>
      <button class="notes-del-btn" data-del-game="${game.id}">×</button>
    </div>
    ${gameOpen ? `
      <div class="notes-game-meta-row">
        <input class="notes-field-input" type="date" data-game-field="startDate" value="${game.startDate || ""}" placeholder="开始日期">
        <input class="notes-field-input" type="date" data-game-field="endDate" value="${game.endDate || ""}" placeholder="结束日期">
        <input class="notes-field-input" data-game-field="duration" value="${escapeHtml(game.duration || "")}" placeholder="时长">
        <span class="notes-field-label">全通</span>
        <div class="notes-yn-group">
          <button class="notes-yn-btn ${game.fullRoute === true ? "active" : ""}" data-game-yn="fullRoute" data-yn="yes">是</button>
          <button class="notes-yn-btn ${game.fullRoute === false ? "active" : ""}" data-game-yn="fullRoute" data-yn="no">否</button>
        </div>
      </div>
      ${renderGameFilterRow(game)}
      <div class="notes-game-completion">
        <label class="notes-check"><input type="checkbox" data-game-field="completed" ${game.completed ? "checked" : ""}> 游戏已完成</label>
        ${game.completed ? renderGameCompletion(game) : ""}
      </div>
      <div class="notes-date-list">
        ${game.dates.map((d) => renderDateBlock(d, game)).join("") || `<div class="notes-empty-hint">暂无日期</div>`}
      </div>
      <div class="notes-center-row">
        <button class="notes-add-btn" data-add-date="${game.id}">+ 添加日期</button>
      </div>
    ` : ""}
  </div>`;
}

function renderGameFilterRow(game) {
  const lf = game.localFilter || {};
  return `
  <div class="notes-game-filter-row">
    <input class="notes-field-input" type="date" data-game-local-filter="dateFrom" value="${lf.dateFrom || ""}">
    <span class="notes-filter-sep">-</span>
    <input class="notes-field-input" type="date" data-game-local-filter="dateTo" value="${lf.dateTo || ""}">
    <select class="notes-field-select" data-game-local-filter="routeChar">
      <option value="">全部路线</option>${routeOptions(game)}
    </select>
  </div>
  <div class="notes-filter-chips" data-game-local-types="${game.id}">
    ${RECORD_TYPES.map((t) => `<button class="notes-add-chip ${(lf.selectedTypes || []).includes(t.key) ? "active" : ""}" data-game-local-type="${t.key}">${t.label}</button>`).join("")}
  </div>`;
}

function renderGameCompletion(game) {
  return `
  <div class="notes-completion-grid">
    ${comboHtml("worldview", WORLDVIEW, game.worldview, "世界观")}
    ${comboHtml("genre", GENRE, game.genre, "题材")}
    ${comboHtml("atmosphere", ATMOSPHERE, game.atmosphere, "故事氛围")}
    <input class="notes-field-input" data-game-field="themeText" value="${escapeHtml(game.themeText || "")}" placeholder="主题（可空）">
    <div class="notes-rating-row">
      <span class="notes-rating-label">评分</span>${renderRating("star", game.star || 0, "game", game.id)}
      <span class="notes-rating-label">喜爱度</span>${renderRating("heart", game.heart || 0, "game", game.id)}
    </div>
    <textarea class="notes-field-textarea" data-game-field="review" placeholder="通关感想">${escapeHtml(game.review || "")}</textarea>
  </div>`;
}

function renderDateBlock(date, game) {
  const open = !foldSet.has("d:" + date.id);
  return `
  <div class="notes-date-block" data-date-id="${date.id}">
    <div class="notes-date-header">
      <button class="notes-fold-btn" data-fold="d:${date.id}">${open ? "▼" : "▲"}</button>
      <input class="notes-date-input" type="date" data-date-field="dateStr" value="${date.dateStr || ""}">
      <button class="notes-del-btn" data-del-date="${date.id}">×</button>
    </div>
    ${open ? `
      <div class="notes-route-list">
        ${date.routes.map((r) => renderRouteBlock(r, date, game)).join("") || `<div class="notes-empty-hint">暂无路线</div>`}
      </div>
      <div class="notes-center-row notes-route-custom-row">
        <input class="notes-field-input" data-route-custom-name="${date.id}" placeholder="共通线 / 真相线等（可手填）">
        <button class="notes-add-btn" data-add-route="${date.id}">+ 添加路线</button>
      </div>
    ` : ""}
  </div>`;
}

function renderRouteBlock(route, date, game) {
  const open = !foldSet.has("r:" + route.id);
  const repeated = !!route.repeated;
  const img = route.charImg ? getWebImageUrl(route.charImg) : "";
  const total = sameCharRecordCount(game, route);
  const breakdown = typeBreakdown(route);
  return `
  <div class="notes-route-block" data-route-id="${route.id}">
    <div class="notes-route-header">
      <button class="notes-fold-btn" data-fold="r:${route.id}">${open ? "▼" : "▲"}</button>
      <span class="notes-route-name">${escapeHtml(route.charName || "共通线")}</span>
      <button class="notes-del-btn" data-del-route="${route.id}">×</button>
    </div>
    ${open ? `
      ${!repeated ? `
        <div class="notes-route-head">
          ${img ? `<img class="notes-route-cover" src="${img}" alt="">` : `<div class="notes-route-cover notes-cover-placeholder"></div>`}
          <div class="notes-route-head-side">
            ${comboHtml("relation", RELATIONS, route.relation, "关系")}
            <textarea class="notes-field-textarea" data-route-field="firstImpression" placeholder="初印象">${escapeHtml(route.firstImpression || "")}</textarea>
            <div class="notes-record-count" data-route-count="${route.id}">${total} 条记录总数</div>
            <div class="notes-type-breakdown" data-route-breakdown="${route.id}" hidden>
              ${RECORD_TYPES.map((t) => `<div class="notes-type-breakdown-row"><span>${t.label}</span><span>${breakdown[t.key] || 0}</span></div>`).join("")}
            </div>
          </div>
        </div>` : ""}
      <div class="notes-record-list">
        ${(route.records || []).map((rec) => renderRecordCard(rec, route)).join("")}
      </div>
      <div class="notes-add-record-row">
        ${RECORD_TYPES.map((t) => `<button class="notes-add-chip" data-add-record="${route.id}" data-type="${t.key}">+ ${t.label}</button>`).join("")}
      </div>
      <div class="notes-route-completion">
        <label class="notes-check"><input type="checkbox" data-route-field="completed" ${route.completed ? "checked" : ""}> 路线完成</label>
        ${route.completed ? `
          <input class="notes-field-input" data-route-field="duration" value="${escapeHtml(route.duration || "")}" placeholder="时长">
          <input class="notes-field-input" data-route-field="clearMood" value="${escapeHtml(route.clearMood || "")}" placeholder="通关心情">
          <div class="notes-rating-row"><span class="notes-rating-label">路线评分</span>${renderRating("star", route.routeStar || 0, "route", route.id)}</div>
          <textarea class="notes-field-textarea" data-route-field="afterImpression" placeholder="通关后印象">${escapeHtml(route.afterImpression || "")}</textarea>
          <textarea class="notes-field-textarea" data-route-field="routeReview" placeholder="路线感想">${escapeHtml(route.routeReview || "")}</textarea>
        ` : ""}
      </div>
    ` : ""}
  </div>`;
}

function renderRecordCard(record, route) {
  const typeLabel = (RECORD_TYPES.find((t) => t.key === record.type) || {}).label || record.type;
  return `
  <div class="notes-record-card" data-record-id="${record.id}">
    <div class="notes-record-head">
      <span class="notes-record-type">${typeLabel}</span>
      ${record.favorite ? `<span class="notes-fav-tag">收藏点</span>` : ""}
      ${record.shot ? `<span class="notes-fav-tag">📷 截图</span>` : ""}
      ${(record.links || []).length ? `<span class="notes-fav-tag">🔗 ${record.links.length} 关联</span>` : ""}
      ${(record.mood || []).map((m) => `<span class="notes-mood-tag" data-rec-mood-del="${record.id}" data-mood="${escapeHtml(m)}">${escapeHtml(m)}</span>`).join(" ")}
      <button class="notes-del-btn" data-del-record="${record.id}">×</button>
    </div>
    <div class="notes-record-body">${renderRecordEditor(record, route)}</div>
  </div>`;
}

// 记录内联编辑器：按类型布局渲染各字段
function renderRecordEditor(record, route) {
  const layout = RECORD_LAYOUT[record.type] || {};
  const fieldArea = (field, placeholder) => `
    <div class="notes-rec-field full">
      <span class="notes-field-label">${placeholder}</span>
      <textarea class="notes-field-textarea" data-rec-field="${field}" placeholder="${placeholder}">${escapeHtml(record[field] || "")}</textarea>
    </div>`;

  const rows = [];
  const topControls = [];

  if (layout.category) topControls.push(comboHtml("category", layout.category, record.category, "分类"));
  if (layout.endingName) topControls.push(`<div class="notes-rec-field"><span class="notes-field-label">结局名称</span><input class="notes-field-input" data-rec-field="endingName" value="${escapeHtml(record.endingName || "")}" placeholder="结局名称"></div>`);
  if (layout.mood) topControls.push(`<button class="notes-mood-btn" data-rec-mood="${record.id}">心情 ${(record.mood || []).length ? `（${record.mood.length}）` : ""}</button>`);
  if (layout.star) topControls.push(`<span class="notes-rating-label">评分</span>${renderRating("star", record.star || 0, "record", record.id)}`);
  if (layout.heart) topControls.push(`<span class="notes-rating-label">喜爱度</span>${renderRating("heart", record.heart || 0, "record", record.id)}`);
  if (layout.favorite) topControls.push(`<label class="notes-check"><input type="checkbox" data-rec-fav="${record.id}" ${record.favorite ? "checked" : ""}> 收藏点</label>`);
  if (layout.shot) topControls.push(renderShotControl(record));
  if (layout.success) topControls.push(`<label class="notes-check"><input type="checkbox" data-rec-success="${record.id}" ${record.success ? "checked" : ""}> ${record.type === "forecast" ? "是否解决" : "猜测成功"}</label>`);
  if (layout.solved) topControls.push(`<label class="notes-check"><input type="checkbox" data-rec-solved="${record.id}" ${record.solved ? "checked" : ""}> 是否解决</label>`);
  if (layout.recovered) topControls.push(`<label class="notes-check"><input type="checkbox" data-rec-recovered="${record.id}" ${record.recovered ? "checked" : ""}> 是否回收</label>`);

  rows.push(`<div class="notes-rec-row">${topControls.join("")}</div>`);

  if (layout.firstPos) rows.push(`<div class="notes-rec-row"><div class="notes-rec-field"><span class="notes-field-label">首次出现位置</span><input class="notes-field-input" data-rec-field="firstPos" value="${escapeHtml(record.firstPos || "")}" placeholder="首次出现位置"></div></div>`);
  if (layout.question) rows.push(fieldArea("question", "问题"));
  if (layout.answerPos) rows.push(`<div class="notes-rec-row"><div class="notes-rec-field"><span class="notes-field-label">解答位置</span><input class="notes-field-input" data-rec-field="answerPos" value="${escapeHtml(record.answerPos || "")}" placeholder="解答位置"></div></div>`);
  if (layout.answer) rows.push(fieldArea("answer", "答案"));
  if (layout.guess) rows.push(fieldArea("guess", "猜测"));
  if (layout.recyclePos) rows.push(`<div class="notes-rec-row"><div class="notes-rec-field"><span class="notes-field-label">回收位置</span><input class="notes-field-input" data-rec-field="recyclePos" value="${escapeHtml(record.recyclePos || "")}" placeholder="回收位置"></div></div>`);
  if (layout.actual) rows.push(fieldArea("actual", "实际解释 / 实际展开"));
  if (layout.quote) rows.push(fieldArea("quote", "摘录内容"));
  if (layout.impression) rows.push(fieldArea("impression", "感想"));
  if (layout.text) rows.push(fieldArea("text", "自定义文本"));

  rows.push(renderLinks(record));
  return rows.join("");
}

function renderShotControl(record) {
  if (record.shot) {
    return `
    <div class="notes-shot-wrap">
      <img class="notes-shot-thumb" src="${record.shot}" alt="截图">
      <button class="notes-shot-remove" data-rec-shot-del="${record.id}" title="删除截图">×</button>
    </div>`;
  }
  return `<label class="notes-dropzone" data-rec-shot="${record.id}">📷 添加截图（选择或拖入）</label>`;
}

function renderLinks(record) {
  const chips = (record.links || []).map((lid) => {
    const target = locateRecord(lid);
    const label = target ? recordLabel(target.record) : "已删除的记录";
    return `<span class="notes-link-chip" data-rec-link="${lid}" title="点击跳转">🔗 ${escapeHtml(label)}<button class="notes-link-remove" data-rec-link-del="${lid}" data-record="${record.id}">×</button></span>`;
  }).join("");
  return `
  <div class="notes-link-row">
    <button class="notes-link-add-btn" data-rec-link-add="${record.id}">+ 关联记录（可多个）</button>
    ${chips}
  </div>`;
}

function renderRating(kind, value, scope, id) {
  const max = 5;
  const icon = kind === "star" ? STAR_SVG : HEART_SVG;
  let html = `<div class="notes-rating notes-rating-${kind}" data-rating-scope="${scope}" data-rating-id="${id}" data-rating-kind="${kind}">`;
  for (let i = 1; i <= max; i++) {
    html += `<button class="notes-rate-star ${i <= value ? "active" : ""}" data-rate="${i}">${icon}</button>`;
  }
  return html + "</div>";
}

function comboHtml(field, options, value, placeholder) {
  const sorted = [...options].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const listId = `notes-combo-${field}`;
  return `
  <div class="notes-rec-field">
    <span class="notes-field-label">${placeholder}</span>
    <input class="notes-field-input notes-combo" list="${listId}" data-combo="${field}" value="${escapeHtml(value || "")}" placeholder="${placeholder}">
    <datalist id="${listId}">${sorted.map((o) => `<option value="${o}">`).join("")}</datalist>
  </div>`;
}

function routeOptions(game) {
  const seen = new Map();
  (game.dates || []).forEach((d) => (d.routes || []).forEach((r) => seen.set(r.id, r.charName || "共通线")));
  return [...seen.entries()].map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");
}

function countGameRecords(game) {
  let n = 0;
  (game.dates || []).forEach((d) => (d.routes || []).forEach((r) => { n += (r.records || []).length; }));
  return n;
}

function countGameFavorites(game) {
  let n = 0;
  (game.dates || []).forEach((d) => (d.routes || []).forEach((r) => (r.records || []).forEach((rec) => { if (rec.favorite) n += 1; })));
  return n;
}

// 同角色（charId 或 charName 一致）在本游戏下的记录总数
function sameCharRecordCount(game, route) {
  const match = (r) => route.charId ? r.charId === route.charId : r.charName === route.charName;
  let n = 0;
  (game.dates || []).forEach((d) => (d.routes || []).forEach((r) => { if (match(r)) n += (r.records || []).length; }));
  return n;
}

function typeBreakdown(route) {
  const out = {};
  (route.records || []).forEach((rec) => { out[rec.type] = (out[rec.type] || 0) + 1; });
  return out;
}

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ---------- 新增：游戏、日期、路线 ----------
function addGameToDoc(gameId) {
  if (!notesDoc) { alert("Notes 存档尚未就绪，请刷新页面后重试"); return; }
  const info = findGameById(gameId) || (getCombinedGameList().find((g) => g.id === gameId));
  if (!info) return;
  if (notesDoc.games.some((g) => g.gameId === gameId)) { alert("该游戏已添加"); return; }
  const game = {
    id: NotesDB.uid("game"),
    gameId: info.id,
    gameName: info.name,
    cover: info.cover || info.img || "",
    startDate: todayStr(),
    endDate: "", duration: "", fullRoute: null,
    completed: false, worldview: "", genre: "", atmosphere: "", themeText: "",
    star: 0, heart: 0, review: "",
    localFilter: { dateFrom: "", dateTo: "", routeChar: "", selectedTypes: [] },
    dates: []
  };
  notesDoc.games.push(game);
  scheduleSave();
  renderNotes();
}

function addDateToGame(gameId) {
  const game = findGame(gameId);
  if (!game) return;
  const lastRoute = lastRouteOfGame(game);
  const date = { id: NotesDB.uid("date"), dateStr: todayStr(), routes: [] };
  if (lastRoute) {
    const copy = JSON.parse(JSON.stringify(lastRoute));
    copy.id = NotesDB.uid("route");
    copy.records = [];
    date.routes.push(copy);
  }
  game.dates.push(date);
  scheduleSave();
  renderNotes();
}

function lastRouteOfGame(game) {
  for (let i = game.dates.length - 1; i >= 0; i--) {
    const routes = game.dates[i].routes || [];
    if (routes.length) return routes[routes.length - 1];
  }
  return null;
}

function addRouteToDate(dateId, selection) {
  const date = locateDate(dateId);
  if (!date) return;
  const sameChar = date.routes.some((r) => selection.charId ? r.charId === selection.charId : r.charName === selection.charName);
  const route = {
    id: NotesDB.uid("route"),
    charId: selection.charId || "",
    gameId: selection.gameId || "",
    charName: selection.charName || "共通线",
    charImg: selection.charImg || "",
    relation: "", firstImpression: "",
    repeated: sameChar,
    completed: false, duration: "", clearMood: "", routeStar: 0,
    afterImpression: "", routeReview: "",
    records: []
  };
  date.routes.push(route);
  scheduleSave();
  renderNotes();
}

// ---------- 记录 ----------
function openRecordEditor(routeId, type) {
  const route = locateRoute(routeId);
  if (!route) return;
  const record = {
    id: NotesDB.uid("rec"),
    type,
    mood: [], star: 0, heart: 0, favorite: false, shot: "",
    text: "", links: [],
    category: "", endingName: "", quote: "", impression: "",
    firstPos: "", question: "", answerPos: "", answer: "",
    guess: "", recyclePos: "", actual: "", success: false, solved: false, recovered: false,
    createdAt: Date.now(), updatedAt: Date.now()
  };
  route.records.push(record);
  scheduleSave();
  renderNotes();
  const card = $(`[data-record-id="${record.id}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---------- 弹窗拦截（接入 Annual 共享游戏 / 角色弹窗） ----------
function bindModalInterceptors() {
  const gameModal = $("#annual-global-game-modal");
  if (gameModal) {
    gameModal.addEventListener("click", (e) => {
      if (!notesAddTarget || notesAddTarget.kind !== "game") return;
      const item = e.target.closest(".game-option-item");
      if (!item) return;
      e.stopPropagation(); e.stopImmediatePropagation();
      addGameToDoc(item.dataset.gameId);
      gameModal.classList.remove("active");
      notesAddTarget = null;
    }, true);
  }
  const charModal = $("#annual-global-char-modal");
  if (charModal) {
    charModal.addEventListener("click", (e) => {
      if (!notesAddTarget || notesAddTarget.kind !== "route") return;
      const item = e.target.closest(".char-item");
      if (!item) return;
      if (e.target.closest(".char-switch-btn, .char-name-switch-btn")) return;
      e.stopPropagation(); e.stopImmediatePropagation();
      const charName = item.querySelector(".char-name-text")?.textContent || "";
      const coverSrc = item.querySelector("img")?.getAttribute("src") || "";
      addRouteToDate(notesAddTarget.dateId, {
        charId: item.dataset.charId,
        gameId: item.dataset.gameId,
        charName,
        charImg: coverSrc
      });
      charModal.classList.remove("active");
      notesAddTarget = null;
    }, true);
  }
}

// 入口兜底：initNotesModule 若在读取存档处中断、或 wrap 委托器没绑上，仍能打开游戏 / 角色选择弹窗
function bindNotesEntryFallback() {
  if (window.__notesEntryBound) return;
  window.__notesEntryBound = true;
  document.addEventListener("click", (e) => {
    const addGame = e.target.closest("[data-add-game]");
    if (addGame) {
      e.stopPropagation();
      openGameModal();
      if (!notesDoc) initNotesModule().catch(() => {});
      return;
    }
    const addRoute = e.target.closest("[data-add-route]");
    if (!addRoute || !notesDoc) return;
    e.stopPropagation();
    const date = locateDate(addRoute.dataset.addRoute);
    if (date) openCharModal(date.id, gameIdOfDate(date.id));
  }, true);
}

function openGameModal() {
  notesAddTarget = { kind: "game" };
  const modal = $("#annual-global-game-modal");
  if (!modal) {
    console.warn("[notes] 页面缺少 #annual-global-game-modal，无法打开游戏搜索弹窗");
    return;
  }
  modal.classList.add("active");
  const search = $(".annual-global-search-input", modal);
  if (search) search.value = "";
  const list = $(".annual-global-game-list", modal);
  if (list) {
    list.innerHTML = getCombinedGameList().map((game, idx) =>
      `<div class="game-option-item" data-game-id="${game.id}">${renderGameSelectItem(game, idx)}</div>`
    ).join("");
  }
}

function openCharModal(dateId, gameId) {
  notesAddTarget = { kind: "route", dateId, gameId };
  const game = notesDoc ? findGame(gameId) : null;
  const info = (game && findGameById(game.gameId)) || (gameId ? findGameById(gameId) : null);
  if (typeof window.openAnnualGlobalCharModal === "function") {
    window.openAnnualGlobalCharModal(null, "notesRoute", info || null);
    return;
  }
  const modal = $("#annual-global-char-modal");
  if (modal) modal.classList.add("active");
}

// ---------- 心情 / 关联 弹窗 ----------
function ensurePopupShell(id, title) {
  let shell = $("#" + id);
  if (!shell) {
    shell = document.createElement("div");
    shell.id = id;
    shell.className = "modal-mask active";
    shell.innerHTML = `
      <div class="modal-box">
        <h3>${escapeHtml(title)}</h3>
        <div class="notes-popup-body"></div>
        <div class="modal-btns"><button class="notes-backup-btn" data-notes-popup-close>关闭</button></div>
      </div>`;
    document.body.appendChild(shell);
    shell.addEventListener("click", (e) => {
      if (e.target === shell) closePopups();
      if (e.target.closest("[data-notes-popup-close]")) closePopups();
    });
  }
  return shell;
}

function openMoodPopup(recordId) {
  const rec = locateRecord(recordId);
  if (!rec) return;
  activeMoodRecordId = recordId;
  const shell = ensurePopupShell("notes-mood-popup", "选择心情（可多选）");
  const body = $(".notes-popup-body", shell);
  body.innerHTML = MOOD_GROUPS.map((group) =>
    `<div class="notes-mood-row">${group.map((m) =>
      `<button class="${(rec.record.mood || []).includes(m) ? "active" : ""}" data-popup-mood="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join("")}</div>`
  ).join("");
  shell.classList.add("active");
}

function openLinkPopup(recordId) {
  const current = locateRecord(recordId);
  if (!current) return;
  activeLinkRecordId = recordId;
  const shell = ensurePopupShell("notes-link-popup", "关联记录（可多选）");
  const body = $(".notes-popup-body", shell);
  const options = [];
  notesDoc.games.forEach((g) => (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => {
    (r.records || []).forEach((rec) => {
      if (rec.id === recordId) return;
      const linked = (current.record.links || []).includes(rec.id);
      options.push(`
        <div class="notes-link-option ${linked ? "linked" : ""}" data-popup-link="${rec.id}">
          <span class="notes-link-option-title">${escapeHtml(recordLabel(rec))}</span>
          <span class="notes-link-option-sub">${escapeHtml(g.gameName)} · ${escapeHtml(r.charName || "共通线")} · ${escapeHtml(d.dateStr || "")}</span>
        </div>`);
    });
  })));
  body.innerHTML = options.join("") || `<div class="notes-empty-hint">暂无可关联的记录</div>`;
  shell.classList.add("active");
}

function closePopups() {
  activeMoodRecordId = null;
  activeLinkRecordId = null;
  ["notes-mood-popup", "notes-link-popup"].forEach((id) => {
    const shell = $("#" + id);
    if (shell) shell.classList.remove("active");
  });
}

function jumpToRecord(recordId) {
  const target = locateRecord(recordId);
  if (!target) { alert("该关联记录已不存在"); return; }
  foldSet.delete("g:" + target.game.id);
  foldSet.delete("d:" + target.date.id);
  foldSet.delete("r:" + target.route.id);
  renderNotes();
  const el = $(`[data-record-id="${recordId}"]`);
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1400);
  }
}

// ---------- 事件委托 ----------
function bindNotesEvents() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap || wrap.dataset.notesBound) return;
  wrap.dataset.notesBound = "1";

  wrap.addEventListener("click", (e) => {
    e.stopPropagation();

    const fold = e.target.closest("[data-fold]");
    if (fold) {
      const key = fold.dataset.fold;
      foldSet.has(key) ? foldSet.delete(key) : foldSet.add(key);
      renderNotes();
      return;
    }
    const cardFold = e.target.closest(".annual-card-fold-btn");
    if (cardFold) {
      const card = cardFold.closest(".big-card");
      if (card) {
        const folded = card.classList.toggle("annual-folded");
        cardFold.textContent = folded ? "▼" : "▲";
      }
      return;
    }
    const addGame = e.target.closest("[data-add-game]");
    if (addGame) { openGameModal(); return; }
    const addDate = e.target.closest("[data-add-date]");
    if (addDate) { addDateToGame(addDate.dataset.addDate); return; }
    const addRoute = e.target.closest("[data-add-route]");
    if (addRoute) {
      const date = locateDate(addRoute.dataset.addRoute);
      const custom = $(`[data-route-custom-name="${addRoute.dataset.addRoute}"]`);
      const customName = custom && custom.value.trim();
      if (date) {
        if (customName) {
          addRouteToDate(date.id, { charName: customName });
          custom.value = "";
        } else {
          openCharModal(date.id, gameIdOfDate(date.id));
        }
      }
      return;
    }
    const addRec = e.target.closest("[data-add-record]");
    if (addRec) { openRecordEditor(addRec.dataset.addRecord, addRec.dataset.type); return; }

    // 顶部筛选：类型 / 心情 chip
    const fType = e.target.closest("[data-filter-type]");
    if (fType) {
      uiFilter.selectedTypes = toggleList(uiFilter.selectedTypes || [], fType.dataset.filterType);
      persistSettings(); syncChipStates(); renderNotes(); return;
    }
    const fMood = e.target.closest("[data-filter-mood]");
    if (fMood) {
      uiFilter.moodFilter = toggleList(uiFilter.moodFilter || [], fMood.dataset.filterMood);
      persistSettings(); syncChipStates(); renderNotes(); return;
    }
    const eMood = e.target.closest("[data-export-mood]");
    if (eMood) {
      uiFilter.moodFilter = toggleList(uiFilter.moodFilter || [], eMood.dataset.exportMood);
      persistSettings(); syncChipStates(); return;
    }
    // 游戏内本地类型多选
    const localType = e.target.closest("[data-game-local-type]");
    if (localType) {
      const gameEl = localType.closest("[data-game-id]");
      const game = gameEl && findGame(gameEl.dataset.gameId);
      if (game) {
        game.localFilter.selectedTypes = toggleList(game.localFilter.selectedTypes || [], localType.dataset.gameLocalType);
        scheduleSave(); renderNotes();
      }
      return;
    }

    // 删除
    const delGame = e.target.closest("[data-del-game]");
    if (delGame) { if (confirm("确定删除该游戏及其全部记录？")) { deleteGame(delGame.dataset.delGame); } return; }
    const delDate = e.target.closest("[data-del-date]");
    if (delDate) { if (confirm("确定删除该日期及其路线？")) { deleteDate(delDate.dataset.delDate); } return; }
    const delRoute = e.target.closest("[data-del-route]");
    if (delRoute) { if (confirm("确定删除该路线及其记录？")) { deleteRoute(delRoute.dataset.delRoute); } return; }
    const delRec = e.target.closest("[data-del-record]");
    if (delRec) { if (confirm("删除该条记录？")) { deleteRecord(delRec.dataset.delRecord); } return; }

    // 评分
    const rate = e.target.closest(".notes-rate-star");
    if (rate) {
      const box = rate.closest(".notes-rating");
      const val = Number(rate.dataset.rate);
      applyRating(box, val);
      return;
    }

    // 心情按钮 / 移除心情标签
    const moodBtn = e.target.closest("[data-rec-mood]");
    if (moodBtn) { openMoodPopup(moodBtn.dataset.recMood); return; }
    const moodDel = e.target.closest("[data-rec-mood-del]");
    if (moodDel) {
      const rec = locateRecord(moodDel.dataset.recMoodDel);
      if (rec) {
        rec.record.mood = (rec.record.mood || []).filter((m) => m !== moodDel.dataset.mood);
        scheduleSave(); renderNotes();
      }
      return;
    }

    // 收藏点 / 成功勾选
    const fav = e.target.closest("[data-rec-fav]");
    if (fav) {
      const rec = locateRecord(fav.dataset.recFav);
      if (rec) { rec.record.favorite = fav.checked; scheduleSave(); }
      return;
    }
    const success = e.target.closest("[data-rec-success]");
    if (success) {
      const rec = locateRecord(success.dataset.recSuccess);
      if (rec) { rec.record.success = success.checked; scheduleSave(); }
      return;
    }
    const solved = e.target.closest("[data-rec-solved]");
    if (solved) {
      const rec = locateRecord(solved.dataset.recSolved);
      if (rec) { rec.record.solved = solved.checked; scheduleSave(); }
      return;
    }
    const recovered = e.target.closest("[data-rec-recovered]");
    if (recovered) {
      const rec = locateRecord(recovered.dataset.recRecovered);
      if (rec) { rec.record.recovered = recovered.checked; scheduleSave(); }
      return;
    }

    // 截图删除
    const shotDel = e.target.closest("[data-rec-shot-del]");
    if (shotDel) {
      const rec = locateRecord(shotDel.dataset.recShotDel);
      if (rec) { rec.record.shot = ""; scheduleSave(); renderNotes(); }
      return;
    }

    // 关联
    const linkAdd = e.target.closest("[data-rec-link-add]");
    if (linkAdd) { openLinkPopup(linkAdd.dataset.recLinkAdd); return; }
    const linkChip = e.target.closest("[data-rec-link]");
    if (linkChip) { jumpToRecord(linkChip.dataset.recLink); return; }
    const linkDel = e.target.closest("[data-rec-link-del]");
    if (linkDel) {
      const rec = locateRecord(linkDel.dataset.record);
      if (rec) {
        rec.record.links = (rec.record.links || []).filter((x) => x !== linkDel.dataset.recLinkDel);
        scheduleSave(); renderNotes();
      }
      return;
    }

    // 路线记录数展开
    const count = e.target.closest("[data-route-count]");
    if (count) {
      const breakdown = $(`[data-route-breakdown="${count.dataset.routeCount}"]`);
      if (breakdown) breakdown.hidden = !breakdown.hidden;
      return;
    }

    // 全通是/否
    const yn = e.target.closest("[data-game-yn]");
    if (yn) {
      const gameEl = yn.closest("[data-game-id]");
      const game = gameEl && findGame(gameEl.dataset.gameId);
      if (!game) return;
      const val = yn.dataset.yn;
      game.fullRoute = game.fullRoute === (val === "yes") ? null : (val === "yes");
      scheduleSave(); renderNotes();
      return;
    }
  });

  wrap.addEventListener("input", (e) => {
    const gameField = e.target.closest("[data-game-field]");
    if (gameField) { applyGameField(gameField); return; }
    const routeField = e.target.closest("[data-route-field]");
    if (routeField) { applyRouteField(routeField); return; }
    const dateField = e.target.closest("[data-date-field]");
    if (dateField) { applyDateField(dateField); return; }
    const combo = e.target.closest("[data-combo]");
    if (combo) { applyCombo(combo); return; }
    const recField = e.target.closest("[data-rec-field]");
    if (recField) { applyRecordField(recField); return; }
    const localFilter = e.target.closest("[data-game-local-filter]");
    if (localFilter) {
      const gameEl = localFilter.closest("[data-game-id]");
      const game = gameEl && findGame(gameEl.dataset.gameId);
      if (game) { game.localFilter[localFilter.dataset.gameLocalFilter] = localFilter.value; scheduleSave(); }
      return;
    }
  });

  wrap.addEventListener("change", (e) => {
    const gameField = e.target.closest("[data-game-field]");
    if (gameField) { applyGameField(gameField); return; }
    const routeField = e.target.closest("[data-route-field]");
    if (routeField) { applyRouteField(routeField); return; }
    const localFilter = e.target.closest("[data-game-local-filter]");
    if (localFilter) {
      const gameEl = localFilter.closest("[data-game-id]");
      const game = gameEl && findGame(gameEl.dataset.gameId);
      if (game) { game.localFilter[localFilter.dataset.gameLocalFilter] = localFilter.value; scheduleSave(); renderNotes(); }
      return;
    }
  });

  // 截图：拖入
  wrap.addEventListener("dragover", (e) => {
    const dz = e.target.closest("[data-rec-shot]");
    if (dz) { e.preventDefault(); dz.classList.add("dragover"); }
  });
  wrap.addEventListener("dragleave", (e) => {
    const dz = e.target.closest("[data-rec-shot]");
    if (dz) dz.classList.remove("dragover");
  });
  wrap.addEventListener("drop", (e) => {
    const dz = e.target.closest("[data-rec-shot]");
    if (!dz) return;
    e.preventDefault();
    dz.classList.remove("dragover");
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) readShotFile(dz.dataset.recShot, file);
  });

  // 路线名手填回车
  wrap.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const input = e.target.closest("[data-route-custom-name]");
    if (!input) return;
    e.preventDefault();
    const date = locateDate(input.dataset.routeCustomName);
    const name = input.value.trim();
    if (date && name) { addRouteToDate(date.id, { charName: name }); input.value = ""; }
  });

  // 顶部筛选条
  const bar = $("#notes-filter-bar");
  if (bar) {
    bar.addEventListener("input", (e) => {
      const f = e.target.closest("[data-filter]");
      if (!f) return;
      uiFilter[f.dataset.filter] = f.type === "checkbox" ? f.checked : f.value;
      persistSettings(); renderNotes();
    });
    bar.addEventListener("change", (e) => {
      const f = e.target.closest("[data-filter]");
      if (!f) return;
      uiFilter[f.dataset.filter] = f.type === "checkbox" ? f.checked : f.value;
      persistSettings(); renderNotes();
    });
  }

  // 弹窗内点击：表情 / 关联选项
  document.addEventListener("click", (e) => {
    const moodBtn = e.target.closest("[data-popup-mood]");
    if (moodBtn && activeMoodRecordId) {
      const rec = locateRecord(activeMoodRecordId);
      if (rec) {
        rec.record.mood = toggleList(rec.record.mood || [], moodBtn.dataset.popupMood);
        scheduleSave();
        moodBtn.classList.toggle("active");
      }
      return;
    }
    const linkOpt = e.target.closest("[data-popup-link]");
    if (linkOpt && activeLinkRecordId) {
      const rec = locateRecord(activeLinkRecordId);
      if (rec) {
        rec.record.links = toggleList(rec.record.links || [], linkOpt.dataset.popupLink);
        scheduleSave();
        linkOpt.classList.toggle("linked");
      }
      return;
    }
  }, true);
}

function applyGameField(input) {
  const game = findGame(input.closest("[data-game-id]")?.dataset.gameId);
  if (!game) return;
  const field = input.dataset.gameField;
  game[field] = input.type === "checkbox" ? input.checked : input.value;
  scheduleSave();
  if (field === "completed") renderNotes();
}

function applyRouteField(input) {
  const route = locateRoute(input.closest("[data-route-id]")?.dataset.routeId);
  if (!route) return;
  const field = input.dataset.routeField;
  route[field] = input.type === "checkbox" ? input.checked : input.value;
  scheduleSave();
  if (field === "completed") renderNotes();
}

function applyDateField(input) {
  const date = locateDate(input.closest("[data-date-id]")?.dataset.dateId);
  if (!date) return;
  date.dateStr = input.value;
  scheduleSave();
}

function applyCombo(input) {
  const field = input.dataset.combo;
  const gameEl = input.closest("[data-game-id]");
  const routeEl = input.closest("[data-route-id]");
  const recEl = input.closest("[data-record-id]");
  if (gameEl) { const g = findGame(gameEl.dataset.gameId); if (g) { g[field] = input.value; scheduleSave(); } }
  else if (routeEl) { const r = locateRoute(routeEl.dataset.routeId); if (r) { r[field] = input.value; scheduleSave(); } }
  else if (recEl) { const rec = locateRecord(recEl.dataset.recordId); if (rec) { rec.record[field] = input.value; scheduleSave(); } }
}

function applyRecordField(input) {
  const rec = locateRecord(input.closest("[data-record-id]")?.dataset.recordId);
  if (!rec) return;
  rec.record[input.dataset.recField] = input.value;
  rec.record.updatedAt = Date.now();
  scheduleSave();
}

function applyRating(box, val) {
  const scope = box.dataset.ratingScope;
  const id = box.dataset.ratingId;
  const kind = box.dataset.ratingKind;
  let target = null;
  if (scope === "game") target = findGame(id);
  else if (scope === "route") target = locateRoute(id);
  else if (scope === "record") { const loc = locateRecord(id); target = loc && loc.record; }
  if (!target) return;
  target[kind] = val;
  $all(".notes-rate-star", box).forEach((s, i) => s.classList.toggle("active", i < val));
  scheduleSave();
}

// 截图读取为 Data URL 落记录；图片 Blob 入库由备份链路按需处理
function readShotFile(recordId, file) {
  const rec = locateRecord(recordId);
  if (!rec) return;
  if (!file.type.startsWith("image/")) { alert("请选择图片文件"); return; }
  const reader = new FileReader();
  reader.onload = () => {
    rec.record.shot = reader.result;
    rec.record.updatedAt = Date.now();
    scheduleSave();
    renderNotes();
  };
  reader.onerror = () => alert("图片读取失败");
  reader.readAsDataURL(file);
}

function bindShotPicker() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap) return;
  wrap.addEventListener("click", (e) => {
    const dz = e.target.closest("[data-rec-shot]");
    if (!dz) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => { if (input.files[0]) readShotFile(dz.dataset.recShot, input.files[0]); };
    input.click();
  });
}

function deleteGame(id) {
  notesDoc.games = notesDoc.games.filter((g) => g.id !== id);
  scheduleSave(); renderNotes();
}
function deleteDate(dateId) {
  notesDoc.games.forEach((g) => { g.dates = (g.dates || []).filter((d) => d.id !== dateId); });
  scheduleSave(); renderNotes();
}
function deleteRoute(routeId) {
  notesDoc.games.forEach((g) => (g.dates || []).forEach((d) => { d.routes = (d.routes || []).filter((r) => r.id !== routeId); }));
  scheduleSave(); renderNotes();
}
function deleteRecord(recordId) {
  notesDoc.games.forEach((g) => (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => {
    r.records = (r.records || []).filter((rec) => rec.id !== recordId);
  })));
  scheduleSave(); renderNotes();
}

// ---------- 备份面板绑定 ----------
function bindBackupPanel() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  wrap.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-notes-action]");
    if (!act) return;
    const action = act.dataset.notesAction;
    try {
      if (action === "export-json") await NotesBackup.exportJson();
      else if (action === "import-json") pickFile("application/json", async (file) => {
        const env = await NotesBackup.parseJsonFile(file);
        const mode = confirm("确定覆盖本地全部数据？取消则改为合并（同 ID 本地保留）。") ? "overwrite" : "merge";
        const res = await NotesBackup.restoreEnvelope(env, mode);
        if (res.applied) { await loadDoc(); renderNotes(); alert("恢复完成"); }
      });
      else if (action === "copy-string") {
        const str = await NotesBackup.buildHashMigration();
        await navigator.clipboard.writeText(str);
        alert("备份串已复制，可粘贴到聊天窗口保存");
      }
      else if (action === "paste-string") {
        const str = prompt("粘贴备份串：");
        if (!str) return;
        const payload = await NotesBackup.parseHashMigration(str);
        const mode = confirm("覆盖本地？取消则合并。") ? "overwrite" : "merge";
        notesDoc.games = mode === "overwrite" ? payload.games : mergeGames(payload.games);
        normalizeDoc(notesDoc);
        scheduleSave(); renderNotes();
      }
      else if (action === "export-zip") await NotesBackup.exportOtomeBackup();
      else if (action === "import-zip") pickFile(".otomebackup,application/zip", async (file) => {
        const { envelope } = await NotesBackup.parseOtomeBackup(file);
        const mode = confirm("覆盖本地？取消则合并。") ? "overwrite" : "merge";
        await NotesBackup.restoreEnvelope(envelope, mode);
        await loadDoc(); renderNotes();
      });
      else if (action === "export-year") {
        const year = prompt("归档年份（如 2026）：");
        if (year) await NotesBackup.exportYearArchive(Number(year));
      }
      else if (action === "snapshot") await NotesBackup.saveSnapshot("手动快照");
      else if (action === "reset-export") {
        const defaults = NotesDB.defaultNotesDoc().settings;
        Object.assign(uiFilter, defaults);
        Object.assign(notesDoc.settings, defaults);
        persistSettings();
        syncExportControlStates();
        renderNotes();
      }
      else if (action === "cloud-upload") await NotesCloud.uploadVersion();
      else if (action === "cloud-status") alert(JSON.stringify(await NotesCloud.getStatus(), null, 2));
      else if (action === "export-image") {
        const canvas = await renderNotesExport();
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/png");
        a.download = `otome-notes-${Date.now()}.png`;
        a.click();
      }
    } catch (err) {
      console.error(err);
      alert("操作失败：" + (err.message || err));
    }
  });
}

function mergeGames(incoming) {
  const existing = new Set(notesDoc.games.map((g) => g.id));
  incoming.forEach((g) => { if (!existing.has(g.id)) notesDoc.games.push(g); });
  return notesDoc.games;
}

function pickFile(accept, onFile) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.onchange = () => { if (input.files[0]) onFile(input.files[0]); };
  input.click();
}

// ---------- 导出面板绑定 ----------
function bindExportPanel() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  const unitSel = $("#notes-export-unit");
  if (unitSel) {
    unitSel.addEventListener("change", () => {
      uiFilter.unit = unitSel.value;
      persistSettings();
      refreshExportDependent();
    });
  }
  $all("[data-export-setting]", wrap).forEach((el) => {
    el.addEventListener("change", () => {
      const key = el.dataset.exportSetting;
      uiFilter[key] = el.type === "checkbox" ? el.checked : el.value;
      persistSettings();
      if (key === "gameId") refreshExportDependent();
    });
  });
  $all("[data-export-type]", wrap).forEach((chip) => {
    chip.addEventListener("click", () => {
      const key = chip.dataset.exportType;
      uiFilter.selectedTypes = toggleList(uiFilter.selectedTypes || [], key);
      persistSettings();
      syncChipStates();
    });
  });
  $all("[data-export-color]", wrap).forEach((input) => {
    const key = input.dataset.exportColor;
    if (uiFilter.colors && uiFilter.colors[key]) input.value = uiFilter.colors[key];
    input.addEventListener("input", () => {
      uiFilter.colors = uiFilter.colors || {};
      uiFilter.colors[key] = input.value;
      persistSettings();
    });
  });
  const fontRange = $("#notes-slider-font");
  const fontValue = $("#notes-font-value");
  if (fontRange) {
    fontRange.value = uiFilter.customTextFontSize || 16;
    if (fontValue) fontValue.textContent = (uiFilter.customTextFontSize || 16) + "px";
    fontRange.addEventListener("input", () => {
      uiFilter.customTextFontSize = Number(fontRange.value);
      if (fontValue) fontValue.textContent = fontRange.value + "px";
      persistSettings();
    });
  }
  refreshExportDependent();
}

function syncChipStates() {
  const types = uiFilter.selectedTypes || [];
  const moods = uiFilter.moodFilter || [];
  $all("[data-filter-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.filterType)));
  $all("[data-filter-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.filterMood)));
  $all("[data-export-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.exportType)));
  $all("[data-export-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.exportMood)));
}

function populateChips() {
  const typeBar = $("#notes-filter-types");
  if (typeBar) {
    typeBar.innerHTML = RECORD_TYPES.map((t) =>
      `<button class="notes-add-chip" data-filter-type="${t.key}">${t.label}</button>`).join("");
  }
  const moodBar = $("#notes-filter-mood");
  if (moodBar) {
    moodBar.innerHTML = MOOD_EMOJIS.map((m) =>
      `<button class="notes-add-chip" data-filter-mood="${m}">${escapeHtml(m)}</button>`).join("");
  }
  const moodExport = $("#notes-export-mood");
  if (moodExport) {
    moodExport.innerHTML = MOOD_EMOJIS.map((m) =>
      `<button class="notes-add-chip" data-export-mood="${m}">${escapeHtml(m)}</button>`).join("");
  }
  syncChipStates();
}

function syncExportControlStates() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  $all("[data-export-setting]", wrap).forEach((el) => {
    const key = el.dataset.exportSetting;
    if (el.type === "checkbox") el.checked = !!uiFilter[key];
    else if (el.type === "radio") el.checked = el.value == uiFilter[key];
    else el.value = uiFilter[key] == null ? "" : uiFilter[key];
  });
  const fontRange = $("#notes-slider-font");
  const fontValue = $("#notes-font-value");
  if (fontRange) fontRange.value = uiFilter.customTextFontSize || 16;
  if (fontValue) fontValue.textContent = (uiFilter.customTextFontSize || 16) + "px";
  $all("[data-export-color]", wrap).forEach((input) => {
    const key = input.dataset.exportColor;
    if (uiFilter.colors && uiFilter.colors[key]) input.value = uiFilter.colors[key];
  });
  syncChipStates();
  refreshExportDependent();
}

function refreshExportDependent() {
  const gameSel = $("#notes-export-game");
  const roleSel = $("#notes-export-role");
  const dateSel = $("#notes-export-date");
  const unitSel = $("#notes-export-unit");
  const unit = uiFilter.unit || "game";
  if (unitSel) unitSel.value = unit;

  const sortedGames = [...notesDoc.games].sort((a, b) => (a.gameName || "").localeCompare(b.gameName || "", "zh-CN"));
  if (gameSel) {
    gameSel.innerHTML = `<option value="">全部游戏</option>` + sortedGames
      .map((g) => `<option value="${g.id}">${escapeHtml(g.gameName)}</option>`).join("");
    gameSel.value = uiFilter.gameId || "";
  }
  const roles = new Map();
  notesDoc.games.forEach((g) => {
    if (uiFilter.gameId && g.id !== uiFilter.gameId) return;
    (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => roles.set(r.id, r.charName || "共通线")));
  });
  const sortedRoles = [...roles.entries()].sort((a, b) => a[1].localeCompare(b[1], "zh-CN"));
  if (roleSel) {
    roleSel.innerHTML = `<option value="">全部角色</option>` + sortedRoles
      .map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");
    roleSel.value = uiFilter.routeChar || "";
  }
  const dates = new Map();
  notesDoc.games.forEach((g) => (g.dates || []).forEach((d) =>
    dates.set(d.id, `${g.gameName} · ${d.dateStr || "未填日期"}`)));
  const sortedDates = [...dates.entries()].sort((a, b) => a[1].localeCompare(b[1], "zh-CN"));
  if (dateSel) {
    dateSel.innerHTML = `<option value="">全部日期</option>` + sortedDates
      .map(([id, label]) => `<option value="${id}">${escapeHtml(label)}</option>`).join("");
    dateSel.value = uiFilter.dateId || "";
  }

  if (gameSel) gameSel.style.display = unit === "date" ? "none" : "";
  if (roleSel) roleSel.style.display = unit !== "role" ? "none" : "";
  if (dateSel) dateSel.style.display = unit !== "date" ? "none" : "";
}

// ---------- 全局角色显示开关 ----------
function bindNotesGlobalSwitches() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap) return;
  const config = [
    { id: "notes-global-sub-char",     key: "globalSubChar",     category: "" },
    { id: "notes-global-fd-sub-char",  key: "globalFdSubChar",    category: "fdSubChar" },
    { id: "notes-global-hide-char",   key: "globalHideChar",    category: "hideChar" },
    { id: "notes-global-fd-char",       key: "globalFdChar",      category: "fdChar" }
  ];
  config.forEach((item) => {
    const el = $(`#${item.id}`, wrap);
    if (!el) return;
    el.checked = !!uiFilter[item.key];
    const label = el.closest("label.switch") || el;
    label.addEventListener("click", (e) => {
      e.preventDefault();
      const current = !!uiFilter[item.key];
      if (item.category && !current) {
        const apply = () => {
          uiFilter[item.key] = true;
          el.checked = true;
          persistSettings();
          renderNotes();
        };
        if (window.__spoilerAsk(item.category, apply, "notes")) return;
        el.checked = false;
        return;
      }
      uiFilter[item.key] = !current;
      el.checked = uiFilter[item.key];
      persistSettings();
      renderNotes();
    });
  });
}

// ---------- 悬浮滚动按钮 ----------
function bindNotesFloatScrollButtons() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap) return;
  const upBtn = $("#notes-back-to-top-btn");
  const downBtn = $("#notes-scroll-to-bottom-btn");
  const EMPTY_MODULE_HEIGHT = 140;
  const modules = () => Array.from(wrap.querySelectorAll(".big-card"));
  const isEmptyModule = (m) => !m || m.getBoundingClientRect().height < EMPTY_MODULE_HEIGHT;
  const currentIndex = () => {
    const mods = modules();
    if (!mods.length) return -1;
    const viewCenter = window.scrollY + window.innerHeight / 2;
    for (let i = 0; i < mods.length; i++) {
      if (isEmptyModule(mods[i])) continue;
      const top = mods[i].getBoundingClientRect().top + window.scrollY;
      const bottom = top + mods[i].getBoundingClientRect().height;
      if (viewCenter >= top && viewCenter <= bottom) return i;
    }
    return 0;
  };
  if (upBtn) {
    upBtn.addEventListener("click", () => {
      const mods = modules();
      const idx = currentIndex();
      if (idx < 0) return;
      for (let i = idx - 1; i >= 0; i--) {
        if (!isEmptyModule(mods[i])) { mods[i].scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  if (downBtn) {
    downBtn.addEventListener("click", () => {
      const mods = modules();
      const idx = currentIndex();
      if (idx < 0) return;
      for (let i = idx + 1; i < mods.length; i++) {
        if (!isEmptyModule(mods[i])) { mods[i].scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      }
      const last = mods[mods.length - 1];
      if (last) last.scrollIntoView({ behavior: "smooth", block: "end" });
    });
  }
}

// ---------- 初始化 ----------
async function initNotesModule() {
  if (notesInited) return;
  notesInited = true;
  try {
    await loadDoc();
  } catch (err) {
    console.error("[notes] 读取存档失败，改用空白文档", err);
    notesDoc = NotesDB.defaultNotesDoc();
    normalizeDoc(notesDoc);
    uiFilter = Object.assign({}, notesDoc.settings);
  }
  bindNotesEvents();
  bindModalInterceptors();
  bindShotPicker();
  bindBackupPanel();
  bindExportPanel();
  bindNotesGlobalSwitches();
  bindNotesFloatScrollButtons();
  populateChips();
  renderNotes();
  NotesDB.requestPersistentStorage().catch(() => {});
}

if (typeof window !== "undefined") {
  window.initNotesModule = initNotesModule;
  window.NotesUI = { renderNotes, addGameToDoc };
  bindNotesEntryFallback();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { initNotesModule().catch(() => {}); });
  } else {
    initNotesModule().catch(() => {});
  }
}

export { initNotesModule, RECORD_TYPES, MOOD_EMOJIS };
export default initNotesModule;
