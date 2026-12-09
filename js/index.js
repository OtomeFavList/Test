// Otome Notes 云端备份 · Cloudflare Worker（参考实现）
const MAX_VERSION_BYTES = Number(MAX_VERSION_BYTES || 5 * 1024 * 1024);
const DEFAULT_MAX_VERSIONS = Number(MAX_VERSIONS || 3);
const RETENTION_MS = Number(RETENTION_DAYS || 365) * 24 * 3600 * 1000;
const RECYCLE_MS = Number(RECYCLE_DAYS || 30) * 24 * 3600 * 1000;

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Device-Id"
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function parseUrl(req) {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean);
  return { url, parts };
}

function deviceId(req) {
  return req.headers.get("X-Device-Id") || "";
}

async function getSpace(env, spaceId) {
  const row = await env.DB.prepare("SELECT * FROM spaces WHERE space_id = ?").bind(spaceId).first();
  return row || null;
}

function expired(space, now) {
  return space && space.expires_at < now && !(space.recovered_at && now - space.recovered_at < RECYCLE_MS);
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: JSON_HEADERS });
    const { parts } = parseUrl(req);
    // 路径形态：/spaces/:id[/wraps|/versions[/latest]]
    if (parts[0] !== "spaces" || !parts[1]) return json({ error: "not found" }, 404);

    const spaceId = parts[1];
    const sub = parts[2];
    const now = Date.now();

    try {
      // 创建空间
      if (req.method === "PUT" && !sub) {
        const body = await req.json();
        const existing = await getSpace(env, spaceId);
        if (existing) return json({ error: "space exists" }, 409);
        await env.DB.prepare(
          "INSERT INTO spaces (space_id, created_at, primary_device, max_versions, expires_at) VALUES (?,?,?,?,?)"
        ).bind(spaceId, now, body.deviceId || null, body.maxVersions || DEFAULT_MAX_VERSIONS, now + RETENTION_MS).run();
        if (body.migrationWrap) {
          await env.DB.prepare("INSERT INTO wraps (space_id, kind, iv, cipher) VALUES (?,?,?,?)")
            .bind(spaceId, "migration", body.migrationWrap.iv, body.migrationWrap.cipher).run();
        }
        if (body.recoveryWrap) {
          await env.DB.prepare("INSERT INTO wraps (space_id, kind, iv, cipher) VALUES (?,?,?,?)")
            .bind(spaceId, "recovery", body.recoveryWrap.iv, body.recoveryWrap.cipher).run();
        }
        await env.DB.prepare("INSERT INTO devices (space_id, device_id, role, joined_at) VALUES (?,?,?,?)")
          .bind(spaceId, body.deviceId || "primary", "primary", now).run();
        return json({ ok: true, spaceId });
      }

      const space = await getSpace(env, spaceId);
      if (!space) return json({ error: "space not found" }, 404);
      if (expired(space, now)) return json({ error: "space expired" }, 410);

      // 读取双封装 DEK
      if (sub === "wraps" && req.method === "GET") {
        const rows = await env.DB.prepare("SELECT kind, iv, cipher FROM wraps WHERE space_id = ?").bind(spaceId).all();
        const wraps = {};
        rows.results.forEach((r) => { wraps[r.kind === "migration" ? "migrationWrap" : "recoveryWrap"] = { iv: r.iv, cipher: r.cipher }; });
        return json(wraps);
      }

      // 版本列表/最新版本
      if (sub === "versions") {
        if (parts[3] === "latest" && req.method === "GET") {
          const row = await env.DB.prepare(
            "SELECT version_id, created_at, size, payload, meta FROM versions WHERE space_id = ? ORDER BY created_at DESC LIMIT 1"
          ).bind(spaceId).first();
          return json({ version: row || null });
        }
        if (req.method === "GET") {
          const rows = await env.DB.prepare(
            "SELECT version_id, created_at, size, meta FROM versions WHERE space_id = ? ORDER BY created_at DESC"
          ).bind(spaceId).all();
          return json({ versions: rows.results });
        }
        if (req.method === "POST") {
          const devId = deviceId(req);
          const device = await env.DB.prepare("SELECT role FROM devices WHERE space_id = ? AND device_id = ?")
            .bind(spaceId, devId).first();
          if (!device || device.role !== "primary") return json({ error: "read-only device" }, 403);

          const body = await req.json();
          const size = body.size || (body.sealed ? body.sealed.cipher.length : 0);
          if (size > MAX_VERSION_BYTES) return json({ error: "version exceeds 5MB" }, 413);
          const versionId = body.versionId || `v_${now}`;
          await env.DB.prepare(
            "INSERT INTO versions (space_id, version_id, created_at, size, payload, meta) VALUES (?,?,?,?,?,?)"
          ).bind(spaceId, versionId, now, size, JSON.stringify(body.sealed), body.meta ? JSON.stringify(body.meta) : null).run();

          // 超出上限淘汰最旧
          const max = space.max_versions || DEFAULT_MAX_VERSIONS;
          const keep = await env.DB.prepare(
            "SELECT version_id FROM versions WHERE space_id = ? ORDER BY created_at DESC"
          ).bind(spaceId).all();
          if (keep.results.length > max) {
            const drop = keep.results.slice(max);
            for (const d of drop) {
              await env.DB.prepare("DELETE FROM versions WHERE space_id = ? AND version_id = ?")
                .bind(spaceId, d.version_id).run();
            }
          }
          return json({ ok: true, versionId, kept: Math.min(keep.results.length, max) });
        }
      }

      return json({ error: "not found" }, 404);
    } catch (err) {
      return json({ error: err.message || "internal error" }, 500);
    }
  },

  // 定时清理：过期空间及其版本
  async scheduled(event, env) {
    const now = Date.now();
    const spaces = await env.DB.prepare("SELECT space_id, expires_at, recovered_at FROM spaces").all();
    for (const s of spaces.results) {
      if (expired(s, now)) {
        await env.DB.prepare("DELETE FROM versions WHERE space_id = ?").bind(s.space_id).run();
        await env.DB.prepare("DELETE FROM wraps WHERE space_id = ?").bind(s.space_id).run();
        await env.DB.prepare("DELETE FROM devices WHERE space_id = ?").bind(s.space_id).run();
        await env.DB.prepare("DELETE FROM spaces WHERE space_id = ?").bind(s.space_id).run();
      }
    }
  }
};
