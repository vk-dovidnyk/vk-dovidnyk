// Самопливна каналізація у «Проєктах»: перехідник між калькулятором і спільною частиною assets/projects-calculator.js.
// Формул тут немає: усі числа рахує сторінка calculators/sewer-hydraulics.html. Тут лише назви джерел, паспорт методики
// та перетворення запису відомості на ділянку знімка. Поля знімка: docs/projects/DATA_FORMAT_V1.md, розділ 5.6.
// Без спільної частини калькулятор працює як звичайно, лише без «Проєктів».
const VKSewerHydraulics = typeof VKProjectCalculator === "undefined" ? undefined : (() => {
  "use strict";
  const { textOf, textOrNull, numberOrNull } = VKProjectCalculator;

  // Зміни калькулятора після 0.8.0, від яких можуть змінитися числа або висновки перевірок. Нові записи додавати в кінець.
  const VERSION_CHANGES = [];

  /* ---------- Джерела: ID → [вид, назва, видання, пункт або таблиця, адреса] ---------- */

  const DBN = ["norm", "ДБН В.2.5-75:2013 «Каналізація. Зовнішні мережі та споруди. Основні положення проектування»", "2013, зі Зміною № 1, чинною з 01.02.2019, та поправкою до неї"];
  const DBN_URL = "https://e-construction.gov.ua/laws_detail/3871703014750291581";
  const dbn = (clause) => [...DBN, clause, DBN_URL];
  const REFERENCES = {
    "dbn75-8.2.1": dbn("п. 8.2.1"), "dbn75-8.3.1": dbn("п. 8.3.1"), "dbn75-8.4.1": dbn("п. 8.4.1"), "dbn75-8.4.3": dbn("п. 8.4.3"),
    "dbn75-8.4.7": dbn("п. 8.4.7"), "dbn75-8.5.1": dbn("п. 8.5.1"), "dbn75-t5": dbn("таблиця 5"), "dbn75-t6": dbn("таблиця 6"),
    "dbn75-t6-n1": dbn("таблиця 6, примітка 1"), "dbn75-t6-n2": dbn("таблиця 6, примітка 2"), "dbn75-t6-n4": dbn("таблиця 6, примітка 4"),
    "dstu-40": ["norm", "ДСТУ-Н Б В.2.5-40:2009", "2009", "п. 6.5.5", ""],
    "iec-63461": ["standard", "IEC 63461:2024", "2024", "таблиця B.3", ""],
    "lukynykh": ["handbook", "Лукиних А. А., Лукиних Н. А. Таблицы для гидравлического расчета канализационных сетей и дюкеров по формуле акад. Н. Н. Павловского", "1974", "вступ", ""],
    "ppi": ["handbook", "PPI Handbook of PE Pipe", "2nd ed.", "Table 2-11", ""],
    "uni-bell": ["handbook", "Uni-Bell PVC Pipe Design and Construction Handbook", "2012", "ch. 9, p. 9.82", ""],
    "pipe-pvc": ["standard", "EN 1401-1:2019+A1:2023", "2023", "Table 6", ""],
    "pipe-pp": ["standard", "EN 1852-1:2018+A1:2022", "2022", "таблиця 4 або 5, номер треба уточнити за стандартом", ""],
    "pipe-pe": ["standard", "ДСТУ EN 12666-1:2022", "2022", "таблиця 3", ""],
    "pipe-ceramic": ["standard", "EN 295-1:2013", "2013", "Table 1", ""],
    "pipe-concrete": ["handbook", "Типовий ряд номінальних DN/ID залізобетонних труб", "", "", ""],
    "pipe-castiron": ["standard", "EN 598:2007+A1:2009", "2009", "", ""],
    "pipe-steel": ["standard", "EN 10220:2002", "2002", "", ""],
    "pipe-corrugated": ["handbook", "Технічний каталог двостінних труб (EN 13476-3)", "", "", ""],
    "user": ["user", "Ручне значення користувача; джерело треба зазначити в проєкті", "", "", ""]
  };
  const SHORT_DBN = "ДБН В.2.5-75:2013 зі Зміною № 1";
  // Коротке посилання для сторінки «Проєкти». Пункти того самого документа перелічуються через кому.
  function sourceText(ids) {
    const byTitle = new Map();
    for (const id of ids) { const [kind, title, , clause] = REFERENCES[id], name = kind === "norm" && title === DBN[1] ? SHORT_DBN : title; byTitle.set(name, [...byTitle.get(name) ?? [], clause].filter(Boolean)); }
    return [...byTitle].map(([title, clauses]) => [title, ...clauses].join(", ")).join("; ");
  }

  // Набори бібліотеки. Порядок і версії джерел як у data/library/catalog.csv.
  const DBN_TEXT = "Актуалізований текст зі Зміною № 1";
  const DATASETS = {
    "PIPE-STEEL-10220": "2002", "PIPE-SEWER-PVC": "2023", "PIPE-SEWER-PP": "2022", "PIPE-SEWER-PE": "2022", "PIPE-SEWER-CONCRETE": null, "PIPE-SEWER-CERAMIC": "2013",
    "PIPE-SEWER-CASTIRON": "2009", "PIPE-SEWER-CORRUGATED": null, "HYD-VISCOSITY": null, "HYD-SEWER-N": "2012; 1974",
    "DBN75-T5": DBN_TEXT + " і поправкою", "DBN75-T6": DBN_TEXT, "DBN75-VMAX": DBN_TEXT, "DBN75-DMIN-IMIN": DBN_TEXT
  };
  const VISCOSITY = { "iec-63461": "2024", "dstu-40": "2009" };

  /* ---------- Паспорти методики. Паспорт випущеної версії не редагувати, нову версію додавати поруч ---------- */

  // Повний текст: calculators/data/sewer-hydraulics/METHOD_1.0.md.
  const formula = (id, text, number, reference) => ({ id, text, number, reference }), symbol = (name, meaning, unit = "") => ({ symbol: name, meaning, unit });
  const METHODS = {
    "1.0": {
      scope: "Круглі самопливні труби, рівномірний рух, господарсько-побутова або дощова мережа. Для виробничих стоків показано лише гідравліку: загального висновку «вимоги виконано» для них немає.",
      limitations: [
        "Не охоплює загальносплавну мережу, канали іншої форми, лотки, дюкери, напірні ділянки, підпір, визначення самої витрати, глибину закладання та з'єднання ділянок у мережу.",
        "Для заданої витрати глибину знайдено від дна до найбільшого дозволеного наповнення. Якщо розв'язків кілька, взято найменшу глибину.",
        "ДБН не уточнює, чи діаметр у таблиці 6 і пунктах 8.3.1, 8.5.1 є внутрішнім, чи умовним. Для таблиці 6 взято внутрішній. Для діаметрів між рядками таблиці автоматичного висновку немає.",
        "Для дощової мережі з пластмасових труб 1000–2000 мм висновок про найменшу швидкість є лише там, де збігаються обидва прочитання примітки 1 до таблиці 6.",
        "Гофровану трубу пораховано як гладку круглу за внутрішнім діаметром. Це спрощення.",
        "Розміри труб ще не звірено зі стандартами повністю. Внутрішній діаметр пластмасових труб, обчислений за найменшою товщиною стінки, є оцінкою."
      ],
      formulas: [
        formula("theta", "θ = 2·arccos(1 − 2h/D)", "", null), formula("area", "A = D²/8·(θ − sin θ)", "", null),
        formula("perimeter", "χ = θ·D/2", "", null), formula("radius", "R = A/χ", "", null),
        formula("dbn-10", "Q = A·v", "(10)", "dbn75-8.2.1"),
        formula("dbn-11", "v = C·√(R·i)", "(11)", "dbn75-8.2.1"), formula("dbn-12", "C = Rʸ/n₁", "(12)", "dbn75-8.2.1"),
        formula("dbn-13", "y = 2,5·√n₁ − 0,13 − 0,75·√R·(√n₁ − 0,1)", "(13)", "dbn75-8.2.1"),
        formula("dbn-14", "i = λ·v²/(8·R·g)", "(14)", "dbn75-8.2.1"), formula("dbn-15", "1/√λ = −2·lg(Δ/(13,68·R) + a₂/Re), Δ і R у сантиметрах", "(15)", "dbn75-8.2.1"),
        formula("reynolds", "Re = 4·R·v/ν, прийнято в калькуляторі: ДБН виразу для Re не наводить", "", null),
        formula("manning", "v = R^(2/3)·√i/nₘ, довідковий метод Маннінга, у ДБН В.2.5-75:2013 його немає", "", null)
      ],
      symbols: [
        symbol("D", "внутрішній діаметр труби", "м"), symbol("h", "глибина потоку", "м"), symbol("h/D", "наповнення"), symbol("θ", "кут змоченої дуги", "рад"),
        symbol("A", "площа потоку", "м²"), symbol("χ", "змочений периметр", "м"), symbol("R", "гідравлічний радіус", "м"), symbol("i", "ухил"),
        symbol("v", "швидкість", "м/с"), symbol("Q", "витрата", "м³/с"), symbol("g", "прискорення вільного падіння, 9,80665", "м/с²"),
        symbol("Δ", "еквівалентна шорсткість", "см"), symbol("a₂", "коефіцієнт шорсткості за таблицею 5 ДБН"), symbol("λ", "коефіцієнт гідравлічного тертя"),
        symbol("Re", "число Рейнольдса"), symbol("ν", "кінематична в'язкість", "м²/с"), symbol("C", "коефіцієнт у формулі (11)", "м^0,5/с"),
        symbol("n₁", "коефіцієнт шорсткості у формулах (12) і (13)"), symbol("y", "показник степеня"), symbol("nₘ", "коефіцієнт Маннінга")
      ]
    }
  };

  /* ---------- Величини, перевірки, стани ---------- */

  const TOLERANCE = 1e-15;
  const VALUES = [
    ["Q", "Витрата Q, л/с", 1000], ["Qfull", "Витрата повної труби, л/с", 1000], ["v", "Швидкість v, м/с"], ["vFull", "Швидкість повної труби, м/с"],
    ["fill", "Наповнення h/D"], ["h", "Глибина h, м"], ["D", "Внутрішній діаметр, мм", 1000], ["i", "Ухил i"], ["R", "Гідравлічний радіус R, м"], ["chi", "Змочений периметр χ, м"],
    ["A", "Площа потоку A, м²"], ["theta", "Кут θ, рад"], ["nu", "В’язкість ν, м²/с"], ["Re", "Число Рейнольдса Re"], ["lambda", "Коефіцієнт λ"], ["deltaCm", "Шорсткість Δ, см"], ["a2", "Коефіцієнт a₂"],
    ["n1", "Коефіцієнт n₁"], ["y", "Показник y"], ["C", "Коефіцієнт C"], ["nManning", "Коефіцієнт nₘ"]
  ].map(([key, label, scale]) => [key, label, TOLERANCE, scale]);
  const CHECKS = {
    "fill-domestic": "Наповнення господарсько-побутової мережі", "fill-storm": "Наповнення дощової мережі", "velocity-min": "Найменша швидкість", "velocity-max": "Найбільша швидкість",
    "diameter-min": "Діаметр", "slope-min": "Ухил", "method-reference": "Метод Маннінга", "corrugated": "Гофрована труба"
  };
  // Перевірки, які не спираються на норму.
  const OWN_SOURCES = { "method-reference": "Довідковий метод, у ДБН В.2.5-75:2013 його немає", "corrugated": "Спрощення розрахунку, не норма" };
  const RESULTS = { passed: ["ok", "Виконано"], failed: ["bad", "Не виконано"], manual: ["warn", "Перевірте вручну"], caution: ["warn", "Застереження"] };
  const STATES = { failed: "Є невиконані вимоги", manual: "Частину вимог потрібно перевірити вручну", caution: "Вимоги виконано, є застереження", passed: "Перевірені вимоги ДБН виконано" };
  const DISPLAY = ["network", "Q", "ID", "OD", "designation", "fill", "v", "R", "i", "method", "roughness", "source", "Re", "lambda"];
  const OLD_ROWS = [["Мережа", "network"], ["Труба", "designation"], ["ID, мм", "ID"], ["Ухил", "i"], ["Q, л/с", "Q"], ["Наповнення", "fill"], ["Швидкість, м/с", "v"], ["R, м", "R"], ["Метод", "method"], ["Параметри опору", "roughness"], ["Re", "Re"], ["λ", "lambda"]];
  // Чого немає в записах, зроблених до 0.8.0.
  const MISSING = ["inputs", "results", "parameters", "steps", "versions", "limits"];
  const SEPARATOR = " | ";

  const resultOfOld = (x) => x.ok === false ? "failed" : x.warn || !x.ok ? "manual" : "passed";
  const remarks = (checks) => checks.filter((x) => x.result !== "passed").map((x) => x.detail);

  function toCheck(x) {
    const complete = Object.hasOwn(CHECKS, x.id), result = complete ? x.result : resultOfOld(x), [cls, title] = RESULTS[result], references = complete ? [...x.references] : [];
    return {
      id: complete ? x.id : "legacy", label: complete ? CHECKS[x.id] : "Перевірка", cls, title, detail: textOf(x.text), source: OWN_SOURCES[x.id] ?? sourceText(references),
      result, actual: complete && x.actual ? { ...x.actual } : null, limits: complete ? x.limits.map((y) => ({ ...y })) : [], reason: complete ? x.reason : "", references
    };
  }

  /* ---------- Запис відомості ↔ ділянка знімка ---------- */

  // Старі записи не доповнюються: чого в них немає, те позначено як відсутнє.
  function toItem(record, host) {
    const complete = host.hasInputs(record), checks = (Array.isArray(record.checks) ? record.checks : []).map(toCheck);
    const display = Object.fromEntries(DISPLAY.map((key) => [key, textOrNull(record[key])]));
    // Тексти перевірок уже є в checks, тому в примітках лишається тільки решта.
    const known = remarks(checks), extra = textOf(record.notes).split(SEPARATOR).filter((x) => x && !known.includes(x));
    const several = complete && record.solution.count > 1;
    const state = complete ? record.state : checks.some((x) => x.result === "failed") ? "failed" : "manual";
    const used = complete ? [...new Set([...checks.flatMap((x) => x.references), ...record.parameters.map((x) => x.reference).filter(Boolean)])] : [];
    return {
      itemId: record.itemId ?? VKProjects.newId(), title: textOf(record.segment),
      calcVersion: textOrNull(record.calcVersion), methodVersion: textOrNull(record.methodVersion), normsCheckedAt: textOrNull(record.normsCheckedAt), calculatedAt: textOrNull(record.calculatedAt),
      complete, missing: complete ? [] : [...MISSING], inputs: complete ? { ...record.inputs } : null,
      adopted: {
        network: complete ? record.networkName : textOf(record.network), site: textOf(record.site), material: textOf(record.material),
        pipe: textOf(record.designation) || (record.ID ? `ID ${record.ID} мм` : ""), dn: numberOrNull(record.nominal), method: textOf(record.method)
      },
      results: complete ? Object.fromEntries(VALUES.map(([key]) => [key, numberOrNull(record.results[key])])) : null,
      state, status: complete ? record.status : STATES[state] + ".",
      checks,
      parameters: complete ? record.parameters.map((x) => ({ ...x })) : [], steps: complete ? record.steps.map((x) => ({ ...x })) : [],
      solution: complete ? { ...record.solution, others: [...record.solution.others] } : null,
      display, rows: complete ? record.rows.map((x) => x.map(textOf)) : OLD_ROWS.filter(([, key]) => display[key]).map(([name, key]) => [name, display[key]]),
      notes: (several ? extra.slice(1) : extra).join(SEPARATOR), warnings: several ? extra.slice(0, 1).map((text) => ({ cls: "warn", text })) : [],
      infos: [record.pipeNote].filter(Boolean).map(textOf), sources: complete ? sourceText(used).split("; ") : [record.source].filter(Boolean).map(textOf)
    };
  }

  function toRecord(item) {
    const { adopted: a, results, solution } = item;
    const checks = item.checks.map(({ id, detail: text, result, actual, limits, reason, references }) => {
      const verdict = result === "passed" ? { ok: true } : result === "failed" ? { ok: false } : { warn: true };
      return id === "legacy" ? { ...verdict, text } : { actual, limits, reason, references, id, ...verdict, text, result };
    });
    return {
      id: item.itemId, itemId: item.itemId, segment: item.title, ...item.display, material: a.material,
      notes: [...item.warnings.map((x) => x.text), item.notes, ...remarks(item.checks)].filter(Boolean).join(SEPARATOR), checks,
      ...(item.complete && {
        calcVersion: item.calcVersion, methodVersion: item.methodVersion, normsCheckedAt: item.normsCheckedAt, calculatedAt: item.calculatedAt,
        state: item.state, status: item.status, networkName: a.network, site: a.site, nominal: a.dn, pipeNote: item.infos[0] ?? "",
        results, parameters: item.parameters, steps: item.steps, solution, rows: item.rows, inputs: item.inputs
      })
    };
  }

  /* ---------- Редакція ---------- */

  function usedDatasets(items) {
    const used = new Set(), viscosity = new Set();
    for (const { complete, parameters, checks } of items) {
      if (!complete) continue;
      used.add("DBN75-VMAX").add("DBN75-DMIN-IMIN");
      for (const { dataset, reference } of parameters) if (dataset) { used.add(dataset); if (dataset === "HYD-VISCOSITY") viscosity.add(VISCOSITY[reference]); }
      if (checks.some((x) => x.limits.length && x.references.includes("dbn75-t6"))) used.add("DBN75-T6");
    }
    const version = (id) => id === "HYD-VISCOSITY" ? [...viscosity].sort().join("; ") : DATASETS[id];
    return Object.keys(DATASETS).filter((id) => used.has(id)).map((id) => ({ id, sourceVersion: version(id), embedded: true }));
  }

  // Паспорти методики й джерела записуються один раз на редакцію, ділянки посилаються на них за ID.
  function snapshotExtras(items) {
    const complete = items.filter((x) => x.complete), versions = [...new Set(complete.map((x) => x.methodVersion))].filter((x) => Object.hasOwn(METHODS, x));
    const methods = versions.map((version) => ({ version, normsCheckedAt: complete.filter((x) => x.methodVersion === version).map((x) => x.normsCheckedAt).sort().at(-1), ...METHODS[version] }));
    const used = new Set([
      ...complete.flatMap((x) => [...x.checks.flatMap((y) => y.references), ...x.parameters.map((y) => y.reference)]),
      ...methods.flatMap((x) => x.formulas.map((y) => y.reference))
    ]);
    const references = Object.keys(REFERENCES).filter((id) => used.has(id)).map((id) => { const [kind, title, edition, clause, url] = REFERENCES[id]; return { id, kind, title, edition, clause, url }; });
    return { methods, references };
  }

  function summaryOf(items) {
    const count = (state) => items.filter((x) => x.state === state).length, value = (key, label, text, unit) => ({ key, label, text: text || "—", unit });
    const counts = { itemCount: items.length, warningCount: items.length - count("passed"), failedCount: count("failed"), manualCheckCount: count("manual") };
    if (items.length === 1) {
      const [{ display, solution }] = items, v = value("v", "v", display.v, "м/с");
      return { ...counts, values: [solution?.kind === "given" ? value("Q", "Q", display.Q, "л/с") : value("fill", "h/D", textOf(display.fill).replace(/\s*%$/, ""), "%"), v] };
    }
    const speed = (x) => x.results?.v ?? (x.display.v ? Number(x.display.v.replace(",", ".")) : NaN), sorted = items.filter((x) => Number.isFinite(speed(x))).sort((a, b) => speed(a) - speed(b));
    return { ...counts, values: sorted.length ? [value("vMin", "v найменша", sorted[0].display.v, "м/с"), value("vMax", "v найбільша", sorted.at(-1).display.v, "м/с")] : [] };
  }

  const TABLE = [["Ділянка", "", (x) => x.title], ["Мережа", "", (x) => x.display.network], ["Труба", "", (x) => x.adopted.pipe], ["ID", "мм", (x) => x.display.ID], ["Ухил", "", (x) => x.display.i],
    ["Q", "л/с", (x) => x.display.Q], ["h/D", "", (x) => x.display.fill], ["v", "м/с", (x) => x.display.v], ["Метод і шорсткість", "", (x) => [x.display.method, x.display.roughness].filter(Boolean).join("; ")], ["Стан", "", (x) => STATES[x.state]]];

  const SPEC = {
    calculatorId: "sewer-hydraulics", title: "Самопливна каналізація", segmentField: "segmentName", dataVersion: 1, resultRequired: true,
    versionChanges: VERSION_CHANGES, values: VALUES, addedLater: [], table: TABLE, toItem, toRecord, usedDatasets, summaryOf, snapshotExtras
  };

  return Object.freeze({ connect: (host) => VKProjectCalculator.connect(SPEC, host), VERSION_CHANGES, REFERENCES, METHODS, DATASETS });
})();
