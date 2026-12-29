"""Контрольні числа водоспоживання за ДБН В.2.5-64:2012 зі Зміною № 1, окремо від калькулятора.

Код калькулятора тут не використовується, метод навмисно інший: доба проходиться по хвилинах (1440 кроків), а не за
проміжками між подіями, і всі числа є точними дробами (Fraction), тому межі таблиць не залежать від похибки округлення.
Правила взято з паспорта calculators/data/water-consumption/METHOD_1.0.md, таблиці з data/library/.
Запуск із кореня репозиторію: python3 tests/reference/water_consumption_reference.py
Пише tests/data/water-consumption-reference.json: випадкові об'єкти зі сталим зерном і їхні результати.
"""
import base64
import csv
import gzip
import json
import random
from fractions import Fraction as F
from itertools import accumulate

LIB = "data/library/normative/dbn-v2-5-64-"
S = ("tot", "hot", "cold")
DAY = 1440


def rows(name):
    return list(csv.DictReader(open(f"{LIB}{name}.csv", encoding="utf-8-sig")))


def f(x):
    return None if x in (None, "") else F(str(x))


A12 = {int(r["code"]): r for r in rows("tables-a1-a2")}
KD = [(int(r["units_from"]), int(r["units_to"]), [f(r[k]) for k in ("kd_q_lt_10", "kd_q_10_15", "kd_q_15_20", "kd_q_20_30", "kd_q_30_80", "kd_q_gt_80")]) for r in rows("table-a4")]
KMIN = [(r["kmax"], f(r["kmin"])) for r in rows("table-1")]
_t = json.loads(gzip.decompress(base64.b64decode(open(f"{LIB}tables-a5-a9.json.gz.b64").read())), parse_float=str)
A5 = {k: ([F(n) for n in t["n"]], [F(q) for q in t["q"]], [[f(v) for v in r] for r in t["v"]]) for k, t in _t["a5"].items()}
A69U = [F(u) for u in _t["a6a9"]["u"]]
A69 = {k: [[f(v) for v in r] for r in t] for k, t in _t["a6a9"]["tables"].items()}
A69["250"][0][3] = F("9.35")  # надруковане в А.8 число для одного мешканця, лише для U = 1

PEOPLE = {"мешканець", "ліжко", "місце", "дитина", "учень/студент і викладач", "працівник", "працівник/зміну або 20 м² торговельної зали",
          "працівник/зміну", "хворий", "робоче місце/зміну", "людина", "відвідувач", "особа"}


def place(nodes, x):
    """Нижній і верхній вузли з частками; x у межах nodes."""
    for i, n in enumerate(nodes):
        if n == x:
            return [(i, F(1))]
        if n > x:
            part = (x - nodes[i - 1]) / (n - nodes[i - 1])
            return [(i - 1, 1 - part), (i, part)]
    raise ValueError(x)


def a5(kind, q, n):
    """(значення, причина) за таблицею А.5."""
    if q < 4:
        return None, "low"
    if q > 80:
        return None, "high"
    ns, qs, v = A5[kind]
    total = F(0)
    for i, a in place(ns, F(n)):
        for j, b in place(qs, q):
            if v[i][j] is None:
                return None, "empty"
            total += a * b * v[i][j]
    return total, None


def a69(norm, u):
    t = A69["150" if norm < 150 else str(int(norm))]
    if norm == 250 and 1 < u < 4:  # між 1 і 4 від числа з Excel
        t = [t[0][:3] + [F("0.35")] + t[0][4:]] + t[1:]
    return [sum(a * t[i][c] for i, a in place(A69U, F(u))) for c in range(6)]


def kd(q, n):
    col = 0 if q < 10 else 1 if q < 15 else 2 if q < 20 else 3 if q < 30 else 4 if q <= 80 else 5
    for lo, hi, k in KD:
        if lo <= n <= hi:
            return (k[col], None) if k[col] is not None else (None, "kd-empty")
    return None, "kd-count"


def kmin(k):
    nodes = [(F(a), b) for a, b in KMIN if not a.startswith(">")]
    if k > nodes[-1][0]:
        return KMIN[-1][1]
    return sum(w * nodes[i][1] for i, w in place([a for a, _ in nodes], k))


def minute(text):
    return None if text is None else int(text[:2]) * 60 + int(text[3:])


