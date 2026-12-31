const PRESETS = {
  village: { name: "Село, 1 000 жителів", consumers: [
    { type: "homes", name: "Житлова забудова", people: 1000, norm: 135, extra: 10, kd: 1.3, alpha: 1.3, graph: "auto" },
    { type: "object", name: "Молочна ферма", kind: "dairy", volume: 25 },
    { type: "object", name: "Дитячий садок", kind: "kinder", volume: 4 }],
    pumps: { mode: "steps", from: 22, to: 5, share: 1.5 }, fire: { high: false, inner: 0, time: 3, refill: true, count: null, outer: null }, tank: { single: true, repair: 8, other: 0 } },
  town: { name: "Селище, 5 000 жителів", consumers: [
    { type: "homes", name: "Житлова забудова", people: 5000, norm: 180, extra: 10, kd: 1.2, alpha: 1.3, graph: "auto" },
    { type: "plant", name: "Харчове підприємство", start: 8, shifts: [{ tech: 90, cold: 60, hot: 20, shower: 2.5 }, { tech: 60, cold: 40, hot: 10, shower: 1.5 }] },
    { type: "water", name: "Полив вулиць і зелені", volume: 120, spans: [[4, 7], [21, 0]] },
    { type: "object", name: "Лікарня", kind: "hospital", volume: 20 }],
    pumps: { mode: "steps", from: 22, to: 5, share: 2.5 }, fire: { high: true, inner: 5, time: 3, refill: true, count: null, outer: null }, tank: { single: false, repair: 8, other: 0 } },
  book: { name: "Місто з книги, 45 700 жителів", consumers: [
    { type: "homes", name: "Перша зона забудови", people: 20000, norm: 160, extra: 20, kd: 1.25, alpha: 1.3, graph: "auto" },
    { type: "homes", name: "Друга зона забудови", people: 25700, norm: 300, extra: 10, kd: 1.1, alpha: 1.2, graph: "auto" },
    { type: "plant", name: "Солодовий завод", start: 8, shifts: [{ tech: 513.4, cold: 80, hot: 30, shower: 3.2 }, { tech: 385, cold: 50, hot: 20, shower: 2.7 }, { tech: 385, cold: 40, hot: 20, shower: 2.7 }] },
    { type: "plant", name: "Прядильна фабрика", start: 9, shifts: [{ tech: 810, cold: 70, hot: 10, shower: 2.3 }, { tech: 810.1, cold: 50, hot: 10, shower: 2.2 }] },
    { type: "water", name: "Полив", volume: 656, spans: [[4, 9], [15, 0]] }],
    pumps: { mode: "steps", from: 22, to: 6, share: 2.2 }, fire: { high: true, inner: 6.25, time: 3, refill: true, count: null, outer: null }, tank: { single: false, repair: 8, other: 0 } },
};
