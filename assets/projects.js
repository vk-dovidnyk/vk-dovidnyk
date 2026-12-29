// Спільне сховище «Проєктів»: записи в IndexedDB, чернетки, кошик, файли.
// Формат даних: docs/projects/DATA_FORMAT_V1.md, версія 1. Інженерних формул тут немає.
// Модуль працює лише з даними на цьому пристрої й не звертається до мережі.
const VKProjects = (() => {
  "use strict";

  const DB_NAME = "vk-projects";
  const FORMAT_ID = "vk-dovidnyk-projects";
  const FORMAT_VERSION = 1, SNAPSHOT_VERSION = 1, DRAFT_VERSION = 1;
  const LIMITS = Object.freeze({ fileBytes: 100 * 1024 * 1024, name: 300, note: 5000, text: 20000, items: 2000, records: 10000, depth: 20 });
  const STORES = ["meta", "projects", "calculations", "revisions", "snapshots", "drafts", "imports"];
  const EXTENSIONS = { project: ".vk-project.json", workspace: ".vk-workspace.json", "workspace-part": ".vk-workspace-part.json", recovery: ".vk-recovery.json" };

  // Кожна помилка має код для сторінки й готовий текст для користувача.
  class ProjectsError extends Error {
    constructor(code, message, details = {}) {
      super(message);
      this.name = "ProjectsError";
      this.code = code;
      this.details = details;
    }
  }
  const fail = (code, message, details) => { throw new ProjectsError(code, message, details); };
  const newId = () => crypto.randomUUID();
  const now = () => new Date().toISOString();

  /* ---------- Канонічний JSON за RFC 8785 і контрольна сума ---------- */

  const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  const quote = (value) => {
    if (LONE_SURROGATE.test(value)) fail("bad-text", "У даних є пошкоджений символ, тому контрольну суму порахувати не можна.");
    return JSON.stringify(value);
  };

  function canonicalJson(value, depth = 1) {
    if (value === null || typeof value === "boolean") return String(value);
    if (typeof value === "string") return quote(value);
    if (typeof value === "number") {
      if (!Number.isFinite(value)) fail("bad-number", "У даних є число, яке неможливо записати у файл.");
      return JSON.stringify(value);
    }
    if (typeof value !== "object") fail("structure", "У даних є значення, яке неможливо записати у файл.");
    if (depth > LIMITS.depth) fail("structure", `Дані мають понад ${LIMITS.depth} рівнів вкладеності.`);
    let out = "";
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) out += (i ? "," : "") + canonicalJson(value[i], depth + 1);
      return "[" + out + "]";
    }
    // Стандартне сортування рядків у JavaScript порівнює коди UTF-16, як вимагає RFC 8785.
    for (const key of Object.keys(value).sort()) out += (out ? "," : "") + quote(key) + ":" + canonicalJson(value[key], depth + 1);
    return "{" + out + "}";
  }

  async function sha256(text) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
  }
  const byteLength = (text) => new Blob([text]).size;

  /* ---------- Схема записів ----------
     Кожна перевірка повертає нову копію лише з описаних полів.
     Зайве чи відсутнє поле, хибний тип або задовгий текст зупиняють запис: нічого не обрізається. */

  const LABELS = { name: "Назва проєкту", code: "Шифр", client: "Замовник", place: "Місце", author: "Виконавець", note: "Примітка", title: "Назва", calculationTitle: "Назва розрахунку", object: "Об'єкт", system: "Система", comment: "Коментар", segment: "Назва ділянки" };
  const labelOf = (path) => { const key = path.split(".").pop(); return LABELS[key] ?? path; };
  const wrong = (path, expected) => fail("structure", `Неправильні дані: ${path} (${expected}).`, { path });

  const text = (max, required = false) => (value, path, replaced) => {
    if (typeof value !== "string") wrong(path, "має бути текст");
    if (value.length > max) fail("too-long", `Поле «${labelOf(path)}» містить ${value.length} символів, дозволено не більше ${max}. Скоротіть текст.`, { path, length: value.length, limit: max });
    if (required && !value.trim()) fail("empty-field", `Заповніть поле «${labelOf(path)}».`, { path });
    if (!LONE_SURROGATE.test(value)) return value;
    replaced.push(labelOf(path));
    return value.replace(new RegExp(LONE_SURROGATE, "g"), "\ufffd");
  };
  const check = (test, expected) => (value, path) => test(value) ? value : wrong(path, expected);
  const NAME = text(LIMITS.name), REQUIRED_NAME = text(LIMITS.name, true), NOTE = text(LIMITS.note), TEXT = text(LIMITS.text);
  const BOOL = check((v) => typeof v === "boolean", "має бути так або ні");
  const COUNT = check((v) => Number.isSafeInteger(v) && v >= 0, "має бути ціле число");
  const ID = check((v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v), "має бути ID");
  const DATE = check((v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && !Number.isNaN(Date.parse(v)), "має бути дата");
  const NUMBER = (value, path) => typeof value === "number" && Number.isFinite(value) ? value || 0 : wrong(path, "має бути число");
  const oneOf = (...values) => check((v) => values.includes(v), "дозволено: " + values.join(", "));
  const nullable = (type) => (value, path, replaced) => value === null ? null : type(value, path, replaced);
  const list = (type, max = Infinity) => (value, path, replaced) => {
    if (!Array.isArray(value)) wrong(path, "має бути перелік");
    if (value.length > max) fail("too-many", `Забагато записів: ${path} містить ${value.length}, дозволено не більше ${max}.`, { path, length: value.length, limit: max });
    return Array.from(value, (x, i) => type(x, `${path}[${i}]`, replaced));
  };
  const record = (fields) => (value, path, replaced) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) wrong(path, "має бути запис");
    for (const key of Object.keys(value)) if (!Object.hasOwn(fields, key)) wrong(`${path}.${key}`, "невідоме поле");
    const out = {};
    for (const key of Object.keys(fields)) {
      if (!Object.hasOwn(value, key)) { if (fields[key].mayMiss) continue; wrong(`${path}.${key}`, "немає обов'язкового поля"); }
      out[key] = fields[key](value[key], `${path}.${key}`, replaced);
    }
    return out;
  };
  // Поле, якого немає в записах, створених до його появи. Відсутнє так і лишається відсутнім.
  const mayMiss = (type) => Object.assign((value, path, replaced) => type(value, path, replaced), { mayMiss: true });
  const same = (keys, type) => Object.fromEntries(keys.split(" ").map((key) => [key, type]));
  const pair = (value, path, replaced) => value?.length === 2 ? list(TEXT)(value, path, replaced) : wrong(path, "має бути назва і значення");
  const unique = (ids, path) => { if (new Set(ids).size !== ids.length) wrong(path, "ID повторюється"); };

  const LEVEL = oneOf("ok", "warn", "bad", "info");
  const WATER_PRESSURE_INPUTS = record({ segment: NAME, ...same("segmentUse flow flowUnit length material steelSeries peGrade peSdr pipeSize steelWall steelWallManual idMode manualId waterTemp nu steelState conditionFactor localMode localPercent zeta initialPressure elevationDirection elevationDifference", TEXT) });
  const WATER_PRESSURE_RESULTS = nullable(record(same("Q d A v nu Re m A0 A1 C lambda i L Hf Hl H initial dz end", nullable(NUMBER))));
  const WATER_PRESSURE_CHECKS = list(record({ label: TEXT, cls: LEVEL, title: TEXT, detail: TEXT, source: TEXT }));
  const WATER_PRESSURE_ITEM = record({
    itemId: ID, title: NAME, calcVersion: nullable(TEXT), methodVersion: nullable(TEXT),
    complete: BOOL, missing: list(TEXT), inputs: nullable(WATER_PRESSURE_INPUTS),
    adopted: record({ ...same("pipe pipeSource standard method flowUnit use", TEXT), ...same("dnNote localMode", nullable(TEXT)), ...same("dn zeta percent", nullable(NUMBER)) }),
    results: WATER_PRESSURE_RESULTS,
    display: record(same("Q v i Hf Hl H L OD e ID flowInput initialPressure elevationDifference endPressure", nullable(TEXT))),
    velocity: record({ bad: BOOL, note: TEXT, cls: nullable(LEVEL), ...same("title detail source", nullable(TEXT)) }),
    checks: WATER_PRESSURE_CHECKS,
    status: TEXT, notes: TEXT, warnings: list(record({ cls: oneOf("warn", "bad"), text: TEXT })),
    infos: list(TEXT), sources: list(TEXT), rows: list(pair)
  });

  // Самопливна каналізація: крім показаних текстів, зберігається все, з чого складається звіт. Опис: DATA_FORMAT_V1.md, розділ 5.6.
  const SEWER_INPUTS = record({ ...same("network mode flow fill slope material pipeClass pipeSize diameter od returnPeriod site calcMethod viscosityMode nuValue roughness manningN deltaValue a2Value designation", TEXT), segmentName: NAME });
  const SEWER_RESULTS = nullable(record(same("Q Qfull v vFull D h R chi A fill i theta nu Re lambda deltaCm a2 n1 y C nManning", nullable(NUMBER))));
  const SEWER_STATE = oneOf("passed", "failed", "manual", "caution");
  const SEWER_CHECKS = list(record({
    ...same("id label title detail source reason", TEXT), cls: LEVEL, result: SEWER_STATE, references: list(TEXT),
    actual: nullable(record({ name: TEXT, value: NUMBER, unit: TEXT })), limits: list(record({ name: TEXT, op: oneOf("≥", "≤"), value: NUMBER, unit: TEXT }))
  }));
  const SEWER_ITEM = record({
    itemId: ID, title: NAME, ...same("calcVersion methodVersion normsCheckedAt", nullable(TEXT)), calculatedAt: nullable(DATE),
    complete: BOOL, missing: list(TEXT), inputs: nullable(SEWER_INPUTS),
    adopted: record({ ...same("network site material pipe method", TEXT), dn: nullable(NUMBER) }),
    results: SEWER_RESULTS, state: SEWER_STATE, status: TEXT, checks: SEWER_CHECKS,
    parameters: list(record({ ...same("id symbol name unit note", TEXT), value: NUMBER, origin: oneOf("input", "table", "computed", "constant"), ...same("reference dataset", nullable(TEXT)) })),
    steps: list(record({ ...same("id title formula substitution unit", TEXT), value: NUMBER })),
    solution: nullable(record({ kind: oneOf("given", "solved"), count: COUNT, others: list(NUMBER) })),
    display: record(same("network Q ID OD designation fill v R i method roughness source Re lambda", nullable(TEXT))),
    rows: list(pair), notes: TEXT, warnings: list(record({ cls: oneOf("warn", "bad"), text: TEXT })), infos: list(TEXT), sources: list(TEXT)
  });
  const SEWER_SNAPSHOT = {
    methods: list(record({
      version: TEXT, normsCheckedAt: TEXT, scope: TEXT, limitations: list(TEXT),
      formulas: list(record({ ...same("id text number", TEXT), reference: nullable(TEXT) })), symbols: list(record(same("symbol meaning unit", TEXT)))
    })),
    references: list(record({ ...same("id title edition clause url", TEXT), kind: oneOf("norm", "standard", "handbook", "user") }))
  };
  // Кожне посилання веде на записане джерело, а крок розрахунку — на формулу з паспорта методики.
  function checkPassport({ items, methods, references }, path) {
    unique(references.map((x) => x.id), path + ".references");
    unique(methods.map((x) => x.version), path + ".methods");
    const known = new Set(references.map((x) => x.id)), byVersion = new Map(methods.map((x) => [x.version, new Set(x.formulas.map((y) => y.id))]));
    const linked = (ids, where) => { for (const id of ids) if (id !== null && !known.has(id)) wrong(where, "немає такого джерела"); };
    methods.forEach((x, i) => linked(x.formulas.map((y) => y.reference), `${path}.methods[${i}].formulas`));
    items.forEach((x, i) => {
      const where = `${path}.items[${i}]`, formulas = byVersion.get(x.methodVersion);
      if (x.complete && !(formulas && x.results)) wrong(where, "запис неповний");
      linked([...x.checks.flatMap((y) => y.references), ...x.parameters.map((y) => y.reference)], where + ".references");
      if (x.steps.some((y) => !formulas?.has(y.formula))) wrong(where + ".steps", "немає такої формули");
    });
  }
  // Лічильники мають збігатися зі станами ділянок.
  function checkSewerSnapshot(snapshot, path) {
    const { items, summary } = snapshot, count = (state) => items.filter((x) => x.state === state).length;
    if (summary.warningCount !== items.length - count("passed") || summary.failedCount !== count("failed") || summary.manualCheckCount !== count("manual")) wrong(path + ".summary", "лічильники не відповідають станам ділянок");
    checkPassport(snapshot, path);
    items.forEach((x, i) => { if (x.complete && !(x.solution && x.calculatedAt)) wrong(`${path}.items[${i}]`, "запис неповний"); });
  }

  // Пункт за КАТОТТГ і точка на карті: у місці будівництва та в походженні параметрів дощу.
  const between = (min, max) => check((v) => typeof v === "number" && v >= min && v <= max, `має бути число від ${min} до ${max}`);
  const LAT = between(40, 56), LON = between(18, 44);
  const KATOTTG = check((v) => typeof v === "string" && /^UA\d{17}$/.test(v), "має бути код КАТОТТГ"), POINT = record({ lat: LAT, lon: LON });

  // Дощовий стік з покрівлі: ділянка тут — водозбірна зона. Опис: docs/roof-runoff/PROJECTS_SPEC.md.
  // Дощ лежить у кожній зоні, тому заміна міста створює нову редакцію, а порівняння рахує кожну зону окремо.
  // origin — для якого місця взято дощ і хто визначив запис таблиці А.1. Запис самодостатній: зміна місця в картці проєкту його не змінює.
  const ROOF_ORIGIN = record({ name: NAME, code: nullable(KATOTTG), point: nullable(POINT), place: oneOf("project", "object", "own"), choice: oneOf("confirmed", "engineer", "manual") });
  const ROOF_RAIN = record({ origin: mayMiss(ROOF_ORIGIN), mode: oneOf("table", "manual"), ...same("name currentName region note source dataset verified q20Text nText", TEXT), ...same("gamma q20 mr n1 n2 n3 n4", nullable(NUMBER)) });
  const ROOF_INPUTS = record({ name: NAME, ...same("roofArea walls wallArea length slope risk inletCount inletCapacity inletNote", TEXT), rain: ROOF_RAIN });
  const ROOF_RESULTS = nullable(record(same("F B kr Kexact K r Q load needed", nullable(NUMBER))));
  const ROOF_CHECKS = list(record({ ...same("id label title detail source", TEXT), cls: LEVEL, references: list(TEXT) }));
  const ROOF_ITEM = record({
    itemId: ID, title: NAME, ...same("calcVersion methodVersion normsCheckedAt", TEXT), complete: BOOL, missing: list(TEXT), inputs: ROOF_INPUTS,
    adopted: record(same("place conditions category", TEXT)), results: ROOF_RESULTS,
    // unfilled буває лише в чернетці; undefined — графік не дає K, тому витрати немає.
    state: oneOf("passed", "failed", "manual", "caution", "undefined", "unfilled"), status: TEXT, checks: ROOF_CHECKS,
    reading: record({ mode: nullable(TEXT), reason: nullable(TEXT), text: TEXT }), inlets: oneOf("none", "no-flow", "no-passport", "no-count", "ok", "bad"),
    parameters: list(record({ ...same("id symbol name text unit note", TEXT), value: NUMBER, origin: oneOf("input", "table"), ...same("reference dataset", nullable(TEXT)) })),
    steps: list(record(same("id title formula substitution result", TEXT))),
    display: record(same("roofArea wallArea F length slope kr B K r Q", nullable(TEXT))),
    rows: list(pair), notes: TEXT, warnings: list(record({ cls: oneOf("warn", "bad"), text: TEXT })), infos: list(TEXT), sources: list(TEXT)
  });
  // Залежності між збереженими числами за версіями методики. Це ті самі формули, що в assets/roof-runoff-core.js: сторінка «Проєкти» ядра не завантажує,
  // а файл із виправленим числом не повинен відкритися як справжній. K за графіком тут не перечитується, це робить порівняння в калькуляторі.
  // Кожне число звіряється із сусідніми збереженими, тому помилка показує саме те, що не сходиться. Для новішої методики, якої ця версія сайту не знає, звірки немає.
  const near = (a, b) => a === null || b === null ? a === b : Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));
  const ROOF_RULES = {
    "1.0": (x, r) => ({
      F: x.roofArea + 0.3 * x.wallArea, B: 100 * x.length ** 2 / (x.slope * x.q20 ** 1.5), kr: x.kr,
      K: r.Kexact === null ? null : Math.round(r.Kexact * 100 + 1e-9) / 100, r: r.K === null ? null : r.K * x.q20 / 10000, Q: r.r === null ? null : x.kr * r.F * r.r,
      load: r.Q === null || !x.inletCount ? null : r.Q / x.inletCount, needed: r.Q === null || !x.inletCapacity ? null : Math.max(1, Math.ceil(r.Q / x.inletCapacity - 1e-9))
    })
  };
  // Введене текстом: кома або крапка, пробіли між тисячами. Порожнє поле — null.
  const typed = (value) => { const s = value.replace(/[\s\u00a0\u202f]/g, ""); return s === "" ? null : /^\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(",", ".")) : NaN; };
  // Введені дані зони числами й кроки перевірки: спершу повні числа, далі все, що з них показує PDF.
  function checkRoofItem(item, where) {
    const { inputs, results: r, inlets, methodVersion } = item, { rain } = inputs;
    if (!Object.hasOwn(ROOF_RULES, methodVersion)) return;
    const risk = Object.hasOwn(ROOF_RISK, inputs.risk) ? ROOF_RISK[inputs.risk] : null;
    const x = { wallArea: inputs.walls === "yes" ? typed(inputs.wallArea) : 0, q20: rain.q20, n: rain.n3, kr: risk && ROOF_KR[risk] };
    for (const key of ["roofArea", "length", "slope", "inletCount", "inletCapacity"]) x[key] = typed(inputs[key]);
    if (!["roofArea", "length", "slope", "q20", "n", "kr"].every((key) => x[key] > 0) || !(x.wallArea >= 0)) wrong(where + ".inputs", "бракує вихідних даних");
    for (const [key, value] of Object.entries(ROOF_RULES[methodVersion](x, r))) if (!near(r[key], value)) wrong(`${where}.results.${key}`, "число не відповідає іншим збереженим числам");
    const { inletCount: count, inletCapacity: capacity } = x;
    const expected = count === null && capacity === null ? "none" : r.Q === null ? "no-flow" : capacity === null ? "no-passport" : count === null ? "no-count" : r.load <= capacity * (1 + 1e-9) ? "ok" : "bad";
    if (inlets !== expected) wrong(where + ".inlets", "висновок про воронки не відповідає числам");
    checkRoofTexts(item, x, risk, where);
    checkRoofState(item, x, where);
  }

  // Числа в тексті: пробіли між тисячами в різних браузерах різні, тому порівнюються значення, а не знаки. Верхні й нижні індекси цифрами не є.
  const numbersIn = (value) => (value.match(/\d{1,3}(?:[\s\u00a0\u202f]\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g) ?? []).map((v) => Number(v.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")));
  // Показане число — це округлення збереженого. Похибка: rel — для значущих цифр, abs — для знаків після коми.
  const shown = (value, rel = 1e-9, abs = 1e-10) => ({ value, by: Math.max(Math.abs(value) * rel, abs) * (1 + 1e-6) });
  const fits = (got, { value, by }) => Math.abs(got - value) <= by;
  // Перші числа тексту мають бути саме цими; whole — інших чисел у тексті немає.
  function checkNumbers(value, list, path, whole = true) {
    const got = numbersIn(value ?? "");
    if ((whole ? got.length !== list.length : got.length < list.length) || list.some((x, i) => !fits(got[i], x))) wrong(path, "текст не відповідає збереженим числам");
  }
  const checkText = (value, expected, path) => { if (value !== expected) wrong(path, "текст не відповідає збереженим даним"); };

  // Запис таблиці 18 ДБН В.2.5-64: ID умови → категорія → kR. Ті самі пари, що в assets/roof-runoff-core.js.
  const ROOF_RISK = { eaves: "I", flat: "I", overflow: "II", valley: "II", protected: "II", glass: "II", inflow: "III", special: "IV" }, ROOF_KR = { I: 1, II: 1.5, III: 2, IV: 3 };
  const UNKNOWN = "не визначено";

  function checkRoofTexts({ title, inputs, adopted, results: r, display: d, reading, parameters, steps, rows }, x, category, where) {
    const { rain } = inputs, manual = rain.mode === "manual", note = inputs.inletNote.trim(), hasK = r.K !== null;
    checkText(title, inputs.name.trim(), where + ".title");
    checkText(adopted.category, category, where + ".adopted.category");
    if (manual ? adopted.place !== (rain.name || "Населений пункт не вказано") : !(adopted.place.startsWith(rain.name) && adopted.place.endsWith(`, ${rain.region}`))) wrong(where + ".adopted.place", "текст не відповідає збереженим даним");
    // Короткі числа для таблиці й перегляду.
    const values = { roofArea: shown(x.roofArea), F: shown(r.F, 5e-8), length: shown(x.length, 5e-8), slope: shown(x.slope, 5e-8), kr: shown(x.kr), B: shown(r.B, 5e-4), K: hasK && shown(r.K), r: hasK && shown(r.r, 5e-5), Q: hasK && shown(r.Q, 0, 0.005) };
    for (const [key, value] of Object.entries(values)) if (value) checkNumbers(d[key], [value], `${where}.display.${key}`); else if (d[key] !== null) wrong(`${where}.display.${key}`, "значення не визначено");
    if (x.wallArea) checkNumbers(d.wallArea, [shown(x.wallArea)], where + ".display.wallArea"); else checkText(d.wallArea, "немає", where + ".display.wallArea");

    // Параметри звіту: кожен потрібний рівно один раз, зайвих немає. ID → [значення, показ, одиниця, джерело, примітка].
    const from = manual ? ["user", rain.source || "Джерело не вказано"] : ["dbn75-a1", ""];
    const need = {
      roofArea: [x.roofArea, shown(x.roofArea), "м²", null, ""], wallArea: [x.wallArea, shown(x.wallArea), "м²", null, x.wallArea ? "" : "Стін над покрівлею немає"], length: [x.length, shown(x.length), "м", null, ""], slope: [x.slope, shown(x.slope), "%", null, ""],
      kr: [x.kr, shown(x.kr), "", "dbn64-t18", `${adopted.conditions}. Категорія ${category}`], q20: [x.q20, shown(x.q20), "л/(с·га)", ...from], n: [x.n, shown(x.n, 0, 5e-5), "", ...from],
      ...(x.inletCount !== null && { inletCount: [x.inletCount, shown(x.inletCount), "", null, ""] }), ...(x.inletCapacity !== null && { inletCapacity: [x.inletCapacity, shown(x.inletCapacity), "л/с", null, note || "Документ не вказано"] })
    };
    unique(parameters.map((p) => p.id), where + ".parameters");
    for (const id of Object.keys(need)) if (!parameters.some((p) => p.id === id)) wrong(`${where}.parameters.${id}`, "немає обов'язкового параметра");
    for (const p of parameters) {
      const path = `${where}.parameters.${p.id}`;
      if (!Object.hasOwn(need, p.id)) wrong(path, "зайвий параметр");
      const [value, text, unit, reference, remark] = need[p.id];
      if (!near(p.value, value)) wrong(path, "не відповідає введеним даним");
      checkNumbers(p.text, [text], path + ".text");
      checkText(p.unit, unit, path + ".unit"); checkText(p.reference, reference, path + ".reference"); checkText(p.note, remark, path + ".note");
      checkText(p.origin, reference === null || reference === "user" ? "input" : "table", path + ".origin");
    }

    // Хід розрахунку: усі числа підстановки по порядку й результат. K пояснює текст зчитування.
    const F = shown(r.F, 5e-8), stepR = hasK && shown(r.r, 5e-6), stepsNeed = [
      ["F", "area", [shown(0.3), shown(x.roofArea), shown(0.3), shown(x.wallArea)], F], ["B", "dbn-23", [shown(100), shown(1.5), shown(100), shown(x.length), shown(x.slope), shown(x.q20), shown(1.5)], shown(r.B, 5e-5)],
      ...(hasK ? [["K", "figure-1", null, shown(r.K)], ["r", "dbn-22", [shown(10000), shown(r.K), shown(x.q20), shown(10000)], stepR], ["Q", "dbn-21", [shown(x.kr), F, stepR], shown(r.Q, 0, 0.005)]] : [])
    ];
    if (steps.length !== stepsNeed.length) wrong(where + ".steps", "кроки не відповідають розрахунку");
    stepsNeed.forEach(([id, formula, substitution, result], i) => {
      const step = steps[i], path = `${where}.steps.${id}`;
      if (step.id !== id || step.formula !== formula) wrong(path, "кроки не відповідають розрахунку");
      if (substitution) checkNumbers(step.substitution, substitution, path + ".substitution"); else checkText(step.substitution.slice(1), reading.text.slice(1), path + ".substitution");
      checkNumbers(step.result, [result], path + ".result");
    });
    checkReading(reading, x, r, where + ".reading");

    // Рядки перегляду редакції повторюють ті самі тексти.
    const unit = (text, name) => text === null ? UNKNOWN : `${text} ${name}`.trim(), rainRow = "Параметри дощу", capacityRow = "Продуктивність воронки за паспортом";
    const expected = new Map([
      ["Населений пункт", adopted.place], [rainRow, null], ...originRows(rain.origin), ["Площа покрівлі Fк", unit(d.roofArea, "м²")], ["Прилеглі стіни Fст", x.wallArea ? unit(d.wallArea, "м²") : "немає"], ["Розрахункова площа F", unit(d.F, "м²")], ["Довжина стоку L", unit(d.length, "м")], ["Середній ухил I", unit(d.slope, "%")],
      ["Умови покрівлі", `${adopted.conditions}. Категорія ${category}, kR = ${d.kr}`], ["Параметр B", d.B], ["Коефіцієнт K", unit(d.K, "")], ["Інтенсивність r", unit(d.r, "л/(с·м²)")], ["Витрата Q", unit(d.Q, "л/с")],
      ...(x.inletCount !== null ? [["Кількість воронок", String(x.inletCount)]] : []), ...(x.inletCapacity !== null ? [[capacityRow, null]] : []), ...(note ? [["Тип воронки й документ", note]] : [])
    ]);
    if (rows.length !== expected.size || new Set(rows.map(([name]) => name)).size !== rows.length) wrong(where + ".rows", "рядки не відповідають збереженим даним");
    for (const [name, value] of rows) {
      const path = `${where}.rows.${name}`;
      if (!expected.has(name)) wrong(path, "зайвий рядок");
      if (name === rainRow) { checkNumbers(value, [shown(x.q20), shown(x.n, 0, 5e-5)], path); if (value.includes("введено вручну") !== manual) wrong(path, "текст не відповідає збереженим даним"); }
      else if (name === capacityRow) checkNumbers(value, [shown(x.inletCapacity, 0, 5e-4)], path);
      else checkText(value, expected.get(name), path);
    }
  }

  // Пояснення, як зчитано K. Графіка тут немає, тому перевіряється лише те, що названі ізолінії та межі не суперечать збереженим B, n і K.
  function checkReading({ mode, reason, text }, x, r, path) {
    const got = numbersIn(text), n = (v) => fits(v, shown(x.n, 0, 5e-4)), above = (v, by) => r.B <= v * (1 + by), below = (v, by) => r.B >= v * (1 - by), B = (v, by) => fits(v, shown(r.B, by));
    const rules = {
      isolines: () => got.length === 5 && r.Kexact <= got[0] + 1e-9 && r.Kexact >= got[2] - 1e-9 && below(got[1], 1e-3) && above(got[3], 1e-3) && n(got[4]), vertical: () => got.length === 1 && above(got[0], 5e-3),
      transition: () => got.length === 3 && below(got[0], 5e-3) && above(got[2], 1e-3) && r.Kexact >= got[1] - 1e-9, top: () => r.Kexact === 1 && got.every((v) => v === 1),
      "n-low": () => n(got[0]) && x.n < got[1], "n-high": () => n(got[0]) && x.n > got[1], "b-high": () => B(got[0], 5e-4) && r.B > got[1], corner: () => n(got[0]) && B(got[1], 5e-3)
    };
    const key = r.K === null ? reason : mode;
    if ((mode === null) !== (r.K === null) || (reason === null) !== (r.K !== null) || !Object.hasOwn(rules, key) || !rules[key]()) wrong(path, "пояснення не відповідає B, n і K");
  }

  // Застереження й стан. Умови ті самі, що в notesOf() калькулятора й toItem() перехідника: чого вимагають числа, те має бути записано, і лише воно.
  // Змінюючи ці умови чи формулювання, старі формулювання лишайте в переліках: інакше збережені редакції не відкриються.
  const NO_REMARKS = "Не виявлено зауважень у межах реалізованих перевірок";
  const ROOF_TITLES = { ok: ["Паспортна продуктивність за прийнятим розподілом — достатня"], warn: ["Перевірте"], bad: ["Не виконано"], info: ["Пояснення"] };
  const ROOF_STATUS = {
    passed: [`Витрату пораховано. ${NO_REMARKS}.`], caution: ["Витрату пораховано, є застереження."], manual: ["Витрату пораховано, воронки не перевірено."], failed: ["Витрату пораховано, воронок за паспортом недостатньо."], undefined: ["Витрату не визначено: K поза межами графіка."]
  };
  function checkRoofState({ inputs, results: r, inlets, reading, checks, state, status, warnings, infos, notes }, x, where) {
    const load = r.load !== null && shown(r.load, 0, 0.005), capacity = x.inletCapacity !== null && shown(x.inletCapacity, 0, 0.005), needed = r.needed !== null && shown(r.needed);
    // ID → [рівень, числа на початку пояснення].
    const need = {
      ...(r.K === null && { "k-undefined": ["bad", []] }), ...(reading.mode === "vertical" && { "k-vertical": ["info", [shown(r.B, 5e-3)]] }), ...(inputs.risk === "flat" && x.slope > 10 && { "flat-slope": ["warn", [shown(x.slope, 5e-4)]] }), ...(x.slope < 0.5 && { "slope-small": ["warn", [shown(x.slope, 5e-3)]] }),
      ...(inputs.rain.mode === "manual" && { "rain-manual": ["warn", []] }), ...(x.inletCount === 1 && { "inlet-single": ["warn", []] }),
      ...(inlets !== "none" && { inlets: [["ok", "bad"].includes(inlets) ? inlets : "warn", { ok: [load, capacity], bad: [load, capacity, needed], "no-count": [capacity, needed], "no-passport": [load], "no-flow": [] }[inlets]] }),
      ...(["ok", "bad"].includes(inlets) && !inputs.inletNote.trim() && { "inlet-source": ["warn", []] })
    };
    unique(checks.map((c) => c.id), where + ".checks");
    for (const id of Object.keys(need)) if (!checks.some((c) => c.id === id)) wrong(`${where}.checks.${id}`, "немає обов'язкового застереження");
    for (const c of checks) {
      const path = `${where}.checks.${c.id}`;
      if (!Object.hasOwn(need, c.id)) wrong(path, "застереження не відповідає даним зони");
      const [cls, list] = need[c.id];
      if (c.cls !== cls || !(c.id === "k-undefined" ? ["Не визначено"] : ROOF_TITLES[cls]).includes(c.title)) wrong(path, "рівень застереження не відповідає даним зони");
      checkNumbers(c.detail, list, path + ".detail", false);
      if (c.id === "k-undefined" && !c.detail.endsWith(reading.text)) wrong(path + ".detail", "текст не відповідає збереженим даним");
    }
    const has = (cls) => checks.some((c) => c.cls === cls), expected = r.Q === null ? "undefined" : has("bad") ? "failed" : ["no-passport", "no-count"].includes(inlets) ? "manual" : has("warn") ? "caution" : "passed";
    if (state !== expected) wrong(where + ".state", "стан зони не відповідає її застереженням");
    if (!ROOF_STATUS[state].includes(status)) wrong(where + ".status", "текст не відповідає стану зони");
    if (warnings.length || notes || canonicalJson(infos) !== canonicalJson([inputs.rain.note].filter(Boolean))) wrong(where + ".infos", "примітки не відповідають збереженим даним");
  }

  // Зведена таблиця й підсумок редакції повторюють зони.
  const ROOF_COLUMNS = [["Зона", ""], ["Fк", "м²"], ["Fст", "м²"], ["F", "м²"], ["L", "м"], ["I", "%"], ["kR", ""], ["B", ""], ["K", ""], ["r", "л/(с·м²)"], ["Q", "л/с"], ["Застереження", ""]];
  function checkRoofTotals({ items, table, summary }, path) {
    if (canonicalJson(table.columns.map((x) => [x.title, x.unit])) !== canonicalJson(ROOF_COLUMNS) || table.rows.length !== items.length) wrong(path + ".table", "таблиця не відповідає зонам");
    items.forEach(({ title, display: d, checks }, i) => {
      const remark = checks.filter((x) => x.cls === "bad" || x.cls === "warn").map((x) => x.label).join("; ") || NO_REMARKS;
      if (canonicalJson(table.rows[i]) !== canonicalJson([title, d.roofArea, d.wallArea, d.F, d.length, d.slope, d.kr, d.B, d.K ?? "—", d.r ?? "—", d.Q ?? UNKNOWN, remark])) wrong(`${path}.table.rows[${i}]`, "рядок не відповідає зоні");
    });
    const known = items.filter((x) => x.results.Q !== null), sum = (key) => known.reduce((total, x) => total + x.results[key], 0), [q, area] = summary.values;
    const label = items.length === 1 || !known.length ? "Q" : known.length === items.length ? "Q усієї покрівлі" : `Q лише ${known.length} з ${items.length} зон`;
    const fine = known.length ? summary.values.length === 2 && q.key === "Q" && q.unit === "л/с" && area.key === "F" && area.label === "F" && area.unit === "м²" : summary.values.length === 1 && q.key === "Q" && q.text === UNKNOWN && !q.unit;
    if (!fine || q.label !== label) wrong(path + ".summary.values", "підсумок не відповідає зонам");
    if (known.length) { checkNumbers(q.text, [shown(sum("Q"), 0, 0.005)], path + ".summary.values.Q"); checkNumbers(area.text, [shown(sum("F"), 5e-8)], path + ".summary.values.F"); }
  }

  // Походження дощу словами: ті самі рядки в перегляді редакції та у звіті.
  const ORIGIN_PLACE = { project: "з картки проєкту", object: "задано для об’єкта", own: "вибрано самостійно" };
  const ORIGIN_CHOICE = { confirmed: "запис таблиці А.1 однозначно відповідає місцю будівництва", engineer: "запис таблиці А.1 вибрав інженер", manual: "значення введено вручну" };
  const originRows = (origin) => !origin ? [] : [
    ["Місце, для якого взято дощ", origin.code ? [origin.name, `код КАТОТТГ ${origin.code}`, origin.point && `точка будівництва ${coordinates(origin.point)}`, ORIGIN_PLACE[origin.place]].filter(Boolean).join(", ") : "не вказано"],
    ["Як визначено параметри дощу", ORIGIN_CHOICE[origin.choice]]
  ];
  // Незаповнена зона, різний дощ у зонах, витрата без K або число, яке не випливає з інших, не потрапляють у редакцію.
  function checkRoofSnapshot(snapshot, path) {
    const { items, summary } = snapshot, count = (state) => items.filter((x) => x.state === state).length, undefinedCount = count("undefined");
    checkPassport(snapshot, path);
    items.forEach((item, i) => {
      const { results: r, state, inputs } = item, where = `${path}.items[${i}]`;
      if (!r || state === "unfilled" || !(inputs.rain.q20 > 0 && inputs.rain.n3 > 0)) wrong(where, "запис неповний");
      if ((r.K === null) !== (r.Q === null) || (r.Q === null) !== (state === "undefined")) wrong(where + ".results", "витрата не відповідає коефіцієнту K");
      if (canonicalJson(inputs.rain) !== canonicalJson(items[0].inputs.rain)) wrong(where + ".inputs.rain", "дощ має бути однаковий для всіх зон");
      const { origin, mode } = inputs.rain;
      if (origin && ((origin.choice === "manual") !== (mode === "manual") || origin.place !== "own" && origin.code === null || origin.point && origin.code === null)) wrong(where + ".inputs.rain.origin", "походження не відповідає параметрам дощу");
      checkRoofItem(item, where);
    });
    if (summary.warningCount !== items.length - count("passed") || summary.failedCount !== count("failed") || summary.undefinedCount !== undefinedCount || summary.manualCheckCount !== count("manual") + undefinedCount) wrong(path + ".summary", "лічильники не відповідають станам зон");
    if (items.every((x) => Object.hasOwn(ROOF_RULES, x.methodVersion))) checkRoofTotals(snapshot, path);
  }

  // Схеми ділянок підключених калькуляторів. dataVersion — найновіша відома версія структури даних калькулятора.
  // versioned — версія записується в кожен знімок і чернетку. У водопроводу її немає: старіші вкладки відхилили б зайве поле.
  const CALCULATORS = {
    "roof-runoff": {
      dataVersion: 1, versioned: true, item: ROOF_ITEM, inputs: ROOF_INPUTS, results: ROOF_RESULTS, checks: ROOF_CHECKS,
      snapshot: { ...SEWER_SNAPSHOT, notices: list(TEXT) }, summary: { failedCount: COUNT, manualCheckCount: COUNT, undefinedCount: COUNT }, checkSnapshot: checkRoofSnapshot
    },
    "sewer-hydraulics": {
      dataVersion: 1, versioned: true, item: SEWER_ITEM, inputs: SEWER_INPUTS, results: SEWER_RESULTS, checks: SEWER_CHECKS,
      snapshot: SEWER_SNAPSHOT, summary: { failedCount: COUNT, manualCheckCount: COUNT }, checkSnapshot: checkSewerSnapshot
    },
    "water-pressure": { dataVersion: 1, item: WATER_PRESSURE_ITEM, inputs: WATER_PRESSURE_INPUTS, results: WATER_PRESSURE_RESULTS, checks: WATER_PRESSURE_CHECKS }
  };
  const versionField = ({ versioned, dataVersion }) => versioned ? { adapterDataVersion: oneOf(dataVersion) } : {};
  const CALCULATOR_ID = oneOf(...Object.keys(CALCULATORS));
  // Розрахунок новішої версії сайту може лежати в базі, коли вкладку давно не оновлювали. Його лише показуємо.
  const supports = ({ calculatorId, adapterDataVersion }) => Object.hasOwn(CALCULATORS, calculatorId) && !(Number.isInteger(adapterDataVersion) && adapterDataVersion > CALCULATORS[calculatorId].dataVersion);
  const NEWER_CALCULATION = "Цей розрахунок створено новішою версією сайту. Оновіть сторінку.";

  const itemList = (calculatorId) => (value, path, replaced) => {
    const items = list(CALCULATORS[calculatorId].item, LIMITS.items)(value, path, replaced);
    unique(items.map((x) => x.itemId), path);
    items.forEach((x, i) => { if (x.complete !== (x.inputs !== null) || x.complete !== !x.missing.length) wrong(`${path}[${i}].complete`, "не відповідає введеним полям"); });
    return items;
  };
  const byCalculator = (build) => (value, path, replaced) => {
    CALCULATOR_ID(value?.calculatorId, path + ".calculatorId");
    return build(value.calculatorId)(value, path, replaced);
  };
  const SNAPSHOT = byCalculator((id) => (value, path, replaced) => {
    const snapshot = record({
      snapshotVersion: oneOf(SNAPSHOT_VERSION), calculatorId: CALCULATOR_ID, ...versionField(CALCULATORS[id]), calcVersion: TEXT, methodVersion: TEXT, ...CALCULATORS[id].snapshot,
      datasets: list(record({ id: TEXT, sourceVersion: nullable(TEXT), embedded: BOOL })),
      summary: record({ itemCount: COUNT, warningCount: COUNT, ...CALCULATORS[id].summary, values: list(record(same("key label text unit", TEXT))) }),
      table: record({ columns: list(record(same("title unit", TEXT))), rows: list(list(TEXT)) }),
      items: itemList(id)
    })(value, path, replaced);
    if (snapshot.summary.itemCount !== snapshot.items.length) wrong(path + ".summary.itemCount", "не відповідає кількості ділянок");
    CALCULATORS[id].checkSnapshot?.(snapshot, path);
    return snapshot;
  });
  const DRAFT = byCalculator((id) => record({
    draftId: ID, draftVersion: oneOf(DRAFT_VERSION), createdAt: DATE, savedAt: DATE,
    calculationId: nullable(ID), projectId: nullable(ID), calculatorId: CALCULATOR_ID, ...versionField(CALCULATORS[id]),
    calculationTitle: NAME, object: NAME, system: NAME, baseRevisionId: nullable(ID), items: itemList(id),
    editing: record({ itemId: nullable(ID), inputs: CALCULATORS[id].inputs, changed: BOOL })
  }));
  // Спільна частина знімка, яку можна показати, не знаючи калькулятора. Решту полів пропускаємо; null — показати нічого.
  const part = (fields) => (value, path, replaced) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) wrong(path, "має бути запис");
    return Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, type(value[key], `${path}.${key}`, replaced)]));
  };
  const optional = (type) => (value, path, replaced) => value === undefined ? undefined : type(value, path, replaced);
  const VIEW_SUMMARY = part({ itemCount: COUNT, warningCount: COUNT, failedCount: optional(COUNT), manualCheckCount: optional(COUNT), values: list(part(same("key label text unit", TEXT))) });
  const VIEW = part({
    calcVersion: TEXT, methodVersion: TEXT, datasets: list(part({ id: TEXT, sourceVersion: nullable(TEXT), embedded: BOOL })), summary: VIEW_SUMMARY,
    table: part({ columns: list(part(same("title unit", TEXT))), rows: list(list(TEXT)) }),
    items: list(part({
      title: NAME, complete: BOOL, status: TEXT, notes: TEXT, rows: list(pair), infos: list(TEXT), sources: list(TEXT),
      checks: list(part({ cls: LEVEL, ...same("label title detail source", TEXT) })), warnings: list(part({ cls: LEVEL, text: TEXT }))
    }), LIMITS.items)
  });
  const viewWith = (type) => (value) => { try { return type(value, "snapshot", []); } catch { return null; } };
  const viewSnapshot = viewWith(VIEW), viewSummary = viewWith(VIEW_SUMMARY);
  // Повідомлення між сторінкою калькулятора та її ізольованою копією, яка перераховує збережені ділянки.
  const COMPARE = {
    request: ({ inputs, ...calculator }) => record({ type: oneOf("vk-compare"), protocol: oneOf(1), nonce: ID, ...versionField(calculator), items: list(record({ itemId: ID, inputs }), LIMITS.items) }),
    result: ({ results, checks }) => record({
      type: oneOf("vk-compare-result"), protocol: oneOf(1), nonce: ID, calcVersion: TEXT, methodVersion: TEXT,
      items: list(record({ itemId: ID, ok: BOOL, unsupported: list(TEXT), results, checks, status: TEXT }), LIMITS.items)
    })
  };
  function isCompareMessage(kind, calculatorId, message) {
    try { COMPARE[kind](CALCULATORS[calculatorId])(message, "message", []); return true; } catch { return false; }
  }
  // Місце будівництва: пункт за КАТОТТГ і окремо точка самого будівництва, якщо її показано на карті.
  // decisions — характеристики, для яких норма не дає одного значення: що вибрав інженер. Самих нормативних чисел тут немає.
  const SITE = (value, path, replaced) => {
    const site = record({
      code: KATOTTG, name: REQUIRED_NAME, ...same("category region raion hromada", NAME),
      lat: nullable(LAT), lon: nullable(LON), point: nullable(POINT), ...same("dataset verified", NAME),
      decisions: list(record({ id: REQUIRED_NAME, value: REQUIRED_NAME, text: NAME }), 50)
    })(value, path, replaced);
    unique(site.decisions.map((x) => x.id), path + ".decisions");
    return site;
  };
  // Місце окремого об'єкта. Немає запису — діє місце проєкту.
  const OBJECT_SITES = (value, path, replaced) => {
    const sites = list(record({ object: REQUIRED_NAME, site: SITE }), LIMITS.items)(value, path, replaced);
    unique(sites.map((x) => x.object), path);
    return sites;
  };
  const siteText = (x) => [x.name, x.category, x.hromada, x.raion, x.region].filter(Boolean).join(", ");
  const coordinates = ({ lat, lon }) => [lat, lon].map((v) => v.toFixed(4).replace(".", ",")).join("; ");
  const PROJECT_FIELDS = { name: REQUIRED_NAME, ...same("code client place author", NAME), note: NOTE };
  const LABEL_FIELDS = { title: REQUIRED_NAME, object: NAME, system: NAME };
  const PROJECT = record({ id: ID, ...PROJECT_FIELDS, createdAt: DATE, updatedAt: DATE, trashedAt: nullable(DATE), originWorkspaceId: nullable(ID), originProjectId: nullable(ID), site: mayMiss(SITE), objectSites: mayMiss(OBJECT_SITES) });
  const CALCULATION = record({ id: ID, projectId: ID, calculatorId: CALCULATOR_ID, ...LABEL_FIELDS, order: COUNT, currentRevisionId: ID, createdAt: DATE, updatedAt: DATE, trashedAt: nullable(DATE) });
  const REVISION = record({ id: ID, calculationId: ID, number: COUNT, previousRevisionId: nullable(ID), restoredFromRevisionId: nullable(ID), createdAt: DATE, comment: NOTE, snapshot: SNAPSHOT });
  const CONTENT = { workspaceId: ID, projects: list(PROJECT, LIMITS.records), calculations: list(CALCULATION, LIMITS.records), revisions: list(REVISION, LIMITS.records), drafts: list(DRAFT) };
  const BACKUP_SET = record({ backupSetId: ID, partId: ID, partIndex: COUNT, partCount: COUNT, parts: list(record({ partId: ID, partIndex: COUNT, projects: list(record({ id: ID, name: REQUIRED_NAME })) })) });

  // Перевірка даних перед записом у браузер. replaced — поля, де замінено пошкоджені символи.
  const clean = (type, value, path, replaced) => type(value, path, replaced);
  const patchOf = (fields, patch, path, replaced) => {
    const chosen = {};
    for (const key of Object.keys(patch)) {
      if (!Object.hasOwn(fields, key)) wrong(`${path}.${key}`, "невідоме поле");
      chosen[key] = fields[key];
    }
    return record(chosen)(patch, path, replaced);
  };

  // Поля знімка, які редакція в базі повторює, щоб переліки не читали знімків.
  const headOf = ({ calcVersion, methodVersion, snapshotVersion, summary, adapterDataVersion }) => ({ calcVersion, methodVersion, snapshotVersion, summary, ...(adapterDataVersion !== undefined && { adapterDataVersion }) });

  /* ---------- Файли: запис і повна перевірка ---------- */

  const pick = (keys) => { const names = keys.split(" "); return (value) => Object.fromEntries(names.map((k) => [k, value[k]])); };
  const projectBase = pick("id name code client place author note createdAt updatedAt trashedAt originWorkspaceId originProjectId");
  const projectForFile = (x) => ({ ...projectBase(x), ...(x.site && { site: x.site }), ...(x.objectSites && { objectSites: x.objectSites }) });
  const calculationForFile = pick("id projectId calculatorId title object system order currentRevisionId createdAt updatedAt trashedAt");
  const revisionForFile = pick("id calculationId number previousRevisionId restoredFromRevisionId createdAt comment");

  const fileName = (name, kind) => {
    // Довга назва скорочується лише в назві файла: файлові системи не приймають понад 255 байтів.
    const safe = Array.from(name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "-").trim()).slice(0, 80).join("").replace(/[. ]+$/, "").replace(/^\.+/, "");
    return (safe || "Проєкт") + EXTENSIONS[kind];
  };

  async function buildFile(kind, name, payload, maxBytes) {
    const canonical = canonicalJson(payload), fileId = newId(), exportedAt = now();
    const head = { formatId: FORMAT_ID, formatVersion: FORMAT_VERSION, kind, fileId, exportedAt };
    const checksum = { algorithm: "SHA-256", canonicalization: "RFC8785", value: await sha256(canonical) };
    const blob = new Blob([JSON.stringify(head).slice(0, -1), ',"payload":', canonical, ',"checksum":', JSON.stringify(checksum), "}"], { type: "application/json" });
    if (blob.size > maxBytes) fail("file-too-large", `Файл вийшов більшим за дозволені ${megabytes(maxBytes)}. Його не створено.`, { bytes: blob.size, limit: maxBytes });
    return { kind, name: fileName(name, kind), fileId, exportedAt, blob };
  }
  const megabytes = (bytes) => (bytes / 1048576).toLocaleString("uk-UA", { maximumFractionDigits: 1 }) + " МБ";

  // Аварійний файл не потребує бази: ним рятують чернетку, коли запис у браузері не вдався.
  async function recoveryFile({ draft, project = null, workspaceId = null }) {
    const replaced = [];
    const payload = {
      workspaceId: workspaceId ?? newId(),
      projects: project ? [clean(PROJECT, { ...projectForFile(project), trashedAt: null }, "project", replaced)] : [],
      calculations: [], revisions: [],
      drafts: [clean(DRAFT, { ...draft, calculationId: null, baseRevisionId: null, projectId: project ? project.id : null }, "draft", replaced)]
    };
    return { ...await buildFile("recovery", draft.calculationTitle || "Чернетка", payload, LIMITS.fileBytes), replaced };
  }

  const NEWER = "Файл створено новішою версією сайту. Оновіть сторінку й спробуйте ще раз.";
  function checkVersions(file) {
    const newer = (value, known) => Number.isInteger(value) && value > known;
    if (newer(file.formatVersion, FORMAT_VERSION)) fail("newer-version", NEWER);
    if (file.formatVersion !== FORMAT_VERSION) wrong("formatVersion", "невідома версія формату");
    const items = (key) => Array.isArray(file.payload?.[key]) ? file.payload[key] : [];
    const unknown = (x) => typeof x?.calculatorId === "string" && !supports(x);
    if (items("revisions").some((x) => newer(x?.snapshot?.snapshotVersion, SNAPSHOT_VERSION) || unknown(x?.snapshot)) ||
      items("calculations").some(unknown) || items("drafts").some((x) => newer(x?.draftVersion, DRAFT_VERSION) || unknown(x))) fail("newer-version", NEWER);
  }

  function checkLinks(kind, payload) {
    const { projects, calculations, revisions, drafts, backupSet } = payload;
    unique([...projects, ...calculations, ...revisions].map((x) => x.id).concat(drafts.map((x) => x.draftId)), "payload");
    const projectIds = new Set(projects.map((x) => x.id)), calculationById = new Map(calculations.map((x) => [x.id, x]));
    const chains = new Map(calculations.map((x) => [x.id, []]));
    for (const x of projects) if ((x.originWorkspaceId === null) !== (x.originProjectId === null)) wrong("projects.originProjectId", "походження записано не повністю");
    for (const x of revisions) (chains.get(x.calculationId) ?? wrong("revisions.calculationId", "немає такого розрахунку")).push(x);
    for (const x of calculations) {
      if (!projectIds.has(x.projectId)) wrong("calculations.projectId", "немає такого проєкту");
      const all = chains.get(x.id).sort((a, b) => a.number - b.number), seen = new Set();
      all.forEach((r, i) => {
        if (r.number !== i + 1) wrong("revisions.number", "номери редакцій мають іти без пропусків");
        if (r.previousRevisionId !== (i ? all[i - 1].id : null)) wrong("revisions.previousRevisionId", "має вести на попередню редакцію");
        if (r.restoredFromRevisionId !== null && !seen.has(r.restoredFromRevisionId)) wrong("revisions.restoredFromRevisionId", "має вести на старішу редакцію");
        if (r.snapshot.calculatorId !== x.calculatorId) wrong("revisions.snapshot.calculatorId", "інший калькулятор");
        seen.add(r.id);
      });
      if (!all.length || all.at(-1).id !== x.currentRevisionId) wrong("calculations.currentRevisionId", "має вести на останню редакцію");
    }
    for (const x of drafts) {
      if (x.projectId === null ? kind !== "recovery" : !projectIds.has(x.projectId)) wrong("drafts.projectId", "немає такого проєкту");
      if (x.calculationId === null) { if (x.baseRevisionId !== null) wrong("drafts.baseRevisionId", "немає розрахунку"); continue; }
      const calculation = calculationById.get(x.calculationId);
      if (!calculation || calculation.projectId !== x.projectId) wrong("drafts.calculationId", "немає такого розрахунку");
      if (!chains.get(x.calculationId).some((r) => r.id === x.baseRevisionId)) wrong("drafts.baseRevisionId", "немає такої редакції");
    }
    if (kind === "project" && (projects.length !== 1 || drafts.length || [...projects, ...calculations].some((x) => x.trashedAt !== null))) wrong("payload", "файл проєкту має містити один проєкт без кошика й чернеток");
    if (kind === "recovery" && (drafts.length !== 1 || drafts[0].calculationId !== null || projects.length > 1 || calculations.length || revisions.length)) wrong("payload", "аварійний файл має містити лише одну чернетку");
    if (kind === "workspace-part") {
      const { parts, partId, partIndex, partCount } = backupSet, own = parts.find((x) => x.partId === partId);
      unique(parts.map((x) => x.partId), "backupSet.parts.partId");
      // Проєкт не ділиться, тому його ID трапляється в усьому наборі лише раз.
      unique(parts.flatMap((x) => x.projects.map((p) => p.id)), "backupSet.parts.projects");
      if (!parts.length || parts.length !== partCount) wrong("backupSet.partCount", "не відповідає кількості частин у переліку");
      parts.forEach((x, i) => {
        if (x.partIndex !== i + 1) wrong(`backupSet.parts[${i}].partIndex`, "частини мають іти за порядком без пропусків");
        if (!x.projects.length) wrong(`backupSet.parts[${i}].projects`, "у частині немає проєктів");
      });
      if (!own || own.partIndex !== partIndex) wrong("backupSet.partId", "не відповідає номеру частини");
      const names = new Map(own.projects.map((x) => [x.id, x.name]));
      if (names.size !== projects.length || projects.some((x) => names.get(x.id) !== x.name)) wrong("backupSet.parts.projects", "перелік не відповідає проєктам у файлі");
    }
  }

  // Порядок перевірок із розділу 8 формату. До бази звідси нічого не записується.
  async function readFile(blob, { maxFileBytes = LIMITS.fileBytes } = {}) {
    if (blob.size > maxFileBytes) fail("file-too-large", `Файл має ${megabytes(blob.size)}, дозволено не більше ${megabytes(maxFileBytes)}.`, { bytes: blob.size, limit: maxFileBytes });
    let bytes, file;
    try { bytes = await blob.arrayBuffer(); } catch (error) { fail("unreadable", "Браузер не зміг прочитати файл. Можливо, його переміщено або немає доступу. Виберіть файл ще раз.", { cause: error?.name }); }
    try { file = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { fail("bad-file", "Файл пошкоджено або це не файл проєктів: його не вдалося прочитати."); }
    if (file?.formatId !== FORMAT_ID) fail("bad-file", "Це не файл проєктів ВК / ЗВК Довідника.");
    checkVersions(file);
    if (file.checksum?.value !== await sha256(canonicalJson(file.payload ?? null))) fail("checksum", "Файл пошкоджено: контрольна сума не збігається. Візьміть іншу копію.");
    const kind = oneOf(...Object.keys(EXTENSIONS))(file.kind, "kind");
    const checked = record({
      formatId: oneOf(FORMAT_ID), formatVersion: oneOf(FORMAT_VERSION), kind: oneOf(kind), fileId: ID, exportedAt: DATE,
      payload: record(kind === "workspace-part" ? { ...CONTENT, backupSet: BACKUP_SET } : CONTENT),
      checksum: record({ algorithm: oneOf("SHA-256"), canonicalization: oneOf("RFC8785"), value: TEXT })
    })(file, "файл", []);
    checkLinks(kind, checked.payload);
    return checked;
  }

  /* ---------- База IndexedDB ---------- */

  // Кожна функція переводить базу на один номер версії вперед. Старі функції не змінювати.
  const MIGRATIONS = [(db) => {
    const meta = db.createObjectStore("meta", { keyPath: "key" });
    db.createObjectStore("projects", { keyPath: "id" });
    db.createObjectStore("calculations", { keyPath: "id" }).createIndex("projectId", "projectId");
    const revisions = db.createObjectStore("revisions", { keyPath: "id" });
    revisions.createIndex("calculationId", "calculationId");
    revisions.createIndex("calculationNumber", ["calculationId", "number"], { unique: true });
    db.createObjectStore("snapshots", { keyPath: "revisionId" });
    const drafts = db.createObjectStore("drafts", { keyPath: "draftId" });
    drafts.createIndex("calculationId", "calculationId");
    drafts.createIndex("projectId", "projectId");
    db.createObjectStore("imports", { keyPath: "fileId" });
    meta.add({ key: "workspace", workspaceId: newId(), workspaceDataVersion: 0, lastExport: null });
  }];

  const KEEP = " Дані на екрані лишилися: збережіть аварійну копію у файл.";
  const storageError = (error) => {
    if (error instanceof ProjectsError) return error;
    if (error?.name === "QuotaExceededError") return new ProjectsError("quota", "На пристрої не вистачає місця, тому запис не виконано." + KEEP, { cause: error.name });
    if (error?.name === "InvalidStateError") return new ProjectsError("closed", "З'єднання зі сховищем закрито. Оновіть сторінку." + KEEP, { cause: error.name });
    return new ProjectsError("storage", "Браузер не зміг виконати запис у сховище." + KEEP, { cause: error?.name ?? String(error) });
  };
  const result = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  // onBlocked: стара вкладка затримує оновлення бази. onVersionChange: нова вкладка просить звільнити базу;
  // тут сторінка зберігає чернетку. onClosed: з'єднання закрито, показати повідомлення.
  function connect({ migrations = MIGRATIONS, onBlocked, onVersionChange, onClosed } = {}) {
    return new Promise((resolve, reject) => {
      const unavailable = (error) => reject(new ProjectsError("unavailable", "Браузер не дозволяє зберігати проєкти на цьому пристрої. Розрахунки працюють, але проєкти недоступні.", { cause: error?.name }));
      let request, migrationError;
      try { request = indexedDB.open(DB_NAME, migrations.length); } catch (error) { return unavailable(error); }
      request.onupgradeneeded = (event) => {
        try { for (let v = event.oldVersion; v < migrations.length; v++) migrations[v](request.result, request.transaction); }
        catch (error) { migrationError = error; request.transaction.abort(); }
      };
      request.onblocked = () => onBlocked?.("Сховище проєктів оновлюється. Закрийте інші вкладки довідника, щоб завершити.");
      request.onerror = () => {
        if (request.error?.name === "VersionError") reject(new ProjectsError("newer-version", "Проєкти на цьому пристрої вже оновлено новішою версією сайту. Оновіть сторінку."));
        else if (migrationError || request.error?.name === "AbortError") reject(new ProjectsError("migration", "Не вдалося оновити сховище проєктів. Попередні дані не змінено.", { cause: String(migrationError ?? request.error) }));
        else unavailable(request.error);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = async () => {
          const wait = new Promise((done) => setTimeout(done, 3000));
          try { await Promise.race([onVersionChange?.(), wait]); } catch { /* чернетку не збережено, але базу треба звільнити */ }
          db.close();
          onClosed?.("Сайт оновлено в іншій вкладці. Оновіть сторінку, щоб працювати з проєктами далі.");
        };
        db.onclose = () => onClosed?.("Браузер закрив сховище проєктів. Оновіть сторінку.");
        resolve(db);
      };
    });
  }

  async function open(options = {}) {
    const db = await connect(options), maxFileBytes = options.maxFileBytes ?? LIMITS.fileBytes;

    // Критичні записи просять режим strict. Де його немає, той самий запис іде у звичайному режимі.
    function begin(mode, critical) {
      if (critical) try { return db.transaction(STORES, mode, { durability: "strict" }); } catch (error) { if (!(error instanceof TypeError)) throw error; }
      return db.transaction(STORES, mode);
    }
    // Усе або нічого: результат повертається лише після завершення транзакції.
    async function transact(mode, work, critical = mode === "readwrite") {
      let tx, value;
      try { tx = begin(mode, critical); } catch (error) { throw storageError(error); }
      const finished = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error ?? new DOMException("Запис скасовано", "AbortError")); });
      finished.catch(() => {});
      const store = Object.fromEntries(STORES.map((name) => [name, tx.objectStore(name)]));
      try { value = await work(store); }
      catch (error) {
        try { tx.abort(); } catch { /* транзакцію вже скасовано */ }
        await finished.catch(() => {});
        throw storageError(error);
      }
      try { await finished; } catch (error) { throw storageError(error); }
      return value;
    }
    const read = (work) => transact("readonly", work);
    const write = (work, critical) => transact("readwrite", work, critical);

    const need = async (store, id, message) => await result(store.get(id)) ?? fail("not-found", message, { id });
    const needProject = (s, id) => need(s.projects, id, "Проєкт не знайдено: можливо, його видалено в іншій вкладці.");
    const needCalculation = (s, id) => need(s.calculations, id, "Розрахунок не знайдено: можливо, його видалено в іншій вкладці.");
    const supported = async (s, calculation) => supports({ calculatorId: calculation.calculatorId, adapterDataVersion: (await result(s.revisions.get(calculation.currentRevisionId)))?.adapterDataVersion });
    const needSupported = async (s, calculation) => await supported(s, calculation) || fail("newer-version", NEWER_CALCULATION, { id: calculation.id });
    const needActive = (value, message) => value.trashedAt === null || fail("in-trash", message, { id: value.id });
    const needActiveProject = async (s, id) => { const project = await needProject(s, id); needActive(project, "Проєкт у кошику. Спершу відновіть його."); return project; };
    const needMeta = (value, metaVersion, what) => value.metaVersion === metaVersion || fail("conflict", `${what} уже змінено в іншій вкладці. Перегляньте актуальні дані й повторіть.`, { current: value });

    /* Порядок записів важливий. Firefox, якщо закрити весь браузер у мить запису, може зберегти лише початок транзакції.
       Тому спершу зростають лічильники змін, далі записуються частини, а запис, який робить їх видимими, іде після них.
       Під час видалення навпаки: спершу зникає видимий запис. Решту впорядковує heal() під час наступного відкриття. */
    async function touchWorkspace(s) {
      const workspace = await result(s.meta.get("workspace"));
      workspace.workspaceDataVersion++;
      s.meta.put(workspace);
    }
    async function touch(s, project, at) {
      await touchWorkspace(s);
      project.projectDataVersion++;
      project.updatedAt = at;
      s.projects.put(project);
    }
    const ofCalculation = (store, id) => result(store.index("calculationId").getAll(id));
    const ofProject = (store, id) => result(store.index("projectId").getAll(id));

    function addRevision(s, { calculationId, number, previousRevisionId, restoredFromRevisionId, comment, snapshot, at }) {
      const revision = { id: newId(), calculationId, createdAt: at, number, previousRevisionId, restoredFromRevisionId, comment, ...headOf(snapshot) };
      s.snapshots.add({ revisionId: revision.id, snapshot });
      s.revisions.add(revision);
      return revision;
    }
    async function addCalculation(s, project, { calculatorId, title, object, system, comment, snapshot }) {
      const at = now(), id = newId();
      const order = Math.max(0, ...(await ofProject(s.calculations, project.id)).map((x) => x.order)) + 1;
      await touch(s, project, at);
      const revision = addRevision(s, { calculationId: id, number: 1, previousRevisionId: null, restoredFromRevisionId: null, comment, snapshot, at });
      const calculation = { id, projectId: project.id, calculatorId, title, object, system, order, currentRevisionId: revision.id, createdAt: at, updatedAt: at, trashedAt: null, metaVersion: 1 };
      s.calculations.add(calculation);
      return { calculation, revision };
    }

    /* ----- Сліди обірваного запису -----
       Шукає те, чого завершена транзакція лишити не може. Редакцію, записану повністю, робить чинною; недописане прибирає. */

    async function survey(s) {
      const [projects, calculations, revisions, snapshots] = await Promise.all([result(s.projects.getAllKeys()), result(s.calculations.getAll()), result(s.revisions.getAll()), result(s.snapshots.getAllKeys())]);
      // Лише ключі: самі чернетки можуть бути великі. Чернетки без розрахунку в його індекс не потрапляють.
      const strayDrafts = (name, known) => new Promise((resolve, reject) => {
        const request = s.drafts.index(name).openKeyCursor(), found = [];
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { const x = request.result; if (!x) return resolve(found); if (!known.has(x.key)) found.push(x.primaryKey); x.continue(); };
      });
      const hasProject = new Set(projects), hasSnapshot = new Set(snapshots), chains = new Map(calculations.map((x) => [x.id, []]));
      for (const x of revisions) if (hasSnapshot.has(x.id)) chains.get(x.calculationId)?.push(x);
      const found = { calculations: [], current: [], revisions: [], snapshots: [], drafts: [] }, kept = new Set(), keptCalculations = new Set();
      for (const x of calculations) {
        const last = chains.get(x.id).reduce((a, b) => (a && a.number > b.number ? a : b), null);
        if (!last || !hasProject.has(x.projectId)) { found.calculations.push(x.id); continue; }
        keptCalculations.add(x.id);
        for (const r of chains.get(x.id)) kept.add(r.id);
        if (last.id !== x.currentRevisionId) found.current.push({ ...x, currentRevisionId: last.id, updatedAt: last.createdAt });
      }
      found.revisions = revisions.filter((x) => !kept.has(x.id)).map((x) => x.id);
      found.snapshots = snapshots.filter((x) => !kept.has(x));
      found.drafts = [...new Set([...await strayDrafts("projectId", hasProject), ...await strayDrafts("calculationId", keptCalculations)])];
      return found;
    }
    const broken = (found) => Object.values(found).some((x) => x.length);
    async function heal() {
      if (!broken(await read(survey))) return;
      await write(async (s) => {
        const found = await survey(s), at = now();
        if (!broken(found)) return;
        await touchWorkspace(s);
        for (const id of new Set(found.current.map((x) => x.projectId))) await touch(s, await result(s.projects.get(id)), at);
        for (const x of found.current) s.calculations.put(x);
        for (const name of ["calculations", "drafts", "revisions", "snapshots"]) for (const id of found[name]) s[name].delete(id);
      });
    }

    /* ----- Проєкти й розрахунки ----- */

    const workspace = () => read((s) => result(s.meta.get("workspace")));

    const listProjects = ({ trashed = false } = {}) => read(async (s) => {
      const [projects, calculations] = await Promise.all([result(s.projects.getAll()), result(s.calculations.getAll())]);
      const count = new Map();
      for (const x of calculations) if (x.trashedAt === null) count.set(x.projectId, (count.get(x.projectId) ?? 0) + 1);
      return projects.filter((x) => (x.trashedAt !== null) === trashed).map((x) => ({ ...x, calculationCount: count.get(x.id) ?? 0 })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
    const describe = async (s, calculation) => {
      const revision = await result(s.revisions.get(calculation.currentRevisionId));
      return { ...calculation, revisionCount: revision.number, savedAt: revision.createdAt, calcVersion: revision.calcVersion, summary: revision.summary, supported: supports({ calculatorId: calculation.calculatorId, adapterDataVersion: revision.adapterDataVersion }) };
    };
    const getProject = (id) => read(async (s) => {
      const project = await needProject(s, id), calculations = await ofProject(s.calculations, id);
      return { project, calculations: (await Promise.all(calculations.map((x) => describe(s, x)))).sort((a, b) => a.order - b.order) };
    });
    // Розрахунок за самим ID: так його відкриває калькулятор.
    const getCalculation = (id) => read(async (s) => {
      const calculation = await needCalculation(s, id);
      needActive(calculation, "Розрахунок у кошику. Спершу відновіть його.");
      const project = await needActiveProject(s, calculation.projectId);
      return { project, calculation, revision: await result(s.revisions.get(calculation.currentRevisionId)) };
    });
    // Розрахунки, які видалено окремо, а їхній проєкт лишився.
    const listTrashedCalculations = () => read(async (s) => {
      const projects = new Map((await result(s.projects.getAll())).map((x) => [x.id, x]));
      const calculations = (await result(s.calculations.getAll())).filter((x) => x.trashedAt !== null);
      return Promise.all(calculations.map(async (x) => ({ ...await describe(s, x), projectName: projects.get(x.projectId).name, projectTrashed: projects.get(x.projectId).trashedAt !== null })));
    });

    const newProjectOf = (fields, replaced) => {
      const at = now(), values = clean(record(PROJECT_FIELDS), { code: "", client: "", place: "", author: "", note: "", ...fields }, "project", replaced);
      return { id: newId(), ...values, createdAt: at, updatedAt: at, trashedAt: null, metaVersion: 1, projectDataVersion: 1, lastExport: null, originWorkspaceId: null, originProjectId: null };
    };
    async function createProject(fields) {
      const replaced = [], project = newProjectOf(fields, replaced);
      await write(async (s) => { await touchWorkspace(s); s.projects.add(project); });
      return { project, replaced };
    }
    async function updateProject(id, metaVersion, patch) {
      const replaced = [], values = patchOf(PROJECT_FIELDS, patch, "project", replaced);
      const project = await write(async (s) => {
        const current = await needActiveProject(s, id);
        needMeta(current, metaVersion, "Проєкт");
        Object.assign(current, values, { metaVersion: metaVersion + 1 });
        await touch(s, current, now());
        return current;
      });
      return { project, replaced };
    }
    // object: null — місце всього проєкту. site: null прибирає місце. Збережених розрахунків це не змінює.
    function putSite(project, object, site) {
      if (object === null) { if (site) project.site = site; else delete project.site; return; }
      const rest = (project.objectSites ?? []).filter((x) => x.object !== object), all = site ? [...rest, { object, site }] : rest;
      if (all.length) project.objectSites = all; else delete project.objectSites;
    }
    async function setSite(id, metaVersion, { object = null, site }) {
      const replaced = [], value = nullable(SITE)(site, "site", replaced), name = object === null ? null : REQUIRED_NAME(object, "object", replaced);
      const project = await write(async (s) => {
        const current = await needActiveProject(s, id);
        needMeta(current, metaVersion, "Проєкт");
        putSite(current, name, value);
        current.metaVersion++;
        await touch(s, current, now());
        return current;
      });
      return { project, replaced };
    }
    // draftId: чернетка цієї вкладки, яка стає збереженою; вона зникає в тій самій транзакції.
    // newProject: поля нового проєкту замість projectId; проєкт і розрахунок з'являються разом або не з'являються зовсім.
    async function createCalculation({ projectId, newProject = null, title, object = "", system = "", comment = "", snapshot, draftId = null }) {
      const replaced = [], values = clean(record({ ...LABEL_FIELDS, comment: NOTE, snapshot: SNAPSHOT }), { title, object, system, comment, snapshot }, "calculation", replaced);
      const created = newProject && newProjectOf(newProject, replaced);
      const saved = await write(async (s) => {
        const project = created ?? await needActiveProject(s, projectId);
        const added = await addCalculation(s, project, { ...values, calculatorId: values.snapshot.calculatorId });
        if (draftId) s.drafts.delete(draftId);
        return { project, ...added };
      });
      return { ...saved, replaced };
    }
    async function updateCalculation(id, metaVersion, patch) {
      const replaced = [], values = patchOf({ ...LABEL_FIELDS, order: COUNT }, patch, "calculation", replaced);
      const calculation = await write(async (s) => {
        const current = await needCalculation(s, id), at = now();
        await needSupported(s, current);
        needMeta(current, metaVersion, "Розрахунок");
        needActive(current, "Розрахунок у кошику. Спершу відновіть його.");
        const project = await needActiveProject(s, current.projectId), before = current.object;
        Object.assign(current, values, { metaVersion: metaVersion + 1, updatedAt: at });
        // Об'єкт перейменовано в останньому його розрахунку: місце переходить до нової назви, якщо та ще не має свого.
        const own = before !== current.object && project.objectSites?.find((x) => x.object === before);
        if (own && !(await ofProject(s.calculations, project.id)).some((x) => x.id !== id && x.object === before)) {
          putSite(project, before, null);
          if (current.object && !project.objectSites?.some((x) => x.object === current.object)) putSite(project, current.object, own.site);
        }
        await touch(s, project, at);
        s.calculations.put(current);
        return current;
      });
      return { calculation, replaced };
    }
    // Нова незалежна копія чинної редакції. Стара історія не копіюється.
    async function copyCalculation(id, { title } = {}) {
      const replaced = [], values = title === undefined ? {} : patchOf(LABEL_FIELDS, { title }, "calculation", replaced);
      const saved = await write(async (s) => {
        const source = await needCalculation(s, id);
        await needSupported(s, source);
        needActive(source, "Розрахунок у кошику. Спершу відновіть його.");
        const project = await needActiveProject(s, source.projectId);
        const { snapshot } = await result(s.snapshots.get(source.currentRevisionId));
        return addCalculation(s, project, { ...source, comment: "", ...values, snapshot });
      });
      return { ...saved, replaced };
    }

    /* ----- Редакції ----- */

    const listRevisions = (calculationId) => read(async (s) => {
      await needCalculation(s, calculationId);
      return (await ofCalculation(s.revisions, calculationId)).sort((a, b) => b.number - a.number);
    });
    const getSnapshot = (revisionId) => read(async (s) => (await need(s.snapshots, revisionId, "Редакцію не знайдено.")).snapshot);

    // Повертає saved: false, якщо ділянки не змінилися. baseRevisionId — редакція, від якої почато зміни.
    async function nextRevision({ calculationId, baseRevisionId, comment, draftId = null }, snapshotOf, restoredFromRevisionId = null) {
      return write(async (s) => {
        const calculation = await needCalculation(s, calculationId), at = now();
        await needSupported(s, calculation);
        needActive(calculation, "Розрахунок у кошику. Спершу відновіть його або збережіть як новий.");
        const project = await needActiveProject(s, calculation.projectId);
        if (calculation.currentRevisionId !== baseRevisionId) fail("conflict", "Розрахунок уже збережено в іншій вкладці. Збережіть свої зміни як новий розрахунок або відкрийте актуальну редакцію.", { currentRevisionId: calculation.currentRevisionId });
        const snapshot = await snapshotOf(s, calculation);
        if (snapshot.calculatorId !== calculation.calculatorId) wrong("snapshot.calculatorId", "інший калькулятор");
        const current = await result(s.revisions.get(baseRevisionId)), before = (await result(s.snapshots.get(baseRevisionId))).snapshot;
        if (canonicalJson(before.items) === canonicalJson(snapshot.items)) return { saved: false, calculation, revision: current };
        await touch(s, project, at);
        const revision = addRevision(s, { calculationId, number: current.number + 1, previousRevisionId: current.id, restoredFromRevisionId, comment, snapshot, at });
        calculation.currentRevisionId = revision.id;
        calculation.updatedAt = at;
        s.calculations.put(calculation);
        if (draftId) s.drafts.delete(draftId);
        return { saved: true, calculation, revision };
      });
    }
    async function saveRevision({ comment = "", snapshot, ...rest }) {
      const replaced = [], values = clean(record({ comment: NOTE, snapshot: SNAPSHOT }), { comment, snapshot }, "revision", replaced);
      return { ...await nextRevision({ ...rest, comment: values.comment }, () => values.snapshot), replaced };
    }
    // «Створити нову редакцію з цієї»: стара й усі наступні редакції лишаються.
    async function restoreRevision({ calculationId, baseRevisionId, revisionId, comment = "" }) {
      const replaced = [], text = clean(NOTE, comment, "comment", replaced);
      return { ...await nextRevision({ calculationId, baseRevisionId, comment: text }, async (s) => {
        const source = await need(s.revisions, revisionId, "Редакцію не знайдено.");
        if (source.calculationId !== calculationId) wrong("revisionId", "редакція іншого розрахунку");
        const { snapshot } = await result(s.snapshots.get(revisionId));
        if (!supports(snapshot)) fail("newer-version", NEWER_CALCULATION);
        return snapshot;
      }, revisionId), replaced };
    }
    async function setRevisionComment(revisionId, comment) {
      const replaced = [], text = clean(NOTE, comment, "comment", replaced);
      const revision = await write(async (s) => {
        const current = await need(s.revisions, revisionId, "Редакцію не знайдено.");
        current.comment = text;
        const calculation = await needCalculation(s, current.calculationId);
        await needSupported(s, calculation);
        await touch(s, await needProject(s, calculation.projectId), now());
        s.revisions.put(current);
        return current;
      });
      return { revision, replaced };
    }

    /* ----- Кошик ----- */

    const setProjectTrashed = (id, metaVersion, trashed) => write(async (s) => {
      const project = await needProject(s, id), at = now();
      needMeta(project, metaVersion, "Проєкт");
      project.trashedAt = trashed ? at : null;
      project.metaVersion++;
      await touch(s, project, at);
      return project;
    });
    const setCalculationTrashed = (id, metaVersion, trashed) => write(async (s) => {
      const calculation = await needCalculation(s, id), at = now();
      needMeta(calculation, metaVersion, "Розрахунок");
      const project = await needActiveProject(s, calculation.projectId);
      calculation.trashedAt = trashed ? at : null;
      calculation.metaVersion++;
      calculation.updatedAt = at;
      await touch(s, project, at);
      s.calculations.put(calculation);
      return calculation;
    });
    const remove = async (s, calculationId) => {
      s.calculations.delete(calculationId);
      for (const x of await ofCalculation(s.drafts, calculationId)) s.drafts.delete(x.draftId);
      for (const x of await ofCalculation(s.revisions, calculationId)) { s.revisions.delete(x.id); s.snapshots.delete(x.id); }
    };
    const inTrash = (value) => value.trashedAt !== null || fail("not-in-trash", "Назавжди можна видалити лише з кошика: можливо, запис відновлено в іншій вкладці.", { id: value.id });
    const deleteCalculationForever = (id) => write(async (s) => {
      const calculation = await needCalculation(s, id);
      inTrash(calculation);
      await touch(s, await needProject(s, calculation.projectId), now());
      await remove(s, id);
    });
    const deleteProjectForever = (id) => write(async (s) => {
      inTrash(await needProject(s, id));
      await touchWorkspace(s);
      s.projects.delete(id);
      for (const x of await ofProject(s.drafts, id)) s.drafts.delete(x.draftId);
      for (const x of await ofProject(s.calculations, id)) await remove(s, x.id);
    });

    /* ----- Чернетки й активні вкладки ----- */

    // Кожна вкладка має власний draftId від newId(). Автозбереження не чіпає чернеток інших вкладок.
    async function saveDraft(draft) {
      const replaced = [], at = now(), value = clean(DRAFT, { createdAt: at, ...draft, draftVersion: DRAFT_VERSION, savedAt: at }, "draft", replaced);
      await write(async (s) => {
        if (value.projectId === null) wrong("draft.projectId", "чернетка має належати проєкту");
        await needProject(s, value.projectId);
        if (value.calculationId !== null) {
          const calculation = await needCalculation(s, value.calculationId);
          if (calculation.projectId !== value.projectId || calculation.calculatorId !== value.calculatorId) wrong("draft.calculationId", "інший проєкт або калькулятор");
          if ((await need(s.revisions, value.baseRevisionId ?? "", "Редакцію, від якої почато зміни, не знайдено.")).calculationId !== value.calculationId) wrong("draft.baseRevisionId", "редакція іншого розрахунку");
        } else if (value.baseRevisionId !== null) wrong("draft.baseRevisionId", "немає розрахунку");
        const old = await result(s.drafts.get(value.draftId));
        if (old) value.createdAt = old.createdAt;
        await touchWorkspace(s);
        s.drafts.put(value);
      }, false);
      return { savedAt: at, replaced };
    }
    const listDrafts = ({ projectId, calculationId } = {}) => read(async (s) => {
      const all = await result(calculationId ? s.drafts.index("calculationId").getAll(calculationId) : projectId ? s.drafts.index("projectId").getAll(projectId) : s.drafts.getAll());
      return all.map(({ items, editing, ...x }) => ({ ...x, itemCount: items?.length ?? 0, unfinishedItem: !!editing?.changed, supported: supports(x) })).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    });
    const getDraft = (draftId) => read((s) => need(s.drafts, draftId, "Чернетку не знайдено: можливо, її продовжили або відкинули в іншій вкладці."));
    const discardDraft = (draftId) => write(async (s) => {
      if (!await result(s.drafts.get(draftId))) return;
      await touchWorkspace(s);
      s.drafts.delete(draftId);
    });
    // Залишена чернетка переходить до цієї вкладки під новим draftId. Дві вкладки не заберуть її одночасно.
    const continueDraft = (draftId) => write(async (s) => {
      const draft = await need(s.drafts, draftId, "Чернетку вже продовжили або відкинули в іншій вкладці.");
      if (!supports(draft)) fail("newer-version", "Цю чернетку створено новішою версією сайту. Оновіть сторінку.");
      await touchWorkspace(s);
      draft.draftId = newId();
      s.drafts.add(draft);
      s.drafts.delete(draftId);
      return draft;
    });

    /* ----- Експорт ----- */

    async function collect(s, projects, wholeWorkspace) {
      const groups = [];
      for (const project of projects) {
        const calculations = (await ofProject(s.calculations, project.id)).filter((x) => wholeWorkspace || x.trashedAt === null), revisions = [];
        for (const calculation of calculations) for (const revision of (await ofCalculation(s.revisions, calculation.id)).sort((a, b) => a.number - b.number)) {
          revisions.push({ ...revisionForFile(revision), snapshot: (await result(s.snapshots.get(revision.id))).snapshot });
        }
        const drafts = wholeWorkspace ? await ofProject(s.drafts, project.id) : [];
        // Часткового файла не робимо: у ньому непомітно бракувало б розрахунку.
        if (![...calculations, ...revisions.map((x) => x.snapshot), ...drafts].every(supports)) fail("newer-version", `Файл не створено: у проєкті «${project.name}» є розрахунок, створений новішою версією сайту. Оновіть сторінку й повторіть.`);
        groups.push({ project: projectForFile(project), calculations: calculations.map(calculationForFile), revisions, drafts });
      }
      return groups;
    }
    const payloadOf = (workspaceId, groups) => ({ workspaceId, projects: groups.map((x) => x.project), ...Object.fromEntries(["calculations", "revisions", "drafts"].map((key) => [key, groups.flatMap((x) => x[key])])) });
    // Файл не створюється, якщо його не зможе відкрити власний імпорт.
    const SERVICE_BYTES = 2000;
    const measure = (group) => ({ bytes: byteLength(canonicalJson(group)), projects: 1, calculations: group.calculations.length, revisions: group.revisions.length });
    const fits = (sizes, extra) => sizes.reduce((sum, x) => sum + x.bytes, SERVICE_BYTES + extra) <= maxFileBytes && ["projects", "calculations", "revisions"].every((key) => sizes.reduce((sum, x) => sum + x[key], 0) <= LIMITS.records);
    const tooLarge = (groups) => fail("project-too-large", `Файл не створено. Завеликі для одного файла (до ${megabytes(maxFileBytes)}): ${groups.map((x) => "«" + x.project.name + "»").join(", ")}. Проєкт не ділиться на частини.`, { projects: groups.map((x) => ({ id: x.project.id, name: x.project.name, bytes: measure(x).bytes })), limit: maxFileBytes });

    // Дата формування файла — службова позначка: лічильників змін вона не збільшує.
    async function noteExport(work) {
      try { await write(work, false); return true; } catch { return false; }
    }
    // Проєкт із кошика теж можна зберегти у файл: це потрібно перед остаточним видаленням.
    async function exportProject(id) {
      const { group, workspaceId, dataVersion, trashedCalculations } = await read(async (s) => {
        const project = await needProject(s, id), [found] = await collect(s, [{ ...project, trashedAt: null }], false);
        const total = (await ofProject(s.calculations, id)).length;
        return { group: found, workspaceId: (await result(s.meta.get("workspace"))).workspaceId, dataVersion: project.projectDataVersion, trashedCalculations: total - found.calculations.length };
      });
      if (!fits([measure(group)], 0)) tooLarge([group]);
      const file = await buildFile("project", group.project.name, payloadOf(workspaceId, [group]), maxFileBytes);
      const noted = await noteExport(async (s) => {
        const project = await result(s.projects.get(id));
        if (project) s.projects.put({ ...project, lastExport: { at: file.exportedAt, dataVersion, fileId: file.fileId } });
      });
      return { files: [file], noted, trashedCalculations };
    }
    // Один файл, а понад ліміт — незалежні частини з цілих проєктів.
    async function exportWorkspace() {
      const { groups, workspaceId, dataVersion } = await read(async (s) => {
        const projects = (await result(s.projects.getAll())).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), meta = await result(s.meta.get("workspace"));
        return { groups: await collect(s, projects, true), workspaceId: meta.workspaceId, dataVersion: meta.workspaceDataVersion };
      });
      if (!groups.length) fail("empty", "Проєктів ще немає, зберігати нічого.");
      const local = new Date(), day = [local.getFullYear(), local.getMonth() + 1, local.getDate()].map((x) => String(x).padStart(2, "0")).join("-");
      const sizes = new Map(groups.map((x) => [x, measure(x)])), sizesOf = (list) => list.map((x) => sizes.get(x)), base = "VK-usi-proekty-" + day, files = [];
      if (fits(sizesOf(groups), 0)) files.push(await buildFile("workspace", base, payloadOf(workspaceId, groups), maxFileBytes));
      else {
        const nameOf = (x) => ({ id: x.project.id, name: x.project.name });
        // Кожна частина містить перелік усього набору, тому його розмір ураховується наперед.
        const listBytes = byteLength(canonicalJson(groups.map(nameOf))) + groups.length * 120;
        const large = groups.filter((x) => !fits(sizesOf([x]), listBytes));
        if (large.length) tooLarge(large);
        const chunks = [[]];
        for (const group of groups) fits(sizesOf([...chunks.at(-1), group]), listBytes) ? chunks.at(-1).push(group) : chunks.push([group]);
        const backupSetId = newId(), parts = chunks.map((x, i) => ({ partId: newId(), partIndex: i + 1, projects: x.map(nameOf) }));
        for (const [i, chunk] of chunks.entries()) {
          const backupSet = { backupSetId, partId: parts[i].partId, partIndex: i + 1, partCount: parts.length, parts };
          files.push(await buildFile("workspace-part", `${base}-${i + 1}-z-${parts.length}`, { ...payloadOf(workspaceId, chunk), backupSet }, maxFileBytes));
        }
      }
      const noted = await noteExport(async (s) => {
        const meta = await result(s.meta.get("workspace"));
        s.meta.put({ ...meta, lastExport: { at: files.at(-1).exportedAt, dataVersion, fileIds: files.map((x) => x.fileId) } });
      });
      return { files, noted };
    }

    /* ----- Імпорт ----- */

    const earlier = async (s, { fileId, payload }) => (await result(s.imports.getAll())).filter((x) => x.fileId === fileId || (x.partId !== null && x.partId === payload.backupSet?.partId));

    // Завжди створює нові проєкти з новими ID. Наявні записи не замінює й не об'єднує.
    // Уже відкритий файл приймається лише з repeat: true, після згоди користувача.
    async function importFile(blob, { repeat = false } = {}) {
      const file = await readFile(blob, { maxFileBytes }), { kind, fileId, payload } = file, set = payload.backupSet;
      return write(async (s) => {
        const before = await earlier(s, file), at = now();
        if (before.length && !repeat) {
          const ids = before.flatMap((x) => x.projectIds), alive = (await Promise.all(ids.map((id) => result(s.projects.get(id))))).filter(Boolean);
          const state = !alive.length ? " Створені з нього проєкти вже видалено назавжди." : alive.every((x) => x.trashedAt !== null) ? " Створені з нього проєкти в кошику." : "";
          fail("repeat", `Цей файл уже відкривали.${state} Якщо відкрити ще раз, з'явиться окрема копія.`, { importedAt: before.at(-1).importedAt, projects: alive.map((x) => ({ id: x.id, name: x.name, trashed: x.trashedAt !== null })) });
        }
        const ids = new Map(), fresh = (old) => { ids.set(old, newId()); return ids.get(old); }, linked = (old) => old === null ? null : ids.get(old);
        const projects = payload.projects.map((x) => ({
          ...x, id: fresh(x.id), metaVersion: 1, projectDataVersion: 1, lastExport: null,
          originWorkspaceId: x.originWorkspaceId ?? payload.workspaceId, originProjectId: x.originProjectId ?? x.id
        }));
        if (kind === "recovery" && !projects.length) projects.push({ id: newId(), name: "Відновлена чернетка", code: "", client: "", place: "", author: "", note: "", createdAt: at, updatedAt: at, trashedAt: null, metaVersion: 1, projectDataVersion: 1, lastExport: null, originWorkspaceId: null, originProjectId: null });
        for (const x of [...payload.calculations, ...payload.revisions]) fresh(x.id);
        await touchWorkspace(s);
        for (const { snapshot, ...x } of payload.revisions) {
          const id = linked(x.id);
          s.snapshots.add({ revisionId: id, snapshot });
          s.revisions.add({ ...x, id, calculationId: linked(x.calculationId), previousRevisionId: linked(x.previousRevisionId), restoredFromRevisionId: linked(x.restoredFromRevisionId), ...headOf(snapshot) });
        }
        for (const x of payload.calculations) s.calculations.add({ ...x, id: linked(x.id), projectId: linked(x.projectId), currentRevisionId: linked(x.currentRevisionId), metaVersion: 1 });
        for (const x of payload.drafts) s.drafts.add({ ...x, draftId: newId(), projectId: kind === "recovery" ? projects[0].id : linked(x.projectId), calculationId: linked(x.calculationId), baseRevisionId: linked(x.baseRevisionId) });
        for (const x of projects) s.projects.add(x);
        const known = await result(s.imports.get(fileId));
        s.imports.put({ fileId, kind, importedAt: at, backupSetId: set?.backupSetId ?? null, partId: set?.partId ?? null, projectIds: [...(known?.projectIds ?? []), ...projects.map((x) => x.id)] });
        const opened = set ? new Set((await result(s.imports.getAll())).map((x) => x.partId)) : null;
        return { kind, projects, missingParts: set ? set.parts.filter((x) => !opened.has(x.partId)).map((x) => ({ partIndex: x.partIndex, partCount: set.partCount, projects: x.projects.map((p) => p.name) })) : [] };
      });
    }

    // Невдале впорядкування не заважає відкрити сховище: дані лишаються такими, як були.
    await heal().catch(() => {});

    return Object.freeze({
      workspace, listProjects, getProject, getCalculation, createProject, updateProject, setSite,
      createCalculation, updateCalculation, copyCalculation,
      listRevisions, getSnapshot, saveRevision, restoreRevision, setRevisionComment,
      listTrashedCalculations, setProjectTrashed, setCalculationTrashed, deleteCalculationForever, deleteProjectForever,
      saveDraft, listDrafts, getDraft, discardDraft, continueDraft,
      exportProject, exportWorkspace, importFile,
      close: () => db.close()
    });
  }

  /* ---------- Можливості браузера ---------- */

  const lockName = (calculationId, draftId) => `vk-projects:${calculationId ?? "new"}:${draftId}`;
  // Чернетки, які зараз відкрито у вкладках. null — браузер цього не вміє.
  async function activeDrafts() {
    if (!globalThis.navigator?.locks) return null;
    const { held } = await navigator.locks.query();
    return new Set(held.map((x) => x.name).filter((x) => x.startsWith("vk-projects:")).map((x) => x.split(":")[2]));
  }
  // Позначка «розрахунок відкрито». Лише підказка: від перезапису захищає перевірка чинної редакції.
  async function holdEditor(calculationId, draftId) {
    if (!globalThis.navigator?.locks) return { supported: false, openedElsewhere: false, release() {} };
    let release;
    const until = new Promise((resolve) => { release = resolve; });
    await new Promise((resolve, reject) => {
      navigator.locks.request(lockName(calculationId, draftId), { ifAvailable: true }, (lock) => { resolve(); return lock ? until : undefined; }).catch(reject);
    });
    const { held } = await navigator.locks.query(), own = lockName(calculationId, draftId);
    const openedElsewhere = calculationId !== null && held.some((x) => x.name !== own && x.name.startsWith(`vk-projects:${calculationId}:`));
    return { supported: true, openedElsewhere, release };
  }
  // Просить браузер не стирати дані автоматично. Відмова роботу не блокує; null — не підтримується.
  // Firefox питає дозволу в користувача, тому відповідь може не надійти: на неї не можна чекати перед записом.
  async function requestPersistence() {
    try { return await navigator.storage.persist(); } catch { return null; }
  }
  async function storageEstimate() {
    try { return await navigator.storage.estimate(); } catch { return null; }
  }

  return Object.freeze({ open, readFile, recoveryFile, canonicalJson, sha256, newId, activeDrafts, holdEditor, isCompareMessage, siteText, coordinates, originRows, supports, viewSnapshot, viewSummary, NEWER_CALCULATION, requestPersistence, storageEstimate, ProjectsError, LIMITS, MIGRATIONS: Object.freeze([...MIGRATIONS]) });
})();
