// Notes 模式 UI 交互层，导出面板绑定、备份入口绑定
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

const PLOT_CATEGORIES = ["转折", "重要事件", "高潮", "反转", "意外展开", "矛盾冲突", "矛盾化解", "重要信息", "揭秘", "变化"];
const EMOTION_CATEGORIES = ["初遇", "重逢", "亲近", "熟悉", "好感", "深化", "信任", "暧昧", "矛盾冲突", "矛盾化解", "成长", "告白", "结局"];

// 常量
const RECORD_TYPES = [
  { key: "immediate", label: "即时感想", fields: ["mood", "favorite", "shot", "text"] },
  { key: "plot", label: "剧情节点", fields: ["subType", "mood", "star", "favorite", "shot", "text"], subOptions: PLOT_CATEGORIES },
  { key: "emotion", label: "情感发展", fields: ["subType", "mood", "star", "favorite", "shot", "text"], subOptions: EMOTION_CATEGORIES },
  { key: "heartbeat", label: "心动瞬间", fields: ["heart", "favorite", "shot", "text"] },
  { key: "ending", label: "结局", fields: ["endingName", "mood", "star", "favorite", "shot", "text"] },
  { key: "quote", label: "摘录", fields: ["mood", "star", "favorite", "shot", "quote", "impression"] },
  { key: "question", label: "疑问", fields: ["firstPos", "question", "answerPos", "answer", "solved", "star", "favorite", "shot", "text"] },
  { key: "foreshadow", label: "伏笔", fields: ["firstPos", "guess", "resolvePos", "reality", "guessSuccess", "star", "favorite", "shot", "text"] },
  { key: "forecast", label: "预测", fields: ["prediction", "actual", "predSuccess", "star", "favorite", "shot", "text"] }
];

const WORLDVIEW = ["现代", "近现代", "架空", "奇幻", "历史", "古代", "末世", "童话", "神话", "改编", "科幻"];
const GENRE = ["日常", "青春校园", "都市", "悬疑", "冒险", "推理", "职场", "恐怖", "战争"];
const ATMOSPHERE = ["喜剧", "悲剧", "治愈", "黑暗", "轻松", "欢乐", "压抑", "浪漫", "温馨", "荒诞", "史诗感"];
const RELATIONS = ["兄妹", "姐弟", "亲属", "朋友", "同事", "同学", "师生", "上下级", "婚约者", "搭档", "伙伴", "主从", "对手", "同盟", "宿敌", "青梅竹马"];

// 心情
const MOOD_GROUPS = [
  ["😊", "🤩", "😌", "🥰", "🥳", "✨", "😂", "😆", "🤣", "😇", "🤭", "🙂", "😋", "🤗", "😎"],
  ["🥹", "🥺", "😳", "🫢"],
  ["😭", "😢", "😔", "💔", "🤕", "😞", "🥲", "😥", "☹️", "🙁", "😩", "😖", "🫤"],
  ["😣", "😡", "😠", "😤", "🙄", "😒", "😏", "🤡"],
  ["😲", "😮", "😯", "😦", "😧", "😨", "😱", "😵", "😵‍💫", "🫪", "😮‍💨"],
  ["🤔", "🧐", "🤨", "😐", "😑", "😶", "🤐"],
  ["😫", "😓", "😅", "😪", "😴", "🤧", "🥵", "🥶", "🥱", "🤤", "🫠", "🫩"],
  ["😰", "😟", "😬"]
];
const MOOD_EMOJIS = MOOD_GROUPS.reduce((acc, g) => {
  g.forEach((m) => { if (!acc.includes(m)) acc.push(m); });
  return acc;
}, []);

const STAR_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.8 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z'/></svg>";
const HEART_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 21s-7.5-4.9-9.8-9.2C.6 8.6 2.4 5 5.7 5c2 0 3.4 1.1 4.3 2.4L12 9.3l2-1.9C14.9 6.1 16.3 5 18.3 5c3.3 0 5.1 3.6 3.5 6.8C19.5 16.1 12 21 12 21z'/></svg>";

// 运行态
let notesDoc = null;
let uiFilter = null;
const foldSet = new Set();
let notesAddTarget = null;
let saveTimer = null;
let notesInited = false;
let moodPickerCtx = null;
const shotUrlCache = {};

function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// 中国时区当日，返回 YYYY-MM-DD
function todayCN() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date());
  } catch (_) {
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
}

// 日期统一
function normalizeDate(value) {
  return String(value || "").trim().replace(/\./g, "-");
}

