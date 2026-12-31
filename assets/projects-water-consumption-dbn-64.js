// Водоспоживання у «Проєктах»: перехідник між калькулятором і спільною частиною assets/projects-calculator.js.
// Формул тут немає: числа рахує assets/water-consumption-core.js, а застереження й тексти складає assets/water-consumption-report.js.
// Один запис — увесь водний баланс об’єкта. Поля знімка: docs/water-consumption/PROJECTS_SPEC.md.
// Без спільної частини калькулятор працює як звичайно, лише без «Проєктів».
const VKWaterConsumption = typeof VKProjectCalculator === "undefined" ? undefined : (() => {
  "use strict";
  const W = WaterConsumption, R = WaterReport, S = W.STREAMS, STREAM = { tot: "загальна", hot: "гаряча", cold: "холодна" };
  const same = (a, b) => VKProjects.canonicalJson(a) === VKProjects.canonicalJson(b);

  // Зміни калькулятора після 0.2.0, від яких можуть змінитися числа або висновки. Нові записи додавати в кінець.
  const VERSION_CHANGES = [
    { calcVersion: "0.3.0", methodVersion: "1.1", text: "Теплове навантаження рахується для однієї температури холодної води. Число для неопалювального періоду прибрано: ДБН В.2.5-64:2012 його не вимагає. Решту формул не змінено." },
    { calcVersion: "0.4.0", methodVersion: "1.2", text: "Питому витрату можна віднести до споживачів або до приладів, а рядок таблиці А.5 завжди береться за кількістю приладів. Поза межами 4–80 л/год береться крайній стовпець таблиці А.5. Для групових душових за довідником Qmax = QT, без kd; інженер може порахувати душові й за таблицями А.4 і А.5. Додано вибір температури гарячої води, тепловтрати відсотком, оцінку стоків і зведену таблицю." },
    { calcVersion: "0.4.0", methodVersion: "1.2", text: "Набір даних 2: п’ять клітинок таблиці А.5 замінено на надруковані в ДБН В.2.5-64:2012 зі Зміною № 1 (5,58; 34,5; 64,2; 73,8; 395 замість 4,58; 35,4; 62,4; 72,8; 393)." }
  ];

  /* ---------- Джерела: ID → [вид, назва, видання, пункт або таблиця, адреса] ---------- */

  const CARD = "https://e-construction.gov.ua/laws_detail/3874234926928758701";
  const dbn64 = (clause) => ["norm", "ДБН В.2.5-64:2012 «Внутрішній водопровід та каналізація»", "2012, зі Зміною № 1", clause, CARD];
  const REFERENCES = {
    "dbn64-5": dbn64("розділ 5"), "dbn64-5.2": dbn64("п. 5.2"), "dbn64-5.3": dbn64("п. 5.3"), "dbn64-5.4": dbn64("п. 5.4"), "dbn64-15.2": dbn64("п. 15.2"), "dbn64-t1": dbn64("таблиця 1"), "dbn64-a1-a2": dbn64("таблиці А.1 і А.2"), "dbn64-a3": dbn64("таблиця А.3"),
    "dbn64-a4": dbn64("таблиця А.4"), "dbn64-a5": dbn64("таблиця А.5"), "dbn64-a5-a9": dbn64("таблиці А.5–А.9"),
    "showers-1990": ["handbook", "Внутренние санитарно-технические устройства. Ч. 2: Водопровод и канализация / под ред. И. Г. Староверова, Ю. И. Шиллера", "Стройиздат, 1990", "табл. 2.1, с. 6; табл. 2.2, рядок 33, с. 10; с. 15: тривалість 45 хв після зміни та приклад роботи душових сіток; довідкове джерело, не чинна норма", ""],
    "dbn39-k": ["norm", "ДБН В.2.5-39:2008 «Теплові мережі»", "2008", "додаток К, довідково", ""],
    "user": ["user", "Ручне значення користувача; джерело треба зазначити в проєкті", "", "", ""]
  };
  // Застереження → на що воно спирається. Решта є власними поясненнями калькулятора.
  const CHECK_REFERENCES = {
    low: ["dbn64-a5"], high: ["dbn64-a5"], edgeLow: ["dbn64-a5"], edgeHigh: ["dbn64-a5"], floor: ["dbn64-a5-a9"], noDevices: ["dbn64-5.2"], homeDevices: ["dbn64-5.2", "dbn64-a5-a9"], counts: ["dbn64-5.2"], showerDay: ["dbn64-a4"], hot: ["dbn64-5.3"], cell: ["dbn64-a5-a9"], below150: ["dbn64-a5-a9"], between: ["dbn64-a5-a9"], method: ["dbn64-5.2", "dbn64-a5-a9"], ownT: ["dbn64-a1-a2"], mixed: ["dbn64-a5-a9"], boundDaily: ["dbn64-a4"], own: ["user"], showerTables: ["dbn64-a4", "dbn64-a5"], showerSecond: ["showers-1990"], showerTime: ["showers-1990"],
    double: ["dbn64-a1-a2"], showersApart: ["dbn64-a1-a2"], tanks: ["dbn64-15.2"], doubleA3: ["dbn64-a3"], daily: ["dbn64-a4"], loss: ["dbn64-5.3"], cold: ["dbn39-k"], circulation: ["dbn64-5.2"]
  };
  const sourceOf = (ids) => ids.map((id) => { const [, title, , clause] = REFERENCES[id]; return [title, clause].filter(Boolean).join(", "); }).join("; ") || "Пояснення калькулятора, не норма";

  /* ---------- Паспорти методики. Паспорт випущеної версії не редагувати, нову версію додавати поруч ---------- */

  // Повний текст: calculators/data/water-consumption/METHOD_1.0.md, METHOD_1.1.md і METHOD_1.2.md.
  const formula = (id, text, number, reference) => ({ id, text, number, reference }), symbol = (name, meaning, unit = "") => ({ symbol: name, meaning, unit });
  const METHODS = {
    "1.0": {
      normsCheckedAt: "2026-12-29",
      scope: "Добові, годинні й секундні витрати загальної, гарячої та холодної води всього об’єкта й теплове навантаження ГВП за розділом 5 і додатком А ДБН В.2.5-64:2012 зі Зміною № 1.",
      limitations: [
        "Калькулятор не рахує окремих ділянок мережі, діаметрів, втрат тиску, циркуляції, баків і водонагрівачів.",
        "Доба поділена на проміжки за всіма початками й завершеннями змін, душових, поливу та басейну; максимальна годинна є найбільшою серед 60-хвилинних вікон із незмінним складом споживачів. Табличний максимум за часткою години не ділиться: якщо година на зміні складу може дати більше, результат частковий. Це правило обчислення калькулятора.",
        "Об’єм за найбільшу рухому годину рахується окремо, за середніми витратами, і не є максимальною годинною витратою за таблицями норми.",
        "Споживачі, які беруть воду одночасно й мають спільну одиницю, рахуються однією групою. Групи з різною основою рахуються окремо, їхні витрати додаються.",
        "Поза межами таблиці А.5 максимальна витрата не визначається. Між рядками й стовпцями таблиць взято лінійну інтерполяцію, у нормі її не описано.",
        "Коефіцієнт kd береться для кожної однорідної групи окремо. Сума максимальних добових витрат груп є прийнятим правилом, а не формулою ДБН.",
        "Секундна витрата душової сітки й тривалість 45 хв узяті з технічної літератури, ДБН їх не встановлює."
      ],
      formulas: [
        formula("dbn-1", "Q^{tot}_{max} = Q^{tot}_{T} × k_{d}; Q^{h}_{max} = Q^{h}_{T} × k_{d}; Q^{c}_{max} = Q^{c}_{T} × k_{d}", "(1)", "dbn64-5"), formula("dbn-2", "q^{tot}_{T} = Q^{tot}_{T}/T; q^{h}_{T} = Q^{h}_{T}/T; q^{c}_{T} = Q^{c}_{T}/T", "(2)", "dbn64-5"), formula("dbn-3", "q_{hr min} = q_{T} × k_{min}", "(3)", "dbn64-5"), formula("dbn-4", "k_{max} = q_{hr}/q_{T}", "(4)", "dbn64-5"),
        formula("dbn-5", "Q^{h}_{T} = 1,16 q^{h}_{T} (55 − t^{c}) + Q^{ht}", "(5)", "dbn64-5.3"), formula("dbn-6", "Q^{h}_{hr} = 1,16 q^{h}_{hr} (55 − t^{c}) + Q^{ht}", "(6)", "dbn64-5.3"), formula("dbn-7", "Q^{ht} = q_{w,k} ℓ_{w,k} + q_{w,s} ℓ_{w,s}", "(7)", "dbn64-5.3"),
        formula("tables", "q_{hr}, q = f(питома витрата, U або N)", "", "dbn64-a5-a9")
      ],
      symbols: [
        symbol("Q_{T}", "середня добова витрата: норма, помножена на кількість U", "м³/добу"), symbol("Q_{max}", "максимальна добова витрата", "м³/добу"), symbol("k_{d}", "коефіцієнт максимальної добової нерівномірності за таблицею А.4"), symbol("q_{T}", "середня годинна витрата", "м³/год"),
        symbol("T", "розрахунковий час водорозбору", "год"), symbol("q_{hr}", "максимальна годинна витрата", "м³/год"), symbol("q_{hr min}", "мінімальна годинна витрата", "м³/год"), symbol("k_{min}", "коефіцієнт за таблицею 1 залежно від k max"),
        symbol("q", "максимальна секундна витрата", "л/с"), symbol("U, N", "кількість споживачів і приладів"), symbol("Q^{h}_{T}, Q^{h}_{hr}", "теплові потоки за середньою і максимальною годинною витратою гарячої води", "кВт"), symbol("t^{c}", "температура холодної води", "°С"),
        symbol("Q^{ht}", "тепловтрати трубопроводів", "Вт; у формулах (5) і (6) у кВт"), symbol("q_{w,k}, q_{w,s}", "питомі тепловтрати труб у підвалах, техпідпіллях і на горищах та в шахтах, каналах і штрабах", "Вт/м"), symbol("ℓ_{w,k}, ℓ_{w,s}", "довжина цих труб", "м"), symbol("tot, h, c", "загальна, гаряча й холодна вода")
      ]
    }
  };
  METHODS["1.1"] = { ...METHODS["1.0"], normsCheckedAt: "2026-12-30", limitations: [...METHODS["1.0"].limitations, "Теплове навантаження рахується для однієї температури холодної води. Її вводить користувач; типові 5 °С є довідковими, ДБН В.2.5-64 їх не встановлює."] };
  METHODS["1.2"] = {
    normsCheckedAt: "2026-12-31", scope: METHODS["1.0"].scope,
    limitations: [
      ...METHODS["1.0"].limitations.slice(0, 4),
      "Питому витрату віднесено до споживачів U або до приладів N за вибором користувача; за тією самою основою береться kd. Рядок таблиці А.5 завжди вибрано за кількістю приладів N, Nh, Nc, а без них прийнято N = U за п. 5.2.",
      "Якщо питома витрата менша за 4 або більша за 80 л/год, узято крайній стовпець таблиці А.5. Це правило калькулятора, а не вимога ДБН; результат є оцінкою. Якщо табличне число нижче за середню витрату, прийнято середню як нижню межу оцінки. Між рядками й стовпцями таблиць взято лінійну інтерполяцію, у нормі її не описано.",
      METHODS["1.0"].limitations[5], "Спосіб розрахунку групових душових вибирає інженер. За довідником прийнято Qmax = QT; це окреме правило калькулятора. За таблицями А.4 і А.5 сітку враховано як звичайного споживача, а тривалість T, якої в таблиці А.2 немає, вводить інженер.", METHODS["1.0"].limitations[6], METHODS["1.1"].limitations.at(-1),
      "Температуру гарячої води вводить користувач, у формулах ДБН стоїть 55 °С. Тепловтрати труб враховано одним способом: за довжинами, формула (7), або відсотком. Відсоток є проєктним припущенням, а не формулою ДБН.",
      "Сума рядків зведеної таблиці є довідковою: максимуми окремих груп можуть виникати в різний час. Головним є спільний розрахунок об’єкта.",
      "Оцінка стоків спрощена: максимальна секундна витрата води плюс один прилад із найбільшим стоком за таблицею А.3. Вона не замінює розрахунку каналізаційного стояка за п. 5.4."
    ],
    formulas: [
      ...METHODS["1.0"].formulas.slice(0, 4), formula("heat-5", "Q^{h}_{T} = 1,16 q^{h}_{T} (t^{h} − t^{c}) + Q^{ht}", "(5)", "dbn64-5.3"), formula("heat-6", "Q^{h}_{hr} = 1,16 q^{h}_{hr} (t^{h} − t^{c}) + Q^{ht}", "(6)", "dbn64-5.3"), METHODS["1.0"].formulas[6],
      formula("heat-percent", "Q^{h} = 1,16 q^{h} (t^{h} − t^{c}) (1 + K_{тп}/100)", "", "user"), formula("tables-1.2", "q_{hr}, q = f(питома витрата, N)", "", "dbn64-a5-a9"), formula("showers-day", "Q_{max} = Q_{T} для групових душових", "", "dbn64-a1-a2"), formula("drain", "q^{s}_{оц} = q^{tot} + q_{0}^{s}", "", "dbn64-5.4")
    ],
    symbols: [...METHODS["1.0"].symbols, symbol("t^{h}", "температура гарячої води; у формулах ДБН 55", "°С"), symbol("K_{тп}", "тепловтрати труб, прийнятий відсоток", "%"), symbol("q^{s}_{оц}", "спрощена оцінка максимальної секундної витрати стоків об’єкта", "л/с"), symbol("q_{0}^{s}", "найбільший стік від приладу за таблицею А.3", "л/с")]
  };

  /* ---------- Величини, стани, набори ---------- */

  // Ключ потоку в results → [назва, одиниця, де лежить у розрахунку].
  const FLOWS = {
    QT: ["Середня добова", "м³/добу", (r) => r.daily.average], Qmax: ["Максимальна добова", "м³/добу", (r) => r.daily.maximum], qhr: ["Максимальна годинна", "м³/год", (r) => r.peak.hour],
    q: ["Максимальна секундна", "л/с", (r) => r.peak.second], qT: ["Середня годинна споживачів", "м³/год", (r) => r.average], qmin: ["Мінімальна годинна", "м³/год", (r) => r.minimum]
  };
  const HEAT = { heatT: ["Тепло за середньою годинною", (h) => h.average.full], heatHr: ["Тепло за максимальною годинною", (h) => h.hour.full] }, SEASONS = ["winter", "summer"];
  const key = (name, part) => `${name}_${part}`;
  // Неопалювальний період є лише в записах методики 1.0. Поточна версія його не рахує, тому й не порівнює.
  const VALUES = [
    ...Object.entries(FLOWS).flatMap(([id, [name, unit]]) => S.map((s) => [key(id, s), `${name}, ${STREAM[s]}, ${unit}`])),
    ...Object.entries(HEAT).map(([id, [name]]) => [key(id, "winter"), `${name}, кВт`])
  ].map((x) => [...x, 1e-12]);
  const flat = (r) => Object.fromEntries([...Object.entries(FLOWS).flatMap(([id, [, , at]]) => S.map((s) => [key(id, s), at(r)[s].value])), ...Object.entries(HEAT).flatMap(([id, [, at]]) => SEASONS.map((t) => [key(id, t), r.heat.valid ? at(r.heat)[t] : null]))]);

  // Початок статусу дає WaterReport.verdict: чи визначено витрати для всіх груп.
  const statusOf = (r, state) => { const v = R.verdict(r); return `${v.text}. ${v.level === "full" ? { partial: "Є дані, які треба виправити", caution: "Є застереження", passed: "Не виявлено зауважень у межах реалізованих перевірок" }[state] : `Не враховано: ${[...new Set(v.lost)].join("; ")}`}.`; };
  const STATES = { unfilled: "Розрахунок не заповнено" };
  const LEVELS = { bad: "Увага", warn: "Перевірте", info: "Пояснення" };
  const NONE = "не визначено", TITLE = "Водний баланс об’єкта";
  const three = (r, id) => { const cells = FLOWS[id][2](r); return S.map((s) => R.value(id, cells[s], r) + (cells[s].value !== null && cells[s].missing.length ? " (частково)" : "")).join(" / "); };
  const heatText = (r) => (r.heat.valid ? Object.values(HEAT).map(([, at]) => at(r.heat).winter).map((x) => (x === null ? NONE : R.fmt(x, 3))).join(" / ") : NONE);
  // Повторне застереження того самого виду має власний номер, щоб порівняння зіставляло їх по одному.
  function checksOf(notes) {
    const seen = new Map();
    return notes.map((n) => { const no = (seen.get(n.key) ?? 0) + 1, references = CHECK_REFERENCES[n.key] ?? []; seen.set(n.key, no); return { id: no > 1 ? `${n.key}-${no}` : n.key, label: n.title, cls: n.level, title: LEVELS[n.level], detail: n.text, source: sourceOf(references), references: [...references] }; });
  }

  /* ---------- Розрахунок ↔ запис знімка ---------- */

  // record: { itemId, inputs, saved, shot, sets }. saved — запис зі знімка: поки введене не змінено, він лишається таким, як збережено.
  function toItem(record, host) {
    const { inputs, saved, shot, sets } = record;
    if (saved && same(saved.inputs, inputs)) return saved;
    const base = { itemId: record.itemId ?? VKProjects.newId(), title: TITLE, calcVersion: host.CALC_VERSION, methodVersion: host.METHOD_VERSION, normsCheckedAt: METHODS[host.METHOD_VERSION].normsCheckedAt, data: { version: W.DATA_VERSION, sets }, complete: true, missing: [], inputs };
    const residential = R.RESIDENTIAL[inputs.residential], extra = { notes: "", warnings: [], infos: [] };
    const r = shot?.result, why = !shot ? "Таблиці ДБН не завантажено" : r.stopped ? "Для місця не визначено кліматичного району" : !inputs.items.length ? "Немає споживачів" : r.errors.length ? r.errors.map((e) => `${e.name}: ${e.problems.map((p) => p.text).join(" ")}`).join(" ").replace(/\.$/, "") : "";
    if (why) return { ...base, adopted: { climate: "", residential }, results: null, balance: null, state: "unfilled", status: `${STATES.unfilled}. ${why}.`, checks: [], display: Object.fromEntries([...Object.keys(FLOWS), "heat"].map((id) => [id, null])), rows: [], ...extra, sources: [] };
    const has = (level) => shot.notes.some((n) => n.level === level), state = has("bad") ? "partial" : has("warn") ? "caution" : "passed", { site, heat } = inputs;
    const entries = [...r.entries.consumers, ...r.entries.showers, ...r.entries.steady];
    return {
      ...base, adopted: { climate: shot.climate.text, residential }, results: flat(r), balance: R.pack(shot), state, status: statusOf(r, state), checks: checksOf(shot.notes),
      display: { ...Object.fromEntries(Object.keys(FLOWS).map((id) => [id, three(r, id)])), heat: heatText(r) },
      rows: [
        ["Кліматичний район", shot.climate.text], ...(site ? [["Місце, для якого взято норми", site.name], ["Код КАТОТТГ", site.code]] : []), ["Житло", residential], ...(r.entries.consumers.length ? [["Питома витрата", R.SPECIFIC[inputs.specific]]] : []),
        ...entries.map((e, i) => [`${i + 1}. ${e.name}`, R.describe(e)]),
        ...Object.entries(FLOWS).map(([id, [name, unit]]) => [`${name}, ${unit}: загальна / гаряча / холодна`, three(r, id)]),
        ["Температура холодної води, °С", R.fmt(r.heat.t.winter)], ["Температура гарячої води, °С", R.fmt(r.heat.hot)], ["Тепловтрати труб", r.heat.mode === "percent" ? `${R.fmt(r.heat.percent)} % від тепла на нагрівання, проєктне припущення` : `за довжиною труб, формула (7): ${R.fmt(r.heat.kw, 3)} кВт`],
        ...(r.drain ? [["Оцінка стоків, л/с", `${r.drain.ls === null ? NONE : R.fmt(r.drain.ls, 3)}. ${R.DRAIN_NOTE}`]] : []), ["Тепло за середньою / максимальною годинною, кВт", heatText(r)]
      ],
      ...extra, sources: R.sources(shot)
    };
  }
  const toRecord = (item) => ({ itemId: item.itemId, inputs: item.inputs, saved: item.balance ? item : null });

  /* ---------- Редакція ---------- */

  const day = (date) => date.split("-").reverse().join(".");
  const usedDatasets = ([item]) => (item?.data.sets ?? []).map((x) => ({ id: x.id, sourceVersion: `актуалізований текст зі Зміною № 1, звірено ${day(x.verified)}${x.status === "partially_verified" ? " частково" : ""}`, embedded: false }));

  function snapshotExtras(items) {
    const versions = [...new Set(items.map((x) => x.methodVersion))].filter((x) => Object.hasOwn(METHODS, x)), methods = versions.map((version) => ({ version, ...METHODS[version] }));
    const used = new Set([...items.flatMap((x) => x.checks.flatMap((y) => y.references)), ...methods.flatMap((x) => x.formulas.map((y) => y.reference)), "dbn64-a1-a2"]);
    const references = Object.keys(REFERENCES).filter((id) => used.has(id)).map((id) => { const [kind, title, edition, clause, url] = REFERENCES[id]; return { id, kind, title, edition, clause, url }; });
    return { methods, references };
  }

  // Головне: три загальні максимуми. Неповне число назване неповним, а невідоме лишається «не визначено».
  function summaryOf(items) {
    const count = (state) => items.filter((x) => x.state === state).length, [item] = items;
    const values = item?.balance ? ["Qmax", "qhr", "q"].map((id) => { const cell = FLOWS[id][2](item.balance).tot, none = cell.value === null; return { key: id, label: id + (!none && cell.missing.length ? ", неповна" : ""), text: R.value(id, cell, item.balance), unit: none ? "" : FLOWS[id][1] }; }) : [];
    return { itemCount: items.length, warningCount: items.length - count("passed"), partialCount: count("partial"), values };
  }
  // Чому об’єкт ще не можна зберегти редакцією. Чернетка приймає й такий.
  function problem(items, host) {
    const pending = host?.pending?.(), [item] = items;
    return pending || (item?.state === "unfilled" ? `${item.status.replace(`${STATES.unfilled}. `, "")} Редакцію можна зберегти, коли розрахунок є.` : "");
  }
  // Чому збережені числа могли розійтися з теперішніми, якщо версія калькулятора та сама: змінився файл бібліотеки.
  function reasonsOf(item, host) {
    const now = new Map((host.sets?.() ?? []).map((x) => [x.id, x.sha256])), changed = item.data.sets.filter((x) => x.sha256 && now.get(x.id) && now.get(x.id) !== x.sha256).map((x) => x.id);
    return changed.length ? [`Після збереження змінено нормативні таблиці бібліотеки: ${changed.join(", ")}.`] : [];
  }

  const remark = ({ checks }) => checks.filter((x) => x.cls !== "info").map((x) => x.label).filter((x, i, all) => all.indexOf(x) === i).join("; ") || "Не виявлено зауважень у межах реалізованих перевірок";
  const TABLE = [["Розрахунок", "", (x) => x.title], ...Object.entries(FLOWS).map(([id, [name, unit]]) => [`${name}: загальна / гаряча / холодна`, unit, (x) => x.display[id]]), ["Тепло за середньою / максимальною годинною", "кВт", (x) => x.display.heat], ["Застереження", "", remark]];

  const SPEC = {
    calculatorId: "water-consumption", title: "Водоспоживання", segmentField: "objectName", dataVersion: 2, resultRequired: true, live: true, problem, reasonsOf,
    words: { one: "об’єкт", few: "об’єкти", many: "об’єктів", title: "Об’єкт", whole: "увесь водний баланс", home: "звичайного розрахунку", unchanged: "Дані розрахунку не змінилися" },
    versionChanges: VERSION_CHANGES, values: VALUES, addedLater: [], table: TABLE, toItem, toRecord, usedDatasets, summaryOf, snapshotExtras
  };

  return Object.freeze({ connect: (host) => VKProjectCalculator.connect(SPEC, host), SPEC, VERSION_CHANGES, REFERENCES, METHODS });
})();
