// Token Launch Radar — model radar-2: peer-priced implied value.
//
// Why this model exists: a flat TVL multiple (the obvious first attempt) prices a lending
// protocol and a bridge as if the market paid the same for a dollar of TVL in each. It does
// not. This snapshot itself proves it: the protocols whose tokens already trade carry both a
// TVL and a market cap, so the market's own price per TVL dollar is measurable, per category,
// from the sealed data alone. radar-2 therefore works in four steps, all from the snapshot:
//
//   1. Peer multiple. For every live-token protocol (market cap recorded, CEX excluded —
//      exchange tokens price an exchange business, not a protocol), take mcap / tvl with the
//      ratio winsorised to [0.01, 2] so one outlier cannot drag a category. The global peer
//      multiple G is the median of those ratios. A category's multiple is its own median,
//      shrunk toward G by its sample size: mult(c) = (n * median(c) + 4 * G) / (n + 4),
//      clamped to [0.04, 1.25]. A category with no live peers falls back to G exactly.
//   2. Momentum. momentum = 1 + clamp(change_7d, -40, 40) / 100 * 0.75, so a hot week can
//      add at most 30% and a bad week can remove at most 30%; unreported growth counts as 0.
//   3. Maturity. maturity = 0.72 + 0.38 * min(age_days, 1460) / 1460. A protocol that has run
//      four years with no token on record has demonstrated demand a four-week one has not.
//      Unknown age counts as 365 days, stated openly rather than hidden.
//   4. Reach. reach = 1 + 0.05 * min(chains - 1, 4): each extra chain up to five is another
//      user base a launch can be distributed to, worth 5%, capped at +20%.
//
//   implied_value_usd = round(tvl_usd * mult(category) * momentum * maturity * reach)
//
// No protocol name is ever special-cased: the same four functions score every row, and the
// dashboard recomputes each row from the same figures so a reader can audit any number.
// The board ranks EVERY rankable pre-token protocol in the snapshot (289 on this snapshot):
// the 40-protocol watchlist is the floor, and the other 249 are the early radar — smaller
// protocols found before they cross the floor, which is the whole point of a launch radar.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's fixed tuning constants. The peer multiples are NOT constants: they are
 *  computed from each snapshot's live-token protocols at run time (see peerMultiples). */
export interface ModelConstants {
  ratio_floor: number;
  ratio_cap: number;
  multiple_floor: number;
  multiple_cap: number;
  shrink_prior: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  reach_per_chain: number;
  reach_max_extra_chains: number;
}

export const MODEL: ModelConstants = {
  ratio_floor: 0.01,
  ratio_cap: 2,
  multiple_floor: 0.04,
  multiple_cap: 1.25,
  shrink_prior: 4,
  growth_weight: 0.75,
  growth_floor: -40,
  growth_cap: 40,
  maturity_floor: 0.72,
  maturity_range: 0.38,
  maturity_days: 1460,
  unknown_age_days: 365,
  reach_per_chain: 0.05,
  reach_max_extra_chains: 4,
};

/** The model's version label: the dashboard names it and the board rows carry its inputs. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 30;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    reach_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  peer_multiple: number;
  peer_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** The peer-pricing table computed from one snapshot. */
export interface PeerTable {
  global_multiple: number;
  live_count: number;
  by_category: Record<string, { multiple: number; peers: number }>;
}

/** Everything the dashboard needs: the board, the live set, the peers and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  peer_global: number;
  peer_live_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list, or null for an empty one. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/**
 * The peer-pricing table: what the market pays per TVL dollar, measured on this snapshot's
 * live-token protocols. Deterministic: medians and shrinkage only, no iteration order leaks
 * (categories are emitted sorted by name).
 */
export function peerMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): PeerTable {
  const live = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.tvl_usd > 0,
  );
  const ratio = (p: SnapshotProtocol): number =>
    Math.min(model.ratio_cap, Math.max(model.ratio_floor, p.mcap_usd! / p.tvl_usd));
  const global = median(live.map(ratio)) ?? 0.17;
  const groups = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Other';
    const list = groups.get(key) ?? [];
    list.push(ratio(p));
    groups.set(key, list);
  }
  const by_category: Record<string, { multiple: number; peers: number }> = {};
  for (const key of [...groups.keys()].sort()) {
    const list = groups.get(key)!;
    const med = median(list)!;
    const shrunk = (list.length * med + model.shrink_prior * global) / (list.length + model.shrink_prior);
    by_category[key] = {
      multiple: round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, shrunk))),
      peers: list.length,
    };
  }
  return { global_multiple: round4(global), live_count: live.length, by_category };
}

