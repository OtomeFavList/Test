// Notes 模式本地持久化层：IndexedDB 主库 + 图片 Blob + 本地快照 + 云端待备份状态。
const NOTES_DB_NAME = "otome-notes-db";
const NOTES_DB_VERSION = 1;
const NOTES_MAIN_STORE = "notes";
const NOTES_IMAGE_STORE = "images";
const NOTES_SNAPSHOT_STORE = "snapshots";
const NOTES_CLOUD_STORE = "cloud";
const NOTES_SETTING_STORE = "settings";

const NOTES_SCHEMA_VERSION = 1;
const NOTES_MAX_SNAPSHOTS = 10;

let _dbPromise = null;

function openNotesDb() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOTES_DB_NAME, NOTES_DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(NOTES_MAIN_STORE)) {
        db.createObjectStore(NOTES_MAIN_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(NOTES_IMAGE_STORE)) {
        db.createObjectStore(NOTES_IMAGE_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(NOTES_SNAPSHOT_STORE)) {
        const s = db.createObjectStore(NOTES_SNAPSHOT_STORE, { keyPath: "id", autoIncrement: true });
        s.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(NOTES_CLOUD_STORE)) {
        db.createObjectStore(NOTES_CLOUD_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(NOTES_SETTING_STORE)) {
        db.createObjectStore(NOTES_SETTING_STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB 打开失败"));
    req.onblocked = () => reject(new Error("IndexedDB 被旧页面占用，请关闭其他标签页后重试"));
  });
  return _dbPromise;
}

function tx(storeName, mode, fn) {
  return openNotesDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    const out = fn(store);
    t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
    t.onerror = () => reject(t.error || new Error("IndexedDB 事务失败"));
    t.onabort = () => reject(t.error || new Error("IndexedDB 事务中止"));
  }));
}

// 默认业务结构
export function defaultNotesDoc() {
  return {
    schemaVersion: NOTES_SCHEMA_VERSION,
    settings: {
      globalSubChar: false,
      globalFdSubChar: false,
      globalHideChar: false,
      globalFdChar: false,
      gameSummary: true,
      annualSummary: true,
      normalQuality: false,
      unit: "game",
      includeImagesInJson: true,
      colors: {
        bg: "#fff7f9",
        title: "#b33a3a",
        subtitle: "#b85878",
        gameName: "#000000",
        customText: "#c98fac",
        customBorder: "#eeeeee",
        cardBg: "#fff7f9",
        imageBorder: "#f6a5b8"
      },
      customTextFontSize: 16,
      exportSize: "long-810",
      selectedTypes: [],
      moodFilter: [],
      starFilter: "",
      heartFilter: "",
      favoriteOnly: false,
      shotOnly: false
    },
    games: []
  };
}

// 主文档读写
export async function getMainDoc() {
  const db = await openNotesDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_MAIN_STORE, "readonly");
    const req = t.objectStore(NOTES_MAIN_STORE).get("main");
    req.onsuccess = () => {
      const doc = req.result || defaultNotesDoc();
      resolve(migrateDoc(doc));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function putMainDoc(doc) {
  const normalized = migrateDoc(JSON.parse(JSON.stringify(doc)));
  await tx(NOTES_MAIN_STORE, "readwrite", (store) => store.put({ key: "main", ...normalized }));
  return normalized;
}

// 结构迁移：旧版本逐版本补字段，迁移失败保留原数据结构不整体清空
function migrateDoc(doc) {
  const base = defaultNotesDoc();
  if (!doc || typeof doc !== "object") return base;
  doc.settings = Object.assign({}, base.settings, doc.settings || {});
  doc.settings.colors = Object.assign({}, base.settings.colors, (doc.settings && doc.settings.colors) || {});
  if (!Array.isArray(doc.games)) doc.games = [];
  if (typeof doc.schemaVersion !== "number") doc.schemaVersion = NOTES_SCHEMA_VERSION;
  return doc;
}

// 图片 Blob
export async function putImage(id, blob) {
  await tx(NOTES_IMAGE_STORE, "readwrite", (store) => store.put({ id, blob }));
}

export async function getImage(id) {
  const db = await openNotesDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_IMAGE_STORE, "readonly");
    const req = t.objectStore(NOTES_IMAGE_STORE).get(id);
    req.onsuccess = () => resolve(req.result ? req.result.blob : null);
    req.onerror = () => reject(req.error);
  });
}

