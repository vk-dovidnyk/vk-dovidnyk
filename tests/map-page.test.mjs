// Карта кліматичних даних (map.html): шари, картка місця, рішення інженера, адреса, вибір для проєкту, ширина екрана.
// Потрібен Playwright. Запуск: node --test tests/map-page.test.mjs
// Повний шлях «Проєкти» — карта — «Проєкти» перевіряє tests/projects-page.test.mjs, пошук і сторонні адреси — tests/site-safety.test.mjs.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url), ORIGIN = "https://map.test";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, context, errors, hosts, broken;

before(async () => { browser = await engine.launch(); });
after(async () => { await browser?.close(); });
beforeEach(async () => {
  errors = []; hosts = new Set(); broken = null;
  context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA" });
  context.setDefaultTimeout(10000);
  await context.route("**/*", (route) => {
    const { origin, hostname, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) { hosts.add(hostname); return route.abort(); }
    if (broken?.test(pathname)) return route.fulfill({ status: 500, body: "" });
    try { return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(new URL("." + pathname, root)) }); } catch { return route.fulfill({ status: 404, body: "" }); }
  });
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual([...hosts].filter((x) => x !== "server.arcgisonline.com"), []);
});

async function open(hash = "") {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(ORIGIN + "/map.html" + hash);
  await page.waitForSelector("#legend li");
  return page;
}
const shown = (page, name) => page.waitForFunction((x) => document.querySelector("#place:not([hidden]) h2")?.textContent === x, name);
async function find(page, query, name) { await page.fill("#search", query); await page.press("#search", "Enter"); await shown(page, name); }
const trait = (page, id) => page.locator(`[data-trait="${id}"]`);
const legend = (page) => page.locator("#legend").innerText();

test("шари: райони окремо, C_clim окремо, межа підписана як схематична", async () => {
  const page = await open();
  for (const x of ["I Північно-західний", "II Південно-східний", "IIIА", "IIIБ", "IV Південний берег Криму", "V Кримські гори", "20 км від межі: вибирає інженер"]) assert.ok((await legend(page)).includes(x), x);
  assert.deepEqual((await page.locator(".zone-name").allTextContents()).sort(), ["I", "II", "IIIА", "IIIБ", "IV", "V"].sort());
  assert.match(await page.textContent("#scheme"), /Схематична межа.*рисунок 1.*Не є геодезичною межею/);
  await page.selectOption("#zones", "c-clim");
  await page.waitForFunction(() => document.querySelectorAll(".zone-name").length === 2);
  assert.match(await legend(page), /0,85[^]*1,00/);
  assert.doesNotMatch(await legend(page), /Кримські гори|IIIА/);
  await page.selectOption("#zones", "");
  await page.waitForFunction(() => document.getElementById("scheme").hidden);
  for (const [id, text] of [["precipitation", /понад 500 до 600 мм/], ["snow-days", /метеостанція таблиці 29/], ["rain-a9", /пункт таблиці А\.9/]]) {
    await page.selectOption("#points", id);
    await page.waitForFunction((x) => new RegExp(x).test(document.getElementById("legend").textContent), text.source);
    assert.ok(await page.locator("#map path.dot").count() > 40, id);
  }
});

test("картка: опади й сніг окремо, стани перевірки не підвищено, метеостанцію не вибрано", async () => {
  const page = await open();
  await page.fill("#search", "Київ");
  await page.locator("#results button", { hasText: "місто" }).first().click();
  await shown(page, "Київ");
  assert.deepEqual(await page.locator("#place [data-trait]").evaluateAll((all) => all.map((x) => x.dataset.trait)), ["arch-climate", "c-clim", "rain-a1", "rain-a9", "precipitation", "snow-days"]);
  assert.match(await trait(page, "arch-climate").textContent(), /Район I(?!I).*за схематичною картою.*дані частково перевірено/);
  for (const id of ["arch-climate", "c-clim", "precipitation", "snow-days"]) assert.doesNotMatch(await trait(page, id).textContent(), /звірено з нормою/, id);
  assert.match(await trait(page, "precipitation").textContent(), /мм за рік/);
  await find(page, "Східниця, Львівська", "Східниця");
  const rain = trait(page, "precipitation");
  assert.equal(await rain.locator("input:checked, .nums").count(), 0);
  await rain.locator("summary").click();
  const options = await rain.locator("label").allInnerTexts();
  assert.equal(options.length, 3);
  for (const x of options) assert.match(x, /км; координати \d\d,\d{4}; \d\d,\d{4}; \d+ мм за рік/);
  assert.match(await rain.textContent(), /Відстань по прямій\. Висот пунктів у таблиці немає/);
  await rain.locator("input").nth(1).check();
  await rain.locator(".nums").waitFor();
  await rain.getByRole("button", { name: "Скасувати вибір" }).click();
  assert.equal(await rain.locator(".nums").count(), 0);
});

