// Обчислення водоспоживання без браузера: контрольні сценарії ТЗ, межі таблиць, незалежна звірка й регресія зі старою версією.
// Очікувані числа лежать окремо: tests/data/water-consumption-scenarios.json (вручну) і water-consumption-reference.json
// (програма tests/reference/water_consumption_reference.py, інший метод). Запуск: node --test tests/water-consumption-core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { calc, consumer, CORE, custom, cycle, data, files, fitted, fixtures, pool, read, shift, showers, solved, water, watering } from "./lib/water-consumption.mjs";

const SCENARIOS = JSON.parse(read("tests/data/water-consumption-scenarios.json"));
const S = water.STREAMS, SHOP = 52, HOT_SHOP = 53;
const near = (a, b, text, tol = 6e-5) => (b === null ? assert.equal(a, null, text) : assert.ok(a !== null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${text}: ${a}, а має бути ${b}`));
// Найважливіші числа результату під назвами з файла очікуваних значень.
const numbers = (r) => Object.fromEntries([["QT", r.daily.average], ["Qmax", r.daily.maximum], ["average", r.average], ["intensity", r.intensity], ["volume", r.volume], ["second", r.peak.second], ["hour", r.peak.hour], ["min", r.minimum]]
  .flatMap(([name, x]) => S.map((s) => [`${name}.${s}`, x[s].value])));
const same = (a, b, text) => { const x = numbers(a), y = numbers(b); for (const k in x) near(x[k], y[k], `${text}, ${k}`, 1e-10); };
function scenario(id, found) {
  for (const [key, value] of Object.entries(SCENARIOS[id].expected)) { assert.ok(key in found, `${id}: ${key}`); near(found[key], value, `сценарій ${id}, ${key}`); }
}
const group = (r, stream = "tot", part = 0) => ({ specific: r.daily.parts[part].max[stream].specific, kd: r.daily.parts[part].max[stream].kd });
const crew = (first, second, more = {}) => consumer(SHOP, null, { shifts: [shift(100, first, 8), shift(80, second, 8)], ...more });
const reasons = (cell) => cell.missing.map((m) => m.reason);

test("сценарії 1 і 11: розбиття однакової групи на рядки нічого не змінює", () => {
  const one = calc([consumer(6, 100)]);
  scenario("1", { ...numbers(one), "second.tot": Math.round(one.peak.second.tot.value * 100 + 1e-6) / 100, "hour.tot": Math.round(one.peak.hour.tot.value * 100 + 1e-6) / 100 });
  assert.equal(one.spans[0].groups[0].method, "А.9");
  same(one, calc(Array.from({ length: 10 }, () => consumer(6, 10))), "десять рядків житла");
  const shop = crew("06:00", "13:00"), split = [consumer(SHOP, 60, { start: "06:00", hours: 8 }), consumer(SHOP, 40, { start: "06:00" }), consumer(SHOP, 80, { start: "13:00" })];
  same(calc([shop]), calc(split), "цех трьома рядками");
  same(calc([custom(1000, 60, 24, 10)]), calc(Array.from({ length: 7 }, (_, i) => custom(i ? 150 : 100, 60, 24, 10))), "власний споживач");
  same(calc([consumer(HOT_SHOP, 100), consumer(13, 200)]), calc([consumer(13, 200), consumer(HOT_SHOP, 100)]), "порядок рядків");
});

test("сценарії 2, 3 і 14: дві зміни без перетину, з перетином і через північ", () => {
  const apart = calc([crew("06:00", "14:00")]), over = calc([crew("06:00", "13:00")]), night = calc([consumer(SHOP, null, { shifts: [shift(100, "22:00", 8), shift(80, "06:00", 8)] })]);
  scenario("2", { ...numbers(apart), ...group(apart) });
  scenario("3", numbers(over));
  // Питома 3,125 / 1,375 / 1,75 л/год нижча за таблицю А.5: стовпець 4, число входить у результат і позначене як оцінка (Р-1).
  for (const s of S) for (const c of [apart.peak.second[s], apart.peak.hour[s]]) { assert.deepEqual(reasons(c), []); assert.ok(c.flags.includes("edge-low"), s); assert.notEqual(c.state, "ok"); }
  for (const s of S) for (const unit of ["ls", "m3h"]) { const x = apart.spans.find((y) => y.groups.length).groups[0][unit][s]; assert.deepEqual([x.limit, x.reason], [4, null]); assert.ok(!x.floor); }
  for (const s of S) assert.ok(apart.minimum[s].value > 0, "мінімальна теж є");
  assert.deepEqual([over.average.tot.span.from, over.average.tot.span.to], [13 * 60, 14 * 60]);
  same(apart, night, "зміна через північ");
  assert.deepEqual([night.average.tot.span.from, night.average.tot.span.to], [22 * 60, 30 * 60]);
  assert.equal(night.spans.length, 3);
});

test("сценарій 4: фактичні прилади N, гаряча й холодна за власними рядками А.5", () => {
  const r = calc([consumer(SHOP, 100, fitted(10))]);
  scenario("4", { ...numbers(r), ...group(r) });
  const cold = 1.4 * 1000 / 8 / 10, q = data.a5.cold_ls.q, row = data.a5.cold_ls.v[data.a5.cold_ls.n.indexOf(10)], j = q.findIndex((x) => x > cold);
  near(r.peak.second.cold.value, row[j - 1] + (row[j] - row[j - 1]) * (cold - q[j - 1]) / (q[j] - q[j - 1]), "холодна");
});

test("сценарії 5 і 6: душові, 45 і 60 хв", () => {
  const at = (minutes) => { const r = calc([showers(10, [cycle(10, null, minutes)])]); return { r, x: { ...numbers(r), "mean.tot": r.entries.showers[0].cycles[0].mean.tot } }; };
  scenario("5", at(45).x); scenario("6-45", at(45).x); scenario("6-60", at(60).x);
  const { r } = at(45);
  assert.equal(r.peak.second.tot.state, "assumed");
  assert.ok(r.peak.second.tot.flags.includes("shower-second"));
  assert.equal(r.tanks, true);
  assert.equal(calc([showers(9, [cycle(9)])]).tanks, false);
  // Гарячу й холодну не складають: 1,4 + 1,4 не дорівнює загальним 2,0.
  assert.notEqual(r.peak.second.hot.value + r.peak.second.cold.value, r.peak.second.tot.value);
  // За 90 хв за годину проходить лише дві третини об'єму, за добу той самий об'єм.
  near(at(90).r.peak.hour.tot.value, 5 / 1.5, "година за 90 хв"); near(at(90).r.daily.average.tot.value, 5, "об'єм за 90 хв");
  // Одночасно працює половина сіток: змінюється лише секундна.
  const half = calc([showers(10, [cycle(10, null, 45, 5)])]);
  near(half.peak.second.tot.value, 1, "п'ять сіток"); near(half.peak.hour.tot.value, 5, "об'єм не змінився");
  // Секундну не задано: число не вигадується, об'єм лишається.
  const none = calc([showers(10, [cycle(10)], { q0: { tot: null, hot: 0.14, cold: 0.14 } })]);
  assert.deepEqual([none.peak.second.tot.value, reasons(none.peak.second.tot)], [null, ["shower-second"]]);
  near(none.peak.second.hot.value, 1.4, "гаряча"); near(none.peak.hour.tot.value, 5, "година");
  // Без тривалості немає години, але є об'єм, максимальна добова (до душових Kd не застосовується) і секундна.
  const noTime = calc([showers(10, [cycle(10, null, null)])]);
  assert.deepEqual(["maximum", "average"].map((k) => noTime.daily[k].tot.value), [5, 5]);
  assert.deepEqual(reasons(noTime.peak.hour.tot), ["shower-T"]);
  near(noTime.peak.second.tot.value, 2, "секундна без тривалості");
});

test("секундні витрати підводок незалежні: кожну можна змінити, залишити порожньою, а суми не перевіряють", () => {
  const at = (q0) => { const r = calc([showers(10, [cycle(10)], { q0: { ...water.SHOWER.q0, ...q0 } })]); assert.equal(r.errors.length, 0, JSON.stringify(q0)); return r; };
  const second = (r) => S.map((s) => r.peak.second[s].value);
  assert.deepEqual(second(at({})), [2, 1.4, 1.4]);
  // Гаряча чи холодна більша за загальну; загальна більша за суму; загальна менша за обидві: усе це окремі числа користувача.
  for (const [q0, need] of [[{ tot: 0.3 }, [3, 1.4, 1.4]], [{ tot: 0.1 }, [1, 1.4, 1.4]], [{ hot: 0.25 }, [2, 2.5, 1.4]], [{ cold: 0.01 }, [2, 1.4, 0.1]], [{ tot: 0.5, hot: 0.05, cold: 0.05 }, [5, 0.5, 0.5]]]) {
    second(at(q0)).forEach((x, i) => near(x, need[i], `${JSON.stringify(q0)}, ${S[i]}`));
  }
  for (const s of S) { const r = at({ [s]: null }); for (const k of S) assert.deepEqual([r.peak.second[k].value === null, reasons(r.peak.second[k])], k === s ? [true, ["shower-second"]] : [false, []]); near(r.peak.hour.tot.value, 5, "об'єм не залежить від секундної"); }
  assert.equal(at({}).entries.showers[0].byBook, true); assert.equal(at({ tot: 0.21 }).entries.showers[0].byBook, false);
});

test("годинний об'єм душових: 30, 45 і 60 хв повний, 90 хв дві третини; інтенсивність окремо", () => {
  for (const [minutes, hour, rate] of [[30, 5, 10], [45, 5, 20 / 3], [60, 5, 5], [90, 10 / 3, 10 / 3], [120, 2.5, 2.5]]) {
    const r = calc([showers(10, [cycle(10, "14:00", minutes)])]), c = r.entries.showers[0].cycles[0];
    for (const x of [c.hourly.tot, r.baths.hour.tot.value, r.peak.hour.tot.value]) near(x, hour, `${minutes} хв, об'єм за годину`);
    for (const x of [c.rate.tot, r.baths.rate.tot, r.intensity.tot.value]) near(x, rate, `${minutes} хв, інтенсивність`);
    near(c.V.tot, 5, "об'єм за зміну");
  }
});

