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
    assert.deepEqual([`data/library/${entry.file}`, entry.last_verified, entry.verification_status], [set.file, set.verified, set.status], set.id);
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
  const code = async (q) => (await api.find(q, 1))[0].place.code, profile = async (q) => plain(await api.profile(await code(q), { ids: ["rain-a1", "rain-a9"] }));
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

const layers = { archClimate: JSON.parse(read(api.DATASETS.archClimate.file)), cClim: JSON.parse(read(api.DATASETS.cClim.file)) };
const one = async (code, id, options = {}) => plain(await api.profile(code, { ...options, ids: [id] }))[0];
const cityCode = (name, region) => { const x = register.filter((r) => r.name === name && "MKX".includes(r.category) && r.code.startsWith(region)); assert.equal(x.length, 1, name); return x[0].code; };

test("шари районів: опис, джерела, межі, застереження про схематичність", () => {
  for (const [name, { vk, features }] of Object.entries(layers)) {
    assert.deepEqual([vk.dataset, vk.status, vk.verified, vk.schematic, vk.license], [api.DATASETS[name].id, "partially_verified", api.DATASETS[name].verified, true, "ODbL-1.0"]);
    assert.ok(vk.sources.length && vk.sources.every((x) => x.document && x.clause), name);
    assert.ok(vk.accuracy.stripKm >= vk.accuracy.maxKm, "смуга має покривати найбільшу похибку");
    const values = features.filter((x) => x.properties.kind === "zone").map((x) => x.properties.value), borders = features.filter((x) => x.properties.kind === "border");
    assert.equal(new Set(values).size, values.length);
    for (const b of borders) assert.ok(b.properties.between.length === 2 && b.properties.between.every((v) => values.includes(v)), name);
    for (const [code, read] of Object.entries(vk.readFromFigure)) assert.ok(register.some((x) => x.code === code) && read.every((v) => values.includes(v)), code);
    const points = features.flatMap((x) => x.geometry.coordinates.flat(3));
    for (let i = 0; i < points.length; i++) assert.ok(i % 2 ? points[i] > 44 && points[i] < 52.6 : points[i] > 21.8 && points[i] < 40.6, `${name}: ${points[i]}`);
  }
  assert.deepEqual(layers.archClimate.features.filter((x) => x.properties.kind === "zone").map((x) => x.properties.value), ["I", "II", "IIIА", "IIIБ", "IV", "V"], "райони не об'єднано");
});

test("кліматичний район: 24 міста рисунка, Сімферополь на межі, C_clim окремо", async () => {
  // Прочитано з додатка Б ДБН Б.2.2-12:2019 і рисунка 1 ДБН В.2.5-75 незалежно від оцифрованих меж.
  const cities = { I: ["Київ|UA80", "Житомир|UA18", "Луцьк|UA07", "Рівне|UA56", "Львів|UA46", "Тернопіль|UA61", "Хмельницький|UA68", "Вінниця|UA05", "Чернігів|UA74", "Суми|UA59", "Полтава|UA53", "Харків|UA63", "Черкаси|UA71"],
    II: ["Кропивницький|UA35", "Дніпро|UA12", "Запоріжжя|UA23", "Донецьк|UA14", "Луганськ|UA44", "Миколаїв|UA48", "Херсон|UA65", "Одеса|UA51"], IIIА: ["Івано-Франківськ|UA26", "Чернівці|UA73"], IIIБ: ["Ужгород|UA21"] };
  const layer = await api.zoneLayer("archClimate"), clim = await api.zoneLayer("cClim");
  let count = 0;
  for (const [zone, names] of Object.entries(cities)) for (const x of names) {
    const code = cityCode(...x.split("|")), p = register.find((r) => r.code === code), south = ["Миколаїв", "Херсон", "Одеса"].includes(p.name);
    count++;
    assert.equal(api.zoneAt(layer, +p.lat, +p.lon), zone, `${p.name}: межа розійшлася з рисунком`);
    assert.equal(api.zoneAt(clim, +p.lat, +p.lon), south ? "1.00" : "0.85", p.name);
    const climate = await one(code, "arch-climate"), c = await one(code, "c-clim");
    assert.deepEqual([climate.found.map((f) => [f.value, f.status]), climate.datasetStatus, c.found.map((f) => [f.value, f.name, f.status])], [[[zone, "confirmed"]], "partially_verified", [[south ? "1.00" : "0.85", south ? "1,00" : "0,85", "confirmed"]]], p.name);
  }
  assert.equal(count, 24);
  const simferopol = await one(cityCode("Сімферополь", "UA01"), "arch-climate");
  assert.deepEqual(simferopol.found.map((f) => [f.value, f.status]), [["II", "check"], ["V", "check"]]);
});

