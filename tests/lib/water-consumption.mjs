// Спільне для тестів водоспоживання: ядро поза браузером, таблиці бібліотеки й короткий запис вихідних даних.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import zlib from "node:zlib";

const root = new URL("../../", import.meta.url);
export const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/^\uFEFF/, "");
export const CORE = "assets/water-consumption-core.js";
// Без перетворення через JSON: поверхневі порівняння assert.deepEqual між різними контекстами не залежать від прототипів.
export const water = vm.runInThisContext(`(() => {${read(CORE)}\nreturn WaterConsumption;})()`, { filename: CORE });
export const files = () => Object.fromEntries(Object.entries(water.DATASETS).map(([key, x]) => {
  const text = read(`data/library/${x.file}`);
  return [key, key === "tables" ? JSON.parse(zlib.gunzipSync(Buffer.from(text.trim(), "base64"))) : text];
}));
export const data = water.createData(files());

let id = 0;
const next = () => `t${++id}`;
export const shift = (people, start = null, hours = null) => ({ people, start, hours });
export const consumer = (code, qty, more = {}) => ({ id: next(), kind: "consumer", code, title: "", qty, hours: null, start: null, shifts: [], basis: "U", n: { tot: null, hot: null, cold: null }, food: null, ...more });
export const custom = (qty, total, hot, hours, more = {}) => ({ ...consumer(null, qty), kind: "custom", name: "Власний", unit: "особа", total, hot, hours, source: "Технологічне завдання", factor: null, ...more });
export const fitted = (tot, hot = null, cold = null) => ({ basis: "N", n: { tot, hot, cold } });
export const cycle = (used, start = null, minutes = 45, together = null) => ({ used, start, minutes, together });
export const showers = (installed, cycles, more = {}) => ({ id: next(), kind: "showers", title: "", installed, cycles, q0: { ...water.SHOWER.q0 }, ...more });
export const watering = (code, area, times, more = {}) => ({ id: next(), kind: "watering", title: "", code, area, norm: 3, times, minutes: null, starts: [], daily: true, peak: true, ls: null, ...more });
export const pool = (volume, more = {}) => ({ id: next(), kind: "pool", title: "", volume, percent: 10, hours: 8, start: null, daily: true, peak: true, ls: null, fillHours: null, ...more });
export const fixtures = (building, counts) => ({ id: next(), kind: "fixtures", title: "", building, counts });
// Без specific діє основа, указана в самому записі (basis), як у режимі «окремо для кожного споживача».
export const calc = (items, { climate = "2", residential = "A6A9", heat = null, specific = "each", drain = null } = {}) => water.calculate({ climate: climate && { row: climate }, residential, specific, heat, drain, items }, data);
// Об'єкт із файла очікуваних значень: усі поля вихідних даних, як їх отримала незалежна програма.
export const solved = ({ climate, residential, specific = "each", heat = null, drain = null, items }) => calc(items, { climate, residential, specific, heat, drain });