test("добовий баланс: басейн, полив, перемикачі й однаковий склад середньої та максимальної добової", () => {
  const lawn = watering(60, 1000, 2, { minutes: 120 }), basin = pool(500, { fillHours: 24 }), people = custom(50, 60, 24, 10);
  const alone = calc([basin]); near(alone.daily.average.tot.value, 50, "поповнення 10 %"); near(alone.daily.maximum.tot.value, 50, "без Kd"); near(alone.peak.hour.tot.value, 6.25, "50 м³ за 8 год");
  assert.deepEqual([alone.entries.steady[0].fill.volume, alone.daily.maximum.tot.parts.length], [500, 1]); // початкове заповнення 500 м³ лише поруч
  const grass = calc([lawn]); near(grass.daily.average.tot.value, 6, "1000 м² × 3 л/м² × 2"); near(grass.daily.maximum.tot.value, 6, "без Kd"); near(grass.entries.steady[0].one, 3, "одне поливання");
  near(calc([{ ...lawn, times: 1 }]).daily.average.tot.value, 3, "одне поливання за добу");
  for (const daily of [true, false]) for (const peak of [true, false]) {
    const r = calc([people, { ...basin, daily, peak }, { ...lawn, daily, peak }]), sum = daily ? 56 : 0;
    near(r.daily.average.tot.value, 3 + sum, `середня, ${daily}`); near(r.daily.maximum.tot.value, 4.59 + sum, `максимальна, ${daily}`); near(r.volume.tot.value, 0.3 + (peak ? 6.25 + 1.5 : 0), `об'єм за годину, ${peak}`);
    assert.deepEqual(r.daily.average.tot.parts.map((p) => p.name), r.daily.maximum.tot.parts.map((p) => p.name));
  }
  for (const c of [...BOUNDARY, ...JSON.parse(read("tests/data/water-consumption-reference.json"))]) {
    const { daily } = solved(c);
    for (const s of S) {
      const lost = new Set(daily.maximum[s].missing.map((m) => m.name));
      if (!lost.size) assert.deepEqual(daily.average[s].parts.map((p) => p.name), daily.maximum[s].parts.map((p) => p.name));
      // Кожна стаття з Kd або без нього не менша за власну середню; стаття без числа названа.
      for (const p of daily.parts) if (p.max[s].value !== null) assert.ok(p.max[s].value >= p.max[s].Q - 1e-9); else assert.ok(p.max[s].missing.every((m) => lost.has(m.name)) && p.max[s].missing.length);
    }
  }
});

test("сценарій 7: власний споживач, джерело обов'язкове, коефіцієнт району сам не діє", () => {
  const r = calc([custom(50, 60, 24, 10)], { climate: "3" });
  scenario("7", { ...numbers(r), ...group(r) });
  assert.equal(r.daily.average.tot.state, "assumed");
  near(calc([custom(50, 60, 24, 10, { factor: 1.2 })]).daily.average.tot.value, 3.6, "ручний коефіцієнт");
  for (const [field, more] of [["source", { source: " " }], ["hot", { hot: 61 }], ["hot", { hot: -1 }], ["qty", { qty: 1.5 }], ["hours", { hours: 25 }], ["unit", { unit: "" }], ["total", { total: 0 }]]) {
    const bad = calc([custom(50, 60, 24, 10, more), consumer(SHOP, 100, fitted(10))]);
    assert.equal(bad.errors[0].problems[0].field, field);
    near(bad.daily.average.tot.value, 2.5, "решта порахована"); assert.equal(bad.daily.average.tot.state, "partial");
  }
});

test("сценарій 8: полив і басейн не чіпають решти об'єкта", () => {
  const lawn = watering(60, 1000, 2, { minutes: 120 }), basin = pool(500, { fillHours: 24 }), r = calc([lawn, basin]);
  scenario("8", numbers(r));
  near(r.entries.steady[0].Q.tot, 6, "полив"); near(r.entries.steady[1].Q.tot, 50, "поповнення"); near(r.entries.steady[1].rate.tot, 6.25, "басейн за годину");
  assert.equal(r.entries.steady[1].fill.volume, 500);
  for (const p of r.daily.parts) assert.equal(p.max.tot.kd, null);
  const shop = consumer(SHOP, 100, fitted(10)), alone = calc([shop]), off = { daily: false, peak: false };
  same(alone, calc([shop, { ...lawn, ...off }, { ...basin, ...off }]), "вимкнені полив і басейн");
  // Лише добовий баланс: піки ті самі; лише пік: доба та сама.
  const daily = calc([shop, { ...basin, peak: false }]), peak = calc([shop, { ...basin, daily: false }]);
  near(daily.peak.hour.tot.value, alone.peak.hour.tot.value, "пік"); near(daily.daily.average.tot.value, 52.5, "доба");
  near(peak.daily.average.tot.value, 2.5, "доба без басейну"); near(peak.peak.hour.tot.value, alone.peak.hour.tot.value + 6.25, "пік із басейном");
  // Полив уночі не збільшує денний пік цеху.
  const day = { ...shop, start: "08:00" }, night = calc([day, { ...lawn, times: 1, starts: ["23:00"], minutes: 60 }]);
  near(night.peak.second.tot.value, alone.peak.second.tot.value, "секундна"); assert.equal(night.peak.second.tot.span.from, 480);
  near(calc([watering(59, 1000, 1)], { climate: "3" }).daily.average.tot.value, 0.6, "коефіцієнт 1,20");
});

test("сценарії 9 і 18: тепло у кВт, втрати з Вт переведено", () => {
  const { heat } = calc([consumer(SHOP, 100, fitted(10))], { heat: { lengthK: 200, lengthS: 300 } });
  scenario("9", { "average.bare": heat.average.bare.winter, "hour.q": heat.hour.q, "hour.bare": heat.hour.bare.winter, loss: heat.kw, "average.full": heat.average.full.winter, "hour.full": heat.hour.full.winter });
  // Методика 1.1: температура холодної води одна, її можна змінити; неопалювального періоду немає.
  assert.deepEqual([heat.t, heat.average.full.summer, heat.hour.bare.summer], [{ winter: 5, summer: null }, null, null]);
  near(calc([consumer(SHOP, 100, fitted(10))], { heat: { winter: 15, summer: 8 } }).heat.average.bare.winter, 1.16 * 0.1375 * 40, "15 °С");
  assert.equal(calc([consumer(SHOP, 100)]).heat.withLoss, false);
  const wet = (m) => calc([showers(10, [cycle(10, null, m)])]).heat.showers;
  scenario("18", { byVolume: wet(45).byVolume.winter, byRate: wet(45).byRate.winter, rate60: wet(60).rate });
  assert.equal(calc([], { heat: { winter: 55 } }).heat.valid, false);
});

test("сценарій 12: повний перетин змін, кількість приладів не подвоюється", () => {
  const r = calc([crew("06:00", "06:00", fitted(10))]);
  scenario("12", { ...numbers(r), ...group(r) });
  assert.equal(r.spans.find((x) => x.groups.length).groups[0].count.tot, 10);
});

test("сценарій 13: об'єм у фіксованій годині, об'єм у рухомій годині й максимальна годинна є трьома різними числами", () => {
  const r = calc([crew("06:00", "14:00"), showers(10, [cycle(10, "14:00"), cycle(10, "22:00")])]), fixed = r.windows.find((w) => w.from === 14 * 60).volume;
  scenario("13", { ...numbers(r), ...Object.fromEntries(S.map((s) => [`volume14.${s}`, fixed[s].value])), volumeFrom: r.volume.tot.span.from });
  // 1. Фіксоване вікно 14:00–15:00: 5,0 + 0,25. 2. Рухома година 13:45–14:45 захоплює ще 15 хв першої зміни: 5,0 + 0,75 × 0,25 + 0,25 × 0,3125.
  assert.deepEqual([fixed.tot.span.from, fixed.tot.span.to, r.volume.tot.span.from, r.volume.tot.span.to], [840, 900, 825, 885]);
  // 3. Максимальна годинна: душові й друга зміна цеху за стовпцем 4 таблиці А.5. Об'єм за середніми витратами за неї не видається.
  assert.notEqual(r.peak.hour.tot.value, r.volume.tot.value); assert.notEqual(r.peak.hour.tot.value, fixed.tot.value);
  assert.deepEqual([r.peak.second.tot.span.from, r.peak.second.tot.span.to], [840, 885]);
  for (const c of [r.peak.second.tot, r.peak.hour.tot]) assert.ok(c.flags.includes("edge-low"));
  // О 14:00 склад споживачів змінюється: 2,38 + 5 = 7,38 могло б бути більше, тому годинна є частковою, а секундна повна.
  assert.deepEqual(reasons(r.peak.second.tot), []); assert.equal(r.peak.hour.tot.state, "partial"); assert.deepEqual(r.peak.hour.tot.missing.map((m) => m.reason), ["mixed"]); near(mixedOf(r.peak.hour.tot).upper, 7.38, "оцінка");
  near(r.daily.maximum.tot.value, 4.5 * 1.53 + 10, "сума максимальних добових груп: душові без Kd");
});

const BOUNDARY = JSON.parse(read("tests/data/water-consumption-boundary.json"));
const mixedOf = (cell) => cell.missing.find((m) => m.reason === "mixed");

test("граничні приклади: ядро, ручний розрахунок і незалежна програма дають ті самі числа", () => {
  assert.equal(BOUNDARY.length, 24);
  for (const c of BOUNDARY) {
    const r = solved(c), found = { mean: r.daily.average, max: r.daily.maximum, average: r.average, intensity: r.intensity, volume: r.volume, second: r.peak.second, hour: r.peak.hour, min: r.minimum, fixed: r.windows.find((w) => w.from === c.window)?.volume };
    assert.equal(r.errors.length, 0, c.name);
    for (const [key, value] of Object.entries(c.manual)) near(key === "upper" ? mixedOf(r.peak.hour.tot)?.upper ?? null : found[key].tot.value ?? 0, value, `${c.name}, вручну, ${key}`, 1e-9);
    for (const [key, streams] of Object.entries(c.expected)) for (const s of S) {
      if (key === "upper") { near(mixedOf(r.peak.hour[s])?.upper ?? null, streams[s][0], `${c.name}, оцінка, ${s}`, 1e-9); continue; }
      near(found[key][s].value ?? 0, streams[s][0] ?? 0, `${c.name}, ${key}, ${s}`, 1e-9); assert.deepEqual([...new Set(reasons(found[key][s]))].filter((x) => x !== "none").sort(), streams[s][1], `${c.name}, ${key}, ${s}`);
    }
  }
});

