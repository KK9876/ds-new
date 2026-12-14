import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { cleanExpired } from "../worker.mjs";

const sql = new DatabaseSync(":memory:");
sql.exec(readFileSync("migrations/0001_gifts.sql", "utf8"));
sql.exec(readFileSync("migrations/0002_gift_photos.sql", "utf8"));
sql.exec(readFileSync("migrations/0003_profiles.sql", "utf8"));
sql.exec(readFileSync("migrations/0004_direct_signup.sql", "utf8"));
sql.exec(readFileSync("migrations/0005_game_rooms.sql", "utf8"));
sql.exec(readFileSync("migrations/0006_gift_history_share_path.sql", "utf8"));
const env = {
  DB: {
    prepare(query) {
      const stmt = sql.prepare(query);
      return {
        bind(...args) {
          return {
            first: async () => stmt.get(...args),
            all: async () => ({ results: stmt.all(...args) }),
            run: async () => stmt.run(...args),
            execute: () => stmt.run(...args)
          };
        }
      };
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.execute());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    }
  }
};
const origin = "https://dilsecanvas-staging.example";
const request = (path, options) => worker.fetch(new Request(origin + path, options), env);
const post = (data, from = origin) => request("/api/gifts", {
  method: "POST", headers: { Origin: from, "Content-Type": "application/json" },
  body: JSON.stringify(data)
});
function jpeg(length) {
  const bytes = Buffer.alloc(length);
  bytes.set([255, 216, 255]);
  bytes.set([255, 217], length - 2);
  return bytes.toString("base64");
}
const payload = { kind: "gift", id: "photopuzzle", to: "Nisha", msg: "First version", exp: 1 };
const first = await post({ payload, photos: { cover: jpeg(50_000), msg: jpeg(49_000) } });
assert.equal(first.status, 201);
const a = await first.json();
assert.match(a.path, /#\/shared\//);
const stored = sql.prepare("SELECT * FROM gifts WHERE id = ?").get(a.id);
assert.equal(a.expires - stored.created_at, 864_000_000);
const read = await request("/api/gifts/" + a.id);
assert.equal(read.headers.get("Cache-Control"), "no-store");
const received = await read.json();
assert.equal(received.msg, "First version");
assert.equal(received.exp, a.expires);
const photoRow = sql.prepare("SELECT image FROM gift_photos WHERE gift_id = ? AND photo_key = ?").get(a.id, "cover");
assert.equal(photoRow.image.length, 50_000);
const image = await request(received.hostedPhotos.cover);
assert.equal(image.headers.get("Content-Type"), "image/jpeg");
assert.equal((await image.arrayBuffer()).byteLength, 50_000);
assert.equal((await request(received.hostedPhotos.msg)).status, 200);
const invite = await (await post({payload:{kind:"invite",inviteId:"coffee",title:"Coffee Date",dateVal:"2026-12-20",
  timeVal:"18:00",place:"The cafe",msg:"See you there"},photos:{cover:jpeg(500)}})).json();
const inviteSnapshot = await (await request("/api/gifts/" + invite.id)).json();
assert.equal(inviteSnapshot.kind, "invite");
assert.equal(inviteSnapshot.place, "The cafe");
assert.equal((await request(inviteSnapshot.hostedPhotos.cover)).status, 200);
assert.equal(invite.path, "/invite/" + invite.id);
assert.equal((await request(invite.path)).headers.get("Location"), "/#/shared/" + invite.id);
const previewOrigin = "http://127.0.0.1:8787";
const preflight = await request("/api/invites", {method:"OPTIONS", headers:{Origin:previewOrigin}});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), previewOrigin);
const publish = (from, payload) => request("/api/invites", {method:"POST",
  headers:{Origin:from,"Content-Type":"application/json"}, body:JSON.stringify({payload})});
