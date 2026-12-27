// Перевірка сторінки калькулятора напірного водопроводу у справжньому браузері.
// Потрібен Playwright із Chromium. Запуск: node --test tests/water-pressure-page.test.mjs
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const file = new URL("../calculators/water-pressure.html", import.meta.url);
let browser, context, page, errors;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
beforeEach(async () => {
  await context?.close();
  context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  page = await context.newPage();
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(file.href);
});

// Заповнює поля так само, як користувач, і повертає показаний результат.
async function calculate(fields) {
  await page.evaluate((values) => {
    for (const [id, value] of Object.entries(values)) {
      const field = document.getElementById(id);
      field.value = String(value);
      if (field.value !== String(value)) throw new Error(`Немає значення ${value} у полі ${id}`);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, fields);
  assert.deepEqual(errors, []);
  return page.evaluate(() => ({
    status: document.getElementById("resultIntro").textContent,
    statusClass: document.getElementById("resultIntro").className,
    checks: [...document.querySelectorAll("#velocityCheck .velocity-check")].map((x) => ({ cls: x.classList[1], text: x.textContent })),
    metrics: Object.fromEntries([...document.querySelectorAll("#metrics .metric, #restMetrics .metric")].map((x) => [
      x.querySelector(".k").textContent,
      { value: Number(x.querySelector(".v").textContent.replace(/\s/g, "").replace(",", ".").replace("−", "-")), unit: x.querySelector(".u").textContent },
    ])),
    warnings: document.getElementById("warnings").textContent,
    info: document.getElementById("infoNotes").textContent,
  }));
}
// Витрата, л/с, для потрібної швидкості в трубі з внутрішнім діаметром ID, мм.
const flowFor = (v, ID) => (v * Math.PI * (ID / 1000) ** 2 / 4) * 1000;
const pe = (od, sdr, extra) => ({ material: "pe", peSdr: sdr, pipeSize: od, ...extra });
const steel = (extra) => ({ material: "steel", steelSeries: "electric", pipeSize: 200, steelWall: 6, ...extra });

// Зовнішній діаметр PE → умовний діаметр DN. Таблиця власника: ІНФО_ТРУБИ.xlsx, аркуш «Діаметри труб в дюйми».
const PE_DN = { 20: 15, 25: 20, 32: 25, 40: 32, 50: 40, 63: 50, 75: 65, 90: 80, 110: 90, 125: 100, 140: 125, 160: 150, 180: 160, 225: 200,
  250: 225, 280: 250, 315: 300, 400: 400, 500: 500, 630: 600, 800: 800, 1000: 1000, 1200: 1200 };
const PE_WITHOUT_DN = [200, 355, 450, 560, 710, 900];

test("PE: таблиця 36 перевіряється за умовним діаметром для всіх розмірів", async () => {
  const sizes = await page.evaluate(() => PE_DATA.map((x) => [x.od_mm, x.sdr]));
  assert.equal(sizes.length, 130);
  const bands = ["DN до 250 включно:", "DN від 250 до 800 включно:", "DN понад 800:"];
  for (const [od, sdr] of sizes) {
    const text = (await calculate({ ...pe(od, sdr), segmentUse: "pumpDischarge" })).checks[0].text;
    // Для розмірів без DN очікуваний рядок визначено за DN сусідніх розмірів; для PE 900 його немає.
    const dn = PE_DN[od] ?? { 200: 180, 355: 350, 450: 450, 560: 550, 710: 700, 900: NaN }[od];
    assert.deepEqual(bands.map((band) => text.includes("діє рядок " + band) || text.includes(", " + band)), [dn <= 250, dn >= 250 && dn <= 800, dn > 800], `PE ${od} SDR ${sdr}`);
    assert.equal(PE_WITHOUT_DN.includes(od), !(od in PE_DN), `PE ${od}`);
    const note = od in PE_DN ? `PE ${od} мм прийнято умовний діаметр DN ${dn} ` : `PE ${od} мм умовного діаметра в таблиці відповідності немає`;
    assert.ok(text.includes(note), `PE ${od} SDR ${sdr}`);
  }
});

test("PE 250 (DN 225): діє лише перший рядок таблиці 36", async () => {
  const ID = 250 - 2 * 14.8;
  for (const [segmentUse, v, cls] of [["pumpSuction", 0.7, "ok"], ["pumpSuction", 1.2, "bad"], ["pumpDischarge", 0.9, "ok"], ["pumpDischarge", 2.5, "bad"]]) {
    const r = await calculate({ ...pe(250, "17"), segmentUse, flow: flowFor(v, ID) });
    assert.equal(r.checks[0].cls, cls, `${segmentUse} ${v} м/с`);
  }
});

test("DN 250: екран, відомість і PDF показують той самий із трьох висновків", async () => {
  const pipes = [
    ["PE 280", pe(280, "17"), 280 - 2 * 16.6],
    ["сталь DN 250", { material: "steel", steelSeries: "electric", pipeSize: 250, steelWall: 6 }, 273 - 2 * 6],
  ];
  const titles = {
    ok: "Швидкість у межах таблиці 36 за обома трактуваннями",
    warn: "Неоднозначний результат за таблицею 36 для DN 250",
    bad: "Швидкість поза діапазоном таблиці 36 за обома трактуваннями",
  };
  const cases = {
    pumpSuction: [[0.5, "bad"], [0.7, "warn"], [0.9, "ok"], [1.2, "warn"], [1.6, "bad"]],
    pumpDischarge: [[0.7, "bad"], [0.9, "warn"], [1.5, "ok"], [2.5, "warn"], [3.1, "bad"]],
  };
  const explanation = "не дозволяє зробити однозначний висновок для DN 250 мм, потрібне нормативне уточнення";
  for (const [name, fields, ID] of pipes) {
    for (const [segmentUse, list] of Object.entries(cases)) {
      for (const [v, cls] of list) {
        const id = `${name}, ${segmentUse}, ${v} м/с`;
        const r = await calculate({ ...fields, segmentUse, flow: flowFor(v, ID), localMode: "percent" });
        assert.equal(r.metrics["Швидкість v"].value, v, id);
        assert.equal(r.checks[0].cls, cls, id);
        assert.ok(r.statusClass.endsWith(cls), id);
        await page.click("#addRecord");
        const [row, cell, table, note] = await page.evaluate(() => {
          const tr = document.querySelector("#historyBody tr");
          const report = (mode) => { fillReport(mode); return document.getElementById("printReportRoot").textContent; };
          const result = [tr.textContent, tr.cells[6].className, report("table"), report("note")];
          saveHistory([]);
          return result;
        });
        assert.equal(cell, { ok: "", warn: "warn-value", bad: "bad-value" }[cls], id);
        const screen = r.checks[0].text.toLowerCase();
        for (const text of [screen, row.toLowerCase(), table.toLowerCase(), note.toLowerCase()]) {
          for (const [key, title] of Object.entries(titles)) assert.equal(text.includes(title.toLowerCase()), key === cls, `${id}: ${title}`);
          assert.equal(text.includes(explanation.toLowerCase()), cls === "warn", id);
        }
      }
    }
  }
});

test("насосна станція: вирішує лише таблиця 36, рекомендація не застосовується", async () => {
  const ID = 1020 - 2 * 10;
  const r = await calculate({ material: "steel", steelSeries: "electric", pipeSize: 1000, steelWallManual: 10, segmentUse: "pumpDischarge", flow: flowFor(3.5, ID) });
  assert.deepEqual(r.checks.map((x) => x.cls), ["ok", "info"]);
  assert.match(r.checks[1].text, /не застосовуються/);
});

test("звичайна мережа: рекомендація червона, але відокремлена від норми", async () => {
  for (const [v, cls] of [[0.59, "bad"], [1.5, "info"], [3.01, "bad"]]) {
    const r = await calculate(pe(110, "11", { flow: flowFor(v, 90) }));
    assert.match(r.checks[0].text, /^Норма ДБН: універсального інтервалу/);
    assert.match(r.checks[1].text, /^Рекомендація довідника/);
    assert.deepEqual(r.checks.map((x) => x.cls), ["info", cls], `${v} м/с`);
    if (cls === "bad") assert.match(r.status, /не порушення ДБН/);
  }
});

test("малі Re: попередження і позначка «орієнтовно», формула та сама", async () => {
  // Re, чи підтверджено застосовність, назва режиму
  for (const [Re, confirmed, label] of [[2000, false, "ламінарний"], [3000, false, "перехідний"], [5000, true, "турбулентний"]]) {
    const v = (Re * 1.307e-6) / 0.09;
    const r = await calculate(pe(110, "11", { flow: flowFor(v, 90) }));
    assert.equal(r.metrics["Число Рейнольдса Re"].unit, `${label} режим`);
    assert.equal(r.warnings.includes("не підтверджена"), !confirmed);
    assert.equal(r.metrics["Втрати на тертя Hтер"].unit.includes("орієнтовно"), !confirmed);
    if (!confirmed) assert.match(r.status, /орієнтовний/);
    const lambda = 0.01344 / (v * 0.09) ** 0.226 * (1.307 / 1.3) ** 0.226;
    assert.ok(Math.abs(r.metrics["Коефіцієнт опору λ"].value - lambda) < 1e-6);
  }
});

test("не нова сталь: типовий коефіцієнт 1, пояснення межі 1,2 м/с", async () => {
  for (const [v, row] of [[1.19, "v < 1,2"], [1.21, "v ≥ 1,2"]]) {
    const r = await calculate(steel({ steelState: "used_metal", flow: flowFor(v, 207) }));
    assert.equal(await page.inputValue("#conditionFactor"), "1");
    assert.ok(r.info.includes(`не нових труб за ${row} м/с`), row);
    assert.ok(!r.warnings.includes("коефіцієнт збільшення опору"));
  }
  const r = await calculate(steel({ steelState: "used_metal", conditionFactor: 1.5, flow: flowFor(1.1, 207) }));
  assert.match(r.warnings, /сам вік труби не є підставою/);
});

test("помилкові дані відхиляються", async () => {
  const cases = [{ flow: "" }, { flow: -1 }, { length: 0 }, { localMode: "zeta", zeta: -5 }, { idMode: "manual", manualId: 200 }, { idMode: "manual", manualId: "" },
    steel({ conditionFactor: 5 }), steel({ conditionFactor: 0.9 })];
  for (const fields of cases) {
    await page.reload();
    const r = await calculate(fields);
    assert.match(r.statusClass, /bad/, JSON.stringify(fields));
    assert.deepEqual(r.metrics, {}, JSON.stringify(fields));
  }
});

test("36 м³/год і 10 л/с дають однаковий результат", async () => {
  const a = await calculate({ flow: 10, flowUnit: "ls" });
  const b = await calculate({ flow: 36, flowUnit: "m3h" });
  assert.deepEqual(a.metrics, b.metrics);
});

test("PDF-звіт містить версії, дату й обидві перевірки швидкості", async () => {
  await calculate(pe(110, "11", { segment: "Тест", flow: flowFor(3000 * 1.307e-6 / 0.09, 90) }));
  await page.click("#addRecord");
  const version = await page.textContent("#calcVersion");
  assert.ok((await page.title()).includes(` v${version} `));
  assert.equal(await page.evaluate(() => CALC_VERSION), version);
  for (const mode of ["table", "note", "full"]) {
    const text = await page.evaluate((m) => { fillReport(m); return document.getElementById("printReportRoot").textContent; }, mode);
    assert.ok(text.includes(`Калькулятор: версія ${version}`), mode);
    assert.match(text, /Методика: версія \d/);
    assert.match(text, /Сформовано: \d\d\.\d\d\.\d{4}/);
    assert.ok(!/undefined|NaN/.test(text), mode);
    assert.match(text, /застосовність К\.1–К\.2/, mode);
    if (mode !== "table") {
      assert.ok(text.includes(`Розраховано у версії: ${version}`));
      assert.match(text, /Норма ДБН:[\s\S]*Рекомендація довідника:/);
    }
  }
});

test("старі записи насосної станції просять перерахунку, коли правило змінилося", async () => {
  const pipes = { "PE 250": pe(250, "17"), "PE 280": pe(280, "17"), "PE 110": pe(110, "11"), "PE 710": pe(710, "17"), "PE 900": pe(900, "17"), "сталь DN 250": { material: "steel", pipeSize: 250 } };
  // труба, версія запису (немає — до 0.4.0), чи потрібен перерахунок
  const cases = [["PE 280", undefined, true], ["PE 250", undefined, false], ["сталь DN 250", undefined, true],
    ["PE 280", "0.4.0", true], ["PE 250", "0.4.0", true], ["сталь DN 250", "0.4.0", false], ["PE 110", "0.4.0", false], ["PE 280", "0.4.1", false],
    ["PE 900", undefined, true], ["PE 900", "0.4.1", true], ["PE 900", "0.5.0", false], ["PE 710", "0.4.1", false]];
  for (const [name, version, outdated] of cases) {
    await page.evaluate(() => saveHistory([]));
    await page.reload();
    await calculate({ ...pipes[name], segmentUse: "pumpSuction", flow: 33 });
    await page.click("#addRecord");
    const texts = await page.evaluate((v) => {
      const history = getHistory();
      if (v) { history[0].calcVersion = v; if (v !== "0.5.0") history[0].methodVersion = v === "0.4.0" ? "1.0" : "1.1"; }
      else { delete history[0].calcVersion; delete history[0].methodVersion; delete history[0].reportData.velocity.checks; }
      saveHistory(history);
      fillReport("full");
      const root = document.getElementById("printReportRoot");
      return [document.getElementById("historyBody").textContent, root.querySelector(".table-page").textContent, root.querySelector(".note-page").textContent];
    }, version);
    for (const text of texts) assert.equal(text.includes("за старим правилом"), outdated, `${name}, версія ${version ?? "до 0.4.0"}`);
  }
});

test("сторінка вміщується в екран телефона й комп'ютера", async () => {
  for (const width of [390, 768, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await calculate(pe(280, "17", { segmentUse: "pumpSuction" }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} пікселів`);
  }
});

test("результат, схема і хід розрахунку оновлюються самі", async () => {
  await calculate(pe(125, "11", { segment: "В1–В2", flow: 12, length: 350, localMode: "percent", initialPressure: 45, elevationDifference: 6 }));
  assert.match(await page.locator("#scheme svg").getAttribute("aria-label"), /тиск на початку 45 м, втрати 8,884 м, тиск у кінці 30,116 м/);
  const texts = await page.locator("#scheme text").allTextContents();
  for (const x of ["В1", "В2", "L = 350 м", "підйом"]) assert.ok(texts.includes(x), x);
  assert.equal(await page.locator("#steps li").count(), 11);
  assert.match(await page.textContent("#steps"), /30,116 м вод\. ст\./);

  await page.fill("#flow", "40");
  assert.match(await page.locator("#scheme svg").getAttribute("aria-label"), /тиску в кінці бракує 36,195 м/);
  await page.fill("#flow", "");
  assert.equal(await page.locator("#scheme svg").count(), 0);
  assert.equal(await page.locator("#metrics .metric").count(), 0);
  assert.ok(!/Q =/.test(await page.textContent("#steps")), "старий хід розрахунку має зникнути");
  assert.ok(await page.isDisabled("#addRecord"));
  assert.deepEqual(errors, []);
});

test("підписи схеми не виходять за її межі", async () => {
  for (const width of [360, 390, 768, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    for (const extra of [{}, { flow: 40 }, { elevationDirection: "drop", elevationDifference: 20 }, { initialPressure: "" }, { initialPressure: 10, length: 900 }]) {
      await calculate(pe(125, "11", { flow: 12, length: 350, elevationDirection: "rise", initialPressure: 45, elevationDifference: 6, ...extra }));
      const out = await page.evaluate(() => {
        const box = document.querySelector("#scheme svg").getBoundingClientRect();
        return [...document.querySelectorAll("#scheme text")].filter((t) => { const r = t.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1; }).map((t) => t.textContent);
      });
      assert.deepEqual(out, [], `${width}: ${JSON.stringify(extra)}`);
    }
  }
});

test("у звіті лишається повна назва призначення ділянки", async () => {
  await calculate(pe(125, "11", { segmentUse: "pumpSuction", flow: 12 }));
  await page.click("#addRecord");
  const text = await page.evaluate(() => { fillReport("note"); return document.getElementById("printReportRoot").textContent; });
  assert.ok(text.includes("Насосна станція водопостачання — всмоктувальна лінія (табл. 36)"));
});

test("приклад, рядок результату на телефоні та звіт без відомості", async () => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.click("#example");
  await page.evaluate(() => scrollTo(0, 0));
  assert.match(await page.textContent("#metrics"), /30,116/);
  const bottom = await page.evaluate(() => document.querySelector("#scheme svg").getBoundingClientRect().bottom);
  assert.ok(bottom < 768, "на ноутбуці головні числа й схему видно без прокручування");
  assert.ok(await page.isHidden("#quick"));

  const report = await page.evaluate(() => {
    let html = "";
    window.print = () => { html = document.getElementById("printReportRoot").textContent; };
    document.getElementById("currentReport").click();
    return html;
  });
  assert.match(report, /Позначення: В1–В2[\s\S]*30,116 м вод\. ст\./);
  assert.equal(await page.evaluate(() => getHistory().length), 0, "звіт не має додавати ділянку до відомості");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForSelector("#quick:not([hidden])");
  assert.match(await page.textContent("#quick"), /Тиск у кінці 30,116 м/);
  await page.fill("#flow", "40");
  assert.match(await page.textContent("#quick"), /−36,195 м/);
  await page.fill("#flow", "");
  assert.doesNotMatch(await page.textContent("#quick"), /\d/);
  assert.ok(await page.isDisabled("#currentReport"));
  await page.fill("#flow", "12");
  await page.locator("#metrics").scrollIntoViewIfNeeded();
  await page.waitForSelector("#quick", { state: "hidden" });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForSelector("#quick:not([hidden])");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForSelector("#quick", { state: "hidden" });
  assert.deepEqual(errors, []);
});

test("методика: формули з номерами й поясненням кожної літери", async () => {
  await page.evaluate(() => document.querySelectorAll(".docs details").forEach((d) => { d.open = true; }));
  assert.deepEqual(await page.locator(".eq .no").allTextContents(), ["(К.1)", "(К.2)", "(1)", "(2)", "(3)", "(4)", "(5)", "(6)"]);
  for (const width of [360, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    const wide = await page.evaluate(() => [...document.querySelectorAll(".eq")].filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    assert.equal(wide, 0, `${width} пікселів`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("місцеві втрати: застереження, коли їх пропущено, а не коли їх враховано за К.4", async () => {
  const skipped = await calculate(pe(125, "11", { flow: 12, localMode: "none" }));
  assert.match(skipped.statusClass, /warn/);
  assert.match(skipped.warnings, /Місцеві втрати не враховано/);
  const percent = await calculate({ localMode: "percent" });
  assert.match(percent.statusClass, /ok/);
  assert.equal(percent.warnings, "");
  assert.match(percent.info, /П\. К\.4 допускає/);
  const zeta = await calculate({ localMode: "zeta", zeta: 3 });
  assert.match(zeta.statusClass, /ok/);
});

test("на телефоні нижня панель не накриває поле, на яке перейшли клавіатурою", async () => {
  for (const [width, height] of [[360, 640], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.click("#example");
    await page.evaluate(() => { document.querySelectorAll(".more").forEach((d) => { d.open = true; }); scrollTo(0, 0); });
    await page.waitForSelector("#quick:not([hidden])");
    await page.locator("#segment").focus();
    const seen = new Set();
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(40);
      const [id, covered] = await page.evaluate(() => {
        const field = document.activeElement, quick = document.getElementById("quick");
        return [field.id, field !== quick && !quick.hidden && field.getBoundingClientRect().bottom > quick.getBoundingClientRect().top];
      });
      seen.add(id);
      assert.equal(covered, false, `${width}×${height}: ${id}`);
      await page.keyboard.press("Tab");
    }
    assert.ok(seen.has("material") && seen.has("localMode"));
  }
});

test("записка: книжкові формули цієї ділянки, пояснення літер і результати у висновку", async () => {
  const note = () => page.evaluate(() => {
    fillReport("current");
    const root = document.getElementById("printReportRoot");
    return { text: root.textContent, numbers: [...root.querySelectorAll(".eq .no")].map((x) => x.textContent), equations: [...root.querySelectorAll(".eq math")].map((x) => x.textContent), end: root.querySelector(".report-status").textContent };
  });
  const base = pe(125, "11", { segment: "В1–В2", flow: 12, length: 350, initialPressure: 45, elevationDifference: 6 });
  await calculate({ ...base, localMode: "percent" });
  let r = await note();
  assert.deepEqual(r.numbers, ["(К.1)", "(К.2)", "(1)", "(2)", "(3)", "(4)", "(5)", "(6)"]);
  assert.match(r.equations[5], /100/);
  assert.match(r.text, /відсоток за п\. К\.4/);
  assert.doesNotMatch(r.text, /сума коефіцієнтів місцевих опорів/);
  assert.doesNotMatch(r.text, /ІНФО_ТРУБИ|у л\/с автоматично|\^m/);
  for (const x of ["1,463 м/с", "22,072 м/км", "8,884 м", "30,116 м вод. ст."]) assert.ok(r.end.includes(x), x);
  await page.evaluate(() => document.fonts.ready);
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g).length, 1, "типова ділянка вміщується на одну сторінку");
  await calculate({ ...base, localMode: "zeta", zeta: 4 });
  r = await note();
  assert.match(r.equations[5], /ζ/);
  assert.match(r.text, /сума коефіцієнтів місцевих опорів/);
  await calculate({ ...base, initialPressure: "" });
  r = await note();
  assert.ok(!r.numbers.includes("(6)"));
  assert.match(r.end, /тиск у кінці не визначався/);
  await calculate({ ...base, flow: 40, localMode: "percent" });
  assert.match((await note()).end, /бракує: 36,195 м/);
});

test("записка зі старого збереженого запису не повторює формул і внутрішніх назв", async () => {
  await calculate(pe(125, "11", { flow: 12, localMode: "percent" }));
  await page.click("#addRecord");
  const text = await page.evaluate(() => {
    const history = getHistory(), d = history[0].reportData;
    history[0].calcVersion = "0.4.1";
    d.intermediateRows.find((x) => x[0] === "Джерело типорозміру")[1] = "Довідкова таблиця ІНФО_ТРУБИ.xlsx, аркуш «ПЕ труби»";
    delete d.sources; // до 0.5.1 джерела зберігалися розміткою в полі normative
    d.normative = "<p>Джерело гідравлічних параметрів: ДБН, рядок: Пластмасові.</p><p>К.1–К.2: Re=v·d/ν; λ=A₁(A₀+C/v)^m/d^m; i=(λ/d)·v²/(2g).</p><p>Баланс надлишкового тиску (якщо задано початковий тиск): Hкін.</p><p>Введену витрату у л/с автоматично переведено в л/с та м³/с. Швидкість перевірено за п. 11.8, таблиця 36.</p>";
    saveHistory(history);
    fillReport("note");
    return document.getElementById("printReportRoot").textContent;
  });
  assert.doesNotMatch(text, /ІНФО_ТРУБИ|\^m|Баланс надлишкового|автоматично переведено/);
  assert.match(text, /рядок: Пластмасові\.Швидкість перевірено за п\. 11\.8/);
});

test("статус пояснює, що звірено, а що ні", async () => {
  assert.ok(await page.isHidden(".mark-more div"));
  for (const width of [360, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await page.click(".mark-more summary");
    const box = await page.locator(".mark-more div").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${width} пікселів`);
    assert.match(await page.textContent(".mark-more div"), /Ще не звірено: розміри труб/);
    await page.click(".mark-more summary");
  }
});

test("згорнуті блоки показують значення, що впливають на результат", async () => {
  const now = () => page.locator(".more .now").allTextContents();
  await calculate(pe(125, "11", { flow: 12 }));
  assert.deepEqual(await now(), ["без перепаду · місцеві опори не враховано", "вода 10 °C · ID за розмірами труби"]);
  await calculate({ elevationDirection: "drop", elevationDifference: 2.5, localMode: "zeta", zeta: 1.5, waterTemp: "20", idMode: "manual", manualId: 100 });
  assert.deepEqual(await now(), ["кінець нижче на 2,5 м · Σζ = 1,5", "вода 20 °C · ID 100 мм вручну"]);
  await calculate(steel({ idMode: "calc", localMode: "percent", steelState: "used_metal", conditionFactor: 1.4 }));
  assert.deepEqual(await now(), ["кінець нижче на 2,5 м · місцеві втрати 15 %", "вода 20 °C · ID за розмірами труби · не нова сталь · коефіцієнт 1,4"]);
  await calculate({ waterTemp: "manual", nu: "0.000001307" });
  assert.match((await now())[1], /^ν = 1,307·10⁻⁶ м²\/с · /);
  await calculate({ nu: "" });
  assert.match((await now())[1], /^ν не введено · /);
  await page.click("#reset");
  assert.deepEqual(await now(), ["без перепаду · місцеві опори не враховано", "вода 10 °C · ID за розмірами труби"]);
});

test("помилка у згорнутому блоці розкриває його", async () => {
  assert.equal(await page.locator("#levelDetails").getAttribute("open"), null);
  const r = await calculate({ elevationDifference: "" , localMode: "zeta", zeta: -1 });
  assert.match(r.statusClass, /bad/);
  assert.ok(await page.isVisible("#zetaError"));
});

test("поля компактні на комп'ютері й зручні для пальця на телефоні", async () => {
  const heights = () => page.evaluate(() => [...document.querySelectorAll(".input-panel :is(input,select), #result .btn")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().height));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.click("#example");
  assert.ok(Math.max(...(await heights())) <= 38);
  const bottom = await page.evaluate(() => { scrollTo(0, 0); return document.querySelector(".input-panel").getBoundingClientRect().bottom; });
  assert.ok(bottom < 600, "усі основні поля вміщуються на перший екран ноутбука");
  for (const width of [1241, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const [data, result, cut] = await page.evaluate(() => {
      const w = (s) => document.querySelector(s).getBoundingClientRect().width, pen = document.createElement("canvas").getContext("2d");
      const cut = [...document.querySelectorAll(".input-panel select")].filter((e) => e.checkVisibility() && e.id !== "segmentUse").filter((e) => {
        const c = getComputedStyle(e);
        pen.font = `${c.fontSize} Onest`;
        return pen.measureText(e.selectedOptions[0].textContent).width > e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - 16;
      }).map((e) => e.id);
      return [w(".input-panel"), w("#result"), cut];
    });
    assert.ok(Math.abs(data - result) < 1, `${width}: дані й результат однакової ширини`);
    assert.deepEqual(cut, [], `${width}: вибране значення видно повністю`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(Math.min(...(await heights())) >= 44);
  assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById("flow")).fontSize)) >= 16);
});

const allTexts = () => page.evaluate(() => {
  fillReport("full");
  const root = document.getElementById("printReportRoot");
  const texts = { row: document.querySelector("#historyBody tr").textContent, table: root.querySelector(".table-page").textContent, note: root.querySelector(".note-page").textContent, intermediate: document.getElementById("intermediate").textContent };
  root.innerHTML = "";
  return texts;
});

test("PE 900 без умовного діаметра: розрахунок є, висновку за таблицею 36 немає", async () => {
  const main = "Нормативну перевірку швидкості за таблицею 36 не виконано: немає підтвердженої відповідності OD–DN";
  // Очікувані числа пораховано окремо на Python за К.1–К.2: ID 793,4 мм, ν = 1,307·10⁻⁶ м²/с, L = 1000 м.
  const fields = pe(900, "17", { flow: flowFor(1.8, 793.4), length: 1000, localMode: "percent" });
  let numbers;
  for (const segmentUse of ["external", "pumpSuction", "pumpDischarge"]) {
    const r = await calculate({ ...fields, segmentUse });
    numbers ??= r.metrics;
    assert.deepEqual(r.metrics, numbers, segmentUse);
    if (segmentUse === "external") {
      assert.match(r.status, /застережень немає/);
      assert.ok(!r.checks.some((x) => x.text.includes("36")));
      continue;
    }
    assert.equal(r.checks[0].cls, "warn");
    assert.match(r.statusClass, /warn/);
    assert.match(r.status, /не перевірено/);
    assert.ok(r.warnings.includes("Уточніть умовний діаметр"));
    await page.click("#addRecord");
    const texts = await allTexts();
    for (const [place, text] of Object.entries({ screen: r.checks[0].text, ...texts })) {
      assert.ok(text.toLowerCase().includes(main.toLowerCase()), place);
      assert.doesNotMatch(text, /у межах таблиці 36|поза діапазоном таблиці 36|Критерій (не )?виконано|за зовнішнім діаметром/i, place);
    }
    for (const place of ["row", "table"]) assert.ok(texts[place].includes("DN не визначено"), place);
    for (const place of ["note", "intermediate"]) assert.ok(texts[place].includes("не визначено (розміру PE 900 мм немає"), place);
    assert.doesNotMatch(texts.note, /Швидкість перевірено за п\. 11\.8/);
    await page.evaluate(() => { saveHistory([]); fillReport("current"); return document.fonts.ready; });
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
    assert.equal(pdf.match(/\/Type\s*\/Page\b/g).length, 1, "висновок не переходить на другу сторінку");
    await page.evaluate(() => { document.getElementById("printReportRoot").innerHTML = ""; });
  }
  assert.deepEqual([numbers["Швидкість v"].value, numbers["Гідравлічний ухил i"].value, numbers["Втрати на тертя Hтер"].value], [1.8, 2.585, 2.585]);
});

test("умовний діаметр PE і його джерело є у відомості, проміжних даних і записці", async () => {
  for (const [od, sdr, cell, full] of [[280, "17", "DN 250 · 280×16,6", "250 мм (таблиця відповідності DN–OD"], [200, "17", "DN не визначено · 200×11,9", "не визначено (розміру PE 200 мм немає"]]) {
    const r = await calculate(pe(od, sdr, { segmentUse: "pumpDischarge", flow: 40 }));
    if (od === 200) assert.match(r.checks[0].text, /від DN 160 до DN 200, а для них діє той самий рядок/);
    await page.click("#addRecord");
    await page.reload();
    await calculate(pe(od, sdr, { segmentUse: "pumpDischarge", flow: 40 }));
    const texts = await allTexts();
    for (const place of ["row", "table"]) assert.ok(texts[place].includes(cell), `${place}: ${cell}`);
    for (const place of ["note", "intermediate"]) assert.ok(texts[place].includes(full), `${place}: ${full}`);
    await page.evaluate(() => saveHistory([]));
  }
});

const KEY = "vk-water-pressure-history-v1";
const addSection = async (segment, flow) => { await calculate(pe(125, "11", { segment, flow })); await page.click("#addRecord"); };
const names = () => page.evaluate(() => getHistory().map((x) => x.segment));
const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]").map((x) => x.segment), KEY);
const breakStorage = () => page.evaluate(() => { window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException("повно", "QuotaExceededError"); }; });
const fixStorage = () => page.evaluate(() => { Storage.prototype.setItem = window.realSet; });