test("табличний максимум за часткою години не ділиться, а неповноту названо", () => {
  // Перетин 30 хв: повний табличний максимум спільного складу 1,9825, першої зміни 1,5675. Середнього між ними, 1,775, бути не може.
  const at = (second) => calc([crew("06:00", second, fitted(10))]).peak.hour.tot, half = at("13:30"), full = at("13:00");
  near(half.value, 1.5675, "визначене"); assert.equal(half.state, "partial"); assert.deepEqual(reasons(half), ["mixed"]);
  near(mixedOf(half).upper, 1.9825, "оцінка"); assert.equal(mixedOf(half).at, 13 * 60 + 30);
  near(full.value, 1.9825, "рівно година"); assert.deepEqual([full.missing.length, full.span.from, full.span.to], [0, 780, 840]);
  // Без перетину й без інших споживачів більшого числа бути не може: результат повний.
  const apart = at("14:00"); near(apart.value, 1.5675, "зміни підряд"); assert.equal(apart.missing.length, 0);
  // Та сама група двома рядками, один після одного: складу не змінено.
  const two = calc([consumer(SHOP, 100, { start: "06:00", hours: 8, ...fitted(10) }), consumer(SHOP, 100, { start: "14:00", hours: 8, ...fitted(10) })]).peak.hour.tot;
  assert.equal(two.missing.length, 0); near(two.value, 1.5675, "два рядки");
  // Менше години роботи: повної години немає, числа не вигадано.
  const short = calc([custom(100, 5, 2, 0.5, { start: "10:00" })]);
  assert.deepEqual([short.peak.hour.tot.value, short.peak.hour.tot.state], [null, "undefined"]); near(short.volume.tot.value, 0.5, "об'єм"); assert.ok(short.peak.second.tot.value > 0);
  // Тепло за максимальною годинною успадковує неповноту.
  assert.deepEqual(calc([crew("06:00", "13:30", fitted(10))]).heat.hour.missing.map((m) => m.reason), ["mixed"]);
});

test("перелік вікон достатній: перебір усієї доби з кроком 10 секунд більшого об'єму не знаходить", () => {
  const cover = (e, from) => (e.start === null ? Math.min(60, e.length) : [-1440, 0, 1440].reduce((sum, k) => sum + Math.max(0, Math.min(from + 60, e.start + k + e.length) - Math.max(from, e.start + k)), 0));
  for (const c of [...BOUNDARY, ...JSON.parse(read("tests/data/water-consumption-reference.json")).slice(0, 25)]) {
    const r = solved(c), { consumers, showers: baths, steady } = r.entries;
    // Кожна подія: рівномірна витрата, м³/год, і час. Іншого, ніж у ядрі, поділу на проміжки тут немає.
    const events = [...consumers.flatMap((e) => e.events.map((x) => [x, x.rate.tot])), ...baths.flatMap((e) => e.events.map((x, i) => [x, e.cycles[i].V.tot * 60 / x.length])), ...steady.filter((e) => e.peak).flatMap((e) => e.events.map((x) => [x, e.rate.tot]))];
    let best = 0; for (let i = 0; i < 8640; i++) best = Math.max(best, events.reduce((sum, [x, rate]) => sum + rate * cover(x, i / 6) / 60, 0));
    near(r.volume.tot.value, best, c.name ?? JSON.stringify(c.items.map((x) => x.kind)), 1e-9);
  }
});

test("сценарії 15–17: гарячий цех, коефіцієнт III району без округлення, район без норм", () => {
  const hot = calc([consumer(HOT_SHOP, 100)]);
  scenario("15", { ...numbers(hot), ...group(hot) });
  assert.equal(hot.peak.second.hot.state, "ok", "рівно 4 л/год ще в таблиці");
  near(calc([consumer(HOT_SHOP, 100)], { climate: "3" }).daily.average.tot.value, 4.5, "для гарячого цеху коефіцієнт 1,00");
  const cold = calc([consumer(SHOP, 100)], { climate: "3" });
  scenario("16", { ...numbers(cold), norm: cold.entries.consumers[0].norm.tot });
  near(calc([showers(10, [cycle(10)])], { climate: "4" }).daily.average.tot.value, 5.5, "душові 1,10");
  assert.equal(calc([consumer(SHOP, 100)], { climate: null }).stopped, "climate");
  assert.equal(calc([pool(100)], { climate: null }).stopped, null, "без кліматичних норм район не потрібен");
});

test("сценарії 19 і 20: одній групі бракує T; порожня клітинка А.5 має причину", () => {
  const r = calc([consumer(SHOP, 100, fitted(10)), custom(5, 60, 24, null)]);
  near(r.daily.average.tot.value, 2.8, "середня добова повна"); assert.equal(r.daily.average.tot.missing.length, 0);
  for (const c of [r.daily.maximum.tot, r.peak.second.tot, r.peak.hour.tot, r.minimum.tot, r.average.tot]) { assert.equal(c.state, "partial"); assert.deepEqual(reasons(c), ["T"]); }
  near(r.peak.second.tot.value, 1.16, "відома частина");
  const empty = calc([custom(8000, 31, 10, 1)]);
  assert.deepEqual([empty.peak.second.tot.value, empty.peak.second.tot.state, reasons(empty.peak.second.tot)], [null, "undefined", ["empty"]]);
  assert.deepEqual(reasons(empty.daily.maximum.tot), ["kd-empty"]);
});

test("сценарій 21: житло саме за А.6–А.9, разом з іншими за А.5", () => {
  const house = calc([consumer(6, 1000)]), mixed = calc([consumer(6, 1000), consumer(SHOP, 1)]);
  scenario("21", { "house.second": house.peak.second.tot.value, "house.Qmax": house.daily.maximum.tot.value, "mixed.second": mixed.peak.second.tot.value, "mixed.Qmax": mixed.daily.maximum.tot.value });
  assert.deepEqual([house, mixed].map((r) => r.spans[0].groups[0].method), ["А.9", "А.5"]);
  // Норми різні: спільної таблиці А.6–А.9 немає.
  assert.equal(calc([consumer(5, 300), consumer(6, 200)]).spans[0].groups[0].method, "А.5");
});

test("А.5: межі, порожні клітинки, інтерполяція без виходу за таблицю", () => {
  const t = data.a5.total_ls, at = (q, n, key = "total_ls") => water.a5(data, key, q, n);
  for (const key of Object.keys(data.a5)) data.a5[key].n.forEach((n, i) => data.a5[key].q.forEach((q, j) => assert.equal(at(q, n, key).value, data.a5[key].v[i][j], `${key} ${n} ${q}`)));
  // Р-1: поза межами береться крайній стовпець і про це є позначка; рівно 4 і рівно 80 є звичайними числами таблиці.
  const row = t.v[t.n.indexOf(100)];
  assert.deepEqual([3.9999, 4, 80, 80.001].map((q) => [at(q, 100).reason, at(q, 100).limit ?? null, at(q, 100).value]), [[null, 4, row[0]], [null, null, row[0]], [null, null, row.at(-1)], [null, 80, row.at(-1)]]);
  // Між рядками крайній стовпець теж інтерполюється; відсутній рядок лишається причиною, а не числом.
  near(at(1, 175).value, (t.v[t.n.indexOf(150)][0] + t.v[t.n.indexOf(200)][0]) / 2, "стовпець 4 між рядками", 1e-10);
  assert.deepEqual([at(3, 18001), at(300, 18001)].map((x) => [x.value, x.reason]), [[null, "count-high"], [null, "count-high"]]);
  assert.deepEqual([at(10, 18000).reason === "count-high", at(10, 18001).reason, at(10, 0).reason, at(10, 1.5).reason], [false, "count-high", "count", "count"]);
  // Середина між вузлами в обох напрямках.
  const v = (n, q) => t.v[t.n.indexOf(n)][t.q.indexOf(q)];
  near(at(7, 175).value, (v(150, 6) + v(150, 8) + v(200, 6) + v(200, 8)) / 4, "чотири вузли", 1e-10);
  const corner = data.a5.total_ls.v.at(-1).indexOf(null);
  if (corner > 0) assert.equal(at((t.q[corner - 1] + t.q[corner]) / 2, 18000).reason, "empty");
});

test("сумнівні клітинки А.5 і А.8: обидва числа видно, якщо клітинка справді використана", () => {
  const at = (q, n, key) => water.a5(data, key, q, n);
  for (const d of data.doubts.filter((x) => x.table === "А.5")) {
    const r = at(d.q, d.n, d.key);
    assert.equal(r.value, d.library); assert.equal(r.doubts.length, 1); assert.equal(r.doubts[0].other, d.dbn === d.library ? null : d.dbn);
  }
  assert.equal(data.doubts.length, 28);
  // А.7 і А.9: по одній клітинці, позначка лише біля того потоку й одиниці, де це число використано.
  const marked = (code, qty) => { const g = calc([consumer(code, qty)]).spans[0].groups[0]; return S.flatMap((s) => ["ls", "m3h"].filter((u) => g[u][s].doubts?.length).map((u) => `${g.method} ${s} ${u} ${g[u][s].value}`)); };
  assert.deepEqual(marked(6, 1200), ["А.9 tot m3h 23.4"]); assert.equal(marked(6, 1300).length, 1); assert.deepEqual(marked(6, 1400), []);
  assert.deepEqual([water.house(data, 210, 640).values[5], water.house(data, 210, 640).doubts[0].key, water.house(data, 210, 720).doubts.length], [8.36, "cold_m3h", 0]);
  // Рядок N = 16 000 холодної води, л/с, надруковано таким самим, як N = 14 000: число те саме, але із застереженням.
  assert.deepEqual([at(10, 16000, "cold_ls").value, at(10, 14000, "cold_ls").value, at(10, 14000, "cold_ls").doubts.length, at(10, 15000, "cold_ls").doubts.length], [67.2, 67.2, 0, 1]);
  assert.equal(at(35, 50, "cold_m3h").doubts.length, 0);
  // П'ять клітинок Р-6 тепер надруковані числа ДБН: іншого числа поруч немає, застереження про аномальний ряд лишилося для чотирьох.
  const [low, high] = [60, 70].map((n) => data.a5.cold_m3h.v[data.a5.cold_m3h.n.indexOf(n)][data.a5.cold_m3h.q.indexOf(35)]), between = at(35, 65, "cold_m3h");
  assert.equal(low, 5.58); near(between.value, (5.58 + high) / 2, "між N = 60 і 70", 1e-9); assert.deepEqual([between.doubts.length, between.doubts[0].other], [1, null]);
  assert.deepEqual([water.house(data, 250, 1).values[3], water.house(data, 250, 1).doubts[0].other, water.house(data, 250, 4).doubts.length, water.house(data, 250, 2).doubts[0].inner], [9.35, 0.35, 0, true]);
});

