// Напірний водопровід у «Проєктах»: перехідник між калькулятором і спільною частиною assets/projects-calculator.js.
// Формул тут немає: усі числа рахує сторінка calculators/water-pressure.html.
// Поля знімка: docs/projects/DATA_FORMAT_V1.md, розділ 5.
// Без спільної частини калькулятор працює як звичайно, лише без «Проєктів».
const VKWaterPressure = typeof VKProjectCalculator === "undefined" ? undefined : (() => {
  "use strict";
  const { textOf, textOrNull, numberOrNull } = VKProjectCalculator;

  // Зміни калькулятора, від яких можуть змінитися числа або висновки перевірок. Нові записи додавати в кінець.
  const VERSION_CHANGES = [
    { calcVersion: "0.4.1", methodVersion: "1.1", text: "Для труб PE у таблиці 36 приймається умовний діаметр за таблицею відповідності, а не зовнішній." },
    { calcVersion: "0.5.0", methodVersion: "1.2", text: "Для PE 900 мм у насосній станції висновку за таблицею 36 немає: умовний діаметр невідомий." }
  ];
  const DISPLAY = ["Q", "v", "i", "Hf", "Hl", "H", "L", "OD", "e", "ID", "flowInput", "initialPressure", "elevationDifference", "endPressure"];
  // Величини для порівняння. Коефіцієнт переводить число з одиниць SI в одиниці, показані на сторінці.
  const METERS = 1e-9, OTHER = 1e-15;
  const VALUES = [
    ["Hf", "Втрати на тертя Hтер, м", METERS], ["Hl", "Місцеві втрати Hмісц, м", METERS], ["H", "Сумарні втрати HΣ, м", METERS],
    ["end", "Тиск у кінці, м вод. ст.", METERS], ["initial", "Тиск на початку, м вод. ст.", METERS], ["dz", "Різниця відміток Δz, м", METERS],
    ["v", "Швидкість v, м/с", OTHER], ["i", "Гідравлічний ухил i, м/км", OTHER, 1000], ["Q", "Витрата Q, л/с", OTHER, 1000],
    ["d", "Внутрішній діаметр, мм", OTHER, 1000], ["L", "Довжина L, м", OTHER], ["A", "Площа перерізу, м²", OTHER], ["nu", "В’язкість ν, м²/с", OTHER],
    ["Re", "Число Рейнольдса Re", OTHER], ["lambda", "Коефіцієнт опору λ", OTHER], ["m", "Показник m", OTHER], ["A0", "Коефіцієнт A₀", OTHER], ["A1", "Коефіцієнт A₁", OTHER], ["C", "Коефіцієнт C", OTHER]
  ];
  // Порядок і версії джерел як у data/library/catalog.csv.
  const DATASETS = {
    "PIPE-DN-OD": "Дата файла невідома", "PIPE-PE-PRESSURE": "Дата файла невідома", "PIPE-STEEL-8943": "2019", "PIPE-STEEL-8936": "2019", "HYD-VISCOSITY": null,
    "DBN74-K": "Актуалізований текст зі Зміною № 1", "NORM-VELOCITY": "Актуалізовані тексти зі Змінами № 1", "OWNER-DECISIONS": "26.12.2026"
  };

  /* ---------- Запис відомості ↔ ділянка знімка ---------- */

  // Старі записи не доповнюються: чого в них немає, те позначено як відсутнє.
  function toItem(record, host) {
    const data = record.reportData ?? {}, calc = data.calc ?? null, velocity = data.velocity ?? {}, complete = host.hasInputs(record);
    const rows = Array.isArray(data.intermediateRows) ? data.intermediateRows.map((x) => [textOf(x[0]), textOf(x[1])]) : [];
    return {
      itemId: record.itemId ?? VKProjects.newId(), title: textOf(record.segment),
      calcVersion: textOrNull(record.calcVersion), methodVersion: textOrNull(record.methodVersion),
      complete, missing: complete ? [] : ["inputs"], inputs: complete ? { ...record.inputs } : null,
      adopted: {
        pipe: textOf(record.pipe), pipeSource: textOf(record.source), standard: textOf(record.steelStandard), method: textOf(record.method),
        dn: numberOrNull(record.DN), dnNote: textOrNull(record.dnSource), flowUnit: textOf(record.flowUnit), use: textOf(record.segmentUse),
        localMode: textOrNull(calc?.localMode), zeta: numberOrNull(calc?.zeta), percent: numberOrNull(calc?.percent)
      },
      results: calc && Object.fromEntries(VALUES.map(([key]) => [key, numberOrNull(calc[key])])),
      display: { ...Object.fromEntries(DISPLAY.map((key) => [key, textOrNull(record[key])])), L: textOf(host.historyLength(record)) },
      velocity: {
        bad: host.historyVelocityBad(record), note: textOf(record.velocityNote),
        cls: velocity.cls ?? null, title: textOrNull(velocity.title), detail: textOrNull(velocity.detail), source: textOrNull(velocity.source)
      },
      checks: (velocity.checks ?? []).map((x) => ({ label: textOf(x.label), cls: x.cls, title: textOf(x.title), detail: textOf(x.detail), source: textOf(x.source) })),
      status: textOf(data.status), notes: host.storedNotes(record),
      warnings: host.reportWarnings(data).map((x) => ({ cls: x.cls === "bad" ? "bad" : "warn", text: x.text })),
      infos: host.reportInfos(data).map((x) => x.text), sources: [...host.reportSources(data)], rows
    };
  }

  // Запис для відомості та звітів. Порожні частини лишаються відсутніми, як у старому записі.
  function toRecord(item) {
    const { adopted: a, results, velocity: { bad, note, ...velocity } } = item;
    const calc = results && { ...results, localMode: a.localMode, zeta: a.zeta, percent: a.percent };
    return {
      id: item.itemId, itemId: item.itemId, segment: item.title, calcVersion: item.calcVersion ?? undefined, methodVersion: item.methodVersion ?? undefined,
      ...(item.inputs && { inputs: item.inputs }), ...item.display,
      pipe: a.pipe, source: a.pipeSource, steelStandard: a.standard, method: a.method, DN: a.dn, dnSource: a.dnNote, flowUnit: a.flowUnit, segmentUse: a.use,
      velocityBad: bad, velocityNote: note, notes: item.notes,
      reportData: item.rows.length ? {
        ...(calc && { calc }), ...(velocity.cls && { velocity: { ...velocity, checks: item.checks.length ? item.checks : undefined } }),
        intermediateRows: item.rows, ...(item.sources.length && { sources: item.sources }), status: item.status, warnings: item.warnings, infos: item.infos
      } : undefined
    };
  }

  function usedDatasets(items) {
    const used = new Set(["DBN74-K", "PIPE-DN-OD"]);
    for (const { adopted: { pipe, pipeSource, use }, rows } of items) {
      const pe = pipe.startsWith("PE"), pump = use === "pumpSuction" || use === "pumpDischarge";
      if (pe) used.add("PIPE-PE-PRESSURE");
      if (pipeSource === "ДСТУ 8943:2019, таблиця 1") used.add("PIPE-STEEL-8943");
      if (pipeSource === "ДСТУ 8936:2019, таблиця 1") used.add("PIPE-STEEL-8936");
      if (rows.some(([name, value]) => name === "Температура води" && value.endsWith("°C"))) used.add("HYD-VISCOSITY");
      if (pump) used.add("NORM-VELOCITY");
      if (use === "external" || (pump && pe)) used.add("OWNER-DECISIONS");
    }
    return Object.entries(DATASETS).filter(([id]) => used.has(id)).map(([id, sourceVersion]) => ({ id, sourceVersion, embedded: true }));
  }

  function summaryOf(items) {
    const warningCount = items.filter((x) => x.warnings.length).length, value = (key, label, text, unit) => ({ key, label, text: text ?? "—", unit });
    if (items.length === 1) return { itemCount: 1, warningCount, values: [value("H", "HΣ", items[0].display.H, "м")] };
    const speed = (x) => x.results?.v ?? Number(textOf(x.display.v).replace(",", ".")), sorted = items.filter((x) => Number.isFinite(speed(x))).sort((a, b) => speed(a) - speed(b));
    return { itemCount: items.length, warningCount, values: sorted.length ? [value("vMin", "v найменша", sorted[0].display.v, "м/с"), value("vMax", "v найбільша", sorted.at(-1).display.v, "м/с")] : [] };
  }

  const TABLE = [["Ділянка", "", (x) => x.title], ["Труба", "", (x) => x.adopted.pipe], ["L", "м", (x) => x.display.L], ["Q", "л/с", (x) => x.display.Q], ["v", "м/с", (x) => x.display.v],
    ["i", "м/км", (x) => x.display.i], ["HΣ", "м", (x) => x.display.H], ["Тиск у кінці", "м вод. ст.", (x) => x.display.endPressure]];

  const SPEC = {
    calculatorId: "water-pressure", title: "Напірний водопровід", segmentField: "segment",
    // Re немає в записах до 0.6.0.
    versionChanges: VERSION_CHANGES, values: VALUES, addedLater: ["Re"], table: TABLE, toItem, toRecord, usedDatasets, summaryOf
  };

  return Object.freeze({ connect: (host) => VKProjectCalculator.connect(SPEC, host), VERSION_CHANGES });
})();