test("відомість: звичайне збереження переживає перезавантаження", async () => {
  await addSection("А", 10);
  assert.match(await page.textContent("#addState"), /збережено в браузері/);
  assert.ok(await page.isHidden("#historyState"));
  assert.ok(await page.isVisible("#historyStored"));
  await page.reload();
  assert.deepEqual(await names(), ["А"]);
  assert.equal(await page.textContent("#addState"), "");
});

test("відомість: помилка запису помітна й нічого не видаляє", async () => {
  await addSection("А", 10);
  await breakStorage();
  await addSection("Б", 11);
  await addSection("В", 12);
  assert.deepEqual(await names(), ["А", "Б", "В"]);
  assert.deepEqual(await stored(), ["А"]);
  assert.match(await page.textContent("#addState"), /не вдалося/);
  assert.doesNotMatch(await page.textContent("#addState"), /відомість збережено/);
  assert.match(await page.textContent("#historyState"), /Не вдалося зберегти відомість у браузері\..*лише до закриття сторінки/);
  assert.ok(await page.isHidden("#historyStored"));
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#historyBody tr")].map((x) => !!x.querySelector(".unsaved"))), [false, true, true]);
  // Незбережені ділянки потрапляють у звіт, а позначка браузера — ні.
  const table = (await page.evaluate(() => { fillReport("table"); const t = document.getElementById("printReportRoot").textContent; document.getElementById("printReportRoot").innerHTML = ""; return t; }));
  assert.ok(table.includes("В") && !table.includes("не збережено"));
  // Видалення збереженої ділянки без доступу до сховища не вдається, і це видно.
  await page.locator("[data-del]").nth(1).click();
  assert.deepEqual(await names(), ["А", "В"]);
  await page.locator("[data-del]").nth(0).click();
  assert.deepEqual(await names(), ["А", "В"]);
  // Коли сховище знову працює, наступна дія зберігає все.
  await fixStorage();
  await addSection("Г", 13);
  assert.deepEqual(await stored(), ["А", "В", "Г"]);
  assert.ok(await page.isHidden("#historyState"));
  await page.reload();
  assert.deepEqual(await names(), ["А", "В", "Г"]);
});

