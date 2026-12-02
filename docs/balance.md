# Economy balance (first pass, old economy)

> Written on 2026-11-12 for the old $1,500 start, before the world-map board, lap income and seaports were merged. The numbers it tuned were replaced by the newer economy in `data/rules.json`; the findings under "Not fixed" still apply. See README to-do #3.

Numbers in `data/rules.json` and `data/roles.json` were tuned with bot simulations. No engine or bot code was changed. Changes that would need engine or bot code are listed at the end.

## How to measure

```bash
npm run simulate -- 2000 4 60        # games, players, round cap (the game default is 60)
npm run simulate -- 2000 4 0         # 0 = no cap (safety stop at 2000 rounds)
npm run simulate -- 2000 4 60 --json # one JSON line, for scripts
SIM_OVERRIDE='{"rules":{"rent":{"baseRentPercentOfPrice":18}},"roles":{"banker":{"interestRate":0.1}}}' npm run simulate -- 1000 4 0
```

`SIM_OVERRIDE` changes rules and roles for that run only and writes nothing to disk. All sweeps below used it.

`scripts/simulate.ts` now also reports: p25 and p75 game length, bankruptcies per game, the share of unowned squares bought when a bot lands on them ("buy rate"), net worth, the share of players under $200, average building level, win rate by seat, and money flows per player turn for rounds 1-20 and 21-60.

Win-rate noise: with 2000 games, each role is in about 1330 games at 4 players, so the 95% band is about ±2.3 points. At 2 players it is about ±3.8 points, and at 6 players about ±1.6 points.

## What was wrong (baseline)

The money flows showed four problems:

- **Owning a city lost money.** A square is landed on about once per 144 player turns. Base rent of 8% of the price was less than the cost of living each city adds, so property did not pay for itself. Rent moved only $11-13 per player turn and could not decide games.
- **Money left the game.** Salary was $22 per turn. Most of it went to houses that disasters later destroyed and to utility build fees, most of which go to the bank. Net worth barely grew: $1,268 at round 25, $1,387 at round 50 (4 players).
- **Games stalled.** Uncapped games ran a median of 224 rounds, and 98% of capped games ended at the round limit.
- **Most role effects did nothing for bots.** I ran each role alone, with the other five set to neutral values. Diplomat and Banker win at the neutral rate: bots never fly, never hold more than $1,000 in cash, and almost never own enough of one section for the +50% cap to matter. The other roles were net penalties: Entrepreneur 6%, Landlord 16%, Civil Servant 20%, Industrialist 21%, against 25% for a neutral role. Diplomat and Banker looked strong only because every other role was weaker.

## Changes

| Value | Before | After | Why |
| --- | --- | --- | --- |
| `rent.baseRentPercentOfPrice` | 8 | 20 | Ownership has to pay. This is the main lever on game length: 12% gives a median of about 100 rounds, 16% about 80, 20% about 65 (4 players, no cap). |
| `rent.levelMultipliers` | 1, 4, 12, 28, 34, 40 | 1, 3, 10, 24, 32, 40 | With the higher base, slightly flatter levels 1-4 cut early wipe-outs. The hotel stays at 40x as the reward for a full section. |
| `salary.perCheckpoint` | 50 | 75 | More money coming in, so bots keep buying and building in mid-game. |
| `costOfLiving.perTierLevel` / `minimum` | 2 / 5 | 3 / 8 | Scaled up with salary, so living costs still take a real share of income. |
| `propertyTax.percentOfPropertyValue` | 1 | 2 | Keeps New Year tax meaningful and gives the Banker's double tax a real cost. |
| `taxSquare.amount` | 100 | 150 | Scaled up with salary. |
| Entrepreneur `startingCashDelta` | +500 | +2,000 | Salary is now worth about $37 per turn after tax, so +500 was far too little. |
| Diplomat `sectionBonusCap` | 0.5 | 0 | The +50% cap almost never applied, so the role had no downside. Now it gets no section bonus at all. |
| Industrialist `utilityFeeMultiplier` | 1.5 | 1.25 | It was a net penalty in role-alone tests. |
| Civil Servant `startingCashDelta` | -300 | -100 | It was a net penalty in role-alone tests. |
| Landlord `costOfLivingMultiplier` | 2 | 1.25 | With cost of living raised, 2x was too harsh: 16% in role-alone tests. |

