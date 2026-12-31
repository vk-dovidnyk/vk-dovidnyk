// Водоспоживання об'єкта за розділом 5 і додатком А ДБН В.2.5-64:2012 зі Зміною № 1.
// Тут немає полів сторінки, збереження й мережі: ті самі функції працюють для екрана, PDF і тестів.
// Паспорт методики: calculators/data/water-consumption/METHOD_1.1.md. Таблиць у файлі немає, їх передає createData().
const WaterConsumption = (() => {
  "use strict";
  const METHOD_VERSION = "1.1", DATA_VERSION = 1;

  // ЯДРО: початок. Відбиток цієї частини записано в tests/water-consumption-core.test.mjs: будь-яка зміна потребує нової версії методики.
  const STREAMS = ["tot", "hot", "cold"], DAY = 1440, HOUR = 60;
  const A5_MIN = 4, A5_MAX = 80, A5_COUNT = 18000, HOUSE_COUNT = 40000;
  // Групові душові. Об'єм дає таблиця А.2, секундні витрати й 45 хв дає довідник (1990), це не вимога ДБН.
  const SHOWER = { code: 54, minutes: 45, q0: { tot: 0.2, hot: 0.14, cold: 0.14 } };
  const POOL = { code: 45, percent: 10, hours: 8 }, TANK_FROM = 10;
  // Тепловий потік, п. 5.3. Температури холодної води: довідкові, додаток К ДБН В.2.5-39:2008.
  const HEAT = { factor: 1.16, hot: 55, winter: 5, lossK: 11, lossS: 7 };
  const FOOD = { cafe: { m: 2, psi: 0.45 }, canteen: { m: 3, psi: 0.45 }, restaurant: { m: 1.5, psi: 0.55 }, other: null };
  const FOOD_CODES = [28, 29, 30];
  // Одиниці, які є людьми: лише такі споживачі мають спільну кількість U.
  const PEOPLE = /^(мешканець|ліжко|місце|дитина|учень|студент|працівник|хворий|робоче місце|людина|відвідувач|особа|осіб|люди|чол|персонал)/i;

  // Прибирає похибку двійкових дробів, щоб результат не залежав від порядку й розбиття рядків. Це не округлення результату: лишається 12 цифр.
  const tidy = (x) => (Number.isFinite(x) ? Number(x.toPrecision(12)) : x);
  const add = (list) => tidy(list.reduce((sum, x) => sum + x, 0));
  const streams = (make) => Object.fromEntries(STREAMS.map((s) => [s, make(s)]));
  const positive = (x) => Number.isFinite(x) && x > 0;
  const whole = (x) => Number.isInteger(x) && x > 0;

  /* ---------- Таблиці ---------- */

  function parseCsv(text) {
    const rows = [[""]];
    let quoted = false;
    for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
      const c = text[i], row = rows[rows.length - 1];
      if (quoted) { if (c !== '"') row[row.length - 1] += c; else if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; }
      else if (c === '"') quoted = true;
      else if (c === ",") row.push("");
      else if (c === "\n") rows.push([""]);
      else if (c !== "\r") row[row.length - 1] += c;
    }
    const [head, ...body] = rows;
    return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  const num = (s) => (s === "" || s === undefined ? null : Number(s));
  const A5_KEYS = ["total_ls", "total_m3h", "cold_ls", "cold_m3h"], HOUSE_KEYS = ["150", "170", "210", "230", "235", "250", "260", "285"];

  // Файли бібліотеки: a1a2, a3, a4, t1, doubts текстом CSV, tables об'єктом (А.5–А.9).
  function createData(files) {
    const consumers = parseCsv(files.a1a2).map((x) => ({ code: num(x.code), table: x.table, name: x.consumer, unit: x.unit, first: [num(x.total_l_day_zone_1), num(x.hot_l_day_zone_1)],
      other: [num(x.total_l_day_zones_2_4), num(x.hot_l_day_zones_2_4)], factor: num(x.factor_zones_3_4), T: num(x.duration_h), type: x.calc_type }));
    const fixtures = [];
    for (const x of parseCsv(files.a3)) {
      let f = fixtures.find((y) => y.code === num(x.code));
      if (!f) fixtures.push(f = { code: num(x.code), name: x.fixture, drain: num(x.drain_max_l_s), cells: {} });
      f.cells[x.building_type] = x.cold_l_h === "" ? null : [num(x.cold_l_h), num(x.hot_l_h)];
    }
    const kd = parseCsv(files.a4).map((x) => ({ from: num(x.units_from), to: num(x.units_to), k: [x.kd_q_lt_10, x.kd_q_10_15, x.kd_q_15_20, x.kd_q_20_30, x.kd_q_30_80, x.kd_q_gt_80].map(num) }));
    const t1 = parseCsv(files.t1), over = t1.find((x) => x.kmax.startsWith(">"));
    const kmin = { nodes: t1.filter((x) => x !== over).map((x) => [num(x.kmax), num(x.kmin)]), over: num(over.kmin) };
    const doubts = parseCsv(files.doubts).map((x) => ({ table: x.table, key: x.block, n: num(x.count), q: num(x.specific), library: num(x.library_value), dbn: num(x.dbn_value), used: num(x.used_value), issue: x.issue, comment: x.comment }));
    const { a5, a6a9 } = files.tables;
    const whole5 = a5 && A5_KEYS.every((k) => a5[k]?.n?.length === 53 && a5[k].q?.length === 20 && a5[k].v?.length === 53 && a5[k].v.every((r) => r.length === 20));
    const whole9 = a6a9?.u?.length === 91 && HOUSE_KEYS.every((k) => a6a9.tables[k]?.length === 91 && a6a9.tables[k].every((r) => r.length === 6));
    if (!whole5 || !whole9 || consumers.length !== 65 || fixtures.length !== 24 || kd.length !== 7 || kmin.nodes.length !== 10) throw new Error("Структура таблиць не пройшла перевірку.");
    return { consumers, byCode: new Map(consumers.map((x) => [x.code, x])), fixtures, kd, kmin, doubts, a5, a6a9 };
  }

  // Сусідні вузли з вагами: [[індекс, вага], …]. Поза вузлами null.
  function weights(nodes, x) {
    const i = nodes.findIndex((n) => Math.abs(n - x) <= 1e-9 * Math.max(1, x));
    if (i >= 0) return [[i, 1]];
    for (let j = 1; j < nodes.length; j++) if (x > nodes[j - 1] && x < nodes[j]) { const w = (x - nodes[j - 1]) / (nodes[j] - nodes[j - 1]); return [[j - 1, 1 - w], [j, w]]; }
    return null;
  }
  // Лінійно між вузлами таблиці. Повертає null, якщо потрібна клітинка порожня.
  function mix(rows, wn, wq, swap) {
    let sum = 0;
    for (const [i, a] of wn) for (const [j, b] of wq) { const v = swap && swap.i === i && swap.j === j ? swap.v : rows[i][j]; if (v === null || v === undefined) return null; sum += a * b * v; }
    return sum;
  }

  // Таблиця А.5. key: total_ls, total_m3h, cold_ls, cold_m3h. Поза межами value = null, а edge це число крайнього стовпця лише для довідки.
  function a5(data, key, q, n) {
    if (!whole(n)) return { value: null, reason: "count" };
    if (n > A5_COUNT) return { value: null, reason: "count-high" };
    const t = data.a5[key], wn = weights(t.n, n), low = q < A5_MIN * (1 - 1e-9), high = q > A5_MAX * (1 + 1e-9);
    if (low || high) return { value: null, reason: low ? "low" : "high", edge: mix(t.v, wn, [[low ? 0 : t.q.length - 1, 1]]) };
    const wq = weights(t.q, Math.min(A5_MAX, Math.max(A5_MIN, q))), value = mix(t.v, wn, wq);
    if (value === null) return { value: null, reason: "empty" };
    const doubts = [];
    for (const d of data.doubts) if (d.table === "А.5" && d.key === key) {
      const i = t.n.indexOf(d.n), j = t.q.indexOf(d.q);
      if (wn.some(([x]) => x === i) && wq.some(([x]) => x === j)) doubts.push({ ...d, other: d.dbn === d.library ? null : tidy(mix(t.v, wn, wq, { i, j, v: d.dbn })) });
    }
    return { value: tidy(value), reason: null, between: wn.length > 1 || wq.length > 1, doubts };
  }
  // Таблиці А.6–А.9: шість показників для житла з однаковою нормою.
  function house(data, norm, u) {
    if (!whole(u) || u > HOUSE_COUNT) return null;
    const key = norm < 150 ? "150" : String(Math.round(norm)), t = data.a6a9.tables[key], wn = weights(data.a6a9.u, u);
    if (!t || !wn) return null;
    const values = [0, 1, 2, 3, 4, 5].map((j) => tidy(mix(t, wn, [[j, 1]]))), doubts = [];
    for (const d of data.doubts) if (d.table === "А.8" && key === String(d.q)) {
      if (u === d.n) { values[3] = d.used; doubts.push({ ...d, other: d.library }); }
      // Між U = 1 і наступним вузлом надруковане число дало б стрибок, тому інтерполяція йде від числа з Excel.
      else if (u > d.n && u < data.a6a9.u[data.a6a9.u.indexOf(d.n) + 1]) doubts.push({ ...d, used: d.library, other: null, inner: true });
    }
    // Числа, які надруковано так само, але вони випадають із ряду: значення не змінюється, лише позначається.
    for (const d of data.doubts) if (d.issue === "series" && d.table !== "А.5" && key === String(d.q) && wn.some(([i]) => data.a6a9.u[i] === d.n)) doubts.push({ ...d, other: null });
    const table = { 150: "А.6", 210: "А.7", 250: "А.8", 285: "А.9" }[key] ?? null;
    const near = { 170: "А.6–А.7", 230: "А.7–А.8", 235: "А.7–А.8", 260: "А.8–А.9" }[key] ?? null;
    return { values, table, near, norm, key, below: norm < 150, between: wn.length > 1, doubts };
  }
  function kdFor(data, q, count) {
    if (!positive(q) || !positive(count)) return { value: null, reason: "count" };
    const x = tidy(q), col = x < 10 ? 0 : x < 15 ? 1 : x < 20 ? 2 : x < 30 ? 3 : x <= 80 ? 4 : 5, row = data.kd.find((r) => count <= r.to);
    if (!row) return { value: null, reason: "kd-count" };
    return row.k[col] === null ? { value: null, reason: "kd-empty" } : { value: row.k[col], reason: null };
  }
  function kminFor(data, kmax) {
    const x = tidy(kmax);
    if (!(x >= 1)) return null;
    if (x > data.kmin.nodes[data.kmin.nodes.length - 1][0]) return data.kmin.over;
    const w = weights(data.kmin.nodes.map((p) => p[0]), x);
    return tidy(w.reduce((sum, [i, a]) => sum + a * data.kmin.nodes[i][1], 0));
  }

  /* ---------- Час ---------- */

  const minutesOf = (text) => { const m = /^(\d{1,2}):(\d{2})$/.exec(text ?? ""); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
  const wrap = (x) => tidy(((x % DAY) + DAY) % DAY);
  const isActive = (e, t) => e.start === null || wrap(t - e.start) < e.length - 1e-9;
  // Скільки хвилин події припадає на вікно [from, from + size).
  function overlap(e, from, size) {
    if (e.start === null) return Math.min(size, e.length);
    let sum = 0;
    for (const k of [-DAY, 0, DAY]) sum += Math.max(0, Math.min(from + size, e.start + k + e.length) - Math.max(from, e.start + k));
    return Math.min(size, sum);
  }
  // Найбільша кількість, що працює одночасно (поле n подій).
  const busiest = (events) => Math.max(...events.map((e) => events.filter((x) => isActive(x, e.start)).reduce((sum, x) => sum + x.n, 0)));
  // Тривалість об'єднання подій, хв.
  function unionLength(events) {
    if (events.some((e) => e.start === null)) return Math.max(...events.map((e) => e.length));
    const cuts = [...new Set(events.flatMap((e) => [wrap(e.start), wrap(e.start + e.length)]))].sort((a, b) => a - b);
    if (events.some((e) => e.length >= DAY)) return DAY;
    return add(cuts.map((c, i) => { const next = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + DAY; return events.some((e) => isActive(e, (c + next) / 2)) ? next - c : 0; }));
  }

  /* ---------- Норми ---------- */

  const needsClimate = (item) => ["consumer", "showers", "watering"].includes(item.kind);
  // Норма на одиницю, л. Коефіцієнт таблиці А.2 діє лише в III і IV районах і не змішується з Kd. Проміжного округлення немає.
  function normOf(data, code, row, range) {
    const d = data.byCode.get(code), first = row === "1", factor = d.table === "А.2" && (row === "3" || row === "4") ? d.factor : 1;
    const base = first ? d.first : d.other, total = d.type === "RANGE" && Number.isFinite(range) ? range : base[0];
    return { base: { tot: total, hot: base[1] }, factor, tot: tidy(total * factor), hot: tidy(base[1] * factor) };
  }
  const dishes = (f) => Math.round(2.2 * f.seats * f.m * f.hours * f.psi);

  /* ---------- Перевірка введеного ---------- */

  // Помилки одного запису: [поле, текст]. Запис із помилкою не бере участі в розрахунку й названий серед неврахованих.
  function check(item, data) {
    const out = [], bad = (field, text) => out.push({ field, text });
    const hours = (x, field) => { if (x !== null && !(x > 0 && x <= 24)) bad(field, "Тривалість T має бути більше 0 та не більше 24 год."); };
    const time = (x, field) => { if (x !== null && x !== "" && minutesOf(x) === null) bad(field, "Час уведіть у вигляді 08:00."); };
    if (item.kind === "consumer" || item.kind === "custom") {
      const d = item.kind === "consumer" ? data.byCode.get(item.code) : null;
      if (item.kind === "consumer" && (!d || !["A1", "A2"].includes(d.type) || d.code === SHOWER.code)) bad("code", "Такого споживача немає в таблицях А.1 і А.2.");
      if (d && FOOD_CODES.includes(d.code) && item.food) {
        const f = item.food;
        if (!whole(f.seats) || !positive(f.m) || !positive(f.hours) || f.hours > 24 || !(f.psi >= 0.17 && f.psi <= 1)) bad("food", "Заповніть n, m, T та ψ. ψ має бути в межах 0,17–1,0.");
      }
      if (item.shifts.length) {
        for (const [i, s] of item.shifts.entries()) {
          if (!whole(s.people)) bad("shifts", `Зміна ${i + 1}: кількість має бути цілим числом, більшим за нуль.`);
          hours(s.hours, "shifts"); time(s.start, "shifts");
          if (item.shifts.length > 1 && !s.start) bad("shifts", `Зміна ${i + 1}: вкажіть початок, інакше перетину змін не визначити.`);
        }
      } else {
        if (!whole(item.qty)) bad("qty", "Кількість U має бути цілим числом, більшим за нуль.");
        hours(item.hours, "hours"); time(item.start, "start");
      }
      if (d?.type === "A1" && peopleOf(item) > HOUSE_COUNT) bad("qty", "Для таблиць А.6–А.9 кількість споживачів U має бути в межах 1–40 000.");
      if (item.basis === "N") {
        const n = item.n;
        if (!whole(n.tot)) bad("n", "Кількість приладів N має бути цілим числом, більшим за нуль.");
        for (const s of ["hot", "cold"]) if (n[s] !== null && !(Number.isInteger(n[s]) && n[s] >= 0)) bad("n", "Nh та Nc мають бути цілими невід’ємними числами.");
        if ([n.tot, n.hot, n.cold].some((x) => x > A5_COUNT)) bad("n", "Таблиця А.5 має рядки лише до 18 000 приладів.");
        const norm = d ? normOf(data, d.code, "2").hot : item.hot;
        if (n.hot === 0 && norm > 0) bad("n", "Норма гарячої води більша за нуль, а приладів гарячої води Nh = 0.");
        if (n.cold === 0) bad("n", "Nc = 0, хоча холодна вода потрібна.");
      }
      if (item.kind === "custom") {
        if (!item.name?.trim()) bad("name", "Вкажіть назву споживача.");
        if (!item.unit?.trim()) bad("unit", "Вкажіть одиницю: особа, кг, одиниця продукції тощо.");
        if (!positive(item.total)) bad("total", "Загальна норма має бути більшою за нуль.");
        if (!(Number.isFinite(item.hot) && item.hot >= 0)) bad("hot", "Норма гарячої води має бути невід’ємним числом. Якщо гарячої води немає, введіть 0.");
        else if (item.hot > item.total) bad("hot", "Гаряча витрата не може бути більшою за загальну.");
        if (!item.source?.trim()) bad("source", "Вкажіть джерело норми або аналог: без нього розрахунок не перевірити.");
        if (item.factor !== null && !(item.factor >= 1 && item.factor <= 3)) bad("factor", "Кліматичний коефіцієнт має бути від 1 до 3.");
      }
    } else if (item.kind === "showers") {
      if (!whole(item.installed)) bad("installed", "Кількість установлених сіток має бути цілим числом, більшим за нуль.");
      if (!item.cycles.length) bad("cycles", "Додайте хоча б один період роботи душових.");
      for (const [i, c] of item.cycles.entries()) {
        const at = item.cycles.length > 1 ? `Період ${i + 1}: ` : "";
        if (!whole(c.used)) bad("cycles", `${at}кількість сіток у користуванні має бути цілим числом, більшим за нуль.`);
        else if (c.used > item.installed) bad("cycles", `${at}у користуванні ${c.used} сіток, а встановлено ${item.installed}.`);
        if (c.together !== null && !(whole(c.together) && c.together <= c.used)) bad("cycles", `${at}одночасно працює не більше сіток, ніж є в користуванні.`);
        if (c.minutes !== null && !(c.minutes > 0 && c.minutes <= DAY)) bad("cycles", `${at}тривалість має бути від 1 хв до 24 год.`);
        time(c.start, "cycles");
        if (item.cycles.length > 1 && !c.start) bad("cycles", `${at}вкажіть початок, інакше перетину періодів не визначити.`);
      }
      if (!out.length && item.cycles.every((c) => c.start && c.minutes !== null) && busiest(item.cycles.map((c) => ({ ...event(c.start, c.minutes), n: c.used }))) > item.installed) bad("cycles", `Періоди накладаються: одночасно в роботі більше сіток, ніж установлено (${item.installed}).`);
      // Загальна, гаряча й холодна є окремими найбільшими значеннями підводок. Між собою їх не порівнюють і не складають.
      for (const s of STREAMS) if (item.q0[s] !== null && !positive(item.q0[s])) bad("q0", "Секундна витрата однієї сітки має бути числом, більшим за нуль. Порожнє поле означає, що її не визначено.");
    } else if (item.kind === "watering") {
      const d = data.byCode.get(item.code);
      if (!d || !["DAILY", "RANGE"].includes(d.type)) bad("code", "Виберіть вид поверхні з таблиці А.2.");
      if (!positive(item.area)) bad("area", "Площа має бути більшою за нуль.");
      if (d?.type === "RANGE" && !(item.norm >= 3 && item.norm <= 6)) bad("norm", "Норма для зелених насаджень має бути в межах 3–6 л/м².");
      if (!whole(item.times) || item.times > 24) bad("times", "Кількість поливань за добу має бути цілим числом від 1 до 24.");
      if (item.minutes !== null && !(item.minutes > 0 && item.minutes <= DAY)) bad("minutes", "Тривалість одного поливання має бути від 1 хв до 24 год.");
      item.starts.forEach((s) => time(s, "starts"));
      const given = item.starts.filter(Boolean);
      if (given.length && given.length !== item.times) bad("starts", `Поливань за добу ${item.times}, а початків указано ${given.length}. Вкажіть усі або жодного.`);
      else if (given.length > 1 && busiest(given.map((s) => ({ ...event(s, item.minutes ?? 1), n: 1 }))) > 1) bad("starts", "Поливання тієї самої площі накладаються в часі.");
      if (item.ls !== null && !positive(item.ls)) bad("ls", "Секундна витрата має бути більшою за нуль.");
    } else if (item.kind === "pool") {
      if (!positive(item.volume)) bad("volume", "Місткість має бути більшою за нуль.");
      if (!(item.percent > 0 && item.percent <= 100)) bad("percent", "Поповнення має бути більше 0 та не більше 100 % місткості.");
      hours(item.hours, "hours"); time(item.start, "start");
      if (item.ls !== null && !positive(item.ls)) bad("ls", "Секундна витрата має бути більшою за нуль.");
      if (item.fillHours !== null && !positive(item.fillHours)) bad("fillHours", "Тривалість заповнення має бути більшою за нуль.");
    } else if (item.kind === "fixtures") {
      const counts = Object.entries(item.counts);
      if (!counts.some(([, n]) => n > 0)) bad("counts", "Уведіть кількість хоча б одного приладу.");
      if (counts.some(([, n]) => !(Number.isInteger(n) && n >= 0))) bad("counts", "Кількість приладів має бути цілим невід’ємним числом.");
      for (const [code, n] of counts) if (n > 0 && !data.fixtures.find((f) => f.code === +code)?.cells[item.building]) bad("counts", `${data.fixtures.find((f) => f.code === +code)?.name ?? "Прилад"}: у таблиці А.3 для цієї будівлі немає витрати.`);
    } else bad("kind", "Невідомий вид запису.");
    return out;
  }
  const peopleOf = (item) => (item.shifts.length ? item.shifts.reduce((sum, s) => sum + (s.people || 0), 0) : item.qty);

  /* ---------- Записи для розрахунку ---------- */

  const nameOf = (item, data) => (item.title?.trim() || (item.kind === "custom" ? item.name?.trim() : item.kind === "showers" ? "Групові душові" : item.kind === "pool" ? "Поповнення басейну" : item.kind === "fixtures" ? "Санітарні прилади за А.3" : data.byCode.get(item.code)?.name)) || "Без назви";
  const event = (start, length, more) => ({ start: start ? minutesOf(start) : null, length: tidy(length), ...more });

  // Споживач з А.1, А.2 або власний: об'єм, події (зміни) і спосіб рахувати кількість.
  function consumer(item, data, row) {
    const d = item.kind === "consumer" ? data.byCode.get(item.code) : null, own = item.kind === "custom";
    const norm = own ? { tot: tidy(item.total * (item.factor ?? 1)), hot: tidy(item.hot * (item.factor ?? 1)), factor: item.factor ?? 1, base: { tot: item.total, hot: item.hot } } : normOf(data, d.code, row, null);
    const food = d && FOOD_CODES.includes(d.code) && item.food, table = own ? null : food ? item.food.hours : d.T;
    const list = item.shifts.length ? item.shifts : [{ people: food ? dishes(item.food) : item.qty, start: item.start, hours: food ? item.food.hours : item.hours }];
    const shifts = list.map((s) => ({ people: s.people, start: s.start, T: s.hours ?? table })), unit = own ? item.unit.trim() : d.unit;
    const people = add(shifts.map((s) => s.people)), per = { tot: norm.tot, hot: norm.hot, cold: tidy(norm.tot - norm.hot) };
    const kind = PEOPLE.test(unit) ? "people" : unit.toLowerCase();
    return { item, name: nameOf(item, data), kind: item.kind, unit, norm, per, people, Q: streams((s) => tidy(per[s] * people / 1000)), house: d?.type === "A1" ? norm.tot : null,
      basis: item.basis, pool: item.basis === "N" ? "N" : `U:${kind}`, poolName: item.basis === "N" ? "Прилади" : kind === "people" ? "Споживачі" : unit,
      n: item.basis === "N" ? { tot: item.n.tot, hot: item.n.hot ?? item.n.tot, cold: item.n.cold ?? item.n.tot } : null, noT: shifts.some((s) => !positive(s.T)), table,
      changedT: !own && table !== null && shifts.some((s) => s.T !== table), assumedT: d?.type === "A1" && list.every((s) => s.hours === null),
      events: shifts.filter((s) => positive(s.T)).map((s) => event(s.start, s.T * HOUR, { people: s.people, T: s.T, rate: streams((x) => per[x] * s.people / 1000 / s.T) })) };
  }
  function fixtures(item, data) {
    const rate = { hot: 0, cold: 0 }, n = { tot: 0, hot: 0, cold: 0 };
    for (const [code, count] of Object.entries(item.counts)) if (count > 0) {
      const [cold, hot] = data.fixtures.find((f) => f.code === +code).cells[item.building];
      rate.cold += cold * count / 1000; rate.hot += hot * count / 1000; n.tot += count; if (hot > 0) n.hot += count; if (cold > 0) n.cold += count;
    }
    const all = { tot: tidy(rate.hot + rate.cold), hot: tidy(rate.hot), cold: tidy(rate.cold) };
    return { item, name: nameOf(item, data), kind: "fixtures", unit: "шт.", people: n.tot, Q: null, house: null, basis: "N", pool: "N", poolName: "Прилади", n, noT: false, events: [event(null, DAY, { people: 0, T: 24, rate: all })] };
  }
  function showers(item, data, row) {
    const norm = normOf(data, SHOWER.code, row, null), per = { tot: norm.tot, hot: norm.hot, cold: tidy(norm.tot - norm.hot) };
    const cycles = item.cycles.map((c) => {
      const V = streams((s) => tidy(per[s] * c.used / 1000)), T = c.minutes === null ? null : c.minutes / 60, together = c.together ?? c.used;
      return { ...c, together, T, V, hourly: T === null ? null : streams((s) => tidy(V[s] * Math.min(1, 1 / T))), rate: T === null ? null : streams((s) => tidy(V[s] / T)),
        mean: T === null ? null : streams((s) => tidy(V[s] / T / 3.6)), ls: streams((s) => (item.q0[s] === null ? null : tidy(item.q0[s] * together))) };
    });
    return { item, name: nameOf(item, data), kind: "showers", unit: "душова сітка", norm, per, n: item.installed, cycles, Q: streams((s) => add(cycles.map((c) => c.V[s]))), noT: cycles.some((c) => c.T === null),
      byBook: STREAMS.every((s) => item.q0[s] === SHOWER.q0[s]), events: cycles.map((c) => event(c.start, c.T === null ? HOUR : c.minutes, { cycle: c })) };
  }
  // Полив і поповнення басейну: рівномірна подача протягом заданого часу.
  function steady(item, name, kind, V, times, starts, length, more) {
    const T = length === null ? null : length / 60, rate = T === null ? null : { tot: tidy(V / T), hot: 0, cold: tidy(V / T) }, one = item.ls ?? (T === null ? null : tidy(V / T / 3.6));
    const total = tidy(V * times), given = starts.filter(Boolean);
    return { item, name, kind, one: V, times, T, rate, ls: { tot: one, hot: 0, cold: one }, ownLs: item.ls !== null, Q: { tot: total, hot: 0, cold: total }, daily: item.daily, peak: item.peak, noT: T === null, ...more,
      events: T === null ? [event(null, HOUR, {})] : given.length === times ? given.map((s) => event(s, length, {})) : [event(null, length, {})] };
  }
  function watering(item, data, row) {
    const norm = normOf(data, item.code, row, item.norm);
    return steady(item, nameOf(item, data), "watering", tidy(norm.tot * item.area / 1000), item.times, item.starts, item.minutes, { norm, unit: "м²" });
  }
  const pool = (item, data) => steady(item, nameOf(item, data), "pool", tidy(item.volume * item.percent / 100), 1, [item.start], item.hours === null ? null : item.hours * 60,
    { unit: "м³", fill: { volume: item.volume, hours: item.fillHours, rate: item.fillHours ? tidy(item.volume / item.fillHours) : null } });

  /* ---------- Група споживачів за А.5 або А.6–А.9 ---------- */

  // members: [{ entry, people, rate }], усі з однієї групи (люди, прилади або однакова одиниця).
  function groupPeak(data, members, options) {
    const first = members[0].entry, uses = (m, s) => m.rate[s] > 0;
    const count = streams((s) => { const list = members.filter((m) => uses(m, s)); return list.reduce((sum, m) => sum + (first.basis === "N" ? m.entry.n[s] : m.people), 0); });
    const q = streams((s) => add(members.map((m) => m.rate[s]))), specific = streams((s) => (count[s] > 0 ? tidy(q[s] * 1000 / count[s]) : null));
    const names = [...new Set(members.map((m) => m.entry.name))].sort(), base = { key: first.pool, label: first.poolName, basis: first.basis, names, count, q, specific };
    const sameHouse = first.basis === "U" && options.residential === "A6A9" && members.every((m) => m.entry.house !== null && m.entry.house === first.house);
    const h = sameHouse ? house(data, first.house, count.tot) : null;
    const finish = (cell, s, unit) => {
      if (cell.value === null) return cell;
      const average = unit === "ls" ? q[s] / 3.6 : q[s];
      return cell.value < average * (1 - 1e-9) ? { value: null, reason: "below", edge: cell.value } : cell;
    };
    const cell = (s, unit) => {
      if (!(q[s] > 0)) return { value: 0, reason: null };
      if (h) return finish({ value: h.values[STREAMS.indexOf(s) + (unit === "ls" ? 0 : 3)], reason: null, between: h.between, doubts: h.doubts.filter((d) => d.key === `${s === "tot" ? "total" : s}_${unit}`) }, s, unit);
      return finish(a5(data, `${s === "cold" ? "cold" : "total"}_${unit}`, specific[s], count[s]), s, unit);
    };
    const m3h = streams((s) => cell(s, "m3h"));
    return { ...base, method: h ? (h.near ? `інтерполяція ${h.near}` : h.table) : "А.5", house: h && { norm: h.norm, below: h.below, near: h.near, key: h.key }, ls: streams((s) => cell(s, "ls")), m3h,
      min: streams((s) => { if (!(q[s] > 0)) return { value: 0, kmax: null, kmin: null }; if (m3h[s].value === null) return { value: null }; const kmax = tidy(m3h[s].value / q[s]), kmin = kminFor(data, kmax); return { value: tidy(q[s] * kmin), kmax, kmin }; }) };
  }

  /* ---------- Розрахунок ---------- */

  const ASSUMED = new Set(["shower-second", "shower-time", "shower-kd", "steady", "own-norm", "no-schedule-shower", "t24", "own-t", "house-below", "house-near", "daily-sum"]);
  // Складає відомі частини. Без жодної відомої частини числа немає; якщо чогось бракує, число часткове.
  function cellOf(parts, missing, more = {}) {
    const known = parts.filter((p) => p.value > 0), flags = [...new Set(known.flatMap((p) => p.flags ?? []))].sort();
    const seen = new Map();
    for (const m of missing) seen.set(`${m.name}|${m.reason}`, seen.get(`${m.name}|${m.reason}`) ?? m);
    const lost = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, "uk") || a.reason.localeCompare(b.reason));
    const value = known.length || !lost.length ? add(known.map((p) => p.value)) : null;
    const state = lost.length ? (value !== null ? "partial" : lost.every((m) => m.reason === "low" || m.reason === "high") ? "out" : "undefined") : flags.some((f) => ASSUMED.has(f)) ? "assumed" : "ok";
    return { value, state, missing: lost, flags, parts: known.map(({ name, value }) => ({ name, value })), ...more };
  }
  // Проміжок, де всі відомі витрати нульові, не може витіснити проміжок, де витрату не вдалося визначити.
  const rank = (c) => (c.value > 0 ? c.value : c.value === null ? 0 : -1);
  const better = (a, b) => { const x = rank(a), y = rank(b); return Math.abs(x - y) > 1e-9 * Math.max(1, Math.abs(y)) ? x > y : a.missing.length > b.missing.length; };
  // Найбільше серед проміжків. Перелік неврахованого збирається з усіх проміжків: справжній максимум міг бути в іншому.
  function largest(list) {
    let best = list[0];
    for (const x of list) if (better(x, best)) best = x;
    const lost = new Map();
    for (const x of [best, ...list]) for (const m of x.missing) if (!lost.has(`${m.name}|${m.reason}`)) lost.set(`${m.name}|${m.reason}`, m);
    const missing = [...lost.values()].sort((a, b) => a.name.localeCompare(b.name, "uk") || a.reason.localeCompare(b.reason));
    if (!missing.length || best.missing.length === missing.length) return best;
    return { ...best, missing, state: best.value === null ? best.state : "partial" };
  }

  function calculate(input, data) {
    const row = input.climate?.row ?? null, items = input.items, options = { residential: input.residential === "A5" ? "A5" : "A6A9" };
    if (row === null && items.some(needsClimate)) return { stopped: "climate", versions: versions() };
    const errors = [], entries = { consumers: [], showers: [], steady: [] };
    for (const item of items) {
      const problems = check(item, data);
      if (problems.length) { errors.push({ id: item.id, name: nameOf(item, data), kind: item.kind, problems }); continue; }
      if (item.kind === "showers") entries.showers.push(showers(item, data, row));
      else if (item.kind === "watering") entries.steady.push(watering(item, data, row));
      else if (item.kind === "pool") entries.steady.push(pool(item, data));
      else entries.consumers.push(item.kind === "fixtures" ? fixtures(item, data) : consumer(item, data, row));
    }
    const daily = dailyOf(data, entries, errors), time = timeOf(data, entries, errors, options), heat = heatOf(input.heat, time);
    return { stopped: null, versions: versions(), errors, entries, daily, ...time, heat, tanks: entries.showers.reduce((sum, e) => sum + e.n, 0) >= TANK_FROM };
  }
  const versions = () => ({ method: METHOD_VERSION, data: DATA_VERSION });
  const lostBy = (errors) => errors.map((e) => ({ name: e.name, reason: "input", problems: e.problems.map((p) => p.text) }));
  const flagsOf = (e) => [e.kind === "custom" && "own-norm", e.assumedT && "t24", e.changedT && "own-t"].filter(Boolean);

  // Добові витрати: спільний Kd лише для однорідної групи. Різнорідні групи складаються за прийнятим правилом.
  function dailyOf(data, { consumers, showers: baths, steady: flows }, errors) {
    const parts = [], lost = lostBy(errors), groups = new Map();
    for (const e of consumers.filter((e) => e.kind !== "fixtures")) groups.set(e.pool, [...groups.get(e.pool) ?? [], e]);
    for (const [key, list] of [...groups].sort(([a], [b]) => a.localeCompare(b, "uk"))) {
      const ready = list.filter((e) => !e.noT), first = list[0], byN = first.basis === "N";
      const Q = streams((s) => add(list.map((e) => e.Q[s])));
      const max = streams((s) => {
        const used = ready.filter((e) => e.Q[s] > 0), without = list.filter((e) => e.noT && e.Q[s] > 0).map((e) => ({ name: e.name, reason: "T" }));
        if (!used.length) return { value: without.length ? null : 0, Q: 0, kd: null, missing: without };
        const own = add(used.map((e) => e.Q[s])), count = used.reduce((sum, e) => sum + (byN ? e.n[s] : e.people), 0);
        // За U: сума середніх годинних усіх змін. За N: об'єм, поділений на час, коли прилади справді в роботі.
        const hour = add(used.map((e) => (byN ? e.Q[s] / (unionLength(e.events) / HOUR) : add(e.events.map((x) => x.rate[s]))))), specific = tidy(hour * 1000 / count), kd = kdFor(data, specific, count);
        const names = [...new Set(used.map((e) => e.name))].sort().join(", ");
        return { value: kd.value === null ? null : tidy(own * kd.value), Q: own, hour, count, specific, kd: kd.value, missing: [...without, ...(kd.value === null ? [{ name: names, reason: kd.reason }] : [])] };
      });
      parts.push({ key, kind: "consumers", label: [...new Set(list.map((e) => e.name))].sort().join(", "), basis: first.basis, group: first.poolName, Q, max, flags: [...new Set(list.flatMap(flagsOf))] });
    }
    if (baths.length) {
      const Q = streams((s) => add(baths.map((e) => e.Q[s]))), ready = baths.filter((e) => !e.noT), count = ready.reduce((sum, e) => sum + e.n, 0);
      const max = streams((s) => {
        const missing = baths.filter((e) => e.noT).map((e) => ({ name: e.name, reason: "shower-T" }));
        if (!ready.length) return { value: null, Q: 0, kd: null, missing };
        const own = add(ready.map((e) => e.Q[s])), specific = tidy(own * 1000 / add(ready.flatMap((e) => e.cycles.map((c) => c.used * c.T)))), kd = kdFor(data, specific, count);
        return { value: kd.value === null ? null : tidy(own * kd.value), Q: own, count, specific, kd: kd.value, missing: kd.value === null ? [...missing, { name: "Групові душові", reason: kd.reason }] : missing };
      });
      parts.push({ key: "showers", kind: "showers", label: [...new Set(baths.map((e) => e.name))].sort().join(", "), Q, max, flags: ["shower-kd"] });
    }
    for (const kind of ["watering", "pool"]) {
      const list = flows.filter((e) => e.kind === kind && e.daily);
      if (list.length) { const Q = streams((s) => add(list.map((e) => e.Q[s]))); parts.push({ key: kind, kind, label: [...new Set(list.map((e) => e.name))].sort().join(", "), Q, max: streams((s) => ({ value: Q[s], Q: Q[s], kd: null, missing: [] })), flags: [] }); }
    }
    if (consumers.some((e) => e.kind === "fixtures")) lost.push({ name: "Санітарні прилади за А.3", reason: "a3-daily" });
    const average = streams((s) => cellOf(parts.map((p) => ({ name: p.label, value: p.Q[s], flags: p.flags.filter((f) => f === "own-norm") })), lost));
    const several = parts.length > 1;
    // Група, де коефіцієнт визначено не для всіх, дає в суму лише пораховану частину.
    const maximum = streams((s) => cellOf(parts.map((p) => ({ name: p.label, value: p.max[s].value ?? 0, flags: [...p.flags, ...(several ? ["daily-sum"] : [])] })), [...lost, ...parts.flatMap((p) => p.max[s].missing)]));
    return { parts, average, maximum, several, excluded: flows.filter((e) => !e.daily).map((e) => e.name) };
  }

  // Часова модель: доба ділиться за всіма початками й завершеннями.
  function timeOf(data, { consumers, showers: baths, steady }, errors, options) {
    const flows = steady.filter((e) => e.peak), base = lostBy(errors.filter((e) => !["watering", "pool"].includes(e.kind) || e.peak));
    const users = consumers.filter((e) => !e.noT), noT = consumers.filter((e) => e.noT).map((e) => ({ name: e.name, reason: "T" }));
    const events = [...users, ...baths, ...flows].flatMap((e) => e.events).filter((e) => e.start !== null && e.length < DAY);
    const cuts = [...new Set(events.flatMap((e) => [wrap(e.start), wrap(e.start + e.length)]))].sort((a, b) => a - b);
    const spans = cuts.length ? cuts.map((from, i) => ({ from, to: i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + DAY })) : [{ from: 0, to: DAY }];
    const cache = new Map();
    // Склад споживачів у момент t, поділений на групи.
    const groupsAt = (t) => {
      const members = users.map((entry) => { const on = entry.events.filter((x) => isActive(x, t)); return { entry, people: on.reduce((sum, x) => sum + x.people, 0), rate: streams((s) => add(on.map((x) => x.rate[s]))), on: on.length }; }).filter((m) => m.on);
      const key = members.map((m) => `${users.indexOf(m.entry)}:${m.people}:${m.rate.tot}`).join("|");
      if (!cache.has(key)) { const map = new Map(); for (const m of members) map.set(m.entry.pool, [...map.get(m.entry.pool) ?? [], m]);
        cache.set(key, [...map].sort(([a], [b]) => a.localeCompare(b, "uk")).map(([, list]) => ({ ...groupPeak(data, list, options), flags: [...new Set(list.flatMap((m) => flagsOf(m.entry)))] }))); }
      return cache.get(key);
    };
    const nameOfGroup = (g) => g.names.join(", "), houseFlags = (g) => [g.house?.below && "house-below", g.house?.near && "house-near"].filter(Boolean);
    const lostCell = (g, cell, s, unit) => ({ name: nameOfGroup(g), reason: cell.reason, specific: g.specific[s], count: g.count[s], edge: cell.edge ?? null, unit });
    const every = [...base, ...noT];
    const at = spans.map((span) => {
      const mid = (span.from + span.to) / 2, groups = groupsAt(mid);
      const wet = baths.flatMap((e) => liveCycles(e, mid).map((c) => ({ e, c }))), on = flows.filter((e) => e.events.some((x) => isActive(x, mid)));
      return { ...span, groups, showers: wet.map(({ e, c }) => ({ name: e.name, together: c.together, used: c.used })), flows: on.map((e) => e.name),
        second: streams((s) => cellOf([...groups.map((g) => ({ name: nameOfGroup(g), value: g.ls[s].value ?? 0, flags: [...g.flags.filter((f) => f === "own-norm" || f === "own-t"), ...houseFlags(g)] })), ...wet.map(({ e, c }) => ({ name: e.name, value: c.ls[s] ?? 0, flags: ["shower-second"] })), ...on.map((e) => ({ name: e.name, value: e.ls[s] ?? 0, flags: e.ownLs ? [] : ["steady"] }))],
          [...every, ...groups.filter((g) => g.ls[s].value === null).map((g) => lostCell(g, g.ls[s], s, "ls")), ...wet.filter(({ c }) => c.ls[s] === null).map(({ e }) => ({ name: e.name, reason: "shower-second" })), ...on.filter((e) => e.ls[s] === null).map((e) => ({ name: e.name, reason: "steady-T" }))], { span })),
        average: streams((s) => cellOf(groups.map((g) => ({ name: nameOfGroup(g), value: g.q[s], flags: g.flags })), every, { span })),
        intensity: streams((s) => cellOf([...groups.map((g) => ({ name: nameOfGroup(g), value: g.q[s], flags: g.flags })), ...wet.filter(({ c }) => c.rate).map(({ e, c }) => ({ name: e.name, value: c.rate[s], flags: ["shower-time"] })), ...on.filter((e) => e.rate).map((e) => ({ name: e.name, value: e.rate[s], flags: ["steady"] }))],
          [...every, ...wet.filter(({ c }) => !c.rate).map(({ e }) => ({ name: e.name, reason: "shower-T" })), ...on.filter((e) => !e.rate).map((e) => ({ name: e.name, reason: "steady-T" }))], { span })),
        minimum: streams((s) => cellOf(groups.map((g) => ({ name: nameOfGroup(g), value: g.min[s].value ?? 0, flags: [...g.flags, ...houseFlags(g)] })), [...every, ...groups.filter((g) => g.min[s].value === null).map((g) => lostCell(g, g.m3h[s], s, "m3h"))], { span })) };
    });
    // Рухома година. Об'єм за вікно лінійно залежить від початку вікна між точками, де початок або кінець вікна збігається з подією,
    // тому найбільший об'єм завжди припадає на одну з цих точок.
    const starts = [...new Set(cuts.length ? [...cuts, ...cuts.map((c) => wrap(c - HOUR))] : [0])].sort((a, b) => a - b);
    // Склад споживачів у вікні: частки години з тим самим складом. Межі душових, поливу й басейну складу не змінюють.
    // Той самий склад означає ті самі групи з тією самою кількістю й середньою витратою, хоч би скількома рядками їх уведено.
    const crewOf = (groups) => groups.map((g) => [g.key, g.method, ...STREAMS.flatMap((s) => [g.count[s], Number(g.q[s].toPrecision(9))])].join(":")).join("|");
    const piecesAt = (from) => spans.flatMap((x) => [-DAY, 0, DAY].map((k) => ({ from: Math.max(from, x.from + k), to: Math.min(from + HOUR, x.to + k) }))).filter((x) => x.to - x.from > 1e-9).sort((a, b) => a.from - b.from).map((x) => ({ at: x.from, share: (x.to - x.from) / HOUR, groups: groupsAt((x.from + x.to) / 2) })).map((x) => ({ ...x, crew: crewOf(x.groups) }));
    const windows = starts.map((from) => {
      const pieces = piecesAt(from), steadyCrew = pieces.every((p) => p.crew === pieces[0].crew);
      const wet = baths.map((e) => ({ e, V: cycleVolume(e, from) })), flow = flows.map((e) => ({ e, V: e.rate ? streams((s) => tidy(e.rate[s] * add(e.events.map((x) => overlap(x, from, HOUR))) / HOUR)) : null }));
      const more = (s) => [...wet.filter((x) => x.V).map((x) => ({ name: x.e.name, value: x.V[s], flags: ["shower-time"] })), ...flow.filter((x) => x.V).map((x) => ({ name: x.e.name, value: x.V[s], flags: ["steady"] }))];
      const lost = [...every, ...wet.filter((x) => !x.V).map((x) => ({ name: x.e.name, reason: "shower-T" })), ...flow.filter((x) => !x.V).map((x) => ({ name: x.e.name, reason: "steady-T" }))];
      const span = cuts.length ? { from, to: from + HOUR } : { from: 0, to: DAY };
      // Об'єм споживачів: середня витрата, помножена на справжню частку години.
      const means = (s) => { const map = new Map(); for (const p of pieces) for (const g of p.groups) { const k = nameOfGroup(g), old = map.get(k); map.set(k, { name: k, value: tidy((old?.value ?? 0) + g.q[s] * p.share), flags: [...new Set([...old?.flags ?? [], ...g.flags])] }); } return [...map.values()]; };
      return { from, more, volume: streams((s) => cellOf([...means(s), ...more(s)], lost, { span })), baths: streams((s) => cellOf(wet.filter((x) => x.V).map((x) => ({ name: x.e.name, value: x.V[s] })), wet.filter((x) => !x.V).map((x) => ({ name: x.e.name, reason: "shower-T" })), { span })),
        // Табличний максимум стосується повної години з незмінним складом. Для вікна, де склад змінюється, його не визначено, і за часткою години він не ділиться.
        hour: steadyCrew ? streams((s) => cellOf([...pieces[0].groups.filter((g) => g.m3h[s].value !== null).map((g) => ({ name: nameOfGroup(g), value: g.m3h[s].value, flags: [...g.flags, ...houseFlags(g)] })), ...more(s)], [...lost, ...pieces[0].groups.filter((g) => g.m3h[s].value === null).map((g) => lostCell(g, g.m3h[s], s, "m3h"))], { span })) : null };
    });
    const pick = (list, field) => streams((s) => largest(list.map((x) => x[field][s])));
    // Вікна зі зміною складу: довідкова верхня оцінка. Максимум кожної групи береться повністю, за найбільшим складом у вікні, до нього додається об'єм душових, поливу й басейну.
    // Між сусідніми точками склад вікна незмінний, а об'єм лінійний, тому досить більшого з двох кінців.
    const mixed = cuts.length ? starts.flatMap((from, i) => {
      const to = i + 1 < starts.length ? starts[i + 1] : starts[0] + DAY, pieces = piecesAt(wrap((from + to) / 2)), change = pieces.find((p) => p.crew !== pieces[0].crew);
      if (!change) return [];
      return [{ at: wrap(change.at), upper: streams((s) => { const top = new Map(); for (const p of pieces) for (const g of p.groups) top.set(g.key, Math.max(top.get(g.key) ?? 0, g.m3h[s].value ?? 0)); return tidy(add([...top.values()]) + Math.max(...[windows[i], windows[(i + 1) % windows.length]].map((w) => add(w.more(s).map((x) => x.value))))); }) }];
    }) : [];
    const hour = streams((s) => {
      const whole = windows.filter((w) => w.hour).map((w) => w.hour[s]), unread = at.flatMap((x) => x.groups.filter((g) => g.m3h[s].value === null).map((g) => lostCell(g, g.m3h[s], s, "m3h")));
      const best = whole.length ? largest(whole) : cellOf([], []), risk = mixed.reduce((a, b) => (b.upper[s] > (a?.upper[s] ?? 0) + 1e-9 ? b : a), null);
      // Якщо верхня оцінка не перевищує визначеного максимуму, зміна складу на нього не впливає.
      const more = risk && risk.upper[s] > (best.value ?? 0) * (1 + 1e-9) + 1e-9 ? [{ name: "Година зі зміною складу споживачів", reason: "mixed", at: risk.at, upper: risk.upper[s] }] : [];
      if (!more.length && !unread.length) return best;
      const missing = cellOf([], [...best.missing, ...unread, ...more]).missing, value = best.value > 0 ? best.value : null;
      return { ...best, ...(value === null && { parts: [], flags: [] }), value, missing, state: value !== null ? "partial" : missing.every((m) => m.reason === "low" || m.reason === "high") ? "out" : "undefined" };
    });
    const working = at.filter((x) => x.groups.length), minimum = streams((s) => {
      if (!working.length) return cellOf([], every.length ? every : [{ name: "Споживачі", reason: "none" }]);
      const list = working.map((x) => x.minimum[s]), all = list.flatMap((c) => c.missing), full = list.filter((c) => !c.missing.length), complete = full.length ? full : list.filter((c) => c.value !== null);
      if (!complete.length) return cellOf([], all);
      const best = complete.reduce((a, b) => (b.value < a.value - 1e-12 ? b : a));
      return all.length ? { ...best, state: "partial", missing: cellOf([], all).missing } : best;
    });
    const bathRate = streams((s) => Math.max(0, ...at.map((x, i) => add(baths.flatMap((e) => liveCycles(e, (spans[i].from + spans[i].to) / 2).map((c) => c.rate?.[s] ?? 0))))));
    return { spans: at, windows: windows.map((x) => ({ from: x.from, volume: x.volume })), peak: { second: pick(at, "second"), hour }, average: pick(at, "average"), intensity: pick(at, "intensity"), volume: pick(windows, "volume"), minimum,
      idle: users.length > 0 && at.some((x) => !x.groups.length), scheduled: cuts.length > 0, unscheduled: [...users, ...baths, ...flows].filter((e) => e.events.some((x) => x.start === null && x.length < DAY)).map((e) => e.name),
      baths: baths.length ? { hour: pick(windows, "baths"), rate: bathRate, complete: baths.every((e) => !e.noT) } : null };
  }
  // Періоди душової без заданого часу не накладаються один на одного: береться найбільший.
  function liveCycles(e, t) { return e.cycles.filter((c, i) => isActive(e.events[i], t)); }
  function cycleVolume(e, from) {
    if (e.noT) return null;
    return streams((s) => add(e.cycles.map((c, i) => c.V[s] * overlap(e.events[i], from, HOUR) / e.events[i].length)));
  }

  // Тепловий потік, формули (5)–(7), кВт. Qht у нормі виходить у ватах, тому ділиться на 1000.
  // Температура холодної води одна (методика 1.1). Поле summer лишилося порожнім заради записів методики 1.0, де було два періоди.
  function heatOf(h, time) {
    const t = { winter: h?.winter ?? HEAT.winter, summer: null }, loss = { lossK: h?.lossK ?? HEAT.lossK, lossS: h?.lossS ?? HEAT.lossS, lengthK: h?.lengthK ?? 0, lengthS: h?.lengthS ?? 0 };
    const valid = Number.isFinite(t.winter) && t.winter >= 0 && t.winter < HEAT.hot && Object.values(loss).every((x) => Number.isFinite(x) && x >= 0);
    if (!valid) return { valid: false, t, loss };
    const watts = tidy(loss.lossK * loss.lengthK + loss.lossS * loss.lengthS), kw = tidy(watts / 1000), power = (q, tc) => tidy(HEAT.factor * q * (HEAT.hot - tc));
    const of = (cell) => ({ q: cell.value, state: cell.state, missing: cell.missing, bare: seasons((tc) => (cell.value === null ? null : power(cell.value, tc))), full: seasons((tc) => (cell.value === null ? null : tidy(power(cell.value, tc) + kw))) });
    const seasons = (f) => ({ winter: f(t.winter), summer: null });
    return { valid: true, t, loss, watts, kw, withLoss: watts > 0, average: of(time.average.hot), hour: of(time.peak.hour.hot),
      showers: time.baths && { volume: time.baths.hour.hot.value, rate: time.baths.complete ? time.baths.rate.hot : null, byVolume: seasons((tc) => (time.baths.hour.hot.value === null ? null : power(time.baths.hour.hot.value, tc))), byRate: seasons((tc) => (time.baths.complete ? power(time.baths.rate.hot, tc) : null)) } };
  }
  // ЯДРО: кінець

  // Набори бібліотеки, на які спирається розрахунок. Дата звірки й стан такі самі, як у data/library/catalog.csv; це перевіряє тест.
  const DATASETS = {
    a1a2: { id: "DBN64-A1-A2", file: "normative/dbn-v2-5-64-tables-a1-a2.csv", verified: "2026-12-28", status: "normative_confirmed" },
    a3: { id: "DBN64-A3", file: "normative/dbn-v2-5-64-table-a3.csv", verified: "2026-12-28", status: "normative_confirmed" },
    a4: { id: "DBN64-A4", file: "normative/dbn-v2-5-64-table-a4.csv", verified: "2026-12-28", status: "normative_confirmed" },
    t1: { id: "DBN64-T1", file: "normative/dbn-v2-5-64-table-1.csv", verified: "2026-12-28", status: "normative_confirmed" },
    tables: { id: "DBN64-A5-A9", file: "normative/dbn-v2-5-64-tables-a5-a9.json.gz.b64", verified: "2026-12-29", status: "partially_verified" },
    doubts: { id: "DBN64-A5-A9-DOUBTS", file: "normative/dbn-v2-5-64-tables-a5-a9-doubts.csv", verified: "2026-12-29", status: "partially_verified" },
  };
  return { METHOD_VERSION, DATA_VERSION, STREAMS, SHOWER, POOL, HEAT, FOOD, FOOD_CODES, TANK_FROM, DATASETS, parseCsv, createData, a5, house, kdFor, kminFor, normOf, dishes, check, peopleOf, nameOf, minutesOf, needsClimate, calculate };
})();
