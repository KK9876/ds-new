const minute = 60_000;
const sessionSeconds = 30 * 24 * 60 * 60;
const sessionCookie = "dc_session";
const googleCookie = "dc_google";
const emailPattern = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const tokenPattern = /^[a-f0-9]{64}$/;
const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { ...noStore, ...headers } });
}

function readCookie(request, name) {
  return request.headers.get("Cookie")?.split(/;\s*/).find(item => item.startsWith(name + "="))?.slice(name.length + 1) ?? "";
}

function cookie(request, name, value, seconds) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return name + "=" + value + "; Path=/; Max-Age=" + seconds + "; HttpOnly; SameSite=Lax" + secure;
}

function token() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function hash(value) {
  return hex(await digest(value));
}

function googleAvailable(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function field(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max + 1) : "";
}

function redirect(request, path, cookies = []) {
  const headers = new Headers({ ...noStore, Location: new URL(path, request.url).href, "Referrer-Policy": "no-referrer" });
  cookies.forEach(value => headers.append("Set-Cookie", value));
  return new Response(null, { status: 303, headers });
}

async function postBody(request) {
  try {
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return null;
    const reader = request.body?.getReader();
    if (!reader) return null;
    const chunks = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 2048) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    return JSON.parse(await new Blob(chunks).text());
  } catch { return null; }
}

export async function sessionProfile(request, env) {
  const raw = readCookie(request, sessionCookie);
  if (!tokenPattern.test(raw)) return null;
  return await env.DB.prepare(
    "SELECT p.id, COALESCE(p.signup_email, p.email) AS email, p.first_name, p.last_name, p.phone FROM profile_sessions s JOIN profiles p ON p.id = s.profile_id WHERE s.token_hash = ? AND s.expires_at > ?"
  ).bind(await hash(raw), Date.now()).first() || null;
}

// Admin access is tied to the canonical email written by Google's verified
// OAuth callback. Direct signups keep their submitted address in signup_email
// and use a device:<id> canonical key, so they cannot impersonate an admin.
export async function adminIdentity(request, env) {
  const adminEmail = typeof env.ADMIN_EMAIL === "string" ? env.ADMIN_EMAIL.trim().toLowerCase() : "";
  const raw = readCookie(request, sessionCookie);
  if (!adminEmail || !tokenPattern.test(raw)) return null;
  return await env.DB.prepare(
    "SELECT p.id, p.email FROM profile_sessions s JOIN profiles p ON p.id = s.profile_id " +
    "WHERE s.token_hash = ? AND s.expires_at > ? AND lower(p.email) = ? AND p.email NOT LIKE 'device:%'"
  ).bind(await hash(raw), Date.now(), adminEmail).first() || null;
}

async function createSession(request, env, account) {
  const profile = await env.DB.prepare(
    "INSERT INTO profiles (id, email, first_name, last_name, phone, created_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(email) DO UPDATE SET email = excluded.email RETURNING id"
  ).bind(crypto.randomUUID(), account.email, account.first_name, account.last_name, account.phone || null, Date.now()).first();
  return issueSession(request, env, profile.id);
}

async function issueSession(request, env, id, writes = []) {
  const raw = token();
  writes.push(env.DB.prepare("INSERT INTO profile_sessions VALUES (?, ?, ?)")
    .bind(await hash(raw), id, Date.now() + sessionSeconds * 1000));
  const old = readCookie(request, sessionCookie);
  if (tokenPattern.test(old)) writes.push(env.DB.prepare("DELETE FROM profile_sessions WHERE token_hash = ?").bind(await hash(old)));
  await env.DB.batch(writes);
  return cookie(request, sessionCookie, raw, sessionSeconds);
}

function validPassword(password) {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

async function derivePassword(password, salt) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", iterations: 100_000, salt: encoder.encode(salt)
  }, key, 256));
}

function rateError() {
  return json({ error: "Too many requests. Try again in a few minutes." }, 429);
}