test("Kd і kmin: межі рядків і стовпців", () => {
  const kd = (q, n) => water.kdFor(data, q, n).value;
  assert.deepEqual([kd(9.99, 49), kd(10, 49), kd(10, 50), kd(80, 200), kd(80.01, 200), kd(31, 5001), kd(5, 50001)], [1.77, 1.61, 1.44, 1.13, 1.1, null, null]);
  assert.equal(water.kdFor(data, 31, 5001).reason, "kd-empty"); assert.equal(water.kdFor(data, 5, 50001).reason, "kd-count");
  assert.equal(kd(0.1 + 0.2 + 9.7, 49), 1.61, "похибка двійкових дробів не зсуває межу");
  assert.deepEqual([1, 1.1, 3, 3.01, 0.99].map((x) => water.kminFor(data, x)), [1, 0.87, 0.04, 0.02, null]);
});

test("люди, страви й кілограми не потрапляють у спільний знаменник; прилади окремо від людей", () => {
  const r = calc([consumer(SHOP, 100), consumer(50, 1000), custom(5, 60, 24, 8, { unit: "зміна обладнання" }), consumer(HOT_SHOP, 50, fitted(10))]);
  assert.deepEqual(r.daily.parts.map((p) => p.key).sort(), ["N", "U:people", "U:зміна обладнання", "U:кг сухої білизни"].sort());
  assert.equal(r.daily.several, true);
  assert.ok(r.daily.maximum.tot.flags.includes("daily-sum"));
  // Людина з А.1 і людина з А.2 рахуються разом.
  assert.equal(calc([consumer(6, 100), consumer(SHOP, 100)]).daily.parts.length, 1);
});

test("прилади за А.3 беруть участь у піку, але добового об'єму не мають", () => {
  const r = calc([fixtures("residential", { 1: 10 })]);
  near(r.average.tot.value, 0.1, "10 мийок × (4 + 6) л/год"); near(r.average.hot.value, 0.06, "гаряча");
  assert.deepEqual(reasons(r.daily.average.tot), ["a3-daily"]);
  near(r.peak.second.tot.value, water.a5(data, "total_ls", 10, 10).value, "А.5 за N = 10 і 10 л/год", 1e-10);
});

test("помилки введення названі й не блокують інших", () => {
  const field = (x) => calc([x]).errors[0]?.problems.map((p) => p.field) ?? [];
  assert.deepEqual(field(consumer(SHOP, 10, { shifts: [shift(5), shift(5, "08:00")] })), ["shifts"]);
  assert.deepEqual(field(consumer(SHOP, 10, { start: "25:00" })), ["start"]);
  assert.deepEqual(field(consumer(SHOP, 10, fitted(0))), ["n"]);
  assert.deepEqual(field(consumer(SHOP, 10, fitted(5, 0))), ["n"], "гаряча вода без приладів гарячої");
  assert.deepEqual(field(showers(10, [cycle(11)])), ["cycles"]);
  assert.deepEqual(field(showers(10, [cycle(10, "14:00"), cycle(10, "14:30")])), ["cycles"], "ті самі сітки двічі одночасно");
  assert.deepEqual(field(showers(10, [cycle(5, "14:00"), cycle(5, "14:30")])), []);
  // Нуль, від'ємне й нечислове не приймаються; порожнє поле (null) означає «не визначено».
  for (const s of S) for (const wrong of [0, -0.1, NaN, Infinity, "0,2"]) assert.deepEqual(field(showers(10, [cycle(10)], { q0: { ...water.SHOWER.q0, [s]: wrong } })), ["q0"], `${s} = ${wrong}`);
  assert.deepEqual(field(showers(10, [cycle(10, null, 45, 11)])), ["cycles"], "одночасно більше, ніж установлено");
  assert.deepEqual(field(watering(60, 100, 1, { norm: 7 })), ["norm"]);
  assert.deepEqual(field(watering(59, 100, 2, { minutes: 60, starts: ["06:00", "06:30"] })), ["starts"]);
  assert.deepEqual(field(pool(0)), ["volume"]);
  assert.deepEqual(field(consumer(6, 40001)), ["qty"]);
});

test("незалежна програма: 160 випадкових об'єктів, усі числа й причини", () => {
  const cases = JSON.parse(read("tests/data/water-consumption-reference.json"));
  assert.equal(cases.length, 160);
  for (const [i, c] of cases.entries()) {
    const r = solved(c);
    assert.deepEqual([r.stopped, r.errors.length], [null, 0], `об'єкт ${i}`);
    const found = { mean: r.daily.average, max: r.daily.maximum, average: r.average, intensity: r.intensity, volume: r.volume, second: r.peak.second, hour: r.peak.hour, min: r.minimum };
    // Довідкова оцінка для години зі зміною складу: лише там, де через неї результат неповний.
    for (const s of S) near(r.peak.hour[s].missing.find((m) => m.reason === "mixed")?.upper ?? null, c.expected.upper[s][0], `об'єкт ${i}, оцінка, ${s}`, 1e-9);
    for (const [key, streams] of Object.entries(c.expected)) if (key !== "upper") for (const s of S) {
      const cell = found[key][s], [value, why] = streams[s], text = `об'єкт ${i}, ${key}, ${s}`;
      near(cell.value ?? 0, value ?? 0, text, 1e-9);
      assert.deepEqual([...new Set(reasons(cell))].filter((x) => x !== "none").sort(), why, text);
    }
  }
});

test("інваріанти: максимум не менший за середнє, загальна дорівнює гарячій і холодній за середнім", () => {
  for (const [i, c] of JSON.parse(read("tests/data/water-consumption-reference.json")).entries()) {
    const r = solved(c), d = r.daily.average;
    near(d.tot.value, d.hot.value + d.cold.value, `об'єкт ${i}: середня добова`, 1e-9);
    for (const s of S) {
      if (!r.daily.maximum[s].missing.length) assert.ok(r.daily.maximum[s].value >= d[s].value - 1e-9, `об'єкт ${i}: Qmax ${s}`);
      if (!r.peak.hour[s].missing.length) assert.ok(r.peak.hour[s].value >= r.volume[s].value - 1e-9, `об'єкт ${i}: година ${s}`);
      if (!r.peak.hour[s].missing.length && r.minimum[s].value !== null) assert.ok(r.minimum[s].value <= r.peak.hour[s].value + 1e-9, `об'єкт ${i}: мінімальна ${s}`);
    }
    // Порядок записів не впливає.
    same(r, solved({ ...c, items: [...c.items].reverse() }), `об'єкт ${i}, зворотний порядок`);
  }
});

test("регресія: де методика не змінилась, числа ті самі, що до цієї версії", () => {
  const names = ["second", "hour", "min", "Qmax"].flatMap((k) => S.map((s) => `${k}.${s}`)), num = (s) => (s === "—" ? null : Number(s.replace(/\s/g, "").replace(",", ".")));
  const count = { same: 0, floor: 0, min: 0, both: 0, devices: 0, units: 0, edge: 0, flows: 0 };
  for (const c of JSON.parse(read("tests/data/water-consumption-before.json"))) {
    if (c.sum !== "dbn") continue; // суму максимумів рядків прибрано рішенням Р1
    if (c.rows.some(([code]) => code === 54 || code === 45 || code >= 55)) { count.flows++; continue; } // душові, басейн і полив тепер окремі блоки
    const r = calc(c.rows.map(([code, u, T, n, nh, nc]) => consumer(code, u, { hours: T || null, ...(c.basis === "N" ? fitted(n, nh || null, nc || null) : {}) })), { climate: c.zone, residential: c.res });
    const now = numbers(r);
    names.forEach((name, i) => {
      const was = num(c.flows[i]), is = now[name], text = `${JSON.stringify(c.rows)}, район ${c.zone}, ${name}: було ${c.flows[i]}, стало ${is}`;
      // Стара версія округлювала табличні числа до сотих, а норму III і IV районів до сотих літра.
      if (was !== null && is !== null && Math.abs(was - is) <= (name.startsWith("Q") ? 0.004 * was + 0.001 : 0.0062 + 0.0051 * was)) { count.same++; return; }
      if (was === null && is === null) { count.both++; return; }
      const cell = { second: r.peak.second, hour: r.peak.hour, min: r.minimum, Qmax: r.daily.maximum }[name.split(".")[0]][name.split(".")[1]];
      // Р-1: крайній стовпець брала й стара версія, тож ці числа тепер ті самі. Але вона показувала годинну, меншу за середню; тепер це середня.
      assert.notEqual(is, null, text);
      if (c.basis === "N" && c.rows.some((x) => !x[4] || !x[5])) { count.devices++; return; } // порожні Nh, Nc тепер дорівнюють N, а не U
      if (cell.flags.includes("floor") && !name.startsWith("min")) { const mean = r.average[name.split(".")[1]].value / (name.startsWith("second") ? 3.6 : 1); assert.ok(is > was, text); near(is, mean, text, 1e-9); count.floor++; return; }
      if (name.startsWith("min")) { assert.equal(was, null, text); count.min++; return; } // раніше для одного рядка не показувалась
      if (new Set(c.rows.map(([code]) => data.byCode.get(code).unit === "страва")).size > 1) { count.units++; return; } // страви й люди більше не змішуються
      if (name.startsWith("Qmax") && [46, 48].includes(c.rows[0][0])) { count.edge++; return; } // питома рівно 20 і 80 л/год: межу зсувала похибка дробів
      assert.fail(text);
    });
  }
  assert.ok(count.same > 2900, JSON.stringify(count));
  assert.deepEqual(count, { ...count, flows: 48, edge: 3, floor: 15 });
  console.log(`  регресія: ${JSON.stringify(count)}`);
});

/* ---------- Методика 1.2, ТЗ 2.0 від 31.12.2026 ---------- */

const OBJECT = JSON.parse(read("tests/data/water-consumption-object.json")), EXCEL = JSON.parse(read("tests/data/water-consumption-excel.json"));
const ROW_KEYS = { mean: "QT", max: "Qmax", average: "qT", hour: "qhr", second: "q", min: "qmin" };
const three = (cell) => S.map((s) => cell[s].value), counts = (tot, hot, cold) => ({ n: { tot, hot, cold } });
// Числа ТЗ надруковано з трьома знаками.
const printed = (found, need, text) => found.forEach((x, i) => assert.ok(x !== null && Math.abs(x - need[i]) <= 0.0005 + 1e-9, `${text}, ${S[i]}: ${x}, а в ТЗ ${need[i]}`));
const shopA = (more = {}) => consumer(SHOP, 17, { hours: 12, start: "08:00", ...counts(7, 3, 7), ...more }), shopB = (more = {}) => consumer(SHOP, 69, { hours: 12, start: "08:00", ...counts(22, 15, 22), ...more });
const twice = (x) => ({ ...x, qty: null, hours: null, start: null, shifts: [shift(x.qty, "08:00", 12), shift(x.qty, "20:00", 12)] });

