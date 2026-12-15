import { adminIdentity, sessionProfile } from "./profiles.mjs";
import { validatedGift } from "./gift-validation.mjs";

const responseHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow"
};

function json(data, status = 200) {
  return Response.json(data, { status, headers: responseHeaders });
}

async function readJson(request) {
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return null;
  if (Number(request.headers.get("Content-Length")) > 40_000) return null;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > 40_000) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function giftSummary(row) {
  let payload = {};
  try { payload = JSON.parse(row.payload); } catch { /* old or invalid rows still appear in the table */ }
  const kind = ["gift", "mini", "invite", "museum"].includes(payload.kind) ? payload.kind : "gift";
  const path = row.share_path || (kind === "invite" ? "/invite/" + row.id : "/#/shared/" + row.id);
  return {
    id: row.id,
    kind,
    title: typeof payload.title === "string" && payload.title.trim() ? payload.title.trim().slice(0, 120) : "Untitled gift",
    recipient: typeof payload.to === "string" ? payload.to.slice(0, 80) : "",
    sender: typeof payload.from === "string" ? payload.from.slice(0, 80) : "",
    created: row.created_at,
    expires: row.expires_at,
    photoCount: row.photo_count,
    photoBytes: row.photo_bytes,
    payloadBytes: new TextEncoder().encode(row.payload).length,
    owner: row.owner_name || row.owner_email || "Anonymous",
    path
  };
}

async function workerMemory(env) {
  const limitBytes = 128_000_000;
  if (!env.ANALYTICS_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID || !env.WORKER_NAME) {
    return { available: false, limitBytes };
  }
  const end = Date.now() - 2 * 60_000;
  const start = end - 60 * 60_000;
  const datetimeStart = new Date(start).toISOString();
  const datetimeEnd = new Date(end).toISOString();
  const query = `query GetWorkerMemory { viewer { accounts(filter: { accountTag: "${env.CLOUDFLARE_ACCOUNT_ID}" }) { workersInvocationsAdaptive(limit: 1000, filter: { scriptName: "${env.WORKER_NAME}", datetime_geq: "${datetimeStart}", datetime_leq: "${datetimeEnd}" }) { quantiles { memoryUsageBytesP99 } dimensions { datetime } } } } }`;
  try {
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + env.ANALYTICS_API_TOKEN,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(5_000)
    });
    if (!response.ok) return { available: false, limitBytes };
    const body = await response.json();
    const points = body?.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive || [];
    const readings = points
      .map(point => ({ usedBytes: Number(point.quantiles?.memoryUsageBytesP99), sampledAt: point.dimensions?.datetime || "" }))
      .filter(point => Number.isFinite(point.usedBytes) && point.usedBytes > 0)
      .sort((a, b) => a.sampledAt.localeCompare(b.sampledAt));
    if (!readings.length) return { available: false, limitBytes };
    const peak = readings.reduce((max, point) => point.usedBytes > max.usedBytes ? point : max);
    return {
      available: true,
      usedBytes: peak.usedBytes,
      availableBytes: Math.max(0, limitBytes - peak.usedBytes),
      limitBytes,
      percentile: 99,
      windowMinutes: 60,
      sampledAt: peak.sampledAt
    };
  } catch {
    return { available: false, limitBytes };
  }
}

