// Готовність сайту до пошукових систем: карта сайту, заголовки, описи, канонічні адреси, заборони індексації, посилання.
// Браузер не потрібен. Запуск: node --test tests/seo.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url), BASE = "https://vk-dovidnyk.github.io/vk-dovidnyk/";
const read = (path) => readFileSync(new URL(path, root), "utf8");
const pages = ["", "calculators/", "reference/"].flatMap((dir) => readdirSync(new URL(dir || ".", root)).filter((x) => x.endsWith(".html")).map((x) => dir + x));
const address = (path) => BASE + (path === "index.html" ? "" : path);
// Лише розмітка самої сторінки: у скриптах є заголовки друкованих звітів.
const markup = (path) => read(path).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map((x) => [x[1].toLowerCase(), x[2]]));
const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((x) => attrs(x[0]));
const one = (list, what) => { assert.equal(list.length, 1, `${what}: має бути рівно один`); return list[0]; };

const seo = pages.map((path) => {
  const html = markup(path), meta = tags(html, "meta"), find = (key, value) => meta.filter((x) => x[key]?.toLowerCase() === value);
  return {
    path, html, meta, find,
    title: text(one([...html.matchAll(/<title>([^<]*)<\/title>/g)], `${path}, title`)[1]),
    description: one(find("name", "description"), `${path}, опис`).content,
    canonical: one(tags(html, "link").filter((x) => x.rel === "canonical"), `${path}, canonical`).href,
    h1: text(one([...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)], `${path}, h1`)[1]),
  };
});

const xml = read("sitemap.xml");
const entries = [...xml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map((x) => ({ loc: x[1], lastmod: x[2] }));

test("sitemap.xml: правильна будова XML", () => {
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n(?: {2}<url><loc>https:\/\/[^<>&\s]+<\/loc><lastmod>\d{4}-\d\d-\d\d<\/lastmod><priority>(?:0\.\d|1\.0)<\/priority><\/url>\n)+<\/urlset>\n?$/);
});

test("sitemap.xml: є кожна сторінка сайту, і жодної зайвої", () => {
  assert.deepEqual(entries.map((x) => x.loc).sort(), pages.map(address).sort());
});

test("sitemap.xml: дата не старіша за останню зміну сторінки й не з майбутнього", (t) => {
  const today = new Date(Date.now() + 14 * 36e5).toISOString().slice(0, 10); // найпізніший часовий пояс
  for (const x of entries) {
    assert.equal(new Date(x.lastmod).toISOString().slice(0, 10), x.lastmod, x.loc);
    assert.ok(x.lastmod <= today, `${x.loc}: дата ${x.lastmod} ще не настала`);
  }
  const git = (...args) => execFileSync("git", args, { cwd: fileURLToPath(root), encoding: "utf8", env: { ...process.env, TZ: "Europe/Kyiv" } }).trim();
  let full = false;
  try { full = git("rev-parse", "--is-shallow-repository") === "false"; } catch { /* копія без git */ }
  if (!full) return t.diagnostic("Немає повної історії git, дати зі змінами сторінок не порівняно.");
  for (const path of pages) {
    const changed = git("log", "-1", "--format=%ad", "--date=format-local:%Y-%m-%d", "--", path), { lastmod } = entries.find((x) => x.loc === address(path));
    assert.ok(lastmod >= changed, `${path} змінено ${changed}, а в sitemap.xml стоїть ${lastmod}: оновіть lastmod`);
  }
});

test("заголовок і опис: є на кожній сторінці, унікальні й розумної довжини", () => {
  for (const x of seo) {
    assert.ok(x.title.endsWith(" — ВК / ЗВК Довідник") || x.title.endsWith(" | ВК / ЗВК Довідник"), `${x.path}: ${x.title}`);
    assert.ok(x.title.length <= 95, `${x.path}: заголовок ${x.title.length} знаків`);
    assert.doesNotMatch(x.title, /v\d/, `${x.path}: номер версії в заголовку`);
    assert.ok(x.description.length >= 70 && x.description.length <= 220, `${x.path}: опис ${x.description.length} знаків`);
    assert.ok(x.h1.length >= 7, `${x.path}: h1 «${x.h1}»`);
  }
  for (const key of ["title", "description", "canonical", "h1"]) assert.equal(new Set(seo.map((x) => x[key].toLowerCase())).size, seo.length, `повтор: ${key}`);
});

test("калькулятори: у заголовку або описі названо норму чи формат, h1 називає предмет розрахунку", () => {
  const expected = {
    "water-pressure": [/ДБН В\.2\.5-74:2013/, /напірного водопроводу/, "Напірний водопровід"], "sewer-hydraulics": [/ДБН В\.2\.5-75:2013/, /самопливної каналізації/, "Самопливна каналізація"],
    "water-consumption-dbn-64": [/ДБН В\.2\.5-64:2012/, /водоспоживання/, "Водоспоживання"], "roof-runoff": [/ДБН В\.2\.5-64:2012/, /дощового стоку з покрівлі/, "Дощовий стік з покрівлі"],
    "pe-pipe-bending": [/ДСТУ-Н Б В\.2\.5-40:2009/, /радіус вигину ПЕ-труб/, "Радіус вигину ПЕ-труб"], "surface-drainage": [/LandXML/, /рельєфу й поверхневого стоку/, "Рельєф і поверхневий стік"],
  };
  const calculators = seo.filter((x) => x.path.startsWith("calculators/"));
  assert.equal(calculators.length, Object.keys(expected).length);
  for (const x of calculators) {
    const [source, subject, h1] = expected[x.path.slice(12, -5)];
    for (const [value, pattern] of [[x.title, source], [x.description, source], [x.title, subject]]) assert.match(value, pattern, x.path);
    assert.equal(x.h1, h1);
  }
});

