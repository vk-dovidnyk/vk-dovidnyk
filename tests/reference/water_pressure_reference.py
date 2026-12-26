"""Окремий розрахунок еталонів для калькулятора напірного водопроводу.

Коефіцієнти таблиці К.1 ДБН В.2.5-74:2013 зі Зміною №1 набрано тут вручну, а не взято з
калькулятора. Програма перевіряє, що калькулятор правильно рахує за формулами К.1-К.2.
Самої методики вона не доводить: формули ті самі.

Запуск: python3 tests/reference/water_pressure_reference.py
"""
import csv
import math
from pathlib import Path

G = 9.80665
NU_TABLE_C = 1.3e-6  # в'язкість, для якої в таблиці К.1 наведено C
NU = {0: 1.792e-6, 10: 1.307e-6, 25: 0.893e-6}

# стан: (m, A0, 1000*A1, C)
K1 = {
    "plastic": (0.226, 0, 13.44, 1.0),
    "new_steel": (0.226, 1, 15.9, 0.684),
    "used_low": (0.30, 1, 17.9, 0.867),
    "used_high": (0.30, 1, 21.0, 0.0),
}


def losses(row, v, d_m, nu, k):
    m, a0, a1_1000, c = K1[row]
    resistance = k * a1_1000 / 1000 * (a0 + k * c * nu / NU_TABLE_C / v) ** m / d_m**m
    return v * d_m / nu, resistance, resistance * v * v / (2 * G * d_m)


def regime(re):
    return "laminar" if re < 2320 else "transitional" if re < 4000 else "turbulent"


def cases():
    # Межа 1,2 м/с для не нової сталі, труба 219x6 (ID 207 мм).
    for t in (0, 10, 25):
        for k in (1, 1.5, 2):
            for v in (1.199, 1.2, 1.201):
                yield f"used-{v}-k{k}-t{t}", "steel", "used_metal", v, 207, t, k
    # Межі режимів 2320 і 4000 для PE 110 SDR 11 (ID 90 мм) і нової сталі 219x6.
    for material, state, d in (("pe", "", 90), ("steel", "new_steel", 207)):
        for re in (500, 2319, 2321, 3999, 4001, 100000):
            yield f"{material}-re{re}", material, state, re * NU[10] / (d / 1000), d, 10, 1


def main():
    target = Path(__file__).parents[1] / "data" / "water-pressure-boundaries.csv"
    with target.open("w", newline="", encoding="utf-8") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow("id,material,state,v_m_s,ID_mm,t_C,k,row,Re,regime,lambda,i_m_per_km".split(","))
        for name, material, state, v, d, t, k in cases():
            row = "plastic" if material == "pe" else state
            if state == "used_metal":
                row = "used_low" if v < 1.2 else "used_high"
            re, lam, i = losses(row, v, d / 1000, NU[t], k)
            out.writerow([name, material, state, f"{v:.10g}", d, t, k, row, f"{re:.8g}", regime(re),
                          f"{lam:.8g}", f"{i * 1000:.8g}"])


if __name__ == "__main__":
    main()