def norm(code, climate, own=None):
    r = A12[code]
    zone = "zone_1" if climate == "1" else "zones_2_4"
    k = f(r["factor_zones_3_4"]) if climate in "34" and r["table"] == "А.2" else F(1)
    tot = F(own) if own is not None and r["calc_type"] == "RANGE" else f(r[f"total_l_day_{zone}"])
    return tot * k, f(r[f"hot_l_day_{zone}"]) * k


def on(start, length, m):
    return start is None or (m - start) % DAY < length


def solve(case):
    climate, items = case["climate"], case["items"]
    users, baths, flows = [], [], []
    for x in items:
        if x["kind"] in ("consumer", "custom"):
            if x["kind"] == "consumer":
                (tot, hot), row = norm(x["code"], climate), A12[x["code"]]
                T0, unit, name = f(row["duration_h"]), row["unit"], row["consumer"]
                home = tot if row["calc_type"] == "A1" else None
            else:
                k = F(str(x["factor"] or 1))
                tot, hot, T0, unit, name, home = F(str(x["total"])) * k, F(str(x["hot"])) * k, None, x["unit"], x["name"], None
            shifts = x["shifts"] or [{"people": x["qty"], "start": x["start"], "hours": x["hours"]}]
            n = x["n"]
            users.append(dict(name=x["title"] or name, norm=dict(tot=tot, hot=hot, cold=tot - hot), home=home, byN=x["basis"] == "N",
                              group="N" if x["basis"] == "N" else "люди" if unit in PEOPLE else unit,
                              n=dict(tot=n["tot"], hot=n["tot"] if n["hot"] is None else n["hot"], cold=n["tot"] if n["cold"] is None else n["cold"]),
                              shifts=[(s["people"], minute(s["start"]), F(str(s["hours"])) if s["hours"] else T0) for s in shifts]))
        elif x["kind"] == "showers":
            tot, hot = norm(54, climate)
            baths.append(dict(name=x["title"], n=x["installed"], norm=dict(tot=tot, hot=hot, cold=tot - hot), q0={s: f(x["q0"][s]) for s in S},
                              cycles=[(c["used"], c["together"] or c["used"], minute(c["start"]), c["minutes"]) for c in x["cycles"]]))
        else:
            if x["kind"] == "watering":
                V, length, times = norm(x["code"], climate, x["norm"])[0] * F(str(x["area"])) / 1000, x["minutes"], x["times"]
                starts = [minute(s) for s in x["starts"]]
            else:
                V, length, times, starts = F(str(x["volume"])) * F(str(x["percent"])) / 100, F(str(x["hours"])) * 60, 1, [minute(x["start"])]
            flows.append(dict(name=x["title"], V=V, times=times, starts=starts if len(starts) == times and None not in starts else [None], length=length, daily=x["daily"], peak=x["peak"]))

    out = {"mean": {}, "max": {}, "average": {}, "intensity": {}, "volume": {}, "second": {}, "hour": {}, "min": {}}
    # Доба
    for s in S:
        total, best, lost = F(0), F(0), set()
        for g in sorted({u["group"] for u in users}):
            part = [u for u in users if u["group"] == g and u["norm"][s] > 0]
            if not part:
                continue
            Q = sum(u["norm"][s] * p / 1000 for u in part for p, _, _ in u["shifts"])
            if g == "N":
                hour = F(0)
                for u in part:
                    busy = sum(any(on(a, T * 60, m) for _, a, T in u["shifts"]) for m in range(DAY)) if all(a is not None for _, a, _ in u["shifts"]) else max(T for _, _, T in u["shifts"]) * 60
                    hour += sum(u["norm"][s] * p for p, _, _ in u["shifts"]) / (F(busy) / 60)
                count = sum(u["n"][s] for u in part)
            else:
                hour, count = sum(u["norm"][s] * p / T for u in part for p, _, T in u["shifts"]), sum(p for u in part for p, _, _ in u["shifts"])
            k, why = kd(hour / count, count)
            total += Q
            if k is None:
                lost.add(why)
            else:
                best += Q * k
        if baths:
            Q = sum(b["norm"][s] * c[0] / 1000 for b in baths for c in b["cycles"])
            work = sum(F(c[0] * c[3], 60) for b in baths for c in b["cycles"])
            total += Q
            best += Q * kd(Q * 1000 / work, sum(b["n"] for b in baths))[0]
        for w in flows:
            if w["daily"] and s != "hot":
                total += w["V"] * w["times"]
                best += w["V"] * w["times"]
        out["mean"][s], out["max"][s] = (total, set()), (best, lost)

    # Хвилини
    cache = {}

    def groups(m):
        key = tuple(tuple(on(a, T * 60, m) for _, a, T in u["shifts"]) for u in users)
        if key in cache:
            return cache[key]
        res = []
        for g in sorted({u["group"] for u, k in zip(users, key) if any(k)}):
            part = [(u, [x for x, y in zip(u["shifts"], k) if y]) for u, k in zip(users, key) if u["group"] == g and any(k)]
            r = {}
            homes = {u["home"] for u, _ in part}
            house = case["residential"] == "A6A9" and g == "люди" and len(homes) == 1 and None not in homes
            for i, s in enumerate(S):
                q = sum(u["norm"][s] * p / T / 1000 for u, sh in part for p, _, T in sh)
                if q == 0:
                    r[s] = (F(0), (F(0), None), (F(0), None))
                    continue
                n = sum(u["n"][s] if g == "N" else sum(p for p, _, _ in sh) for u, sh in part if u["norm"][s] > 0)
                if house:
                    t = a69(homes.copy().pop(), n)
                    ls, m3 = (t[i], None), (t[i + 3], None)
                else:
                    w = "cold" if s == "cold" else "total"
                    ls, m3 = a5(w + "_ls", q * 1000 / n, n), a5(w + "_m3h", q * 1000 / n, n)
                if ls[0] is not None and ls[0] < q / F("3.6"):
                    ls = None, "below"
                if m3[0] is not None and m3[0] < q:
                    m3 = None, "below"
                r[s] = (q, ls, m3)
            res.append(r)
        cache[key] = res
        return res

    for i, s in enumerate(S):
        mean, inten, sec, hours, vol, low, partial = [], [], [], [], [], [], []
        why_sec, why_hour = set(), set()
        for m in range(DAY):
            gs = groups(m)
            a = sum(g[s][0] for g in gs)
            q2 = sum(g[s][1][0] or 0 for g in gs)
            q3 = sum(g[s][2][0] or 0 for g in gs)
            why_sec |= {g[s][1][1] for g in gs} - {None}
            why_hour |= {g[s][2][1] for g in gs} - {None}
            if gs:  # спершу хвилини, де пораховано всі групи; якщо таких немає, часткове число за відомими групами
                (low if all(g[s][2][1] is None for g in gs) else partial).append(sum(g[s][0] * kmin(g[s][2][0] / g[s][0]) if g[s][0] and g[s][2][0] else 0 for g in gs))
            extra, rate = F(0), F(0)  # витрата за годину і об'єм за хвилину, що зводиться до години
            for b in baths:
                for used, together, start, length in b["cycles"]:
                    if on(start, length, m):
                        v = b["norm"][s] * used / 1000
                        extra += v * 60 / length
                        rate += v * min(F(60, length), F(1)) if start is None else v * 60 / length
                        q2 += b["q0"][s] * together
            if s != "hot":
                for w in flows:
                    for start in w["starts"] if w["peak"] else []:
                        if on(start, w["length"], m):
                            v = w["V"]
                            extra += v * 60 / w["length"]
                            rate += v * min(F(60) / w["length"], F(1)) if start is None else v * 60 / w["length"]
                            q2 += v / w["length"] * 60 / F("3.6")
            mean.append(a)
            inten.append(a + extra)
            sec.append(q2)
            hours.append(q3 + rate)
            vol.append(a + rate)

        def slide(x):
            p = [0, *accumulate(x + x[:60])]
            return max(p[k + 60] - p[k] for k in range(DAY)) / 60

        out["average"][s], out["intensity"][s] = (max(mean), set()), (max(inten), set())
        out["volume"][s] = slide(vol), set()
        out["second"][s], out["hour"][s] = (max(sec), why_sec), (slide(hours), why_hour)
        low = low or [x for x in partial if x > 0]
        out["min"][s] = (min(low), why_hour) if low else (None, why_hour)
    return {k: {s: [None if v[0] is None else float(v[0]), sorted(v[1])] for s, v in d.items()} for k, d in out.items()}