test("біля межі район не визначається сам, далі від межі визначається; точка будівництва важливіша за центр пункту", async () => {
  const layer = await api.zoneLayer("archClimate"), at = (lat, lon) => plain(api.zonesOf(layer, null, { lat, lon }));
  assert.deepEqual([at(49.0, 32.0).values, at(50.45, 30.5).values, at(47.0, 33.0).values], [["I"], ["I"], ["II"]]);
  // Точка на південь від Кропивницького, поруч із лінією I–II.
  const near = at(48.45, 32.26);
  assert.equal(near.status, "check");
  assert.deepEqual([...near.values].sort(), ["I", "II"]);
  assert.match(near.note, /похибка схематичної карти до 20 км/);
  assert.deepEqual(at(52.5, 40).values, [], "поза країною значення немає");
  // Пункт без координат: значення з'являється лише разом із точкою.
  const lost = register.find((x) => "MXC".includes(x.category) && x.lat === "" && x.name !== "Сімферополь");
  assert.deepEqual([(await one(lost.code, "arch-climate")).found.length, (await one(lost.code, "arch-climate", { point: { lat: 48, lon: 36 } })).found[0].value], [0, "II"]);
  // Частка пунктів у смузі: якщо зміниться різко, межі або правило зламано.
  const all = register.filter((x) => "KMXC".includes(x.category) && x.lat), count = all.filter((x) => api.zonesOf(layer, null, { lat: +x.lat, lon: +x.lon }).status === "check").length;
  assert.ok(count > 2900 && count < 3400, `у смузі ${count}`);
});

test("місто з рисунка норми й точка будівництва: район за координатами, суперечність і смугу вирішує інженер", async () => {
  const lviv = cityCode("Львів", "UA46"), kyiv = cityCode("Київ", "UA80"), at = (code, lat, lon, id = "arch-climate") => one(code, id, { point: { lat, lon } }), short = (t) => [t.found.map((f) => [f.value, f.status]), t.conflict];
  const city = await one(lviv, "arch-climate");
  assert.deepEqual(short(city), [[["I", "confirmed"]], false]);
  assert.equal(city.basis, "прочитано з рисунка норми для міста");
  // Точка далеко від межі в тому самому районі: відповідь дають координати.
  const same = await at(kyiv, 50.3, 30.7);
  assert.deepEqual(short(same), [[["I", "confirmed"]], false]);
  assert.equal(same.basis, "за координатами точки будівництва");
  assert.match(same.note, /Для міста Київ на рисунку норми I\./);
  // Точка в тому самому районі, але в смузі: район міста не переноситься на ділянку.
  const [y, x] = [48.62, 32.26], strip = await at(cityCode("Кропивницький", "UA35"), y, x);
  assert.deepEqual(strip.found.map((f) => f.status), ["check", "check"]);
  assert.match(strip.note, /До межі районів приблизно .* км, а похибка/);
  // Точка в смузі по другий бік межі: обидва райони й пояснення суперечності.
  const across = await at(lviv, 49.6, 23.7);
  assert.deepEqual([across.found.map((f) => f.value).sort(), across.found.every((f) => f.status === "check"), across.conflict], [["I", "IIIА"], true, true]);
  assert.match(across.note, /Суперечність: за координатами точки будівництва IIIА, а для міста Львів на рисунку норми I\./);
  // Точка далеко від межі, але в іншому районі, ніж місто: однаково вибирає інженер.
  const far = await at(kyiv, 47.0, 33.0);
  assert.deepEqual(short(far), [[["II", "check"], ["I", "check"]], true]);
  assert.match(far.note, /До межі понад 20 км\. Суперечність: .* II, а для міста Київ на рисунку норми I\./);
  // Для міста без запису на рисунку суперечити нічому.
  const free = register.find((r) => r.name === "Біла Церква" && r.category === "M");
  assert.deepEqual(short(await at(free.code, 47.0, 33.0)), [[["II", "confirmed"]], false]);
  // Сімферополь: на рисунку два райони, точка далеко на північ лежить лише в районі II.
  assert.deepEqual(short(await at(cityCode("Сімферополь", "UA01"), 45.6, 34.0)), [[["II", "confirmed"]], false]);
  // C_clim за тим самим правилом, окремо від району.
  assert.deepEqual(short(await at(kyiv, 46.6, 32.6, "c-clim")), [[["1.00", "check"], ["0.85", "check"]], true]);
  // Для кожного міста рисунка точка в його центрі не дає іншого району, ніж рисунок.
  for (const name of ["archClimate", "cClim"]) { const layer = await api.zoneLayer(name); for (const [code, values] of Object.entries(layer.readFromFigure)) { const p = await api.place(code); if (p.lat !== null) assert.equal(api.zonesOf(layer, p, { lat: p.lat, lon: p.lon }).conflict, false, `${p.name}: ${values}`); } }
});