export async function allImages() {
  const db = await openNotesDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_IMAGE_STORE, "readonly");
    const req = t.objectStore(NOTES_IMAGE_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteImage(id) {
  await tx(NOTES_IMAGE_STORE, "readwrite", (store) => store.delete(id));
}

// 本地快照：最多 10 个，破坏性操作前创建
export async function listSnapshots() {
  const db = await openNotesDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_SNAPSHOT_STORE, "readonly");
    const req = t.objectStore(NOTES_SNAPSHOT_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => b.createdAt - a.createdAt));
    req.onerror = () => reject(req.error);
  });
}

export async function createSnapshot(label) {
  const doc = await getMainDoc();
  const images = await allImages();
  const snapshot = {
    label: label || "手动快照",
    createdAt: Date.now(),
    doc: JSON.parse(JSON.stringify(doc)),
    imageCount: images.length
  };
  await tx(NOTES_SNAPSHOT_STORE, "readwrite", (store) => store.add(snapshot));
  const all = await listSnapshots();
  if (all.length > NOTES_MAX_SNAPSHOTS) {
    const drop = all.slice(NOTES_MAX_SNAPSHOTS);
    for (const s of drop) await tx(NOTES_SNAPSHOT_STORE, "readwrite", (store) => store.delete(s.id));
  }
  return snapshot;
}

export async function restoreSnapshot(id) {
  const db = await openNotesDb();
  const snap = await new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_SNAPSHOT_STORE, "readonly");
    const req = t.objectStore(NOTES_SNAPSHOT_STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (!snap) throw new Error("快照不存在");
  await putMainDoc(snap.doc);
  return snap;
}

export async function deleteSnapshot(id) {
  await tx(NOTES_SNAPSHOT_STORE, "readwrite", (store) => store.delete(id));
}

//  云端待备份状态：持久化，不只放内存
export async function getCloudState() {
  const db = await openNotesDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_CLOUD_STORE, "readonly");
    const req = t.objectStore(NOTES_CLOUD_STORE).get("state");
    req.onsuccess = () => resolve(req.result ? req.result.state : null);
    req.onerror = () => reject(req.error);
  });
}

export async function putCloudState(state) {
  await tx(NOTES_CLOUD_STORE, "readwrite", (store) => store.put({ key: "state", state }));
}

// 轻量设置
export async function getSetting(key) {
  const db = await openNotesDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(NOTES_SETTING_STORE, "readonly");
    const req = t.objectStore(NOTES_SETTING_STORE).get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => reject(req.error);
  });
}

export async function putSetting(key, value) {
  await tx(NOTES_SETTING_STORE, "readwrite", (store) => store.put({ key, value }));
}

// 持久化权限与容量
export async function requestPersistentStorage() {
  if (navigator.storage && navigator.storage.persist) {
    try { return await navigator.storage.persist(); } catch (_) { return false; }
  }
  return false;
}

export async function estimateQuota() {
  if (navigator.storage && navigator.storage.estimate) {
    try { return await navigator.storage.estimate(); } catch (_) { return { usage: 0, quota: 0 }; }
  }
  return { usage: 0, quota: 0 };
}

// 稳定 ID
export function uid(prefix) {
  const rand = crypto.getRandomValues(new Uint32Array(2))
    .map((n) => n.toString(36)).join("");
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

const NotesDB = {
  getMainDoc, putMainDoc, defaultNotesDoc,
  putImage, getImage, allImages, deleteImage,
  listSnapshots, createSnapshot, restoreSnapshot, deleteSnapshot,
  getCloudState, putCloudState,
  getSetting, putSetting,
  requestPersistentStorage, estimateQuota, uid
};

if (typeof window !== "undefined") window.NotesDB = NotesDB;
export default NotesDB;