test("ТЗ 5.1 і 5.2: один цех, питома на споживача і на прилад; рядок А.5 в обох режимах за приладами", () => {
  for (const [id, specific] of [["5.1", "U"], ["5.2", "N"]]) {
    const r = calc([shopA()], { climate: "1", specific }), g = r.spans.find((x) => x.groups.length).groups[0];
    scenario(id, { ...numbers(r), ...Object.fromEntries(S.map((s) => [`specific.${s}`, g.specific[s]])) });
    assert.deepEqual([g.devices, g.count, g.basis], [{ tot: 7, hot: 3, cold: 7 }, specific === "U" ? { tot: 17, hot: 17, cold: 17 } : { tot: 7, hot: 3, cold: 7 }, specific]);
    assert.deepEqual(S.map((s) => r.daily.parts[0].max[s].kd), [1.77, 1.77, 1.77]);
  }
});

test("ТЗ 5.3: два цехи у двох змінах, окремо й разом, обидва режими; зміни після змін приладів не подвоюють", () => {
  const need = {
    U: { A: [[0.36, 0.22, 0.28], [0.3, 0.25, 0.23]], B: [[0.76, 0.585, 0.58], [0.47, 0.39, 0.36]], both: [[0.92, 0.66, 0.705], [0.53, 0.42, 0.41]], Qmax: [6.579, 2.895, 3.684], kd: 1.53 },
    N: { A: [[0.397, 0.25, 0.28], [0.332, 0.28, 0.23]], B: [[0.927, 0.596, 0.58], [0.574, 0.399, 0.36]], both: [[1.081, 0.683, 0.705], [0.629, 0.435, 0.41]], Qmax: [7.611, 3.349, 4.262], kd: 1.77 }
  };
  for (const [specific, x] of Object.entries(need)) for (const by of [(y) => y, twice]) {
    const at = (...items) => calc(items.map(by), { climate: "1", specific });
    for (const [name, r] of [["A", at(shopA())], ["B", at(shopB())], ["both", at(shopA(), shopB())]]) { printed(three(r.peak.hour), x[name][0], `${specific}, ${name}, м³/год`); printed(three(r.peak.second), x[name][1], `${specific}, ${name}, л/с`); }
  }
  for (const [specific, x] of Object.entries(need)) {
    const r = calc([twice(shopA()), twice(shopB())], { climate: "1", specific });
    printed(three(r.daily.average), [4.3, 1.892, 2.408], `${specific}, QT`); printed(three(r.daily.maximum), x.Qmax, `${specific}, Qmax`); assert.deepEqual(S.map((s) => r.daily.parts[0].max[s].kd), [x.kd, x.kd, x.kd]);
    assert.deepEqual(r.spans.map((y) => y.groups[0].devices.tot), [29, 29], "у кожній зміні ті самі прилади");
    // Той самий цех двома записами по одній зміні: перетину немає, тож максимум той самий.
    const apart = calc([shopA(), shopA({ start: "20:00" }), shopB(), shopB({ start: "20:00" })], { climate: "1", specific }); printed(three(apart.peak.hour), x.both[0], `${specific}, чотири записи`);
    // Сума рядків довідкова: 0,36 + 0,76 = 1,12 і 0,30 + 0,47 = 0,77 у режимі «споживачам», більша за спільний максимум.
    if (specific === "U") { printed(S.map((s) => r.sum.qhr[s]), [1.12, 0.805, 0.86], "сума рядків, м³/год"); printed(S.map((s) => r.sum.q[s]), [0.77, 0.64, 0.59], "сума рядків, л/с"); }
    for (const s of S) assert.ok(r.sum.qhr[s] > r.peak.hour[s].value);
  }
});

test("ТЗ 5.4: п'ять клітинок А.5 за друкованим ДБН доходять до результатів відповідних потоків", () => {
  const cells = [["cold_m3h", 60, 35, 5.58, true], ["cold_m3h", 900, 26, 34.5, true], ["total_m3h", 1500, 26, 64.2, true], ["cold_ls", 3500, 55, 73.8, true], ["total_m3h", 5000, 60, 395, false]];
  for (const [key, n, q, value, odd] of cells) {
    const t = data.a5[key], read = water.a5(data, key, q, n); assert.equal(t.v[t.n.indexOf(n)][t.q.indexOf(q)], value); assert.deepEqual([read.value, read.reason, read.doubts.length], [value, null, odd ? 1 : 0], `${key}, ${n}, ${q}`);
    // Власний споживач, у якого питома саме така: норма q · T, для холодної гаряча дорівнює нулю.
    const cold = key.startsWith("cold"), unit = key.endsWith("ls") ? "second" : "hour", r = calc([custom(n, q * 8, 0, 8)]);
    near(r.peak[unit][cold ? "cold" : "tot"].value, value, `${key}, ${n}, ${q}: результат`, 1e-12);
    assert.equal(data.doubts.some((d) => d.key === key && d.n === n && d.q === q), odd, "застереження лише для чотирьох аномальних чисел");
  }
});

test("ТЗ 5.5: межі А.5, середня замість меншої табличної, відсутню клітинку нічим не підмінено", () => {
  const one = (total, n = 1, hours = 10) => calc([custom(n, total, 0, hours)]), cell = (r, unit = "m3h") => r.spans[0].groups[0][unit].tot, t = (key, n, j) => data.a5[key].v[data.a5[key].n.indexOf(n)].at(j);
  // Рівно 4 і рівно 80 є звичайними числами таблиці, без позначок.
  for (const [total, j] of [[40, 0], [800, -1]]) { const r = one(total, 10); assert.deepEqual([cell(r).limit, cell(r).floor, r.peak.hour.tot.value, r.peak.second.tot.value], [undefined, undefined, t("total_m3h", 10, j), t("total_ls", 10, j)]); assert.ok(!r.peak.hour.tot.flags.some((f) => /edge|floor/.test(f))); }
  for (const [total, j, limit, flag] of [[39, 0, 4, "edge-low"], [801, -1, 80, "edge-high"]]) { const r = one(total, 10); assert.deepEqual([cell(r).limit, r.peak.hour.tot.value, r.peak.second.tot.value], [limit, t("total_m3h", 10, j), t("total_ls", 10, j)]); assert.ok(r.peak.hour.tot.flags.includes(flag) && r.peak.second.tot.flags.includes(flag)); assert.deepEqual(reasons(r.peak.hour.tot), []); }
  // 6000 л за 10 год на одну одиницю: середня 0,6 м³/год більша за табличні 0,52; секундна 0,6 / 3,6 = 0,1667 менша за табличну 0,99.
  const hour = one(6000); assert.deepEqual([cell(hour).floor, cell(hour).table, hour.peak.hour.tot.value, cell(hour, "ls").floor, hour.peak.second.tot.value], [true, 0.52, 0.6, undefined, 0.99]);
  // Захист для секундної окремий: 60 000 л за 10 год, середня 6 м³/год, тобто 1,6667 л/с, більша за 0,99.
  const both = one(60000); assert.deepEqual([cell(both, "ls").floor, cell(both, "ls").table], [true, 0.99]); near(both.peak.second.tot.value, 6 / 3.6, "секундна не нижча за середню", 1e-9); assert.ok(both.peak.second.tot.flags.includes("floor"));
  for (const r of [hour, both]) near(r.minimum.tot.value, r.average.tot.value, "Kmax = 1, тож мінімальна дорівнює середній", 1e-9);
  // Порожня клітинка таблиці або рядок за її межами: причина, а не середня витрата.
  const empty = calc([custom(8000, 31, 0, 1)]), many = calc([custom(18001, 30, 0, 10)]);
  assert.deepEqual([empty.peak.second.tot.value, reasons(empty.peak.second.tot), many.peak.second.tot.value, reasons(many.peak.hour.tot)], [null, ["empty"], null, ["count-high"]]);
});

test("ТЗ, Р-2 і 5.6: групові душові без Kd, решта методики та сама", () => {
  const ten = calc([showers(10, [cycle(10)])]); assert.deepEqual([three(ten.daily.average), three(ten.daily.maximum)], [[5, 2.7, 2.3], [5, 2.7, 2.3]]); assert.equal(ten.daily.parts[0].max.tot.kd, null);
  for (const minutes of [30, 45, 60, 90, null]) for (const used of [10, 6]) for (const together of [null, 3]) {
    const r = calc([showers(10, [cycle(used, "14:00", minutes, together)])]), c = r.entries.showers[0].cycles[0], n = together ?? used;
    S.forEach((s, i) => { const V = [0.5, 0.27, 0.23][i] * used; near(r.daily.maximum[s].value, V, "Qmax = QT", 1e-9); near(r.peak.second[s].value, [0.2, 0.14, 0.14][i] * n, "секундна", 1e-12);
      if (minutes) { near(c.rate[s], V * 60 / minutes, "інтенсивність", 1e-9); near(r.peak.hour[s].value, V * Math.min(1, 60 / minutes), "об'єм за годину", 1e-9); } });
  }
  // Разом із цехом Kd діє лише для цеху.
  const r = calc([crew("06:00", "14:00"), showers(10, [cycle(10, "14:00")])]); near(r.daily.maximum.tot.value, 4.5 * 1.53 + 5, "цех із Kd, душові без нього");
});

test("ТЗ, Р-3: головний перемикач, «окремо для кожного», N = U без введених приладів", () => {
  const items = () => [consumer(SHOP, 100, { hours: 8, ...counts(4, 3, 4) }), consumer(27, 40, { hours: 8, basis: "N", ...counts(12, null, null) }), consumer(SHOP, 30, { hours: 8 })];
  const U = calc(items(), { specific: "U" }), N = calc(items(), { specific: "N" }), each = calc(items());
  // Споживачам: одна група, знаменник 170 осіб, рядок А.5 за 4 + 12 + 30 приладами (без введених N = U).
  assert.deepEqual([U.spans[0].groups.length, U.spans[0].groups[0].count, U.spans[0].groups[0].devices], [1, { tot: 170, hot: 170, cold: 170 }, { tot: 46, hot: 45, cold: 46 }]);
  // Приладам: одна група, знаменником є самі прилади.
  assert.deepEqual([N.spans[0].groups.length, N.spans[0].groups[0].count, N.spans[0].groups[0].devices], [1, { tot: 46, hot: 45, cold: 46 }, { tot: 46, hot: 45, cold: 46 }]);
  // Окремо: різні основи разом не групуються, а їхні максимуми додаються.
  assert.deepEqual(each.spans[0].groups.map((g) => [g.basis, g.count.tot, g.devices.tot]).sort(), [["N", 12, 12], ["U", 130, 34]]);
  near(each.peak.hour.tot.value, each.spans[0].groups.reduce((sum, g) => sum + g.m3h.tot.value, 0), "сума груп");
  // Kd за обраною основою: 170 осіб і 2,83 л/год дають 1,53; 46 приладів і 10,46 л/год дають 1,61.
  near(U.daily.parts[0].max.tot.specific, (2.5 + 0.6 + 0.75) / 8 * 1000 / 170, "питома на споживача"); near(N.daily.parts[0].max.tot.specific, (2.5 + 0.6 + 0.75) / 8 * 1000 / 46, "питома на прилад");
  assert.deepEqual([U, N].map((r) => r.daily.parts[0].max.tot.kd), [1.53, 1.61]);
  for (const r of [U, N, each]) near(r.daily.average.tot.value, 3.85, "середня добова від перемикача не залежить");
  // Без приладів режими дають те саме: N = U.
  same(calc([consumer(SHOP, 100, { hours: 8 })], { specific: "U" }), calc([consumer(SHOP, 100, { hours: 8 })], { specific: "N" }), "N = U");
  // Люди й страви у режимі «споживачам» не змішуються, а прилади є спільною одиницею.
  const mixed = [consumer(SHOP, 100, { hours: 8, ...counts(10, 10, 10) }), consumer(29, 400, { hours: 8, ...counts(20, 20, 20) })];
  assert.deepEqual([calc(mixed, { specific: "U" }).spans[0].groups.length, calc(mixed, { specific: "N" }).spans[0].groups.length], [2, 1]);
});

