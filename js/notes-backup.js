// Notes 备份、恢复、跨设备迁移统一通道
import NotesDB from "./notes-db.js";

const ENVELOPE_FORMAT_VERSION = 1;
const ENVELOPE_SCHEMA_VERSION = 1;
const HASH_MAX_LENGTH = 16000;

// 通用工具
function canonicalStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalStringify).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalStringify(value[k])).join(",") + "}";
}

// 轻量 djb2 校验和，仅用于备份完整性粗校验；不承担安全签名职责
export function computeChecksum(value) {
  const str = canonicalStringify(value);
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return ("00000000" + (hash >>> 0).toString(16)).slice(-8);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

export function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

// Base64url
function bytesToBase64Url(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64url) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function compressBytes(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch (_) { return null; }
}

async function decompressBytes(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("当前浏览器不支持解压压缩串");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// 信封
export async function buildEnvelope(exportType, options = {}) {
  const doc = await NotesDB.getMainDoc();
  const includeImages = options.includeImages !== false;
  const images = includeImages ? await NotesDB.allImages() : [];
  const envelope = {
    formatVersion: ENVELOPE_FORMAT_VERSION,
    schemaVersion: ENVELOPE_SCHEMA_VERSION,
    app: "otome-notes",
    createdAt: new Date().toISOString(),
    exportType,
    containsImages: includeImages && images.length > 0,
    data: {
      settings: JSON.parse(JSON.stringify(doc.settings)),
      games: JSON.parse(JSON.stringify(doc.games))
    },
    images: images.map((img) => ({ id: img.id, mime: img.blob ? img.blob.type : "image/png" }))
  };
  envelope.checksum = computeChecksum(envelope.data);
  return { envelope, images };
}

export function validateEnvelope(envelope) {
  if (!envelope || typeof envelope !== "object") return { ok: false, reason: "文件不是有效 JSON" };
  if (envelope.app !== "otome-notes") return { ok: false, reason: "不是 Notes 备份文件" };
  if (!envelope.data || !Array.isArray(envelope.data.games)) return { ok: false, reason: "备份缺少 games 数据" };
  if (envelope.checksum && computeChecksum(envelope.data) !== envelope.checksum) {
    return { ok: false, reason: "校验和不一致，文件可能已损坏" };
  }
  return { ok: true };
}

// 预览统计：游戏、路线、记录、图片数量
export function summarizeEnvelope(envelope) {
  let routeCount = 0;
  let recordCount = 0;
  const games = envelope.data.games || [];
  games.forEach((g) => {
    (g.dates || []).forEach((d) => {
      (d.routes || []).forEach((r) => {
        routeCount += 1;
        recordCount += (r.records || []).length;
      });
    });
  });
  return {
    gameCount: games.length,
    routeCount,
    recordCount,
    imageCount: (envelope.images || []).length
  };
}

// JSON 导出、导入
export async function exportJson(options = {}) {
  const { envelope, images } = await buildEnvelope("json", options);
  if (options.includeImages !== false) {
    envelope.images = await Promise.all(images.map(async (img) => ({
      id: img.id,
      mime: img.blob.type,
      base64: bytesToBase64Url(new Uint8Array(await img.blob.arrayBuffer()))
    })));
  }
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
  downloadBlob(blob, `otome-notes-${stamp()}.json`);
  return summarizeEnvelope(envelope);
}

export async function parseJsonFile(file) {
  const text = await readFileAsText(file);
  const envelope = JSON.parse(text);
  const check = validateEnvelope(envelope);
  if (!check.ok) throw new Error(check.reason);
  return envelope;
}

// 恢复流水线：mode = overwrite（覆盖）/ merge（合并，同 ID 本地保留）/ cancel
export async function restoreEnvelope(envelope, mode) {
  if (mode === "cancel") return { applied: false, report: null };
  const current = await NotesDB.getMainDoc();
  const report = { overwritten: 0, merged: 0, skipped: 0, imageCount: 0 };

  if (mode === "overwrite") {
    current.games = JSON.parse(JSON.stringify(envelope.data.games));
    current.settings = Object.assign({}, current.settings, envelope.data.settings);
    await NotesDB.putMainDoc(current);
    report.overwritten = summarizeEnvelope(envelope).recordCount;
  } else {
    const existing = indexTreeById(current.games);
    envelope.data.games.forEach((g) => {
      if (existing.games.has(g.id)) { report.skipped += 1; return; }
      current.games.push(g);
      report.merged += 1;
    });
    await NotesDB.putMainDoc(current);
  }

  // 图片：合并时跳过已存在 ID；覆盖时重建图片库
  if (Array.isArray(envelope.images)) {
    for (const img of envelope.images) {
      if (!img.base64) continue;
      const bytes = base64UrlToBytes(img.base64);
      const blob = new Blob([bytes], { type: img.mime || "image/png" });
      await NotesDB.putImage(img.id, blob);
      report.imageCount += 1;
    }
  }
  return { applied: true, report };
}

function indexTreeById(gameList) {
  const gameMap = new Map();
  gameList.forEach((g) => gameMap.set(g.id, g));
  return { games: gameMap };
}

// 最小 ZIP：STORE，无压缩
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function uint16(n) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; }
function uint32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; }