function formatCN(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizeDate(value));
  if (!m) return value || "未填日期";
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`;
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

// 持久化
async function loadDoc() {
  notesDoc = await NotesDB.getMainDoc();
  uiFilter = Object.assign({}, notesDoc.settings);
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

// 树定位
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

// 角色身份：优先用角色模板 id，其次用角色名；跨日期重复添加同一角色时据此聚合记录
function charIdentity(route) {
  return route.charId ? `c:${route.charId}` : `n:${route.charName || "共通线"}`;
}

function countCharRecords(game, route) {
  const id = charIdentity(route);
  let n = 0;
  (game.dates || []).forEach((d) => (d.routes || []).forEach((r) => {
    if (charIdentity(r) === id) n += (r.records || []).length;
  }));
  return n;
}

function emptyGameFilter() {
  return { dateFrom: "", dateTo: "", routeChar: "", selectedTypes: [], moodFilter: [], starFilter: "", heartFilter: "", favoriteOnly: false, shotOnly: false };
}

function gameFilterOf(game) {
  return Object.assign(emptyGameFilter(), game.filter || {});
}

// 筛选
function recordMatchesFilter(record, route, date, game, filter) {
  if (filter.selectedTypes && filter.selectedTypes.length && !filter.selectedTypes.includes(record.type)) return false;
  if (filter.moodFilter && filter.moodFilter.length) {
    const moods = record.mood || [];
    if (!moods.some((m) => filter.moodFilter.includes(m))) return false;
  }
  if (filter.starFilter && record.star !== Number(filter.starFilter)) return false;
  if (filter.heartFilter && record.heart !== Number(filter.heartFilter)) return false;
  if (filter.favoriteOnly && !record.favorite) return false;
  if (filter.shotOnly && !record.shot) return false;
  if (filter.dateId && date.id !== filter.dateId) return false;
  if (filter.routeChar && route.id !== filter.routeChar) return false;
  if (filter.dateFrom && normalizeDate(date.dateStr || "") < normalizeDate(filter.dateFrom)) return false;
  if (filter.dateTo && normalizeDate(date.dateStr || "") > normalizeDate(filter.dateTo)) return false;
  return true;
}

function filteredTree(filter) {
  const f = filter || uiFilter;
  return notesDoc.games
    .filter((g) => !f.gameId || g.id === f.gameId)
    .map((g) => {
      const dates = (g.dates || [])
        .filter((d) => !f.dateFrom || normalizeDate(d.dateStr) >= normalizeDate(f.dateFrom))
        .filter((d) => !f.dateTo || normalizeDate(d.dateStr) <= normalizeDate(f.dateTo))
        .map((d) => {
          const routes = (d.routes || [])
            .filter((r) => !f.routeChar || r.id === f.routeChar)
            .map((r) => ({ ...r, records: (r.records || []).filter((rec) => recordMatchesFilter(rec, r, d, g, f)) }));
          return { ...d, routes };
        })
        .filter((d) => d.routes.length || (!f.routeChar && d.routes.length === 0));
      return { ...g, dates };
    });
}

// 渲染
function renderNotes() {
  const container = $("#notes-list-container");
  if (!container) return;
  const tree = filteredTree();
  if (!notesDoc.games.length) {
    container.innerHTML = `<div class="notes-empty-hint">还没有记录，点击上方「+ 添加游戏」开始。</div>`;
    return;
  }
  container.innerHTML = tree.map(renderGameBlock).join("");
  resolveShotImages(container);
  refreshTopFilterControls();
}

// 顶部筛选下拉选项回填
function refreshTopFilterControls() {
  const gameSel = $("[data-filter='gameId']");
  if (gameSel) {
    const current = uiFilter.gameId || "";
    gameSel.innerHTML = `<option value="">全部游戏</option>` + notesDoc.games
      .map((g) => `<option value="${g.id}">${escapeHtml(g.gameName)}</option>`).join("");
    gameSel.value = current;
  }
  const routeSel = $("[data-filter='routeChar']");
  if (routeSel) {
    const roles = new Map();
    notesDoc.games.forEach((g) => (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => roles.set(r.id, r.charName || "共通线"))));
    routeSel.innerHTML = `<option value="">全部路线</option>` + [...roles.entries()]
      .map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("");
    routeSel.value = uiFilter.routeChar || "";
  }
}

function renderGameBlock(game) {
  const gameOpen = !foldSet.has("g:" + game.id);
  const totalRecords = countGameRecords(game);
  const totalFav = countGameFavorites(game);
  const cover = game.cover ? getWebImageUrl(game.cover) : "";
  const gFilter = gameFilterOf(game);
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
        <input class="notes-field-input" data-game-field="startDate" value="${escapeHtml(game.startDate || "")}" placeholder="开始日期">
        <input class="notes-field-input" data-game-field="endDate" value="${escapeHtml(game.endDate || "")}" placeholder="结束日期">
        <input class="notes-field-input" data-game-field="duration" value="${escapeHtml(game.duration || "")}" placeholder="时长">
        ${renderFullRouteGroup(game)}
      </div>
      ${renderGameFilterRow(game, gFilter)}
      <div class="notes-game-completion">
        <label class="notes-check"><input type="checkbox" data-game-field="completed" ${game.completed ? "checked" : ""}> 游戏已完成</label>
        ${game.completed ? renderGameCompletion(game) : ""}
      </div>
      <div class="notes-date-list">
        ${renderLocalFilteredDates(game, gFilter).map(renderDateBlock).join("") || `<div class="notes-empty-hint">暂无日期</div>`}
      </div>
      <div class="notes-center-row">
        <button class="notes-add-btn" data-add-date="${game.id}">+ 添加日期</button>
      </div>
    ` : ""}
  </div>`;
}

// 全通选择
function renderFullRouteGroup(game) {
  const yes = game.fullRoute === true;
  const no = game.fullRoute === false;
  return `
  <div class="notes-yn-group" data-fullroute-game="${game.id}">
    <span class="notes-rating-label">全通</span>
    <button type="button" class="notes-yn-btn ${yes ? "active" : ""}" data-yn="yes">是</button>
    <button type="button" class="notes-yn-btn ${no ? "active" : ""}" data-yn="no">否</button>
  </div>`;
}

function renderGameFilterRow(game, gFilter) {
  const typeChips = RECORD_TYPES.map((t) =>
    `<button type="button" class="notes-add-chip ${gFilter.selectedTypes.includes(t.key) ? "active" : ""}" data-game-filter-type="${t.key}" data-game-id="${game.id}">${t.label}</button>`).join("");
  const moodChips = (gFilter.moodFilter || []).map((m) =>
    `<button type="button" class="notes-add-chip active" data-game-filter-mood="${escapeHtml(m)}" data-game-id="${game.id}">${escapeHtml(m)}</button>`).join("");
  return `
  <div class="notes-game-filter">
    <div class="notes-game-filter-row">
      <div class="notes-filter-date">
        <input class="notes-field-input" type="date" data-game-filter="dateFrom" data-game-id="${game.id}" value="${escapeHtml(gFilter.dateFrom || "")}" aria-label="日期起">
        <span class="notes-filter-sep">—</span>
        <input class="notes-field-input" type="date" data-game-filter="dateTo" data-game-id="${game.id}" value="${escapeHtml(gFilter.dateTo || "")}" aria-label="日期止">
      </div>
      <select class="notes-field-select" data-game-filter="routeChar" data-game-id="${game.id}">
        <option value="">全部路线</option>${routeOptions(game)}
      </select>
      <select class="notes-field-select" data-game-filter="starFilter" data-game-id="${game.id}">
        <option value="">星评不限</option>
        <option value="1" ${gFilter.starFilter == 1 ? "selected" : ""}>★</option>
        <option value="2" ${gFilter.starFilter == 2 ? "selected" : ""}>★★</option>
        <option value="3" ${gFilter.starFilter == 3 ? "selected" : ""}>★★★</option>
        <option value="4" ${gFilter.starFilter == 4 ? "selected" : ""}>★★★★</option>
        <option value="5" ${gFilter.starFilter == 5 ? "selected" : ""}>★★★★★</option>
      </select>
      <select class="notes-field-select" data-game-filter="heartFilter" data-game-id="${game.id}">
        <option value="">心评不限</option>
        <option value="1" ${gFilter.heartFilter == 1 ? "selected" : ""}>♥</option>
        <option value="2" ${gFilter.heartFilter == 2 ? "selected" : ""}>♥♥</option>
        <option value="3" ${gFilter.heartFilter == 3 ? "selected" : ""}>♥♥♥</option>
        <option value="4" ${gFilter.heartFilter == 4 ? "selected" : ""}>♥♥♥♥</option>
        <option value="5" ${gFilter.heartFilter == 5 ? "selected" : ""}>♥♥♥♥♥</option>
      </select>
      <label class="notes-check"><input type="checkbox" data-game-filter="favoriteOnly" data-game-id="${game.id}" ${gFilter.favoriteOnly ? "checked" : ""}> 收藏点</label>
      <label class="notes-check"><input type="checkbox" data-game-filter="shotOnly" data-game-id="${game.id}" ${gFilter.shotOnly ? "checked" : ""}> 截图</label>
    </div>
    <div class="notes-type-chips">${typeChips}</div>
    <div class="notes-mood-row">
      <button type="button" class="notes-add-chip" data-game-mood-btn="${game.id}">心情</button>
      <div class="notes-mood-chips">${moodChips}</div>
    </div>
  </div>`;
}

function renderLocalFilteredDates(game, gFilter) {
  return (game.dates || []).map((d) => {
    const routes = (d.routes || []).map((r) => ({
      ...r,
      records: (r.records || []).filter((rec) => recordMatchesFilter(rec, r, d, game, gFilter))
    }));
    return { ...d, routes };
  }).filter((d) => d.routes.length || (!gFilter.routeChar && d.routes.length === 0));
}

function renderGameCompletion(game) {
  return `
  <div class="notes-completion-grid">
    ${comboHtml("worldview", WORLDVIEW, game.worldview, "世界观", game.id)}
    ${comboHtml("genre", GENRE, game.genre, "题材", game.id)}
    ${comboHtml("atmosphere", ATMOSPHERE, game.atmosphere, "故事氛围", game.id)}
    <input class="notes-field-input" data-game-field="themeText" value="${escapeHtml(game.themeText || "")}" placeholder="主题（可空）">
    <div class="notes-rating-row">
      <span class="notes-rating-label">评分</span>${renderRating("star", game.star || 0, "game", game.id)}
      <span class="notes-rating-label">喜爱度</span>${renderRating("heart", game.heart || 0, "game", game.id)}
    </div>
    <textarea class="notes-field-textarea" data-game-field="review" placeholder="通关感想">${escapeHtml(game.review || "")}</textarea>
  </div>`;
}

function renderDateBlock(date) {
  const open = !foldSet.has("d:" + date.id);
  const parts = (normalizeDate(date.dateStr) || todayCN()).split("-");
  const y = parts[0] || "";
  const m = parts[1] || "";
  const d = parts[2] || "";
  return `
  <div class="notes-date-block" data-date-id="${date.id}">
    <div class="notes-date-header">
      <button class="notes-fold-btn" data-fold="d:${date.id}">${open ? "▼" : "▲"}</button>
      <div class="notes-date-wheel">
        ${wheelSegment("year", y, date.id)}
        <span class="notes-date-sep">年</span>
        ${wheelSegment("month", m, date.id)}
        <span class="notes-date-sep">月</span>
        ${wheelSegment("day", d, date.id)}
        <span class="notes-date-sep">日</span>
      </div>
      <button class="notes-del-btn" data-del-date="${date.id}">×</button>
    </div>
    ${open ? `
      <div class="notes-route-list">
        ${(date.routes || []).map(renderRouteBlock).join("") || `<div class="notes-empty-hint">暂无路线</div>`}
      </div>
      <div class="notes-route-add-row">
        <input class="notes-field-input" data-free-route="${date.id}" placeholder="共通线 / 真相线等，可自行填写">
        <button type="button" class="notes-add-chip" data-add-free-route="${date.id}">+ 路线</button>
        <button type="button" class="notes-add-btn" data-add-route="${date.id}">+ 添加路线</button>
      </div>
    ` : ""}
  </div>`;
}

function wheelSegment(field, value, dateId) {
  return `
  <span class="notes-wheel-seg">
    <button type="button" class="notes-wheel-btn" data-wheel="${field}" data-dir="up" data-date-id="${dateId}">▲</button>
    <input class="notes-date-wheel-input" type="number" min="1" data-date-wheel="${field}" data-date-id="${dateId}" value="${escapeHtml(value)}">
    <button type="button" class="notes-wheel-btn" data-wheel="${field}" data-dir="down" data-date-id="${dateId}">▼</button>
  </span>`;
}

function renderRouteBlock(route) {
  const open = !foldSet.has("r:" + route.id);
  const repeated = route.repeated;
  const img = route.charImg ? getWebImageUrl(route.charImg) : "";
  const game = notesDoc.games.find((g) => (g.dates || []).some((d) => (d.routes || []).some((r) => r.id === route.id)));
  const count = game ? countCharRecords(game, route) : (route.records || []).length;
  const countOpen = foldSet.has("rc:" + route.id);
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
            ${comboHtml("relation", RELATIONS, route.relation, "关系", route.id)}
            <textarea class="notes-field-textarea" data-route-field="firstImpression" placeholder="初印象">${escapeHtml(route.firstImpression || "")}</textarea>
            <div class="notes-record-count" data-route-count="${route.id}" data-count-toggle="${route.id}">${count} 条记录</div>
            ${countOpen ? renderRecordCountBreakdown(route) : ""}
          </div>
        </div>` : ""}
      <div class="notes-record-list">
        ${(route.records || []).map((rec) => renderRecordCard(rec, route.id)).join("")}
      </div>
      <div class="notes-add-record-row">
        ${RECORD_TYPES.map((t) => `<button type="button" class="notes-add-chip" data-add-record="${route.id}" data-type="${t.key}">+ ${t.label}</button>`).join("")}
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