test("ТЗ, Р-4: рядки зведеної таблиці, їхня сума, тепло і стоки збігаються з незалежною програмою (160 об'єктів і 8 варіантів знеособленого)", () => {
  let compared = 0;
  const equal = (got, need, text) => { compared++; near(got ?? 0, need ?? 0, text, 1e-9); };
  for (const [i, c] of [...JSON.parse(read("tests/data/water-consumption-reference.json")), ...OBJECT].entries()) {
    const r = solved(c), text = c.name ?? `об'єкт ${i}`, { more } = c;
    for (const [j, item] of c.items.entries()) {
      const row = r.rows.find((x) => x.id === item.id), need = more.rows[j];
      for (const [key, own] of Object.entries(ROW_KEYS)) for (const s of S) equal(row[own][s], need[key][s], `${text}, рядок ${j}, ${own}, ${s}`);
      [row.heatT, row.heatHr].forEach((x, k) => equal(x, need.heat[k], `${text}, рядок ${j}, тепло`));
    }
    for (const [key, own] of Object.entries(ROW_KEYS)) for (const s of S) equal(r.sum[own][s], more.sum[key][s], `${text}, сума, ${own}, ${s}`);
    [r.sum.heatT, r.sum.heatHr].forEach((x, k) => equal(x, more.sum.heat[k], `${text}, сума, тепло`));
    [r.heat.average.full.winter, r.heat.hour.full.winter].forEach((x, k) => equal(x, more.heat[k], `${text}, тепло об'єкта`));
    assert.equal(r.drain === null, more.drain === null, text);
    if (more.drain) { equal(r.drain.ls, more.drain.ls, `${text}, стоки`); equal(r.drain.q0, more.drain.q0, `${text}, прилад`); for (const k of ["average", "maximum", "hour"]) equal(r.drain[k].value, more.drain[k], `${text}, стоки, ${k}`); }
  }
  assert.ok(compared > 14000, String(compared));
});

test("ТЗ 5.7: кількість страв за формулою і введена власноруч, 898 і 1150", () => {
  const food = { seats: 48, m: 2, hours: 24, psi: 0.3 }, hall = (code, more) => consumer(code, null, { ...counts(200, 200, 200), ...more });
  for (const [code, qty, norm] of [[29, 898, 12], [30, 1150, 10]]) {
    const own = calc([hall(code, { qty, hours: 24 })], { climate: "1", specific: "U" }), auto = calc([hall(code, { food, qty: 1521 })], { climate: "1", specific: "U" });
    // Примітка 6 до А.2: 2,2 · 48 · 2 · 24 · 0,3 = 1520,64, тобто 1521.
    for (const [r, U] of [[own, qty], [auto, 1521]]) {
      const g = r.spans[0].groups[0], [row] = r.rows;
      assert.deepEqual([r.errors.length, r.entries.consumers[0].people, g.count.tot, g.devices.tot, row.read.count.tot], [0, U, U, 200, U]);
      near(r.daily.average.tot.value, U * norm / 1000, "середня добова", 1e-9); near(r.average.tot.value, U * norm / 24000, "середня годинна", 1e-9); near(g.specific.tot, norm / 24, "питома", 1e-9);
      near(r.peak.hour.tot.value, 4.23, "рядок 200, стовпець 4", 1e-12); near(r.peak.second.tot.value, 1.78, "рядок 200, стовпець 4", 1e-12);
    }
    // На прилад питома вже залежить від кількості страв.
    near(calc([hall(code, { qty, hours: 24 })], { climate: "1", specific: "N" }).spans[0].groups[0].specific.tot, qty * norm / 24 / 200, "питома на прилад", 1e-9);
  }
  // Введена кількість діє й тоді, коли T не задано, і нуль за страви не приймається.
  for (const qty of [null, 0, -5, 10.5]) { const bad = calc([hall(29, { qty, hours: 8 })]); assert.equal(bad.errors[0].problems[0].field, "qty"); assert.match(bad.errors[0].problems[0].text, /кількість страв/); }
});

test("ТЗ 5.8: температура гарячої води, відсоток і довжини труб не додаються одне до одного", () => {
  const item = () => [consumer(SHOP, 100, fitted(10))], at = (heat) => { const { heat: h } = calc(item(), { heat }); return [h.hour.bare.winter, h.hour.full.winter].map((x) => x / h.hour.q * 0.66); };
  for (const [heat, bare, full] of [[{ loss: "percent", percent: 0 }, 38.28, 38.28], [{ loss: "percent", percent: 10 }, 38.28, 42.108], [{ hot: 60, loss: "percent", percent: 0 }, 42.108, 42.108]]) { const x = at(heat); near(x[0], bare, "без втрат", 1e-12); near(x[1], full, "з втратами", 1e-12); }
  const pipes = calc(item(), { heat: { loss: "pipes", percent: 20, lengthK: 200, lengthS: 300 } }).heat, percent = calc(item(), { heat: { loss: "percent", percent: 20, lengthK: 200, lengthS: 300 } }).heat;
  near(pipes.hour.full.winter - pipes.hour.bare.winter, 4.3, "лише довжини", 1e-9); near(percent.hour.full.winter, percent.hour.bare.winter * 1.2, "лише відсоток", 1e-12); assert.equal(percent.kw, 0);
  for (const heat of [{ percent: 21, loss: "percent" }, { percent: -1, loss: "percent" }, { hot: 5 }, { hot: 4, winter: 5 }]) assert.equal(calc(item(), { heat }).heat.valid, false, JSON.stringify(heat));
  // Втрати труб у сумі рядків один раз, у самих рядках їх немає; відсоток є в кожному рядку.
  const two = (heat) => calc([shopA(), shopB(), showers(5, [cycle(5, "20:00")])], { climate: "1", specific: "U", heat });
  const a = two({ loss: "pipes", lengthK: 200, lengthS: 300 }), b = two({ loss: "pipes" }), c = two({ loss: "percent", percent: 10 });
  a.rows.forEach((x, i) => { near(x.heatHr, b.rows[i].heatHr, "рядок без втрат", 1e-12); near(c.rows[i].heatHr, b.rows[i].heatHr * 1.1, "рядок із відсотком", 1e-12); });
  near(a.sum.heatHr - b.sum.heatHr, 4.3, "сума рядків", 1e-9); near(a.heat.hour.full.winter - b.heat.hour.full.winter, 4.3, "об'єкт", 1e-9); near(c.sum.heatHr, b.sum.heatHr * 1.1, "сума з відсотком", 1e-9);
});

test("ТЗ 5.9: оцінка стоків, межі 8 л/с немає, полив і басейн не входять", () => {
  const at = (items, more = {}) => calc(items, { climate: "1", specific: "U", ...more }).drain, two = () => [twice(shopA()), twice(shopB())], d = at(two());
  assert.deepEqual([d.code, d.q0], [8, 1.6]); near(d.second.value, 0.53, "вода", 1e-12); near(d.ls, 2.13, "0,53 + 1,6", 1e-12);
  // Прилад додається завжди: і до малої витрати, і до більшої за 8 л/с.
  const big = at([consumer(SHOP, 5000, { hours: 8 })]); assert.ok(big.second.value > 8); near(big.ls, big.second.value + 1.6, "понад 8 л/с", 1e-12);
  const fixture = data.fixtures.find((f) => f.drain !== null && f.drain !== 1.6), other = at(two(), { drain: fixture.code }); near(other.ls, 0.53 + fixture.drain, "інший прилад", 1e-12);
  const wet = at([...two(), pool(500), watering(60, 1000, 1, { minutes: 60 })]); near(wet.ls, d.ls, "полив і басейн у стоки не входять", 1e-12); assert.equal(wet.excluded.length, 2);
  for (const k of ["average", "maximum", "hour"]) near(wet[k].value, d[k].value, k, 1e-12);
  assert.equal(at([pool(500)]), null);
});

test("ТЗ, розділ 7: вихідні дані методик 1.0 і 1.1 читаються з тим самим змістом", () => {
  const old = (items) => ({ climate: "2", site: null, residential: "A6A9", heat: { winter: 5, summer: 15, lossK: 11, lossS: 7, lengthK: 40, lengthS: null }, items });
  const up = (...items) => { const x = water.upgrade(old(items)); return [x.specific, x.heat.loss, x.heat.hot, x.heat.summer, x.drain]; };
  assert.deepEqual(up(consumer(SHOP, 10)), ["U", "pipes", 55, null, 8]); assert.deepEqual(up(consumer(SHOP, 10, fitted(5))), ["N", "pipes", 55, null, 8]);
  assert.deepEqual(up(consumer(SHOP, 10, fitted(5)), consumer(SHOP, 10)), ["each", "pipes", 55, null, 8]); assert.deepEqual(up(showers(5, [cycle(5)])), ["U", "pipes", 55, null, 8]);
  const now = water.upgrade(old([consumer(SHOP, 10)])); assert.equal(water.upgrade(now), now, "нове не змінюється");
});