export async function exportOtomeBackup() {
  const { envelope, images } = await buildEnvelope("otomebackup", { includeImages: true });
  const entries = [];
  const dataJson = new TextEncoder().encode(JSON.stringify(envelope.data, null, 2));
  entries.push({ name: "data.json", bytes: dataJson });
  const manifest = {
    exportType: "otomebackup",
    formatVersion: envelope.formatVersion,
    schemaVersion: envelope.schemaVersion,
    createdAt: envelope.createdAt,
    containsImages: envelope.containsImages,
    imageCount: images.length,
    entries: entries.map((e) => e.name)
  };
  entries.push({ name: "manifest.json", bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });

  const checksums = {};
  for (const img of images) {
    const bytes = new Uint8Array(await img.blob.arrayBuffer());
    const entryName = `images/${img.id}.${(img.blob.type || "image/png").split("/")[1] || "png"}`;
    entries.push({ name: entryName, bytes });
    checksums[entryName] = crc32(bytes).toString(16);
  }
  entries.push({ name: "checksums.json", bytes: new TextEncoder().encode(JSON.stringify(checksums, null, 2)) });

  const zip = buildZip(entries);
  downloadBlob(zip, `otome-backup-${stamp()}.otomebackup`);
  return summarizeEnvelope(envelope);
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  entries.forEach((entry) => {
    const nameBytes = new TextEncoder().encode(entry.name);
    const crc = crc32(entry.bytes);
    const local = new Uint8Array(30 + nameBytes.length + entry.bytes.length);
    let p = 0;
    const dv = new DataView(local.buffer);
    dv.setUint32(p, 0x04034b50, true); p += 4;
    dv.setUint16(p, 20, true); p += 2;
    dv.setUint16(p, 0x0800, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint32(p, crc, true); p += 4;
    dv.setUint32(p, entry.bytes.length, true); p += 4;
    dv.setUint32(p, entry.bytes.length, true); p += 4;
    dv.setUint16(p, nameBytes.length, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    local.set(nameBytes, p); p += nameBytes.length;
    local.set(entry.bytes, p);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    let c = 0;
    const cdv = new DataView(central.buffer);
    cdv.setUint32(c, 0x02014b50, true); c += 4;
    cdv.setUint16(c, 20, true); c += 2;
    cdv.setUint16(c, 20, true); c += 2;
    cdv.setUint16(c, 0x0800, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint32(c, crc, true); c += 4;
    cdv.setUint32(c, entry.bytes.length, true); c += 4;
    cdv.setUint32(c, entry.bytes.length, true); c += 4;
    cdv.setUint16(c, nameBytes.length, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint16(c, 0, true); c += 2;
    cdv.setUint32(c, 0, true); c += 4;
    cdv.setUint32(c, offset, true); c += 4;
    central.set(nameBytes, c);
    centralParts.push(central);

    offset += local.length;
  });

  const centralSize = centralParts.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, offset, true);
  edv.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: "application/zip" });
}

// 最小 ZIP 读取：只取 data.json 与 images /条目，不支持压缩条目（本备份写入侧即为 STORE）
export async function parseOtomeBackup(file) {
  const buf = await readFileAsArrayBuffer(file);
  const view = new DataView(buf);
  const entries = [];
  let p = 0;
  while (p + 30 <= buf.byteLength) {
    if (view.getUint32(p, true) !== 0x04034b50) break;
    const nameLen = view.getUint16(p + 26, true);
    const extraLen = view.getUint16(p + 28, true);
    const compSize = view.getUint32(p + 18, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 30, nameLen));
    const dataStart = p + 30 + nameLen + extraLen;
    entries.push({ name, bytes: new Uint8Array(buf, dataStart, compSize) });
    p = dataStart + compSize;
  }
  const dataEntry = entries.find((e) => e.name === "data.json");
  if (!dataEntry) throw new Error("备份包缺少 data.json");
  const envelope = JSON.parse(new TextDecoder().decode(dataEntry.bytes));
  const check = validateEnvelope(envelope);
  if (!check.ok) throw new Error(check.reason);
  const imageBlobs = {};
  entries.filter((e) => e.name.startsWith("images/")).forEach((e) => {
    const id = e.name.split("/")[1].replace(/\.\w+$/, "");
    imageBlobs[id] = new Blob([e.bytes], { type: "image/png" });
  });
  return { envelope, imageBlobs };
}