async function overview(env) {
  const now = Date.now();
  const [summary, profiles, gifts, storage, memory] = await Promise.all([
    env.DB.prepare(
      "SELECT " +
      "(SELECT COUNT(*) FROM profiles) AS profiles, " +
      "(SELECT COUNT(*) FROM profiles WHERE email NOT LIKE 'device:%') AS google_profiles, " +
      "(SELECT COUNT(*) FROM gifts) AS gifts, " +
      "(SELECT COUNT(*) FROM gifts WHERE expires_at > ?) AS active_gifts, " +
      "(SELECT COUNT(*) FROM gift_photos) AS photos, " +
      "(SELECT COALESCE(SUM(length(image)), 0) FROM gift_photos) AS photo_bytes, " +
      "(SELECT COALESCE(SUM(length(payload)), 0) FROM gifts) AS payload_bytes, " +
      "(SELECT COUNT(*) FROM profile_gifts) AS saved_gift_links, " +
      "(SELECT COUNT(*) FROM game_rooms WHERE expires_at > ?) AS active_rooms"
    ).bind(now, now).first(),
    env.DB.prepare(
      "SELECT p.id, CASE WHEN p.email LIKE 'device:%' THEN COALESCE(p.signup_email, '') ELSE p.email END AS email, " +
      "p.first_name, p.last_name, p.phone, p.created_at, " +
      "CASE WHEN p.email LIKE 'device:%' THEN 'Direct' ELSE 'Google' END AS sign_in, " +
      "COUNT(pg.gift_id) AS linked_gifts, MAX(pg.created_at) AS last_gift " +
      "FROM profiles p LEFT JOIN profile_gifts pg ON pg.profile_id = p.id " +
      "GROUP BY p.id ORDER BY p.created_at DESC, p.id DESC LIMIT 100"
    ).all(),
    env.DB.prepare(
      "SELECT g.id, g.payload, g.created_at, g.expires_at, " +
      "COUNT(DISTINCT gp.photo_key) AS photo_count, COALESCE(SUM(length(gp.image)), 0) AS photo_bytes, " +
      "MAX(pg.share_path) AS share_path, " +
      "MAX(NULLIF(trim(p.first_name || ' ' || p.last_name), '')) AS owner_name, " +
      "MAX(CASE WHEN p.email LIKE 'device:%' THEN p.signup_email ELSE p.email END) AS owner_email " +
      "FROM gifts g LEFT JOIN gift_photos gp ON gp.gift_id = g.id " +
      "LEFT JOIN profile_gifts pg ON pg.gift_id = g.id LEFT JOIN profiles p ON p.id = pg.profile_id " +
      "GROUP BY g.id ORDER BY g.created_at DESC, g.id DESC LIMIT 100"
    ).all(),
    env.DB.prepare("SELECT 1 AS ok").run(),
    workerMemory(env)
  ]);
  const storageLimitBytes = 500_000_000;
  const storageUsedBytes = Math.max(0, Number(storage.meta?.size_after) || 0);
  return {
    updated: now,
    summary,
    profiles: profiles.results,
    gifts: gifts.results.map(giftSummary),
    storage: { usedBytes: storageUsedBytes, remainingBytes: Math.max(0, storageLimitBytes - storageUsedBytes), limitBytes: storageLimitBytes },
    memory,
    limits: { recentRows: 100, photoLimitBytes: 50_000, giftLifetimeDays: 10 }
  };
}

async function listProfiles(env, offset) {
  const page = await env.DB.prepare(
    "SELECT p.id, CASE WHEN p.email LIKE 'device:%' THEN COALESCE(p.signup_email, '') ELSE p.email END AS email, " +
    "p.first_name, p.last_name, p.phone, p.created_at, " +
    "CASE WHEN p.email LIKE 'device:%' THEN 'Direct' ELSE 'Google' END AS sign_in, " +
    "COUNT(pg.gift_id) AS linked_gifts, MAX(pg.created_at) AS last_gift " +
    "FROM profiles p LEFT JOIN profile_gifts pg ON pg.profile_id = p.id " +
    "GROUP BY p.id ORDER BY p.created_at DESC, p.id DESC LIMIT 100 OFFSET ?"
  ).bind(offset).all();
  return page.results;
}

async function listGifts(env, offset) {
  const page = await env.DB.prepare(
    "SELECT g.id, g.payload, g.created_at, g.expires_at, " +
    "COUNT(DISTINCT gp.photo_key) AS photo_count, COALESCE(SUM(length(gp.image)), 0) AS photo_bytes, " +
    "MAX(pg.share_path) AS share_path, " +
    "MAX(NULLIF(trim(p.first_name || ' ' || p.last_name), '')) AS owner_name, " +
    "MAX(CASE WHEN p.email LIKE 'device:%' THEN p.signup_email ELSE p.email END) AS owner_email " +
    "FROM gifts g LEFT JOIN gift_photos gp ON gp.gift_id = g.id " +
    "LEFT JOIN profile_gifts pg ON pg.gift_id = g.id LEFT JOIN profiles p ON p.id = pg.profile_id " +
    "GROUP BY g.id ORDER BY g.created_at DESC, g.id DESC LIMIT 100 OFFSET ?"
  ).bind(offset).all();
  return page.results.map(giftSummary);
}

