import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { webcrypto } from "node:crypto";

let server;
let requests = 0;
const originalFetch = globalThis.fetch;
before(async () => {
  globalThis.crypto ??= webcrypto;
  globalThis.window = { location: { search: "?demo=true", pathname: "/" } };
  globalThis.fetch = async () => { requests++; throw new Error("Unexpected network request"); };
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
});
after(async () => {
  await server.close();
  delete globalThis.window;
  globalThis.fetch = originalFetch;
  assert.equal(requests, 0);
});

test("the direct link opens a simulated dashboard and every event action stays local", async () => {
  const { default: App } = await server.ssrLoadModule("/src/App.tsx");
  const html = renderToStaticMarkup(createElement(App));
  assert.match(html, /Demo Mode/);
  assert.match(html, /Exit Demo/);
  assert.doesNotMatch(html, /type="password"/);
  const { api } = await server.ssrLoadModule("/src/lib/client.ts");
  const e = api.events;
  assert.equal((await e.metrics()).total, 50);
  assert.equal((await e.list({ page: 3 })).data.length, 10);
  const [failed] = (await e.list({ status: "DEAD_LETTERED" })).data;
  assert.equal((await e.timeline(failed.id)).event.attempts, 3);
  await e.retry(failed.id);
  assert.equal((await e.get(failed.id)).status, "QUEUED");
  const created = await e.create("order.created", { amount: 42 });
  const replay = await e.replay(created.id);
  const chain = await e.replayChain(created.id);
  assert.equal(chain.original.replayCount, 1);
  assert.equal(chain.replays[0].id, replay.id);
  assert.equal((await e.charts(60)).points.reduce((sum, p) => sum + p.count, 0), 52);
});

test("time advances the queue, automatic retries and live stream; a fresh session resets it", async () => {
  const { createDemoApi } = await server.ssrLoadModule("/src/demo/demoApi.ts");
  let time = Date.now();
  const e = createDemoApi(() => time).events;
  const { id } = await e.create("user.signup", {});
  time += 1500;
  assert.equal((await e.get(id)).status, "PROCESSING");
  time += 10000;
  assert.equal((await e.get(id)).status, "DEAD_LETTERED");
  assert.equal((await e.metrics()).total, 52);
  await e.retry(id);
  time += 4000;
  assert.equal((await e.get(id)).status, "SUCCESS");
  assert.equal((await createDemoApi().events.metrics()).total, 50);
});

test("the regular URL still requires a key and offers demo access", async () => {
  window.location.search = "";
  server.moduleGraph.invalidateAll();
  const { default: App } = await server.ssrLoadModule("/src/App.tsx");
  const html = renderToStaticMarkup(createElement(App));
  assert.match(html, /type="password"/);
  assert.match(html, /href="\?demo=true"/);
  assert.doesNotMatch(html, /Exit Demo/);
});