function renderRecordCountBreakdown(route) {
  const byType = {};
  (route.records || []).forEach((rec) => { byType[rec.type] = (byType[rec.type] || 0) + 1; });
  const rows = RECORD_TYPES.map((t) => byType[t.key] ? `<div class="notes-count-row">${t.label}：${byType[t.key]} 条</div>` : "").join("");
  return `<div class="notes-count-breakdown">${rows || "<div class='notes-count-row'>暂无记录</div>"}</div>`;
}

function renderRecordCard(record, routeId) {
  const typeMeta = RECORD_TYPES.find((t) => t.key === record.type) || {};
  const typeLabel = typeMeta.label || record.type;
  const mood = record.mood || [];
  return `
  <div class="notes-record-card" data-record-id="${record.id}">
    <div class="notes-record-head">
      <span class="notes-record-type">${typeLabel}</span>
      ${record.favorite ? `<span class="notes-fav-tag">收藏点</span>` : ""}
      ${mood.map((m) => `<span class="notes-mood-tag">${escapeHtml(m)}</span>`).join("")}
      ${(record.links || []).length ? `<span class="notes-link-tag">关联 ${record.links.length}</span>` : ""}
      <button type="button" class="notes-del-btn" data-del-record="${record.id}">×</button>
    </div>
    <div class="notes-record-body">
      ${renderRecordEditor(record, typeMeta)}
      ${renderLinkRow(record)}
    </div>
  </div>`;
}