test("ТЗ, розділ 6: знеособлений об'єкт з Excel; рядки ті самі, відрізняються лише душові", () => {
  assert.equal(OBJECT.length, 8);
  for (const c of OBJECT.filter((x) => x.specific === "U" && x.meals === "own")) {
    const r = solved(c); assert.equal(r.errors.length, 0);
    for (const row of r.rows) {
      const need = EXCEL.rows[row.id], book = row.kind === "showers";
      // Книга округлює кожну дію: добові й табличні до 0,01, середні годинні й мінімальні до 0,001, а Qmax множить уже округлену QT на Kd.
      for (const [key, by] of [["QT", 0.0051], ["qT", 0.00105], ["qmin", 0.00055], ["qhr", 0.0051], ["q", 0.0051]]) S.forEach((s, i) => {
        if (book && key !== "QT") return;
        assert.ok(Math.abs(row[key][s] - need[key][i]) <= by, `${row.name}, ${key}, ${s}: ${row[key][s]}, у книзі ${need[key][i]}`);
      });
      if (!book) S.forEach((s, i) => { assert.equal(row.kd[s], need.kd[i], `${row.name}, Kd`); assert.ok(Math.abs(row.Qmax[s] - need.Qmax[i]) <= 0.005 * need.kd[i] + 0.0051, `${row.name}, Qmax, ${s}`); });
      if (!book) assert.ok(Math.abs(row.heatHr - need.heat[1]) <= 0.005 * 1.16 * 55 * 1.1 + 0.0051, `${row.name}, тепло`);
    }
    // Душові: ТЗ залишило методику довідника. Різниця сум дорівнює різниці цього рядка.
    const bath = r.rows.find((x) => x.kind === "showers"), book = EXCEL.rows.p11;
    assert.deepEqual([S.map((s) => +bath.qhr[s].toFixed(6)), S.map((s) => +bath.q[s].toFixed(6)), S.map((s) => +bath.Qmax[s].toFixed(6))], [[5.5, 2.97, 2.53], [2.2, 1.54, 1.54], [5.5, 2.97, 2.53]]);
    for (const [key, by] of [["QT", 0.05], ["Qmax", 0.12], ["qhr", 0.02], ["q", 0.02]]) S.forEach((s, i) => assert.ok(Math.abs(r.sum[key][s] - bath[key][s] - (EXCEL.sum[key][i] - book[key][i])) <= by, `сума без душових, ${key}, ${s}`));
  }
});

test("доповнення до ТЗ: душові за таблицями А.4 і А.5 на вибір; рядок збігається з Excel, крім години", () => {
  const base = OBJECT.find((x) => x.specific === "U" && x.meals === "own" && !x.timed), bath = base.items.find((x) => x.kind === "showers"), nets = consumer(54, 11, { id: bath.id, title: "Душові", hours: 1 });
  const r = solved({ ...base, items: base.items.map((x) => (x === bath ? nets : x)) }), row = r.rows.find((x) => x.id === bath.id), book = EXCEL.rows.p11;
  assert.equal(r.errors.length, 0);
  // T = 1 год, як у книзі. Книга округлює до 0,01; kd 1,10 за таблицею А.4 для 11 сіток і понад 80 л/год.
  for (const [key, by] of [["QT", 0.0051], ["Qmax", 0.0051], ["qT", 0.0051], ["q", 0.0051]]) S.forEach((s, i) => assert.ok(Math.abs(row[key][s] - book[key][i]) <= by, `${key}, ${s}: ${row[key][s]}, у книзі ${book[key][i]}`));
  S.forEach((s, i) => { assert.equal(row.kd[s], book.kd[i]); assert.equal(+row.read.specific[s].toFixed(6), book.specific[i]); });
  assert.ok(Math.abs(row.heatT - book.heat[0]) < 0.01, "тепло за середньою годинною");
  // Година: у книзі табличні 2,40 / 2,40 / 2,05, але за цю годину проходить 5,5 / 2,97 / 2,53 м³. Діє правило Р-1 «не менше середньої», табличне число лишається у знімку.
  assert.deepEqual(S.map((s) => +row.qhr[s].toFixed(6)), [5.5, 2.97, 2.53]);
  S.forEach((s, i) => assert.ok(Math.abs(row.read.table.m3h[s] - book.qhr[i]) <= 0.0051 && row.flags.includes("floor") && row.flags.includes("edge-high")));
  // Решта рядків та сама, що й зі способом за довідником; сума рядків збігається з книгою, крім години.
  const other = solved(base); for (const x of other.rows) if (x.id !== bath.id) assert.deepEqual(r.rows.find((y) => y.id === x.id), x);
  for (const [key, by] of [["QT", 0.05], ["Qmax", 0.12], ["q", 0.02]]) S.forEach((s, i) => assert.ok(Math.abs(r.sum[key][s] - EXCEL.sum[key][i]) <= by, `сума, ${key}, ${s}`));
});

test("доповнення до ТЗ: душові за таблицями мають свою групу, T не менше години, баки за п. 15.2; спосіб за довідником не змінився", () => {
  const nets = (qty, more) => consumer(54, qty, more), texts = (x) => water.check(x, data).map((y) => y.text).join(" ");
  assert.match(texts(nets(11, { hours: 0.75 })), /не менша за 1 год/); assert.match(texts(nets(null, { shifts: [shift(11, "16:00", 1), shift(11, "00:00", 0.5)] })), /не менша за 1 год/); assert.equal(texts(nets(11, { hours: 1 })), "");
  // Без T максимуми не вигадано.
  assert.deepEqual([calc([nets(11)]).peak.hour.tot.value, reasons(calc([nets(11)]).peak.hour.tot)], [null, ["T"]]);
  // Люди й сітки не змішуються: числа груп додано.
  const shop = consumer(SHOP, 100, fitted(10)), both = calc([shop, nets(11, { hours: 1 })]), a = calc([shop]), b = calc([nets(11, { hours: 1 })]);
  for (const s of S) { near(both.peak.second[s].value, a.peak.second[s].value + b.peak.second[s].value, s); near(both.daily.maximum[s].value, a.daily.maximum[s].value + b.daily.maximum[s].value, s); }
  for (const specific of ["U", "N"]) { const x = calc([shop, nets(11, { hours: 1 })], { specific }); assert.equal(x.spans[0].groups.length, 2, specific); near(x.peak.hour.tot.value, calc([shop], { specific }).peak.hour.tot.value + 5.5, `режим ${specific}`); }
  // Мінімальної годинної душові не мають: для об'єкта вона та сама, що без них.
  for (const s of S) assert.equal(both.minimum[s].value, a.minimum[s].value, s); assert.deepEqual([both.rows[1].qmin.tot, both.rows[1].read.kmin.tot, b.minimum.tot.value], [null, null, null]);
  // 10 сіток і більше: п. 15.2. Дві зміни на тих самих сітках кількості встановлених не збільшують.
  assert.deepEqual([9, 10].map((n) => calc([nets(n, { hours: 1 })]).tanks), [false, true]); assert.equal(calc([nets(null, { shifts: [shift(9, "16:00", 1), shift(9, "00:00", 1)] })]).tanks, false); assert.equal(calc([nets(5, { hours: 1 }), showers(5, [cycle(5)])]).tanks, true);
  // III район: коефіцієнт таблиці А.2 діє в обох способах однаково.
  near(calc([nets(10, { hours: 1 })], { climate: "3" }).daily.average.tot.value, calc([showers(10, [cycle(10)])], { climate: "3" }).daily.average.tot.value, "III район");
});

test("попередній аудит 4: цех, душові, полив і басейн разом; ручні числа, перемикачі, поливання довші за добу", () => {
  const shop = consumer(52, 100, { start: "08:00", hours: 8, n: { tot: 10, hot: null, cold: null } }), bath = showers(12, [cycle(11, "16:00")]), lawn = watering(60, 2000, 2, { norm: 4, minutes: 60, starts: ["05:00", "16:00"] }), basin = pool(500, { start: "10:00" });
  const five = (items, more) => { const r = calc(items, more); return [r.daily.average.tot, r.daily.maximum.tot, r.peak.second.tot, r.peak.hour.tot].map((x) => +x.value.toFixed(3)).concat(r.peak.second.tot.span.from / 60); };
  // Доба: 2,5 + 5,5 + 2 × 8 + 50 = 74; максимальна 2,5 × 1,53 + 71,5. О 16:00 цех уже не працює: 2,2 + 8/3,6 + 6,25/3,6 = 6,158 л/с і 5,5 + 8 + 6,25 = 19,75 м³/год.
  assert.deepEqual(five([shop, bath, lawn, basin]), [74, 75.325, 6.158, 19.75, 16]);
  // Перемикачі: лише доба, лише пік, ніде. Інших записів вони не чіпають.
  assert.deepEqual(five([shop, bath, { ...lawn, peak: false }, basin]), [74, 75.325, 3.936, 11.75, 16]);
  assert.deepEqual(five([shop, bath, lawn, { ...basin, daily: false }]), [24, 25.325, 6.158, 19.75, 16]);
  assert.deepEqual(five([shop, bath, { ...lawn, daily: false, peak: false }, basin]), five([shop, bath, basin]));
  // Власна секундна витрата: 2,2 + 3 + 2,5; об'єми ті самі.
  assert.deepEqual(five([shop, bath, { ...lawn, ls: 3 }, { ...basin, ls: 2.5 }]), [74, 75.325, 7.7, 19.75, 16]);
  // IV район: цех × 1,15, душові × 1,1, полив × 1,0 за таблицею А.2 для зелених насаджень у цьому рядку; басейн без коефіцієнта.
  const factor = data.byCode.get(60).factor;
  assert.equal(five([shop, bath, lawn, basin], { climate: "4" })[0], +(2.5 * 1.15 + 5.5 * 1.1 + 16 * factor + 50).toFixed(3));
  // Без часу все враховано одночасно: ще й 0,34 л/с та 0,45 м³/год цеху.
  assert.deepEqual(five([{ ...shop, start: null }, showers(12, [cycle(11)]), { ...lawn, starts: [] }, { ...basin, start: null }]), [74, 75.325, 6.498, 20.2, 0]);
  // Одна площа не може поливатися довше за добу: 24 по 60 хв ще вміщуються, 24 по 61 хв ні.
  assert.deepEqual([60, 61].map((minutes) => calc([watering(60, 100, 24, { minutes })]).errors.map((e) => e.problems[0].field)), [[], ["minutes"]]);
});

/* ---------- Фінальний аудит: числа пораховано вручну за текстом ДБН, хід у docs/water-consumption/IMPLEMENTATION_REPORT_2026-12-31.md, розділ 11 ---------- */

const all3 = (r) => ({ QT: three(r.daily.average), Qmax: three(r.daily.maximum), q: three(r.peak.second), qhr: three(r.peak.hour) });
const exact = (r, want, text) => { const got = all3(r); assert.deepEqual(r.errors, [], text); for (const [key, list] of Object.entries(want)) list.forEach((x, i) => near(got[key][i], x, `${text}, ${key} ${S[i]}`, 1e-9)); };
const workshop = (more = {}) => consumer(52, 100, { start: "08:00", hours: 8, ...counts(10, 10, 10), ...more }), canteen = (more = {}) => consumer(29, 400, { start: "08:00", hours: 8, ...counts(12, 12, 12), ...more });