# ---------- Випадкові об'єкти ----------
R = random.Random(20261229)
CODES = [7, 8, 9, 13, 14, 15, 18, 20, 22, 25, 26, 27, 28, 31, 33, 35, 37, 39, 41, 46, 48, 50, 51, 52, 52, 52, 53, 53]


def clock():
    return f"{R.randrange(24):02d}:{R.choice((0, 0, 0, 15, 30, 45)):02d}"


def shifts():
    n = R.choice((1, 2, 2, 3))
    return [dict(people=R.choice((1, 5, 12, 40, 80, 100, 137, 250, 900)), start=clock(), hours=R.choice((None, 4, 6, 8, 8, 8, 12))) for _ in range(n)]


def fits(x):
    """Поливання однієї площі не накладаються, а сіток у роботі не більше, ніж установлено."""
    if x["kind"] == "watering":
        times, limit = [(minute(s), x["minutes"], 1) for s in x["starts"]], 1
    elif x["kind"] == "showers" and x["cycles"][0]["start"]:
        times, limit = [(minute(c["start"]), c["minutes"], c["used"]) for c in x["cycles"]], x["installed"]
    else:
        return True
    return all(sum(n for start, length, n in times if on(start, length, m)) <= limit for m in range(DAY))


def item(i):
    x = draft(i)
    while not fits(x):
        x = draft(i)
    return x