function renderRecordEditor(record, typeMeta) {
  const fields = typeMeta.fields || ["text"];
  const rows = [];
  const controlRow = [];
  if (fields.includes("mood")) controlRow.push(moodPickerBtn(record));
  if (fields.includes("star")) controlRow.push(renderRating("star", record.star || 0, "record", record.id));
  if (fields.includes("heart")) controlRow.push(renderRating("heart", record.heart || 0, "record", record.id));
  if (fields.includes("favorite")) controlRow.push(`<label class="notes-check"><input type="checkbox" data-record-check="favorite" ${record.favorite ? "checked" : ""}> 收藏点</label>`);
  if (fields.includes("shot")) controlRow.push(shotDropzone(record));
  if (controlRow.length) rows.push(`<div class="notes-record-row">${controlRow.join("")}</div>`);

  if (fields.includes("subType")) rows.push(comboHtml("subType", typeMeta.subOptions || [], record.subType, "分类", record.id));
  if (fields.includes("endingName")) rows.push(fieldInput(record, "endingName", "结局名称"));
  if (fields.includes("firstPos")) rows.push(fieldInput(record, "firstPos", "首次出现位置"));
  if (fields.includes("question")) rows.push(fieldInput(record, "question", "问题"));
  if (fields.includes("answerPos")) rows.push(fieldInput(record, "answerPos", "解答位置"));
  if (fields.includes("answer")) rows.push(fieldInput(record, "answer", "答案"));
  if (fields.includes("solved")) rows.push(`<label class="notes-check"><input type="checkbox" data-record-check="solved" ${record.solved ? "checked" : ""}> 已解决</label>`);
  if (fields.includes("guess")) rows.push(fieldInput(record, "guess", "猜测"));
  if (fields.includes("resolvePos")) rows.push(fieldInput(record, "resolvePos", "回收位置"));
  if (fields.includes("reality")) rows.push(fieldInput(record, "reality", "实际解释"));
  if (fields.includes("guessSuccess")) rows.push(`<label class="notes-check"><input type="checkbox" data-record-check="guessSuccess" ${record.guessSuccess ? "checked" : ""}> 猜测成功</label>`);
  if (fields.includes("prediction")) rows.push(fieldInput(record, "prediction", "猜测"));
  if (fields.includes("actual")) rows.push(fieldInput(record, "actual", "实际展开"));
  if (fields.includes("predSuccess")) rows.push(`<label class="notes-check"><input type="checkbox" data-record-check="predSuccess" ${record.predSuccess ? "checked" : ""}> 猜测成功</label>`);
  if (fields.includes("quote")) rows.push(fieldTextarea(record, "quote", "摘录内容"));
  if (fields.includes("impression")) rows.push(fieldTextarea(record, "impression", "感想"));
  if (fields.includes("text")) rows.push(fieldTextarea(record, "text", "备注文本"));
  return rows.join("");
}

function fieldInput(record, field, placeholder) {
  return `<input class="notes-field-input" data-record-field="${field}" value="${escapeHtml(record[field] || "")}" placeholder="${placeholder}">`;
}

function fieldTextarea(record, field, placeholder) {
  return `<textarea class="notes-field-textarea" data-record-field="${field}" placeholder="${placeholder}">${escapeHtml(record[field] || "")}</textarea>`;
}

function moodPickerBtn(record) {
  const chips = (record.mood || []).map((m) => `<span class="notes-mood-tag">${escapeHtml(m)}</span>`).join("");
  return `
  <span class="notes-mood-inline">
    <button type="button" class="notes-add-chip" data-record-mood-btn="${record.id}">心情</button>
    <span class="notes-mood-chips">${chips}</span>
  </span>`;
}