async function authAttempt(request, env, action) {
  const now = Date.now();
  const client = await hash(action + ":" + (request.headers.get("CF-Connecting-IP") || "local"));
  const rate = await env.DB.prepare(
    "INSERT INTO profile_email_rate VALUES (?, 1, ?) ON CONFLICT(client_key) DO UPDATE SET " +
    "attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END, " +
    "expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END " +
    "WHERE expires_at <= ? OR attempts < 10 RETURNING attempts"
  ).bind(client, now + 15 * minute, now, now, now).first();
  return Boolean(rate);
}

async function login(request, env) {
  const input = await postBody(request);
  const email = field(input?.email, 254).toLowerCase();
  const invalid = () => json({ error: "Email or password is incorrect." }, 401);
  if (!emailPattern.test(email) || email.length > 254 || !validPassword(input?.password)) return invalid();
  if (!await authAttempt(request, env, "login")) return rateError();
  const row = await env.DB.prepare(
    "SELECT id, first_name, last_name, phone, password_salt, password_hash FROM profiles WHERE signup_email = ? AND password_hash IS NOT NULL"
  ).bind(email).first();
  const actual = await derivePassword(input.password, row?.password_salt || "0".repeat(64));
  const expected = Uint8Array.from((row?.password_hash || "0".repeat(64)).match(/../g), pair => parseInt(pair, 16));
  if (!crypto.subtle.timingSafeEqual(actual, expected) || !row) return invalid();
  const { id, first_name, last_name, phone } = row;
  const session = await issueSession(request, env, id);
  return json({ profile: { id, email, first_name, last_name, phone } }, 200, { "Set-Cookie": session });
}

async function signup(request, env) {
  if (await sessionProfile(request, env)) return json({ error: "Log out before creating another profile." }, 409);
  const input = await postBody(request);
  const email = field(input?.email, 254).toLowerCase();
  const first = field(input?.firstName, 60);
  const last = field(input?.lastName, 60);
  const phone = field(input?.phone, 30);
  if (!emailPattern.test(email) || email.length > 254 || !email.endsWith(".com") || email.split("@")[1].length <= 4) {
    return json({ error: "Enter an email in the format name@example.com." }, 400);
  }
  if (!first || !last || first.length > 60 || last.length > 60 ||
      (phone && !/^\+?[\d ()-]{5,30}$/.test(phone))) {
    return json({ error: "Check your name, email address, and optional phone number." }, 400);
  }
  if (!validPassword(input.password)) return json({ error: "Use a password with 8 to 128 characters." }, 400);
  if (!await authAttempt(request, env, "signup")) return rateError();
  const now = Date.now();
  const salt = token();
  const passwordHash = hex(await derivePassword(input.password, salt));
  const id = crypto.randomUUID();
  // The submitted contact address is separate from the verified Google account key.
  const insert = env.DB.prepare(
    "INSERT INTO profiles (id, email, signup_email, first_name, last_name, phone, created_at, password_salt, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, "device:" + id, email, first, last, phone || null, now, salt, passwordHash);
  let session;
  try {
    session = await issueSession(request, env, id, [insert]);
  } catch (error) {
    if (/UNIQUE constraint failed: profiles.signup_email/.test(String(error))) {
      return json({ error: "An account already exists for this email. Sign in instead." }, 409);
    }
    throw error;
  }
  return json({ profile: { id, email, first_name: first, last_name: last, phone: phone || null } }, 201, { "Set-Cookie": session });
}

function callbackUrl(request) {
  return new URL("/api/auth/google/callback", request.url).href;
}

async function googleStart(request, env) {
  if (!googleAvailable(env)) return redirect(request, "/#/profile/google-error");
  const state = token(), verifier = token();
  const challenge = btoa(String.fromCharCode(...await digest(verifier))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callbackUrl(request), response_type: "code",
    scope: "openid email profile", state, code_challenge: challenge, code_challenge_method: "S256"
  });
  return new Response(null, { status: 303, headers: { ...noStore, Location: url.href,
    "Set-Cookie": cookie(request, googleCookie, state + "." + verifier, 600) } });
}

