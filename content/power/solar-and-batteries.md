---
title: Solar & Battery Math
description: How much panel and battery you actually need, and how to size it without guessing.
order: 3
---
# Solar & Battery Math

Three numbers run every off-grid calculation: **watts** (how hard something pulls), **watt-hours** (how much energy over time), and **sun hours** (how much your location gives you). Get those and the rest is arithmetic.

## What things use

| Load | Watts | Per day if used… | Wh/day |
|---|---|---|---|
| This box (Pi + drive) | 5–8 | 24 h | 150 |
| Phone charge | 10 | 2 h | 20 |
| LED lantern | 3 | 5 h | 15 |
| Hand-crank radio charging | 5 | 1 h | 5 |
| Laptop | 40 | 3 h | 120 |
| CPAP (no humidifier) | 30 | 8 h | 240 |
| 12 V fridge/freezer (small) | 45 avg | 24 h | 400–800 |
| Household fridge | 100–150 avg | 24 h | 1,000–2,000 |
| Medical oxygen concentrator | 300 | 24 h | 7,000 |
| Well pump (½ hp) | 1,000 running, 3,000 start | 30 min | 500 |
| Space heater | 1,500 | don't | — |

Rule: **heat and cooling are off the table** for small solar. Light, communication, medication refrigeration and this box are realistic.

## Sun hours

"Peak sun hours" = equivalent hours of full sun. Roughly: winter at 45° latitude, 1.5–2.5; summer, 5–6. Cloudy maritime climates halve that. The [Weather](/weather) page's daylight hours overstate it; use about a third of daylight in winter, half in summer, as peak sun.

**Panel output per day ≈ rated watts × peak sun hours × 0.7** (losses, angle, dirt, heat). A 100 W panel in a northern winter: 100 × 2 × 0.7 = **140 Wh/day**. In summer: ~350 Wh.

## Sizing

1. Add up the Wh/day of what you'll actually run (be honest; it's always more).
2. Battery: at least **2 days** of that, usable. Lead-acid usable = 50% of rated; LiFePO4 = 80–90%. A "500 Wh" power station is ~450 usable.
3. Panels: Wh/day ÷ (peak sun hours × 0.7). Then add 30%.

Example, winter, essentials only: box 150 + phones 40 + lights 30 + radio 5 = 225 Wh/day. Battery: 450 Wh usable → a 500 Wh LiFePO4 station. Panels: 225 ÷ (2 × 0.7) = 160 W → a 200 W folding panel. That setup runs the essentials indefinitely through a northern winter, and a small fridge in summer.

## Batteries

| Type | Pros | Cons |
|---|---|---|
| LiFePO4 (most "solar generators") | 3,000+ cycles, safe, light, deep discharge | Won't charge below 0 °C (keep it inside), cost |
| Lead-acid / AGM (car, marine) | Cheap, tolerant of cold, available | Heavy, only 50% usable, dies if left flat |
| Lithium-ion (phones, power banks, laptops) | Dense | Cold capacity loss, fire if damaged, ages in 3–5 years |
| NiMH AA/AAA (Eneloop type) | One charger for everything, 10-year shelf | Low capacity per cell |

Store lithium at 40–60%; top up every 3 months. Lead-acid: keep full, trickle monthly. A car battery plus a 300 W inverter is an emergency battery bank; recharge it by idling the car ([The Vehicle as a Resource](/skills/vehicle-readiness)).

## Panels

- Tilt to your latitude + 15° in winter; face the equator. Brush snow off; even a stripe of shade across cells cuts output badly.
- A charge controller between panel and battery is essential (MPPT is worth 20–30% over PWM). Power stations have it built in.
- Flexible/folding panels degrade faster; rigid glass panels last 25 years. Both are fine for a month.
- Cables: thick and short. 12 V loses a lot in thin wire.

## Habits that matter more than hardware

Charge everything while the sun is up, not at night. Run the fridge in a cold room or outside in winter and it barely draws. Lights on only in the occupied room. One charging station that everyone uses, with a schedule. A dead-battery day is a planning failure, not bad luck.

Related: [Generators, Batteries & Solar](/power/generators-and-batteries) · [Running the Box](/power/running-the-box)