test("фінальний аудит 1: ручні приклади для загальної, гарячої й холодної: споживачам, приладам, окремо, житло, прилади А.3", () => {
  const hot = consumer(53, 60, { start: "08:00", hours: 8, ...counts(8, 8, 8), basis: "N" });
  // Цех: 2,5 / 1,1 / 1,4 м³ за 8 год. Споживачам: до 4 л/год, стовпець 4 рядка 10. Приладам: 31,25 / 13,75 / 17,5 л/год.
  exact(calc([workshop()], { specific: "U" }), { QT: [2.5, 1.1, 1.4], Qmax: [3.825, 1.683, 2.142], q: [0.34, 0.34, 0.26], qhr: [0.45, 0.45, 0.34] }, "споживачам");
  exact(calc([workshop()], { specific: "N" }), { QT: [2.5, 1.1, 1.4], Qmax: [2.925, 1.771, 2.142], q: [1.14 + 0.25 * 0.08, 0.63 + 0.875 * 0.08, 0.61 + 0.75 * 0.05], qhr: [1.54 + 0.25 * 0.11, 0.84 + 0.875 * 0.1, 0.82 + 0.75 * 0.07] }, "приладам");
  // Гарячий цех приладам: 42,1875 / 22,5 / 19,6875 л/год, рядок 8; потім сума з цехом, який рахується споживачам.
  exact(calc([hot]), { QT: [2.7, 1.44, 1.26], Qmax: [3.159, 2.0304, 1.9278], q: [1.2175, 0.85 + 0.08 * 2.5 / 3, 0.65375], qhr: [1.55625, 1.06 + 0.1 * 2.5 / 3, 0.830625] }, "гарячий цех");
  exact(calc([workshop(), hot]), { QT: [5.2, 2.54, 2.66], Qmax: [6.984, 3.7134, 4.0698], q: [1.5575, 0.34 + 0.85 + 0.08 * 2.5 / 3, 0.91375], qhr: [2.00625, 0.45 + 1.06 + 0.1 * 2.5 / 3, 1.170625] }, "окремо для кожного");
  // Житло, 100 мешканців, 285 і 115 л: А.9 між U = 96 і 104 або А.5, рядок 100, стовпці 11,875 / 4,7917 / 7,0833.
  const home = consumer(6, 100), day = { QT: [28.5, 11.5, 17], Qmax: [41.04, 17.595, 26.01] };
  exact(calc([home], { specific: "U" }), { ...day, q: [1.455, 0.995, 0.9], qhr: [3.175, 2.04, 1.945] }, "житло, А.9");
  exact(calc([home], { specific: "U", residential: "A5" }), { ...day, q: [1.55 + 0.9375 * 0.17, 1.1 + 0.19 / 0.48 * 0.13, 0.97 + 0.13 * 13 / 24], qhr: [3.39 + 0.9375 * 0.4, 2.38 + 0.19 / 0.48 * 0.27, 2.11 + 0.33 * 13 / 24] }, "житло, А.5");
  // Три мийки: 3 × (4 холодної + 6 гарячої) = 30 л/год, стовпці 10 / 6 / 4 рядка 3; добової немає.
  const sinks = calc([fixtures("residential", { 1: 3 })]); near(sinks.average.tot.value, 0.03, "мийки, середня");
  assert.deepEqual([three(sinks.average), three(sinks.peak.second), three(sinks.peak.hour)], [[0.03, 0.018, 0.012], [0.42, 0.3, 0.19], [0.37, 0.27, 0.17]]); assert.equal(sinks.daily.maximum.tot.value ?? null, null);
});

test("фінальний аудит 3: режим «приладам»: різне призначення, одиниці й графіки; сітки, інша основа й незмішані кількості", () => {
  const byN = { specific: "N" }, groups = (r, hour) => r.spans.find((x) => x.from <= hour * 60 && x.to > hour * 60).groups.map((g) => [g.key, g.count.tot]);
  const alone = { shop: { q: [1.16, 0.7, 0.6475], qhr: [1.5675, 0.9275, 0.8725] }, food: { q: [1.45, 0.82 + 0.07 / 3, 0.95 + 0.14 / 3], qhr: [2.14, 1.15 + 0.1 / 3, 1.47] } };
  exact(calc([workshop()], byN), alone.shop, "цех"); exact(calc([canteen()], byN), alone.food, "їдальня");
  // Працівники й страви, той самий час: у знаменнику прилади 10 + 12 = 22, а не люди й страви. 0,9125 / 0,3375 / 0,575 м³/год; 41,477 / 15,341 / 26,136 л/год.
  const both = { q: [1.69 + 0.07 * 13 / 44, 0.92 + 0.09 * 59 / 88, 1.1 + 0.09 * 3 / 88], qhr: [2.89 + 0.16 * 13 / 44, 1.51 + 0.15 * 59 / 88, 1.88 + 0.17 * 3 / 88] };
  let r = calc([workshop(), canteen()], byN); exact(r, { QT: [7.3, 2.7, 4.6], Qmax: [8.541, 4.131, 6.486], ...both }, "той самий час"); assert.deepEqual(groups(r, 9), [["N", 22]]);
  exact(calc([canteen(), workshop()], byN), both, "порядок записів не впливає");
  // Споживачам люди й страви не складаються: дві групи.
  assert.deepEqual(groups(calc([workshop(), canteen()], { specific: "U" }), 9).map((x) => x[1]).sort(), [100, 400]);
  // Одна зміна за одною: разом не рахуються, діє більша з двох. Перетин 12–16: разом лише в ці години.
  r = calc([workshop(), canteen({ start: "16:00" })], byN); exact(r, alone.food, "різні години"); assert.deepEqual([groups(r, 9), groups(r, 17)], [[["N", 10]], [["N", 12]]]);
  r = calc([workshop(), canteen({ start: "12:00" })], byN); exact(r, both, "частковий перетин"); assert.deepEqual([groups(r, 9), groups(r, 13), groups(r, 17), r.peak.second.tot.span.from, r.peak.second.tot.span.to], [[["N", 10]], [["N", 22]], [["N", 12]], 720, 960]);
  // Той самий цех двома рядками по 50 осіб і 5 приладів.
  exact(calc([workshop({ qty: 50, ...counts(5, 5, 5) }), workshop({ qty: 50, ...counts(5, 5, 5) })], byN), alone.shop, "два рядки");
  // Прилади за А.3 з приладами цеху: 0,3425 м³/год на 13 приладів, між рядками 12 і 14.
  const share = (26 + 9 / 26 - 26) / 4;
  r = calc([workshop(), fixtures("laundry_industrial", { 1: 3 })], byN); assert.deepEqual(groups(r, 9), [["N", 13]]); near(r.peak.second.tot.value, (1.12 + 1.18) / 2 + 0.09 * share, "цех і мийки, q", 1e-9); near(r.peak.hour.tot.value, (1.59 + 1.74) / 2 + (0.13 + 0.14) / 2 * share, "цех і мийки, qhr", 1e-9);
  // Сітки за таблицями о 12:00: окрема група, витрати додаються. В одній групі було б менше: 2,05 л/с і 5,8125 м³/год.
  r = calc([workshop(), consumer(54, 11, { start: "12:00", hours: 1 })], byN); exact(r, { QT: [8, 4.07, 3.93], q: [2.715, 2.255, 1.9025], qhr: [7.0675, 3.8975, 3.4025] }, "сітки"); assert.deepEqual(groups(r, 12.5).map((x) => x[1]).sort(), [10, 11]);
  // «Окремо для кожного»: цех приладам, їдальня споживачам. Різні основи не змішано.
  r = calc([workshop({ basis: "N" }), canteen()]); exact(r, { q: [1.52, 1.06, 0.9275], qhr: [2.1675, 1.4375, 1.2725] }, "різні основи"); assert.equal(groups(r, 9).length, 2);
  // Без кількості приладів: N = U за п. 5.2, тож у групі 10 приладів і 400 умовних.
  r = calc([workshop(), canteen(counts(null, null, null))], byN); assert.deepEqual(groups(r, 9), [["N", 410]]);
});

test("ТЗ, розділ 6: неповний запис і нульова кількість не стають нулем і не дають NaN", () => {
  const [base] = OBJECT, clean = solved(base), blank = consumer(SHOP, null, { title: "Пункт керування, дані не введено" }), zero = consumer(27, 0, { title: "Нульова кількість" });
  const r = solved({ ...base, items: [...base.items, blank, zero] });
  assert.deepEqual(r.errors.map((e) => [e.name, e.problems.length > 0]), [[blank.title, true], [zero.title, true]]);
  same(r, clean, "решта об'єкта та сама");
  for (const x of [r.daily.average, r.daily.maximum, r.peak.hour, r.peak.second, r.average, r.minimum]) for (const s of S) { assert.ok(Number.isFinite(x[s].value)); assert.equal(x[s].state, "partial"); assert.deepEqual(x[s].missing.filter((m) => m.reason === "input").map((m) => m.name).sort(), [zero.title, blank.title]); }
  assert.doesNotMatch(JSON.stringify(r, (key, x) => (typeof x === "number" && !Number.isFinite(x) ? "зламане число" : x)), /зламане число/);
  assert.equal(r.rows.length, clean.rows.length, "у зведеній таблиці немає фальшивих рядків із нулями");
  // Сам лише нульовий запис: нічого не пораховано, і це названо.
  const alone = calc([zero]); assert.deepEqual([alone.daily.average.tot.value, alone.daily.average.tot.state, alone.sum.QT.tot], [null, "undefined", null]);
});

test("таблиць у ядрі немає, а пошкоджені дані воно не приймає", () => {
  const core = read(CORE);
  assert.doesNotMatch(core, /document\.|window\.|localStorage|fetch\(/);
  const f = files();
  assert.throws(() => water.createData({ ...f, a4: f.a4.split("\n").slice(0, 5).join("\n") }), /Структура таблиць/);
  assert.throws(() => water.createData({ ...f, tables: { ...f.tables, a5: { ...f.tables.a5, cold_ls: undefined } } }), /Структура таблиць/);
});

test("ядро не змінилося без нової версії методики", () => {
  const core = read(CORE), from = core.indexOf("// ЯДРО: початок"), to = core.indexOf("// ЯДРО: кінець");
  assert.ok(from > 0 && to > from);
  assert.deepEqual([water.METHOD_VERSION, createHash("sha256").update(core.slice(from, to)).digest("hex").slice(0, 16)], ["1.2", "2f6df6edff91bb57"]);
});
