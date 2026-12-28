// Водоспоживання в браузері: застереження на межах таблиць А.5–А.9 і незмінність чисел.
// Сторінка завантажує таблиці через fetch, тому тест піднімає маленький локальний сервер.
// Запуск: node --test tests/water-consumption.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("../", import.meta.url);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, server, base;

before(async () => {
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const body = await readFile(new URL("." + path, root));
      res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "calculators/water-consumption-dbn-64.html");
  await page.waitForFunction(() => document.querySelector("#a5Doubts table"));
  // Рахує один споживач заново: код, кількість, тривалість, кліматичний район.
  const add = async (code, quantity, hours = "", climate = "2") => {
    await page.click("#clear");
    await page.selectOption("#climate", climate);
    await page.selectOption("#consumer", String(code));
    await page.fill("#qty", String(quantity));
    await page.fill("#duration", String(hours));
    await page.click("#add");
    return { notes: await page.evaluate(() => document.getElementById("edgeNote").textContent + " " + document.getElementById("tableNotes").textContent), method: await page.textContent("#peakRows td:nth-child(2)"), hour: await page.textContent("#peakTotalM3h"), second: await page.textContent("#peakTotalLs") };
  };
  return { page, errors, add };
}

test("таблиця А.5: менше 4 і понад 80 л/год видно, рівно 4 і 80 без застереження", async () => {
  const { page, errors, add } = await open();
  const marked = () => page.locator(".flows .edge").evaluateAll((all) => all.map((x) => x.id));
  let r = await add(26, 100, 5); // 20 л / 5 год = 4 рівно; гаряча 8 / 5 = 1,6
  assert.match(r.notes, /менша за 4 л\/год/);
  assert.doesNotMatch(r.notes, /загальна 4 л\/год/);
  assert.match(r.notes, /гаряча 1,6 л\/год/);
  assert.match(r.method, /крайній стовпець/);
  assert.match(await page.textContent("#edgeNote strong"), /нормою не підтверджено/);
  assert.deepEqual(await marked(), ["peakHotLs", "peakColdLs", "peakHotM3h", "peakColdM3h", "minHotM3h", "minColdM3h"]); // загальна рівно 4
  await page.selectOption("#sumMethod", "ordinary");
  r = await add(48, 10); // 360 / 3 = 120; гаряча 240 / 3 = 80 рівно
  assert.match(r.notes, /більша за 80 л\/год.*загальна 120 л\/год/);
  assert.deepEqual(await marked(), ["peakTotalLs", "peakTotalM3h", "minTotalM3h"]);
  assert.doesNotMatch(r.notes, /гаряча/);
  assert.match(await page.textContent("#quick"), /Поза межами А\.5/);
  r = await add(48, 10, 6); // 60, 40 і 20 л/год: усе в межах таблиці
  assert.doesNotMatch(r.notes, /менша за 4|більша за 80/);
  assert.equal(r.method, "А.5");
  assert.deepEqual(await marked(), []);
  assert.equal(await page.textContent("#edgeNote"), "");
  await page.selectOption("#sumMethod", "dbn");
  await add(48, 10);
  assert.match(await page.textContent("#edgeNote"), /Уся група разом, загальна 120 л\/год/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("житло: таблиці ДБН, інтерпольовані набори й норми до 150 л/добу підписано по-різному", async () => {
  const { page, add } = await open();
  // [код, район, норма, підпис]
  for (const [code, climate, norm, method] of [[3, "1", 150, "А.6"], [3, "2", 170, "інтерполяція А.6–А.7 (170 л/добу)"], [4, "1", 210, "А.7"], [4, "2", 235, "інтерполяція А.7–А.8 (235 л/добу)"],
    [5, "1", 230, "інтерполяція А.7–А.8 (230 л/добу)"], [5, "2", 260, "інтерполяція А.8–А.9 (260 л/добу)"], [6, "1", 250, "А.8"], [6, "2", 285, "А.9"], [1, "2", 110, "А.6 (150 л/добу)"]]) {
    const r = await add(code, 100, "", climate);
    assert.equal(r.method, method, `норма ${norm}`);
    assert.equal(/Проміжний набір, а не таблиця ДБН/.test(r.notes), method.startsWith("і"), `норма ${norm}`);
    assert.equal(/Норма менша за 150/.test(r.notes), norm < 150, `норма ${norm}`);
  }
  await page.close();
});

test("А.8 для одного мешканця: надруковане 9,35 із застереженням", async () => {
  const { page, add } = await open();
  let r = await add(6, 1, "", "1");
  assert.equal(r.hour, "9,35");
  assert.match(r.notes, /надруковано 9,35/);
  r = await add(6, 4, "", "1");
  assert.equal(r.hour, "0,37"); // друкована таблиця А.8, U = 4
  assert.doesNotMatch(r.notes, /9,35/);
  await page.close();
});

test("клітинки А.5, що потребують уточнення, позначено", async () => {
  const { page, add } = await open();
  let r = await add(20, 5000, 1); // 60 л/год, N = 5000
  assert.equal(r.hour, "393");
  assert.match(r.notes, /у калькуляторі 393, у ДБН надруковано 395, розбіжність джерел не вирішено/);
  r = await add(22, 100, 1); // 40 л/год, N = 100
  assert.equal(r.second, "3,34");
  assert.match(r.notes, /число 3,34 менше за сусіднє 3,37/);
  assert.equal(await page.locator("#a5Doubts tbody tr").count(), 8);
  await page.close();
});

test("T = 24 год для житла позначено як припущення, його можна змінити", async () => {
  const { page, add } = await open();
  const t = () => page.textContent("#rows td:nth-child(11)");
  let r = await add(6, 100);
  assert.match(r.notes, /T = 24 год для житла є припущенням/);
  assert.equal(await t(), "24*");
  r = await add(6, 100, 20);
  assert.doesNotMatch(r.notes, /припущенням/);
  assert.equal(await t(), "20");
  await page.close();
});