Role summaries in `data/roles.json` were updated to match. The test in `tests/engine.test.ts` that hardcoded 8% rent and the Diplomat's +50% cap now reads the rent from `RULES` and expects the Diplomat to get no bonus.

Left unchanged on purpose:
- `utilities.price`, `airports.price` and `salary.checkpointEvery`. They are copied into `data/board.json`, which only `npm run board` regenerates.
- Utility build fees and `disasters.destroyChance`. Sweeps showed little effect, and both are part of the economy-heavy feel.
- `startingCash`, house costs and the income tax brackets. Changing them mostly moved game length, which rent already controls.

## Before and after (2000 games per row, same seeds)

Win rates are in %. Fair share is 50 / 25 / 16.7 at 2 / 4 / 6 players. The cap is the game default of 60 rounds unless the row says "no cap".

### Pacing and money

| Metric | 2p before | 2p after | 4p before | 4p after | 6p before | 6p after |
| --- | --- | --- | --- | --- | --- | --- |
| Median length, no cap (p25-p75) | 125 (71-248) | 46 (26-80) | 224 (131-408) | **65 (43-92)** | 235 (141-428) | 67 (46-104) |
| Games that hit the 60-round cap | 84% | 39% | 98% | **54%** | 98% | 56% |
| First bankruptcy, avg round (cap 60) | 41 | 30 | 33 | 15 | 24 | 8 |
| Buy rate (cap 60) | 15% | 24% | 17% | 29% | 20% | 34% |
| Avg cash, round 25 / 50 | $186 / $161 | $211 / $177 | $196 / $166 | $261 / $174 | $203 / $168 | $283 / $173 |
| Avg net worth, round 25 / 50 | $1,316 / $1,372 | $1,587 / $1,619 | $1,268 / $1,387 | $1,921 / $1,978 | $1,243 / $1,429 | $2,184 / $2,277 |
| Players under $200 at round 50 | 67% | 64% | 68% | 67% | 68% | 69% |

Money per player turn, rounds 21-60, 4 players:

| | Before | After |
| --- | --- | --- |
| Salary in | $22 | $31 |
| Buy + build | $16 | $27 |
| Utility build fees | $7 | $11 |
| Cost of living + property tax + tax office | $10 | $17 |
| Rent paid | $13 | $26 |

### Win rate by role, 60-round cap (game default)

| Role | 2p before | 2p after | 4p before | 4p after | 6p before | 6p after |
| --- | --- | --- | --- | --- | --- | --- |
| Entrepreneur | 20 | 47 | 10 | 27 | 9 | 20 |
| Banker | 59 | 50 | 32 | 26 | 21 | 16 |
| Diplomat | 61 | 51 | 32 | 23 | 22 | 14 |
| Industrialist | 55 | 53 | 27 | 26 | 18 | 18 |
| Civil Servant | 51 | 51 | 26 | 25 | 15 | 16 |
| Landlord | 53 | 49 | 24 | 24 | 14 | 17 |

### Win rate by role, no cap

| Role | 2p before | 2p after | 4p before | 4p after | 6p before | 6p after |
| --- | --- | --- | --- | --- | --- | --- |
| Entrepreneur | 5 | **40** | 1 | **17** | 1 | **11** |
| Banker | 66 | 50 | 35 | 27 | 23 | 18 |
| Diplomat | 64 | 50 | 37 | 25 | 26 | 17 |
| Industrialist | 61 | 53 | 31 | 27 | 21 | 18 |
| Civil Servant | 69 | 53 | 36 | 28 | 24 | 20 |
| Landlord | 36 | 52 | 10 | 25 | 4 | 16 |

### Win rate by seat (seat 1 moves first)

| | Before | After |
| --- | --- | --- |
| 4p, cap 60 | 31 / 27 / 23 / 19 | 32 / 28 / 22 / 18 |
| 4p, no cap | 28 / 27 / 24 / 21 | 31 / 27 / 22 / 20 |
| 6p, cap 60 | 23 / 20 / 16 / 14 / 14 / 12 | 25 / 21 / 16 / 14 / 13 / 10 |
| 6p, no cap | 20 / 16 / 17 / 17 / 14 / 16 | 26 / 19 / 16 / 14 / 14 / 11 |

