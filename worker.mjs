import { cleanProfileAuth, profileApi, sessionProfile } from "./profiles.mjs";
import { cleanGameRooms, gameRoomApi } from "./game-rooms.mjs";

const MAX_PHOTO_BYTES = 50_000;
const MAX_PAYLOAD_BYTES = 32_000;
const MAX_PHOTOS = 16;
const MAX_REQUEST_BYTES = 1_120_000;
const photoKey = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
const TEN_DAYS = 10 * 24 * 60 * 60 * 1000;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow" };

function json(value, status = 200) {
  return Response.json(value, { status, headers });
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Blob(chunks).text();
}

function jpegBytes(photo) {
  if (typeof photo !== "string" || photo.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) return null;
  try {
    const decoded = atob(photo);
    const bytes = new Uint8Array(decoded.length);
    for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
    if (bytes.length < 4 || bytes.length > MAX_PHOTO_BYTES) return null;
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
        bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return null;
    return bytes;
  } catch {
    return null;
  }
}

function validatedGift(input) {
  if (!input || !["gift", "mini", "invite", "museum"].includes(input.kind)) return null;
  const id = input.kind === "invite" ? input.inviteId : input.id;
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) return null;
  const payload = { kind: input.kind, version: 1 };
  for (const key of ["id", "inviteId", "title", "cat", "to", "from", "msg", "memory",
    "date", "theme", "plan", "place", "when", "dateVal", "timeVal"]) {
    if (input[key] == null) continue;
    if (typeof input[key] !== "string") return null;
    payload[key] = input[key];
  }
  if (input.answers != null) {
    if (typeof input.answers !== "object" || Array.isArray(input.answers)) return null;
    payload.answers = Object.create(null);
    for (const [key, value] of Object.entries(input.answers)) {
      if (!photoKey.test(key) || typeof value !== "string") return null;
      payload.answers[key] = value;
    }
  }
  if (input.pages != null) {
    if (input.id !== "from-scratch" || !Array.isArray(input.pages) || input.pages.length > 30) return null;
    payload.pages = [];
    for (const page of input.pages) {
      if (!page || ["heading", "message", "sticker"].some(key => typeof page[key] !== "string")) return null;
      if (page.style != null && !["message", "envelope", "photo"].includes(page.style)) return null;
      payload.pages.push({ heading: page.heading, message: page.message, sticker: page.sticker, ...(page.style ? { style: page.style } : {}) });
    }
  }
  if (input.kind === "museum") {
    if (!Array.isArray(input.exhibits) || input.exhibits.length < 1 || input.exhibits.length > 8) return null;
    payload.exhibits = [];
    for (const exhibit of input.exhibits) {
      if (!exhibit || typeof exhibit.title !== "string" || typeof exhibit.caption !== "string" ||
          exhibit.title.length > 60 || exhibit.caption.length > 200) return null;
      payload.exhibits.push({ title: exhibit.title, caption: exhibit.caption });
    }
  }
  return payload;
}

async function createGift(request, env, inviteOnly = false) {
  const origin = request.headers.get("Origin");
  if (origin !== new URL(request.url).origin && !(inviteOnly && isLocalPreview(origin))) {
    return json({ error: "Open DilSeCanvas to share a gift." }, 403);
  }
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({ error: "Expected a JSON gift." }, 415);
  }
  const body = await readBody(request);
  if (body === null) return json({ error: "Gift upload is too large." }, 413);
  let input;
  try {
    input = JSON.parse(body);
  } catch {
    return json({ error: "Invalid gift data." }, 400);
  }
  const payload = validatedGift(input?.payload);
  if (!payload || (inviteOnly && payload.kind !== "invite")) return json({ error: "Invalid gift data or template." }, 400);
  const serialized = JSON.stringify(payload);
  if (new TextEncoder().encode(serialized).length > MAX_PAYLOAD_BYTES) {
    return json({ error: "The gift text is too large." }, 413);
  }
  if (input.photos != null && (typeof input.photos !== "object" || Array.isArray(input.photos))) {
    return json({ error: "Invalid gift photos." }, 400);
  }
  const entries = Object.entries(input.photos ?? {});
  if (entries.length > MAX_PHOTOS) return json({ error: "A gift can include up to 16 photos." }, 400);
  const photos = new Map();
  for (const [key, value] of entries) {
    const bytes = jpegBytes(value);
    if (!photoKey.test(key) || !bytes) {
      return json({ error: "Photos must be JPEGs of 50 KB or smaller." }, 400);
    }
    photos.set(key, bytes);
  }

  const id = crypto.randomUUID();
  const created = Date.now();
  const expires = created + TEN_DAYS;
  const statements = [
    env.DB.prepare("INSERT INTO gifts VALUES (?, ?, ?, ?, ?)")
      .bind(id, serialized, JSON.stringify([...photos.keys()]), created, expires)
  ];
  for (const [key, bytes] of photos) {
    statements.push(env.DB.prepare("INSERT INTO gift_photos (gift_id, photo_key, image) VALUES (?, ?, ?)")
      .bind(id, key, bytes));
  }
  const path = payload.kind === "invite" ? "/invite/" + id : "/#/shared/" + id;
  const owner = origin === new URL(request.url).origin ? await sessionProfile(request, env) : null;
  if (owner) {
    const title = payload.title?.trim().slice(0, 120) || "A DilSeCanvas gift";
    statements.push(env.DB.prepare("INSERT INTO profile_gifts (gift_id, profile_id, title, created_at, expires_at, share_path) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, owner.id, title, created, expires, path));
  }
  await env.DB.batch(statements);
  return json({ id, expires, path }, 201);
}

function isLocalPreview(origin) {
  return /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin || "");
}

