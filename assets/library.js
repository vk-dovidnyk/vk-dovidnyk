/* «Моя бібліотека»: формат каталогу, сховище браузера й пошук. Тут немає нічого про вигляд сторінки,
   тому майбутній особистий кабінет зможе замінити сховище, не чіпаючи формату й пошуку.
   Опис формату: docs/LIBRARY_CATALOG_FORMAT.md. */
(() => {
  "use strict";
  const LIMITS = { bytes: 5 * 1024 * 1024, items: 20000, text: 1000, list: 50 };
  const VALIDITY = ["", "valid", "invalid", "replaced", "draft", "unknown"];
  const EDITION = ["", "unverified", "details", "official", "discrepancies", "needs-review"];
  const ACCESS = ["", "public", "team", "private", "restricted"];

  class CatalogError extends Error {}

  /* ---------- Посилання ---------- */

  function https(value) {
    let url;
    try { url = new URL(value); } catch { return null; }
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  }
  // Документи: лише Google Диск. Чужий файл каталогу не має змоги повести на сторонній сайт.
  const driveUrl = (value) => { const url = https(value); return url && ["drive.google.com", "docs.google.com"].includes(url.hostname) ? url.href : ""; };
  // Офіційне джерело: лише державні сайти України.
  const officialUrl = (value) => { const url = https(value); return url && url.hostname.endsWith(".gov.ua") ? url.href : ""; };
  // Без прямого посилання відкриваємо пошук Диска за назвою файла.
  const documentUrl = (item) => item.driveUrl || "https://drive.google.com/drive/search?q=" + encodeURIComponent(`title:"${item.fileName.replace(/"/g, " ")}"`);

  /* ---------- Читання файла ---------- */

  function isDate(value) {
    const day = typeof value === "string" && /^(\d{4}-\d\d-\d\d)(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d))?$/.exec(value);
    // Дати на кшталт 2026-02-31 браузер мовчки переносить на березень, тому звіряємо день.
    return !!day && !Number.isNaN(Date.parse(value)) && new Date(day[1]).toISOString().startsWith(day[1]);
  }

  // Повертає { catalog, raw, rejected }: перевірені записи для показу, початковий вміст для резервного файла й кількість відкинутих посилань.
  function parse(text) {
    let raw;
    try { raw = JSON.parse(text); } catch { throw new CatalogError("Файл пошкоджений або це не каталог бібліотеки."); }
    return read(raw);
  }
  function read(raw) {
    if (raw?.format !== "vk-library") throw new CatalogError("Це не файл каталогу бібліотеки.");
    if (raw.version !== 1) throw new CatalogError("Каталог має іншу версію формату, ця сторінка її не читає.");
    if (typeof raw.libraryId !== "string" || !raw.libraryId.trim() || raw.libraryId.length > LIMITS.text) throw new CatalogError("У каталозі немає позначки бібліотеки libraryId.");
    if (!isDate(raw.createdAt)) throw new CatalogError("У каталозі немає дати створення.");
    if (!Array.isArray(raw.items) || !raw.items.length) throw new CatalogError("У каталозі немає жодного документа.");
    if (raw.items.length > LIMITS.items) throw new CatalogError(`У каталозі понад ${LIMITS.items} документів.`);
    let rejected = 0;
    const link = (value, check) => { if (value === undefined || value === null || value === "") return ""; const url = check(value); if (!url) rejected++; return url; };
    const ids = new Set();
    const items = raw.items.map((x, i) => {
      const fail = (why) => { throw new CatalogError(`Документ № ${i + 1} у каталозі: ${why}.`); };
      if (!x || typeof x !== "object" || Array.isArray(x)) fail("запис пошкоджено");
      const string = (key, required) => {
        const value = x[key] ?? "";
        if (typeof value !== "string" || value.length > LIMITS.text) fail(`неправильне поле ${key}`);
        if (required && !value.trim()) fail(`порожнє поле ${key}`);
        return value.trim();
      };
      const strings = (key) => {
        const value = x[key] ?? [];
        if (!Array.isArray(value) || value.length > LIMITS.list || value.some((t) => typeof t !== "string" || t.length > LIMITS.text)) fail(`неправильне поле ${key}`);
        return value.map((t) => t.trim()).filter(Boolean);
      };
      const one = (key, allowed) => { const value = string(key); if (!allowed.includes(value)) fail(`невідоме значення ${key}`); return value; };
      const date = (key) => { const value = x[key] ?? ""; if (value !== "" && !isDate(value)) fail(`неправильна дата ${key}`); return value; };
      const count = (key) => { const value = x[key] ?? null; if (value !== null && !(Number.isInteger(value) && value >= 0)) fail(`неправильне число ${key}`); return value; };
      const id = string("id", true);
      if (ids.has(id)) fail("повторюється id");
      ids.add(id);
      const year = string("year");
      if (year && !/^\d{4}$/.test(year)) fail("рік має складатися з чотирьох цифр");
      return {
        id, title: string("title", true), author: string("author"), code: string("code"), year, publisher: string("publisher"), language: string("language"),
        section: string("section", true), topics: strings("topics"), keywords: strings("keywords"),
        validity: one("validity", VALIDITY), validityCheckedAt: date("validityCheckedAt"), replacedBy: string("replacedBy"),
        edition: string("edition"), editionStatus: one("editionStatus", EDITION), editionCheckedAt: date("editionCheckedAt"), officialUrl: link(x.officialUrl, officialUrl),
        access: one("access", ACCESS), fileName: string("fileName", true), fileFormat: string("fileFormat"), pages: count("pages"), sizeBytes: count("sizeBytes"),
        driveUrl: link(x.driveUrl, driveUrl), note: string("note")
      };
    });
    const catalog = { libraryId: raw.libraryId.trim(), createdAt: raw.createdAt, folderUrl: link(raw.folderUrl, driveUrl), items };
    return { raw, catalog, rejected };
  }

  /* ---------- Сховище браузера ----------
     Один запис: { schema, raw, folderUrl, savedAt }. raw зберігаємо таким, яким він був у файлі: резервна копія тоді
     не губить полів, яких ця версія сторінки ще не знає. */

  const DB = "vk-dovidnyk-library", STORE = "library", KEY = "current";
  const database = () => new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function transact(mode, work) {
    const base = await database();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = base.transaction(STORE, mode), request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
      });
    } finally { base.close(); }
  }
  const storage = {
    load: () => transact("readonly", (s) => s.get(KEY)),
    save: ({ raw, folderUrl }) => transact("readwrite", (s) => s.put({ schema: 1, raw, folderUrl, savedAt: new Date().toISOString() }, KEY)),
    clear: () => transact("readwrite", (s) => s.delete(KEY))
  };

  // Резервний файл: той самий каталог разом із посиланням на теку, яке користувач міг додати на сторінці.
  const serialize = ({ raw, folderUrl }) => JSON.stringify(folderUrl ? { ...raw, folderUrl } : raw, null, 2) + "\n";

  /* ---------- Пошук ---------- */

  // Зводить написання до спільного вигляду: регістр, апостроф, и/і/ї/ы, е/є/ё/ьо, схожі латинські літери, різні тире.
  // at[i] вказує, з якого місця вихідного тексту взято i-й знак: це потрібно, щоб підсвітити знайдене.
  const SAME = { "і": "и", "ї": "и", "ы": "и", "є": "е", "э": "е", "ё": "е", "ґ": "г", "–": "-", "—": "-", "‑": "-", a: "а", b: "в", c: "с", e: "е", h: "н", i: "и", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };
  function fold(source) {
    let text = "";
    const at = [];
    for (let i = 0; i < source.length; i++) {
      const c = source[i].toLowerCase()[0];
      if (c === "ь" && source[i + 1]?.toLowerCase() === "о") { text += "е"; at.push(i++); continue; }
      if ("ьъ'’ʼ`\u0301".includes(c)) continue;
      text += SAME[c] ?? (/\s/.test(c) ? " " : c);
      at.push(i);
    }
    at.push(source.length);
    return { text, at };
  }
  const words = (query) => fold(query).text.split(" ").filter(Boolean);
  const searchText = (x) => fold([x.title, x.author, x.code, x.year, x.publisher, ...x.keywords].join(" \n ")).text;
  // Відрізки [початок, кінець) вихідного тексту, які збіглися зі словами запиту; без накладань.
  function matches(source, query) {
    const { text, at } = fold(source), found = [];
    for (const w of query) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) found.push([at[i], at[i + w.length]]);
    found.sort((a, b) => a[0] - b[0]);
    let end = 0;
    return found.filter(([from, to]) => from >= end && (end = to, true));
  }

  /* ---------- Порядок ---------- */

  const { compare } = new Intl.Collator("uk", { numeric: true, sensitivity: "base" });
  const VALIDITY_ORDER = ["valid", "draft", "unknown", "replaced", "invalid"];
  // Документи без потрібного відомого значення завжди в кінці, однакові впорядковано за назвою.
  const by = (key, order) => (a, b) => (key(a) === "") - (key(b) === "") || (key(a) !== "" && order(key(a), key(b))) || compare(a.title, b.title);
  const SORT = {
    title: by((x) => x.title, compare),
    author: by((x) => x.author, compare),
    newest: by((x) => x.year, (a, b) => b - a),
    oldest: by((x) => x.year, (a, b) => a - b),
    validity: by((x) => x.validity, (a, b) => VALIDITY_ORDER.indexOf(a) - VALIDITY_ORDER.indexOf(b))
  };

  window.VKLibrary = { CatalogError, LIMITS, parse, read, serialize, storage, driveUrl, documentUrl, words, searchText, matches, SORT };
})();