## Results against the goals

- **(a) Role balance: met with the 60-round cap (the game default), missed for the Entrepreneur without a cap.** With the cap, every role is 23-27% at 4 players, 47-53% at 2 players and 14-20% at 6 players. Without a cap, the Entrepreneur falls to 17% at 4 players, 11% at 6 and 40% at 2. Its advantage is all at the start, while the missing salary costs more every round. Long games that a capped game would hand to the net-worth leader at round 60 play on, and the Entrepreneur loses many of them. A larger bonus does not close the gap: +$2,250 gives 30% capped and 18% uncapped, and +$3,000 gives 37% and 23%. Lower cost of living, cheaper building or interest did not narrow it either. I balanced for the default cap. Fixing it needs an engine change (see below).
- **(b) Not permanently broke: partly met.** Cash on hand at round 50 barely moved ($166 to $174 at 4 players), and about two thirds of players are still under $200. That figure is fixed by the bot, not the economy: `bot.ts` spends everything above a $150-$200 reserve on houses, so cash sits near the reserve whatever the income. The economy now lets bots act in mid-game. Buy and build spending in rounds 21-60 went from $16 to $27 per turn, the buy rate from 17% to 29%, and net worth at round 50 from $1,387 to $1,978.
- **(c) Decisive sooner: met.** At 4 players the uncapped median is 65 rounds (was 224), and the share of games hitting the 60-round cap is 54% (was 98%). At 6 players: 67 rounds and 56%. 2-player games are shorter than the target range (median 46), because one bankruptcy ends them.
- **(d) Economy-heavy: met.** Cost of living plus taxes take $17 of the $31 salary per turn in mid-game (was $10 of $22), and utility build fees went from $7 to $11 per turn.

## What is still unbalanced

1. **Early bankruptcies.** Faster games also mean earlier knock-outs. The first player goes bankrupt around round 15 at 4 players (was 33) and around round 8 at 6 players (was 24). Almost all of these come from rent: bots build down to a $150 reserve, so one landing on a developed city with 3-4 houses can wipe them out. Raising the bankruptcy and building sell-back refunds to 80% and 75% delayed the first bankruptcy by only 1-5 rounds and made games 8-17 rounds longer, so I left them as they were.
2. **Seat order.** Seat 1 wins about 31% of 4-player games and seat 4 about 19%. At 6 players it is about 26% against 10%. This was already true with the cap before the changes. Without a cap it is now a little stronger, because a faster economy rewards the first purchases more. No number I tried removed it: starting cash, house costs and rent curves all left seat 1 at about 25% or more at 6 players. Roles are dealt to random seats, so this does not bias role win rates.
3. **Entrepreneur without a cap.** See (a) above.
4. **Banker and Diplomat perks do nothing for bots.** Interest paid is about $0 per turn, because bots never hold more than $1,000. Bots also never fly. Their balance now comes from the downsides: double property tax, and no section bonus. The perks may matter for human players who keep cash or use flights, and simulations cannot test that.

## Recommended engine and bot changes (not made; `src/engine/` is frozen for the Luau port)

1. **Bot reserve:** in `bot.ts`, keep a cash reserve that grows with the largest rent an opponent can charge, or with a share of net worth. Prefer buying an unowned square to adding a house. This should raise cash on hand, cut early knock-outs and bring back the Banker's interest. After this change, re-tune rent, because games will run longer.
2. **Partial salary role field:** add a `salaryMultiplier` role field, for example "Entrepreneur: +$1,000 start, salary halved, no income tax". A smaller lump sum plus a steady income would be balanced with and without the cap.
3. **Seat compensation:** add a starting cash bonus per seat (for example +$50 for each seat after the first), or let the last seat place first in round 1. This needs per-seat starting cash in `createGame`.
4. **Bots that fly:** with flights in `bot.ts`, airports and the Diplomat's halved fees would show up in simulations.
5. **Stale text:** README to-do #4, the README "Design decisions" list and `src/ui/main.ts` (setup screen) still say "about 230 rounds". With these numbers it is about 65 rounds at 4 players without a cap. I did not edit those files.
