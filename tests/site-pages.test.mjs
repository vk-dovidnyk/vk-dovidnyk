// Перевірка сторінок у справжньому браузері: головна, самопливна каналізація і таблиці труб.
// Потрібен Playwright із Chromium. Запуск: node --test tests/site-pages.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = (path) => new URL(`../${path}`, import.meta.url).href;
let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(path, width = 1366) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url(path));
  return { context, page, errors };
}

async function calculatedSewer() {
  const s = await open("calculators/sewer-hydraulics.html");
  await s.page.selectOption("#material", "pvc");
  await s.page.selectOption("#pipeSize", { index: 5 });
  await s.page.click("#calculate");
  assert.ok(await s.page.locator("#metrics .metric").count(), "розрахунок має дати результат");
  assert.ok(await s.page.isEnabled("#addSegment"));
  return s;
}

const changes = {
  "витрата": (p) => p.fill("#flow", "100"),
  "ухил": (p) => p.fill("#slope", "0.01"),
  "матеріал": (p) => p.selectOption("#material", "concrete"),
  "розмір труби": (p) => p.selectOption("#pipeSize", { index: 7 }),
  "клас жорсткості": (p) => p.selectOption("#pipeClass", "SN8"),
  "метод": (p) => p.selectOption("#calcMethod", "manning"),
  "в'язкість": (p) => p.selectOption("#viscosityMode", "water10"),
  "тип мережі": (p) => p.click("#stormTab"),
  "режим": (p) => p.click("#capacityMode"),
};

for (const [name, change] of Object.entries(changes)) {
  test(`самопливна каналізація: зміна «${name}» прибирає старий результат`, async () => {
    const { context, page, errors } = await calculatedSewer();
    await change(page);
    assert.equal(await page.locator("#metrics .metric").count(), 0);
    assert.equal(await page.locator("#checks .status").count(), 0);
    assert.equal(await page.isDisabled("#addSegment"), true);
    assert.match(await page.textContent("#resultIntro"), /дані змінено/i);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test("самопливна каналізація: у відомість потрапляє новий розрахунок і поточна назва", async () => {
  const { context, page, errors } = await calculatedSewer();
  await page.fill("#flow", "40");
  await page.click("#calculate");
  await page.fill("#segmentName", "К1–К2");
  assert.ok(await page.isEnabled("#addSegment"), "назва не має скидати результат");
  await page.click("#addSegment");
  const cells = await page.locator("#historyBody tr").first().locator("td").allTextContents();
  assert.equal(cells[1], "К1–К2");
  assert.match(cells[5], /^40([.,]0+)?$/);
  assert.deepEqual(errors, []);
  await context.close();
});

for (const width of [390, 768, 1366]) {
  test(`таблиці труб уміщуються на ширині ${width}`, async () => {
    const { context, page, errors } = await open("reference/pipe-tables.html", width);
    for (const tab of await page.locator(".ref-tab").all()) {
      await tab.click();
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert.ok(size[0] <= size[1], `${await tab.textContent()}: ${size.join(" > ")}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test("головна: усі посилання ведуть на наявні сторінки", async () => {
  const { context, page, errors } = await open("index.html");
  const links = await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.href));
  assert.ok(links.length > 15);
  for (const link of new Set(links)) {
    const { pathname, hash } = new URL(link);
    assert.ok(existsSync(fileURLToPath("file://" + pathname)), link);
    if (hash && pathname.endsWith("/index.html")) assert.equal(await page.locator(hash).count(), 1, link);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test("про довідник: посилання, пункт меню та ширина екрана", async () => {
  for (const width of [390, 1366]) {
    const { context, page, errors } = await open("about.html", width);
    for (const link of new Set(await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.href)))) {
      const { protocol, pathname, hash } = new URL(link);
      if (protocol !== "file:") { assert.ok(["https://github.com/vk-dovidnyk/vk-dovidnyk/issues", "mailto:info.vk.dovidnyk@gmail.com"].includes(link), link); continue; }
      assert.ok(existsSync(fileURLToPath("file://" + pathname)), link);
      if (hash && pathname.endsWith("/about.html")) assert.equal(await page.locator(hash).count(), 1, link);
    }
    assert.equal(await page.locator("#menu [aria-current=page]").textContent(), "Про довідник");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await context.close();
  }
  for (const from of ["index.html", "calculators/water-pressure.html"]) {
    const { context, page } = await open(from);
    await page.click("#menu >> text=Про довідник");
    assert.match(page.url(), /\/about\.html$/, from);
    await page.click(".crumbs a");
    assert.match(page.url(), /\/index\.html$/);
    await context.close();
  }
});

test("пункт меню «Проєкти» є на сторінках нового вигляду й веде на сторінку проєктів", async () => {
  for (const from of ["index.html", "about.html", "calculators/water-pressure.html"]) {
    const { context, page, errors } = await open(from);
    await page.click("#menu > a");
    assert.match(page.url(), /\/projects\.html$/, from);
    assert.equal(await page.locator("#menu [aria-current=page]").textContent(), "Проєкти");
    for (const link of await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.href))) assert.ok(existsSync(fileURLToPath("file://" + new URL(link).pathname)), link);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test("головна: пошук знаходить потрібний розрахунок", async () => {
  const { context, page, errors } = await open("index.html");
  const shown = () => page.locator("[data-find]:visible").evaluateAll((all) => all.map((a) => a.getAttribute("href")));
  const all = (await shown()).length;
  await page.fill("#find", "втрата напору");
  assert.deepEqual(await shown(), ["calculators/water-pressure.html"]);
  await page.fill("#find", "ДБН В.2.5-74");
  assert.deepEqual(await shown(), ["calculators/water-pressure.html"]);
  await page.fill("#find", "щось інше");
  assert.deepEqual(await shown(), []);
  assert.match(await page.textContent("#found"), /Нічого не знайдено/);
  await page.fill("#find", "");
  assert.equal((await shown()).length, all);
  assert.deepEqual(errors, []);
  await context.close();
});

test("головна: меню на телефоні відкривається й закривається", async () => {
  const { context, page, errors } = await open("index.html", 390);
  assert.ok(await page.isHidden("#menu"));
  await page.click(".menu-toggle");
  assert.ok(await page.isVisible("#menu"));
  await page.keyboard.press("Escape");
  assert.ok(await page.isHidden("#menu"));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await context.close();
});
