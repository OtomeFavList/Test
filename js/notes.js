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

// 常量清单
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

const MOOD_GROUPS = [
  ["😊", "😌", "🙂", "😇", "🤗", "😋", "🥰", "🥳", "✨", "😆", "😂", "🤣"],
  ["🤩", "🥹", "😳", "🫠", "😮", "😲", "😧", "😵", "😵‍💫", "🤭", "🤔", "🧐", "🤐"],
  ["😭", "😢", "😔", "🥺", "😞", "🙁", "☹️", "😥", "😟", "😩", "😫", "😖", "😓", "🥲", "🤕", "🫤"],
  ["😣", "😡", "😠", "😤", "🙄", "😒", "😑", "😶", "😐", "🫢", "🫩", "🤨", "😏", "😪", "😴", "🤧", "🥵", "🥶", "😬", "🤡"],
  ["😨", "😱", "😰", "😦", "😮‍💨", "😯", "🫪", "🫠", "😅", "🥱", "🤤", "😎", "🫠"]
];
const MOOD_EMOJIS = [...new Set(MOOD_GROUPS.flat())];

const STAR_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.8 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z'/></svg>";
const HEART_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 21s-7.5-4.9-9.8-9.2C.6 8.6 2.4 5 5.7 5c2 0 3.4 1.1 4.3 2.4L12 9.3l2-1.9C14.9 6.1 16.3 5 18.3 5c3.3 0 5.1 3.6 3.5 6.8C19.5 16.1 12 21 12 21z'/></svg>";

// 运行态
let notesDoc = null;
let uiFilter = null;
const foldSet = new Set();
let notesAddTarget = null; // { kind: 'game' | 'route', gameId, dateId, routeId }
let saveTimer = null;

function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

