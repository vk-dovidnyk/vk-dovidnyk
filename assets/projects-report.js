// PDF-звіт проєкту за PDF_REPORT_STANDARD.md, розділ 13. Звіт складається лише зі збережених редакцій: нічого не рахує,
// калькулятора, бібліотеки даних і мережі не потребує. Чого в знімку немає, те прямо названо відсутнім.
// Увесь текст виводиться через textContent, тому введені чи відкриті з файла назви не стають розміткою.
//
//   VKProjectReport.create({ project, entries, mode, createdAt }) → елемент сторінок звіту
//     entries: [{ calculation, revision, snapshot }]; mode: "table" | "note" | "full"
//   VKProjectReport.incomplete(entries) → [{ title, items: [номери] }]  ділянки, для яких повної записки скласти не можна
//   VKProjectReport.print(report, title)  показує вікно друку браузера, після друку прибирає звіт зі сторінки
const VKProjectReport = (() => {
  "use strict";

  const MODES = { table: "Тільки таблиці результатів", note: "Пояснювальна записка", full: "Повний звіт" };
  // Класи мають префікс vkr-, щоб стилі сайту не діставали звіту.
  const el = (tag, className = "", ...children) => { const node = document.createElement(tag); if (className) node.className = className.split(" ").filter(Boolean).map((x) => "vkr-" + x).join(" "); node.append(...children.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== "" && x !== false)); return node; };
  const p = (...children) => el("p", "", ...children), bold = (text) => el("b", "", text);
  const day = (date) => new Date(date).toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" });
  const when = (date) => new Date(date).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const plural = (n, one, few, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;
  // Одиниця розрахунку: ділянка, якщо калькулятор не називає її інакше. all — «всі ділянки», each — «ділянки» в реченні про кожну.
  const SEGMENT = { forms: ["ділянка", "ділянки", "ділянок"], title: "Ділянка", count: "Ділянок", all: "всі ділянки редакції" };
  const unitOf = (snapshot) => CALCULATORS[snapshot.calculatorId].unit ?? SEGMENT;
  const units = (n, snapshot) => plural(n, ...unitOf(snapshot).forms);
  const NONE = "—";
  // У формулах водопроводу H_{тер} — нижній індекс, d^{m} — степінь.
  const rich = (text) => text.split(/([_^]\{[^}]*\})/).map((x) => /^[_^]\{/.test(x) ? el(x[0] === "_" ? "sub" : "sup", "", x.slice(2, -1)) : x);

  const SUPERSCRIPT = (n) => String(n).replace(/[-0-9]/g, (c) => c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[c]);
  // Округлення лише для показу; у знімку числа повні.
  function number(value, digits = 6) {
    if (!Number.isFinite(value)) return NONE;
    if (value !== 0 && Math.abs(value) < 1e-4) { const [m, e] = value.toExponential(digits - 3).split("e"); return `${String(Number(m)).replace(".", ",").replace("-", "−")}·10${SUPERSCRIPT(Number(e))}`; }
    return Number(value.toPrecision(digits)).toLocaleString("uk-UA", { maximumFractionDigits: 10 }).replace("-", "−");
  }
  const withUnit = (text, unit) => unit ? `${text}\u00a0${unit}` : text;
  const ended = (text) => /[.!?]$/.test(text) ? text : text + ".";

  /* ---------- Напірний водопровід ----------
     Формули методик 1.0–1.2 однакові: ДБН В.2.5-74, додаток К. У знімку водопроводу їх немає, тому назви й запис формул тут. */

  const WATER_FORMULAS = [
    ["i = (λ/d)·v²/(2g)", "(К.1)"], ["λ = A_{1}·(A_{0} + C/v)^{m}/d^{m}", "(К.2)"], ["Re = v·d/ν", "(1)"], ["H_{тер} = i·L", "(2)"], ["C(T) = C_{10}·ν(T)/(1,3·10⁻⁶)", "(3)"]
  ];
  const WATER_LOCAL = { percent: "H_{місц} = H_{тер}·p/100", zeta: "H_{місц} = Σζ·v²/(2g)", none: "H_{місц} = 0" };
  const WATER_SYMBOLS = [
    ["i", "гідравлічний ухил, м/м"], ["λ", "коефіцієнт гідравлічного опору"], ["d", "внутрішній діаметр труби, м"], ["v", "середня швидкість руху води, м/с"], ["g", "прискорення вільного падіння, 9,80665 м/с²"],
    ["A_{0}, A_{1}, C, m", "коефіцієнти й показник степеня за таблицею К.1 або документацією на трубу"], ["C_{10}", "значення C для води при 10 °C"], ["Re", "число Рейнольдса"], ["ν", "кінематична в’язкість води, м²/с"],
    ["L", "довжина ділянки, м"], ["H_{тер}, H_{місц}, H_{Σ}", "втрати напору на тертя, місцеві й сумарні, м"], ["p", "відсоток місцевих втрат за п. К.4, %"], ["Σζ", "сума коефіцієнтів місцевих опорів"],
    ["H_{поч}, H_{кін}", "надлишковий тиск на початку й у кінці ділянки, м вод. ст."], ["Δz", "різниця відміток, м: підйом із плюсом, спуск із мінусом"]
  ];
  // Рядки, які вже показано в ході розрахунку, перевірках або результатах.
  const WATER_NOT_INPUT = new Set(["Швидкість: норма ДБН", "Швидкість: рекомендація довідника", "Re", "Режим течії", "λ", "Метод", "Гідравлічний ухил i", "Втрати на тертя", "Місцеві втрати", "Сумарні втрати", "Розрахунковий надлишковий тиск у кінці ділянки"]);

  // Довгий перелік полів іде двома стовпцями, щоб ділянка вміщалася на аркуш.
  function halves(rows) {
    const half = Math.ceil(rows.length / 2);
    return { kind: "twin", columns: ["Параметр", "Значення", "Параметр", "Значення"], rows: rows.slice(0, half).map((x, i) => [...x, ...(rows[half + i] ?? ["\u00a0", "\u00a0"])]) };
  }
  const WATER = {
    name: "Напірний водопровід",
    // Старим записам бракує лише введених полів: прийняті значення й повні числа в них є, тож хід розрахунку показати можна.
    whole: (item) => item.results !== null,
    checks: ({ checks, velocity: v }) => checks.length ? checks : v.title ? [{ label: "Швидкість", cls: v.cls, title: v.title, detail: v.detail ?? "", source: v.source ?? "" }] : v.note ? [{ label: "Швидкість", cls: v.bad ? "bad" : "info", title: v.note, detail: "", source: "" }] : [],
    remark: ({ notes, warnings, infos }) => warnings.length || infos.length ? "" : notes,
    methods: ({ items }) => {
      const modes = new Set(items.map((x) => x.results && x.adopted.localMode).filter(Boolean));
      const formulas = [...WATER_FORMULAS, ...Object.keys(WATER_LOCAL).filter((x) => modes.has(x)).map((x) => [WATER_LOCAL[x], "(4)"]), ["H_{Σ} = H_{тер} + H_{місц}", "(5)"], ...(items.some((x) => x.results?.end !== null && x.results) ? [["H_{кін} = H_{поч} − Δz − H_{Σ}", "(6)"]] : [])];
      return items.some((x) => x.results) ? [{
        text: ["Розрахунок виконано за додатком К ДБН В.2.5-74:2013 зі Зміною № 1. Номери (К.1) і (К.2) з ДБН, решта власні."],
        limitations: ["Не охоплює внутрішніх мереж, розрахунку насосів і гідравлічного удару. Тиск труби PN подано лише довідково."], formulas, symbols: WATER_SYMBOLS
      }] : [];
    },
    inputs: ({ rows }) => halves(rows.filter(([name]) => !WATER_NOT_INPUT.has(name))),
    // Підстановки складено зі збережених повних чисел, результат кожного кроку теж узято зі знімка.
    steps({ results: r, adopted, display, rows }) {
      if (!r) return null;
      const d = { ...display };
      for (const key in d) d[key] ??= NONE;
      const n = (x) => number(x, 5), row = (name) => rows.find((x) => x[0] === name)?.[1], flow = row("Режим течії"), minus = (x) => x < 0 ? `(${n(x)})` : n(x);
      const local = adopted.localMode === "zeta" ? [`Σζ·v²/(2g) = ${n(adopted.zeta)}·${n(r.v)}²/(2·9,80665)`, `${d.Hl} м`] : adopted.localMode === "percent" ? [`H_{тер}·p/100 = ${d.Hf}·${n(adopted.percent)}/100`, `${d.Hl} м`] : adopted.localMode === "none" ? ["не враховано", "0 м"] : ["спосіб урахування не збережено", `${d.Hl} м`];
      return [
        ["Витрата Q", `${d.Q} л/с`, `${n(r.Q)} м³/с`], ["Внутрішній діаметр d", `ID/1000 = ${d.ID}/1000`, `${n(r.d)} м`], ["Площа перерізу A", `π·d²/4 = π·${n(r.d)}²/4`, `${n(r.A)} м²`],
        ["Швидкість v", `Q/A = ${n(r.Q)}/${n(r.A)}`, `${n(r.v)} м/с`], ["Число Рейнольдса Re", `v·d/ν = ${n(r.v)}·${n(r.d)}/(${number(r.nu, 6)})`, [r.Re === null ? row("Re") ?? NONE : n(r.Re), flow].filter(Boolean).join(", ")],
        ["Коефіцієнт опору λ, формула (К.2)", `${n(r.A1)}·(${n(r.A0)} + ${n(r.C)}/${n(r.v)})^{${n(r.m)}}/${n(r.d)}^{${n(r.m)}}`, n(r.lambda)],
        ["Гідравлічний ухил i, формула (К.1)", `(${n(r.lambda)}/${n(r.d)})·${n(r.v)}²/(2·9,80665)`, `${n(r.i)} м/м`], ["Втрати на тертя H_{тер}", `i·L = ${n(r.i)}·${n(r.L)}`, `${d.Hf} м`],
        ["Місцеві втрати H_{місц}", ...local], ["Сумарні втрати H_{Σ}", `H_{тер} + H_{місц} = ${d.Hf} + ${d.Hl}`, `${d.H} м`],
        ...(r.end === null ? [["Тиск у кінці H_{кін}", "не визначено: початковий тиск не задано", NONE]] : [["Тиск у кінці H_{кін}", `H_{поч} − Δz − H_{Σ} = ${n(r.initial)} − ${minus(r.dz)} − ${d.H}`, `${d.endPressure} м вод. ст.`]])
      ];
    },
    result: ({ display: d, results: r }) => `витрата ${d.Q ?? NONE} л/с, швидкість ${d.v ?? NONE} м/с, гідравлічний ухил ${d.i ?? NONE} м/км, сумарні втрати ${d.H ?? NONE} м` + (d.endPressure ? r && r.end < 0 ? `. Тиску в кінці ділянки бракує: ${d.endPressure.replace(/^[-−]/, "")} м вод. ст.` : `, тиск у кінці ${d.endPressure} м вод. ст.` : ", тиск у кінці не визначався"),
    bad: ({ velocity, results }) => velocity?.bad || (results?.end ?? 0) < 0,
    sources: ({ items }) => [...new Set(items.flatMap((x) => [...x.sources, ...x.checks.map((c) => c.source).filter((c) => /^(ДБН|ДСТУ)/.test(c))]))].filter(Boolean)
  };

  /* ---------- Самопливна каналізація: усе потрібне є у знімку ---------- */

  const ORIGINS = { input: "введено користувачем", constant: "стала" };
  const reference = ({ title, edition, clause }) => [title, edition, clause].filter(Boolean).join(", ");
  // Пункти одного документа зібрано в один рядок переліку.
  function groupReferences(references) {
    const groups = new Map();
    for (const x of references) { const key = JSON.stringify([x.title, x.edition, x.url]), group = groups.get(key); if (group) group.clauses.push(x.clause); else groups.set(key, { ...x, clauses: [x.clause] }); }
    return [...groups.values()].map((x) => ({ text: reference({ ...x, clause: x.clauses.filter(Boolean).join("; ") }), url: x.url }));
  }
  const SEWER = {
    name: "Самопливна каналізація",
    whole: (item) => item.complete, checks: ({ checks }) => checks, remark: ({ notes }) => notes,
    methods: ({ methods, references }) => methods.map((x) => ({
      title: `Методика ${x.version}, нормативну звірку виконано ${day(x.normsCheckedAt)}`, text: [`Область застосування. ${x.scope}`], limitations: x.limitations,
      formulas: x.formulas.map((f) => [f.text, f.number]), symbols: x.symbols.map((s) => [s.symbol, withUnit(s.meaning, s.unit && `, ${s.unit}`).replace("\u00a0,", ",")]),
      note: [...new Set(x.formulas.filter((f) => f.number).map((f) => f.reference).filter(Boolean))].map((id) => references.find((r) => r.id === id)).map((r) => `Номери формул наведено за: ${r.title}, ${r.clause}.`).join(" ")
    })),
    inputs: (item, { references }) => ({
      choices: [["Мережа", item.adopted.network], ["Розташування", item.adopted.site || "не вказано"], ["Матеріал", item.adopted.material], ["Труба", item.adopted.pipe], ["Умовний діаметр", item.adopted.dn === null ? "не вказано" : `${number(item.adopted.dn)} мм`], ["Метод", item.adopted.method]],
      columns: ["Позначення", "Параметр", "Значення", "Звідки"],
      rows: item.parameters.map((x) => {
        const source = x.origin === "table" || x.origin === "computed" ? references.find((r) => r.id === x.reference) : null, where = source ? [source.title, source.clause].filter(Boolean).join(", ") : "";
        return [x.symbol, x.note ? `${x.name}. ${x.note}` : x.name, x.unit === "років" ? plural(x.value, "рік", "роки", "років") : withUnit(number(x.value), x.unit), ORIGINS[x.origin] ?? (x.origin === "computed" ? `обчислено за розмірами: ${where}` : where)];
      })
    }),
    steps: ({ steps }) => steps.length ? steps.map((x) => [x.title, x.substitution, withUnit(number(x.value, 5), x.unit)]) : null,
    result: ({ display: d, results: r, solution }) => `витрата ${d.Q ?? NONE} л/с, наповнення h/D ${d.fill ?? NONE}, швидкість ${d.v ?? NONE} м/с` + (r ? `, глибина ${number(r.h * 1000, 4)} мм, найбільша витрата повної труби ${number(r.Qfull * 1000, 4)} л/с` : "") + (solution?.count > 1 ? `. Розв’язків глибини кілька, взято найменшу; інші h/D: ${solution.others.map((x) => number(x, 4)).join("; ")}` : ""),
    bad: ({ state }) => state === "failed",
    // Введене людиною не є нормативним джерелом, тому стоїть окремою приміткою.
    own: ({ references }) => references.some((x) => x.kind === "user") ? "Значення з позначкою «введено користувачем» задав виконавець розрахунку. Їхнє джерело треба зазначити в проєкті." : "",
    sources: ({ references, items }) => references.length ? groupReferences(references.filter((x) => x.kind !== "user")) : [...new Set(items.flatMap((x) => x.sources))]
  };

  /* ---------- Дощовий стік з покрівлі: одиниця розрахунку — водозбірна зона ---------- */

  const rainOf = ({ items: [{ inputs: { rain }, adopted }] }) => [`${adopted.place}${rain.mode === "manual" ? ", введено вручну" : ", таблиця А.1 ДБН В.2.5-75:2013"}`, `q₂₀ = ${number(rain.q20)} л/(с·га), n₃ = ${number(rain.n3)}, P = 1 рік`];
  // Сума лише тих зон, для яких графік дав K. Нуля замість невідомої витрати немає.
  const roofTotal = ({ items, summary }) => {
    const [q, area] = summary.values, known = items.filter((x) => x.results.Q !== null).length;
    if (!known) return "Витрату не визначено: K для жодної зони не вдалося зчитати з графіка.";
    return known === items.length ? `${items.length > 1 ? "Витрата з усієї покрівлі" : "Розрахункова витрата з покрівлі"}: ${q.text} л/с, розрахункова площа ${area.text} м².` : `Витрату визначено лише для ${known} з ${items.length} зон, їхня сума ${q.text} л/с. Це не повна витрата з покрівлі.`;
  };
  const ROOF_ORIGIN = ["Місце, для якого взято дощ", "Як визначено параметри дощу"];
  const ROOF = {
    name: "Дощовий стік з покрівлі", unit: { forms: ["зона", "зони", "зон"], title: "Зона", count: "Водозбірних зон", all: "всі зони редакції" },
    noChecks: "Не виявлено зауважень у межах реалізованих перевірок.", whole: () => true, checks: ({ checks }) => checks, remark: ({ notes }) => notes, methods: SEWER.methods, own: SEWER.own, sources: SEWER.sources,
    lead: (snapshot) => [`Параметри дощу: ${rainOf(snapshot).join("; ")}.`, roofTotal(snapshot)],
    facts: (snapshot) => { const { rain } = snapshot.items[0].inputs, [place, values] = rainOf(snapshot);
      return [["Населений пункт", place], ["Параметри дощу", values], ["Усі показники n", rain.mode === "table" && [rain.n1, rain.n2, rain.n3, rain.n4].map((x, i) => `n${"₁₂₃₄"[i]} = ${number(x)}`).join(", ")],
        ["Дата звірки таблиці з нормою", rain.verified && day(rain.verified)], ["Джерело параметрів дощу", rain.mode === "manual" && (rain.source || "не вказано")], ...snapshot.items[0].rows.filter(([name]) => ROOF_ORIGIN.includes(name)), ["Рішення про пункт", rain.note]]; },
    inputs: (item, { references }) => ({
      choices: [["Умови покрівлі", item.adopted.conditions], ["Категорія за таблицею 18", item.adopted.category]], columns: ["Позначення", "Параметр", "Значення", "Звідки"],
      rows: item.parameters.map((x) => { const source = references.find((r) => r.id === x.reference); return [x.symbol, x.note ? `${x.name}. ${x.note}` : x.name, withUnit(x.text, x.unit), x.origin === "input" ? ORIGINS.input : [source.title, source.clause].filter(Boolean).join(", ")]; })
    }),
    steps: ({ steps }) => steps.map((x) => [x.title, x.substitution, x.result]),
    result: ({ display: d, results: r, reading }) => r.Q === null ? `витрату не визначено. ${reading.text}` : `витрата Q = ${d.Q} л/с, K = ${d.K} (${reading.text})` + (r.load === null ? "" : `, на одну воронку ${number(r.load, 4)} л/с за рівномірного розподілу`),
    bad: ({ state }) => state === "failed" || state === "undefined",
    // Місце в картці могли змінити після збереження: на титулі одне, у розрахунку дощ для іншого.
    moved: ({ calculation, snapshot }, project) => {
      const { origin } = snapshot.items[0].inputs.rain, own = project.objectSites?.find((x) => x.object === calculation.object)?.site, site = own ?? project.site, point = (x) => x && `${x.lat};${x.lon}`;
      return origin?.code && site && (origin.code !== site.code || point(origin.point) !== point(site.point))
        ? `Місце змінилося. «${calculation.title}»: параметри дощу взято для «${origin.name}»${origin.point ? `, точка ${VKProjects.coordinates(origin.point)}` : ""}, а ${own ? "для об’єкта" : "в картці проєкту"} тепер вказано «${VKProjects.siteText(site)}»${site.point ? `, точка ${VKProjects.coordinates(site.point)}` : ""}. Числа розрахунку відповідають попередньому місцю.` : "";
    },
    // Те, чого розрахунок не доводить, звіт називає прямо: перелік лежить у паспорті методики самої редакції.
    limits: ({ methods }) => methods.at(-1).limitations[0],
    closing: ({ items, notices, methods }) => { const open = items.filter((x) => !["ok", "bad"].includes(x.inlets)).length;
      return [...notices, open && `Для ${open} з ${items.length} зон пропускну здатність воронок не перевірено: потрібні паспортні дані (п. 22.1.11).`, methods.at(-1).limitations[0], "Порівняння з паспортною продуктивністю воронок не підтверджує працездатності всієї системи.",
        "За п. 22.1.5 в одному розжолобку плоскої покрівлі має бути не менше двох воронок, винятки названо в самому пункті. За п. 22.1.11 у разі потреби передбачають аварійні водоскиди з покрівлі."].filter(Boolean); }
  };

  /* ---------- Водоспоживання: один запис — увесь об'єкт ----------
     Таблиці й хід розрахунку складає assets/water-consumption-report.js зі збережених повних чисел, тими самими функціями, що й друк у калькуляторі.
     Нічого не перераховується, таблиць норми не потрібно. */

  // Розмітка цих функцій містить лише <b>, <sub>, <sup>, <br>. Переносимо тільки їх, без атрибутів; решта стає текстом.
  const TAGS = new Set(["B", "SUB", "SUP", "BR"]);
  const fromHtml = (html) => { const copy = (node) => node.nodeType === 3 ? node.data : node.nodeType !== 1 ? null : TAGS.has(node.tagName) ? el(node.tagName.toLowerCase(), "", [...node.childNodes].map(copy)) : [...node.childNodes].map(copy); return [...new DOMParser().parseFromString(String(html), "text/html").body.childNodes].map(copy); };
  const htmlTable = (className, heads, rows) => table(className, heads.map(fromHtml), rows.map((r) => r.map(fromHtml)));
  const waterShot = ({ calculation, snapshot }) => WaterReport.unpack(snapshot.items[0], calculation.object);
  const waterFlows = ({ result: r }) => htmlTable("flows", WaterReport.HEADS, WaterReport.resultRows(r, [...WaterReport.dailyRows(r), ...WaterReport.flowRows(r)]));
  const waterHeat = ({ result: { heat } }) => heat.valid ? htmlTable("flows4", WaterReport.heatHeads(heat), WaterReport.heatRows(heat)) : p("Не пораховано: перевірте температури й довжини труб.");
  const waterShowers = ({ result: r }) => (WaterReport.showerTable(r) ?? []).map((x) => [p(bold(x.name), `: ${x.about}.`), table("flows", ["Показник", "Загальна", "Гаряча", "Холодна", "Джерело"], [...WaterReport.showerRows(x.one).map(([name, ...rest]) => [`Одна сітка. ${name}`, ...rest]), ...WaterReport.showerRows(x.all).map(([name, ...rest]) => [`Усі сітки, ${x.count}. ${name}`, ...rest])]), x.hour && p(x.hour)]);
  const waterMain = ({ summary }) => `Максимальні загальні витрати: ${summary.values.map((x) => `${{ Qmax: "добова", qhr: "годинна", q: "секундна" }[x.key]} ${withUnit(x.text, x.unit)}${x.label.includes("неповна") ? " (частково)" : ""}`).join(", ")}.`;
  const waterRule = ({ inputs, balance }) => WaterReport.ruleOf({ input: inputs, result: balance ?? {} });
  const waterBad = ({ state }) => state === "partial";
  // Методика 1.2: розділи й блоки записки ті самі, що в калькуляторі (WaterReport.noteSections і tableSections), тут вони стають вузлами звіту.
  const waterGrid = ({ heads, body, foot }) => {
    const cell = (tag, x) => { const node = el(tag, x.cls ?? "", fromHtml(x.html)); if (x.span > 1) node.colSpan = x.span; if (x.tall) node.rowSpan = 2; return node; };
    return el("table", "sheet grid", el("thead", "", heads.map((h) => el("tr", "", h.map((x) => cell("th", x))))), el("tbody", "", [...body, ...foot].map((x) => el("tr", x.cls, x.cells.map((c) => cell("td", c))))));
  };
  const waterBlocks = (blocks, shot, item) => blocks.map((b) => ({
    p: () => el("p", "", fromHtml(b.html)), table: () => htmlTable("sheet", b.heads, b.rows),
    calc: () => el("div", "calc", el("p", "", fromHtml(b.html)), el("table", "sheet calc-rows", el("tbody", "", b.rows.map(([name, left, right, value]) => el("tr", "", el("td", "", name), el("td", "", fromHtml(left)), el("td", "", fromHtml(right ? `= ${right}` : "")), el("td", "", left ? "= " : "", bold(fromHtml(value)))))))),
    unit: () => el("div", "item", p(bold(fromHtml(b.title))), waterBlocks(b.blocks, shot, item)), showers: () => waterShowers(shot),
    grid: () => el("div", "wide-part", p(bold("Добові витрати")), waterGrid(WaterReport.summaryTable(shot, 1)), p(bold("Годинні та секундні витрати")), waterGrid(WaterReport.summaryTable(shot, 2)), WaterReport.summaryNotes(shot).map((x) => el("p", "", fromHtml(x)))),
    notes: () => checksTable(item.checks)
  })[b.type]?.() ?? null);
  const waterSections = (sections, shot, item, numbered = false) => sections.map(({ title, blocks }, i) => section(fromHtml(`${numbered ? `${i + 1}. ` : ""}${title}`), ...waterBlocks(blocks, shot, item)));
  const WATER_USE = {
    name: "Водоспоживання", unit: { forms: ["об’єкт", "об’єкти", "об’єктів"], title: "Об’єкт", count: "Об’єктів", all: "увесь водний баланс" },
    whole: () => true, checks: ({ checks }) => checks, remark: ({ notes }) => notes, methods: SEWER.methods, bad: waterBad,
    sources: ({ items: [item] }) => item.sources, own: SEWER.own,
    lead: (snapshot) => [`Кліматичний район: ${snapshot.items[0].adopted.climate}${waterRule(snapshot.items[0]).map(([name, text]) => ` ${name}: ${text}.`).join("")}`, `${waterMain(snapshot)}${waterBad(snapshot.items[0]) ? ` ${WaterReport.verdict(snapshot.items[0].balance).text}. Причини названо в застереженнях.` : ""}`],
    facts: ({ items: [{ inputs, balance, adopted, data }] }, { site } = inputs) => [["Кліматичний район", adopted.climate], ["Місце, для якого взято норми", site && [site.name, `код КАТОТТГ ${site.code}`, site.point && `точка будівництва ${VKProjects.coordinates(site.point)}`].filter(Boolean).join(", ")],
      ...waterRule({ inputs, balance }), ["Набір даних", `версія ${data.version}`]],
    // Зведена сторінка: усі споживачі з графіком, витрати, склад добового балансу, проміжки доби, душові, тепло й застереження.
    sheet(entry) {
      const shot = waterShot(entry), { result: r } = shot, [item] = entry.snapshot.items, notes = item.checks.filter((x) => x.cls !== "info");
      return [...(WaterReport.modern(r) ? waterSections(WaterReport.tableSections(shot), shot, item) : [section("Вихідні дані", htmlTable("sheet", WaterReport.ENTRY_HEADS, WaterReport.entryRows(shot).map((x) => x.cells))), section("Добові, годинні та секундні витрати", waterFlows(shot)),
        section("Склад добового балансу", htmlTable("sheet", WaterReport.PART_HEADS, WaterReport.partRows(r))), r.scheduled && section("Проміжки доби", htmlTable("sheet", WaterReport.SPAN_HEADS, WaterReport.spanRows(r))),
        r.entries.showers.length > 0 && section("Групові душові", waterShowers(shot)), section("Теплове навантаження ГВП", waterHeat(shot))]),
        section("Застереження", notes.length ? el("ul", "", notes.map((x) => el("li", "", el("span", `mark ${x.cls}`, `${x.title}. ${x.label}. `), x.detail))) : p("Не виявлено зауважень у межах реалізованих перевірок."), p("Припущення й пояснення наведено в пояснювальній записці."))];
    },
    block(entry, mode) {
      const shot = waterShot(entry), { result: r } = shot, h = r.heat, f = WaterReport.fmt, [item] = entry.snapshot.items;
      const outcome = el("p", `outcome${waterBad(item) ? " bad" : ""}`, bold("Результат: "), waterMain(entry.snapshot), " ", item.status);
      // У повному звіті зведена таблиця вже стоїть на альбомній сторінці, а записка без неї має власний альбомний аркуш.
      if (WaterReport.modern(r)) return [...waterSections(WaterReport.noteSections(shot, { table: mode === "note" }), shot, item, true), outcome];
      return [section("Вихідні дані та прийняті параметри", htmlTable("entries", ["№", "Споживач", "Кількість за добу", "Од. вим.", "Дані, зміни й графік"], WaterReport.entryRows(shot).map(({ cells: c }) => [c[0], c[1], c[2], c[3], c[11]])),
        p(`Теплове навантаження: холодна вода ${h.t.summer === null ? `${f(h.t.winter)} °С` : `${f(h.t.winter)} °С в опалювальний і ${f(h.t.summer)} °С у неопалювальний період`}; труби в підвалах, техпідпіллях і на горищах ${f(h.loss.lengthK)} м по ${f(h.loss.lossK)} Вт/м, у шахтах, каналах і штрабах ${f(h.loss.lengthS)} м по ${f(h.loss.lossS)} Вт/м.`)),
        section("Хід розрахунку", WaterReport.steps(shot).map(([title, rows]) => [p(bold(title)), rows.map((x) => el("p", "formula", fromHtml(x)))])),
        section("Результати", waterFlows(shot), waterShowers(shot), p(bold("Теплове навантаження ГВП")), waterHeat(shot)),
        section("Перевірки та застереження", checksTable(item.checks)), outcome];
    },
    // Місце в картці могли змінити після збереження: на титулі одне, у розрахунку норми для іншого.
    moved: ({ calculation, snapshot }, project) => {
      const { site } = snapshot.items[0].inputs, own = project.objectSites?.find((x) => x.object === calculation.object)?.site, now = own ?? project.site, point = (x) => x && `${x.lat};${x.lon}`, choice = now?.decisions.find((x) => x.id === "arch-climate");
      if (!site || !now || site.code === now.code && point(site.point) === point(now.point) && (!choice || choice.value === site.zone)) return "";
      return `Місце змінилося. «${calculation.title}»: норми взято для «${site.name}»${site.zone ? `, район ${site.zone}` : ""}${site.point ? `, точка ${VKProjects.coordinates(site.point)}` : ""}, а ${own ? "для об’єкта" : "в картці проєкту"} тепер вказано «${VKProjects.siteText(now)}»${choice ? `, ${choice.text}` : ""}${now.point ? `, точка ${VKProjects.coordinates(now.point)}` : ""}. Числа розрахунку відповідають попередньому місцю.`;
    },
    limits: ({ methods }) => methods.at(-1).limitations[0], closing: ({ methods }) => [methods.at(-1).limitations[0]]
  };
  const CALCULATORS = { "water-pressure": WATER, "sewer-hydraulics": SEWER, "roof-runoff": ROOF, "water-consumption": WATER_USE };

  /* ---------- Частини звіту ---------- */

  // Короткі числові клітинки не розриваються; довгі тексти переносяться будь-де, щоб нічого не вийшло за край аркуша.
  function table(className, columns, rows, { classes = [] } = {}) {
    const short = columns.map((_, i) => className === "sheet" && rows.every((r) => String(r[i] ?? "").length <= 12));
    const cell = (tag, x, i) => el(tag, [short[i] && "num", classes[i]].filter(Boolean).join(" "), x);
    return el("table", className, el("thead", "", el("tr", "", columns.map((x, i) => cell("th", x, i)))), el("tbody", "", rows.map((r) => el("tr", "", r.map((x, i) => cell("td", x === "" || x === null ? NONE : x, i))))));
  }
  const pairs = (list) => el("div", "pairs", list.filter(([, value]) => value).map(([name, value]) => p(bold(`${name}: `), value)));
  const section = (title, ...children) => el("section", "part", el("h3", "", title), ...children);

  const LOGO = () => { const image = el("img", "logo"); image.src = new URL("assets/brand-mark.svg", document.baseURI).href; image.alt = ""; return image; };
  function page(kind, title, meta, ...children) {
    return el("article", `page ${kind}`,
      el("header", "brand", LOGO(), el("div", "", el("strong", "", "ВК / ЗВК Довідник"), el("div", "sub", "Проєктування зовнішніх мереж і споруд ВК · Інженерні розрахунки · Калькулятори · Довідники · Практичні рішення")), el("div", "sub meta", meta.map((x) => el("div", "", x)))),
      el("h1", "", title), ...children);
  }

  const MISSING = { inputs: "введених полів", results: "повних чисел", parameters: "параметрів і їхніх джерел", steps: "ходу розрахунку", versions: "версій калькулятора й методики", limits: "меж перевірок" };
  const itemName = (item, i, snapshot) => `${unitOf(snapshot).title} ${i + 1}${item.title ? ` «${item.title}»` : ""}`;
  const incompleteItems = (snapshot) => snapshot.items.flatMap((x, i) => CALCULATORS[snapshot.calculatorId].whole(x) ? [] : [i + 1]);
  const incomplete = (entries) => entries.map(({ calculation, snapshot }) => ({ title: calculation.title, items: incompleteItems(snapshot) })).filter((x) => x.items.length);

  // Перевірка з межами має окремі колонки; без меж лише текст, як його збережено.
  const fact = (x, sign = "") => [`${x.name}: `, el("span", "keep", sign + withUnit(number(x.value), x.unit))];
  function checksTable(checks, none = "Збережених перевірок немає.") {
    if (!checks.length) return p(none);
    const exact = checks.some((x) => x.actual || x.limits?.length), mark = (x) => el("span", `mark ${x.cls}`, x.title);
    if (!exact) return table("plain4", ["Перевірка", "Результат", "Пояснення", "Підстава"], checks.map((x) => [x.label, mark(x), x.detail, x.source]));
    return table("checks", ["Перевірка", "Отримано", "Допустимо", "Результат", "Пояснення", "Підстава"], checks.map((x) => [
      x.label, x.actual ? fact(x.actual) : "", x.limits.length ? x.limits.map((l) => el("div", "", fact(l, `${l.op}\u00a0`))) : "", mark(x),
      [x.detail, x.reason && `Чому без автоматичного висновку: ${x.reason}`].filter(Boolean).join(" "), x.source]));
  }

  function itemBlock(item, i, snapshot, kit) {
    const whole = kit.whole(item), remark = kit.remark(item), steps = kit.steps(item), inputs = whole ? kit.inputs(item, snapshot) : { kind: "plain", columns: ["Збережена величина", "Значення"], rows: item.rows };
    const remarks = [...item.warnings.map((x) => el("p", x.cls === "bad" ? "bad" : "warn", ended(x.text))), ...item.infos.map((x) => p(ended(x))), ...(remark ? [p(ended(remark))] : [])];
    const versions = item.calcVersion ? `Розраховано у версії ${item.calcVersion}, методика ${item.methodVersion ?? "невідома"}${item.calculatedAt ? `, ${when(item.calculatedAt)}` : ""}.` : "Версію калькулятора для цієї ділянки не збережено.";
    return el("section", "item",
      el("h2", "", itemName(item, i, snapshot)), el("p", "sub", versions),
      !whole && el("p", "warn", `Запис неповний: ділянку збережено без ${[...new Set([...item.missing, "results"])].map((x) => MISSING[x] ?? x).join(", ")}. Показано лише те, що збережено. Щоб отримати повну записку, порахуйте ділянку заново.`),
      whole && !item.complete && p("Ділянку збережено старішою версією без введених полів. Нижче прийняті значення з самого запису."),
      section("Вихідні дані та прийняті параметри", inputs.choices && pairs(inputs.choices), inputs.rows.length ? table(inputs.kind ?? "inputs", inputs.columns, inputs.rows) : p("Не збережено.")),
      section("Хід розрахунку", steps ? table("steps", ["Крок", "Підстановка", "Результат"], steps.map((x) => x.map(rich)), { classes: ["", "formula", "formula"] }) : p("Не збережено, тому не наводиться.")),
      section("Перевірки та застереження", checksTable(kit.checks(item), kit.noChecks), ...remarks),
      el("p", `outcome${kit.bad(item) ? " bad" : ""}`, bold("Результат: "), ended(kit.result(item)), " ", item.status && ended(item.status)));
  }

  const counts = ({ summary }) => summary.partialCount !== undefined ? [["результат частковий", summary.partialCount], ["є застереження", summary.warningCount - summary.partialCount]]
    : summary.undefinedCount !== undefined
    ? [["витрату не визначено", summary.undefinedCount], ["не виконано вимоги", summary.failedCount], ["перевірити вручну", summary.manualCheckCount - summary.undefinedCount], ["є застереження", summary.warningCount - summary.failedCount - summary.manualCheckCount]]
    : summary.failedCount !== undefined
    ? [["не виконано вимоги", summary.failedCount], ["перевірити вручну", summary.manualCheckCount], ["є застереження", summary.warningCount - summary.failedCount - summary.manualCheckCount]]
    : [["є застереження", summary.warningCount]];
  // Водний баланс завжди один, тому кількість біля зауваження зайва.
  const countText = (snapshot) => { const list = counts(snapshot).filter(([, n]) => n > 0).map(([name, n]) => (snapshot.summary.partialCount === undefined ? `${name}: ${n}` : name)); return list.length ? list.join("; ") : "не виявлено зауважень у межах реалізованих перевірок"; };
  // Безумовного «відповідає нормам» звіт не пише ніколи: виконано лише те, що перевірено.
  const CAUTION = "Висновок стосується лише наведених перевірок. Результати потребують інженерної перевірки: остаточне рішення приймає проєктувальник з урахуванням умов об’єкта та чинних норм.";

  const labels = ({ object, system }) => [object && `об’єкт ${object}`, system && `система ${system}`].filter(Boolean).join(", ");
  // Водний баланс один, тож його версії й є версіями розрахунку: незмінений запис давнішої методики новіший калькулятор зберігає з його власними числами.
  const madeBy = (snapshot) => (CALCULATORS[snapshot.calculatorId].block ? snapshot.items[0] : snapshot);
  const metaOf = ({ revision, snapshot }, created) => [`Калькулятор: версія ${madeBy(snapshot).calcVersion}`, `Методика: версія ${madeBy(snapshot).methodVersion}`, `Редакція ${revision.number} від ${day(revision.createdAt)}`, created];

  function tablePage(entry, no, created) {
    const { calculation, snapshot } = entry, { columns, rows } = snapshot.table, kit = CALCULATORS[snapshot.calculatorId];
    return page("wide-page", `${no}. ${calculation.title}: зведена відомість`, metaOf(entry, created),
      p([`${kit.name}. `, labels(calculation) && `${labels(calculation)[0].toUpperCase()}${labels(calculation).slice(1)}. `, `${kit.sheet ? `Наведено ${unitOf(snapshot).all}` : `У відомості наведено ${unitOf(snapshot).all}: ${rows.length}`}. Зауваження: ${countText(snapshot)}.`]),
      ...(kit.lead?.(snapshot) ?? []).map((x) => p(x)),
      ...(kit.sheet ? kit.sheet(entry) : [table("sheet", ["№", ...columns.map((x) => x.unit ? `${x.title}, ${x.unit}` : x.title)], rows.map((x, i) => [String(i + 1), ...x]))]), kit.limits && p(kit.limits(snapshot)));
  }

  function notePage(entry, no, created, mode) {
    const { calculation, revision, snapshot } = entry, kit = CALCULATORS[snapshot.calculatorId], { items, datasets } = snapshot, partial = incompleteItems(snapshot);
    const versions = [...new Set(items.map((x) => x.calcVersion).filter((x) => x && x !== snapshot.calcVersion))];
    const methods = kit.methods(snapshot).map((x) => [
      x.title && el("p", "", bold(x.title)), ...x.text.map((t) => p(t)),
      el("div", "formulas", x.formulas.map(([text, id]) => el("div", "", el("span", "formula", rich(text)), el("span", "", id)))),
      el("div", "symbols", x.symbols.map(([name, meaning]) => el("div", "", el("i", "formula", rich(name)), ` — ${meaning}`))),
      x.note && p(x.note), p(bold("Обмеження методики. "), x.limitations.join(" "))
    ]);
    const sources = kit.sources(snapshot).map((x) => typeof x === "string" ? el("li", "", x) : el("li", "", x.text, x.url && el("div", "sub", x.url)));
    return page("note-page", `${no}. ${calculation.title}: пояснювальна записка`, metaOf(entry, created),
      section("Загальні відомості", pairs([["Розрахунок", kit.name], ["Об’єкт", calculation.object], ["Система", calculation.system], ["Редакція", `${revision.number} від ${when(revision.createdAt)}`], ["Коментар до редакції", revision.comment], [unitOf(snapshot).count, String(items.length)], ...(kit.facts?.(snapshot) ?? [])]),
        versions.length > 0 && p(kit.block ? `Розрахунок виконано у версії калькулятора ${versions.join(", ")}.` : `${kit.unit ? "Частину зон" : "Частину ділянок"} пораховано раніше, у версіях калькулятора: ${versions.join(", ")}. Версію вказано біля кожної ${kit.unit ? "зони" : "ділянки"}.`),
        partial.length > 0 && el("p", "warn", `Записка неповна: ділянки ${partial.join(", ")} збережено старішою версією без частини даних. Їх показано лише в тому обсязі, який є.`)),
      section("Методика та розрахункові залежності", methods.length ? methods : p("Методики в збереженому записі немає: усі ділянки неповні.")),
      ...(kit.block ? kit.block(entry, mode) : items.map((x, i) => itemBlock(x, i, snapshot, kit))),
      section("Нормативні та довідкові джерела", sources.length ? el("ul", "", sources) : p("У записах не збережено."), kit.own && p(kit.own(snapshot)),
        datasets.length > 0 && p(bold(datasets.every((x) => x.embedded) ? "Набори даних, вбудовані в калькулятор на час розрахунку: " : "Набори даних, використані в розрахунку: "), datasets.map((x) => `${x.id} (${x.sourceVersion ?? "версія джерела невідома"})`).join("; "), ".")),
      section("Висновок", el("div", "conclusion", p(`Розраховано: ${units(items.length, snapshot)}. Зауваження: ${countText(snapshot)}.`), kit.lead && p(bold(kit.lead(snapshot)[1])),
        ...worst(items, kit), ...(kit.closing?.(snapshot) ?? []).map((x) => p(x)), p(CAUTION))));
  }
  // У висновку записки названо ділянки, де вимоги не виконано або потрібна ручна перевірка.
  function worst(items, kit) {
    const name = (test) => items.flatMap((x, i) => test(x) ? [x.title || String(i + 1)] : []), bad = name(kit.bad), manual = name((x) => x.state === "manual");
    return [bad.length > 0 && el("p", "bad", `Потребують зміни рішення або обґрунтування: ${bad.join(", ")}.`), manual.length > 0 && p(`Частину вимог треба перевірити вручну: ${manual.join(", ")}.`)];
  }

  // Лише те, що записано в проєкті: пункт, точка будівництва й рішення інженера там, де норма не дає одного значення.
  const siteLine = (x) => [VKProjects.siteText(x), x.point && `точка будівництва ${VKProjects.coordinates(x.point)}`, ...x.decisions.map((d) => `вибрано інженером: ${d.text}`)].filter(Boolean).join("; ");
  function cover(project, entries, mode, createdAt) {
    const lacking = mode === "table" ? [] : incomplete(entries);
    const rows = entries.map(({ calculation, revision, snapshot }, i) => [
      String(i + 1), [CALCULATORS[snapshot.calculatorId].name, calculation.system && el("div", "sub", `Система ${calculation.system}`)], calculation.object, calculation.title, `${revision.number} від ${day(revision.createdAt)}`,
      [snapshot.items.length > 1 && el("div", "", units(snapshot.items.length, snapshot)), ...snapshot.summary.values.map((x) => el("div", "", `${x.label} = ${withUnit(x.text, x.unit)}`))], countText(snapshot)
    ]);
    return page("note-page cover", `Звіт проєкту: ${project.name}`, [`Сформовано: ${when(createdAt)}`, MODES[mode]],
      pairs([["Шифр", project.code], ["Замовник", project.client], ["Місце будівництва", project.site && siteLine(project.site)],
        ...(project.objectSites ?? []).filter((x) => entries.some((y) => y.calculation.object === x.object)).map((x) => [`Місце об’єкта «${x.object}»`, siteLine(x.site)]),
        ["Адреса чи ділянка", project.place], ["Виконавець", project.author], ["Примітка", project.note]]),
      section("Склад звіту", table("contents", ["№", "Розрахунок", "Об’єкт", "Назва", "Редакція", "Головний результат", "Зауваження"], rows)),
      section("Як читати звіт", p("Звіт складено зі збережених редакцій розрахунків. Під час формування числа не перераховувалися: вони такі, якими були на дату редакції."),
        ...lacking.map((x) => el("p", "warn", `Звіт неповний. «${x.title}», ділянки ${x.items.join(", ")}: збережено без частини даних.`)),
        ...entries.map((x) => CALCULATORS[x.snapshot.calculatorId].moved?.(x, project)).filter(Boolean).map((x) => el("p", "warn", x)), p(CAUTION)));
  }

  function create({ project, entries, mode = "full", createdAt = new Date().toISOString() }) {
    if (!Object.hasOwn(MODES, mode)) throw new Error("Невідомий вид звіту: " + mode);
    const created = `Сформовано: ${day(createdAt)}`, pages = [cover(project, entries, mode, createdAt)];
    entries.forEach((entry, i) => {
      if (mode !== "note") pages.push(tablePage(entry, i + 1, created));
      if (mode !== "table") pages.push(notePage(entry, i + 1, created, mode));
    });
    const root = el("div", "", el("style", "", STYLE), pages);
    root.id = "projectReport";
    root.dataset.mode = mode;
    root.setAttribute("aria-hidden", "true");
    return root;
  }

  /* ---------- Друк ---------- */

  // Ширини колонок у відсотках: слова не ламаються посередині. Зведену відомість браузер розкладає сам.
  const WIDTHS = { contents: [4, 15, 13, 18, 12, 21, 17], inputs: [12, 33, 16, 39], twin: [21, 29, 21, 29], plain: [35, 65], steps: [30, 48, 22], checks: [13, 14, 16, 11, 32, 14], plain4: [16, 28, 36, 20], flows: [30, 15, 15, 15, 25], flows4: [34, 20, 20, 26], entries: [4, 28, 11, 12, 45] };
  const STYLE = `
@page{size:A4 portrait;margin:14mm 16mm 16mm;@bottom-left{content:"ВК / ЗВК Довідник · vk-dovidnyk.github.io/vk-dovidnyk";font:7pt Arial,sans-serif;color:#687987}@bottom-right{content:"Сторінка " counter(page) " з " counter(pages);font:7pt Arial,sans-serif;color:#687987}}
@page vknote{size:A4 portrait;margin:14mm 16mm 16mm}
@page vkwide{size:A4 landscape;margin:12mm 12mm 14mm}
#projectReport{display:none}
@media print{
html,body{background:#fff!important}
body>*:not(#projectReport){display:none!important}
#projectReport{display:block;font:8.5pt/1.35 Arial,sans-serif;color:#1d2d3b;-webkit-print-color-adjust:exact;print-color-adjust:exact}
#projectReport *{box-sizing:border-box}
#projectReport .vkr-page{page:vknote;break-after:page}
#projectReport .vkr-wide-page{page:vkwide}
#projectReport .vkr-page:last-child{break-after:auto}
#projectReport .vkr-brand{display:flex;align-items:center;gap:8px;padding-bottom:5px;margin-bottom:8px;border-bottom:2px solid #1b8b88}
#projectReport .vkr-logo{width:26px;height:26px;flex:0 0 26px;object-fit:contain}
#projectReport .vkr-brand strong{font-size:12pt;color:#12334b}
#projectReport .vkr-sub{margin:0;font-size:6.8pt;line-height:1.3;color:#5c6f7d}
#projectReport .vkr-meta{margin-left:auto;text-align:right;white-space:nowrap}
#projectReport h1{margin:6px 0 8px;font:700 14pt/1.25 Arial,sans-serif;letter-spacing:normal;color:#12334b;overflow-wrap:anywhere}
#projectReport h2{margin:14px 0 1px;font:700 11pt/1.3 Arial,sans-serif;color:#12334b;overflow-wrap:anywhere}
#projectReport h3{margin:8px 0 3px;padding-bottom:1px;border-bottom:1px solid #d7e0e5;font:700 9pt/1.3 Arial,sans-serif;color:#12334b}
#projectReport h1,#projectReport h2,#projectReport h3,#projectReport h2+.vkr-sub{break-after:avoid}
#projectReport p{margin:3px 0;overflow-wrap:anywhere;orphans:2;widows:2}
#projectReport .vkr-part{display:block}
#projectReport .vkr-item{display:block;break-inside:avoid;padding-top:2px}
#projectReport .vkr-pairs{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}
#projectReport table{width:100%;border-collapse:collapse;font-size:7.4pt;line-height:1.25}
#projectReport thead{display:table-header-group}
#projectReport tr{break-inside:avoid}
#projectReport th,#projectReport td{padding:2.5px 4px;border:1px solid #9eabb3;text-align:left;vertical-align:top;font-weight:400;overflow-wrap:anywhere;color:inherit;background:none}
#projectReport th{background:#eaf1f4;color:#3f5565;font-weight:700}
#projectReport .vkr-num{white-space:nowrap;overflow-wrap:normal}
#projectReport table:not(.vkr-sheet){table-layout:fixed}#projectReport table:not(.vkr-sheet) :is(th,td){overflow-wrap:break-word}
#projectReport .vkr-keep{white-space:nowrap}
#projectReport .vkr-grid{font-size:6.4pt;line-height:1.2;break-inside:avoid}#projectReport .vkr-grid :is(th,td){padding:2px 2.5px;text-align:right;overflow-wrap:normal}#projectReport .vkr-grid th{text-align:center}#projectReport .vkr-grid :is(.vkr-name,.vkr-when,.vkr-unit,.vkr-base,.vkr-why){text-align:left}#projectReport .vkr-grid td.vkr-name{min-width:84px;overflow-wrap:anywhere}
#projectReport .vkr-grid .vkr-tot{background:#fffbe3}#projectReport .vkr-grid .vkr-hot{background:#fff0e3}#projectReport .vkr-grid .vkr-cold{background:#e9f4fb}#projectReport .vkr-grid .vkr-sum td{font-style:italic}#projectReport .vkr-grid .vkr-total td{font-weight:700;border-top:1.5px solid #1b8b88}#projectReport .vkr-grid :is(.vkr-sum,.vkr-total,.vkr-pipes){break-before:avoid}
#projectReport .vkr-wide-part{page:vkwide}#projectReport .vkr-sheet:has(+ .vkr-wide-part){break-inside:avoid}
#projectReport .vkr-calc{break-inside:avoid}#projectReport .vkr-calc-rows{width:auto;font:8.8pt/1.3 "STIX Two Math",Cambria,"Times New Roman",serif}#projectReport .vkr-calc-rows td{padding:1px 9px 1px 0;border:0;white-space:nowrap}#projectReport .vkr-calc-rows td:first-child{font:7.6pt/1.3 Arial,sans-serif;color:#5c6f7d}#projectReport .vkr-calc-rows td:nth-child(3){white-space:normal}
${Object.entries(WIDTHS).flatMap(([name, widths]) => widths.map((x, i) => `#projectReport .vkr-${name} th:nth-child(${i + 1}){width:${x}%}`)).join("")}
#projectReport .vkr-formula{font-family:"STIX Two Math",Cambria,"Times New Roman",serif;font-size:8.6pt}
#projectReport :is(sub,sup){font-size:.72em;line-height:0}
#projectReport th.vkr-formula{font:700 7.4pt/1.25 Arial,sans-serif}
#projectReport .vkr-formulas{display:grid;grid-template-columns:1fr 1fr;gap:3px 24px;margin:5px 0}
#projectReport .vkr-formulas>div{display:flex;justify-content:space-between;gap:8px;break-inside:avoid}
#projectReport .vkr-symbols{columns:2;column-gap:24px;margin:5px 0;font-size:7.6pt}
#projectReport .vkr-symbols>div{break-inside:avoid}
#projectReport ul{margin:3px 0;padding-left:16px}#projectReport li{margin:1px 0;overflow-wrap:anywhere}
#projectReport .vkr-mark{font-weight:700}
#projectReport .vkr-ok{color:#18794e}#projectReport .vkr-warn{color:#855800}#projectReport .vkr-bad{color:#b42318}
#projectReport p.vkr-warn,#projectReport p.vkr-bad{font-weight:700}
#projectReport .vkr-outcome{margin-top:6px;padding:5px 7px;border:1px solid #9eabb3;border-left:3px solid #1b8b88;break-inside:avoid;font-weight:400!important}
#projectReport .vkr-outcome.vkr-bad{border-left-color:#b42318}
#projectReport .vkr-conclusion{padding:5px 8px;border:1px solid #9eabb3;break-inside:avoid}
}`;

  let shown = null;
  function clear() { shown?.report.remove(); if (shown) document.title = shown.title; shown = null; }
  // Назва документа стає запропонованою назвою PDF-файла. Перед друком чекаємо на шрифт формул і логотип.
  async function print(report, title) {
    clear();
    shown = { report, title: document.title };
    document.body.append(report);
    document.title = title;
    await Promise.all([document.fonts.load('16px "STIX Two Math"', "iλ").catch(() => null), ...[...report.querySelectorAll("img")].slice(0, 1).map((x) => x.decode().catch(() => null))]);
    window.print();
  }
  if (typeof addEventListener === "function") addEventListener("afterprint", clear);

  return Object.freeze({ create, incomplete, print, MODES });
})();