async function adminGiftApi(request, env, id) {
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT payload FROM gifts WHERE id = ?").bind(id).first();
    if (!row) return json({ error: "Gift not found." }, 404);
    try { return json({ payload: JSON.parse(row.payload) }); }
    catch { return json({ error: "This gift record cannot be edited." }, 409); }
  }
  const row = await env.DB.prepare("SELECT payload FROM gifts WHERE id = ?").bind(id).first();
  if (!row) return json({ error: "Gift not found." }, 404);
  if (request.method === "PATCH") {
    const input = await readJson(request);
    const original = JSON.parse(row.payload);
    const payload = validatedGift(input?.payload);
    if (!payload || payload.kind !== original.kind ||
        (payload.kind === "invite" ? payload.inviteId : payload.id) !== (original.kind === "invite" ? original.inviteId : original.id)) {
      return json({ error: "Keep the gift type and ID unchanged, and check the gift fields." }, 400);
    }
    const serialized = JSON.stringify(payload);
    if (new TextEncoder().encode(serialized).length > 32_000) return json({ error: "Gift text is too large." }, 413);
    const title = payload.title?.trim().slice(0, 120) || "A DilSeCanvas gift";
    await env.DB.batch([
      env.DB.prepare("UPDATE gifts SET payload = ? WHERE id = ?").bind(serialized, id),
      env.DB.prepare("UPDATE profile_gifts SET title = ? WHERE gift_id = ?").bind(title, id)
    ]);
    return json({ ok: true });
  }
  if (request.method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM gift_photos WHERE gift_id = ?").bind(id),
      env.DB.prepare("DELETE FROM profile_gifts WHERE gift_id = ?").bind(id),
      env.DB.prepare("DELETE FROM gifts WHERE id = ?").bind(id)
    ]);
    return json({ ok: true });
  }
  return json({ error: "Endpoint unavailable." }, 404);
}

async function adminProfileApi(request, env, id, admin) {
  const profile = await env.DB.prepare("SELECT id, email, signup_email FROM profiles WHERE id = ?").bind(id).first();
  if (!profile) return json({ error: "Profile not found." }, 404);
  if (request.method === "PATCH") {
    const input = await readJson(request);
    const first = typeof input?.first_name === "string" ? input.first_name.trim() : "";
    const last = typeof input?.last_name === "string" ? input.last_name.trim() : "";
    const phone = typeof input?.phone === "string" ? input.phone.trim() : "";
    if (!first || !last || first.length > 60 || last.length > 60 ||
        (phone && !/^\+?[\d ()-]{5,30}$/.test(phone))) {
      return json({ error: "Check the name and phone fields." }, 400);
    }
    let signupEmail = profile.signup_email;
    if (profile.email.startsWith("device:")) {
      signupEmail = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
      if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(signupEmail) || signupEmail.length > 254) {
        return json({ error: "Enter a valid contact email." }, 400);
      }
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE profiles SET first_name = ?, last_name = ?, phone = ?, signup_email = ? WHERE id = ?")
        .bind(first, last, phone || null, signupEmail, id),
      ...(profile.email.startsWith("device:") && signupEmail !== profile.signup_email
        ? [env.DB.prepare("DELETE FROM profile_email_links WHERE email = ?").bind(profile.signup_email || "")]
        : [])
    ]);
    return json({ ok: true });
  }
  if (request.method === "DELETE") {
    if (profile.id === admin.id) return json({ error: "You cannot delete the admin profile currently signed in." }, 409);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM profile_sessions WHERE profile_id = ?").bind(id),
      env.DB.prepare("DELETE FROM profile_gifts WHERE profile_id = ?").bind(id),
      env.DB.prepare("DELETE FROM profile_email_links WHERE email = ?").bind(profile.signup_email || profile.email),
      env.DB.prepare("DELETE FROM profiles WHERE id = ?").bind(id)
    ]);
    return json({ ok: true, sharedGiftsRemain: true });
  }
  return json({ error: "Endpoint unavailable." }, 404);
}

export async function adminApi(request, env, path) {
  const origin = request.headers.get("Origin");
  if (request.method !== "GET" && origin !== new URL(request.url).origin) {
    return json({ error: "Open the DilSeCanvas admin page to continue." }, 403);
  }
  if (!await sessionProfile(request, env)) {
    return json({ error: "Sign in with the admin Google account to view this page." }, 401);
  }
  const admin = await adminIdentity(request, env);
  if (!admin) {
    return json({ error: "This Google account is not allowed to view admin data." }, 403);
  }
  if (path === "/api/admin/overview" && request.method === "GET") return json(await overview(env));
  if ((path === "/api/admin/gifts" || path === "/api/admin/profiles") && request.method === "GET") {
    const parsed = Number(new URL(request.url).searchParams.get("offset") || 0);
    const offset = Number.isSafeInteger(parsed) ? Math.max(0, Math.min(parsed, 10_000_000)) : 0;
    const results = path.endsWith("gifts") ? await listGifts(env, offset) : await listProfiles(env, offset);
    return json({ results, offset, hasMore: results.length === 100 });
  }
  const gift = path.match(/^\/api\/admin\/gifts\/([0-9a-f-]{36})$/);
  if (gift) return await adminGiftApi(request, env, gift[1]);
  const profile = path.match(/^\/api\/admin\/profiles\/([0-9a-f-]{36})$/);
  if (profile) return await adminProfileApi(request, env, profile[1], admin);
  return json({ error: "Endpoint unavailable." }, 404);
}
