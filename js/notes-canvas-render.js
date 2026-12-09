// Notes 模式纯 Canvas 导出：按 游戏/日期/角色单位汇总所选记录，
// 可选游戏总结、年度总结；只读业务数据，不写回存储；截图 / 立绘加载失败不绘制空白块。
import NotesDB from "./notes-db.js";

const FONT_SIYUAN = '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
const SIZE_MAP = { "long-640": 640, "long-810": 810, "long-1080": 1080 };
const DPR = 2;

const TYPE_LABEL = {
  immediate: "即时感想", plot: "剧情节点", emotion: "情感发展", heartbeat: "心动瞬间",
  ending: "结局", quote: "摘录", question: "疑问", foreshadow: "伏笔", forecast: "预测"
};

function collectGames(doc, settings) {
  return doc.games.filter((g) => !settings.gameId || g.id === settings.gameId);
}

function recordInFilter(record, settings) {
  if (settings.selectedTypes && settings.selectedTypes.length && !settings.selectedTypes.includes(record.type)) return false;
  if (settings.moodFilter && settings.moodFilter.length) {
    if (!(record.mood || []).some((m) => settings.moodFilter.includes(m))) return false;
  }
  if (settings.starFilter && record.star !== Number(settings.starFilter)) return false;
  if (settings.heartFilter && record.heart !== Number(settings.heartFilter)) return false;
  if (settings.favoriteOnly && !record.favorite) return false;
  if (settings.shotOnly && !record.shot) return false;
  return true;
}

function flattenRecords(game) {
  const out = [];
  (game.dates || []).forEach((d) => (d.routes || []).forEach((r) => {
    (r.records || []).forEach((rec) => out.push({ game, date: d, route: r, record: rec }));
  }));
  return out;
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, fontSize, color, bold = false) {
  ctx.font = `${bold ? 700 : 400} ${fontSize}px ${FONT_SIYUAN}`;
  ctx.fillStyle = color;
  const chars = String(text || "").split("");
  let line = "", yy = y;
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      yy += lineHeight;
      line = ch;
    } else line += ch;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}

function measureWrapHeight(ctx, text, maxWidth, lineHeight, fontSize) {
  ctx.font = `400 ${fontSize}px ${FONT_SIYUAN}`;
  const chars = String(text || "").split("");
  let line = "", lines = 1;
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxWidth && line) { lines += 1; line = ch; } else line += ch;
  }
  return lines * lineHeight;
}

// 统计
function average(list, key) {
  const vals = list.map((r) => Number(r[key]) || 0).filter((v) => v > 0);
  return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : "—";
}

