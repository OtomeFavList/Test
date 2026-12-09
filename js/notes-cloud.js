// Notes 自有云端备份客户端，前端侧
import NotesDB from "./notes-db.js";

const MAX_VERSION_BYTES = 5 * 1024 * 1024; // 每版本 5MB
const MAX_VERSIONS_PER_SPACE = 3;
const RETRY_BASE_DELAY = 5000;
const RETRY_MAX_DELAY = 60 * 60 * 1000;
const ENDPOINT_SETTING = "cloud-endpoint";

// 编码与随机数
function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

function toB64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// HKDF + AES-GCM
async function hkdf(material, salt, info) {
  const baseKey = await crypto.subtle.importKey("raw", material, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", salt, info: new TextEncoder().encode(info), hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function seal(plaintextBytes, key) {
  const iv = randomBytes(12);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintextBytes);
  return { iv: bytesToBase64(iv), cipher: bytesToBase64(new Uint8Array(cipher)) };
}

async function openSealed(sealed, key) {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(sealed.iv) },
    key,
    base64ToBytes(sealed.cipher)
  );
  return new Uint8Array(plain);
}

async function deriveWrapKey(secretBytes, spaceId, purpose) {
  return hkdf(secretBytes, new TextEncoder().encode("otome-notes/" + spaceId), purpose);
}

// 凭证生成
export function generateMigrationCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const group = () => Array.from({ length: 4 }, () => alphabet[crypto.getRandomValues(new Uint32Array(1))[0] % alphabet.length]).join("");
  return `${group()}-${group()}-${group()}-${group()}`;
}

export function generateRecoveryKey() {
  return toB64Url(randomBytes(32));
}

