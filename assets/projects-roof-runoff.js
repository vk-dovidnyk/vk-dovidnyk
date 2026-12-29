// Дощовий стік з покрівлі у «Проєктах»: перехідник між калькулятором і спільною частиною assets/projects-calculator.js.
// Формул тут немає: усі числа рахує assets/roof-runoff-core.js на сторінці calculators/roof-runoff.html. Тут назви джерел, паспорт методики
// та перетворення зони на запис знімка. Поля знімка: docs/roof-runoff/PROJECTS_SPEC.md.
// Без спільної частини калькулятор працює як звичайно, лише без «Проєктів».
const VKRoofRunoff = typeof VKProjectCalculator === "undefined" ? undefined : (() => {
  "use strict";
  const { fmt, sig, k2, INLETS_OK, NO_REMARKS } = RoofRunoff;

  // Зміни калькулятора після 0.2.0, від яких можуть змінитися числа або висновки перевірок. Нові записи додавати в кінець.
  const VERSION_CHANGES = [];

  /* ---------- Джерела: ID → [вид, назва, видання, пункт або таблиця, адреса] ---------- */

  const dbn64 = (clause) => ["norm", "ДБН В.2.5-64:2012 «Внутрішній водопровід та каналізація»", "2012, зі Зміною № 1", clause, "https://e-construction.gov.ua/laws_detail/3874234926928758701"];
  const REFERENCES = {
    "dbn64-22.1.5": dbn64("п. 22.1.5"), "dbn64-22.1.10": dbn64("п. 22.1.10"), "dbn64-22.1.11": dbn64("п. 22.1.11"), "dbn64-22.1.12": dbn64("п. 22.1.12"),
    "dbn64-t18": dbn64("таблиця 18"), "dbn64-fig1": dbn64("рисунок 1"),
    "dbn75-a1": ["norm", "ДБН В.2.5-75:2013 «Каналізація. Зовнішні мережі та споруди. Основні положення проектування»", "2013, зі Зміною № 1", "додаток А, таблиця А.1", "https://e-construction.gov.ua/laws_detail/3871703014750291581"],
    "user": ["user", "Ручне значення користувача; джерело треба зазначити в проєкті", "", "", ""]
  };
  // Коротке посилання для сторінки «Проєкти»: пункти того самого документа через кому.
  function sourceText(ids) {
    const byTitle = new Map();
    for (const id of ids) { const [, title, edition, clause] = REFERENCES[id], name = [title, edition].filter(Boolean).join(", "); byTitle.set(name, [...byTitle.get(name) ?? [], clause].filter(Boolean)); }
    return [...byTitle].map(([title, clauses]) => [title, ...clauses].join(", "));
  }
  // Набори бібліотеки. Версії джерел як у data/library/catalog.csv.
  const DATASETS = { "DBN64-FIG1": "Актуалізований текст зі Зміною № 1, растр 527×1192", "DBN64-T18": "Актуалізований текст зі Зміною № 1", "DBN75-RAIN": "Актуалізований текст зі Зміною № 1" };

  /* ---------- Паспорти методики. Паспорт випущеної версії не редагувати, нову версію додавати поруч ---------- */

  // Повний текст: calculators/data/roof-runoff/METHOD_1.0.md.
  const formula = (id, text, number, reference) => ({ id, text, number, reference }), symbol = (name, meaning, unit = "") => ({ symbol: name, meaning, unit });
  const METHODS = {
    "1.0": {
      normsCheckedAt: "2026-12-28",
      scope: "Розрахункова витрата дощових вод з покрівлі для звичайних внутрішніх водостоків за розділом 22.1 ДБН В.2.5-64:2012 зі Зміною № 1, період перевищення P = 1 рік.",
      limitations: [
        "Це розрахункова витрата, а не перевірка всього внутрішнього водостоку. Калькулятор не перевіряє: геометрію водозбірної площі та фактичні напрямки стоку; розташування й фактичне навантаження кожної воронки; гідравліку жолобів; пропускну здатність стояків і відвідних трубопроводів; роботу водостоку при засміченні; аварійне водовідведення як повноцінну систему; зовнішню дощову мережу.",
        "Гравітаційно-вакуумні (сифонні) системи за розділом 22.2 рахують інакше.",
        "Кожна зона має одну довжину стоку й один ухил. Витрати зон додаються, тому площі не мають перекриватися.",
        "Витрату зони поділено між воронками порівну. Це припущення: фактичного розподілу не перевірено. Продуктивність воронки береться лише з паспорта виробника. Порівняння з нею не підтверджує працездатності всієї системи.",
        "K зчитано з оцифрованого рисунка 1 з двома знаками після коми, між сусідніми ізолініями пропорційно до B. Похибка близько ±0,02. Оцифрування перевірено частково. Поза межами рисунка K не визначається."
      ],
      formulas: [
        formula("area", "F = F_{к} + 0,30·F_{ст}", "", "dbn64-22.1.12"), formula("dbn-21", "Q = k_{R}·F·r", "(21)", "dbn64-22.1.10"), formula("dbn-22", "r = K·q_{20}/10 000", "(22)", "dbn64-22.1.10"),
        formula("dbn-23", "B = 100·L²/(I·q_{20}^{1,5})", "(23)", "dbn64-22.1.10"), formula("figure-1", "K = f(B, n)", "", "dbn64-fig1")
      ],
      symbols: [
        symbol("Q", "розрахункова витрата дощових вод", "л/с"), symbol("k_{R}", "коефіцієнт ризику за таблицею 18"), symbol("F", "розрахункова водозбірна площа", "м²"), symbol("F_{к}", "площа покрівлі зони", "м²"),
        symbol("F_{ст}", "сумарна площа прилеглих стін, які піднімаються над покрівлею", "м²"), symbol("r", "мінімальна розрахункова інтенсивність дощу", "л/(с·м²)"), symbol("K", "коефіцієнт за рисунком 1"),
        symbol("q_{20}", "інтенсивність дощу тривалістю 20 хвилин за P = 1 рік", "л/(с·га)"), symbol("B", "параметр для рисунка 1"), symbol("L", "довжина стоку по покрівлі від гребеня до розжолобка або жолоба", "м"),
        symbol("I", "середній ухил поверхні покрівлі", "%"), symbol("n", "показник з таблиці А.1 ДБН В.2.5-75; для P = 1 рік це n₃")
      ]
    }
  };

  /* ---------- Величини, перевірки, стани ---------- */

  const VALUES = [
    ["F", "Розрахункова площа F, м²"], ["B", "Параметр B"], ["kr", "Коефіцієнт ризику kR"], ["Kexact", "K до округлення"], ["K", "Коефіцієнт K"], ["r", "Інтенсивність r, л/(с·м²)"], ["Q", "Витрата Q, л/с"],
    ["load", "Витрата на одну воронку, л/с"], ["needed", "Найменша кількість воронок"]
  ].map(([key, label]) => [key, label, 1e-15]);
  // ID перевірки → [назва, на що спирається]. Порожній перелік: власне застереження калькулятора.
  const CHECKS = {
    "k-undefined": ["Коефіцієнт K", ["dbn64-fig1"]], "k-vertical": ["Нижня частина графіка", ["dbn64-fig1"]], "flat-slope": ["Умови покрівлі й ухил", ["dbn64-t18"]], "slope-small": ["Ухил", []],
    "rain-manual": ["Параметри дощу", ["user"]], "inlet-single": ["Кількість воронок", ["dbn64-22.1.5"]], "inlets": ["Продуктивність воронок", ["dbn64-22.1.11"]], "inlet-document": ["Документ на воронку", ["dbn64-22.1.11"]]
  };
  const TITLES = { ok: INLETS_OK, warn: "Перевірте", bad: "Не виконано", info: "Пояснення" };
  const STATES = {
    undefined: "Витрату не визначено: K поза межами графіка", failed: "Витрату пораховано, воронок за паспортом недостатньо", manual: "Витрату пораховано, воронки не перевірено",
    caution: "Витрату пораховано, є застереження", passed: `Витрату пораховано. ${NO_REMARKS}`, unfilled: "Зону не заповнено"
  };
  const STEPS = [["F", "area"], ["B", "dbn-23"], ["K", "figure-1"], ["r", "dbn-22"], ["Q", "dbn-21"]];

  // Хід розрахунку на сторінці записано розміткою; у знімку лише текст: _{…} нижній індекс, ^{…} степінь.
  const plain = (html) => html.replace(/<sub>(.*?)<\/sub>/g, "_{$1}").replace(/<sup>(.*?)<\/sup>/g, "^{$1}").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

  function toCheck({ id, state, text }) {
    const [label, references] = CHECKS[id];
    return { id, label, cls: state, title: id === "k-undefined" ? "Не визначено" : TITLES[state], detail: text, source: references.length ? sourceText(references).join("; ") : "Застереження калькулятора, не норма", references: [...references] };
  }
  const placeOf = (rain) => !rain.name ? rain.mode === "manual" ? "Населений пункт не вказано" : "" : rain.mode === "manual" ? rain.name : `${VKPlaces.recordName(rain)}, ${rain.region}`;

  // Походження дощу словами: ті самі рядки в перегляді редакції та у звіті.
  const ORIGIN_PLACE = { project: "з картки проєкту", object: "задано для об’єкта", own: "вибрано самостійно" };
  const ORIGIN_CHOICE = { confirmed: "запис таблиці А.1 однозначно відповідає місцю будівництва", engineer: "запис таблиці А.1 вибрав інженер", manual: "значення введено вручну" };
  const originRows = (origin) => !origin ? [] : [
    ["Місце, для якого взято дощ", origin.code ? [origin.name, `код КАТОТТГ ${origin.code}`, origin.point && `точка будівництва ${VKProjects.coordinates(origin.point)}`, ORIGIN_PLACE[origin.place]].filter(Boolean).join(", ") : "не вказано"],
    ["Як визначено параметри дощу", ORIGIN_CHOICE[origin.choice]]
  ];

  function parametersOf({ input: x, risk, zone }, rain) {
    const list = [], manual = rain.mode === "manual";
    const add = (id, name, label, value, unit, more) => list.push({ id, symbol: name, name: label, text: more?.text ?? sig(value, 10), unit, note: "", value, origin: "input", reference: null, dataset: null, ...more });
    add("roofArea", "Fк", "Площа покрівлі", x.roofArea, "м²");
    add("wallArea", "Fст", "Площа прилеглих стін", x.wallArea, "м²", x.wallArea ? {} : { text: "0", note: "Стін над покрівлею немає" });
    add("length", "L", "Довжина стоку", x.length, "м");
    add("slope", "I", "Середній ухил", x.slope, "%");
    add("kr", "kR", "Коефіцієнт ризику", x.kr, "", { text: fmt(x.kr), note: `${risk.text}. Категорія ${risk.category}`, origin: "table", reference: "dbn64-t18", dataset: "DBN64-T18" });
    const from = manual ? { reference: "user", note: rain.source || "Джерело не вказано" } : { origin: "table", reference: "dbn75-a1", dataset: "DBN75-RAIN" };
    add("q20", "q₂₀", "Інтенсивність дощу за P = 1 рік", x.q20, "л/(с·га)", { ...from, text: sig(x.q20, 10) });
    add("n", "n₃", "Показник n, бо P = 1 рік у межах 1,4 > P ≥ 0,7", x.n, "", { ...from, text: fmt(x.n, 4) });
    if (x.count !== null) add("inletCount", "", "Кількість воронок", x.count, "");
    if (x.capacity !== null) add("inletCapacity", "", "Продуктивність однієї воронки за паспортом", x.capacity, "л/с", { note: zone.inletNote.trim() || "Документ не вказано" });
    return list;
  }

  /* ---------- Зона ↔ запис знімка ---------- */

  // record: { itemId, inputs, saved, evaluated, steps, brief }. saved — запис зі знімка: поки введене не змінено, він лишається таким, як збережено.
  function toItem(record, host) {
    const { inputs, saved, evaluated: e } = record, { rain } = inputs;
    if (saved && VKProjects.canonicalJson(saved.inputs) === VKProjects.canonicalJson(inputs)) return saved;
    const base = { itemId: record.itemId ?? VKProjects.newId(), title: inputs.name.trim(), calcVersion: host.CALC_VERSION, methodVersion: host.METHOD_VERSION, normsCheckedAt: METHODS[host.METHOD_VERSION].normsCheckedAt, complete: true, missing: [], inputs };
    const adopted = { place: placeOf(rain), conditions: e.risk?.text ?? "", category: e.risk?.category ?? "" }, extra = { notes: "", warnings: [], infos: [rain.note].filter(Boolean) };
    if (!e.ready) return {
      ...base, adopted, results: null, state: "unfilled", status: `${STATES.unfilled}. ${record.brief}.`, checks: [], reading: { mode: null, reason: null, text: "" }, inlets: "none", parameters: [], steps: [],
      display: Object.fromEntries(["roofArea", "wallArea", "F", "length", "slope", "kr", "B", "K", "r", "Q"].map((key) => [key, null])), rows: [], ...extra, sources: []
    };
    const { input: x, result: z, notes } = e, checks = notes.map(toCheck), has = (cls) => notes.some((n) => n.state === cls), inlets = z.inlets.state;
    const state = z.Q === null ? "undefined" : has("bad") ? "failed" : ["no-passport", "no-count"].includes(inlets) ? "manual" : has("warn") ? "caution" : "passed";
    const parameters = parametersOf(e, rain), steps = record.steps.slice(0, z.Q === null ? 2 : 5).map(([title, substitution, result], i) => ({ id: STEPS[i][0], title: plain(title), formula: STEPS[i][1], substitution: plain(substitution), result: plain(result) }));
    const display = {
      roofArea: sig(x.roofArea, 10), wallArea: x.wallArea ? sig(x.wallArea, 10) : "немає", F: sig(z.F, 8), length: sig(x.length, 8), slope: sig(x.slope, 8), kr: fmt(x.kr), B: sig(z.B, 4),
      K: z.k.value === null ? null : k2(z.k.value), r: z.r === null ? null : sig(z.r, 5), Q: z.Q === null ? null : fmt(z.Q)
    };
    const used = Object.keys(REFERENCES).filter((id) => id !== "user" && (["dbn64-22.1.10", "dbn64-22.1.12", "dbn64-t18", "dbn64-fig1"].includes(id) || id === "dbn75-a1" && rain.mode === "table" || checks.some((c) => c.references.includes(id))));
    const unit = (text, name) => text === null ? "не визначено" : `${text} ${name}`.trim();
    return {
      ...base, adopted, results: { F: z.F, B: z.B, kr: x.kr, Kexact: z.k.exact, K: z.k.value, r: z.r, Q: z.Q, load: z.inlets.load ?? null, needed: z.inlets.needed ?? null },
      state, status: STATES[state] + ".", checks, reading: { mode: z.k.mode, reason: z.k.reason, text: z.k.value === null ? RoofRunoff.whyNoK(z.k.reason, z.B, x.n) : RoofRunoff.howK(z.k, x.n) }, inlets,
      parameters, steps, display, ...extra,
      rows: [
        ["Населений пункт", adopted.place], ["Параметри дощу", `q₂₀ = ${sig(x.q20, 10)} л/(с·га), n₃ = ${fmt(x.n, 4)}${rain.mode === "manual" ? ", введено вручну" : ""}`], ...originRows(rain.origin), ["Площа покрівлі Fк", `${display.roofArea} м²`], ["Прилеглі стіни Fст", x.wallArea ? `${display.wallArea} м²` : "немає"],
        ["Розрахункова площа F", `${display.F} м²`], ["Довжина стоку L", `${display.length} м`], ["Середній ухил I", `${display.slope} %`], ["Умови покрівлі", `${adopted.conditions}. Категорія ${adopted.category}, kR = ${display.kr}`],
        ["Параметр B", display.B], ["Коефіцієнт K", display.K ?? "не визначено"], ["Інтенсивність r", unit(display.r, "л/(с·м²)")], ["Витрата Q", unit(display.Q, "л/с")],
        ...(x.count !== null ? [["Кількість воронок", String(x.count)]] : []), ...(x.capacity !== null ? [["Продуктивність воронки за паспортом", `${fmt(x.capacity, 3)} л/с`]] : []), ...(inputs.inletNote.trim() ? [["Тип воронки й документ", inputs.inletNote.trim()]] : [])
      ],
      sources: [...sourceText(used), ...(rain.mode === "manual" ? [`Параметри дощу введено вручну: ${rain.source || "джерело не вказано"}`] : [])]
    };
  }
  const toRecord = (item) => ({ itemId: item.itemId, inputs: item.inputs, saved: item });

  /* ---------- Редакція ---------- */

  const usedDatasets = (items) => { const used = new Set(items.flatMap((x) => x.parameters.map((y) => y.dataset))); return Object.keys(DATASETS).filter((id) => id === "DBN64-FIG1" || used.has(id)).map((id) => ({ id, sourceVersion: DATASETS[id], embedded: id !== "DBN75-RAIN" })); };

  function snapshotExtras(items, host) {
    const versions = [...new Set(items.map((x) => x.methodVersion))].filter((x) => Object.hasOwn(METHODS, x)), methods = versions.map((version) => ({ version, ...METHODS[version] }));
    const used = new Set([...items.flatMap((x) => [...x.checks.flatMap((y) => y.references), ...x.parameters.map((y) => y.reference)]), ...methods.flatMap((x) => x.formulas.map((y) => y.reference))]);
    const references = Object.keys(REFERENCES).filter((id) => used.has(id)).map((id) => { const [kind, title, edition, clause, url] = REFERENCES[id]; return { id, kind, title, edition, clause, url }; });
    return { methods, references, notices: host.notices() };
  }

  function summaryOf(items) {
    const count = (state) => items.filter((x) => x.state === state).length, known = items.filter((x) => Number.isFinite(x.results?.Q)), sum = (key) => known.reduce((total, x) => total + x.results[key], 0);
    const label = items.length === 1 ? "Q" : known.length === items.length ? "Q усієї покрівлі" : `Q лише ${known.length} з ${items.length} зон`;
    return {
      itemCount: items.length, warningCount: items.length - count("passed"), failedCount: count("failed"), manualCheckCount: count("manual") + count("undefined"), undefinedCount: count("undefined"),
      values: known.length ? [{ key: "Q", label, text: fmt(sum("Q")), unit: "л/с" }, { key: "F", label: "F", text: sig(sum("F"), 8), unit: "м²" }] : [{ key: "Q", label: "Q", text: "не визначено", unit: "" }]
    };
  }
  // Редакцію з незаповненою зоною не зберігаємо: її сума була б неповною без пояснення.
  function problem(items) {
    const open = items.filter((x) => x.state === "unfilled");
    return open.length ? `Спершу заповніть дані або видаліть зайве: ${open.map((x) => `«${x.title || "без назви"}» (${x.status.replace(`${STATES.unfilled}. `, "").replace(/\.$/, "").toLowerCase()})`).join("; ")}.` : "";
  }

  const remark = ({ checks }) => checks.filter((x) => x.cls === "bad" || x.cls === "warn").map((x) => x.label).join("; ") || NO_REMARKS;
  const TABLE = [["Зона", "", (x) => x.title], ["Fк", "м²", (x) => x.display.roofArea], ["Fст", "м²", (x) => x.display.wallArea], ["F", "м²", (x) => x.display.F], ["L", "м", (x) => x.display.length], ["I", "%", (x) => x.display.slope],
    ["kR", "", (x) => x.display.kr], ["B", "", (x) => x.display.B], ["K", "", (x) => x.display.K], ["r", "л/(с·м²)", (x) => x.display.r], ["Q", "л/с", (x) => x.display.Q ?? "не визначено"], ["Застереження", "", remark]];

  const SPEC = {
    calculatorId: "roof-runoff", title: "Дощовий стік з покрівлі", segmentField: "zoneName", dataVersion: 1, resultRequired: true, live: true, problem,
    words: { one: "зона", few: "зони", many: "зон", title: "Зона", whole: "усю покрівлю", home: "звичайного розрахунку", unchanged: "Дані зон не змінилися" },
    versionChanges: VERSION_CHANGES, values: VALUES, addedLater: [], table: TABLE, toItem, toRecord, usedDatasets, summaryOf, snapshotExtras
  };

  return Object.freeze({ connect: (host) => VKProjectCalculator.connect(SPEC, host), VERSION_CHANGES, REFERENCES, METHODS, DATASETS });
})();