function shotDropzone(record) {
  const thumb = record.shot
    ? `<img class="notes-shot-thumb" data-shot-id="${escapeHtml(record.shot)}" alt="截图">
       <button type="button" class="notes-shot-remove" data-shot-remove="${record.id}">×</button>`
    : "";
  return `
  <div class="notes-shot-drop" data-shot-record="${record.id}">
    <input type="file" accept="image/*" data-shot-input="${record.id}" hidden>
    <span class="notes-shot-hint">📷 选图或拖放到此处</span>
    ${thumb}
  </div>`;
}

function renderLinkRow(record) {
  const links = (record.links || []).map((lid) => {
    const target = locateRecord(lid);
    const label = target ? `${(RECORD_TYPES.find((t) => t.key === target.record.type) || {}).label || target.record.type} · ${escapeHtml((target.record.text || target.record.quote || target.record.question || "未命名").slice(0, 12))}` : "已删除";
    return `<button type="button" class="notes-link-chip" data-link-jump="${lid}">${label}</button>`;
  }).join("");
  const pickerOpen = foldSet.has("lk:" + record.id);
  return `
  <div class="notes-link-row">
    <button type="button" class="notes-add-chip" data-link-toggle="${record.id}">关联笔记</button>
    <div class="notes-link-chips">${links}</div>
    ${pickerOpen ? renderLinkPicker(record) : ""}
  </div>`;
}

function renderLinkPicker(record) {
  const self = locateRecord(record.id);
  const candidates = [];
  if (self) {
    notesDoc.games.forEach((g) => {
      if (g.id !== self.game.id) return;
      (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => (r.records || []).forEach((rec) => {
        if (rec.id !== record.id) candidates.push(rec);
      })));
    });
  }
  if (!candidates.length) return `<div class="notes-empty-hint">暂无可关联的笔记</div>`;
  const rows = candidates.map((rec) => {
    const checked = (record.links || []).includes(rec.id) ? "checked" : "";
    const label = (RECORD_TYPES.find((t) => t.key === rec.type) || {}).label || rec.type;
    const excerpt = escapeHtml((rec.text || rec.quote || rec.question || "未命名").slice(0, 16));
    return `<label class="notes-check notes-link-pick"><input type="checkbox" data-link-pick="${rec.id}" ${checked}> ${label} · ${excerpt}</label>`;
  }).join("");
  return `<div class="notes-link-picker">${rows}</div>`;
}

function renderRating(kind, value, scope, id) {
  const max = 5;
  const icon = kind === "star" ? STAR_SVG : HEART_SVG;
  let html = `<div class="notes-rating notes-rating-${kind}" data-rating-scope="${scope}" data-rating-id="${id}" data-rating-kind="${kind}">`;
  for (let i = 1; i <= max; i++) {
    html += `<button type="button" class="notes-rate-star ${i <= value ? "active" : ""}" data-rate="${i}">${icon}</button>`;
  }
  return html + "</div>";
}