test("відомість: порожнє сховище з помилкою і пошкоджені дані", async () => {
  await breakStorage();
  await addSection("А", 10);
  assert.deepEqual([await names(), await stored()], [["А"], []]);
  assert.ok(await page.isVisible("#historyState"));
  for (const damaged of ['[{"id":1,"segment":"цінна', "{}", "[null]"]) {
    await page.reload();
    await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [KEY, damaged]);
    await page.reload();
    assert.match(await page.textContent("#historyState"), /не вдалося прочитати/);
    await addSection("Нова", 11);
    assert.deepEqual(await stored(), ["Нова"]);
    assert.ok(await page.evaluate((v) => Object.values(localStorage).includes(v), damaged), "копія пошкоджених даних лишилася");
    assert.deepEqual(errors, []);
  }
});

test("відомість: помилка читання помітна, збережені ділянки не затираються", async () => {
  await addSection("А", 10);
  // Сторінка відкривається, коли браузер не дає читати сховище, хоча запис у нього працює.
  await page.addInitScript(() => {
    const real = Storage.prototype.getItem;
    window.realGet = function (k) { return real.call(this, k); };
    Storage.prototype.getItem = () => { throw new DOMException("заборонено", "SecurityError"); };
  });
  await page.reload();
  const raw = () => page.evaluate((k) => JSON.parse(window.realGet.call(localStorage, k)).map((x) => x.segment), KEY);
  assert.match(await page.textContent("#historyState"), /не дав прочитати збережену відомість/);
  assert.ok(await page.isVisible("#historyState"));
  assert.ok(await page.isHidden("#historyStored"));
  assert.doesNotMatch(await page.textContent("#historyBody"), /Історія порожня/);
  assert.match(await page.evaluate(() => reportProblem("full")), /не дав прочитати/);

  await addSection("Б", 11);
  assert.deepEqual([await names(), await raw()], [["Б"], ["А"]]);
  assert.match(await page.textContent("#addState"), /не вдалося/);
  assert.equal(await page.locator("#historyBody .unsaved").count(), 1);
  const table = await page.evaluate(() => { fillReport("table"); const root = document.getElementById("printReportRoot"), t = root.textContent; root.innerHTML = ""; return t; });
  assert.match(table, /не дав прочитати/);
  assert.doesNotMatch(table, /наведено всі додані ділянки/);

  // «Очистити» прибирає лише те, що видно, а не ділянки, яких не показано.
  page.once("dialog", (d) => d.accept());
  await page.click("#clearHistory");
  assert.deepEqual([await names(), await raw()], [[], ["А"]]);

  // Читання запрацювало саме між складанням списку й записом: старі ділянки все одно цілі.
  await addSection("В", 12);
  await page.evaluate(() => { const list = getHistory(); Storage.prototype.getItem = window.realGet; saveHistory(list); });
  assert.deepEqual([await names(), await raw()], [["А", "В"], ["А"]]);
  await addSection("Г", 13);
  assert.deepEqual(await raw(), ["А", "В", "Г"]);
  assert.ok(await page.isHidden("#historyState"));
  assert.deepEqual(errors, []);
});