test("«Що рахує калькулятор»: блок є на всіх шести сторінках і зберігає погоджені застереження", () => {
  const expected = { // [опис, блок]
    "water-pressure": [[/втрати напору на заданих місцевих опорах/], [/Місцеві опори можна не враховувати, задати відсотком .* або сумою коефіцієнтів опору/, /Кільцевих мереж калькулятор не ув’язує й насосів не підбирає/]],
    "sewer-hydraulics": [[/перевірка гідравлічних параметрів і нормативних обмежень для заданих діаметра й ухилу/], [/Діаметр та ухил задаєте ви/, /Витрату стоків калькулятор не визначає/]],
    "water-consumption-dbn-64": [[/за складом споживачів і приладами/], [/Склад об’єкта задаєте ви/, /лінійною інтерполяцією/, /максимальні добові витрати різних груп споживачів додає/, /правила калькулятора, а не формули норми/]],
    "roof-runoff": [[/Стояків і відвідних труб не розраховує/], [/лише для ознайомлення/, /не змінює K у вашому розрахунку/, /не повний гідравлічний розрахунок/]],
    "pe-pipe-bending": [[/найменшого радіуса вигину/], [/Найменший радіус/]],
    "surface-drainage": [[/Попередній аналіз/, /оцінка/, /Не є гідрологічним розрахунком/], [/залежать від триангуляції/, /водозбору не є гідрологічним розрахунком/, /орієнтовними точками, які має перевірити проєктувальник/, /а не затоплення за певного дощу/, /Опадів, інфільтрації/]],
  };
  for (const [name, [description, block]] of Object.entries(expected)) {
    const x = seo.find((y) => y.path === `calculators/${name}.html`);
    const shown = text(one([...x.html.matchAll(/<details><summary>Що рахує калькулятор<\/summary>([\s\S]*?)<\/details>/g)], `${name}, «Що рахує калькулятор»`)[1]);
    for (const pattern of description) assert.match(x.description, pattern, name);
    for (const pattern of block) assert.match(shown, pattern, name);
  }
});

test("canonical і адреса для соцмереж збігаються зі справжньою адресою", () => {
  for (const x of seo) {
    assert.equal(x.canonical, address(x.path));
    for (const [key, value] of [["og:url", x.canonical], ["og:description", x.description]]) for (const y of x.find("property", key)) assert.equal(y.content, value, `${x.path}: ${key}`);
    for (const y of x.find("name", "twitter:description")) assert.equal(y.content, x.description, x.path);
  }
});

test("індексацію ніде не заборонено, сторінки українською, підтвердження Google на місці", () => {
  for (const x of seo) {
    for (const y of x.meta.filter((m) => /^(robots|googlebot|bingbot)$/i.test(m.name ?? ""))) assert.doesNotMatch(y.content, /noindex|nofollow|none/i, x.path);
    assert.equal(x.find("http-equiv", "refresh").length, 0, `${x.path}: переспрямування`);
    assert.match(x.html, /<html lang="uk">/, x.path);
  }
  // Пошукові системи читають robots.txt лише в корені домену, тож у цій теці він нічого не дає. Якщо з'явиться, не має забороняти сайт.
  if (existsSync(new URL("robots.txt", root))) assert.doesNotMatch(read("robots.txt"), /^\s*Disallow:\s*\S/im);
  assert.deepEqual(seo.find((x) => x.path === "index.html").find("name", "google-site-verification").map((x) => x.content), ["W5UfkC5juYYldKp-mINbMmID_AFOfRq7z8mQGCG05gU"]);
});

test("кожна сторінка досяжна звичайними посиланнями з головної, калькулятори пов'язані з довідниками в тексті", () => {
  const links = (html, path) => tags(html, "a").filter((x) => x.href && !/nofollow/.test(x.rel ?? "")).map((x) => new URL(x.href, address(path)).href.replace(/[?#].*/, "")).filter((x) => x.startsWith(BASE));
  const all = new Map(seo.map((x) => [x.canonical, links(x.html, x.path).map((y) => y.replace(/index\.html$/, ""))]));
  const seen = new Set([BASE]);
  for (const x of seen) for (const y of all.get(x) ?? []) seen.add(y);
  assert.deepEqual([...all.keys()].filter((x) => !seen.has(x)), []);
  const body = (x) => links(x.html.match(/<main\b[\s\S]*<\/main>/)[0].replace(/<nav class="crumbs"[\s\S]*?<\/nav>/, ""), x.path);
  const normative = body(seo.find((x) => x.path === "reference/normative.html"));
  for (const x of seo.filter((y) => y.path.startsWith("calculators/"))) {
    assert.ok(body(x).includes(address("reference/normative.html")), `${x.path}: немає посилання на нормативну базу`);
    if (!x.path.endsWith("surface-drainage.html")) assert.ok(normative.includes(x.canonical), `нормативна база: немає посилання на ${x.path}`);
  }
});