async function googleCallback(request, env) {
  const clear = cookie(request, googleCookie, "", 0);
  const failed = () => redirect(request, "/#/profile/google-error", [clear]);
  const [state, verifier] = readCookie(request, googleCookie).split(".");
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  if (!googleAvailable(env) || !code || !tokenPattern.test(state) || !tokenPattern.test(verifier) || state !== params.get("state")) return failed();
  try {
    const exchange = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ code, code_verifier: verifier, redirect_uri: callbackUrl(request),
        client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: "authorization_code" })
    });
    if (!exchange.ok) return failed();
    const access = (await exchange.json()).access_token;
    if (!access) return failed();
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + access }, signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) return failed();
    const info = await response.json();
    const email = field(info.email, 254).toLowerCase();
    if (info.email_verified !== true || !emailPattern.test(email) || !email.endsWith("@gmail.com")) return failed();
    const session = await createSession(request, env, { email, first_name: field(info.given_name, 60).slice(0, 60),
      last_name: field(info.family_name, 60).slice(0, 60) });
    return redirect(request, "/#/profile", [clear, session]);
  } catch { return failed(); }
}

async function giftHistory(request, env, profile) {
  const cursor = new URL(request.url).searchParams.get("before");
  const match = cursor?.match(/^(\d{1,15})\.([0-9a-f-]{36})$/);
  if (cursor && !match) return json({ error: "Invalid gift history page." }, 400);
  const query = "SELECT gift_id, title, created_at, expires_at, share_path FROM profile_gifts WHERE profile_id = ?";
  const order = " ORDER BY created_at DESC, gift_id DESC LIMIT 26";
  const { results } = match
    ? await env.DB.prepare(query + " AND (created_at, gift_id) < (?, ?)" + order).bind(profile.id, Number(match[1]), match[2]).all()
    : await env.DB.prepare(query + order).bind(profile.id).all();
  const rows = results.slice(0, 25);
  const last = rows.at(-1);
  return json({ gifts: rows.map(row => ({ title: row.title, path: row.share_path || "/#/shared/" + row.gift_id,
    created: row.created_at, expires: row.expires_at })),
  next: results.length > 25 ? last.created_at + "." + last.gift_id : null });
}

export async function profileApi(request, env, path) {
  if (request.method === "POST" && request.headers.get("Origin") !== new URL(request.url).origin) {
    return json({ error: "Open DilSeCanvas to continue." }, 403);
  }
  if (request.method === "GET") {
    if (path === "/api/auth/google") return googleStart(request, env);
    if (path === "/api/auth/google/callback") return googleCallback(request, env);
    if (path === "/api/profile") {
      const profile = await sessionProfile(request, env);
      return json({ profile, methods: { google: googleAvailable(env) }, admin: Boolean(profile && await adminIdentity(request, env)) });
    }
    if (path === "/api/profile/gifts") {
      const profile = await sessionProfile(request, env);
      return profile ? giftHistory(request, env, profile) : json({ error: "Sign in to see your gift history." }, 401);
    }
  }
  if (request.method === "POST") {
    if (path === "/api/auth/login") return login(request, env);
    if (path === "/api/auth/signup") return signup(request, env);
    if (path === "/api/auth/logout") {
      const raw = readCookie(request, sessionCookie);
      if (tokenPattern.test(raw)) await env.DB.prepare("DELETE FROM profile_sessions WHERE token_hash = ?").bind(await hash(raw)).run();
      return json({ ok: true }, 200, { "Set-Cookie": cookie(request, sessionCookie, "", 0) });
    }
  }
  return json({ error: "Endpoint unavailable." }, 404);
}

export async function cleanProfileAuth(env) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM profile_sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM profile_email_links WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM profile_email_rate WHERE expires_at <= ?").bind(now)
  ]);
}