test("рішення й точка лишаються в адресі після #, нічого з цього не надсилається", async () => {
  const asked = [];
  context.on("request", (x) => asked.push(x.url()));
  const page = await open();
  await find(page, "Галич, Івано", "Галич");
  await trait(page, "arch-climate").getByLabel("Район I", { exact: true }).check();
  await page.waitForFunction(() => location.hash.includes("arch-climate"));
  const { hash } = new URL(page.url());
  const next = await open(hash);
  await shown(next, "Галич");
  assert.equal(await trait(next, "arch-climate").locator("input:checked").getAttribute("value"), "I");
  // Невідоме рішення з адреси не береться.
  const odd = await open(hash.replace("%3AI", "%3AIV"));
  await shown(odd, "Галич");
  assert.equal(await trait(odd, "arch-climate").locator("input:checked").count(), 0);
  assert.ok(asked.every((x) => !/place=|UA26/.test(x.split("#")[0])));
});

test("точка на карті: два різні місця, прибрати точку, поза країною відповіді немає", async () => {
  const page = await open("#place=UA46020110010055555&point=0,0");
  await page.waitForFunction(() => document.getElementById("status").textContent);
  await page.goto("about:blank");
  await page.goto(ORIGIN + "/map.html");
  await page.waitForSelector("#legend li");
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => document.getElementById("place").textContent.includes("Точка будівництва:"));
  assert.match(await page.textContent("#place"), /від точки пункту на карті\. Райони визначено за точкою будівництва/);
  assert.match(page.url(), /point=/);
  await page.getByRole("button", { name: "Прибрати точку, лишити пункт" }).click();
  await page.waitForFunction(() => !document.getElementById("place").textContent.includes("Точка будівництва:"));
  assert.doesNotMatch(page.url(), /point=/);
  await page.mouse.click(box.x + box.width - 20, box.y + box.height - 60);
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("в межах країни"));
});

test("пошук за назвою району й запису таблиці", async () => {
  const page = await open();
  await page.fill("#search", "IIIБ");
  await page.locator("#results button", { hasText: "Район IIIБ" }).click();
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("Показано район IIIБ"));
  await page.fill("#search", "Тарханкутський");
  await page.locator("#results button", { hasText: "Тарханкутський" }).click();
  await page.waitForSelector(".leaflet-popup");
  assert.match(await page.textContent(".leaflet-popup"), /Тарханкутський/);
});

test("вибір для проєкту: без запиту режиму немає; у режимі немає сторонніх запитів", async () => {
  const plain = await open("#select");
  assert.equal(await plain.isVisible("#mode"), false);
  hosts.clear();
  await plain.close();
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(ORIGIN + "/about.html");
  await page.evaluate(() => sessionStorage.setItem("vk-site-request", JSON.stringify({ projectId: "x", project: "<img src=x onerror=window.hacked=1>", object: null, site: null })));
  await page.goto(ORIGIN + "/map.html#select");
  await page.waitForSelector("#mode:not([hidden])");
  assert.match(await page.textContent("#modeText"), /<img src=x/);
  await find(page, "Ужгород", "Ужгород");
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(new URL(page.url()).hash, "#select", "вибір для проєкту не потрапляє в адресу");
  assert.deepEqual([...hosts], []);
});