async function publishInvite(request, env) {
  const origin = request.headers.get("Origin");
  if (!isLocalPreview(origin) && origin !== new URL(request.url).origin) return json({ error: "Open DilSeCanvas to share an invite." }, 403);
  const cors = { "Access-Control-Allow-Origin": origin, "Vary": "Origin" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type"
  }});
  if (request.method !== "POST") return json({ error: "Endpoint unavailable." }, 404);
  try {
    const result = await createGift(request, env, true);
    Object.entries(cors).forEach(([key, value]) => result.headers.set(key, value));
    return result;
  } catch (error) {
    console.error(error);
    return Response.json({ error: "The invite could not be published. Please try again." }, { status: 503, headers: { ...headers, ...cors } });
  }
}

async function readGift(env, id, key) {
  const gift = await env.DB.prepare("SELECT payload, photo_keys, expires_at FROM gifts WHERE id = ?")
    .bind(id).first();
  if (!gift || gift.expires_at <= Date.now()) {
    return json({ error: "This gift has expired or is unavailable." }, gift ? 410 : 404);
  }
  const keys = JSON.parse(gift.photo_keys);
  if (key) {
    const photo = keys.includes(key) && await env.DB.prepare(
      "SELECT image FROM gift_photos WHERE gift_id = ? AND photo_key = ?"
    ).bind(id, key).first();
    return photo
      ? new Response(new Uint8Array(photo.image), { headers: { ...headers, "Content-Type": "image/jpeg" } })
      : json({ error: "Photo unavailable." }, 404);
  }
  return json({
    ...JSON.parse(gift.payload),
    exp: gift.expires_at,
    hostedPhotos: Object.fromEntries(keys.map(key => [key, "/api/gifts/" + id + "/photos/" + key]))
  });
}

export async function cleanExpired(env) {
  const { results } = await env.DB.prepare("SELECT id, photo_keys FROM gifts WHERE expires_at <= ? ORDER BY expires_at LIMIT 500")
    .bind(Date.now()).all();
  if (results.length) {
    const ids = results.map(gift => gift.id);
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = ids.slice(offset, offset + 100);
      const placeholders = batch.map(() => "?").join(",");
      await env.DB.batch([
        env.DB.prepare("DELETE FROM gift_photos WHERE gift_id IN (" + placeholders + ")").bind(...batch),
        env.DB.prepare("DELETE FROM gifts WHERE id IN (" + placeholders + ")").bind(...batch)
      ]);
    }
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const inviteLink = pathname.match(/^\/invite\/([0-9a-f-]{36})\/?$/i);
    if (inviteLink && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(null, { status: 302, headers: {
        Location: "/#/shared/" + inviteLink[1].toLowerCase(), "Cache-Control": "no-store"
      }});
    }
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      if (pathname === "/api/invites") return await publishInvite(request, env);
      if (pathname === "/api/game-rooms" || pathname.startsWith("/api/game-rooms/")) return await gameRoomApi(request, env, pathname);
      if (pathname === "/api/profile" || pathname.startsWith("/api/profile/") || pathname.startsWith("/api/auth/")) {
        return await profileApi(request, env, pathname);
      }
      if (pathname === "/api/gifts" && request.method === "POST") return await createGift(request, env);
      const match = pathname.match(/^\/api\/gifts\/([\da-f-]{36})(?:\/photos\/([a-zA-Z][a-zA-Z0-9_-]{0,31}))?$/);
      if (match && request.method === "GET") return await readGift(env, match[1], match[2]);
      return json({ error: "Endpoint unavailable." }, 404);
    } catch (error) {
      console.error(error);
      return json({ error: "The gift service is temporarily unavailable. Please try again." }, 503);
    }
  },
  scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanExpired(env));
    ctx.waitUntil(cleanProfileAuth(env));
    ctx.waitUntil(cleanGameRooms(env));
  }
};
