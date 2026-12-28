// Спільне для калькуляторів: формули в книжковому вигляді, рядок із головними числами, збереження відомості.
const Calc = (() => {
  const M = {
    i: (x) => `<mi>${x}</mi>`,
    m: (x) => `<mn>${x}</mn>`,
    o: (x) => `<mo>${x}</mo>`,
    t: (a, b) => `<msub><mi>${a}</mi><mtext>${b}</mtext></msub>`,
    n: (a, b) => `<msub><mi>${a}</mi><mn>${b}</mn></msub>`,
    f: (a, b) => `<mfrac><mrow>${a}</mrow><mrow>${b}</mrow></mfrac>`,
    p: (a, b) => `<msup><mrow>${a}</mrow><mrow>${b}</mrow></msup>`,
    r: (a) => `<msqrt><mrow>${a}</mrow></msqrt>`,
  };
  const equation = (f) => `<div class="eq"><math display="block">${f.eq}${M.o(",")}</math><span class="no">${f.no ? `(${f.no})` : ""}</span></div>`;
  const where = (list) => `<dl class="where">${list.map(([symbol, text], i) => `<div>${i ? "" : '<span class="de">де</span>'}<dt><math><mrow>${symbol.includes("<") ? symbol : M.i(symbol)}</mrow></math></dt><dd>— ${text}${i < list.length - 1 ? ";" : "."}</dd></div>`).join("")}</dl>`;
  const formulas = (list) => list.map((f) => (f.title ? `<h3>${f.title}</h3>` : "") + equation(f) + (f.where ? where(f.where) : "")).join("");

  const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Поки результат не на екрані (телефон, вузьке вікно), головні числа видно внизу.
  function quick(bar, result) {
    let seen = true, html = "";
    const show = () => { bar.hidden = seen || !html; bar.innerHTML = html; };
    new IntersectionObserver(([x]) => { seen = x.isIntersecting; show(); }, { rootMargin: "100000px 0px -120px" }).observe(result);
    return (text) => { html = text; show(); };
  }

  // Відомість у браузері. Ділянки, які зберегти не вдалося, лишаються на екрані до закриття сторінки й мають позначку.
  // Пошкоджені або недоступні для читання дані новим записом не затираються.
  // sheet — відомість розрахунку, відкритого з проєкту: вона живе в пам'яті сторінки, а сховище браузера не читається й не змінюється.
  function store(key, onChange, sheet = null) {
    if (sheet) return { list: () => [...sheet.records], isUnsaved: () => false, save(items) { sheet.save(items); onChange(); return true; }, problem: () => "" };
    let unsaved = [], damaged = null, damagedFound = false, readFailed = false, saveFailed = false;
    function read() {
      let raw;
      try { raw = localStorage.getItem(key); readFailed = false; } catch (e) { readFailed = true; return []; }
      if (raw === null) return [];
      try { const v = JSON.parse(raw); if (Array.isArray(v) && v.every((x) => x && typeof x === "object")) return v; } catch (e) { /* нижче */ }
      damaged = raw; damagedFound = true;
      return [];
    }
    return {
      list: () => [...read(), ...unsaved],
      isUnsaved: (x) => unsaved.includes(x),
      save(items) {
        const incomplete = readFailed, stored = read(), list = JSON.parse(JSON.stringify(items));
        let saved = false;
        try {
          if (incomplete || readFailed) throw new Error("Сховище не прочитано");
          if (damaged !== null) { localStorage.setItem(`${key}-damaged-${Date.now()}`, damaged); damaged = null; }
          localStorage.setItem(key, JSON.stringify(list));
          unsaved = []; saveFailed = false; saved = true;
        } catch (e) {
          unsaved = list.filter((x) => !stored.some((y) => y.id === x.id));
          saveFailed = stored.some((y) => { const x = list.find((x) => x.id === y.id); return !x || JSON.stringify(x) !== JSON.stringify(y); });
        }
        onChange();
        return saved;
      },
      problem() {
        const text = [];
        if (readFailed) text.push("Браузер не дав прочитати збережену відомість. Якщо в ній були записи, їх не показано, але й не видалено. Перевірте, чи дозволено цьому сайту зберігати дані, і перезавантажте сторінку.");
        if (damagedFound) text.push("Збережену раніше відомість не вдалося прочитати: її дані пошкоджено. Їх не видалено, вони лишилися в пам’яті цього браузера.");
        if (unsaved.length) text.push("Не вдалося зберегти відомість у браузері. Записи з позначкою «не збережено» доступні лише до закриття сторінки. Щоб не втратити їх, надрукуйте відомість у PDF.");
        else if (saveFailed) text.push("Не вдалося записати зміну відомості в браузері. Показано те, що збережено насправді.");
        return text.join(" ");
      },
    };
  }
  return { M, formulas, esc, quick, store };
})();
