// Перевірка сторінок у справжньому браузері: спільне меню, посилання, ширина екрана та кілька контрольних прикладів.
// Потрібен Playwright із Chromium. Запуск: node --test tests/site-pages.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = (path) => (path.startsWith("http://") ? path : new URL(`../${path}`, import.meta.url).href);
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
  await s.page.click("#methodDetails summary");
  await s.page.selectOption("#material", "pvc");
  await s.page.selectOption("#pipeSize", { index: 5 });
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

// Після кожної зміни на екрані має бути розрахунок саме з новими даними, а коли даних бракує, жодного старого числа.
const sewerState = (page) => page.evaluate(() => ["metrics", "restMetrics", "checks", "steps", "intermediate"].map((id) => document.getElementById(id).textContent).join("|"));
for (const [name, change] of Object.entries(changes)) {
  test(`самопливна каналізація: зміна «${name}» одразу оновлює результат`, async () => {
    const { context, page, errors } = await calculatedSewer();
    const before = await sewerState(page);
    await change(page);
    const after = await sewerState(page);
    assert.notEqual(after, before, "на екрані лишився старий результат");
    if (name === "матеріал") {
      assert.equal(await page.locator("#metrics .metric").count(), 0, "розмір нової труби ще не вибрано");
      assert.equal(await page.isDisabled("#addSegment"), true);
    } else {
      // Повторний розрахунок з тими самими полями нічого не змінює.
      await page.dispatchEvent("#slope", "input");
      assert.equal(await sewerState(page), after);
      assert.ok(await page.isEnabled("#addSegment"));
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

for (const [name, field, value] of [["порожня витрата", "#flow", ""], ["нульовий ухил", "#slope", "0"], ["завелика витрата", "#flow", "5000"]]) {
  test(`самопливна каналізація: ${name} прибирає числа`, async () => {
    const { context, page, errors } = await calculatedSewer();
    await page.fill(field, value);
    for (const id of ["#metrics", "#restMetrics", "#checks", "#steps"]) assert.equal(await page.textContent(id), "", id);
    assert.equal(await page.isDisabled("#addSegment"), true);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test("самопливна каналізація: приклад збігається з незалежним розрахунком", async () => {
  const { context, page, errors } = await open("calculators/sewer-hydraulics.html");
  await page.click("#example");
  // Окремий розв’язок формул (10), (14), (15) ДБН В.2.5-75: ПВХ DN/OD 315 SN 8, Q = 25 л/с, i = 0,005.
  const D = 0.315 - 2 * 0.0092, area = (t) => (D * D / 8) * (t - Math.sin(t));
  const speed = (t) => {
    const R = area(t) / (D * t / 2);
    let v = 1;
    for (let k = 0; k < 200; k++) v = -2 * Math.log10(0.006 / (13.68 * R * 100) + 20 / (v * 4 * R / 1.49e-6)) * Math.sqrt(8 * R * 9.80665 * 0.005);
    return v;
  };
  let a = 0.5, b = Math.PI * 1.4;
  for (let k = 0; k < 80; k++) { const t = (a + b) / 2; if (area(t) * speed(t) < 0.025) a = t; else b = t; }
  const show = (x, d) => x.toLocaleString("uk-UA", { maximumFractionDigits: d });
  const text = (await page.locator("#metrics .v").allTextContents()).slice(0, 2);
  assert.deepEqual(text, [show(50 * (1 - Math.cos(a / 2)), 2), show(speed(a), 3)]);
  assert.deepEqual(errors, []);
  await context.close();
});

test("самопливна каналізація: у відомість потрапляє новий розрахунок і поточна назва", async () => {
  const { context, page, errors } = await calculatedSewer();
  await page.fill("#flow", "40");
  await page.fill("#segmentName", "К1–К2");
  assert.ok(await page.isEnabled("#addSegment"), "назва не має скидати результат");
  await page.click("#addSegment");
  const cells = await page.locator("#historyBody tr").first().locator("td").allTextContents();
  assert.equal(cells[1], "К1–К2");
  assert.match(cells[6], /^40([.,]0+)?$/);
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

test("пункт меню «Моя бібліотека» є на сторінках нового вигляду й веде на сторінку бібліотеки", async () => {
  for (const from of ["projects.html", "library.html", "index.html", "about.html", "methodology.html", "calculators/water-pressure.html", "calculators/sewer-hydraulics.html", "calculators/water-consumption-dbn-64.html", "calculators/roof-runoff.html", "calculators/pe-pipe-bending.html", "calculators/surface-drainage.html", "reference/pipe-tables.html", "reference/normative.html"]) {
    const { context, page, errors } = await open(from);
    await page.click("#menu >> text=Моя бібліотека");
    assert.match(page.url(), /\/library\.html$/, from);
    assert.equal(await page.locator("#menu [aria-current=page]").textContent(), "Моя бібліотека");
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test("пункт меню «Проєкти» є на сторінках нового вигляду й веде на сторінку проєктів", async () => {
  for (const from of ["index.html", "about.html", "methodology.html", "calculators/water-pressure.html", "calculators/sewer-hydraulics.html", "calculators/water-consumption-dbn-64.html", "calculators/roof-runoff.html", "calculators/pe-pipe-bending.html", "calculators/surface-drainage.html", "reference/pipe-tables.html", "reference/normative.html"]) {
    const { context, page, errors } = await open(from);
    await page.click("#menu >> text=Проєкти");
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

const pages = {
  "calculators/sewer-hydraulics.html": "Самопливна каналізація",
  "calculators/water-consumption-dbn-64.html": "Водоспоживання",
  "calculators/roof-runoff.html": "Дощовий стік з покрівлі",
  "calculators/pe-pipe-bending.html": "Радіус вигину ПЕ-труб",
  "calculators/surface-drainage.html": "Рельєф і поверхневий стік",
  "reference/pipe-tables.html": "Гідравлічні таблиці",
  "reference/normative.html": "Нормативна база",
  "map.html": "Карта кліматичних даних",
  "methodology.html": "Методика карти",
};
for (const [path, name] of Object.entries(pages)) test(`${path}: меню, посилання та ширина екрана`, async () => {
  for (const width of [390, 1366]) {
    const { context, page, errors } = await open(path, width);
    assert.equal(await page.locator("h1").count(), 1);
    assert.equal(await page.locator("#menu [aria-current=page]").textContent(), name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `ширина ${width}`);
    for (const link of new Set(await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.href)))) {
      const { protocol, pathname } = new URL(link);
      if (protocol === "file:") assert.ok(existsSync(fileURLToPath("file://" + pathname)), link);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test("радіус вигину: приклад, порахований вручну за формулою (26)", async () => {
  const { context, page, errors } = await open("calculators/pe-pipe-bending.html");
  const radius = async () => (await page.textContent("#metrics")).replace(/\s/g, "");
  await page.click("#example");
  assert.match(await radius(), /2475мм/); // 900 · 110 / (2 · 20)
  await page.selectOption("#materialPreset", "pe80");
  await page.fill("#diameter", "225");
  assert.match(await radius(), /6000мм/); // 800 · 225 / (2 · 15)
  assert.deepEqual(errors, []);
  await context.close();
});

test("водоспоживання: середньодобові витрати прикладу за нормами А.1 і А.2", async () => {
  // Таблиці норм сторінка завантажує з бібліотеки, тому потрібен справжній сервер, а не відкритий файл.
  const types = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", svg: "image/svg+xml" };
  const server = createServer((req, res) => {
    const file = new URL(`..${new URL(req.url, "http://x").pathname}`, import.meta.url);
    if (!existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": types[file.pathname.split(".").pop()] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const { context, page, errors } = await open(`http://127.0.0.1:${server.address().port}/calculators/water-consumption-dbn-64.html`);
  await page.waitForFunction(() => !document.getElementById("add").disabled);
  await page.click("#example");
  // Зведена таблиця: одиниця, норми, потім середня добова в стовпцях 13–15.
  const rows = await page.locator("#summary tbody tr").evaluateAll((all) => all.map((x) => [...x.cells].map((y) => y.innerText.trim())));
  assert.deepEqual([rows[0][3], ...rows[0].slice(12, 15)], ["мешканець", "28,5", "11,5", "17"]); // 100 · 285 / 1000, гаряча 100 · 115 / 1000
  assert.deepEqual([rows[1][3], ...rows[1].slice(12, 15)], ["дитина", "2", "1", "1"]); // 50 · 40 / 1000, гаряча 50 · 20 / 1000
  assert.deepEqual(errors, []);
  await context.close();
  server.close();
});

test("самопливна каналізація: неоднозначне лишається ручною перевіркою, розташування мережі враховується", async () => {
  const { context, page, errors } = await open("calculators/sewer-hydraulics.html");
  const checks = () => page.textContent("#checks");
  await page.click("#example"); // DN/OD 315, ID 296,6
  assert.match(await checks(), /296,6 мм не потрапляє в жоден рядок таблиці 6/);
  assert.match(await page.textContent("#resultIntro"), /перевірити вручну/);
  await page.selectOption("#pipeSize", { label: "DN/OD 200" });
  await page.fill("#flow", "5");
  assert.match(await checks(), /вкажіть розташування мережі/);
  await page.click("#siteDetails summary");
  await page.selectOption("#site", "block");
  assert.match(await checks(), /найменший за п\. 8\.3\.1 150 мм/);
  assert.match(await page.textContent("#siteNow"), /Внутрішньоквартальна/);
  await page.selectOption("#site", "street");
  assert.match(await checks(), /менший за 200 мм за п\. 8\.3\.1, а позначення труби \(200 мм\) ні/);
  await page.click("#stormTab"); // «Вулична» є в обох мережах, але вимога інша
  assert.match(await checks(), /200 мм менший за найменший 250 мм/);
  await page.selectOption("#site", "inlet");
  await page.click("#domesticTab"); // приєднання дощоприймача в побутовій мережі немає
  assert.equal(await page.inputValue("#site"), "");
  await page.click("#methodDetails summary");
  await page.selectOption("#calcMethod", "manning");
  assert.match(await checks(), /за Маннінгом\. Це довідковий метод, у ДБН В\.2\.5-75 його немає/);
  assert.deepEqual(errors, []);
  await context.close();
});

test("самопливна каналізація: застереження п. 8.3.1 щодо труб менших за 250 мм однакове на комп'ютері й телефоні", async () => {
  // Дослівно за п. 8.3.1 ДБН В.2.5-75:2013: ризик закупорки є застереженням, а не причиною дозволу.
  const note = "Застосування на самопливній каналізації труб діаметром менше ніж 250 мм може призводити до збільшення аварійної закупорки мереж та до необхідності їх промивання. За необхідності допускається приймати найменші діаметри, зазначені в п. 8.3.1 для відповідних типів мереж.";
  for (const width of [1366, 390]) {
    const { context, page, errors } = await open("calculators/sewer-hydraulics.html", width);
    await page.click("#example");
    await page.selectOption("#pipeSize", { label: "DN/OD 200" });
    await page.fill("#flow", "5");
    await page.click("#siteDetails summary");
    await page.selectOption("#site", "block");
    const check = page.locator("#checks .status", { hasText: note });
    assert.equal(await check.count(), 1, `ширина ${width}`);
    assert.ok(await check.isVisible());
    assert.ok(await check.evaluate((e) => e.scrollWidth <= e.clientWidth), `текст обрізано, ширина ${width}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.selectOption("#pipeSize", { label: "DN/OD 315" }); // 296,6 мм: застереження не потрібне
    assert.doesNotMatch(await page.textContent("#checks"), /менше ніж 250 мм/);
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.doesNotMatch(readFileSync(new URL("../calculators/sewer-hydraulics.html", import.meta.url), "utf8"), /засмічу/);
});
