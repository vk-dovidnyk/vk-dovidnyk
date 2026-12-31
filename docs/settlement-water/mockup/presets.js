const PRESETS = {
  village: { name: "Село, 1 000 жителів", consumers: [
    { type: "homes", name: "Житлова забудова", people: 1000, norm: 135, extra: 10, kd: 1.3, alpha: 1.3, graph: "auto" },
    { type: "object", name: "Молочна ферма", kind: "dairy", volume: 25 },
    { type: "object", name: "Дитячий садок", kind: "kinder", volume: 4 }],
    pumps: { first: "all", on: 6, off: 22, mode: "steps", from: 22, to: 5, share: 1.5 }, fire: { high: false, inner: 0, time: 3, refill: true, area: 10, building: "a", volume: 10 }, least: { kd: 0.8, alpha: 0.5 }, tank: { single: true, repair: 8, other: 0 } },
  town: { name: "Селище, 5 000 жителів", consumers: [
    { type: "homes", name: "Житлова забудова", people: 5000, norm: 180, extra: 10, kd: 1.2, alpha: 1.3, graph: "auto" },
    { type: "plant", name: "Харчове підприємство", netNorm: 500, start: 8, shifts: [{ tech: 90, cold: 60, hot: 20, nets: 5 }, { tech: 60, cold: 40, hot: 10, nets: 3 }] },
    { type: "water", name: "Полив вулиць і зелені", volume: 120, spans: [[4, 7], [21, 0]] },
    { type: "object", name: "Лікарня", kind: "hospital", volume: 20 }],
    pumps: { first: "all", on: 6, off: 22, mode: "steps", from: 22, to: 5, share: 2.5 }, fire: { high: true, inner: 5, time: 3, refill: true, area: 10, building: "a", volume: 10 }, least: { kd: 0.8, alpha: 0.5 }, tank: { single: false, repair: 8, other: 0 } },
  plant: { name: "Лише підприємство", consumers: [
    { type: "plant", name: "Технологія заводу", netNorm: 500, start: 8, techMode: "own", periods: [[8, 17, 30], [17, 18, 12], [18, 0, 22]], shifts: [{ tech: 0, cold: 0, hot: 0, nets: 0 }] },
    ...["shop", "office", "canteen"].map((k) => ({ type: "building", name: SAMPLES[k].title, from: SAMPLES[k].title, kd: 1.2, alpha: 1.3, ...Core.readBuilding(SAMPLES[k].inputs, SAMPLES[k].entries) })),
    { type: "water", name: "Полив території", volume: 30, spans: [[4, 7], [21, 0]] }],
    pumps: { first: "all", on: 6, off: 22, mode: "steps", from: 0, to: 8, share: 1 }, fire: { high: false, inner: 5.2, time: 3, refill: true, area: 12, building: "b", volume: 18 }, least: { kd: 0.8, alpha: 0.5 }, tank: { single: false, repair: 8, other: 0 } },
  book: { name: "Місто з книги, 45 700 жителів", consumers: [
    { type: "homes", name: "Перша зона забудови", people: 20000, norm: 160, extra: 20, kd: 1.25, alpha: 1.3, graph: "auto" },
    { type: "homes", name: "Друга зона забудови", people: 25700, norm: 300, extra: 10, kd: 1.1, alpha: 1.2, graph: "auto" },
    { type: "plant", name: "Солодовий завод", netNorm: 375, start: 8, shifts: [{ tech: 513.4, cold: 80, hot: 30, nets: 8.57 }, { tech: 385, cold: 50, hot: 20, nets: 7.14 }, { tech: 385, cold: 40, hot: 20, nets: 7.14 }] },
    { type: "plant", name: "Прядильна фабрика", netNorm: 375, start: 9, shifts: [{ tech: 810, cold: 70, hot: 10, nets: 6 }, { tech: 810.1, cold: 50, hot: 10, nets: 6 }] },
    { type: "water", name: "Полив", volume: 656, spans: [[4, 9], [15, 0]] }],
    pumps: { first: "all", on: 6, off: 22, mode: "steps", from: 22, to: 6, share: 2.2 }, fire: { high: true, inner: 6.25, time: 3, refill: true, area: 10, building: "a", volume: 10 }, least: { kd: 0.8, alpha: 0.5 }, tank: { single: false, repair: 8, other: 0 } },
};
