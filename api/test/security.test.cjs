const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, createHash, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { spawnSync } = require("node:child_process");

const [alice, bob, limited] = Array.from({ length: 3 }, () => randomBytes(32).toString("hex"));
const origin = "https://dashboard.example.org";
const testDb = process.env.TEST_DATABASE_URL;
Object.assign(process.env, {
  NODE_ENV: "test",
  API_KEYS: [alice, bob, limited].join(","),
  CORS_ORIGINS: origin,
  REQUESTS_PER_MINUTE: "20",
  REDIS_URL: "redis://localhost",
  DATABASE_URL: testDb || "postgresql://localhost/unused",
});

// Keep tests independent of any active BullMQ workers and production Redis.
const jobs = [];
const queue = require.resolve("../dist/api/src/config/queue");
require.cache[queue] = { loaded: true, exports: {
  eventQueue: { add: async (name, data) => {
    jobs.push({ name, data });
    return { id: randomUUID() };
  } },
} };

const { createApp } = require("../dist/api/src/app");
const { EventService } = require("../dist/api/src/services/event.service");
const { prisma } = require("../dist/api/src/config/database");
let server, url;
before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port + "/events";
});
after(async () => {
  server.close();
  await prisma.$disconnect();
});

function request(token, path = "", method = "GET", body) {
  return fetch(url + path, {
    method, body,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }
  });
}

test("empty and short credentials block startup without printing secrets", () => {
  for (const invalid of ["", "short-demo-key", alice + ",short-demo-key"]) {
    const result = spawnSync(process.execPath, [require.resolve("../dist/api/src/config")], {
      env: { ...process.env, API_KEYS: invalid }, encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /API_KEYS/);
    assert.doesNotMatch(result.stderr, /short-demo-key/);
    assert.ok(!result.stderr.includes(alice));
  }
});

test("only a valid bearer header can reach event handlers", async () => {
  for (const r of [
    await fetch(url),
    await fetch(url + "?api_key=" + alice),
    await fetch(url, { headers: { Authorization: alice } }),
    await request(randomBytes(32).toString("hex"), "", "POST", "{"),
  ]) {
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.ok(!(await r.text()).includes(alice));
  }
  assert.throws(() => new EventService(undefined), /Authentication required/);
});

test("CORS allows only the configured dashboard", async () => {
  for (const site of [origin, "https://unlisted.example.org"]) {
    const r = await fetch(url, { method: "OPTIONS", headers: { Origin: site } });
    assert.equal(r.headers.get("access-control-allow-origin"), site === origin ? site : null);
  }
});

test("bad JSON is rejected without reflecting its contents", async () => {
  const r = await request(alice, "", "POST", "private contents");
  assert.equal(r.status, 400);
  assert.doesNotMatch(await r.text(), /private contents|stack/i);
});

test("rate limits apply separately to each valid key", async () => {
  for (let i = 0; i < 20; ++i) assert.equal((await request(limited, "?page=0")).status, 400);
  const blocked = await request(limited, "?page=0");
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  assert.equal((await request(bob, "?page=0")).status, 400);
});

test("event ownership covers queries, logs, aggregates and mutations", {
  skip: testDb ? false : "Set TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  const owner = "sha256:" + createHash("sha256").update(alice).digest("hex");
  t.after(() => prisma.event.deleteMany({ where: { apiKeyId: owner } }));
  const created = await request(alice, "", "POST", JSON.stringify({
    type: "user.login", payload: { name: "example" },
  }));
  assert.equal(created.status, 202);
  const { id } = await created.json();
  const row = await prisma.event.findUniqueOrThrow({ where: { id } });
  assert.equal(row.apiKeyId, owner);
  assert.ok(!JSON.stringify(jobs).includes(alice));
  await prisma.event.update({ where: { id }, data: {
    status: "DEAD_LETTERED", errorStack: "private trace",
    logs: { create: { attempt: 1, status: "DEAD_LETTERED", errorStack: "private trace" } },
  } });
  assert.equal((await request(alice, "/" + id + "/replay", "POST")).status, 202);
  const paths = ["/" + id, "/" + id + "/timeline", "/" + id + "/replays"];
  for (const path of ["", ...paths]) {
    const r = await request(alice, path);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.doesNotMatch(text, /apiKeyId|errorStack|private trace|sha256:/);
    assert.ok(!text.includes(alice));
  }
  assert.equal((await (await request(alice)).json()).total, 2);
  assert.equal((await (await request(bob)).json()).total, 0);
  assert.equal((await (await request(bob, "/metrics")).json()).total, 0);
  assert.deepEqual((await (await request(bob, "/charts")).json()).points, []);
  for (const path of paths) assert.equal((await request(bob, path)).status, 404);
  for (const action of ["retry", "replay"]) {
    assert.equal((await request(bob, "/" + id + "/" + action, "POST")).status, 404);
  }
  assert.equal(jobs.length, 2);
  const retry = () => request(alice, "/" + id + "/retry", "POST");
  const results = await Promise.all([retry(), retry()]);
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.equal(jobs.length, 3);
});