assert.equal((await publish("https://elsewhere.example", {kind:"invite",inviteId:"coffee"})).status, 403);
assert.equal((await publish(previewOrigin, {kind:"gift",id:"photopuzzle"})).status, 400);
const previewInvite = await publish(previewOrigin, {kind:"invite",inviteId:"coffee"});
assert.equal(previewInvite.status, 201);
assert.equal(previewInvite.headers.get("Access-Control-Allow-Origin"), previewOrigin);
const exhibits = [{ title: "First stop", caption: "The long way home." }];
const museum = await post({ payload: { kind: "museum", id: "museum-tour", exhibits }, photos: { exhibit0: jpeg(80) } });
assert.equal(museum.status, 201);
const openedMuseum = await (await request("/api/gifts/" + (await museum.json()).id)).json();
assert.deepEqual(openedMuseum.exhibits, exhibits);
assert.equal((await request(openedMuseum.hostedPhotos.exhibit0)).status, 200);
assert.equal((await post({ payload: { kind: "museum", id: "museum-tour", exhibits: Array(9).fill(exhibits[0]) } })).status, 400);
const pages = [
  { heading: "Open me", message: "A surprise inside", sticker: "", style: "envelope" },
  { heading: "Our photo", message: "On the way home", sticker: "", style: "photo" }
];
const scratch = await post({ payload: { kind: "gift", id: "from-scratch", pages }, photos: { page1: jpeg(80) } });
assert.equal(scratch.status, 201);
const openedScratch = await (await request("/api/gifts/" + (await scratch.json()).id)).json();
assert.deepEqual(openedScratch.pages, pages);
assert.equal((await request(openedScratch.hostedPhotos.page1)).status, 200);
assert.equal((await post({ payload, photos: { cover: jpeg(50_001) } })).status, 400);
assert.equal((await post({ payload, photos: { cover: "invalid" } })).status, 400);
assert.equal((await post({ payload }, "https://elsewhere.example")).status, 403);
const next = await post({ payload: { ...payload, msg: "Revised version" } });
assert.equal(next.status, 201);
const b = await next.json();
assert.notEqual(a.id, b.id);
assert.equal((await (await request("/api/gifts/" + a.id)).json()).msg, "First version");
assert.equal((await (await request("/api/gifts/" + b.id)).json()).msg, "Revised version");

const countBeforeRollback = sql.prepare("SELECT COUNT(*) AS count FROM gifts").get().count;
const batch = env.DB.batch;
env.DB.batch = async statements => {
  if (statements.length > 1) throw new Error("Test database batch interruption");
  return batch(statements);
};
const error = console.error;
console.error = () => {};
assert.equal((await post({ payload, photos: { cover: jpeg(400), msg: jpeg(400) } })).status, 503);
console.error = error;
assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM gifts").get().count, countBeforeRollback);
env.DB.batch = batch;
assert.equal((await post({ payload, photos: { cover: jpeg(400), msg: jpeg(400) } })).status, 201);

sql.prepare("UPDATE gifts SET expires_at = 1 WHERE id = ?").run(a.id);
assert.equal((await request("/api/gifts/" + a.id)).status, 410);
assert.equal((await request(received.hostedPhotos.cover)).status, 410);
await cleanExpired(env);
assert.equal((await request("/api/gifts/" + a.id)).status, 404);
assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM gift_photos WHERE gift_id = ?").get(a.id).count, 0);
assert.equal((await request("/api/gifts/" + b.id)).status, 200);
console.log("Passed gift creation, D1 photo storage and retrieval, exact photo cap, edits, atomic database writes, expiry and cleanup.");

const localFetch = globalThis.fetch;
let googleEmail = "nisha@gmail.com";
env.GOOGLE_CLIENT_ID = "test-client";
env.GOOGLE_CLIENT_SECRET = "test-secret";
globalThis.fetch = async (url, options) => {
  if (url === "https://oauth2.googleapis.com/token") {
    assert.equal(options.body.get("redirect_uri"), origin + "/api/auth/google/callback");
    assert.match(options.body.get("code_verifier"), /^[0-9a-f]{64}$/);
    return Response.json({ access_token: "test-access-token" });
  }
  if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
    assert.equal(options.headers.Authorization, "Bearer test-access-token");
    return Response.json({ email: googleEmail, email_verified: true, given_name: "Ravi", family_name: "Shah" });
  }
  throw new Error("Unexpected provider call " + url);
};
const authPost = (path, data, cookie, from = origin) => request(path, {
  method: "POST", headers: { Origin: from, "Content-Type": "application/json", Cookie: cookie || "" },
  body: JSON.stringify(data)
});
const signedGet = (path, cookie) => request(path, { headers: { Cookie: cookie } });