function todayStr() {
  if (typeof getTodayDateStr === "function") return getTodayDateStr();
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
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

function syncChipStates() {
  const types = uiFilter.selectedTypes || [];
  const moods = uiFilter.moodFilter || [];
  $all("[data-filter-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.filterType)));
  $all("[data-filter-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.filterMood)));
  $all("[data-export-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.exportType)));
  $all("[data-export-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.exportMood)));
}

// 树定位
function findGame(gameId) { return notesDoc.games.find((g) => g.id === gameId); }
function findDate(game, dateId) { return (game.dates || []).find((d) => d.id === dateId); }
function findRoute(date, routeId) { return (date.routes || []).find((r) => r.id === routeId); }
function findRecord(route, recordId) { return (route.records || []).find((r) => r.id === recordId); }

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
  if (filter.dateFrom && (date.dateStr || "") < filter.dateFrom) return false;
  if (filter.dateTo && (date.dateStr || "") > filter.dateTo) return false;
  return true;
}

function filteredTree(filter) {
  const f = filter || uiFilter;
  return notesDoc.games
    .filter((g) => !f.gameId || g.id === f.gameId)
    .map((g) => {
      const dates = (g.dates || [])
        .filter((d) => !f.dateFrom || d.dateStr >= f.dateFrom)
        .filter((d) => !f.dateTo || d.dateStr <= f.dateTo)
        .map((d) => {
          const routes = (d.routes || [])
            .filter((r) => !f.routeChar || r.id === f.routeChar)
            .map((r) => ({ ...r, records: (r.records || []).filter((rec) => recordMatchesFilter(rec, r, d, g, f)) }));
          return { ...d, routes };
        })
        .filter((d) => d.routes.length || (!f.routeChar && d.routes.length === 0 && hasAnyRecordInDate(g, d, f)));
      return { ...g, dates };
    });
}

function hasAnyRecordInDate(game, date, filter) {
  return date.routes.some((r) => (r.records || []).some((rec) => recordMatchesFilter(rec, r, date, game, filter)));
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
        <input class="notes-field-input" data-game-field="startDate" value="${game.startDate || ""}" placeholder="开始日期 YYYY.MM.DD">
        <input class="notes-field-input" data-game-field="endDate" value="${game.endDate || ""}" placeholder="结束日期 YYYY.MM.DD">
        <input class="notes-field-input" data-game-field="duration" value="${game.duration || ""}" placeholder="时长">
        <label class="notes-check"><input type="checkbox" data-game-field="fullRoute" ${game.fullRoute ? "checked" : ""}> 全通</label>
      </div>
      <div class="notes-game-filter-row">
        <input class="notes-field-input" data-game-filter="dateFrom" placeholder="日期起 YYYY.MM.DD">
        <input class="notes-field-input" data-game-filter="dateTo" placeholder="日期止 YYYY.MM.DD">
        <select class="notes-field-select" data-game-filter="routeChar"><option value="">全部路线</option>${routeOptions(game)}</select>
      </div>
      <div class="notes-game-completion">
        <label class="notes-check"><input type="checkbox" data-game-field="completed" ${game.completed ? "checked" : ""}> 游戏已完成</label>
        ${game.completed ? renderGameCompletion(game) : ""}
      </div>
      <div class="notes-date-list">
        ${game.dates.map(renderDateBlock).join("") || `<div class="notes-empty-hint">暂无日期</div>`}
      </div>
      <div class="notes-center-row">
        <button class="notes-add-btn" data-add-date="${game.id}">+ 添加日期</button>
      </div>
    ` : ""}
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

function renderDateBlock(date) {
  const open = !foldSet.has("d:" + date.id);
  return `
  <div class="notes-date-block" data-date-id="${date.id}">
    <div class="notes-date-header">
      <button class="notes-fold-btn" data-fold="d:${date.id}">${open ? "▼" : "▲"}</button>
      <input class="notes-date-input" data-date-field="dateStr" value="${date.dateStr || ""}">
      <button class="notes-del-btn" data-del-date="${date.id}">×</button>
    </div>
    ${open ? `
      <div class="notes-route-list">
        ${date.routes.map(renderRouteBlock).join("") || `<div class="notes-empty-hint">暂无路线</div>`}
      </div>
      <div class="notes-center-row">
        <button class="notes-add-btn" data-add-route="${date.id}">+ 添加路线</button>
      </div>
    ` : ""}
  </div>`;
}

function renderRouteBlock(route) {
  const open = !foldSet.has("r:" + route.id);
  const repeated = route.repeated;
  const img = route.charImg ? getWebImageUrl(route.charImg) : "";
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
            <div class="notes-record-count" data-route-count="${route.id}">${(route.records || []).length} 条记录</div>
          </div>
        </div>` : ""}
      <div class="notes-record-list">
        ${(route.records || []).map((rec) => renderRecordCard(rec, route.id)).join("")}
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

function renderRecordCard(record, routeId) {
  const typeLabel = (RECORD_TYPES.find((t) => t.key === record.type) || {}).label || record.type;
  const mood = (record.mood || []).join(" ");
  return `
  <div class="notes-record-card" data-record-id="${record.id}">
    <div class="notes-record-head">
      <span class="notes-record-type">${typeLabel}</span>
      ${record.favorite ? `<span class="notes-fav-tag">收藏点</span>` : ""}
      ${mood ? `<span class="notes-mood-tag">${escapeHtml(mood)}</span>` : ""}
      <button class="notes-del-btn" data-del-record="${record.id}">×</button>
    </div>
    <div class="notes-record-body">${renderRecordSummary(record)}</div>
  </div>`;
}

function renderRecordSummary(record) {
  const parts = [];
  if (record.endingName) parts.push(`结局：${escapeHtml(record.endingName)}`);
  if (record.category) parts.push(`分类：${escapeHtml(record.category)}`);
  if (record.quote) parts.push(`摘录：${escapeHtml(record.quote)}`);
  if (record.text) parts.push(escapeHtml(record.text));
  if (record.question) parts.push(`问题：${escapeHtml(record.question)}`);
  if (record.success !== undefined) parts.push(record.success ? "✓ 成功" : "✗ 未成功");
  if (record.shot) parts.push(`📷 截图`);
  if (record.star) parts.push("★".repeat(record.star));
  if (record.heart) parts.push("♥".repeat(record.heart));
  return parts.join("<br>") || "（空记录）";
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
  return `
  <input class="notes-field-input notes-combo" list="notes-combo-${field}" data-combo="${field}" value="${escapeHtml(value || "")}" placeholder="${placeholder}">
  <datalist id="notes-combo-${field}">${sorted.map((o) => `<option value="${o}">`).join("")}</datalist>`;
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

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// 新增：游戏、日期、路线
function addGameToDoc(gameId) {
  const info = findGameById(gameId) || (getCombinedGameList().find((g) => g.id === gameId));
  if (!info) return;
  if (notesDoc.games.some((g) => g.gameId === gameId)) { alert("该游戏已添加"); return; }
  const game = {
    id: NotesDB.uid("game"),
    gameId: info.id,
    gameName: info.name,
    cover: info.cover || info.img || "",
    startDate: todayStr(),
    endDate: "", duration: "", fullRoute: false,
    completed: false, worldview: "", genre: "", atmosphere: "", themeText: "",
    star: 0, heart: 0, review: "",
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
    date.routes.push(JSON.parse(JSON.stringify(lastRoute)));
    date.routes[date.routes.length - 1].id = NotesDB.uid("route");
    date.routes[date.routes.length - 1].records = [];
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

function locateDate(dateId) {
  for (const g of notesDoc.games) {
    const d = findDate(g, dateId);
    if (d) return d;
  }
  return null;
}

// 记录编辑器
function openRecordEditor(routeId, type) {
  const route = locateRoute(routeId);
  if (!route) return;
  const record = {
    id: NotesDB.uid("rec"),
    type,
    mood: [], star: 0, heart: 0, favorite: false, shot: "",
    text: "", links: [], createdAt: Date.now(), updatedAt: Date.now()
  };
  route.records.push(record);
  scheduleSave();
  renderNotes();
  const card = $(`[data-record-id="${record.id}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
}

function locateRoute(routeId) {
  for (const g of notesDoc.games) for (const d of g.dates || []) {
    const r = findRoute(d, routeId);
    if (r) return r;
  }
  return null;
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

function openGameModal() {
  notesAddTarget = { kind: "game" };
  const modal = $("#annual-global-game-modal");
  if (!modal) return;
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
  const game = findGame(gameId);
  const info = game ? findGameById(game.gameId) : null;
  if (typeof window.openAnnualGlobalCharModal === "function" && info) {
    window.openAnnualGlobalCharModal(null, "notesRoute", info);
  } else {
    const modal = $("#annual-global-char-modal");
    if (modal) modal.classList.add("active");
  }
}

// 事件委托
function bindNotesEvents() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap || wrap.dataset.notesBound) return;
  wrap.dataset.notesBound = "1";

  wrap.addEventListener("click", (e) => {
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
      const gameId = date ? gameIdOfDate(date.id) : null;
      if (date) openCharModal(date.id, gameId);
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
    const filter = e.target.closest("[data-game-filter]");
    if (filter) { uiFilter[filter.dataset.gameFilter] = filter.value; persistSettings(); renderNotes(); return; }
  });

  wrap.addEventListener("change", (e) => {
    const gameField = e.target.closest("[data-game-field]");
    if (gameField) { applyGameField(gameField); return; }
    const routeField = e.target.closest("[data-route-field]");
    if (routeField) { applyRouteField(routeField); return; }
  });

  // 顶部筛选
  const bar = $("#notes-filter-bar");
  if (bar) {
    bar.addEventListener("input", (e) => {
      const f = e.target.closest("[data-filter]");
      if (!f) return;
      uiFilter[f.dataset.filter] = f.type === "checkbox" ? f.checked : f.value;
      persistSettings(); renderNotes();
    });
  }
}

function gameIdOfDate(dateId) {
  for (const g of notesDoc.games) if ((g.dates || []).some((d) => d.id === dateId)) return g.id;
  return null;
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
}

function applyRating(box, val) {
  const scope = box.dataset.ratingScope;
  const id = box.dataset.ratingId;
  const kind = box.dataset.ratingKind;
  let target = null;
  if (scope === "game") target = findGame(id);
  if (scope === "route") target = locateRoute(id);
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

// 模块一：全局角色显示开关，复用 FavList/Other 同款开关与剧透弹窗流程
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

// Notes 模式悬浮滚动按钮：以 big-card 模块为单位前后滚动，复用 .float-scroll-btn 样式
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
  await loadDoc();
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
}

export { initNotesModule, RECORD_TYPES, MOOD_EMOJIS };
export default initNotesModule;// Notes 模式 UI 交互层，导出面板绑定、备份入口绑定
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

// 常量清单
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

const MOOD_GROUPS = [
  ["😊", "😌", "🙂", "😇", "🤗", "😋", "🥰", "🥳", "✨", "😆", "😂", "🤣"],
  ["🤩", "🥹", "😳", "🫠", "😮", "😲", "😧", "😵", "😵‍💫", "🤭", "🤔", "🧐", "🤐"],
  ["😭", "😢", "😔", "🥺", "😞", "🙁", "☹️", "😥", "😟", "😩", "😫", "😖", "😓", "🥲", "🤕", "🫤"],
  ["😣", "😡", "😠", "😤", "🙄", "😒", "😑", "😶", "😐", "🫢", "🫩", "🤨", "😏", "😪", "😴", "🤧", "🥵", "🥶", "😬", "🤡"],
  ["😨", "😱", "😰", "😦", "😮‍💨", "😯", "🫪", "🫠", "😅", "🥱", "🤤", "😎", "🫠"]
];
const MOOD_EMOJIS = [...new Set(MOOD_GROUPS.flat())];

const STAR_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.8 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z'/></svg>";
const HEART_SVG = "<svg viewBox='0 0 24 24' width='18' height='18'><path fill='currentColor' d='M12 21s-7.5-4.9-9.8-9.2C.6 8.6 2.4 5 5.7 5c2 0 3.4 1.1 4.3 2.4L12 9.3l2-1.9C14.9 6.1 16.3 5 18.3 5c3.3 0 5.1 3.6 3.5 6.8C19.5 16.1 12 21 12 21z'/></svg>";

// 运行态
let notesDoc = null;
let uiFilter = null;
const foldSet = new Set();
let notesAddTarget = null; // { kind: 'game' | 'route', gameId, dateId, routeId }
let saveTimer = null;

function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

function todayStr() {
  if (typeof getTodayDateStr === "function") return getTodayDateStr();
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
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

function syncChipStates() {
  const types = uiFilter.selectedTypes || [];
  const moods = uiFilter.moodFilter || [];
  $all("[data-filter-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.filterType)));
  $all("[data-filter-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.filterMood)));
  $all("[data-export-type]").forEach((b) => b.classList.toggle("active", types.includes(b.dataset.exportType)));
  $all("[data-export-mood]").forEach((b) => b.classList.toggle("active", moods.includes(b.dataset.exportMood)));
}

// 树定位
function findGame(gameId) { return notesDoc.games.find((g) => g.id === gameId); }
function findDate(game, dateId) { return (game.dates || []).find((d) => d.id === dateId); }
function findRoute(date, routeId) { return (date.routes || []).find((r) => r.id === routeId); }
function findRecord(route, recordId) { return (route.records || []).find((r) => r.id === recordId); }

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
  if (filter.dateFrom && (date.dateStr || "") < filter.dateFrom) return false;
  if (filter.dateTo && (date.dateStr || "") > filter.dateTo) return false;
  return true;
}

function filteredTree(filter) {
  const f = filter || uiFilter;
  return notesDoc.games
    .filter((g) => !f.gameId || g.id === f.gameId)
    .map((g) => {
      const dates = (g.dates || [])
        .filter((d) => !f.dateFrom || d.dateStr >= f.dateFrom)
        .filter((d) => !f.dateTo || d.dateStr <= f.dateTo)
        .map((d) => {
          const routes = (d.routes || [])
            .filter((r) => !f.routeChar || r.id === f.routeChar)
            .map((r) => ({ ...r, records: (r.records || []).filter((rec) => recordMatchesFilter(rec, r, d, g, f)) }));
          return { ...d, routes };
        })
        .filter((d) => d.routes.length || (!f.routeChar && d.routes.length === 0 && hasAnyRecordInDate(g, d, f)));
      return { ...g, dates };
    });
}

function hasAnyRecordInDate(game, date, filter) {
  return date.routes.some((r) => (r.records || []).some((rec) => recordMatchesFilter(rec, r, date, game, filter)));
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
        <input class="notes-field-input" data-game-field="startDate" value="${game.startDate || ""}" placeholder="开始日期 YYYY.MM.DD">
        <input class="notes-field-input" data-game-field="endDate" value="${game.endDate || ""}" placeholder="结束日期 YYYY.MM.DD">
        <input class="notes-field-input" data-game-field="duration" value="${game.duration || ""}" placeholder="时长">
        <label class="notes-check"><input type="checkbox" data-game-field="fullRoute" ${game.fullRoute ? "checked" : ""}> 全通</label>
      </div>
      <div class="notes-game-filter-row">
        <input class="notes-field-input" data-game-filter="dateFrom" placeholder="日期起 YYYY.MM.DD">
        <input class="notes-field-input" data-game-filter="dateTo" placeholder="日期止 YYYY.MM.DD">
        <select class="notes-field-select" data-game-filter="routeChar"><option value="">全部路线</option>${routeOptions(game)}</select>
      </div>
      <div class="notes-game-completion">
        <label class="notes-check"><input type="checkbox" data-game-field="completed" ${game.completed ? "checked" : ""}> 游戏已完成</label>
        ${game.completed ? renderGameCompletion(game) : ""}
      </div>
      <div class="notes-date-list">
        ${game.dates.map(renderDateBlock).join("") || `<div class="notes-empty-hint">暂无日期</div>`}
      </div>
      <div class="notes-center-row">
        <button class="notes-add-btn" data-add-date="${game.id}">+ 添加日期</button>
      </div>
    ` : ""}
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

function renderDateBlock(date) {
  const open = !foldSet.has("d:" + date.id);
  return `
  <div class="notes-date-block" data-date-id="${date.id}">
    <div class="notes-date-header">
      <button class="notes-fold-btn" data-fold="d:${date.id}">${open ? "▼" : "▲"}</button>
      <input class="notes-date-input" data-date-field="dateStr" value="${date.dateStr || ""}">
      <button class="notes-del-btn" data-del-date="${date.id}">×</button>
    </div>
    ${open ? `
      <div class="notes-route-list">
        ${date.routes.map(renderRouteBlock).join("") || `<div class="notes-empty-hint">暂无路线</div>`}
      </div>
      <div class="notes-center-row">
        <button class="notes-add-btn" data-add-route="${date.id}">+ 添加路线</button>
      </div>
    ` : ""}
  </div>`;
}

function renderRouteBlock(route) {
  const open = !foldSet.has("r:" + route.id);
  const repeated = route.repeated;
  const img = route.charImg ? getWebImageUrl(route.charImg) : "";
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
            <div class="notes-record-count" data-route-count="${route.id}">${(route.records || []).length} 条记录</div>
          </div>
        </div>` : ""}
      <div class="notes-record-list">
        ${(route.records || []).map((rec) => renderRecordCard(rec, route.id)).join("")}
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

function renderRecordCard(record, routeId) {
  const typeLabel = (RECORD_TYPES.find((t) => t.key === record.type) || {}).label || record.type;
  const mood = (record.mood || []).join(" ");
  return `
  <div class="notes-record-card" data-record-id="${record.id}">
    <div class="notes-record-head">
      <span class="notes-record-type">${typeLabel}</span>
      ${record.favorite ? `<span class="notes-fav-tag">收藏点</span>` : ""}
      ${mood ? `<span class="notes-mood-tag">${escapeHtml(mood)}</span>` : ""}
      <button class="notes-del-btn" data-del-record="${record.id}">×</button>
    </div>
    <div class="notes-record-body">${renderRecordSummary(record)}</div>
  </div>`;
}

function renderRecordSummary(record) {
  const parts = [];
  if (record.endingName) parts.push(`结局：${escapeHtml(record.endingName)}`);
  if (record.category) parts.push(`分类：${escapeHtml(record.category)}`);
  if (record.quote) parts.push(`摘录：${escapeHtml(record.quote)}`);
  if (record.text) parts.push(escapeHtml(record.text));
  if (record.question) parts.push(`问题：${escapeHtml(record.question)}`);
  if (record.success !== undefined) parts.push(record.success ? "✓ 成功" : "✗ 未成功");
  if (record.shot) parts.push(`📷 截图`);
  if (record.star) parts.push("★".repeat(record.star));
  if (record.heart) parts.push("♥".repeat(record.heart));
  return parts.join("<br>") || "（空记录）";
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
  return `
  <input class="notes-field-input notes-combo" list="notes-combo-${field}" data-combo="${field}" value="${escapeHtml(value || "")}" placeholder="${placeholder}">
  <datalist id="notes-combo-${field}">${sorted.map((o) => `<option value="${o}">`).join("")}</datalist>`;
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

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// 新增：游戏、日期、路线
function addGameToDoc(gameId) {
  const info = findGameById(gameId) || (getCombinedGameList().find((g) => g.id === gameId));
  if (!info) return;
  if (notesDoc.games.some((g) => g.gameId === gameId)) { alert("该游戏已添加"); return; }
  const game = {
    id: NotesDB.uid("game"),
    gameId: info.id,
    gameName: info.name,
    cover: info.cover || info.img || "",
    startDate: todayStr(),
    endDate: "", duration: "", fullRoute: false,
    completed: false, worldview: "", genre: "", atmosphere: "", themeText: "",
    star: 0, heart: 0, review: "",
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
    date.routes.push(JSON.parse(JSON.stringify(lastRoute)));
    date.routes[date.routes.length - 1].id = NotesDB.uid("route");
    date.routes[date.routes.length - 1].records = [];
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

function locateDate(dateId) {
  for (const g of notesDoc.games) {
    const d = findDate(g, dateId);
    if (d) return d;
  }
  return null;
}

// 记录编辑器
function openRecordEditor(routeId, type) {
  const route = locateRoute(routeId);
  if (!route) return;
  const record = {
    id: NotesDB.uid("rec"),
    type,
    mood: [], star: 0, heart: 0, favorite: false, shot: "",
    text: "", links: [], createdAt: Date.now(), updatedAt: Date.now()
  };
  route.records.push(record);
  scheduleSave();
  renderNotes();
  const card = $(`[data-record-id="${record.id}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
}

function locateRoute(routeId) {
  for (const g of notesDoc.games) for (const d of g.dates || []) {
    const r = findRoute(d, routeId);
    if (r) return r;
  }
  return null;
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

function openGameModal() {
  notesAddTarget = { kind: "game" };
  const modal = $("#annual-global-game-modal");
  if (!modal) return;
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
  const game = findGame(gameId);
  const info = game ? findGameById(game.gameId) : null;
  if (typeof window.openAnnualGlobalCharModal === "function" && info) {
    window.openAnnualGlobalCharModal(null, "notesRoute", info);
  } else {
    const modal = $("#annual-global-char-modal");
    if (modal) modal.classList.add("active");
  }
}

// 事件委托
function bindNotesEvents() {
  const wrap = $('.mode-wrap[data-mode="notes"]');
  if (!wrap || wrap.dataset.notesBound) return;
  wrap.dataset.notesBound = "1";

  wrap.addEventListener("click", (e) => {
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
      const gameId = date ? gameIdOfDate(date.id) : null;
      if (date) openCharModal(date.id, gameId);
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
    const filter = e.target.closest("[data-game-filter]");
    if (filter) { uiFilter[filter.dataset.gameFilter] = filter.value; persistSettings(); renderNotes(); return; }
  });

  wrap.addEventListener("change", (e) => {
    const gameField = e.target.closest("[data-game-field]");
    if (gameField) { applyGameField(gameField); return; }
    const routeField = e.target.closest("[data-route-field]");
    if (routeField) { applyRouteField(routeField); return; }
  });

  // 顶部筛选
  const bar = $("#notes-filter-bar");
  if (bar) {
    bar.addEventListener("input", (e) => {
      const f = e.target.closest("[data-filter]");
      if (!f) return;
      uiFilter[f.dataset.filter] = f.type === "checkbox" ? f.checked : f.value;
      persistSettings(); renderNotes();
    });
  }
}

function gameIdOfDate(dateId) {
  for (const g of notesDoc.games) if ((g.dates || []).some((d) => d.id === dateId)) return g.id;
  return null;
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
}

function applyRating(box, val) {
  const scope = box.dataset.ratingScope;
  const id = box.dataset.ratingId;
  const kind = box.dataset.ratingKind;
  let target = null;
  if (scope === "game") target = findGame(id);
  if (scope === "route") target = locateRoute(id);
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
  await loadDoc();
  bindNotesEvents();
  bindModalInterceptors();
  bindBackupPanel();
  bindExportPanel();
  bindNotesFloatScrollButtons();
  populateChips();
  renderNotes();
  NotesDB.requestPersistentStorage().catch(() => {});
}

if (typeof window !== "undefined") {
  window.initNotesModule = initNotesModule;
  window.NotesUI = { renderNotes, addGameToDoc };
}

export { initNotesModule, RECORD_TYPES, MOOD_EMOJIS };
export default initNotesModule;