// 年度归档
export function collectYearRecords(doc, year) {
  const anomalies = [];
  const games = [];
  doc.games.forEach((g) => {
    const dates = (g.dates || []).filter((d) => {
      const y = String(d.dateStr || "").slice(0, 4);
      if (!/^\d{4}$/.test(y)) { anomalies.push({ game: g.gameName, date: d.dateStr }); return false; }
      return Number(y) === year;
    });
    if (dates.length) games.push({ ...JSON.parse(JSON.stringify(g)), dates });
  });
  return { games, anomalies };
}

export async function exportYearArchive(year) {
  const doc = await NotesDB.getMainDoc();
  const { games, anomalies } = collectYearRecords(doc, year);
  if (anomalies.length) {
    throw new Error(`存在 ${anomalies.length} 条日期异常记录，请先修正：` + anomalies.map((a) => `${a.game}/${a.date}`).join("、"));
  }
  const envelope = {
    formatVersion: ENVELOPE_FORMAT_VERSION,
    schemaVersion: ENVELOPE_SCHEMA_VERSION,
    app: "otome-notes",
    exportType: "otomeyear",
    year,
    createdAt: new Date().toISOString(),
    containsImages: false,
    data: { settings: doc.settings, games },
    images: []
  };
  envelope.checksum = computeChecksum(envelope.data);
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
  downloadBlob(blob, `otome-year-${year}.otomeyear`);
  return summarizeEnvelope(envelope);
}

// 年度归档只读查看：返回视图模型，不写回当前库
export async function parseYearArchive(file) {
  const envelope = JSON.parse(await readFileAsText(file));
  const check = validateEnvelope(envelope);
  if (!check.ok) throw new Error(check.reason);
  if (envelope.exportType !== "otomeyear") throw new Error("不是年度归档文件");
  return { year: envelope.year, summary: summarizeEnvelope(envelope), games: envelope.data.games };
}

// URL Hash 迁移串
export async function buildHashMigration(options = {}) {
  const doc = await NotesDB.getMainDoc();
  const payload = { settings: doc.settings, games: doc.games };
  const raw = new TextEncoder().encode(JSON.stringify(payload));
  const compressed = options.compress === false ? null : await compressBytes(raw);
  if (compressed) {
    const str = "N1z:" + bytesToBase64Url(compressed);
    if (str.length > HASH_MAX_LENGTH) throw new Error("数据量过大，无法通过聊天串迁移，请改用 JSON 文件备份");
    return str;
  }
  const str = "N1:" + bytesToBase64Url(raw);
  if (str.length > HASH_MAX_LENGTH) throw new Error("数据量过大，无法通过聊天串迁移，请改用 JSON 文件备份");
  return str;
}

export async function parseHashMigration(str) {
  const text = String(str || "").trim();
  let bytes;
  if (text.startsWith("N1z:")) {
    bytes = await decompressBytes(base64UrlToBytes(text.slice(4)));
  } else if (text.startsWith("N1:")) {
    bytes = base64UrlToBytes(text.slice(3));
  } else {
    throw new Error("迁移串格式无法识别");
  }
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  if (!payload || !Array.isArray(payload.games)) throw new Error("迁移串内容不完整");
  return payload;
}

// 快照
export async function saveSnapshot(label) {
  return NotesDB.createSnapshot(label);
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

const NotesBackup = {
  computeChecksum, downloadBlob, readFileAsText, readFileAsArrayBuffer,
  buildEnvelope, validateEnvelope, summarizeEnvelope,
  exportJson, parseJsonFile, restoreEnvelope,
  exportOtomeBackup, parseOtomeBackup,
  collectYearRecords, exportYearArchive, parseYearArchive,
  buildHashMigration, parseHashMigration, saveSnapshot
};

if (typeof window !== "undefined") window.NotesBackup = NotesBackup;
export default NotesBackup;
