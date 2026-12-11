import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { cleanExpired } from "../worker.mjs";

const sql = new DatabaseSync(":memory:");
sql.exec(readFileSync("migrations/0001_gifts.sql", "utf8"));
sql.exec(readFileSync("migrations/0002_gift_photos.sql", "utf8"));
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
