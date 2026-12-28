// Безпека сторінок: без стороннього коду, а збережені дані показуються лише як текст.
// Потрібен Playwright із Chromium. Запуск: node --test tests/site-safety.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const pages = ["", "calculators/", "reference/"].flatMap((dir) => readdirSync(new URL(dir || ".", root)).filter((x) => x.endsWith(".html")).map((x) => dir + x));
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script><svg onload="window.hacked=1">`;
let browser, server, site;

// Карта читає таблиці з бібліотеки, тому їй потрібна адреса http, а не файл.
before(async () => {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".csv": "text/csv", ".geojson": "application/geo+json" };
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1);
    try { const body = readFileSync(new URL(path, root)); res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  site = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open(path, base = root) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const errors = [], hosts = new Set();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:/, (route) => { if (route.request().url().startsWith(site)) return route.continue(); hosts.add(new URL(route.request().url()).hostname); return route.abort(); });
  await page.goto(new URL(path, base).href);
  return { context, page, errors, hosts };
}

test("жодна сторінка не завантажує код чи стилі зі сторонніх адрес", async () => {
  assert.ok(pages.includes("map.html") && pages.includes("calculators/water-pressure.html"));
  const { context, page } = await open("about.html");
  for (const path of pages) {
    const links = await page.evaluate((html) => [...new DOMParser().parseFromString(html, "text/html")
      .querySelectorAll("script[src],link[rel~=stylesheet],link[rel~=preload],link[rel~=modulepreload],iframe,object,embed")]
      .map((x) => x.getAttribute("src") ?? x.getAttribute("href") ?? x.getAttribute("data")), read(path));
    assert.deepEqual(links.filter((x) => /^\s*([a-z][a-z0-9+.-]*:|\/\/)/i.test(x ?? "")), [], path);
    assert.doesNotMatch(read(path), /@import|\bimport\s*\(|importScripts/, path);
  }
  await context.close();
});

test("карта працює з нашою копією Leaflet 1.9.4", async () => {
  const sha = (path) => createHash("sha256").update(readFileSync(new URL("assets/vendor/leaflet-1.9.4/" + path, root))).digest("hex");
  // Суми файлів офіційного пакета leaflet@1.9.4 з npm.
  assert.equal(sha("leaflet.js"), "db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a");
  assert.equal(sha("leaflet.css"), "a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6");
  assert.match(read("assets/vendor/leaflet-1.9.4/LICENSE"), /BSD 2-Clause/);
  const { context, page, errors, hosts } = await open("map.html", site);
  assert.equal(await page.evaluate(() => L.version), "1.9.4");
  await page.selectOption("#points", "rain-a1");
  await page.waitForSelector("#map path.dot");
  // Кожен запис таблиці або стоїть на карті, або названий у переліку записів без точки.
  const all = await page.evaluate(async () => { const list = await VKPlaces.rainRecords(), on = list.filter((x) => x.onMap && x.lat !== null); return { on: on.length, off: list.length - on.length, a1: new Set(on.filter((x) => x.inA1).map((x) => `${x.lat},${x.lon}`)).size }; });
  assert.deepEqual([all.on, all.off], [207, 3]);
  assert.equal(await page.locator("#map path.dot").count(), all.a1);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".leaflet-pane")).position), "absolute", "стилі Leaflet мають діяти");
  assert.deepEqual([...hosts], ["server.arcgisonline.com"], "зовні лише зображення карти");
  assert.deepEqual(errors, []);
  await context.close();
});

test("карта: пункт і найближчі записи таблиць шукає у власному довіднику, назву нікуди не надсилає", async () => {
  const { context, page, errors, hosts } = await open("map.html", site);
  const status = async (pattern) => { await page.waitForFunction((p) => new RegExp(p).test(document.getElementById("status").textContent), pattern); return page.textContent("#status"); };
  const rain = page.locator('[data-trait="rain-a1"]');
  const place = async (query, name) => { await page.fill("#search", query); await page.press("#search", "Enter"); await page.waitForFunction((x) => document.querySelector("#place:not([hidden]) h2")?.textContent === x, name); };
  await place("Східниця, Львівська", "Східниця");
  assert.match(await page.textContent("#place"), /селище, .*Львівська область/);
  // Пункту в таблиці А.1 немає: пропонуються лише найближчі, жодного не взято наперед.
  await rain.locator("summary").click();
  assert.equal(await rain.locator("input").count(), 3);
  assert.equal(await rain.locator("input:checked").count(), 0);
  assert.equal(await rain.locator(".nums").count(), 0, "без вибору чисел немає");
  // Однойменні пункти: вибирає користувач.
  await page.fill("#search", "Миколаїв, Львівська"); await page.press("#search", "Enter");
  await status("Знайдено: \\d+\\. Виберіть потрібне");
  await page.locator("#results button", { hasText: "місто" }).click();
  await page.waitForFunction(() => document.querySelector("#place h2").textContent === "Миколаїв");
  assert.match(await page.textContent("#place"), /місто, .*Львівська область/);
  assert.equal(await rain.locator(".nums").count(), 0);
  // Перейменоване місто і непевний зв'язок.
  await place("Звягель", "Звягель");
  assert.match(await rain.textContent(), /Новоград-Волинський/);
  assert.equal(await rain.locator(".nums").count(), 1);
  await place("Дрогобич", "Дрогобич");
  assert.match(await rain.textContent(), /Дорогобич.*(імовірно, описка).*|непевний/);
  assert.equal(await rain.locator(".nums").count(), 0, "непевний запис чекає на підтвердження");
  await page.fill("#search", "Атлантида"); await page.press("#search", "Enter");
  await status("немає");
  assert.deepEqual([...hosts], ["server.arcgisonline.com"]);
  assert.deepEqual(errors, []);
  await context.close();
});

test("самопливна каналізація: код у відомості показується як текст", async () => {
  const { context, page, errors } = await open("calculators/sewer-hydraulics.html");
  await page.selectOption("#material", "pvc");
  await page.selectOption("#pipeSize", { index: 5 });
  await page.fill("#segmentName", PAYLOAD);
  await page.click("#methodDetails summary");
  await page.fill("#designation", PAYLOAD);
  await page.click("#addSegment");
  assert.equal((await page.locator("#historyBody tr td").nth(1).textContent()), PAYLOAD);
  // Те саме, коли код є в кожному полі збереженого запису.
  await page.evaluate((payload) => {
    for (const key of Object.keys(localStorage)) {
      const list = JSON.parse(localStorage.getItem(key));
      for (const x of list) for (const k of Object.keys(x)) if (k !== "checks") x[k] = payload;
      localStorage.setItem(key, JSON.stringify(list));
    }
  }, PAYLOAD);
  await page.reload();
  assert.ok((await page.textContent("#historyBody")).includes(PAYLOAD));
  await page.waitForTimeout(100);
  assert.equal(await page.locator("#historyBody :is(img,script,svg)").count(), 0);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  await page.click("#historyBody [data-del]");
  assert.equal(await page.locator("#historyBody [data-del]").count(), 0, "запис можна видалити");
  assert.deepEqual(errors, []);
  await context.close();
});

const KEY = "vk-water-pressure-history-v1";
const old = JSON.parse(read("tests/data/water-pressure-old-records.json"));
const load = async (records) => {
  const s = await open("calculators/water-pressure.html");
  const raw = JSON.stringify(records);
  await s.page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, raw]);
  await s.page.reload();
  return { ...s, raw };
};

test("напірний водопровід: старі записи дають той самий текст у звіті, сховище не змінюється", async () => {
  const { context, page, errors, raw } = await load(old.map((x) => x.record));
  assert.equal(await page.locator("#historyBody [data-del]").count(), old.length);
  const missing = await page.evaluate(() => {
    fillReport("full");
    const notes = [...document.querySelectorAll("#printReportRoot .note-page")], lost = [];
    getHistory().forEach((r, i) => {
      const d = r.reportData, box = document.createElement("div"), shown = [...notes[i].querySelectorAll(".status")].map((x) => x.className + "|" + x.textContent);
      box.innerHTML = d.warning + d.info;
      for (const x of box.children) if (x.textContent !== d.velocity?.detail && !shown.includes(x.className + "|" + x.textContent)) lost.push([i, x.textContent]);
      if (!shown.length || !/Гідравлічні параметри|Джерело гідравлічних параметрів/.test(notes[i].textContent)) lost.push([i, "немає приміток або джерел"]);
    });
    return lost;
  });
  assert.deepEqual(missing, []);
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), KEY), raw);
  assert.deepEqual(errors, []);
  await context.close();
});

test("напірний водопровід: новий запис не містить розмітки", async () => {
  const { context, page } = await open("calculators/water-pressure.html");
  await page.fill("#segment", "В1–В2");
  await page.click("#addRecord");
  const saved = await page.evaluate((key) => localStorage.getItem(key), KEY);
  assert.doesNotMatch(saved, /<\/?\w/);
  const data = JSON.parse(saved)[0].reportData;
  assert.ok(data.sources.length && data.infos.length && data.warnings.every((x) => ["warn", "bad"].includes(x.cls) && x.text));
  await context.close();
});

test("напірний водопровід: код у відомості й звітах показується як текст", async () => {
  // Дописує код до кожного рядка запису; назви рядків деталізації псує окремим проходом.
  const spoil = (x, names) => typeof x === "string" ? x + PAYLOAD
    : Array.isArray(x) ? x.map((y, i) => !names && i === 0 && typeof y === "string" && x.length === 2 ? y : spoil(y, names))
      : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, spoil(v, names)])) : x;
  const source = await open("calculators/water-pressure.html");
  await source.page.click("#addRecord");
  const fresh = JSON.parse(await source.page.evaluate((key) => localStorage.getItem(key), KEY));
  await source.context.close();
  const all = [...old.map((x) => x.record), ...fresh];
  const records = [...all.map((x) => spoil(x, false)), ...all.map((x) => spoil(x, true))].map((x, i) => ({ ...x, id: i + 1 }));
  records.push({ ...records.at(-1), id: PAYLOAD, DN: PAYLOAD });
  const { context, page, errors } = await load(records);
  assert.equal(await page.locator("#historyBody [data-del]").count(), records.length);
  for (const mode of ["full", "note", "table"]) {
    const result = await page.evaluate((m) => {
      fillReport(m);
      const box = document.getElementById("printReportRoot");
      return { text: box.textContent, foreign: [...box.querySelectorAll("script,svg,iframe,img:not(.report-logo),[onerror],[onload]")].map((x) => x.outerHTML) };
    }, mode);
    assert.deepEqual(result.foreign, [], mode);
    assert.ok(result.text.includes('onerror="window.hacked=1"'), mode);
  }
  assert.equal(await page.locator("#historyBody :is(img,script,svg)").count(), 0);
  // Назва ділянки в полі, схемі та звіті поточного розрахунку.
  await page.fill("#segment", PAYLOAD);
  assert.equal(await page.evaluate(() => { fillReport("current"); return document.querySelectorAll("#printReportRoot :is(script,svg,img:not(.report-logo))").length; }), 0);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.deepEqual(errors, []);
  await context.close();
});