test("таблиця 29: опади й сніг окремо, суми місяців, прив'язка, без автоматичного вибору станції", async () => {
  const mm = csv(api.DATASETS.precipitation.file), snow = csv(api.DATASETS.snow.file), stations = csv(api.DATASETS.links27.file), sum = (x) => Array.from({ length: 12 }, (_, i) => Number(x[`m${i + 1}_mm`])).reduce((a, b) => a + b, 0);
  const key = (x) => `${x.name}|${x.region}`;
  assert.deepEqual([mm.map(key), snow.map(key)], [stations.map(key), stations.map(key)]);
  assert.equal(mm.length, 50);
  for (const x of mm) if (x.year_mm) assert.equal(sum(x), Number(x.year_mm), x.name);
  assert.deepEqual(mm.filter((x) => !x.year_mm).map((x) => x.name), ["Золотоноша"], "нечитабельне число не домислено");
  for (const x of snow) for (let i = 1; i <= 12; i++) assert.match(x[`m${i}_days`], /^(—|[12]?\d)$/, x.name);
  assert.deepEqual(["confirmed", "check", "none"].map((s) => stations.filter((x) => x.status === s).length), [48, 1, 1]);
  // Надруковано в таблиці: Київ 642 мм за рік, січень 41 мм і 26 днів зі снігом, у липні прочерк.
  const kyiv = cityCode("Київ", "UA80"), [p, s] = [await one(kyiv, "precipitation"), await one(kyiv, "snow-days")];
  assert.deepEqual([p.found[0].values[0].value, p.found[0].values[1].value, p.found[0].values[0].unit, p.dataset], [642, 41, "мм", "DSTU27-T29"]);
  assert.deepEqual([s.found[0].values[0].value, s.found[0].values[6].value, s.found[0].values[0].unit, s.dataset], [26, null, "дні", "DSTU27-T29-SNOW"]);
  assert.equal((await one(cityCode("Кирилівка", "UA23"), "precipitation")).found[0].status, "check");
  // Пункту в таблиці немає: значення порожнє, а найближчі станції лише пропонуються разом з відстанню й координатами.
  const [skhidnytsia] = await api.find("Східниця", 1), none = await one(skhidnytsia.place.code, "precipitation"), near = plain(await api.nearest("precipitation", skhidnytsia.place));
  assert.deepEqual([none.found, none.note], [[], "У таблиці 29 цього пункту немає."]);
  assert.deepEqual([near.length, near[0].distanceKm < near[1].distanceKm, near.every((x) => x.lat && x.lon && x.values.length === 13)], [3, true, true]);
  assert.deepEqual(plain(await api.nearest("arch-climate", skhidnytsia.place)), []);
});

test("пункти навколо точки: найближчі перші", async () => {
  const found = plain(await api.around(49.84, 24.03));
  assert.equal(found[0].place.name, "Львів");
  assert.ok(found.length === 6 && found.every((x, i) => !i || x.distanceKm >= found[i - 1].distanceKm));
  assert.deepEqual(plain(await api.around(44.3, 31.0)), [], "у морі пунктів немає");
  await api.outline();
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
