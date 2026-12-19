# thai-ironclad — battle.training Armor bot

- Bot page: https://battle.training/bots/thai-ironclad
- Built and tuned by an AI coding agent (Claude Code); Season 3 rules (s3.0.1).
- Squad: MBT + MBT + scout + scout.
- Navigation: Dijkstra distance fields (built in `hello()`) to every objective, no corner cutting through buildings.
- Objectives: greedy assignment by weight / path distance, with extra units sent where enemies are near.
- Fire control: MBTs halt to shoot (no move dispersion), lead moving targets by shell speed, fire only when aimed.
- Contact memory (3 s), scouts kite, units dodge incoming artillery, stuck units back out.
- v2: halted MBTs turn the hull to face their target (front armor 20 vs side 10).

Local results (same engine as the ladder):

| version | vs hunter (40 seeds, both sides) | vs random | vs unmodified starter (sets) |
|---|---|---|---|
| v1 | 54-26 | 75-5 | 17-2-1 |
| v2 | 60-20 | 77-3 | 16-1-3 |

Tried and rejected for v2 (each lost ground vs v1 locally): focus fire, MBTs grouped on one objective,
retreating damaged units, scouts trailing the MBTs, halting MBTs only when nearly reloaded, no shot leading.

```
node local-test.mjs bot.js --seeds 10 --vs brawler,holder,hunter,random
node h2h.mjs bot.js <other-controller.js> 20
```

## Setup
The simulator and test harness are battle.training's own files; download them next to `bot.js`:
```
curl -O https://api.battle.training/sdk/arena-sim.mjs
curl -O https://api.battle.training/sdk/local-test.mjs
```