try {
  assert.equal((await request("/api/profile/gifts")).status, 401);
  const signup = { firstName: "Nisha", lastName: "Rao", email: "nisha@gmail.com" };
  assert.equal((await authPost("/api/auth/signup", { email: signup.email })).status, 400);
  assert.equal((await authPost("/api/auth/signup", signup, "", "https://elsewhere.example")).status, 403);
  const created = await authPost("/api/auth/signup", signup);
  assert.equal(created.status, 201);
  const sessionHeader = created.headers.get("Set-Cookie");
  assert.match(sessionHeader, /HttpOnly; SameSite=Lax; Secure/);
  const session = sessionHeader.split(";")[0];
  const account = (await (await signedGet("/api/profile", session)).json()).profile;
  assert.equal(account.first_name, "Nisha");
  assert.equal(account.phone, null);
  assert.equal(account.email, signup.email);
  assert.equal((await authPost("/api/auth/signup", signup, session)).status, 409);

  const createdGift = await authPost("/api/gifts", { payload: { ...payload, title: "Our Photo Puzzle" } }, session);
  assert.equal(createdGift.status, 201);
  const saved = await createdGift.json();
  const history = await (await signedGet("/api/profile/gifts", session)).json();
  assert.deepEqual(history.gifts.map(gift => [gift.title, gift.path]), [["Our Photo Puzzle", saved.path]]);
  sql.prepare("UPDATE gifts SET expires_at = 1 WHERE id = ?").run(saved.id);
  sql.prepare("UPDATE profile_gifts SET expires_at = 1 WHERE gift_id = ?").run(saved.id);
  await cleanExpired(env);
  assert.equal((await request("/api/gifts/" + saved.id)).status, 404);
  assert.equal((await (await signedGet("/api/profile/gifts", session)).json()).gifts[0].path, saved.path);

  const start = await request("/api/auth/google");
  const google = new URL(start.headers.get("Location"));
  const state = google.searchParams.get("state");
  const googleState = start.headers.get("Set-Cookie").split(";")[0];
  assert.equal(google.searchParams.get("code_challenge_method"), "S256");
  const invalid = await signedGet("/api/auth/google/callback?code=test&state=wrong", googleState);
  assert.match(invalid.headers.get("Location"), /google-error$/);
  const callback = await signedGet("/api/auth/google/callback?code=test&state=" + state, googleState);
  const raviSession = callback.headers.getSetCookie().find(value => value.startsWith("dc_session=")).split(";")[0];
  const googleProfile = (await (await signedGet("/api/profile", raviSession)).json()).profile;
  assert.deepEqual([googleProfile.first_name, googleProfile.last_name, googleProfile.email, googleProfile.phone],
    ["Ravi", "Shah", googleEmail, null]);
  assert.notEqual(account.id, googleProfile.id);
  assert.deepEqual((await (await signedGet("/api/profile/gifts", raviSession)).json()).gifts, []);
  googleEmail = "someone@example.com";
  const notGmail = await signedGet("/api/auth/google/callback?code=test&state=" + state, googleState);
  assert.match(notGmail.headers.get("Location"), /google-error$/);
  assert.equal((await authPost("/api/auth/logout", {}, session)).status, 200);
  assert.equal((await signedGet("/api/profile/gifts", session)).status, 401);
  console.log("Passed immediate signup, Google sign-in, same-email account isolation, gift history expiry, and logout.");
} finally {
  globalThis.fetch = localFetch;
}

const roomPost = (path, data, token) => request("/api/game-rooms"+path,{
  method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
  body:JSON.stringify(data)
});
const roomGet = (id, token) => request("/api/game-rooms/"+id, {headers:{Authorization:"Bearer "+token}});
for(const game of ["ttt","connect4","memory","snakes"]){
  const host=await (await roomPost("",{game})).json();
  const path="/"+host.id;
  assert.equal(host.player,1);
  assert.equal(host.joined,false);
  assert.equal((await roomPost(path+"/move",{revision:host.revision,move:0},host.token)).status,409);
  const [attemptA,attemptB]=await Promise.all([roomPost(path+"/join",{}),roomPost(path+"/join",{})]);
  const outcomes=[attemptA,attemptB];
  assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
  const guest=await outcomes.find(r=>r.ok).json();
  assert.equal(guest.player,2);
  assert.equal((await roomGet(host.id,"bogus")).status,403);
  assert.equal((await roomPost(path+"/move",{revision:guest.revision,move:0},guest.token)).status,409);
  const moves=await Promise.all([
    roomPost(path+"/move",{revision:guest.revision,move:0},host.token),
    roomPost(path+"/move",{revision:guest.revision,move:1},host.token)
  ]);
  assert.deepEqual(moves.map(r=>r.status).sort(),[200,409]);
  const moved=await moves.find(r=>r.ok).json();
  const polled=await (await roomGet(host.id,guest.token)).json();
  assert.deepEqual(moved.state,polled.state);
  assert.equal(polled.state.turn,game==="memory"?1:2);
  if(game==="memory"){
    assert.equal(Object.hasOwn(polled.state,"deck"),false);
    assert.equal(polled.state.cards.filter(c=>c!==null).length,1);
  }
  if(game==="snakes"){
    assert.equal(polled.state.roll.player,1);
    assert.ok(polled.state.roll.value>=1&&polled.state.roll.value<=6);
  }
  sql.prepare("UPDATE game_rooms SET expires_at=1 WHERE id=?").run(host.id);
  assert.equal((await roomGet(host.id,guest.token)).status,404);
}
console.log("Passed two-player room creation, joining, move synchronization, concurrent move rejection, private cards, and expiry.");
