// Спільний сервіс населених пунктів assets/places.js і його дані. Браузер не потрібен.
// Запуск: node --test tests/places.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url), read = (path) => readFileSync(new URL(path, root), "utf8");
function service({ fail = () => false } = {}) {
  const requests = [];
  const fetch = async (url) => {
    const path = String(url).replace("https://site.test/vk/", "");
    requests.push(path);
    if (fail(path)) return { ok: false, status: 404 };
    return { ok: true, text: async () => read(path) };
  };
  const api = vm.runInNewContext(`${read("assets/places.js")}\nVKPlaces`, { document: { currentScript: { src: "https://site.test/vk/assets/places.js" } }, URL, fetch });
  return { api, requests };
}
const { api, requests } = service();
const plain = (x) => JSON.parse(JSON.stringify(x));
const csv = (path) => plain(api.parseCsv(read(path)));
const rain = csv(api.DATASETS.rain.file), links = csv(api.DATASETS.links.file), register = csv(api.DATASETS.places.file);

test("набори сервісу: ID, файл і дата звірки такі самі, як у каталозі бібліотеки", () => {
  const catalog = csv("data/library/catalog.csv");
  for (const set of Object.values(api.DATASETS)) {
    const entry = catalog.find((x) => x.id === set.id);
    assert.ok(entry, set.id);
    assert.deepEqual([`data/library/${entry.file}`, entry.last_verified], [set.file, set.verified], set.id);
  }
});

test("довідник КАТОТТГ: коди, вкладеність, координати в межах України", () => {
  const codes = new Set(register.map((x) => x.code)), prefix = (n, c) => new Set(register.filter((x) => x.category === c).map((x) => x.code.slice(0, n)));
  assert.equal(codes.size, register.length, "коди повторюються");
  const count = (c) => register.filter((x) => c.includes(x.category)).length;
  assert.deepEqual([count("OK"), count("P"), count("H"), count("MXC")], [27, 136, 1772, 29701]);
  const [regions, raions, hromadas] = [prefix(4, "O"), prefix(6, "P"), prefix(9, "H")];
  let without = 0;
  const outside = []; // пункти без району й громади
  for (const x of register) {
    assert.match(x.code, /^UA\d{17}$/);
    if ("OPH".includes(x.category)) continue;
    if (x.category !== "K") {
      assert.ok(regions.has(x.code.slice(0, 4)), x.code);
      if (!raions.has(x.code.slice(0, 6)) || !hromadas.has(x.code.slice(0, 9))) outside.push(x.name);
    }
    if (x.lat === "") { without++; continue; }
    assert.ok(+x.lat > 44.2 && +x.lat < 52.5 && +x.lon > 22 && +x.lon < 40.3, `${x.code}: ${x.lat}, ${x.lon}`);
  }
  assert.equal(without, 58);
  assert.deepEqual(outside.sort(), ["Прип’ять", "Чорнобиль"], "зона відчуження");
});

test("зв'язки: кожен запис таблиць А.1 і А.9 має рішення, код існує, непевне позначено", () => {
  const key = (name, region) => `${name}|${region}`;
  assert.deepEqual(links.map((x) => key(x.name, x.climate_region)), [...new Set(rain.map((x) => key(x.name, x.climate_region)))]);
  const byCode = new Map(register.map((x) => [x.code, x]));
  for (const l of links) {
    assert.ok(["confirmed", "check", "none"].includes(l.status), l.name);
    assert.equal(l.status === "none", l.katottg_code === "", l.name);
    if (l.status !== "confirmed") assert.ok(l.note, `${l.name}: немає пояснення`);
    if (l.status === "none") continue;
    const p = byCode.get(l.katottg_code), r = rain.find((x) => x.name === l.name && x.climate_region === l.climate_region);
    assert.ok(p && "KMXC".includes(p.category), l.name);
    if (l.status === "confirmed") assert.ok([r.current_name, r.name].some((n) => api.clean(n) === api.clean(p.name)) || l.note, `${l.name}: інша назва без пояснення`);
    // Точка таблиці й точка реєстру мають бути тим самим місцем.
    if (r.lat && p.lat) assert.ok(api.distanceKm(+r.lat, +r.lon, +p.lat, +p.lon) < 5, l.name);
  }
  assert.deepEqual(["confirmed", "check", "none"].map((s) => links.filter((x) => x.status === s).length), [166, 25, 18]);
});