// Очікувані сусіди пораховано тут окремо від сторінки: прямо з таблиці пунктів, за теоремою косинусів.
const PLACES = readFileSync(new URL("data/library/geography/katottg-places.csv", root), "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter((x) => x && !x.includes('"')).map((x) => x.split(","));
const [HEAD, ...ROWS] = PLACES, cell = (row, name) => row[HEAD.indexOf(name)];
function expected(code) {
  const rad = Math.PI / 180, own = ROWS.find((x) => cell(x, "code") === code), [lat, lon] = [cell(own, "lat"), cell(own, "lon")].map((x) => x * rad);
  return ROWS.filter((x) => "MXCK".includes(cell(x, "category")) && cell(x, "lat") !== "" && cell(x, "code") !== code).map((x) => {
    const [a, b] = [cell(x, "lat"), cell(x, "lon")].map((v) => v * rad);
    return { name: cell(x, "name"), km: 6371 * Math.acos(Math.min(1, Math.sin(lat) * Math.sin(a) + Math.cos(lat) * Math.cos(a) * Math.cos(lon - b))) };
  }).filter((x) => x.km > 0.01).sort((a, b) => a.km - b.km).slice(0, 2).map(({ name, km }) => `${name}\n${km < 10 ? km.toFixed(1).replace(".", ",") : Math.round(km)} км`);
}
const LABELS = "#map .leaflet-tooltip:not(.zone-name)", MARKS = '#map path[stroke="#b93a0b"]';
const labels = (page) => page.locator(LABELS).allInnerTexts();
const drawn = async (page) => ({ lines: await page.locator(`${MARKS}[stroke-dasharray]`).count(), markers: await page.locator(`${MARKS}:not([stroke-dasharray])`).count() });
const code = (page) => new URLSearchParams(new URL(page.url()).hash.slice(1)).get("place");

test("два найближчі пункти: маркери, пунктир, назви й відстані; оновлення після іншого вибору; 390 і 1366", async () => {
  for (const width of [390, 1366]) {
    const page = await open();
    await page.setViewportSize({ width, height: 844 });
    assert.deepEqual([await labels(page), await drawn(page)], [[], { lines: 0, markers: 0 }], "до вибору нічого не показано");
    const seen = []; // Leaflet прибирає старий підпис за частку секунди, тому чекаємо, доки лишиться два нових.
    for (const [query, name] of [["Галич, Івано", "Галич"], ["Східниця, Львівська", "Східниця"], ["Ужгород", "Ужгород"]]) {
      await find(page, query, name);
      await page.waitForFunction(([x, old]) => { const now = [...document.querySelectorAll(x)].map((e) => e.innerText).join(); return document.querySelectorAll(x).length === 2 && now !== old; }, [LABELS, seen.at(-1)?.join() ?? ""]);
      const now = await labels(page);
      assert.deepEqual(now, expected(code(page)), `${name}, ${width}`);
      assert.ok(now.every((x) => !x.startsWith(`${name}\n`)), "сам пункт не є своїм сусідом");
      assert.deepEqual(await drawn(page), { lines: 2, markers: 3 }, name);
      const outside = await page.evaluate((all) => { const m = document.getElementById("map").getBoundingClientRect(); return [...document.querySelectorAll(all)].filter((x) => { const b = x.getBoundingClientRect(); return b.left < m.left || b.right > m.right || b.top < m.top || b.bottom > m.bottom; }).length; }, `${MARKS}, ${LABELS}`);
      assert.equal(outside, 0, `усе в межах карти: ${name}, ${width}`);
      const covered = await page.evaluate(([marks, tips]) => { const box = (x) => [...document.querySelectorAll(x)].map((e) => e.getBoundingClientRect()), t = box(tips), hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; return hit(t[0], t[1]) || t.some((a) => box(marks).some((b) => hit(a, b))); }, [`${MARKS}:not([stroke-dasharray])`, LABELS]);
      assert.equal(covered, false, `підписи нічого не закривають: ${name}, ${width}`);
      seen.push(now);
    }
    assert.equal(new Set(seen.map(String)).size, 3);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.close();
  }
});

test("два найближчі пункти не змінюють профілю, картки й точки будівництва", async () => {
  const page = await open();
  await find(page, "Галич, Івано", "Галич");
  await page.waitForFunction((x) => document.querySelectorAll(x).length === 2, LABELS);
  const profile = () => page.evaluate(async (x) => JSON.stringify(await VKPlaces.profile(x)), code(page));
  const before = await profile(), card = await page.locator("#place [data-trait]").allInnerTexts();
  assert.equal(await page.getByText("Будівництво в іншому пункті поруч").count(), 0, "картка після пошуку така, як була");
  assert.equal(await page.locator("#place input:checked").count(), 0);
  await find(page, "Ужгород", "Ужгород");
  await find(page, "Галич, Івано", "Галич");
  assert.equal(await profile(), before);
  assert.deepEqual(await page.locator("#place [data-trait]").allInnerTexts(), card);
  // Натиснута точка будівництва працює як раніше: точка, її пункт і одна лінія між ними.
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 60);
  await page.waitForFunction(() => document.getElementById("place").textContent.includes("Точка будівництва:"));
  await page.waitForFunction((x) => !document.querySelector(x), LABELS);
  assert.equal((await drawn(page)).lines, 1);
});

test("пункт без координат: карта лишається на місці, сусідів не вигадано", async () => {
  const page = await open(), lost = ROWS.find((x) => "MXC".includes(cell(x, "category")) && cell(x, "lat") === "");
  const view = () => page.locator(".zone-name").evaluateAll((all) => all.map((x) => x.getBoundingClientRect().x));
  const before = await view();
  await page.evaluate((x) => { location.hash = `place=${x}`; }, cell(lost, "code"));
  await shown(page, cell(lost, "name"));
  assert.deepEqual([await labels(page), await drawn(page), await view()], [[], { lines: 0, markers: 0 }, before]);
});

test("збій завантаження: пояснення замість порожньої сторінки, значення не вигадано", async () => {
  broken = /arch-climate-zones/;
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(ORIGIN + "/map.html");
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("Не вдалося завантажити"));
  assert.equal(await page.locator(".zone-name").count(), 0);
});

test("ширина 390 і 1366: без горизонтального прокручування, вікно запису видно повністю", async () => {
  for (const width of [390, 1366]) {
    const page = await open();
    await page.setViewportSize({ width, height: 844 });
    await find(page, "Галич, Івано", "Галич");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, String(width));
    await page.fill("#search", "Тарханкутський");
    await page.locator("#results button", { hasText: "Тарханкутський" }).click();
    await page.waitForSelector(".leaflet-popup");
    await page.waitForTimeout(500);
    const fits = await page.evaluate(() => { const a = document.getElementById("map").getBoundingClientRect(), b = document.querySelector(".leaflet-popup").getBoundingClientRect(); return b.top >= a.top - 1 && b.left >= a.left - 1 && b.right <= a.right + 1; });
    assert.equal(fits, true, String(width));
    await page.close();
  }
});
