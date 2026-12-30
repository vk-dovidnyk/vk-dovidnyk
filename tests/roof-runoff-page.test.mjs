// Дощовий стік з покрівлі в браузері: вибір міста, зони, помилки, збереження, графік і звіт.
// Числа беруться з calculators/data/roof-runoff/calculation-tests.csv (окрема програма) або пораховані вручну в коментарі.
// Сторінка читає таблицю А.1 через fetch, тому тест піднімає маленький локальний сервер. Запуск: node --test tests/roof-runoff-page.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("../", import.meta.url), KEY = "vk-roof-runoff-v1", RAIN = "data/library/normative/dbn-v2-5-75-tables-a1-a9-rainfall.csv";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, server, base;

before(async () => {
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname, body = await readFile(new URL("." + path, root));
      res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open({ width = 1366, context, saved, route } = {}) {
  const own = context ?? await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 600 });
  const page = await own.newPage(), errors = [], requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !route) errors.push(m.text()); });
  page.on("request", (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) requests.push(r.url()); });
  page.on("dialog", (d) => d.accept());
  if (saved !== undefined) await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem("once")) { sessionStorage.setItem("once", "1"); localStorage.setItem(k, v); } }, [KEY, saved]);
  await page.addInitScript(() => { window.print = () => { window.printed = (window.printed ?? 0) + 1; }; });
  if (route) await page.route("**/*.csv", route);
  const table = page.waitForResponse((r) => r.url().endsWith(RAIN)).catch(() => null);
  await page.goto(base + "calculators/roof-runoff.html");
  if (!route) await (await table).finished();
  await page.waitForTimeout(50);
  return { page, errors, requests, context: own };
}
const flat = async (page, selector) => (await page.locator(selector).innerText()).replace(/[\s\u00a0\u202f]+/g, " ").trim();
const metrics = async (page) => (await page.locator("#metrics .v").allInnerTexts()).map((x) => x.replace(/[\u00a0\u202f]/g, " "));
async function pickCity(page, text, item = 0) { await page.fill("#city", text); await page.locator("#cityList [role=option]").nth(item).click(); }
async function zone(page, { area = "17600", walls = null, length = "20", slope = "2", risk = "flat" } = {}) {
  await page.fill("#roofArea", area);
  await page.click(walls ? "#wallsYes" : "#wallsNo");
  if (walls) await page.fill("#wallArea", walls);
  await page.fill("#length", length); await page.fill("#slope", slope); await page.selectOption("#risk", risk);
}

test("місто з таблиці А.1, приклад з Excel за n₃: B = 18,857, K = 2,83, Q = 518 л/с", async () => {
  const { page, errors, requests } = await open();
  assert.match(await flat(page, "#resultIntro"), /вкажіть: населений пункт, площу покрівлі, довжину стоку, ухил, чи є стіни над покрівлею, умови покрівлі/);
  assert.equal(await page.locator("#metrics .metric").count(), 0);
  await page.fill("#city", "київ");
  assert.match(await flat(page, "#cityList"), /^Київ Північні області · q₂₀ = 104 · n₃ = 0,69/);
  await pickCity(page, "київ");
  assert.equal(await flat(page, "#rainNow"), "Північні області q₂₀ = 104 л/(с·га) n₃ = 0,69");
  await page.click("#rainDetails summary");
  assert.match(await flat(page, "#rainAll"), /n₁, для P ≥ 3,5 0,71 n₂, для 3,5 > P ≥ 1,4 0,73 n₃, для 1,4 > P ≥ 0,7 0,69 n₄, для P < 0,7 0,61 γ 1,82 mᵣ 143/);
  await zone(page, { area: "17 600" });
  assert.deepEqual(await metrics(page), ["518", "17 600", "18,86", "2,83", "0,02943"]);
  assert.match(await flat(page, "#steps"), /100·20²\/\(2·1041,5\)/);
  assert.match(await flat(page, "#checks"), /довжина стоку й ухил на витрату не впливають/);
  assert.equal(await page.locator("#miniGraph .point").count(), 1);
  assert.deepEqual([errors, requests], [[], []]);
  await page.context().close();
});

