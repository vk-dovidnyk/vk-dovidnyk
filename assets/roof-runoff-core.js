// Дощовий стік з покрівлі: розрахунок за п. 22.1.10 ДБН В.2.5-64:2012 зі Зміною № 1 і рисунок графіка K = f(B, n).
// Тут немає полів сторінки, збереження й мережі: ті самі функції працюють для екрана, PDF і тестів.
const RoofRunoff = (() => {
  "use strict";
  const METHOD_VERSION = "1.0";

  // ЯДРО: початок. Відбиток цієї частини записано в tests/roof-runoff-core.test.mjs: будь-яка зміна потребує нової версії методики.
  // Рисунок 1 ДБН В.2.5-64, оцифровані ізолінії K. Основним є файл data/library/normative/dbn-v2-5-64-figure-1-k.csv, тест звіряє цю копію з ним.
  // Ізолінії 2,7–3,3 починаються від вертикальної ділянки: перша точка є її верхнім кінцем.
  const CURVES = [
    { k: 1, points: [[0.66, 4167.2], [0.665, 4167.2], [0.67, 4169.2], [0.675, 4174.6], [0.68, 4176.7], [0.685, 4171.3], [0.69, 4170.9], [0.695, 4174.7], [0.7, 4174.5], [0.705, 4179.3], [0.71, 4182.2], [0.715, 4182.2], [0.72, 4182], [0.725, 4181.9], [0.73, 4182.4], [0.735, 4182.2], [0.74, 4182.2], [0.745, 4183.1], [0.75, 4187.6], [0.755, 4190.5], [0.76, 4186.5]] },
    { k: 1.1, points: [[0.66, 2996.7], [0.665, 3007.8], [0.67, 3018.6], [0.675, 3033.9], [0.68, 3044.4], [0.685, 3050.7], [0.69, 3061], [0.695, 3077.1], [0.7, 3089.2], [0.705, 3096.6], [0.71, 3115.3], [0.715, 3123.2], [0.72, 3135.3], [0.725, 3134.8], [0.73, 3146], [0.735, 3162.8], [0.74, 3164.1], [0.745, 3180.9], [0.75, 3195.1], [0.755, 3196.3], [0.76, 3210.2]] },
    { k: 1.2, points: [[0.66, 2236], [0.665, 2242], [0.67, 2259.9], [0.675, 2277.3], [0.68, 2290.5], [0.685, 2302.5], [0.69, 2316.9], [0.695, 2330.2], [0.7, 2338.1], [0.705, 2354.9], [0.71, 2374.8], [0.715, 2388.4], [0.72, 2407.9], [0.725, 2418.7], [0.73, 2434.4], [0.735, 2454.5], [0.74, 2468.5], [0.745, 2487.1], [0.75, 2491.6], [0.755, 2506.5], [0.76, 2526.4]] },
    { k: 1.3, points: [[0.66, 1666.2], [0.665, 1707.6], [0.67, 1719.4], [0.675, 1739.8], [0.68, 1761.8], [0.685, 1770.9], [0.69, 1789.1], [0.695, 1809.5], [0.7, 1823.3], [0.705, 1841.5], [0.71, 1854.1], [0.715, 1869.7], [0.72, 1884], [0.725, 1897.4], [0.73, 1921.1], [0.735, 1939.8], [0.74, 1953.1], [0.745, 1974.4], [0.75, 1987.2], [0.755, 2002.7], [0.76, 2020.4]] },
    { k: 1.4, points: [[0.66, 1294.9], [0.665, 1330.9], [0.67, 1343.5], [0.675, 1357], [0.68, 1373.2], [0.685, 1386.3], [0.69, 1406.3], [0.695, 1425.7], [0.7, 1436.7], [0.705, 1459.6], [0.71, 1481.2], [0.715, 1496.3], [0.72, 1513.4], [0.725, 1521.6], [0.73, 1529.8], [0.735, 1549.5], [0.74, 1572.8], [0.745, 1591.9], [0.75, 1612.5], [0.755, 1633.3], [0.76, 1641.5]] },
    { k: 1.5, points: [[0.66, 1020.7], [0.665, 1035.1], [0.67, 1055.4], [0.675, 1073.4], [0.68, 1091.7], [0.685, 1101.4], [0.69, 1119.4], [0.695, 1141], [0.7, 1158.5], [0.705, 1171.4], [0.71, 1190.1], [0.715, 1200.3], [0.72, 1216.3], [0.725, 1233.2], [0.73, 1250.4], [0.735, 1270.9], [0.74, 1287.7], [0.745, 1311.5], [0.75, 1326.4], [0.755, 1345.5], [0.76, 1354.6]] },
    { k: 1.6, points: [[0.66, 797.5], [0.665, 823.3], [0.67, 849.2], [0.675, 873.4], [0.68, 892.2], [0.685, 906.1], [0.69, 920.2], [0.695, 935.8], [0.7, 951.5], [0.705, 966.8], [0.71, 982.4], [0.715, 999.8], [0.72, 1013], [0.725, 1018.8], [0.73, 1026.1], [0.735, 1042.7], [0.74, 1060.1], [0.745, 1080.1], [0.75, 1092.7], [0.755, 1107.2], [0.76, 1131.4]] },
    { k: 1.7, points: [[0.66, 520.2], [0.665, 540.8], [0.67, 561.8], [0.675, 581.1], [0.68, 600.3], [0.685, 621.2], [0.69, 642], [0.695, 663.3], [0.7, 685.3], [0.705, 707], [0.71, 728.5], [0.715, 750.6], [0.72, 772.3], [0.725, 793.3], [0.73, 815.2], [0.735, 837.9], [0.74, 860.4], [0.745, 882.6], [0.75, 904.9], [0.755, 926.6], [0.76, 949.5]] },
    { k: 1.8, points: [[0.66, 346.4], [0.665, 364.2], [0.67, 381.8], [0.675, 397.5], [0.68, 413.1], [0.685, 430], [0.69, 447.2], [0.695, 464.8], [0.7, 482.9], [0.705, 500.9], [0.71, 519.3], [0.715, 538.4], [0.72, 556.6], [0.725, 574.5], [0.73, 593.5], [0.735, 612.9], [0.74, 633], [0.745, 651.8], [0.75, 671.1], [0.755, 690.4], [0.76, 709.8]] },
    { k: 1.9, points: [[0.66, 238.6], [0.665, 250.6], [0.67, 264.5], [0.675, 276.6], [0.68, 289.8], [0.685, 302.6], [0.69, 316.6], [0.695, 331.5], [0.7, 346.6], [0.705, 361.6], [0.71, 377.4], [0.715, 393.4], [0.72, 408.7], [0.725, 424.2], [0.73, 440.6], [0.735, 456.9], [0.74, 473.3], [0.745, 490.6], [0.75, 506.8], [0.755, 524], [0.76, 541.5]] },
    { k: 2, points: [[0.66, 164.9], [0.665, 175.1], [0.67, 185.6], [0.675, 195.7], [0.68, 207.9], [0.685, 218.5], [0.69, 229.4], [0.695, 241.4], [0.7, 253.5], [0.705, 266.3], [0.71, 278.7], [0.715, 291.4], [0.72, 304.2], [0.725, 317.3], [0.73, 331.3], [0.735, 345.5], [0.74, 359.7], [0.745, 374.1], [0.75, 389.3], [0.755, 403.4], [0.76, 419.3]] },
    { k: 2.1, points: [[0.66, 116.6], [0.665, 124.5], [0.67, 133], [0.675, 141], [0.68, 149.4], [0.685, 158.5], [0.69, 167.6], [0.695, 177.3], [0.7, 187.2], [0.705, 197.4], [0.71, 208.7], [0.715, 220.3], [0.72, 230.7], [0.725, 241.9], [0.73, 253.2], [0.735, 265.4], [0.74, 276.9], [0.745, 289.7], [0.75, 301.3], [0.755, 314.2], [0.76, 326.8]] },
    { k: 2.2, points: [[0.66, 83.8], [0.665, 90.2], [0.67, 96.9], [0.675, 103.3], [0.68, 110], [0.685, 117.1], [0.69, 124.6], [0.695, 132.5], [0.7, 140.7], [0.705, 149.2], [0.71, 157.9], [0.715, 167], [0.72, 176.1], [0.725, 185.3], [0.73, 195], [0.735, 206], [0.74, 215.9], [0.745, 226.8], [0.75, 237.4], [0.755, 248.2], [0.76, 257.6]] },
    { k: 2.3, points: [[0.66, 61.4], [0.665, 66.2], [0.67, 71.6], [0.675, 76.7], [0.68, 82.1], [0.685, 87.9], [0.69, 93.9], [0.695, 100.4], [0.7, 107.1], [0.705, 114.1], [0.71, 121.2], [0.715, 128.6], [0.72, 136.4], [0.725, 144.2], [0.73, 152.4], [0.735, 160.9], [0.74, 169.7], [0.745, 178.4], [0.75, 187.3], [0.755, 196.7], [0.76, 205]] },
    { k: 2.4, points: [[0.66, 45.1], [0.665, 49.3], [0.67, 53.5], [0.675, 57.7], [0.68, 62.1], [0.685, 66.8], [0.69, 71.7], [0.695, 77], [0.7, 82.5], [0.705, 88.3], [0.71, 94.3], [0.715, 100.5], [0.72, 106.9], [0.725, 113.4], [0.73, 120.2], [0.735, 127.3], [0.74, 134.8], [0.745, 142.4], [0.75, 150.3], [0.755, 158.2], [0.76, 166.2]] },
    { k: 2.5, points: [[0.66, 33.9], [0.665, 37.3], [0.67, 40.5], [0.675, 43.8], [0.68, 47.4], [0.685, 51.3], [0.69, 55.3], [0.695, 59.7], [0.7, 64.2], [0.705, 69], [0.71, 74], [0.715, 79.2], [0.72, 84.6], [0.725, 90.1], [0.73, 95.9], [0.735, 102], [0.74, 108.4], [0.745, 114.8], [0.75, 121.4], [0.755, 128.3], [0.76, 135.2]] },
    { k: 2.6, points: [[0.66, 25.7], [0.665, 28.1], [0.67, 31], [0.675, 33.7], [0.68, 36.6], [0.685, 39.7], [0.69, 43], [0.695, 46.6], [0.7, 50.5], [0.705, 54.5], [0.71, 58.6], [0.715, 62.9], [0.72, 67.5], [0.725, 72.1], [0.73, 77.2], [0.735, 82.3], [0.74, 87.7], [0.745, 93.4], [0.75, 99.1], [0.755, 104.9], [0.76, 110.9]] },
    { k: 2.7, points: [[0.6688, 22.5], [0.67, 23.5], [0.675, 26], [0.68, 28.4], [0.685, 31], [0.69, 33.7], [0.695, 36.8], [0.7, 40], [0.705, 43.3], [0.71, 46.9], [0.715, 50.6], [0.72, 54.4], [0.725, 58.3], [0.73, 62.6], [0.735, 67], [0.74, 71.7], [0.745, 76.4], [0.75, 81.4], [0.755, 86.5], [0.76, 91.7]] },
    { k: 2.8, points: [[0.6853, 24.7], [0.69, 26.7], [0.695, 29.2], [0.7, 31.9], [0.705, 34.8], [0.71, 37.8], [0.715, 41], [0.72, 44.1], [0.725, 47.5], [0.73, 51.2], [0.735, 54.9], [0.74, 58.9], [0.745, 63.1], [0.75, 67.4], [0.755, 71.8], [0.76, 76.5]] },
    { k: 2.9, points: [[0.7005, 25.8], [0.705, 28.1], [0.71, 30.6], [0.715, 33.2], [0.72, 36.1], [0.725, 39], [0.73, 42], [0.735, 45.3], [0.74, 48.7], [0.745, 52.4], [0.75, 56.1], [0.755, 60.1], [0.76, 63.8]] },
    { k: 3, points: [[0.7152, 27.1], [0.72, 29.6], [0.725, 32.1], [0.73, 34.8], [0.735, 37.8], [0.74, 40.7], [0.745, 43.8], [0.75, 47.1], [0.755, 50.5], [0.76, 54]] },
    { k: 3.1, points: [[0.7296, 28.9], [0.73, 29.3], [0.735, 31.4], [0.74, 34.1], [0.745, 36.9], [0.75, 39.8], [0.755, 42.7], [0.76, 45.9]] },
    { k: 3.2, points: [[0.743, 30], [0.745, 30.9], [0.75, 33.6], [0.755, 36.3], [0.76, 39.2]] },
    { k: 3.3, points: [[0.7564, 31.4], [0.76, 33.6]] },  ];
  const N_MIN = 0.66, N_MAX = 0.76, B_MAX = 4500, FIRST_VERTICAL = 2.7;
  const VERTICALS = CURVES.filter((c) => c.k >= FIRST_VERTICAL).map((c) => ({ k: c.k, n: c.points[0][0], top: c.points[0][1] }));
  const WALL_SHARE = 0.3, RETURN_PERIOD = 1;

  // Таблиця 18: коефіцієнт ризику kR.
  const RISK = [
    { id: "eaves", category: "I", kr: 1, text: "Скатна покрівля з карнизним водостічним жолобом" },
    { id: "flat", category: "I", kr: 1, text: "Плоска покрівля (нахил до 10 %)" },
    { id: "overflow", category: "II", kr: 1.5, text: "Карнизний жолоб, перелив з якого може створити незручності" },
    { id: "valley", category: "II", kr: 1.5, text: "Скатна покрівля з розжолобком або парапетним жолобом" },
    { id: "protected", category: "II", kr: 1.5, text: "Будь-яка покрівля, якщо потрібен додатковий захист будівлі" },
    { id: "glass", category: "II", kr: 1.5, text: "Покрівля зі скла" },
    { id: "inflow", category: "III", kr: 2, text: "Скатна покрівля з жолобом, вода з якої може потрапити в будівлю" },
    { id: "special", category: "IV", kr: 3, text: "Підвищений захист: операційна, особливе комунікаційне обладнання, речовини, токсичні при намоканні, видатні витвори мистецтва тощо" },
  ];
  // Таблиця 17: найбільша витрата на водостічний стояк.
  const RISERS = [[85, 10], [100, 20], [150, 50], [200, 80]];

  // Лінійно між вузлами; поза вузлами значення немає.
  function between(points, x) {
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      if (x >= x0 && x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return null;
  }

  // K за рисунком 1 без виходу за його межі. mode: isolines — між двома ізолініями; vertical — внизу, де K залежить лише від n;
  // transition — між вертикалями й найнижчою кривою; top — вище ізолінії 1,0. Якщо K не визначено: exact і value дорівнюють null.
  function findK(B, n) {
    const none = (reason) => ({ value: null, exact: null, mode: null, reason });
    if (!Number.isFinite(B) || !Number.isFinite(n) || B < 0) return none("input");
    if (n < N_MIN) return none("n-low");
    if (n > N_MAX) return none("n-high");
    if (B > B_MAX) return none("b-high");
    const found = (exact, mode, more) => ({ value: Math.round(exact * 100 + 1e-9) / 100, exact, mode, reason: null, ...more });
    // Ізолінії, що є над цим n, від найнижчої (найбільше K) до найвищої (K = 1,0).
    const lines = CURVES.map((c) => ({ k: c.k, B: between(c.points, n) })).filter((x) => x.B !== null).reverse();
    const lowest = lines[0], highest = lines[lines.length - 1];
    if (B >= highest.B) return found(highest.k, "top", { near: [highest] });
    if (B < lowest.B) {
      if (n < VERTICALS[0].n) return none("corner");
      const limit = between(VERTICALS.map((v) => [v.n, v.top]), n) ?? VERTICALS[VERTICALS.length - 1].top;
      const cap = between(VERTICALS.map((v) => [v.n, v.k]), n) ?? VERTICALS[VERTICALS.length - 1].k;
      if (B <= limit || lowest.B <= limit) return found(cap, "vertical", { limit });
      return found(cap + (lowest.k - cap) * (B - limit) / (lowest.B - limit), "transition", { limit, near: [lowest] });
    }
    const i = lines.findIndex((x, j) => j > 0 && B <= x.B), low = lines[i - 1], high = lines[i];
    return found(low.k + (high.k - low.k) * (B - low.B) / (high.B - low.B), "isolines", { near: [low, high] });
  }

  const catchment = (roofArea, wallArea) => roofArea + WALL_SHARE * wallArea; // п. 22.1.12
  const parameterB = (length, slope, q20) => 100 * length ** 2 / (slope * q20 ** 1.5); // формула (23), I у відсотках
  const intensity = (K, q20) => K * q20 / 10000; // формула (22)
  const runoff = (kr, F, r) => kr * F * r; // формула (21)

  // Одна водозбірна зона. Площі в м², довжина в м, ухил у %, q20 у л/(с·га); результат Q у л/с.
  function calculate({ roofArea, wallArea, length, slope, kr, q20, n }) {
    const F = catchment(roofArea, wallArea), B = parameterB(length, slope, q20), k = findK(B, n);
    const r = k.value === null ? null : intensity(k.value, q20);
    return { F, B, k, r, Q: r === null ? null : runoff(kr, F, r) };
  }

  // Воронки: рівномірний розподіл між ними є припущенням, продуктивність лише з паспорта.
  function checkInlets(Q, count, capacity) {
    if (count === null && capacity === null) return { state: "none" };
    if (Q === null) return { state: "no-flow" };
    const needed = capacity === null ? null : Math.max(1, Math.ceil(Q / capacity - 1e-9)), load = count === null ? null : Q / count;
    if (capacity === null) return { state: "no-passport", load, needed };
    if (count === null) return { state: "no-count", load, needed };
    return { state: load <= capacity * (1 + 1e-9) ? "ok" : "bad", load, needed };
  }
  // ЯДРО: кінець

  /* ---------- Показ чисел ---------- */

  const fmt = (x, digits = 2) => x.toLocaleString("uk-UA", { maximumFractionDigits: digits }).replace("-", "−");
  const sig = (x, digits = 6) => Number(x.toPrecision(digits)).toLocaleString("uk-UA", { maximumFractionDigits: 10 }).replace("-", "−");
  const k1 = (x) => x.toLocaleString("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const k2 = (x) => x.toLocaleString("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Чому K не визначено.
  function whyNoK(reason, B, n) {
    if (reason === "n-low") return `n = ${fmt(n, 3)} менше за ${fmt(N_MIN)}, з якого починається графік.`;
    if (reason === "n-high") return `n = ${fmt(n, 3)} більше за ${fmt(N_MAX)}, на якому закінчується графік.`;
    if (reason === "b-high") return `B = ${sig(B, 4)} більше за ${B_MAX}, на якому закінчується графік. Поділіть покрівлю на зони з коротшим шляхом стоку або перевірте ухил.`;
    if (reason === "corner") return `За n = ${fmt(n, 3)} і B = ${sig(B, 3)} точка лежить лівіше від ізолінії 2,7. K тут десь між 2,6 і 2,7, але точного значення графік не дає.`;
    return "Перевірте вихідні дані.";
  }
  // Як K зчитано з графіка.
  function howK(k, n) {
    if (k.mode === "isolines") return `між ізолініями K = ${k1(k.near[0].k)} (B = ${sig(k.near[0].B, 4)}) і K = ${k1(k.near[1].k)} (B = ${sig(k.near[1].B, 4)}) за n = ${fmt(n, 3)}`;
    if (k.mode === "vertical") return `між вертикальними ізолініями внизу графіка (B до ${sig(k.limit, 3)}), де K залежить лише від n`;
    if (k.mode === "transition") return `між вертикальними ділянками (B = ${sig(k.limit, 3)}) та ізолінією K = ${k1(k.near[0].k)} (B = ${sig(k.near[0].B, 4)})`;
    return `вище ізолінії K = 1,0, де на графіку позначено K = 1,0`;
  }

  // Ізолінії, між якими зчитано K: їх виділено на графіку.
  function nearLines(k, n) {
    if (k.mode !== "vertical" && k.mode !== "transition") return (k.near ?? []).map((x) => x.k);
    const i = VERTICALS.findIndex((v) => v.n > n);
    return (i < 0 ? VERTICALS.slice(-1) : VERTICALS.slice(i - 1, i + 1)).map((v) => v.k);
  }

  // Застереження зони: ті самі тексти на екрані й у PDF. id сталий, state: ok, warn, bad або info.
  function notesOf({ input, result, risk, inlets, manual }) {
    const list = [], add = (id, state, text) => list.push({ id, state, text });
    if (result.k.value === null) add("k-undefined", "bad", `Поза межами графіка: K не визначено, тому витрату не пораховано. ${whyNoK(result.k.reason, result.B, input.n)}`);
    if (result.k.mode === "vertical") add("k-vertical", "info", `B = ${sig(result.B, 3)} потрапляє в нижню частину графіка, де ізолінії вертикальні. Поки B не більше за ${sig(result.k.limit, 3)}, довжина стоку й ухил на витрату не впливають.`);
    if (risk?.id === "flat" && input.slope > 10) add("flat-slope", "warn", `Вибрано плоску покрівлю, а ухил ${sig(input.slope, 4)} %. Таблиця 18 називає плоскою покрівлю з нахилом до 10 %.`);
    if (input.slope < 0.5) add("slope-small", "warn", `Ухил ${sig(input.slope, 3)} % дуже малий. Перевірте, чи введено його саме у відсотках: 2 % записують як 2, а не 0,02.`);
    if (manual) add("rain-manual", "warn", "Параметри дощу введено вручну, це не дані таблиці А.1. Підтвердьте їх джерелом.");
    const { count, capacity } = input, check = result.inlets;
    if (count === 1) add("inlet-single", "warn", "Одна воронка. За п. 22.1.5 в одному розжолобку плоскої покрівлі треба не менше двох. Виняток: одна воронка на секцію житлового або громадського будинку, якщо вона пропускає всю розрахункову витрату.");
    if (check.state === "ok") add("inlets", "ok", `На одну воронку припадає ${fmt(check.load)} л/с за рівномірного розподілу, за паспортом до ${fmt(capacity)} л/с. Рівномірність є припущенням, фактичного розподілу не перевірено.`);
    if (check.state === "bad") add("inlets", "bad", `На одну воронку припадає ${fmt(check.load)} л/с за рівномірного розподілу, а за паспортом до ${fmt(capacity)} л/с. Потрібно щонайменше ${check.needed}.`);
    if (check.state === "no-count") add("inlets", "warn", `Кількість воронок не введено. За паспортною продуктивністю ${fmt(capacity)} л/с потрібно щонайменше ${check.needed}, якщо витрата розподілиться рівномірно.`);
    if (check.state === "no-passport") add("inlets", "warn", `Воронки не перевірено: потрібні паспортні дані. На одну припадає ${fmt(check.load)} л/с, якщо витрата розподілиться рівномірно.`);
    if (check.state === "no-flow" ) add("inlets", "warn", "Воронки не перевірено: витрату зони не визначено.");
    if ((check.state === "ok" || check.state === "bad") && !inlets) add("inlet-document", "warn", "Не вказано тип воронки або документ, з якого взято продуктивність.");
    return list;
  }

  /* ---------- Графік ---------- */

  // Шкала B має три масштаби, як на рисунку ДБН: 0–200, 200–1000, 1000–4500. Висоти частин узято з рисунка.
  const PARTS = [[0, 200, 502], [200, 1000, 339], [1000, 4500, 234]], TALL = 1075;
  const shareOfB = (B) => { let done = 0; for (const [from, to, size] of PARTS) { if (B <= to) return (done + size * (B - from) / (to - from)) / TALL; done += size; } return 1; };
  const bOfShare = (share) => { let done = 0; for (const [from, to, size] of PARTS) { if (share * TALL <= done + size) return from + (to - from) * Math.max(0, share * TALL - done) / size; done += size; } return B_MAX; };

  const LAYOUT = {
    full: { left: 50, top: 26, w: 640, h: 790, right: 64, bottom: 44, step: 1, ticks: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500], n: 1 },
    small: { left: 42, top: 24, w: 380, h: 350, right: 44, bottom: 36, step: 2, ticks: [0, 50, 100, 150, 200, 400, 600, 800, 1000, 2000, 3000, 4000], n: 2 },
  };
  const layout = (kind) => { const g = LAYOUT[kind]; return { ...g, width: g.left + g.w + g.right, height: g.top + g.h + g.bottom, x: (n) => g.left + g.w * (n - N_MIN) / (N_MAX - N_MIN), y: (B) => g.top + g.h * (1 - shareOfB(B)),
    n: (x) => N_MIN + (x - g.left) / g.w * (N_MAX - N_MIN), B: (y) => bOfShare(1 - (y - g.top) / g.h) }; };

  // points: [{ n, B, label, near }]. Точку поза графіком не малюємо.
  function graph(kind, points = [], labels = true) {
    const g = layout(kind), at = (n, B) => `${g.x(n).toFixed(1)} ${g.y(B).toFixed(1)}`;
    const near = new Set(points.flatMap((p) => p.near ?? []));
    const grid = g.ticks.map((b) => `<path class="${b === 200 || b === 1000 ? "break" : "grid"}" d="M${at(N_MIN, b)}H${g.left + g.w}"/><text x="${g.left - 6}" y="${(g.y(b) + 4).toFixed(1)}" text-anchor="end">${b}</text>`).join("")
      + Array.from({ length: 11 }, (_, i) => N_MIN + i / 100).map((n, i) => `<path class="grid" d="M${at(n, 0)}V${g.top}"/>${i % g.n ? "" : `<text x="${g.x(n).toFixed(1)}" y="${g.top + g.h + 17}" text-anchor="middle">${k2(n)}</text>`}`).join("");
    // Підписи K біля правого краю розсуваємо, щоб вони не накладалися.
    const labelY = [];
    CURVES.forEach((c, i) => { labelY.push(i % g.step ? null : Math.max(g.y(c.points.at(-1)[1]) + 4, Math.max(...labelY.filter((y) => y !== null), 0) + 12)); });
    const lines = CURVES.map((c, i) => {
      // Межі масштабів 200 і 1000 додаємо окремими точками: там крива на рисунку має злам.
      const path = c.points.flatMap(([n, B], j) => {
        const [n0, B0] = c.points[j - 1] ?? [n, B];
        return [...[200, 1000].filter((b) => B0 < b && B > b).map((b) => [n0 + (n - n0) * (b - B0) / (B - B0), b]), [n, B]];
      });
      const vertical = c.k >= FIRST_VERTICAL ? `M${at(c.points[0][0], 0)}L` : "M";
      const label = labels && i % g.step === 0 ? `<text class="k${near.has(c.k) ? " near" : ""}" x="${g.left + g.w + 6}" y="${labelY[i].toFixed(1)}">${k1(c.k)}</text>` : "";
      return `<path class="line${near.has(c.k) ? " near" : ""}" d="${vertical}${path.map(([n, B]) => at(n, B)).join("L")}"/>${label}`;
    }).join("");
    const inside = points.filter((p) => p.n >= N_MIN && p.n <= N_MAX && p.B >= 0 && p.B <= B_MAX);
    const marks = inside.map((p) => {
      const x = g.x(p.n), y = g.y(p.B), left = x > g.left + g.w * 0.72;
      return `<path class="guide" d="M${g.left} ${y.toFixed(1)}H${x.toFixed(1)}V${g.top + g.h}"/><circle class="point" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5"/>${p.label ? `<text class="name" x="${(x + (left ? -10 : 10)).toFixed(1)}" y="${(y - 9).toFixed(1)}" text-anchor="${left ? "end" : "start"}">${p.label}</text>` : ""}`;
    }).join("");
    return `<svg class="kgraph" viewBox="0 0 ${g.width} ${g.height}" role="img" aria-label="Графік залежності K від B та n, рисунок 1 ДБН В.2.5-64">${grid}<path class="frame" d="M${g.left} ${g.top}H${g.left + g.w}V${g.top + g.h}H${g.left}Z"/>${lines}`
      + `<text class="axis" x="${g.left - 6}" y="${g.top - 9}" text-anchor="end">B</text><text class="axis" x="${g.left + g.w + 6}" y="${g.top - 9}">K</text><text class="axis" x="${g.left + g.w}" y="${g.top + g.h + 32}" text-anchor="end">n</text>${marks}<g class="cross"></g></svg>`;
  }

  return Object.freeze({ METHOD_VERSION, CURVES, VERTICALS, N_MIN, N_MAX, B_MAX, WALL_SHARE, RETURN_PERIOD, RISK, RISERS, findK, calculate, checkInlets, catchment, parameterB, intensity, runoff, notesOf, whyNoK, howK, nearLines, fmt, sig, k1, k2, graph, layout });
})();