def draft(i):
    kind = R.choice(("consumer",) * 6 + ("custom", "showers", "showers", "watering", "pool"))
    base = dict(id=f"r{i}", kind=kind, title="" if kind in ("consumer", "custom") else f"{kind} {i}")
    if kind in ("consumer", "custom"):
        base.update(qty=R.choice((1, 7, 20, 60, 100, 333, 1500, 4000)), hours=None, start=None, shifts=[], basis="U", n=dict(tot=None, hot=None, cold=None), food=None)
        if R.random() < 0.6:
            base["shifts"] = shifts()
        elif R.random() < 0.3:
            base["start"] = clock()
        if R.random() < 0.4:
            n = R.choice((3, 10, 25, 60, 170))
            base.update(basis="N", n=dict(tot=n, hot=R.choice((None, max(1, n // 2))), cold=R.choice((None, n))))
        if kind == "consumer":
            base["code"] = R.choice(CODES + [1, 3, 4, 5, 6, 6])
            if not A12[base["code"]]["duration_h"]:  # T немає в таблиці: вводить користувач
                base["hours"] = 9
                for s in base["shifts"]:
                    s["hours"] = s["hours"] or 9
            if A12[base["code"]]["calc_type"] == "A1":
                base["shifts"], base["start"] = [], None
        else:
            total = R.choice((10, 60, 60, 120.5, 300))
            base.update(code=None, name=f"Власний {i}", unit=R.choice(("особа", "кг продукції", "зміна обладнання")), total=total, hot=R.choice((0, total / 2, total * 0.4)), source="ТЗ", factor=R.choice((None, None, 1.2)), hours=R.choice((5, 8, 10)))
            for s in base["shifts"]:
                s["hours"] = s["hours"] or 8
    elif kind == "showers":
        n, used = R.choice((4, 10, 12, 30)), 0
        base.update(installed=n, q0=dict(tot=0.2, hot=0.14, cold=0.14), cycles=[])
        many = R.choice((1, 1, 2, 3))
        for _ in range(many):
            used = R.choice((n, n, max(1, n // 2)))
            base["cycles"].append(dict(used=used, start=clock() if many > 1 or R.random() < 0.8 else None, minutes=R.choice((45, 45, 60, 90)), together=R.choice((None, None, 1))))
    elif kind == "watering":
        times = R.choice((1, 2))
        base.update(code=R.choice((56, 59, 60, 60)), area=R.choice((250, 1000, 5200)), norm=R.choice((3, 4.5, 6)), times=times, minutes=R.choice((30, 60, 150)),
                    starts=R.choice(([], [clock() for _ in range(times)])), daily=R.random() < 0.8, peak=R.random() < 0.7, ls=None)
    else:
        base.update(volume=R.choice((120, 500)), percent=R.choice((10, 5)), hours=R.choice((8, 4.5)), start=R.choice((None, clock())), daily=R.random() < 0.8, peak=R.random() < 0.7, ls=None, fillHours=None)
    return base


if __name__ == "__main__":
    cases = []
    for c in range(160):
        case = dict(climate=R.choice("1234"), residential=R.choice(("A6A9", "A6A9", "A5")), items=[item(i) for i in range(R.choice((1, 2, 2, 3, 4, 6)))])
        cases.append({**case, "expected": solve(case)})
    with open("tests/data/water-consumption-reference.json", "w", encoding="utf-8") as out:
        out.write("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cases) + "\n]\n")
    known = sum(v[0] is not None and not v[1] for c in cases for d in c["expected"].values() for v in d.values())
    print(len(cases), "об'єктів,", known, "повних чисел")