/** The four multipliers and the implied value one protocol gets under `model` and `peers`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  model: ModelConstants = MODEL,
): { implied: number; peerMultiple: number; peerCount: number; growthPct: number; growthMult: number; maturityMult: number; reachMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const peer = peers.by_category[protocol.category ?? 'Other'];
  const peerMultiple = peer?.multiple ?? peers.global_multiple;
  const peerCount = peer?.peers ?? 0;
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.reach_max_extra_chains);
  const reachMult = 1 + model.reach_per_chain * extraChains;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * peerMultiple * growthMult * maturityMult * reachMult));
  return { implied, peerMultiple, peerCount, growthPct, growthMult, maturityMult, reachMult, age };
}

/** The protocols the board ranks, strongest first, with ranks 1..n. Every rankable pre-token
 *  protocol is ranked; the watchlist is guaranteed present because every watchlist protocol
 *  is rankable in this snapshot, and boardIssue below refuses a board that misses one. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerMultiples(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter(isRankable)
    .map((p) => ({ p, ...impliedValue(p, snapshot.as_of, peers, model) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: s.peerMultiple,
      peer_count: s.peerCount,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      reach_multiplier: round4(s.reachMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The second chain a protocol names, when it has one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** How much capital one farm position needs, from the protocol's own TVL: deeper protocols
 *  absorb a larger position without moving their own numbers. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 300;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 75;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

type Cat = 'lending' | 'dex' | 'bridge' | 'staking' | 'derivatives' | 'prediction' | 'stable' | 'rwa' | 'insurance' | 'yield' | 'chain' | 'payments' | 'other';

/** The protocol's family, from its category string alone. */
function familyOf(p: SnapshotProtocol): Cat {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('curator') || c.includes('allocator') || c.includes('basis')) return 'lending';
  if (c.includes('dex') || c.includes('amm')) return 'dex';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return 'derivatives';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('stable')) return 'stable';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('yield') || c.includes('farm')) return 'yield';
  if (c === 'chain') return 'chain';
  if (c.includes('payment')) return 'payments';
  return 'other';
}

/** The family's primary qualifying action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  switch (familyOf(p)) {
    case 'lending': return `Supply $${capital} of USDC to ${name} on ${chain}; if it runs curated vaults, pick the largest USDC vault and keep the vault shares in the wallet.`;
    case 'dex': return `Provide $${capital} split evenly between USDC and the chain's main asset in ${name}'s largest pool on ${chain} and keep the LP position open.`;
    case 'bridge': return `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, then deposit the bridged funds in its destination app instead of bridging straight back.`;
    case 'staking': return `Stake $${capital} worth of the chain's staking asset through ${name} on ${chain} and keep the staking receipt token in the wallet.`;
    case 'derivatives': return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position (long and short of equal size) so the account trades without directional risk.`;
    case 'prediction': return `Fund ${name} with $${capital} and place one position in its most liquid market, sized under a fifth of the deposit.`;
    case 'stable': return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the minted asset in the wallet.`;
    case 'rwa': return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it; do not sell it into a thin pool.`;
    case 'insurance': return `Buy $${capital} of cover from ${name} on ${chain} for the longest term it offers and keep the policy NFT in the wallet.`;
    case 'yield': return `Deposit $${capital} into ${name}'s main vault on ${chain} and keep the vault shares; switch auto-compounding on if it offers it.`;
    case 'chain': return `Bridge $${capital} of USDC onto ${name} and make it your active wallet chain: pay gas and make your weekly transactions there.`;
    case 'payments': return `Route $${capital} of real payments or transfers through ${name} over the hold period instead of a one-off test transaction.`;
    default: return `Deposit $${capital} of USDC into ${name} on ${chain} through its main app and keep the position open.`;
  }
}

/** The family's second qualifying action: the one that separates a farmer from a passer-by. */
function secondFor(p: SnapshotProtocol, chain: string): string {
  const name = p.name;
  switch (familyOf(p)) {
    case 'lending': return `Borrow a small amount (under 30% of what you supplied) against the position on ${name}, then repay it a week later; a clean borrow-and-repay is the activity lending protocols count most.`;
    case 'dex': return `Make two swaps a week through ${name}'s own interface on ${chain}, even small ones, so the wallet shows trading activity and not only liquidity.`;
    case 'bridge': return `Bridge a second, smaller amount through ${name} at least two weeks after the first, in the opposite direction, so the wallet is active in more than one period.`;
    case 'staking': return `Claim or restake the staking rewards on ${name} once, and vote with the receipt token if it carries governance weight.`;
    case 'derivatives': return `Close and reopen the hedge once a week on ${name} so the account builds a trading history across several weeks, keeping the two legs equal.`;
    case 'prediction': return `Place one position a week on ${name} in different markets, settling each before opening the next.`;
    case 'stable': return `Use the minted asset once inside ${name}'s own ecosystem (a pool deposit or a payment) so the wallet shows the asset moving, not only minting.`;
    case 'rwa': return `Claim the yield on ${name} once when it is offered, and keep the claim transaction in the farm log as proof of a full cycle.`;
    case 'insurance': return `Renew or extend the ${name} cover once before it lapses, so the wallet holds cover in two separate periods.`;
    case 'yield': return `Harvest or claim the vault yield on ${name} once, then redeposit it into the same vault.`;
    case 'chain': return `Use two different apps on ${name} each week (a swap and a lending deposit, for example) so the wallet is a real chain user, not a bridge tourist.`;
    case 'payments': return `Make at least one payment a week through ${name} for the whole hold, to the same counterparty where you can, so the history reads as real usage.`;
    default: return `Repeat the main action on ${name} once a fortnight with a small amount, so the wallet is active in several separate weeks.`;
  }
}