test("міста таблиці А.1: 178 записів із числами файла, без змін", async () => {
  const cities = plain(await api.rainCities());
  assert.equal(cities.length, 178);
  const num = (s) => (s === "" ? null : Number(s));
  const expected = rain.filter((x) => x.q20_l_s_ha).map((x) => [x.name, x.current_name, x.climate_region, ...["gamma", "q20_l_s_ha", "mr", "n1", "n2", "n3", "n4"].map((f) => num(x[f]))]);
  const sort = (rows) => rows.map((x) => JSON.stringify(x)).sort();
  assert.deepEqual(sort(cities.map(({ find, ...x }) => Object.values(x))), sort(expected));
  assert.deepEqual(Object.keys(cities[0]), ["name", "currentName", "region", "gamma", "q20", "mr", "n1", "n2", "n3", "n4", "find"], "склад запису, який зберігає калькулятор");
});

test("пошук: точна назва перша, місто раніше за село, область уточнює", async () => {
  const names = async (q, limit) => plain(await api.find(q, limit)).map((x) => `${x.place.name}, ${x.place.region}${x.exact ? " =" : ""}`);
  assert.deepEqual((await names("Київ")).slice(0, 3), ["Київ,  =", "Київ, Миколаївська область =", "Київець, Львівська область"]);
  assert.deepEqual(await names("Східниця"), ["Східниця, Львівська область ="]);
  assert.deepEqual(await names("миколаїв львівська", 1), ["Миколаїв, Львівська область ="]);
  assert.deepEqual((await names("Миколаїв", 2)).sort(), ["Миколаїв, Львівська область =", "Миколаїв, Миколаївська область ="]);
  assert.ok((await names("Іванівка", 200)).filter((x) => x.endsWith("=")).length > 100);
  assert.deepEqual(await names("камянець подільський", 1), ["Кам’янець-Подільський, Хмельницька область ="]);
  assert.deepEqual([await names("Атлантида"), await names("  ")], [[], []]);
});

test("профіль: кожне значення має джерело, одиницю, набір і дату; чужих значень не підставляємо", async () => {
  const code = async (q) => (await api.find(q, 1))[0].place.code, profile = async (q) => plain(await api.profile(await code(q)));
  const [a1, a9] = await profile("Ужгород");
  assert.deepEqual([a1.dataset, a1.verified, a1.document, a1.clause], ["DBN75-RAIN", api.DATASETS.rain.verified, "ДБН В.2.5-75:2013 зі Зміною № 1", "таблиця А.1"]);
  assert.match(a1.url, /^https:\/\/e-construction\.gov\.ua\//);
  // Числа з тексту ДБН: Ужгород 1,54; 94,2; 122, Закарпаття n₁–n₄ 0,74; 0,76; 0,70; 0,63.
  assert.deepEqual(a1.found.map((x) => [x.name, x.status, ...x.values.map((v) => v.value)]), [["Ужгород", "confirmed", 94.2, 0.74, 0.76, 0.7, 0.63, 1.54, 122]]);
  assert.deepEqual([a1.found[0].values[0].unit, a9.clause, a9.found[0].values[0].unit, a9.found[0].values[0].value], ["л/(с·га)", "таблиця А.9", "мм/добу", 75]);
  // Перейменоване місто, пункт без запису, непевний зв'язок, два записи одного міста.
  assert.equal((await profile("Звягель"))[0].found[0].name, "Новоград-Волинський (Звягель)");
  assert.deepEqual((await profile("Східниця")).map((x) => x.found), [[], []]);
  assert.deepEqual((await profile("Дрогобич"))[0].found.map((x) => [x.name, x.status]), [["Дорогобич", "check"]]);
  const [s1, s9] = await profile("Сімферополь");
  assert.deepEqual([s1.found.map((x) => x.status), s9.found.map((x) => x.status)], [["check"], ["confirmed"]]);
  assert.equal(await api.place("UA00000000000000000"), null);
});

test("файли завантажуються один раз, лише за потреби; після збою можна повторити", async () => {
  assert.deepEqual([...requests].sort(), Object.values(api.DATASETS).map((x) => x.file).sort());
  let broken = true;
  const { api: other, requests: log } = service({ fail: () => broken });
  await assert.rejects(other.rainCities(), /DBN75-RAIN: 404/);
  broken = false;
  assert.equal((await other.rainCities()).length, 178);
  assert.deepEqual(log, [api.DATASETS.rain.file, api.DATASETS.rain.file], "довідник пунктів без потреби не завантажено");
});

test("на сторінках немає власних копій таблиці міст, розбору CSV і стороннього геопошуку", () => {
  for (const page of ["map.html", "calculators/roof-runoff.html"]) {
    const text = read(page);
    assert.match(text, /src="(?:\.\.\/)?assets\/places\.js"/, page);
    assert.doesNotMatch(text, /nominatim|function parseCsv|function distanceKm|dbn-v2-5-75-tables-a1-a9|"q20":/i, page);
  }
});
