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

  /* ----- Водоспоживання: один запис — увесь водний баланс об'єкта. Опис: docs/water-consumption/PROJECTS_SPEC.md ----- */

  const STREAMS = ["tot", "hot", "cold"], DAY = 1440, HOUR = 60;
  const streamsOf = (type) => record(same("tot hot cold", type)), FLOW = streamsOf(NUMBER), MAYBE = nullable(NUMBER), FLOW_MAYBE = streamsOf(MAYBE);
  const CLOCK = check((v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "має бути час 08:00"), ENTRY_ID = check((v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v), "має бути ID запису");
  const byKind = (types) => (value, path, replaced) => Object.hasOwn(types, value?.kind) ? types[value.kind](value, path, replaced) : wrong(path + ".kind", "дозволено: " + Object.keys(types).join(", "));
  // Кількість приладів за рядками таблиці А.3: рядок → штук.
  const COUNTS = (value, path) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) wrong(path, "має бути запис");
    return Object.fromEntries(Object.entries(value).map(([code, n]) => /^\d{1,3}$/.test(code) ? [code, COUNT(n, `${path}.${code}`)] : wrong(`${path}.${code}`, "невідоме поле")));
  };
  const SHIFTS = list(record({ people: MAYBE, start: nullable(CLOCK), hours: MAYBE }), 100), CYCLES = list(record({ used: MAYBE, together: MAYBE, start: nullable(CLOCK), minutes: MAYBE }), 100);
  const WATER_USER = {
    id: ENTRY_ID, title: NAME, code: nullable(COUNT), qty: MAYBE, hours: MAYBE, start: nullable(CLOCK), shifts: SHIFTS,
    basis: oneOf("U", "N"), n: FLOW_MAYBE, food: nullable(record(same("seats m hours psi", MAYBE)))
  };
  // book і tables: параметри другого способу душових (методика 1.2), щоб після відкриття повернутися до нього без втрат. На числа не впливають.
  const WATER_ENTRY = byKind({
    consumer: record({ kind: oneOf("consumer"), ...WATER_USER, book: mayMiss(record({ installed: MAYBE, cycles: CYCLES, q0: FLOW_MAYBE })) }),
    custom: record({ kind: oneOf("custom"), ...WATER_USER, ...same("name unit source", TEXT), ...same("total hot factor", MAYBE) }),
    showers: record({ kind: oneOf("showers"), id: ENTRY_ID, title: NAME, installed: MAYBE, cycles: CYCLES, q0: FLOW_MAYBE, tables: mayMiss(record({ basis: oneOf("U", "N"), shifts: SHIFTS })) }),
    watering: record({ kind: oneOf("watering"), id: ENTRY_ID, title: NAME, code: COUNT, ...same("area norm times minutes ls", MAYBE), starts: list(CLOCK, 24), daily: BOOL, peak: BOOL }),
    pool: record({ kind: oneOf("pool"), id: ENTRY_ID, title: NAME, ...same("volume percent hours ls fillHours", MAYBE), start: nullable(CLOCK), daily: BOOL, peak: BOOL }),
    fixtures: record({ kind: oneOf("fixtures"), id: ENTRY_ID, title: NAME, building: TEXT, counts: COUNTS })
  });
  // Місце, за яким узято кліматичний район. row — стовпець таблиць А.1 і А.2; null — району для місця немає, і тоді діє рішення інженера (manual).
  const CLIMATE_ROW = oneOf("1", "2", "3", "4");
  const WATER_SITE = record({ code: KATOTTG, name: NAME, zone: nullable(TEXT), row: nullable(CLIMATE_ROW), engineer: BOOL, manual: BOOL, point: nullable(POINT), basis: nullable(TEXT), standard: TEXT, dataset: TEXT, from: oneOf("project", "object", "own") });
  const WATER_INPUTS = record({ climate: CLIMATE_ROW, site: nullable(WATER_SITE), residential: oneOf("A5", "A6A9"), heat: record({ ...same("winter summer lossK lossS lengthK lengthS", MAYBE), ...same("hot percent", mayMiss(MAYBE)), loss: mayMiss(oneOf("percent", "pipes")) }), items: list(WATER_ENTRY, 500),
    // Поля методики 1.2: основа питомої витрати і рядок таблиці А.3 для оцінки стоків. У записах методик 1.0 і 1.1 їх немає.
    specific: mayMiss(oneOf("U", "N", "each")), drain: mayMiss(COUNT) });

  const WATER_FLOWS = ["QT", "Qmax", "qhr", "q", "qT", "qmin"], WATER_KEYS = [...WATER_FLOWS.flatMap((x) => STREAMS.map((s) => `${x}_${s}`)), "heatT_winter", "heatT_summer", "heatHr_winter", "heatHr_summer"];
  const WATER_RESULTS = nullable(record(same(WATER_KEYS.join(" "), MAYBE)));
  // Комірка результату: число, з чого складене, чого бракує і коли воно діє.
  const NEAR_RANGE = { from: NUMBER, to: NUMBER }, WATER_LOST = list(record({ name: TEXT, reason: TEXT, ...same("specific count edge", mayMiss(MAYBE)), unit: mayMiss(TEXT), ...same("at upper", mayMiss(NUMBER)) }));
  const WATER_CELL = record({ value: MAYBE, state: oneOf("ok", "assumed", "partial", "out", "undefined"), missing: WATER_LOST, flags: list(TEXT), parts: list(record({ name: TEXT, value: NUMBER })), span: mayMiss(record(NEAR_RANGE)) });
  const CELLS = streamsOf(WATER_CELL), WATER_NORM = record({ base: record({ tot: NUMBER, hot: NUMBER }), factor: NUMBER, tot: NUMBER, hot: NUMBER }), SEASON = record(same("winter summer", MAYBE));
  const WATER_DOUBT = record({ ...same("table key issue comment", TEXT), ...same("n q library dbn used", NUMBER), other: MAYBE, inner: mayMiss(BOOL) });
  const WATER_READ = record({ value: MAYBE, reason: nullable(TEXT), edge: mayMiss(MAYBE), between: mayMiss(BOOL), doubts: mayMiss(list(WATER_DOUBT)), limit: mayMiss(oneOf(4, 80)), floor: mayMiss(BOOL), table: mayMiss(NUMBER) });
  // Методика 1.2: рядки зведеної таблиці, їхня сума й оцінка стоків.
  const ROW_LOST = list(record({ cell: oneOf("QT", "Qmax", "qT", "qhr", "q", "qmin"), stream: oneOf(...STREAMS), name: TEXT, reason: TEXT, ...same("specific count edge", mayMiss(MAYBE)), unit: mayMiss(TEXT), ...same("at upper", mayMiss(NUMBER)) }));
  const ROW_FLOWS = same("QT Qmax qT qhr q qmin", FLOW_MAYBE), DRAIN_PART = record({ value: MAYBE, missing: WATER_LOST });
  const WATER_ROW = record({ id: ENTRY_ID, name: TEXT, kind: oneOf("consumer", "custom", "fixtures", "showers", "watering", "pool"), ...ROW_FLOWS, kd: FLOW_MAYBE, heatT: MAYBE, heatHr: MAYBE, lost: ROW_LOST, flags: list(TEXT),
    read: nullable(record({ basis: oneOf("U", "N"), ...same("specific count devices kmin dayCount daySpecific", FLOW_MAYBE), method: nullable(TEXT), table: record({ ls: FLOW_MAYBE, m3h: FLOW_MAYBE }), doubts: list(WATER_DOUBT) })) });
  const WATER_DRAIN = nullable(record({ code: COUNT, name: TEXT, q0: NUMBER, second: DRAIN_PART, ls: MAYBE, ...same("average maximum hour", DRAIN_PART), excluded: list(TEXT) }));
  const WATER_BALANCE = nullable(record({
    entries: record({
      consumers: list(record({ id: ENTRY_ID, name: TEXT, kind: oneOf("consumer", "custom", "fixtures"), unit: TEXT, norm: mayMiss(WATER_NORM), per: mayMiss(FLOW), people: NUMBER, Q: nullable(FLOW), house: MAYBE, basis: oneOf("U", "N"), pool: TEXT, poolName: TEXT,
        n: nullable(FLOW_MAYBE), noT: BOOL, table: mayMiss(MAYBE), changedT: mayMiss(BOOL), assumedT: mayMiss(BOOL), events: list(record({ start: MAYBE, length: NUMBER, people: NUMBER, T: NUMBER, rate: FLOW })) })),
      showers: list(record({ id: ENTRY_ID, name: TEXT, kind: oneOf("showers"), unit: TEXT, norm: WATER_NORM, per: FLOW, n: NUMBER, Q: FLOW, noT: BOOL, byBook: BOOL, events: list(record({ start: MAYBE, length: NUMBER })),
        cycles: list(record({ used: NUMBER, together: NUMBER, start: nullable(CLOCK), minutes: MAYBE, T: MAYBE, V: FLOW, ...same("hourly rate mean", nullable(FLOW)), ls: FLOW_MAYBE })) })),
      steady: list(record({ id: ENTRY_ID, name: TEXT, kind: oneOf("watering", "pool"), unit: TEXT, one: NUMBER, times: NUMBER, T: MAYBE, rate: nullable(FLOW), ls: FLOW_MAYBE, ownLs: BOOL, Q: FLOW, ...same("daily peak noT", BOOL),
        norm: mayMiss(WATER_NORM), fill: mayMiss(record({ volume: NUMBER, hours: MAYBE, rate: MAYBE })), events: list(record({ start: MAYBE, length: NUMBER })) }))
    }),
    daily: record({
      parts: list(record({ key: TEXT, kind: oneOf("consumers", "showers", "watering", "pool"), label: TEXT, basis: mayMiss(oneOf("U", "N")), group: mayMiss(TEXT), Q: FLOW, flags: list(TEXT),
        max: streamsOf(record({ value: MAYBE, Q: NUMBER, kd: MAYBE, missing: WATER_LOST, ...same("hour count specific", mayMiss(NUMBER)) })) })),
      average: CELLS, maximum: CELLS, several: BOOL, excluded: list(TEXT)
    }),
    spans: list(record({
      ...NEAR_RANGE, showers: list(record({ name: TEXT, together: NUMBER, used: NUMBER })), flows: list(TEXT), ...same("second average intensity minimum", CELLS),
      groups: list(record({ key: TEXT, label: TEXT, basis: oneOf("U", "N"), names: list(TEXT), count: FLOW, devices: mayMiss(FLOW), q: FLOW, specific: FLOW_MAYBE, method: TEXT, house: nullable(record({ norm: NUMBER, below: BOOL, near: nullable(TEXT), key: TEXT })),
        ls: streamsOf(WATER_READ), m3h: streamsOf(WATER_READ), min: streamsOf(record({ value: MAYBE, ...same("kmax kmin", mayMiss(MAYBE)) })), flags: list(TEXT) }))
    })),
    peak: record({ second: CELLS, hour: CELLS }), ...same("average intensity volume minimum", CELLS), ...same("idle scheduled tanks", BOOL), unscheduled: list(TEXT),
    baths: nullable(record({ hour: CELLS, rate: FLOW, complete: BOOL })),
    heat: byHeat(), rows: mayMiss(list(WATER_ROW)), sum: mayMiss(record({ ...ROW_FLOWS, heatT: MAYBE, heatHr: MAYBE })), drain: mayMiss(WATER_DRAIN)
  }));
  function byHeat() {
    const base = { valid: BOOL, t: record(same("winter summer", MAYBE)), loss: record(same("lossK lossS lengthK lengthS", MAYBE)), ...same("hot percent", mayMiss(MAYBE)), mode: mayMiss(oneOf("percent", "pipes")) }, part = record({ q: MAYBE, state: TEXT, missing: WATER_LOST, bare: SEASON, full: SEASON });
    const full = record({ ...base, watts: NUMBER, kw: NUMBER, withLoss: BOOL, average: part, hour: part, showers: nullable(record({ volume: MAYBE, rate: MAYBE, byVolume: SEASON, byRate: SEASON })) }), empty = record(base);
    return (value, path, replaced) => (value?.valid === false ? empty : full)(value, path, replaced);
  }
  const WATER_CHECKS = list(record({ ...same("id label title detail source", TEXT), cls: LEVEL, references: list(TEXT) }));
  const WATER_ITEM = record({
    itemId: ID, title: NAME, ...same("calcVersion methodVersion normsCheckedAt", TEXT), complete: BOOL, missing: list(TEXT), inputs: WATER_INPUTS,
    // Набори бібліотеки, з якими рахували: дата звірки й відбиток файла.
    data: record({ version: COUNT, sets: list(record({ ...same("id file verified status", TEXT), sha256: nullable(TEXT) })) }),
    adopted: record(same("climate residential", TEXT)), results: WATER_RESULTS, balance: WATER_BALANCE,
    // unfilled буває лише в чернетці; partial — частину витрат не визначено.
    state: oneOf("passed", "caution", "partial", "unfilled"), status: TEXT, checks: WATER_CHECKS, display: record(same("QT Qmax qhr q qT qmin heat", nullable(TEXT))),
    rows: list(pair), notes: TEXT, warnings: list(record({ cls: oneOf("warn", "bad"), text: TEXT })), infos: list(TEXT), sources: list(TEXT)
  });

  const NETS = "U:душова сітка/зміну";
  // Залежності між збереженими числами водного балансу, методика 1.0. Ті самі правила, що в assets/water-consumption-core.js, але без таблиць норми:
  // чи правильно взято число з таблиці, показує порівняння в калькуляторі. Тут файл із виправленим числом не повинен відкритися як справжній.
  // modern — методика 1.2: рядок А.5 завжди за приладами, крайній стовпець замість «не визначено», душові без Kd, рядки зведеної таблиці, стоки.
  function checkWaterItem(item, where, { seasons = ["winter", "summer"], modern = false } = {}) {
    const { inputs, balance: b, results: r, checks, state, display, rows } = item, at = where + ".balance", users = new Map(inputs.items.map((x) => [x.id, x]));
    for (const [name, x] of [["inputs.specific", inputs.specific], ["inputs.drain", inputs.drain], ["inputs.heat.hot", inputs.heat.hot], ["inputs.heat.loss", inputs.heat.loss], ["inputs.heat.percent", inputs.heat.percent], ["balance.rows", b.rows], ["balance.sum", b.sum], ["balance.drain", b.drain], ["balance.heat.hot", b.heat.hot], ["balance.heat.mode", b.heat.mode], ["balance.heat.percent", b.heat.percent], ...b.spans.flatMap((x, i) => x.groups.map((g) => [`balance.spans[${i}].groups.devices`, g.devices]))])
      if ((x !== undefined) !== modern) wrong(`${where}.${name}`, modern ? "немає обов'язкового поля" : "у цій методиці такого поля немає");
    inputs.items.forEach((x, i) => { for (const key of ["book", "tables"]) if (x[key] !== undefined && (!modern || key === "book" && x.code !== 54)) wrong(`${where}.inputs.items[${i}].${key}`, modern ? "параметри другого способу мають лише душові" : "у цій методиці такого поля немає"); });
    if (item.data.version !== (modern ? 2 : 1)) wrong(where + ".data.version", "версія набору даних не відповідає методиці");
    const basisOf = (x) => modern && inputs.specific !== "each" ? inputs.specific : x.basis;
    // Скільки годин працює хоч одна зміна.
    const together = (events) => {
      if (events.some((e) => e.start === null)) return Math.max(...events.map((e) => e.length)) / HOUR;
      const cuts = [...new Set(events.flatMap((e) => [wrap(e.start), wrap(e.start + e.length)]))].sort((x, y) => x - y);
      return events.some((e) => e.length >= DAY) ? 24 : sum(cuts.map((x, i) => { const next = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + DAY; return events.some((e) => active(e, (x + next) / 2)) ? next - x : 0; })) / HOUR;
    };
    const number = (got, need, path) => { if (!(got === need || got !== null && need !== null && Math.abs(got - need) <= Math.max(1e-9, 1e-9 * Math.abs(need)))) wrong(path, "число не відповідає іншим збереженим числам"); };
    const flow = (got, need, path) => { if ((got === null) !== (need === null)) wrong(path, "число не відповідає іншим збереженим числам"); if (got) for (const s of STREAMS) number(got[s], need[s], `${path}.${s}`); };
    const each = (f) => Object.fromEntries(STREAMS.map((s) => [s, f(s)])), sum = (all, f = (x) => x) => all.reduce((total, x) => total + f(x), 0), truth = (got, need, path) => { if (got !== need) wrong(path, "не відповідає збереженим числам"); };
    const minutes = (x) => x ? Number(x.slice(0, 2)) * 60 + Number(x.slice(3)) : null, wrap = (x) => { const y = ((x % DAY) + DAY) % DAY; return DAY - y < 1e-6 ? 0 : y; };
    const active = (e, t) => e.start === null || wrap(t - e.start) < e.length - 1e-9;
    const overlap = (e, from) => e.start === null ? Math.min(HOUR, e.length) : Math.min(HOUR, sum([-DAY, 0, DAY], (k) => Math.max(0, Math.min(from + HOUR, e.start + k + e.length) - Math.max(from, e.start + k))));
    const { consumers, showers, steady } = b.entries, everyone = [...consumers, ...showers, ...steady];
    unique(inputs.items.map((x) => x.id), where + ".inputs.items");
    if (!inputs.items.length || canonicalJson(everyone.map((x) => x.id).sort()) !== canonicalJson([...users.keys()].sort())) wrong(at + ".entries", "перелік не відповідає введеним записам");
    if (canonicalJson(item.data.sets.map((x) => x.id).sort()) !== canonicalJson(["DBN64-A1-A2", "DBN64-A3", "DBN64-A4", "DBN64-A5-A9", "DBN64-A5-A9-DOUBTS", "DBN64-T1"])) wrong(where + ".data.sets", "набори таблиць не відповідають методиці");
    // Душові за таблицями А.4 і А.5: окрема група, до мінімальної годинної не входить.
    const lowest = (x) => x.groups.filter((g) => !modern || g.key !== NETS);
    const { site } = inputs;
    if (site && site.row === null && !site.manual) wrong(where + ".inputs.site", "для місця не визначено кліматичного району");
    if (/^[IV]+/.exec(item.adopted.climate)?.[0] !== ["I", "II", "III", "IV"][inputs.climate - 1] || (item.adopted.residential === "за таблицею А.5") !== (inputs.residential === "A5")) wrong(where + ".adopted", "текст не відповідає введеним даним");

    // Норма, об'єм, зміни й графік кожного запису.
    everyone.forEach((e) => {
      const x = users.get(e.id), path = `${at}.entries.${e.id}`, { norm, per } = e;
      truth(x.kind, e.kind, path + ".kind");
      if (norm) {
        if (x.kind === "custom") { number(norm.base.tot, x.total, path + ".norm"); number(norm.base.hot, x.hot, path + ".norm"); number(norm.factor, x.factor ?? 1, path + ".norm"); }
        else if (inputs.climate < "3" && norm.factor !== 1) wrong(path + ".norm.factor", "у цьому районі кліматичного коефіцієнта немає");
        if (!(norm.factor >= 1)) wrong(path + ".norm.factor", "має бути не менше 1");
        for (const s of ["tot", "hot"]) number(norm[s], norm.base[s] * norm.factor, `${path}.norm.${s}`);
        if (per) flow(per, { tot: norm.tot, hot: norm.hot, cold: norm.tot - norm.hot }, path + ".per");
      } else if (e.kind !== "fixtures" && e.kind !== "pool") wrong(path + ".norm", "немає обов'язкового поля");
      if (e.kind === "fixtures") {
        number(e.people, sum(Object.values(x.counts)), path + ".people"); number(e.n?.tot ?? null, e.people, path + ".n");
        if (e.events.length !== 1 || e.Q) wrong(path + ".events", "не відповідає приладам");
        const { rate } = e.events[0]; number(rate.tot, rate.hot + rate.cold, path + ".rate");
      } else if (e.kind === "consumer" || e.kind === "custom") {
        if (!per) wrong(path + ".per", "немає обов'язкового поля");
        const { food } = x, own = food ? { people: Math.round(2.2 * food.seats * food.m * food.hours * food.psi), start: x.start, hours: food.hours } : { people: x.qty, start: x.start, hours: x.hours }, table = food ? food.hours : e.table ?? null;
        const shifts = (x.shifts.length ? x.shifts : [own]).map((s) => ({ ...s, T: s.hours ?? table })), ready = shifts.filter((s) => s.T > 0);
        if (shifts.some((s) => !(s.people > 0))) wrong(`${where}.inputs.items.${e.id}`, "бракує кількості споживачів");
        number(e.people, sum(shifts, (s) => s.people), path + ".people"); flow(e.Q, each((s) => per[s] * e.people / 1000), path + ".Q"); truth(e.noT, ready.length < shifts.length, path + ".noT"); truth(e.basis, basisOf(x), path + ".basis");
        if (!modern && e.n && Object.values(e.n).includes(null)) wrong(path + ".n", "має бути число");
        flow(e.n, (modern ? Object.values(x.n).some((y) => y !== null) : x.basis === "N") ? { tot: x.n.tot, hot: x.n.hot ?? x.n.tot, cold: x.n.cold ?? x.n.tot } : null, path + ".n"); truth(e.events.length, ready.length, path + ".events");
        if (e.kind === "consumer") { truth(e.changedT, e.table !== null && shifts.some((s) => s.T !== e.table), path + ".changedT"); truth(e.assumedT, e.house !== null && (x.shifts.length ? x.shifts : [own]).every((s) => s.hours === null), path + ".assumedT"); }
        ready.forEach((s, i) => { const y = e.events[i], p = `${path}.events[${i}]`; number(y.people, s.people, p); number(y.T, s.T, p); number(y.start, minutes(s.start), p); number(y.length, s.T * HOUR, p); flow(y.rate, each((k) => per[k] * s.people / 1000 / s.T), p + ".rate"); });
      } else if (e.kind === "showers") {
        number(e.n, x.installed, path + ".n"); truth(e.cycles.length, x.cycles.length, path + ".cycles"); truth(e.events.length, x.cycles.length, path + ".events"); truth(e.noT, x.cycles.some((c) => c.minutes === null), path + ".noT");
        x.cycles.forEach((c, i) => {
          const y = e.cycles[i], p = `${path}.cycles[${i}]`, T = c.minutes === null ? null : c.minutes / 60, V = each((s) => per[s] * c.used / 1000), by = (f) => T === null ? null : each(f), together = c.together ?? c.used;
          number(y.used, c.used, p); number(y.together, together, p); number(y.minutes, c.minutes, p); truth(y.start, c.start, p); number(y.T, T, p); flow(y.V, V, p + ".V"); flow(y.hourly, by((s) => V[s] * Math.min(1, 1 / T)), p + ".hourly"); flow(y.rate, by((s) => V[s] / T), p + ".rate");
          flow(y.mean, by((s) => V[s] / T / 3.6), p + ".mean"); flow(y.ls, each((s) => x.q0[s] === null ? null : x.q0[s] * together), p + ".ls"); number(e.events[i].start, minutes(c.start), p); number(e.events[i].length, T === null ? HOUR : c.minutes, p);
        });
        flow(e.Q, each((s) => sum(e.cycles, (c) => c.V[s])), path + ".Q"); truth(e.byBook, x.q0.tot === 0.2 && x.q0.hot === 0.14 && x.q0.cold === 0.14, path + ".byBook");
      } else {
        const water = e.kind === "watering", one = water ? norm.tot * x.area / 1000 : x.volume * x.percent / 100, times = water ? x.times : 1, length = water ? x.minutes : x.hours === null ? null : x.hours * HOUR, T = length === null ? null : length / 60;
        const ls = x.ls ?? (T === null ? null : one / T / 3.6), starts = water ? x.starts : [x.start].filter(Boolean), given = T !== null && starts.length === times ? starts.map(minutes) : [null];
        number(e.one, one, path + ".one"); number(e.times, times, path + ".times"); number(e.T, T, path + ".T"); flow(e.Q, { tot: one * times, hot: 0, cold: one * times }, path + ".Q"); flow(e.rate, T === null ? null : { tot: one / T, hot: 0, cold: one / T }, path + ".rate"); flow(e.ls, { tot: ls, hot: 0, cold: ls }, path + ".ls");
        truth(e.daily, x.daily, path + ".daily"); truth(e.peak, x.peak, path + ".peak"); truth(e.noT, T === null, path + ".noT"); truth(e.ownLs, x.ls !== null, path + ".ownLs"); truth(e.events.length, given.length, path + ".events");
        given.forEach((start, i) => { number(e.events[i].start, start, path + ".events"); number(e.events[i].length, length ?? HOUR, path + ".events"); });
        if (!water) { if (!e.fill) wrong(path + ".fill", "немає обов'язкового поля"); number(e.fill.volume, x.volume, path + ".fill"); number(e.fill.hours, x.fillHours, path + ".fill"); number(e.fill.rate, x.fillHours ? x.volume / x.fillHours : null, path + ".fill"); }
      }
    });

    // Комірка: число є сумою названих частин, а стан відповідає тому, чого бракує. Група поза таблицею має ті самі числа, що й у проміжках доби.
    const outside = (x) => x === "low" || x === "high", unread = b.spans.flatMap((x) => x.groups.flatMap((g) => STREAMS.flatMap((s) => ["ls", "m3h"].map((unit) => ({ name: g.names.join(", "), s, unit, reason: g[unit][s].reason, edge: g[unit][s].edge ?? null, specific: g.specific[s], count: (g.devices ?? g.count)[s] })))));
    // Мінімальна буває справжнім нулем, хоч іншу частину доби й не визначено; решта нуль замість невідомого не показує.
    const cell = (c, path) => {
      if (c.value === null ? c.parts.length || !c.missing.length : !path.includes(".minimum") && c.parts.length === 0 && c.missing.length) wrong(path, "невизначене число має бути порожнім");
      if (c.value !== null) number(c.value, sum(c.parts, (x) => x.value), path);
      if ((["ok", "assumed"].includes(c.state)) !== !c.missing.length || (c.state === "partial") !== (c.missing.length > 0 && c.value !== null)) wrong(path + ".state", "стан не відповідає числу");
      for (const m of c.missing) if (m.unit !== undefined && !unread.some((x) => path.endsWith("." + x.s) && ["name", "unit", "reason", "edge", "specific", "count"].every((key) => x[key] === m[key]))) wrong(path + ".missing", "не відповідає групам споживачів");
    };
    const cells = (x, path) => { for (const s of STREAMS) cell(x[s], `${path}.${s}`); }, known = (c) => c.value ?? 0;

    // Добовий баланс: групи, Kd і суми.
    const { daily, spans, heat, baths } = b, metered = consumers.filter((e) => e.kind !== "fixtures"), flows = steady.filter((e) => e.peak);
    const groups = new Map(metered.map((e) => [e.pool, metered.filter((x) => x.pool === e.pool)]));
    if (showers.length) groups.set("showers", showers);
    for (const kind of ["watering", "pool"]) { const all = steady.filter((e) => e.kind === kind && e.daily); if (all.length) groups.set(kind, all); }
    if (canonicalJson(daily.parts.map((x) => x.key).sort()) !== canonicalJson([...groups.keys()].sort())) wrong(at + ".daily.parts", "групи не відповідають записам");
    for (const x of daily.parts) {
      const path = `${at}.daily.parts.${x.key}`, all = groups.get(x.key), ready = all.filter((e) => !e.noT), plain = ["watering", "pool", ...(modern ? ["showers"] : [])].includes(x.key), devicesOf = (e, s) => x.basis === "N" ? e.n?.[s] ?? null : null;
      flow(x.Q, each((s) => sum(all, (e) => e.Q[s])), path + ".Q");
      for (const s of STREAMS) {
        const m = x.max[s], p = `${path}.max.${s}`;
        number(m.Q, sum(plain ? all : ready, (e) => e.Q[s]), p + ".Q");
        if (m.hour !== undefined) { const used = ready.filter((e) => e.Q[s] > 0); number(m.count, sum(used, (e) => devicesOf(e, s) ?? e.people), p + ".count"); if (modern || x.basis === "U") number(m.hour, sum(used, (e) => devicesOf(e, s) !== null ? e.Q[s] / together(e.events) : sum(e.events, (y) => y.rate[s])), p + ".hour"); number(m.specific, m.hour * 1000 / m.count, p + ".specific"); }
        else if (m.count !== undefined) { if (plain) wrong(p + ".count", "до цих витрат Kd не застосовується"); number(m.count, sum(ready, (e) => e.n), p + ".count"); number(m.specific, m.Q * 1000 / sum(ready, (e) => sum(e.cycles, (c) => c.used * c.T)), p + ".specific"); }
        if (m.kd !== null) number(m.value, m.Q * m.kd, p); else if (plain) number(m.value, m.Q, p); else if (m.value !== null && (m.value !== 0 || m.Q !== 0)) wrong(p, "немає коефіцієнта Kd");
        if (m.kd === null && m.Q > 0 && !plain && !m.missing.length) wrong(p, "не названо, чому немає Kd");
      }
    }
    truth(daily.several, daily.parts.length > 1, at + ".daily.several"); cells(daily.average, at + ".daily.average"); cells(daily.maximum, at + ".daily.maximum");
    for (const s of STREAMS) {
      number(known(daily.average[s]), sum(daily.parts, (x) => x.Q[s]), `${at}.daily.average.${s}`); number(known(daily.maximum[s]), sum(daily.parts, (x) => x.max[s].value ?? 0), `${at}.daily.maximum.${s}`);
      if (!daily.maximum[s].missing.length && daily.parts.some((x) => x.max[s].missing.length)) wrong(`${at}.daily.maximum.${s}.missing`, "неповний результат подано як повний");
    }
    if (consumers.length > metered.length && !daily.average.tot.missing.length) wrong(at + ".daily.average.tot.missing", "неповний результат подано як повний");

    // Позначки «оцінка» біля числа: крайній стовпець А.5 і середня витрата замість табличної.
    const EDGE_FLAGS = [["edge-low", (y) => y.limit === 4], ["edge-high", (y) => y.limit === 80], ["floor", (y) => y.floor === true]], marks = (c, all, path) => { for (const [flag, on] of EDGE_FLAGS) if (c.flags.includes(flag) !== all.some((y) => y.value > 0 && on(y))) wrong(path, "позначка не відповідає числам таблиці"); };

    // Проміжки доби: хто працює, питома витрата, частини секундної.
    const working = consumers.filter((e) => !e.noT), events = [...working, ...showers, ...flows].flatMap((e) => e.events).filter((e) => e.start !== null && e.length < DAY);
    const cuts = [...events.flatMap((e) => [wrap(e.start), wrap(e.start + e.length)])].sort((x, y) => x - y).filter((x, i, all) => !i || x - all[i - 1] > 1e-6);
    truth(b.scheduled, cuts.length > 0, at + ".scheduled"); truth(spans.length, cuts.length || 1, at + ".spans");
    const wetAt = (t) => showers.flatMap((e) => e.cycles.filter((c, i) => active(e.events[i], t)));
    spans.forEach((x, i) => {
      const path = `${at}.spans[${i}]`, mid = (x.from + x.to) / 2, wet = wetAt(mid), on = flows.filter((e) => e.events.some((y) => active(y, mid)));
      number(x.from, cuts[i] ?? 0, path + ".from"); number(x.to, i + 1 < spans.length ? cuts[i + 1] : (cuts[0] ?? 0) + DAY, path + ".to");
      const members = new Map();
      for (const e of working) { const live = e.events.filter((y) => active(y, mid)); if (live.length) members.set(e.pool, [...members.get(e.pool) ?? [], { e, people: sum(live, (y) => y.people), rate: each((s) => sum(live, (y) => y.rate[s])) }]); }
      if (canonicalJson(x.groups.map((g) => g.key).sort()) !== canonicalJson([...members.keys()].sort())) wrong(path + ".groups", "групи не відповідають графіку");
      for (const g of x.groups) for (const s of STREAMS) {
        const all = members.get(g.key).filter((m) => m.rate[s] > 0), p = `${path}.groups.${g.key}.${s}`, ls = g.ls[s], hour = g.m3h[s], min = g.min[s];
        number(g.q[s], sum(all, (m) => m.rate[s]), p); const devices = (m) => m.e.n?.[s] ?? m.people;
        number(g.count[s], sum(all, (m) => g.basis === "N" ? devices(m) : m.people), p + ".count"); if (modern) number(g.devices[s], sum(all, devices), p + ".devices"); number(g.specific[s], g.count[s] > 0 ? g.q[s] * 1000 / g.count[s] : null, p + ".specific");
        for (const y of [ls, hour]) if ((y.value === null) !== (y.reason !== null)) wrong(p, "не названо, чому витрату не визначено");
        // Крайній стовпець і середня витрата замість меншої табличної: позначки мають відповідати числам.
        if (modern) for (const [y, least] of [[ls, g.q[s] / 3.6], [hour, g.q[s]]]) {
          truth(y.limit ?? null, g.house || !(g.q[s] > 0) ? null : g.specific[s] < 4 * (1 - 1e-9) ? 4 : g.specific[s] > 80 * (1 + 1e-9) ? 80 : null, p + ".limit");
          if (outside(y.reason) || y.reason === "below") wrong(p, "у цій методиці такої причини немає");
          if (y.floor) { number(y.value, least, p); if (!(y.table < least)) wrong(p + ".table", "число таблиці не менше за середню витрату"); } else if (y.table !== undefined || y.floor !== undefined) wrong(p + ".table", "зайве поле");
        } else if (ls.limit !== undefined || hour.limit !== undefined || ls.floor !== undefined || hour.floor !== undefined) wrong(p, "у цій методиці такого поля немає");
        if (hour.value !== null && hour.value < g.q[s] * (1 - 1e-8) || ls.value !== null && ls.value < g.q[s] / 3.6 * (1 - 1e-8)) wrong(p, "максимальна витрата менша за середню");
        if (hour.value === null) number(min.value, null, p + ".min"); else if (g.q[s] > 0) { number(min.kmax ?? null, hour.value / g.q[s], p + ".kmax"); number(min.value, g.q[s] * (min.kmin ?? NaN), p + ".min"); } else number(min.value, 0, p + ".min");
      }
      for (const name of ["second", "average", "intensity", "minimum"]) { cells(x[name], `${path}.${name}`); for (const s of STREAMS) if (x[name][s].span?.from !== x.from || x[name][s].span.to !== x.to) wrong(`${path}.${name}.${s}.span`, "час не відповідає проміжку"); }
      if (x.groups.some((g) => (g.house === null) !== (g.method === "А.5"))) wrong(path + ".groups.method", "таблиця не відповідає групі");
      const spray = (all) => canonicalJson(all.map((c) => `${c.together}/${c.used}`).sort());
      if (spray(x.showers) !== spray(wet) || x.flows.length !== on.length) wrong(path + ".showers", "перелік не відповідає графіку");
      for (const s of STREAMS) {
        const q = sum(x.groups, (g) => g.q[s]), unknown = x.groups.some((g) => g.ls[s].value === null) || wet.some((c) => c.ls[s] === null) || on.some((e) => e.ls[s] === null);
        number(known(x.second[s]), sum(x.groups, (g) => g.ls[s].value ?? 0) + sum(wet, (c) => c.ls[s] ?? 0) + sum(on, (e) => e.ls[s] ?? 0), `${path}.second.${s}`); number(known(x.average[s]), q, `${path}.average.${s}`);
        number(known(x.intensity[s]), q + sum(wet, (c) => c.rate?.[s] ?? 0) + sum(on, (e) => e.rate?.[s] ?? 0), `${path}.intensity.${s}`); number(known(x.minimum[s]), sum(lowest(x), (g) => g.min[s].value ?? 0), `${path}.minimum.${s}`);
        if (unknown && !x.second[s].missing.length) wrong(`${path}.second.${s}.missing`, "неповний результат подано як повний");
        if (modern) marks(x.second[s], x.groups.map((g) => g.ls[s]), `${path}.second.${s}.flags`);
      }
    });

    // Найбільше за добу. Для об'єму за рухому годину перебираються 60 хвилин, що починаються або закінчуються разом із подією.
    const pieces = (from) => spans.flatMap((x) => [-DAY, 0, DAY].map((k) => [x, Math.min(from + HOUR, x.to + k) - Math.max(from, x.from + k)])).filter(([, length]) => length > 1e-9);
    const bathsIn = (s, from) => sum(showers.filter((e) => !e.noT), (e) => e.cycles.reduce((total, c, i) => total + c.V[s] * overlap(e.events[i], from) / e.events[i].length, 0));
    const flowsIn = (s, from) => sum(flows.filter((e) => e.rate), (e) => e.rate[s] * sum(e.events, (y) => overlap(y, from)) / HOUR), windows = cuts.length ? [...cuts, ...cuts.map((x) => wrap(x - HOUR))].sort((x, y) => x - y).filter((x, i, all) => !i || x - all[i - 1] > 1e-6) : [0];
    const besides = (s, from) => bathsIn(s, from) + flowsIn(s, from), volumeIn = (s, from) => (cuts.length ? sum(pieces(from), ([x, length]) => length / HOUR * sum(x.groups, (g) => g.q[s])) : sum(spans[0].groups, (g) => g.q[s])) + besides(s, from);
    // Максимальна годинна за таблицями діє лише для години з незмінним складом споживачів; за часткою години табличне число не ділиться.
    const crewOf = (x) => x.groups.map((g) => [g.key, g.method, ...STREAMS.flatMap((s) => [g.count[s], ...(modern ? [g.devices[s]] : []), Number(g.q[s].toPrecision(9))])].join(":")).join("|");
    const crewIn = (from) => { const all = cuts.length ? pieces(from).map(([x]) => x) : [spans[0]]; return all.every((x) => crewOf(x) === crewOf(all[0])) ? all[0] : null; };
    const hourIn = (s, from) => { const x = crewIn(from); return x && sum(x.groups, (g) => g.m3h[s].value ?? 0) + besides(s, from); };
    // Довідкова оцінка для години зі зміною складу: повні табличні максимуми всіх груп, які в ній працюють.
    const mixed = cuts.length ? windows.flatMap((from, i) => { const to = i + 1 < windows.length ? windows[i + 1] : windows[0] + DAY, mid = wrap((from + to) / 2); return crewIn(mid) ? [] : [{ ends: [from, wrap(to)], spans: pieces(mid).map(([x]) => x) }]; }) : [];
    const upperOf = (s) => Math.max(0, ...mixed.map((w) => { const top = new Map(); for (const x of w.spans) for (const g of x.groups) top.set(g.key, Math.max(top.get(g.key) ?? 0, g.m3h[s].value ?? 0)); return sum([...top.values()]) + Math.max(...w.ends.map((from) => besides(s, from))); }));
    for (const [name, x] of [["peak.second", b.peak.second], ["peak.hour", b.peak.hour], ["average", b.average], ["intensity", b.intensity], ["volume", b.volume], ["minimum", b.minimum]]) cells(x, `${at}.${name}`);
    for (const s of STREAMS) {
      const top = (name) => Math.max(...spans.map((x) => known(x[name][s])));
      number(known(b.peak.second[s]), top("second"), `${at}.peak.second.${s}`); number(known(b.average[s]), top("average"), `${at}.average.${s}`); number(known(b.intensity[s]), top("intensity"), `${at}.intensity.${s}`);
      const hour = b.peak.hour[s], best = Math.max(0, ...windows.map((from) => hourIn(s, from) ?? 0)), upper = upperOf(s), open = hour.missing.filter((m) => m.reason === "mixed");
      number(known(hour), best, `${at}.peak.hour.${s}`); number(known(b.volume[s]), Math.max(...windows.map((from) => volumeIn(s, from))), `${at}.volume.${s}`);
      if (open.length !== (upper > best * (1 + 1e-9) + 1e-9 ? 1 : 0)) wrong(`${at}.peak.hour.${s}.missing`, "неповний результат подано як повний або навпаки");
      for (const m of open) { number(m.upper ?? null, upper, `${at}.peak.hour.${s}.missing`); if (!cuts.some((x) => Math.abs(x - m.at) < 1e-6)) wrong(`${at}.peak.hour.${s}.missing`, "такої зміни складу немає"); }
      if (spans.some((x) => x.second[s].missing.length) && !b.peak.second[s].missing.length || spans.some((x) => x.groups.some((g) => g.m3h[s].value === null)) && !b.peak.hour[s].missing.length) wrong(`${at}.peak.${s}.missing`, "неповний результат подано як повний");
      if (modern) { const own = spans.find((x) => x.from === b.peak.second[s].span?.from), crew = hour.span && crewIn(hour.span.from); if (own) marks(b.peak.second[s], own.groups.map((g) => g.ls[s]), `${at}.peak.second.${s}.flags`); if (crew && hour.value !== null) marks(hour, crew.groups.map((g) => g.m3h[s]), `${at}.peak.hour.${s}.flags`); }
      // Час, указаний біля числа, має бути саме тим часом, коли воно виникає.
      for (const [name, x, all] of [["peak.second", b.peak.second[s], "second"], ["average", b.average[s], "average"], ["intensity", b.intensity[s], "intensity"], ["minimum", b.minimum[s], "minimum"]]) if (x.span) { const own = spans.find((y) => y.from === x.span.from && y.to === x.span.to); if (!own) wrong(`${at}.${name}.${s}.span`, "такого проміжку немає"); number(known(own[all][s]), known(x), `${at}.${name}.${s}.span`); }
      for (const [name, x, during] of [["peak.hour", b.peak.hour[s], hourIn], ["volume", b.volume[s], volumeIn]]) if (x.span || x.value !== null) { number(x.span?.to ?? null, (x.span?.from ?? 0) + (cuts.length ? HOUR : DAY), `${at}.${name}.${s}.span`); number(known(x), during(s, x.span.from), `${at}.${name}.${s}.span`); }
      const live = spans.filter((x) => lowest(x).length).map((x) => x.minimum[s]).filter((x) => x.value !== null), full = live.filter((x) => !x.missing.length), least = full.length ? full : live;
      number(b.minimum[s].value, least.length ? Math.min(...least.map((x) => x.value)) : null, `${at}.minimum.${s}`);
    }
    truth(b.idle, working.length > 0 && spans.some((x) => !x.groups.length), at + ".idle"); truth(b.tanks, sum(showers, (e) => e.n) + sum(consumers, (e) => { const x = users.get(e.id); return x.kind === "consumer" && x.code === 54 ? x.n.tot ?? (x.shifts.length ? Math.max(...x.shifts.map((s) => s.people)) : x.qty) : 0; }) >= 10, at + ".tanks"); truth(baths !== null, showers.length > 0, at + ".baths");
    if (baths) {
      truth(baths.complete, showers.every((e) => !e.noT), at + ".baths.complete"); cells(baths.hour, at + ".baths.hour");
      for (const s of STREAMS) { number(baths.hour[s].span?.to ?? null, (baths.hour[s].span?.from ?? 0) + (cuts.length ? HOUR : DAY), `${at}.baths.hour.${s}.span`); number(bathsIn(s, baths.hour[s].span?.from ?? 0), known(baths.hour[s]), `${at}.baths.hour.${s}.span`); number(known(baths.hour[s]), Math.max(...windows.map((from) => bathsIn(s, from))), `${at}.baths.hour.${s}`); number(baths.rate[s], Math.max(0, ...spans.map((x) => sum(wetAt((x.from + x.to) / 2), (c) => c.rate?.[s] ?? 0))), `${at}.baths.rate.${s}`); }
    }

    // Тепло: формули (5)–(7).
    const { heat: h } = inputs, path = at + ".heat", standard = { winter: 5, summer: 15, hot: 55, percent: 10, lossK: 11, lossS: 7, lengthK: 0, lengthS: 0 }, set = Object.fromEntries(Object.keys(standard).map((k) => [k, h[k] ?? standard[k]]));
    const absent = ["winter", "summer"].filter((k) => !seasons.includes(k)), byPercent = h.loss === "percent", fine = seasons.every((k) => set[k] >= 0 && set[k] < set.hot) && set.hot <= 100 && (byPercent ? set.percent >= 0 && set.percent <= 20 : [set.lossK, set.lossS, set.lengthK, set.lengthS].every((x) => x >= 0));
    if (modern) { number(heat.hot, set.hot, path + ".hot"); number(heat.percent, set.percent, path + ".percent"); truth(heat.mode, h.loss, path + ".mode"); }
    truth(heat.valid, fine, path + ".valid");
    for (const k of seasons) number(heat.t[k], set[k], `${path}.t.${k}`);
    // Методика без неопалювального періоду: його полів у записі немає, навіть порожніх чисел.
    for (const k of absent) for (const [name, x] of [["inputs.heat", h], ["balance.heat.t", heat.t], ...(fine ? [["bare", heat.average.bare], ["full", heat.average.full], ["bare", heat.hour.bare], ["full", heat.hour.full], ...(heat.showers ? [["showers", heat.showers.byVolume], ["showers", heat.showers.byRate]] : [])] : [])]) if (x[k] !== null) wrong(`${where}.${name}.${k}`, "у цій методиці температура холодної води одна");
    for (const k of absent) for (const id of ["heatT", "heatHr"]) if (r[`${id}_${k}`] !== null) wrong(`${where}.results.${id}_${k}`, "у цій методиці температура холодної води одна");
    for (const k of ["lossK", "lossS", "lengthK", "lengthS"]) number(heat.loss[k], set[k], `${path}.loss.${k}`);
    if (fine) {
      const watts = byPercent ? 0 : set.lossK * set.lengthK + set.lossS * set.lengthS, power = (q, k) => q === null ? null : 1.16 * q * (set.hot - set[k]), full = (kw) => kw === null ? null : byPercent ? kw * (1 + set.percent / 100) : kw + watts / 1000;
      number(heat.watts, watts, path + ".watts"); number(heat.kw, watts / 1000, path + ".kw"); truth(heat.withLoss, byPercent ? set.percent > 0 : watts > 0, path + ".withLoss"); truth(heat.showers !== null, baths !== null, path + ".showers");
      for (const [name, x] of [["average", b.average.hot], ["hour", b.peak.hour.hot]]) { number(heat[name].q, x.value, `${path}.${name}.q`); truth(canonicalJson(heat[name].missing), canonicalJson(x.missing), `${path}.${name}.missing`); for (const k of seasons) { const kw = power(x.value, k); number(heat[name].bare[k], kw, `${path}.${name}.bare.${k}`); number(heat[name].full[k], full(kw), `${path}.${name}.full.${k}`); } }
      if (baths) { number(heat.showers.volume, baths.hour.hot.value, path + ".showers.volume"); number(heat.showers.rate, baths.complete ? baths.rate.hot : null, path + ".showers.rate"); for (const k of seasons) { number(heat.showers.byVolume[k], power(heat.showers.volume, k), path + ".showers.byVolume"); number(heat.showers.byRate[k], power(heat.showers.rate, k), path + ".showers.byRate"); } }
    }

    if (modern) checkWaterRows(item, where, { number, flow, truth, each, sum, set, byPercent, fine });

    // Головні числа, показані тексти й стан.
    const cellsOf = { QT: daily.average, Qmax: daily.maximum, qhr: b.peak.hour, q: b.peak.second, qT: b.average, qmin: b.minimum }, digits = { QT: 3, Qmax: 3, qhr: modern ? 3 : 2, q: modern ? 3 : 2, qT: 3, qmin: 4 };
    const texts = (value, all, digit, place) => {
      const got = (value ?? "").split(" / ");
      if (got.length !== all.length) wrong(place, "текст не відповідає збереженим числам");
      all.forEach(([x, lost], i) => { if (x === null ? got[i] !== UNKNOWN : got[i].includes("частково") !== lost) wrong(place, "текст не відповідає збереженим числам"); if (x !== null) checkNumbers(got[i], [shown(x, 0, 0.5 * 10 ** -digit)], place); });
    };
    for (const [id, x] of Object.entries(cellsOf)) {
      for (const s of STREAMS) number(r[`${id}_${s}`], x[s].value, `${where}.results.${id}_${s}`);
      texts(display[id], STREAMS.map((s) => [x[s].value, x[s].missing.length > 0]), digits[id], `${where}.display.${id}`);
    }
    for (const [id, name] of [["heatT", "average"], ["heatHr", "hour"]]) for (const k of seasons) number(r[`${id}_${k}`], fine ? heat[name].full[k] : null, `${where}.results.${id}_${k}`);
    if (fine) texts(display.heat, [[r.heatT_winter, false], [r.heatHr_winter, false]], 3, where + ".display.heat"); else checkText(display.heat, UNKNOWN, where + ".display.heat");
    // Рядки перегляду: записи названо всі, числа ті самі, що в display.
    const shownRows = new Set(rows.map(([, value]) => value));
    if ([...Object.keys(cellsOf), "heat"].some((id) => !shownRows.has(display[id])) || everyone.some((e, i) => !rows.some(([name]) => name === `${i + 1}. ${e.name}`))) wrong(where + ".rows", "рядки не відповідають збереженим даним");
    if (modern) {
      const text = (name) => rows.find(([x]) => x === name)?.[1], hot = text("Температура гарячої води, °С"), drain = text("Оцінка стоків, л/с");
      if ((drain !== undefined) !== (b.drain !== null)) wrong(where + ".rows", "рядки не відповідають збереженим даним");
      if (b.drain) { if (b.drain.ls === null) { if (!drain.startsWith(UNKNOWN)) wrong(where + ".rows", "рядки не відповідають збереженим даним"); } else checkNumbers(drain.split(". ")[0], [shown(b.drain.ls, 0, 0.0005)], where + ".rows"); }
      checkNumbers(hot ?? "", [shown(set.hot, 0, 0.005)], where + ".rows");
    }

    // Застереження: про все, чого бракує, має бути сказано, а зайвого «неповно» бути не може.
    const lost = Object.values(cellsOf).slice(0, 4).flatMap((x) => STREAMS.flatMap((s) => x[s].missing)), reasons = new Set(lost.map((x) => x.reason)), ids = new Set(checks.map((x) => x.id.replace(/-\d+$/, "")));
    unique(checks.map((x) => x.id), where + ".checks");
    if ([...reasons].some((x) => !outside(x) && x !== "mixed") !== ids.has("missing") || reasons.has("mixed") !== ids.has("mixed") || !fine !== ids.has("heat")) wrong(where + ".checks", "застереження не відповідають збереженим числам");
    if (modern) {
      const read = spans.flatMap((x) => x.groups.flatMap((g) => STREAMS.flatMap((s) => [["ls", g.q[s] / 3.6], ["m3h", g.q[s]]].map(([unit, least]) => ({ g, s, y: g[unit][s], least })))));
      for (const [id, on, extra] of [["edgeLow", (x) => x.y.limit === 4, [4, 5]], ["edgeHigh", (x) => x.y.limit === 80, [80, 5]], ["floor", (x) => x.y.floor === true, []]]) {
        const all = read.filter(on), own = checks.filter((x) => x.id === id), path = `${where}.checks.${id}`;
        if (own.length !== (all.length ? 1 : 0) || own.some((x) => all.some((y) => !x.detail.includes(y.g.names.join(", "))))) wrong(path, "застереження не відповідають збереженим числам");
        // Числа застереження мають бути серед збережених для названих груп. Назви прибираємо: у них бувають власні числа.
        const names = [...new Set(all.map((x) => x.g.names.join(", ")))].sort((x, y) => y.length - x.length), allowed = [...extra, ...all.flatMap((x) => [x.g.specific[x.s], x.y.value ?? 0, x.y.table ?? 0])];
        for (const x of own) if (numbersIn(names.reduce((text, name) => text.replaceAll(name, ""), x.detail)).some((v) => !allowed.some((y) => Math.abs(v - y) <= 0.0051))) wrong(path, "числа застереження не відповідають збереженим");
      }
      if (ids.has("low") || ids.has("high") || (fine && consumers.length + showers.length > 0 && set.hot !== 55) !== ids.has("hot") || (showers.length > 0) !== ids.has("showerDay")) wrong(where + ".checks", "застереження не відповідають збереженим числам");
    }
    for (const id of ["low", "high"]) {
      const path = `${where}.checks.${id}`, own = checks.filter((x) => x.id.replace(/-\d+$/, "") === id), groups = new Set(lost.filter((x) => x.reason === id).map((x) => x.name));
      if (own.length !== groups.size || own.some((x) => ![...groups].some((name) => x.detail.startsWith(name + ": ")))) wrong(path, "застереження не відповідають збереженим числам");
      // Питомі витрати й довідкові числа застереження мають бути серед збережених для цієї групи.
      for (const x of own) { const name = [...groups].find((y) => x.detail.startsWith(y + ": ")), all = unread.filter((y) => y.name === name), allowed = [4, 80, 5, ...all.flatMap((y) => [y.specific ?? 0, y.edge ?? 0])]; if (numbersIn(x.detail.slice(name.length)).some((v) => !allowed.some((y) => Math.abs(v - y) <= 0.0051))) wrong(path, "числа застереження не відповідають збереженим"); }
    }
    for (const x of checks) if (x.id === "mixed") { const allowed = [5, 9, 60, ...STREAMS.flatMap((s) => { const c = b.peak.hour[s], m = c.missing.find((y) => y.reason === "mixed"); return m ? [c.value ?? 0, m.upper, Math.floor(m.at / HOUR), Math.round(m.at) % HOUR] : []; })]; if (numbersIn(x.detail).some((v) => !allowed.some((y) => Math.abs(Math.abs(v) - y) <= 0.0051))) wrong(`${where}.checks.mixed`, "числа застереження не відповідають збереженим"); }
    for (const x of checks) if (x.cls === "ok" || ["low", "high", "missing", "mixed", "heat"].includes(x.id.replace(/-\d+$/, "")) !== (x.cls === "bad")) wrong(`${where}.checks.${x.id}`, "рівень застереження не відповідає його змісту");
    const rough = Object.values(cellsOf).slice(0, 4).some((x) => STREAMS.some((s) => x[s].flags.some((f) => EDGE_FLAGS.some(([flag]) => flag === f))));
    const verdict = !lost.length ? modern && rough ? "Витрати визначено для всіх введених груп, частину оцінено за крайнім стовпцем таблиці А.5" : "Витрати визначено для всіх введених груп у межах реалізованих методик" : b.peak.hour.tot.value === null && b.peak.second.tot.value === null ? "Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць" : "Результат частковий. Не всі введені групи мають визначені максимальні витрати";
    if (!item.status.startsWith(verdict + ". ") || lost.some((x) => !item.status.includes(x.name))) wrong(where + ".status", "висновок не відповідає збереженим числам");
    if (state !== (checks.some((x) => x.cls === "bad") ? "partial" : checks.some((x) => x.cls === "warn") ? "caution" : "passed")) wrong(where + ".state", "стан не відповідає застереженням");
  }
  // Рядки зведеної таблиці: кожен запис окремо. Разом із ними сума рядків і оцінка стоків.
  function checkWaterRows({ inputs, balance: b }, where, { number, flow, truth, each, sum, set, byPercent, fine }) {
    const at = where + ".balance", list = [...b.entries.consumers, ...b.entries.showers, ...b.entries.steady], FLOWS = ["QT", "Qmax", "qT", "qhr", "q", "qmin"], none = each(() => null);
    const warm = (q) => !fine || q === null ? null : 1.16 * q * (set.hot - set.winter) * (byPercent ? 1 + set.percent / 100 : 1), top = (events, f) => Math.max(0, ...(events.some((e) => e.start !== null) ? events.map((e) => e.start ?? 0) : [0]).map((t) => sum(events.filter((e) => e.start === null || (((t - e.start) % DAY) + DAY) % DAY < e.length - 1e-9), f)));
    if (canonicalJson(b.rows.map((x) => x.id)) !== canonicalJson(list.map((x) => x.id))) wrong(at + ".rows", "перелік не відповідає записам");
    b.rows.forEach((x, i) => {
      const e = list[i], path = `${at}.rows.${x.id}`, metered = ["consumer", "custom", "fixtures"].includes(e.kind), people = metered && e.kind !== "fixtures", steady = ["watering", "pool"].includes(e.kind);
      truth(x.name, e.name, path + ".name"); truth(x.kind, e.kind, path + ".kind"); truth(x.read !== null, metered, path + ".read");
      const lost = (cell, s) => x.lost.some((m) => m.cell === cell && m.stream === s);
      for (const m of x.lost) if (m.reason === "low" || m.reason === "high" || m.reason === "below") wrong(path + ".lost", "у цій методиці такої причини немає");
      // Порожня величина має причину; без причини вона порожня лише там, де до запису не застосовується.
      const apply = { QT: !steady || e.daily, Qmax: !steady || e.daily, qT: metered, qhr: !steady || e.peak, q: !steady || e.peak, qmin: metered && e.pool !== NETS };
      for (const k of FLOWS) for (const s of STREAMS) { if (!apply[k]) { number(x[k][s], null, `${path}.${k}.${s}`); if (lost(k, s)) wrong(`${path}.lost`, "зайва причина"); } else if (x[k][s] === null && !lost(k, s)) wrong(`${path}.${k}.${s}`, "не названо, чому величину не визначено"); }
      if (apply.QT) flow(x.QT, e.Q ?? none, path + ".QT");
      if (people) for (const s of STREAMS) { if (x.kd[s] !== null) number(x.Qmax[s], e.Q[s] * x.kd[s], `${path}.Qmax.${s}`); else if (e.Q[s] > 0) number(x.Qmax[s], null, `${path}.Qmax.${s}`); else number(x.Qmax[s], 0, `${path}.Qmax.${s}`); }
      else { flow(x.kd, none, path + ".kd"); if (apply.Qmax) flow(x.Qmax, e.Q ?? none, path + ".Qmax"); }
      if (metered) for (const s of STREAMS) {
        const { read } = x, n = e.n?.[s] ?? null;
        truth(read.basis, e.basis, path + ".read.basis");
        if (!e.noT) number(x.qT[s], top(e.events, (y) => y.rate[s]), `${path}.qT.${s}`);
        if (x.qhr[s] !== null && x.qhr[s] < x.qT[s] * (1 - 1e-8) && !lost("qhr", s) || x.q[s] !== null && x.q[s] < x.qT[s] / 3.6 * (1 - 1e-8) && !lost("q", s)) wrong(`${path}.${s}`, "максимальна витрата менша за середню");
        // Кількість приладів від перетину змін не змінюється; без N діє кількість споживачів.
        if (read.count[s] !== null) { if (n !== null) number(read.devices[s], n, path + ".read.devices"); if (read.basis === "N") number(read.count[s], read.devices[s], path + ".read.count"); if (e.events.length === 1) { if (read.basis === "U") number(read.count[s], e.people, path + ".read.count"); number(read.specific[s], x.qT[s] * 1000 / read.count[s], path + ".read.specific"); } }
        if (people && read.dayCount[s] !== null) number(read.dayCount[s], read.basis === "N" && n !== null ? n : e.people, path + ".read.dayCount");
      } else if (e.kind === "showers") for (const s of STREAMS) { if (!lost("q", s)) number(x.q[s], top(e.events.map((y, j) => ({ ...y, ls: e.cycles[j].ls[s] ?? 0 })), (y) => y.ls), `${path}.q.${s}`); }
      else if (apply.q) for (const s of STREAMS) if (!lost("q", s)) number(x.q[s], e.ls[s], `${path}.q.${s}`);
      number(x.heatT, warm(x.qT.hot), path + ".heatT"); number(x.heatHr, warm(x.qhr.hot), path + ".heatHr");
    });
    const total = (values) => { const known = values.filter((v) => v !== null); return known.length ? sum(known) : null; }, heatOf = (k) => { const v = total(b.rows.map((x) => x[k])); return v === null ? null : v + b.heat.kw; };
    for (const k of FLOWS) flow(b.sum[k], each((s) => total(b.rows.map((x) => x[k][s]))), `${at}.sum.${k}`);
    // Тепловтрати труб спільні для об'єкта, тому в сумі вони один раз.
    for (const k of ["heatT", "heatHr"]) number(b.sum[k], heatOf(k), `${at}.sum.${k}`);
    // Єдиний запис об'єкта дає в рядку ті самі числа, що й спільний розрахунок.
    if (list.length === 1) for (const [k, x] of [["QT", b.daily.average], ["Qmax", b.daily.maximum], ["qhr", b.peak.hour], ["q", b.peak.second], ["qT", b.average], ["qmin", b.minimum]]) if (Object.values(b.rows[0][k]).some((v) => v !== null)) flow(b.rows[0][k], each((s) => x[s].value), `${at}.rows.${k}`);
    const d = b.drain, path = at + ".drain", { consumers, showers, steady } = b.entries;
    if (d === null) return;
    if (!consumers.length && !showers.length) wrong(path, "стоків немає");
    truth(d.code, inputs.drain, path + ".code"); number(d.ls, d.second.value === null ? null : d.second.value + d.q0, path + ".ls"); truth(canonicalJson(d.excluded), canonicalJson(steady.map((e) => e.name)), path + ".excluded");
    const daily = (f) => sum(b.daily.parts.filter((x) => !["watering", "pool"].includes(x.key)), f);
    number(d.average.value ?? 0, daily((x) => x.Q.tot), path + ".average"); number(d.maximum.value ?? 0, daily((x) => x.max.tot.value ?? 0), path + ".maximum");
    if (!steady.length) { number(d.second.value, b.peak.second.tot.value, path + ".second"); number(d.hour.value, b.peak.hour.tot.value, path + ".hour"); }
    for (const k of ["second", "average", "maximum", "hour"]) if (d[k].value === null && !d[k].missing.length) wrong(`${path}.${k}`, "не названо, чому величину не визначено");
  }
  const WATER_RULES = { "1.0": (item, where) => checkWaterItem(item, where), "1.1": (item, where) => checkWaterItem(item, where, { seasons: ["winter"] }), "1.2": (item, where) => checkWaterItem(item, where, { seasons: ["winter"], modern: true }) };
  // Редакція водоспоживання має рівно один об'єкт із розрахунком: окремих записів для споживачів немає.
  function checkWaterSnapshot(snapshot, path) {
    const { items, summary, table } = snapshot, [item] = items, where = path + ".items[0]";
    if (items.length !== 1) wrong(path + ".items", "має бути рівно один об'єкт");
    if (!item.balance || item.state === "unfilled") wrong(where, "запис неповний");
    checkPassport({ ...snapshot, items: [{ ...item, parameters: [], steps: [] }] }, path);
    if (canonicalJson(snapshot.datasets.map((x) => x.id)) !== canonicalJson(item.data.sets.map((x) => x.id))) wrong(path + ".datasets", "набори таблиць не відповідають розрахунку");
    if (Object.hasOwn(WATER_RULES, item.methodVersion)) WATER_RULES[item.methodVersion](item, where);
    // Поля методики 1.2 з'явилися в другій версії структури даних. Файл не може назвати їх першою.
    const fresh = item.balance.rows !== undefined;
    if (fresh && snapshot.adapterDataVersion < 2) wrong(path + ".adapterDataVersion", "не відповідає складу полів");
    if (summary.warningCount !== Number(item.state !== "passed") || summary.partialCount !== Number(item.state === "partial")) wrong(path + ".summary", "лічильники не відповідають стану");
    const { display: d, balance: b } = item, row = [item.title, d.QT, d.Qmax, d.qhr, d.q, d.qT, d.qmin, d.heat];
    if (table.rows.length !== 1 || canonicalJson(table.rows[0].slice(0, row.length)) !== canonicalJson(row)) wrong(path + ".table", "таблиця не відповідає розрахунку");
    const main = [["Qmax", b.daily.maximum.tot, "м³/добу", 3], ["qhr", b.peak.hour.tot, "м³/год", fresh ? 3 : 2], ["q", b.peak.second.tot, "л/с", fresh ? 3 : 2]];
    if (summary.values.length !== main.length) wrong(path + ".summary.values", "підсумок не відповідає розрахунку");
    main.forEach(([key, x, unit, digit], i) => {
      const got = summary.values[i], none = x.value === null;
      if (got.key !== key || got.label !== key + (!none && x.missing.length ? ", неповна" : "") || got.unit !== (none ? "" : unit) || none && got.text !== UNKNOWN) wrong(path + ".summary.values", "підсумок не відповідає розрахунку");
      if (!none) checkNumbers(got.text, [shown(x.value, 0, 0.5 * 10 ** -digit)], path + ".summary.values." + key);
    });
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
    "water-consumption": {
      // 1 — методики 1.0 і 1.1; 2 — з методики 1.2: вибір основи питомої витрати, спосіб тепловтрат, стоки, рядки зведеної таблиці.
      dataVersion: 2, versions: [1, 2], versioned: true, item: WATER_ITEM, inputs: WATER_INPUTS, results: WATER_RESULTS, checks: WATER_CHECKS,
      snapshot: SEWER_SNAPSHOT, summary: { partialCount: COUNT }, checkSnapshot: checkWaterSnapshot
    },
    "water-pressure": { dataVersion: 1, item: WATER_PRESSURE_ITEM, inputs: WATER_PRESSURE_INPUTS, results: WATER_PRESSURE_RESULTS, checks: WATER_PRESSURE_CHECKS }
  };
  const versionField = ({ versioned, dataVersion, versions = [dataVersion] }) => versioned ? { adapterDataVersion: oneOf(...versions) } : {};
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
  const VIEW_SUMMARY = part({ itemCount: COUNT, warningCount: COUNT, failedCount: optional(COUNT), manualCheckCount: optional(COUNT), partialCount: optional(COUNT), values: list(part(same("key label text unit", TEXT))) });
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