/** The family's main way to lose money, stated before the farmer starts. */
function riskFor(p: SnapshotProtocol): string {
  const name = p.name;
  switch (familyOf(p)) {
    case 'lending': return `Risk check: on ${name}, keep the borrow health factor above 2 and never borrow against a volatile asset you cannot top up within a day; liquidation, not the airdrop, is the real cost.`;
    case 'dex': return `Risk check: on ${name}, an LP position can drift from its starting mix (impermanent loss); withdraw a test amount first and compare what comes back with what went in.`;
    case 'bridge': return `Risk check: bridges are the most-hacked contracts in this list; on ${name}, move the position in two halves a day apart and never leave more on the bridge chain than the plan needs.`;
    case 'staking': return `Risk check: on ${name}, staking can carry an unbonding wait and slashing risk; read the exit window before staking and keep the receipt token, it is the claim on the stake.`;
    case 'derivatives': return `Risk check: on ${name}, a hedge that drifts is a directional bet; check both legs daily and close both if one leg is liquidated or closed by the venue.`;
    case 'prediction': return `Risk check: on ${name}, every position can settle at zero; the capital in the plan is the most this farm may lose, so never top it up to chase a market.`;
    case 'stable': return `Risk check: on ${name}, a minted stable asset can depeg; watch its price weekly and exit to USDC first if it trades under $0.98 for two checks in a row.`;
    case 'rwa': return `Risk check: on ${name}, redemptions can be gated or slow because the yield comes from off-chain assets; test a small redemption before the hold ends, not after.`;
    case 'insurance': return `Risk check: on ${name}, cover pays only for the events its terms name; read the exclusions page before buying, and keep the policy active for the full hold.`;
    case 'yield': return `Risk check: on ${name}, vault yield can come from incentives that end without notice; if the vault's rate halves, keep the position (the farm is the activity) but add nothing more.`;
    case 'chain': return `Risk check: on ${name}, a young chain's bridges and apps are its weak points; keep only the plan's capital on it and sweep spare funds back to Ethereum weekly.`;
    case 'payments': return `Risk check: on ${name}, send a $5 test payment first and confirm it arrives before routing the plan's full amount.`;
    default: return `Risk check: on ${name}, withdraw a small test amount in the first week; a protocol you cannot exit is not worth farming at any implied value.`;
  }
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time, derived from the
 * protocol's own record (family, chains, TVL, age) — never from a hand-written list of names.
 * The plan is deliberately ordered: safety, verification, the position, the second action,
 * the cadence, the hold, then risk and exit.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 200 ? 8 : capital >= 150 ? 6 : 4;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm ${p.name} with, and keep its seed phrase offline, never in a screenshot or a cloud note.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: `Open ${p.name}'s app only from its official account or a listing you already trust, and check whether it runs a points or rewards page; if it does, enrol the fresh wallet before moving any money.`,
      cost: 'nothing to check, and never pay anyone to enrol or to claim',
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondFor(p, chain),
      cost: 'about $2 of gas per action',
      time: '10 minutes a week',
    },
    {
      text: second === null
        ? `Keep one qualifying action a week on ${chain} for the whole hold, on different days, so the wallet reads as a regular user of ${p.name} and not a single burst.`
        : `Split the weekly action between ${chain} and ${second}, the two chains ${p.name} is largest on, so the wallet qualifies on both networks.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, then check the points or rewards page before withdrawing anything.`,
      cost: `the $${capital} stays in the position for the hold`,
      time: `${hold} days`,
    },
    {
      text: `${riskFor(p)} Log the wallet, dates and every transaction hash in a farm log as you go.`,
      cost: 'nothing but the log, and the test withdrawal costs about $2 of gas',
      time: '10 minutes a week',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    watchlist: row.watchlist,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    peer_multiple: row.model.peer_multiple,
    peer_count: row.model.peer_count,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    reach_multiplier: row.model.reach_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const peers = peerMultiples(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    peer_global: peers.global_multiple,
    peer_live_count: peers.live_count,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