function topWords(texts, n = 8) {
  const freq = {};
  texts.join("").split(/[\s，。！？、；：…—「」『』（）()]/).forEach((w) => {
    if (w.length >= 2) freq[w] = (freq[w] || 0) + 1;
  });
  return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

// 主渲染
export async function renderNotesExport() {
  const doc = await NotesDB.getMainDoc();
  const s = doc.settings;
  const width = SIZE_MAP[s.exportSize] || 810;
  const pad = 32;
  const inner = width - pad * 2;

  // 预排版统计高度
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = `400 16px ${FONT_SIYUAN}`;

  const games = collectGames(doc, s).map((g) => ({
    game: g,
    entries: flattenRecords(g).filter((e) => recordInFilter(e.record, s))
  })).filter((x) => s.unit === "game" ? x.entries.length || true : x.entries.length > 0);

  let height = pad * 2 + 80;
  games.forEach(({ game, entries }) => {
    height += 60;
    height += 70; // 元信息行
    entries.forEach((e) => {
      const text = e.record.text || e.record.quote || e.record.question || "";
      height += 40 + measureWrapHeight(ctx, text, inner, 24, 15);
    });
    if (s.gameSummary) height += 180;
  });
  if (s.annualSummary) height += 260;

  canvas.width = width * DPR;
  canvas.height = height * DPR;
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  ctx.scale(DPR, DPR);

  // 底色
  ctx.fillStyle = s.colors.bg || "#fff7f9";
  ctx.fillRect(0, 0, width, height);

  let y = pad + 30;
  ctx.fillStyle = s.colors.title || "#b33a3a";
  ctx.font = `700 28px ${FONT_SIYUAN}`;
  ctx.fillText("Otome Notes", pad, y);
  y += 30;
  ctx.fillStyle = s.colors.subtitle || "#b85878";
  ctx.font = `400 14px ${FONT_SIYUAN}`;
  ctx.fillText(new Date().toLocaleDateString("zh-CN"), pad, y);
  y += 24;

  for (const { game, entries } of games) {
    y = drawGameBlock(ctx, game, entries, { width, inner, pad, y, s });
    if (s.gameSummary) y = drawGameSummary(ctx, game, entries, { inner, pad, y, s });
  }
  if (s.annualSummary) y = drawAnnualSummary(ctx, doc, { inner, pad, width, y, s });

  return canvas;
}

function drawGameBlock(ctx, game, entries, layout) {
  const { inner, pad, y, s } = layout;
  ctx.fillStyle = s.colors.cardBg || "#fff7f9";
  ctx.strokeStyle = s.colors.imageBorder || "#f6a5b8";
  ctx.lineWidth = 1;
  roundRect(ctx, pad, y, inner, 56, 12);
  ctx.fill(); ctx.stroke();

  ctx.fillStyle = s.colors.gameName || "#000";
  ctx.font = `700 20px ${FONT_SIYUAN}`;
  ctx.fillText(game.gameName || "未命名游戏", pad + 16, y + 34);

  const meta = [
    game.startDate && `开始 ${game.startDate}`,
    game.endDate && `结束 ${game.endDate}`,
    game.duration && `时长 ${game.duration}`,
    game.fullRoute ? "全通" : ""
  ].filter(Boolean).join(" · ");
  ctx.fillStyle = s.colors.customText || "#c98fac";
  ctx.font = `400 13px ${FONT_SIYUAN}`;
  ctx.fillText(meta, pad + 16, y + 50);
  y += 70;

  const favCount = entries.filter((e) => e.record.favorite).length;
  ctx.fillStyle = s.colors.subtitle || "#b85878";
  ctx.font = `400 13px ${FONT_SIYUAN}`;
  ctx.fillText(`共 ${entries.length} 条记录 · ${favCount} 收藏点`, pad, y);
  y += 18;

  for (const e of entries) {
    const rec = e.record;
    ctx.fillStyle = s.colors.subtitle || "#b85878";
    ctx.font = `700 14px ${FONT_SIYUAN}`;
    const head = [TYPE_LABEL[rec.type] || rec.type, (rec.mood || []).join(" "), rec.favorite ? "收藏点" : ""]
      .filter(Boolean).join(" · ");
    ctx.fillText(head, pad, y);
    if (rec.star) { ctx.fillText("★".repeat(rec.star), pad + inner - 90, y); }
    if (rec.heart) { ctx.fillText("♥".repeat(rec.heart), pad + inner - 40, y); }
    y += 22;
    const text = rec.text || rec.quote || rec.question || "";
    ctx.fillStyle = s.colors.gameName || "#333";
    y = wrapText(ctx, text, pad, y, inner, 22, 15, s.colors.gameName || "#333") + 14;
  }
  return y + 10;
}

function drawGameSummary(ctx, game, entries, layout) {
  const { inner, pad, y, s } = layout;
  ctx.fillStyle = s.colors.subtitle || "#b85878";
  ctx.font = `700 16px ${FONT_SIYUAN}`;
  ctx.fillText("游戏总结", pad, y);
  y += 24;

  const records = entries.map((e) => e.record);
  const avgStar = average(records, "star");
  const avgHeart = average(records, "heart");
  ctx.fillStyle = s.colors.customText || "#c98fac";
  ctx.font = `400 14px ${FONT_SIYUAN}`;
  ctx.fillText(`平均分（星）${avgStar} · 喜爱度（心）${avgHeart}`, pad, y);
  y += 22;

  const words = topWords(records.map((r) => r.text || r.quote || ""), 6);
  y = wrapText(ctx, "高频词：" + words.join(" / "), pad, y, inner, 22, 14, s.colors.customText || "#c98fac") + 12;

  // 心情曲线占位：按日期聚合正/负心情（正开心、负伤心），折线
  y = drawMoodCurve(ctx, game, entries, { inner, pad, y, s });
  return y + 10;
}

function drawMoodCurve(ctx, game, entries, layout) {
  const { inner, pad, y, s } = layout;
  const byDay = {};
  entries.forEach((e) => {
    const day = e.date.dateStr || "未知";
    byDay[day] = byDay[day] || { pos: 0, neg: 0 };
    if (["😊", "🤩", "🥰", "🥳", "✨", "😆", "😂", "🤣", "😌"].some((m) => (e.record.mood || []).includes(m))) byDay[day].pos += 1;
    if (["😭", "😢", "😔", "🥺", "😞", "😟", "😩", "😫", "😖"].some((m) => (e.record.mood || []).includes(m))) byDay[day].neg += 1;
  });
  const days = Object.keys(byDay).sort();
  if (!days.length) return y;
  const chartH = 60;
  const mid = y + chartH / 2;
  ctx.strokeStyle = "#ddd";
  ctx.beginPath(); ctx.moveTo(pad, mid); ctx.lineTo(pad + inner, mid); ctx.stroke();
  if (days.length > 1) {
    ctx.strokeStyle = s.colors.title || "#b33a3a";
    ctx.beginPath();
    days.forEach((d, i) => {
      const x = pad + (inner / (days.length - 1)) * i;
      const v = byDay[d].pos - byDay[d].neg;
      const yy = mid - Math.max(-20, Math.min(20, v * 8));
      i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
    });
    ctx.stroke();
  }
  return y + chartH + 16;
}

function drawAnnualSummary(ctx, doc, layout) {
  const { inner, pad, y, s } = layout;
  ctx.fillStyle = s.colors.title || "#b33a3a";
  ctx.font = `700 18px ${FONT_SIYUAN}`;
  ctx.fillText("年度总结", pad, y);
  y += 26;

  const all = [];
  doc.games.forEach((g) => flattenRecords(g).forEach((e) => all.push(e)));
  const byGame = {};
  all.forEach((e) => { byGame[e.game.gameName] = (byGame[e.game.gameName] || 0) + 1; });
  const topGame = Object.entries(byGame).sort((a, b) => b[1] - a[1])[0];
  const favTop = doc.games.map((g) => ({
    name: g.gameName,
    fav: flattenRecords(g).filter((e) => e.record.favorite).length
  })).sort((a, b) => b.fav - a.fav)[0];

  ctx.fillStyle = s.colors.customText || "#c98fac";
  ctx.font = `400 14px ${FONT_SIYUAN}`;
  y = wrapText(ctx, `记录最多的游戏：${topGame ? topGame[0] + "（" + topGame[1] + " 条）" : "—"}`, pad, y, inner, 22, 14, s.colors.customText || "#c98fac");
  y = wrapText(ctx, `收藏点最多：${favTop ? favTop.name + "（" + favTop.fav + "）" : "—"}`, pad, y, inner, 22, 14, s.colors.customText || "#c98fac");
  const words = topWords(all.map((e) => e.record.text || e.record.quote || ""), 8);
  y = wrapText(ctx, "年度高频词：" + words.join(" / "), pad, y, inner, 22, 14, s.colors.customText || "#c98fac");
  return y;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export default { renderNotesExport };