async function generateDEK() {
  const raw = randomBytes(32);
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

// 会话内保留的 DEK：仅内存持有，不落 IndexedDB / localStorage；刷新页面后需凭凭证重新加入空间解出
let _sessionDek = null;

// 空间状态
const DEFAULT_STATE = {
  spaceId: "",
  role: "", // primary | secondary
  endpoint: "",
  pending: false,
  retryCount: 0,
  nextRetryAt: 0,
  lastBackupAt: 0,
  versions: [],
  migrationWrap: null,
  recoveryWrap: null
};

async function loadState() {
  const state = await NotesDB.getCloudState();
  const endpoint = (await NotesDB.getSetting(ENDPOINT_SETTING)) || "";
  return Object.assign({}, DEFAULT_STATE, state || {}, { endpoint });
}

async function saveState(state) {
  const { endpoint, ...persist } = state;
  await NotesDB.putCloudState(persist);
  if (endpoint !== undefined) await NotesDB.putSetting(ENDPOINT_SETTING, endpoint);
}

export async function setEndpoint(endpoint) {
  const state = await loadState();
  state.endpoint = (endpoint || "").replace(/\/+$/, "");
  await saveState(state);
}

export async function getStatus() {
  const state = await loadState();
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  return {
    configured: Boolean(state.endpoint),
    online,
    joined: Boolean(state.spaceId),
    role: state.role,
    pending: state.pending,
    retryCount: state.retryCount,
    lastBackupAt: state.lastBackupAt,
    versionCount: state.versions.length,
    nextRetryAt: state.nextRetryAt
  };
}

// 创建、加入空间
// 创建空间：返回一次性 Recovery Kit（迁移码 + Recovery Key + Space ID），页面展示后不回写明文
export async function createSpace(options = {}) {
  const state = await loadState();
  const spaceId = toB64Url(randomBytes(12));
  const migrationCode = generateMigrationCode();
  const recoveryKey = generateRecoveryKey();
  const dek = await generateDEK();
  _sessionDek = dek;

  const migKey = await deriveWrapKey(new TextEncoder().encode(migrationCode), spaceId, "migration");
  const recKey = await deriveWrapKey(base64ToBytes(recoveryKey), spaceId, "recovery");
  const dekRaw = new Uint8Array(await crypto.subtle.exportKey("raw", dek));
  const migrationWrap = await seal(dekRaw, migKey);
  const recoveryWrap = await seal(dekRaw, recKey);

  state.spaceId = spaceId;
  state.role = "primary";
  state.migrationWrap = migrationWrap;
  state.recoveryWrap = recoveryWrap;
  state.versions = [];
  state.pending = true;
  await saveState(state);

  if (state.endpoint && options.register !== false) {
    await callApi("PUT", `/spaces/${spaceId}`, {
      migrationWrap, recoveryWrap, maxVersions: MAX_VERSIONS_PER_SPACE
    });
  }

  return { spaceId, migrationCode, recoveryKey };
}

// 加入空间：code 可为迁移码或 Recovery Key；服务端返回双封装 DEK 后本地解出
export async function joinSpace(spaceId, secret, via) {
  const state = await loadState();
  const secretBytes = via === "recovery" ? base64ToBytes(secret) : new TextEncoder().encode(secret);
  const wrapField = via === "recovery" ? "recoveryWrap" : "migrationWrap";
  const wrapKey = await deriveWrapKey(secretBytes, spaceId, via === "recovery" ? "recovery" : "migration");

  let wraps = state[wrapField];
  if (!wraps) {
    const remote = await callApi("GET", `/spaces/${spaceId}/wraps`);
    wraps = remote[wrapField];
  }
  const dekRaw = await openSealed(wraps, wrapKey);
  // 校验可解出 32 字节 DEK
  if (dekRaw.length !== 32) throw new Error("凭证不匹配，无法解密空间");
  _sessionDek = await crypto.subtle.importKey("raw", dekRaw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);

  state.spaceId = spaceId;
  state.role = "secondary";
  state[wrapField] = wraps;
  await saveState(state);
  return { role: state.role };
}

// 待备份与调度
export async function markDirty() {
  const state = await loadState();
  if (!state.spaceId || state.role !== "primary") return;
  state.pending = true;
  await saveState(state);
  scheduleFlush();
}

let _flushTimer = null;
function scheduleFlush() {
  if (_flushTimer) clearTimeout(_flushTimer);
  _flushTimer = setTimeout(flushPending, 3000);
}

async function flushPending() {
  const state = await loadState();
  if (!state.pending || !state.spaceId || state.role !== "primary") return;
  if (!state.endpoint) { state.pending = true; await saveState(state); return; }
  if (typeof navigator !== "undefined" && !navigator.onLine) { state.pending = true; await saveState(state); return; }
  try {
    await uploadVersion();
  } catch (err) {
    state.retryCount += 1;
    const delay = Math.min(RETRY_MAX_DELAY, RETRY_BASE_DELAY * Math.pow(2, state.retryCount));
    state.nextRetryAt = Date.now() + delay;
    state.pending = true;
    await saveState(state);
  }
}

// 版本上传、下载
async function buildSealedPayload() {
  const doc = await NotesDB.getMainDoc();
  // 剔除图片二进制：云端只存结构化引用
  const payload = {
    schemaVersion: doc.schemaVersion,
    settings: doc.settings,
    games: doc.games,
    exportedAt: new Date().toISOString()
  };
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  if (plaintext.byteLength > MAX_VERSION_BYTES) {
    throw new Error(`版本数据 ${(plaintext.byteLength / 1024 / 1024).toFixed(2)}MB，超过单版本 5MB 上限`);
  }
  const state = await loadState();
  const dek = await deriveDek(state);
  const sealed = await seal(plaintext, dek);
  return { sealed, payloadMeta: { recordCount: countRecords(doc.games) } };
}

async function deriveDek(state) {
  // DEK 只在会话内存中持有；刷新后需凭迁移码/ Recovery Key 重新加入空间解出
  if (_sessionDek) return _sessionDek;
  throw new Error("会话凭证已失效，请使用迁移码或 Recovery Key 重新加入空间");
}

export async function uploadVersion() {
  const state = await loadState();
  if (state.role !== "primary") throw new Error("非主要设备为只读，不能上传");
  const { sealed, payloadMeta } = await buildSealedPayload();
  const version = {
    createdAt: Date.now(),
    sealed,
    meta: payloadMeta,
    size: sealed.cipher.length
  };
  if (state.endpoint) {
    await callApi("POST", `/spaces/${state.spaceId}/versions`, version);
  }
  state.versions = [version, ...state.versions].slice(0, MAX_VERSIONS_PER_SPACE);
  state.pending = false;
  state.retryCount = 0;
  state.nextRetryAt = 0;
  state.lastBackupAt = Date.now();
  await saveState(state);
  return state.lastBackupAt;
}

export async function downloadLatest() {
  const state = await loadState();
  if (!state.spaceId) throw new Error("尚未加入任何云端空间");
  let version;
  if (state.endpoint) {
    const remote = await callApi("GET", `/spaces/${state.spaceId}/versions/latest`);
    version = remote.version;
  } else {
    version = state.versions[0];
  }
  if (!version) throw new Error("云端没有可恢复的版本");
  // 解密需凭证；此处只返回封装版本，解密由 joinSpace 后在会话内完成
  return version;
}

// HTTP
async function callApi(method, path, body) {
  const state = await loadState();
  if (!state.endpoint) throw new Error("未配置云端端点，处于离线状态");
  const resp = await fetch(state.endpoint + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!resp.ok) throw new Error(`云端请求失败：${resp.status}`);
  const text = await resp.text();
  return text ? JSON.parse(text) : {};
}

function countRecords(games) {
  let n = 0;
  (games || []).forEach((g) => (g.dates || []).forEach((d) => (d.routes || []).forEach((r) => { n += (r.records || []).length; })));
  return n;
}

// 额度粗估：本地 usage 供前端分级提示（80 / 90 / 95%）
export async function quotaLevel() {
  const { usage, quota } = await NotesDB.estimateQuota();
  if (!quota) return { level: "unknown", ratio: 0 };
  const ratio = usage / quota;
  return { level: ratio >= 0.95 ? "critical" : ratio >= 0.9 ? "high" : ratio >= 0.8 ? "warning" : "ok", ratio };
}

const NotesCloud = {
  generateMigrationCode, generateRecoveryKey,
  setEndpoint, getStatus, createSpace, joinSpace,
  markDirty, flushPending, uploadVersion, downloadLatest, quotaLevel
};

if (typeof window !== "undefined") window.NotesCloud = NotesCloud;
export default NotesCloud;