function comboHtml(field, options, value, placeholder, ownerId) {
  const sorted = [...options].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const scopeAttr = ownerId ? ` data-combo-owner="${ownerId}"` : "";
  return `
  <input class="notes-field-input notes-combo" list="notes-combo-${field}-${ownerId || "common"}" data-combo="${field}"${scopeAttr} value="${escapeHtml(value || "")}" placeholder="${placeholder}">
  <datalist id="notes-combo-${field}-${ownerId || "common"}">${sorted.map((o) => `<option value="${o}">`).join("")}</datalist>`;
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

// 截图：图片落 IndexedDB，记录里只存图片 id
async function resolveShotImages(container) {
  $all("[data-shot-id]", container).forEach(async (img) => {
    const id = img.dataset.shotId;
    if (shotUrlCache[id]) { img.src = shotUrlCache[id]; return; }
    try {
      const blob = await NotesDB.getImage(id);
      if (blob) {
        const url = URL.createObjectURL(blob);
        shotUrlCache[id] = url;
        img.src = url;
      }
    } catch (_) {}
  });
}

async function saveShotToRecord(record, file) {
  if (!file) return;
  const id = NotesDB.uid("img");
  await NotesDB.putImage(id, file);
  record.shot = id;
  record.updatedAt = Date.now();
  scheduleSave();
}

// 新增：游戏、日期、路线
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
    startDate: todayCN(),
    endDate: "", duration: "", fullRoute: null,
    completed: false, worldview: "", genre: "", atmosphere: "", themeText: "",
    star: 0, heart: 0, review: "",
    filter: emptyGameFilter(),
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
  const date = { id: NotesDB.uid("date"), dateStr: todayCN(), routes: [] };
  if (lastRoute) {
    const copy = JSON.parse(JSON.stringify(lastRoute));
    copy.id = NotesDB.uid("route");
    copy.records = [];
    copy.completed = false;
    copy.duration = "";
    copy.clearMood = "";
    copy.routeStar = 0;
    copy.afterImpression = "";
    copy.routeReview = "";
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
  const game = findGame(gameIdOfDate(dateId));
  const repeated = !!(game && game.dates.some((d) => (d.routes || []).some((r) =>
    selection.charId ? r.charId === selection.charId : r.charName === selection.charName)));
  const route = {
    id: NotesDB.uid("route"),
    charId: selection.charId || "",
    gameId: selection.gameId || "",
    charName: selection.charName || "共通线",
    charImg: selection.charImg || "",
    relation: "", firstImpression: "",
    repeated,
    completed: false, duration: "", clearMood: "", routeStar: 0,
    afterImpression: "", routeReview: "",
    records: []
  };
  date.routes.push(route);
  scheduleSave();
  renderNotes();
}

function addFreeRouteToDate(dateId, text) {
  const date = locateDate(dateId);
  if (!date) return;
  const name = String(text || "").trim();
  if (!name) { alert("请填写路线名称（共通线 / 真相线等）"); return; }
  addRouteToDate(dateId, { charId: "", gameId: "", charName: name, charImg: "" });
}

// 记录编辑器
function defaultRecord(type) {
  const record = {
    id: NotesDB.uid("rec"),
    type,
    mood: [], star: 0, heart: 0, favorite: false, shot: "",
    text: "", links: [], createdAt: Date.now(), updatedAt: Date.now()
  };
  if (type === "plot" || type === "emotion") record.subType = "";
  if (type === "ending") record.endingName = "";
  if (type === "quote") { record.quote = ""; record.impression = ""; }
  if (type === "question") { record.firstPos = ""; record.question = ""; record.answerPos = ""; record.answer = ""; record.solved = false; }
  if (type === "foreshadow") { record.firstPos = ""; record.guess = ""; record.resolvePos = ""; record.reality = ""; record.guessSuccess = false; }
  if (type === "forecast") { record.prediction = ""; record.actual = ""; record.predSuccess = false; }
  return record;
}

function openRecordEditor(routeId, type) {
  const route = locateRoute(routeId);
  if (!route) return;
  const record = defaultRecord(type);
  route.records.push(record);
  scheduleSave();
  renderNotes();
  const card = $(`[data-record-id="${record.id}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
}

// 心情选择弹窗
function ensureMoodPanel() {
  let panel = $("#notes-mood-panel");
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "notes-mood-panel";
  panel.className = "notes-mood-panel hidden";
  $(".mode-wrap[data-mode='notes']").appendChild(panel);
  return panel;
}

function openMoodPicker(ctx) {
  moodPickerCtx = ctx;
  const panel = ensureMoodPanel();
  const emitted = new Set();
  panel.innerHTML = MOOD_GROUPS.map((group) =>
    `<div class="notes-mood-row">${group.filter((m) => {
      if (emitted.has(m)) return false;
      emitted.add(m);
      return true;
    }).map((m) => {
      const selected = (ctx.moods || []).includes(m);
      return `<button type="button" class="notes-mood-emoji ${selected ? "active" : ""}" data-mood-emoji="${escapeHtml(m)}">${escapeHtml(m)}</button>`;
    }).join("")}</div>`).join("");
  panel.classList.remove("hidden");
}

function closeMoodPicker() {
  const panel = $("#notes-mood-panel");
  if (panel) panel.classList.add("hidden");
  moodPickerCtx = null;
}

function applyMoodSelection(emoji) {
  if (!moodPickerCtx) return;
  const ctx = moodPickerCtx;
  let arr = ctx.moods || [];
  arr = toggleList(arr, emoji);
  ctx.moods = arr;
  if (ctx.scope === "record" && ctx.recordId) {
    const hit = locateRecord(ctx.recordId);
    if (hit) hit.record.mood = arr;
  } else if (ctx.scope === "game" && ctx.gameId) {
    const g = findGame(ctx.gameId);
    if (g) { g.filter = g.filter || emptyGameFilter(); g.filter.moodFilter = arr; }
  } else {
    uiFilter.moodFilter = arr;
  }
  scheduleSave();
  if (ctx.scope === "top") persistSettings();
  renderNotes();
  const panel = $("#notes-mood-panel");
  if (panel) {
    $all("[data-mood-emoji]", panel).forEach((b) => b.classList.toggle("active", arr.includes(b.dataset.moodEmoji)));
  }
}

// 弹窗拦截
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

// 入口兜底：initNotesModule 若在读取存档处中断、或 wrap 委托器没绑上，仍能打开弹窗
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
    // info 为空时传 null，退回弹窗自带的游戏列表页，先选游戏再选角色
    window.openAnnualGlobalCharModal(null, "notesRoute", info || null);
    return;
  }
  const modal = $("#annual-global-char-modal");
  if (modal) modal.classList.add("active");
}

// 事件委托
function bindNotesEvents() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap || wrap.dataset.notesBound) return;
  wrap.dataset.notesBound = "1";

  wrap.addEventListener("click", (e) => {
    // Notes 内部点击不向 document 冒泡，避免 annual.js 全局委托器把刚打开的选择弹窗误判为遮罩点击而立即关闭
    e.stopPropagation();

    const outsideMood = e.target.closest("#notes-mood-panel");
    if (!outsideMood && moodPickerCtx) { closeMoodPicker(); }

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
      const gid = date ? gameIdOfDate(date.id) : null;
      if (date) openCharModal(date.id, gid);
      return;
    }
    const addFreeRoute = e.target.closest("[data-add-free-route]");
    if (addFreeRoute) {
      const dateId = addFreeRoute.dataset.addFreeRoute;
      const input = $(`[data-free-route="${dateId}"]`);
      addFreeRouteToDate(dateId, input ? input.value : "");
      return;
    }
    const addRec = e.target.closest("[data-add-record]");
    if (addRec) { openRecordEditor(addRec.dataset.addRecord, addRec.dataset.type); return; }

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

    const gType = e.target.closest("[data-game-filter-type]");
    if (gType) {
      const g = findGame(gType.dataset.gameId);
      if (g) { g.filter = g.filter || emptyGameFilter(); g.filter.selectedTypes = toggleList(g.filter.selectedTypes || [], gType.dataset.gameFilterType); scheduleSave(); renderNotes(); }
      return;
    }
    const gMood = e.target.closest("[data-game-filter-mood]");
    if (gMood) {
      const g = findGame(gMood.dataset.gameId);
      if (g) { g.filter = g.filter || emptyGameFilter(); g.filter.moodFilter = toggleList(g.filter.moodFilter || [], gMood.dataset.gameFilterMood); scheduleSave(); renderNotes(); }
      return;
    }
    const gMoodBtn = e.target.closest("[data-game-mood-btn]");
    if (gMoodBtn) {
      const g = findGame(gMoodBtn.dataset.gameMoodBtn);
      if (g) openMoodPicker({ scope: "game", gameId: g.id, moods: (g.filter && g.filter.moodFilter) || [] });
      return;
    }
    const recMoodBtn = e.target.closest("[data-record-mood-btn]");
    if (recMoodBtn) {
      const hit = locateRecord(recMoodBtn.dataset.recordMoodBtn);
      if (hit) openMoodPicker({ scope: "record", recordId: hit.record.id, moodRef: hit.record, moods: hit.record.mood || [] });
      return;
    }
    const moodEmoji = e.target.closest("[data-mood-emoji]");
    if (moodEmoji) { applyMoodSelection(moodEmoji.dataset.moodEmoji); return; }

    const yn = e.target.closest("[data-yn]");
    if (yn) {
      const group = yn.closest("[data-fullroute-game]");
      const g = group && findGame(group.dataset.fullrouteGame);
      if (g) { g.fullRoute = yn.dataset.yn === "yes"; scheduleSave(); renderNotes(); }
      return;
    }

    const wheel = e.target.closest("[data-wheel]");
    if (wheel) { adjustDateWheel(wheel.dataset.dateId, wheel.dataset.wheel, wheel.dataset.dir); return; }

    const countToggle = e.target.closest("[data-count-toggle]");
    if (countToggle) {
      const key = "rc:" + countToggle.dataset.countToggle;
      foldSet.has(key) ? foldSet.delete(key) : foldSet.add(key);
      renderNotes(); return;
    }

    const linkToggle = e.target.closest("[data-link-toggle]");
    if (linkToggle) {
      const key = "lk:" + linkToggle.dataset.linkToggle;
      foldSet.has(key) ? foldSet.delete(key) : foldSet.add(key);
      renderNotes(); return;
    }
    const linkPick = e.target.closest("[data-link-pick]");
    if (linkPick) {
      const card = linkPick.closest("[data-record-id]");
      const hit = card && locateRecord(card.dataset.recordId);
      if (hit) {
        const links = new Set(hit.record.links || []);
        linkPick.checked ? links.add(linkPick.dataset.linkPick) : links.delete(linkPick.dataset.linkPick);
        hit.record.links = [...links];
        scheduleSave(); renderNotes();
      }
      return;
    }
    const linkJump = e.target.closest("[data-link-jump]");
    if (linkJump) { jumpToRecord(linkJump.dataset.linkJump); return; }

    const shotRemove = e.target.closest("[data-shot-remove]");
    if (shotRemove) {
      const hit = locateRecord(shotRemove.dataset.shotRemove);
      if (hit) { hit.record.shot = ""; scheduleSave(); renderNotes(); }
      return;
    }
    const shotZone = e.target.closest("[data-shot-record]");
    if (shotZone && !e.target.closest("[data-shot-remove]")) {
      const input = $(`[data-shot-input="${shotZone.dataset.shotRecord}"]`);
      if (input) input.click();
      return;
    }

    const delGame = e.target.closest("[data-del-game]");
    if (delGame) { if (confirm("确定删除该游戏及其全部记录？")) { deleteGame(delGame.dataset.delGame); } return; }
    const delDate = e.target.closest("[data-del-date]");
    if (delDate) { if (confirm("确定删除该日期及其路线？")) { deleteDate(delDate.dataset.delDate); } return; }
    const delRoute = e.target.closest("[data-del-route]");
    if (delRoute) { if (confirm("确定删除该路线及其记录？")) { deleteRoute(delRoute.dataset.delRoute); } return; }
    const delRec = e.target.closest("[data-del-record]");
    if (delRec) { if (confirm("删除该条记录？")) { deleteRecord(delRec.dataset.delRecord); } return; }

    const rate = e.target.closest(".notes-rate-star");
    if (rate) {
      const box = rate.closest(".notes-rating");
      const val = Number(rate.dataset.rate);
      applyRating(box, val);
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
    const recordField = e.target.closest("[data-record-field]");
    if (recordField) { applyRecordField(recordField); return; }
    const wheelInput = e.target.closest("[data-date-wheel]");
    if (wheelInput) { applyDateWheelInput(wheelInput); return; }
    const filter = e.target.closest("[data-game-filter]");
    if (filter) {
      const g = findGame(filter.dataset.gameId);
      if (g) { g.filter = g.filter || emptyGameFilter(); g.filter[filter.dataset.gameFilter] = filter.type === "checkbox" ? filter.checked : filter.value; scheduleSave(); }
      return;
    }
  });

  wrap.addEventListener("change", (e) => {
    const gameField = e.target.closest("[data-game-field]");
    if (gameField) { applyGameField(gameField); return; }
    const routeField = e.target.closest("[data-route-field]");
    if (routeField) { applyRouteField(routeField); return; }
    const gFilter = e.target.closest("[data-game-filter]");
    if (gFilter) {
      const g = findGame(gFilter.dataset.gameId);
      if (g) { g.filter = g.filter || emptyGameFilter(); g.filter[gFilter.dataset.gameFilter] = gFilter.type === "checkbox" ? gFilter.checked : gFilter.value; scheduleSave(); renderNotes(); }
      return;
    }
    const recordCheck = e.target.closest("[data-record-check]");
    if (recordCheck) {
      const card = recordCheck.closest("[data-record-id]");
      const hit = card && locateRecord(card.dataset.recordId);
      if (hit) { hit.record[recordCheck.dataset.recordCheck] = recordCheck.checked; scheduleSave(); }
      return;
    }
    const shotInput = e.target.closest("[data-shot-input]");
    if (shotInput) {
      const hit = locateRecord(shotInput.dataset.shotInput);
      if (hit && shotInput.files[0]) {
        saveShotToRecord(hit.record, shotInput.files[0]).then(() => renderNotes());
      }
      return;
    }
  });

  wrap.addEventListener("dragover", (e) => {
    const zone = e.target.closest("[data-shot-record]");
    if (zone) { e.preventDefault(); zone.classList.add("dragover"); }
  });
  wrap.addEventListener("dragleave", (e) => {
    const zone = e.target.closest("[data-shot-record]");
    if (zone) zone.classList.remove("dragover");
  });
  wrap.addEventListener("drop", async (e) => {
    const zone = e.target.closest("[data-shot-record]");
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove("dragover");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    const hit = locateRecord(zone.dataset.shotRecord);
    if (hit && file) { await saveShotToRecord(hit.record, file); renderNotes(); }
  });

  // 顶部筛选
  const bar = $("#notes-filter-bar");
  if (bar) {
    const barApply = (e) => {
      const f = e.target.closest("[data-filter]");
      if (!f) return;
      uiFilter[f.dataset.filter] = f.type === "checkbox" ? f.checked : f.value;
      persistSettings(); renderNotes();
    };
    bar.addEventListener("input", barApply);
    bar.addEventListener("change", barApply);
  }

  // 顶部心情按钮
  const topMoodBtn = $("#notes-mood-filter-btn");
  if (topMoodBtn) {
    topMoodBtn.addEventListener("click", () => {
      openMoodPicker({ scope: "top", moods: uiFilter.moodFilter || [] });
    });
  }
}

function adjustDateWheel(dateId, field, dir) {
  const date = locateDate(dateId);
  if (!date) return;
  const parts = (normalizeDate(date.dateStr) || todayCN()).split("-").map(Number);
  let y = parts[0] || 2026, m = parts[1] || 1, d = parts[2] || 1;
  const step = dir === "up" ? 1 : -1;
  if (field === "year") y += step;
  if (field === "month") { m += step; if (m < 1) { m = 12; y -= 1; } if (m > 12) { m = 1; y += 1; } }
  if (field === "day") {
    d += step;
    if (d < 1) { m -= 1; if (m < 1) { m = 12; y -= 1; } d = daysInMonth(y, m); }
    if (d > daysInMonth(y, m)) { m += 1; if (m > 12) { m = 1; y += 1; } d = 1; }
  }
  date.dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  scheduleSave(); renderNotes();
}

function applyDateWheelInput(input) {
  const date = locateDate(input.dataset.dateId);
  if (!date) return;
  const field = input.dataset.dateWheel;
  const parts = (normalizeDate(date.dateStr) || todayCN()).split("-");
  let y = Number(parts[0]) || 2026, m = Number(parts[1]) || 1, d = Number(parts[2]) || 1;
  let v = Number(input.value);
  if (field === "year") y = v || y;
  if (field === "month") { m = Math.min(12, Math.max(1, v || m)); }
  if (field === "day") { d = Math.min(daysInMonth(y, m), Math.max(1, v || d)); }
  date.dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  scheduleSave();
}

function jumpToRecord(recordId) {
  const hit = locateRecord(recordId);
  if (!hit) { alert("该关联笔记已删除"); return; }
  const card = $(`[data-record-id="${recordId}"]`);
  if (!card) { renderNotes(); }
  const target = $(`[data-record-id="${recordId}"]`);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("notes-flash");
    setTimeout(() => target.classList.remove("notes-flash"), 1600);
  }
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
  if (gameEl) { const g = findGame(gameEl.dataset.gameId); if (g) { g[field] = input.value; scheduleSave(); } }
  else if (routeEl) { const r = locateRoute(routeEl.dataset.routeId); if (r) { r[field] = input.value; scheduleSave(); } }
  else {
    const card = input.closest("[data-record-id]");
    const hit = card && locateRecord(card.dataset.recordId);
    if (hit) { hit.record[field] = input.value; scheduleSave(); }
  }
}

function applyRecordField(input) {
  const card = input.closest("[data-record-id]");
  const hit = card && locateRecord(card.dataset.recordId);
  if (!hit) return;
  hit.record[input.dataset.recordField] = input.value;
  hit.record.updatedAt = Date.now();
  scheduleSave();
}

function applyRating(box, val) {
  const scope = box.dataset.ratingScope;
  const id = box.dataset.ratingId;
  const kind = box.dataset.ratingKind;
  let target = null;
  if (scope === "game") target = findGame(id);
  else if (scope === "route") target = locateRoute(id);
  else if (scope === "record") { const hit = locateRecord(id); target = hit ? hit.record : null; }
  if (!target) return;
  target[kind] = val;
  $all(".notes-rate-star", box).forEach((s, i) => s.classList.toggle("active", i < val));
  scheduleSave();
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

function populateChips() {
  const typeBar = $("#notes-filter-types");
  if (typeBar) {
    typeBar.innerHTML = RECORD_TYPES.map((t) =>
      `<button type="button" class="notes-add-chip" data-filter-type="${t.key}">${t.label}</button>`).join("");
  }
  const moodBar = $("#notes-filter-mood");
  if (moodBar) {
    moodBar.innerHTML = (uiFilter.moodFilter || []).map((m) =>
      `<button type="button" class="notes-add-chip active" data-filter-mood="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join("");
  }
  const moodExport = $("#notes-export-mood");
  if (moodExport) {
    moodExport.innerHTML = MOOD_EMOJIS.map((m) =>
      `<button type="button" class="notes-add-chip" data-export-mood="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join("");
  }
  syncChipStates();
}

function syncChipStates() {
  const types = uiFilter.selectedTypes || [];
  const moods = uiFilter.moodFilter || [];
  $all("[data-filter-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.filterType)));
  $all("[data-filter-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.filterMood)));
  $all("[data-export-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.exportType)));
  $all("[data-export-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.exportMood)));
}

// 备份面板绑定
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

// 导出面板绑定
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
  if (fontRange) fontValue.value = uiFilter.customTextFontSize || 16;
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

// 模块一：全局角色显示开关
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

// Notes 模式悬浮滚动按钮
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

// 初始化
async function initNotesModule() {
  if (notesInited) return;
  notesInited = true;
  try {
    await loadDoc();
  } catch (err) {
    // 存档读取失败不让初始化中断，用空白文档继续
    console.error("[notes] 读取存档失败，改用空白文档", err);
    notesDoc = NotesDB.defaultNotesDoc();
    uiFilter = Object.assign({}, notesDoc.settings);
  }
  bindNotesEvents();
  bindModalInterceptors();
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
  // 不依赖页面脚本的初始化顺序
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { initNotesModule().catch(() => {}); });
  } else {
    initNotesModule().catch(() => {});
  }
}

export { initNotesModule, RECORD_TYPES, MOOD_EMOJIS };
export default initNotesModule;