test("список міст: лише записи з q₂₀ і n₁–n₄, пошук за сучасною назвою й без збігів, клавіатура", async () => {
  const { page, errors } = await open();
  await page.click("#city");
  assert.equal(await page.locator("#cityList [role=option]").count(), 178);
  assert.doesNotMatch(await page.textContent("#cityList"), /Таблиця А\.9/);
  await page.fill("#city", "звягель");
  assert.match(await flat(page, "#cityList"), /^Новоград-Волинський \(Звягель\)/);
  await page.fill("#city", "тарханкут"); // два записи одного району відрізняє q₂₀
  assert.match(await flat(page, "#cityList"), /q₂₀ = 73,7[\s\S]*q₂₀ = 80,7/);
  await page.fill("#city", "Атлантида");
  assert.match(await flat(page, "#cityList"), /такого пункту немає/);
  await page.keyboard.press("Escape");
  await page.fill("#city", "ужг");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  assert.equal(await page.inputValue("#city"), "Ужгород");
  await page.fill("#city", "Лу"); // недописана назва не змінює вибраного
  await page.click("h1");
  assert.equal(await page.inputValue("#city"), "Ужгород");
  assert.match(await flat(page, "#rainNow"), /94,2/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("стіни: без відповіді розрахунку немає, 1000 + 0,30·200 = 1060 м²", async () => {
  const { page, errors } = await open();
  await pickCity(page, "Київ");
  await page.fill("#roofArea", "1000"); await page.fill("#length", "12"); await page.fill("#slope", "2,5"); await page.selectOption("#risk", "flat");
  assert.match(await flat(page, "#resultIntro"), /вкажіть: чи є стіни над покрівлею\.$/);
  await page.click("#wallsYes");
  assert.match(await flat(page, "#resultIntro"), /вкажіть: площу стін/);
  await page.fill("#wallArea", "200");
  assert.deepEqual((await metrics(page)).slice(0, 2), ["31,2", "1 060"]);
  for (const [risk, Q] of [["glass", "46,8"], ["inflow", "62,4"], ["special", "93,59"]]) { await page.selectOption("#risk", risk); assert.equal((await metrics(page))[0], Q); }
  await page.click("#wallsNo"); // площа стін, введена раніше, не враховується
  assert.equal((await metrics(page))[1], "1 000");
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("помилкові дані прибирають числа й пояснюють помилку", async () => {
  const { page, errors } = await open();
  await pickCity(page, "Київ"); await zone(page);
  for (const [id, values] of [["roofArea", ["0", "-5", "багато", "1e3", "1.234,5"]], ["length", ["0", "-1"]], ["slope", ["0", "-2", "2%"]]]) {
    const good = await page.inputValue(`#${id}`);
    for (const value of values) {
      await page.fill(`#${id}`, value);
      assert.equal(await page.locator("#metrics .metric").count(), 0, `${id} = ${value}`);
      assert.equal(await page.getAttribute(`#${id}`, "aria-invalid"), "true");
      assert.match(await flat(page, `#${id}Error`), /більшим за нуль/);
    }
    await page.fill(`#${id}`, good);
    assert.equal(await page.locator(`#${id}Error`).count(), 0);
  }
  await page.fill("#length", "");
  assert.match(await flat(page, "#resultIntro"), /вкажіть: довжину стоку/);
  assert.doesNotMatch(await page.innerText("body"), /NaN|Infinity|undefined|null/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("поза межами графіка витрати немає, причина названа", async () => {
  const { page, errors } = await open();
  await pickCity(page, "Ай-Петрі"); await zone(page); // n₃ = 0,65
  assert.deepEqual(await metrics(page), ["не визначено", "17 600", "12,89", "не визначено"]);
  assert.match(await flat(page, "#checks"), /K не визначено, тому витрату не пораховано\. n = 0,65 менше за 0,66/);
  await pickCity(page, "Ялта"); // n₃ = 0,66, B = 100·400/(2·90^1,5) = 23,42 < 25,7
  assert.match(await flat(page, "#checks"), /між 2,6 і 2,7/);
  await page.fill("#length", "40"); // B = 93,70 між 83,8 (K = 2,2) і 116,6 (K = 2,1): 2,2 − 0,1·9,9/32,8 = 2,17
  assert.equal((await metrics(page))[3], "2,17");
  await pickCity(page, "Київ"); await page.fill("#length", "400");
  assert.match(await flat(page, "#checks"), /більше за 4500/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("ручне введення позначено як ручне й не змішується з таблицею", async () => {
  const { page, errors } = await open();
  await pickCity(page, "Київ"); await zone(page);
  await page.click("#rainMode");
  assert.equal(await page.locator("#metrics .metric").count(), 0, "значення таблиці не лишаються");
  await page.fill("#manualQ20", "104"); await page.fill("#manualN", "0,71");
  assert.match(await flat(page, "#rainNow"), /Ручне введення, не дані таблиці А\.1/);
  assert.equal((await metrics(page))[3], "2,96");
  assert.match(await flat(page, "#checks"), /введено вручну/);
  await page.fill("#manualN", "abc");
  assert.match(await flat(page, "#manualNError"), /n₃ має бути числом/);
  await page.click("#rainMode");
  assert.equal((await metrics(page))[0], "518");
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("зони: сума, копія, видалення, незаповнена зона, однакові дані", async () => {
  const { page, errors } = await open();
  await page.click("#example");
  // 1200·2,79·104/10000 = 34,8192; (180 + 0,3·96)·2,83·104/10000 = 6,1454
  assert.equal((await metrics(page))[0], "40,96");
  assert.match(await flat(page, "#zonesFoot"), /^Уся покрівля 1 408,8 40,96$/);
  await page.locator("[data-copy]").first().click();
  assert.equal(await page.inputValue("#zoneName"), "Основна покрівля, копія");
  assert.equal((await metrics(page))[0], "75,78");
  assert.match(await flat(page, "#checks"), /однакові площі, довжину й ухил/);
  await page.fill("#roofArea", "300");
  assert.doesNotMatch(await flat(page, "#checks"), /однакові площі/);
  await page.click("#addZone");
  assert.equal(await page.inputValue("#roofArea"), "", "нова зона порожня");
  assert.equal(await page.locator("#wallsNo[aria-pressed=true], #wallsYes[aria-pressed=true]").count(), 0);
  assert.match(await flat(page, "#metrics"), /Сума лише за 3 з 4 зон/);
  await page.click("#printFull");
  assert.match(await flat(page, "#state"), /зона «Зона 1» не заповнена/);
  assert.equal(await page.evaluate(() => window.printed ?? 0), 0);
  await page.locator("[data-remove]").nth(3).click();
  await page.locator("[data-remove]").nth(2).click();
  assert.equal((await metrics(page))[0], "40,96");
  assert.ok(await page.isHidden("#state"));
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("воронки: без паспорта «не перевірено», з паспортом порівняння", async () => {
  const { page, errors } = await open();
  await pickCity(page, "Київ"); await zone(page, { area: "500" }); // Q = 500·0,029432 = 14,716
  await page.click("#inletDetails summary");
  await page.fill("#inletCount", "2");
  assert.match(await flat(page, "#checks"), /Воронки не перевірено: потрібні паспортні дані\. На одну припадає 7,36 л\/с/);
  await page.fill("#inletCapacity", "7,5");
  assert.match(await flat(page, "#checks"), /Порівняно лише розрахункове навантаження з уведеною паспортною продуктивністю за умови рівномірного розподілу витрати: на одну воронку 7,36 л\/с, за паспортом до 7,5 л\/с\. Фактичного розподілу не перевірено/);
  assert.equal(await page.locator("#checks .ok").evaluate((x) => getComputedStyle(x, "::before").content), '"Паспортна продуктивність за прийнятим розподілом — достатня."');
  await page.fill("#inletCapacity", "5");
  assert.match(await flat(page, "#checks"), /Потрібно щонайменше 3\./);
  assert.match(await flat(page, "#zonesBody"), /Воронок недостатньо/);
  await page.fill("#inletCount", "1,5");
  assert.match(await flat(page, "#inletCountError"), /цілим числом/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("збереження: після оновлення все на місці, а змінена таблиця А.1 збереженого не змінює", async () => {
  const { page, errors, context } = await open();
  await page.click("#example"); await page.locator("details.more", { hasText: "Для звіту" }).locator("summary").click(); await page.fill("#objectName", "Склад");
  const before = [await metrics(page), await flat(page, "#zonesBody")];
  await page.route("**/*.csv", async (route) => { const r = await route.fetch(); await route.fulfill({ body: (await r.text()).replace("1.82,104,143,0.71,0.73,0.69", "1.82,150,143,0.71,0.73,0.75") }); });
  await page.reload();
  await page.waitForTimeout(100);
  assert.deepEqual([await metrics(page), await flat(page, "#zonesBody")], before);
  await page.fill("#city", "Київ");
  assert.match(await flat(page, "#cityList"), /q₂₀ = 150/, "нове значення видно лише в списку");
  await page.keyboard.press("Escape");
  assert.match(await flat(page, "#rainNow"), /104/);
  assert.deepEqual(errors, []);
  await context.close();
});

test("дві вкладки: друга не затирає змін першої", async () => {
  const a = await open();
  await a.page.click("#example");
  const b = await open({ context: a.context });
  assert.equal((await metrics(b.page))[0], "40,96");
  await b.page.fill("#roofArea", "2400");
  await a.page.fill("#roofArea", "9999");
  assert.match(await flat(a.page, "#state"), /змінено в іншій вкладці/);
  assert.match(await a.page.evaluate((k) => localStorage.getItem(k), KEY), /"roofArea":"2400"/);
  await a.page.reload();
  assert.equal(await a.page.inputValue("#roofArea"), "2400");
  assert.deepEqual([a.errors, b.errors], [[], []]);
  await a.context.close();
});

test("пошкоджені дані не губляться, недоступна таблиця А.1 має пояснення", async () => {
  const { page, errors } = await open({ saved: '{"zones":' });
  assert.match(await flat(page, "#state"), /не вдалося прочитати/);
  assert.equal(await page.evaluate((k) => Object.keys(localStorage).filter((x) => x.startsWith(`${k}-damaged`)).map((x) => localStorage.getItem(x))[0], KEY), '{"zones":');
  assert.deepEqual(errors, []);
  await page.context().close();
  const off = await open({ route: (r) => r.abort() });
  await off.page.waitForSelector("#cityError:not([hidden])");
  assert.match(await flat(off.page, "#cityError"), /введіть значення вручну/);
  await off.page.click("#rainMode");
  await off.page.fill("#manualQ20", "104"); await off.page.fill("#manualN", "0.69"); await zone(off.page);
  assert.equal((await metrics(off.page))[0], "518");
  assert.deepEqual(off.errors, []);
  await off.page.context().close();
});

for (const width of [1366, 390]) test(`графік на ширині ${width}: точка зони, дослідження курсором, полями й клавішами`, async () => {
  const { page, errors } = await open({ width });
  await page.click("#example"); await page.click("#tabNorm");
  assert.ok(await page.isHidden("#paneCalc"));
  assert.match(await flat(page, "#exploreK"), /^K = 2,79, між ізолініями K = 2,8 .* і K = 2,7/);
  assert.equal(await page.locator("#fullGraph .point").count(), 1);
  assert.equal(await page.locator("#fullGraph .line.near").count(), 2);
  await page.fill("#exploreN", "0,75"); await page.fill("#exploreB", "671,1"); // вузол ізолінії 1,8
  assert.match(await flat(page, "#exploreK"), /^K = 1,80/);
  assert.equal(await page.locator("#fullGraph .cross circle").count(), 1);
  await page.fill("#exploreB", "5000");
  assert.match(await flat(page, "#exploreK"), /Поза межами графіка: K не визначено/);
  await page.locator("#fullGraph").evaluate((x) => x.scrollIntoView({ block: "center" }));
  const box = await page.locator("#fullGraph .frame").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * (1 - 251 / 1075)); // середина: n = 0,71, B = 100
  assert.ok(Math.abs(Number((await page.inputValue("#exploreN")).replace(",", ".")) - 0.71) < 0.001);
  assert.ok(Math.abs(Number((await page.inputValue("#exploreB")).replace(",", ".")) - 100) < 3);
  const n = await page.inputValue("#exploreN");
  await page.focus("#fullGraph"); await page.keyboard.press("ArrowRight");
  assert.notEqual(await page.inputValue("#exploreN"), n);
  await page.click("#toPoint");
  assert.match(await flat(page, "#exploreK"), /^K = 2,79/);
  await page.uncheck("#labels");
  assert.equal(await page.locator("#fullGraph .k").count(), 0);
  await page.focus("#tabNorm"); await page.keyboard.press("ArrowLeft");
  assert.ok(await page.isVisible("#paneCalc"));
  assert.equal((await metrics(page))[0], "40,96", "дослідження графіка розрахунку не змінює");
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("ширина екрана: сторінка не ширша за вікно в обох вкладках", async () => {
  for (const width of [390, 768, 1366]) {
    const { page, errors } = await open({ width });
    await page.click("#example");
    for (const tab of ["#tabCalc", "#tabNorm"]) {
      await page.click(tab);
      for (const d of await page.locator("details:visible").all()) await d.evaluate((x) => { if (!x.classList.contains("mark-more") && x.id !== "contextBox") x.open = true; });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tab}, ${width}`);
    }
    assert.deepEqual(errors, []);
    await page.context().close();
  }
});

test("звіт: три види, усі дані, джерела, орієнтація сторінок, код у назвах", async () => {
  const { page, errors } = await open();
  await page.click("#example");
  await page.fill("#zoneName", '<img src=x onerror="window.hacked=1">');
  await page.locator("[data-zone]").nth(1).click();
  await page.click("#inletDetails summary");
  await page.fill("#inletCount", "2"); await page.fill("#inletCapacity", "2");
  await page.emulateMedia({ media: "print" });
  const report = async (id) => { await page.evaluate((x) => document.getElementById(x).click(), id); await page.waitForFunction(() => window.printed); const text = await flat(page, "#printReportRoot"); const pages = await page.locator("#printReportRoot .page").evaluateAll((all) => all.map((x) => x.classList.contains("landscape"))); const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1"); await page.evaluate(() => { window.printed = 0; dispatchEvent(new Event("afterprint")); }); return { text, pages, boxes: [...pdf.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((m) => +m[1] > +m[2]) }; };
  const table = await report("printTable"), note = await report("printNote"), full = await report("printFull");
  assert.deepEqual([table.pages, note.pages, full.pages], [[true], [false], [true, false]]);
  assert.ok(table.boxes.length && table.boxes.every(Boolean), "таблиця альбомна");
  assert.ok(note.boxes.length && !note.boxes.some(Boolean), "записка книжкова");
  assert.ok(full.boxes.some(Boolean) && full.boxes.some((x) => !x), "у повному звіті є обидві орієнтації");
  for (const part of [table, full]) { assert.match(part.text, /1 408,8 40,96/); assert.match(part.text, /Розрахунок не перевіряє: геометрію водозбірної площі та фактичні напрямки стоку; розташування й фактичне навантаження кожної воронки; гідравліку жолобів; пропускну здатність стояків і відвідних трубопроводів; роботу водостоку при засміченні; аварійне водовідведення як повноцінну систему/); }
  for (const part of [note, full]) {
    for (const text of [/Київ, Північні області\. Таблиця А\.1/, /n₁ = 0,71, n₂ = 0,73, n₃ = 0,69, n₄ = 0,61/, /P = 1 рік потрапляє в межі 1,4 > P ≥ 0,7/, /DBN75-RAIN, звірено з нормою 28\.12\.2026/, /180 \+ 0,30·96 = 208,8 м²/, /2,83·104\/10 000 = 0,029432/, /1·208,8·0,029432 = 6,15 л\/с/,
      /34,82 \+ 6,15 = 40,96 л\/с/, /Продуктивність воронки за паспортом 2 л\/с/, /Потрібно щонайменше 4/, /3874234926928758701/, /3871703014750291581/, /Для 1 з 2 зон пропускну здатність воронок не перевірено/, /пропускну здатність стояків і відвідних трубопроводів; роботу водостоку при засміченні[\s\S]*не підтверджує працездатності всієї системи/,
      /не менше двох воронок/, /аварійні водоскиди/, /а не перевірка всієї системи внутрішнього водостоку/]) assert.match(part.text, text);
    assert.doesNotMatch(part.text, /відповідає нормам|NaN|undefined/);
  }
  await page.emulateMedia({ media: "screen" });
  await page.fill("#inletCapacity", "4");
  await page.emulateMedia({ media: "print" });
  const enough = (await report("printNote")).text;
  assert.match(enough, /Паспортна продуктивність за прийнятим розподілом — достатня\. Порівняно лише розрахункове навантаження/);
  assert.doesNotMatch(enough, /Виконано\./);
  assert.ok(note.text.includes('<img src=x onerror="window.hacked=1">'));
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await page.innerHTML("#printReportRoot"), "");
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("дата звірки таблиці дощів у звіті така сама, як у каталозі бібліотеки", async () => {
  const html = await readFile(new URL("calculators/roof-runoff.html", root), "utf8"), catalog = await readFile(new URL("data/library/catalog.csv", root), "utf8");
  assert.match(html, /RAIN_SET = VKPlaces\.DATASETS\.rain;/);
  const verified = (await readFile(new URL("assets/places.js", root), "utf8")).match(/id: "DBN75-RAIN", verified: "([\d-]+)"/)[1];
  assert.match(catalog.split("\n").find((x) => x.startsWith("DBN75-RAIN,")), new RegExp(`,partially_verified,${verified},`));
  const version = html.match(/id="calcVersion">([\d.]+)</)[1];
  assert.match(await readFile(new URL("calculators/data/roof-runoff/README.txt", root), "utf8"), new RegExp(`^Версія ${version}, методика 1\\.0`, "m"));
});
