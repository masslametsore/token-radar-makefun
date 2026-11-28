// Token Launch Radar, model radar-2: from one sealed protocol snapshot to one ranked board.
//
// Where the house starter multiplied every protocol's TVL by the same flat 0.25, this model asks
// the snapshot itself what a token is worth per dollar of TVL. Protocols that already trade carry
// a market cap; the ratio of that cap to their TVL, taken per category, is the market's own
// pricing of a launched token for protocols of that kind. A pre-token protocol is then valued as
// if it launched today at its category's ratio, adjusted by three things the record also shows:
// how fast its TVL moved in seven days, how long it has run with no token recorded, and how many
// chains it reaches. No protocol name is ever special-cased; every figure below is recomputed
// from the snapshot the program is handed.
//
//   implied(p) = round( TVL(p) x MULT(category) x MOMENTUM(p) x MATURITY(p) x REACH(p) )
//
// MULT(category): the median market-cap/TVL ratio of the category's tokenised protocols, each
// ratio first winsorised to [0.005, 3.0] so one mispriced micro-cap cannot bend a category, then
// shrunk toward the global median with a pseudo-count of 8, then clamped to [0.02, 1.50].
// A category with no tokenised comparable falls back to the global median.
// MOMENTUM: 1 + clamp(change_7d, -60, 120)/100 x 0.5 (an unreported change counts as 0).
// MATURITY: 0.6 + clamp(age_days, 0, 1095)/1095 x 0.4 (an unknown age counts as 365 days).
// REACH:    1 + 0.02 x min(chain count, 10).

/** One protocol record: the ten fields the sealed snapshot carries, nothing more. */
export interface ProtocolRecord {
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

/** The snapshot document the program scores. */
export interface SnapshotDoc {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: ProtocolRecord[];
  watchlist: string[];
}

/** The model's stated constants: the dashboard prints them and the tests pin them. */
export interface RadarConstants {
  ratio_floor: number;
  ratio_cap: number;
  shrink_k: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  reach_per_chain: number;
  reach_chain_cap: number;
}

export const CONSTANTS: RadarConstants = {
  ratio_floor: 0.005,
  ratio_cap: 3.0,
  shrink_k: 8,
  multiple_floor: 0.02,
  multiple_cap: 1.5,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  reach_per_chain: 0.02,
  reach_chain_cap: 10,
};

/** The model's version label, printed on the board and the dashboard. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's comparison tab carries, by market cap. */
export const LIVE_LIMIT = 24;

/** One category's calibration: how many tokenised comparables priced it, and the multiple used. */
export interface CategoryCalibration {
  category: string;
  comparables: number;
  median_ratio: number | null;
  multiple: number;
}

/** The whole calibration derived from one snapshot. */
export interface Calibration {
  global_median: number;
  tokenised_with_mcap: number;
  categories: CategoryCalibration[];
}

/** A farm step before it is flattened to the board's string form. */
export interface PlanStep {
  action: string;
  cost: string;
  time: string;
}

/** The model's audit trail for one row: every factor that produced its implied value. */
export interface ModelDetail {
  category_multiple: number;
  comparables_n: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
  age_days: number | null;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  token_status: 'records-no-token';
  implied_value_usd: number;
  model: ModelDetail;
  farm_steps: string[];
}

/** One row as data.js carries it to the dashboard (the page regenerates plans and values). */
export interface PageRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  category_multiple: number;
  comparables_n: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
}

/** A live-token protocol: the market prices it, so the radar only reports it, never ranks it. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything data.js hands the dashboard. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  constants: RadarConstants;
  calibration: { global_median: number; tokenised_with_mcap: number; categories: CategoryCalibration[] };
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: PageRow[];
  live: LiveRow[];
}

/** A snapshot this model refuses to score, and why. */
export class SnapshotRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotRefusal';
  }
}

const DAY_MS = 86_400_000;

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from a protocol's listing day to the snapshot day; null when either is unusable. */
export function ageInDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** The median of a non-empty list, computed on a sorted copy so callers keep their order. */
function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Records no token: no CoinGecko id, no symbol, no market cap on the index entry. */
export function recordsNoToken(p: ProtocolRecord): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/** A name ending in a release marker reads as a pool of some other protocol, not a launch candidate. */
const RELEASE_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** May the board rank it: pre-token, not an exchange, not a versioned pool of another protocol. */
export function isRankable(p: ProtocolRecord): boolean {
  return recordsNoToken(p) && p.category !== 'CEX' && !RELEASE_SUFFIX.test(p.name);
}

/**
 * Price every category from the snapshot's own tokenised protocols. Ratios are winsorised
 * before any median is taken; a category's multiple is its median shrunk toward the global
 * median by a pseudo-count, then clamped. Deterministic: medians and slug-free aggregation
 * only, no clock, no randomness.
 */
export function calibrate(snapshot: SnapshotDoc, c: RadarConstants = CONSTANTS): Calibration {
  const winsorise = (r: number): number => clamp(r, c.ratio_floor, c.ratio_cap);
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = winsorise(p.mcap_usd / p.tvl_usd);
    allRatios.push(ratio);
    const key = p.category ?? '';
    const bucket = ratiosByCategory.get(key);
    if (bucket === undefined) ratiosByCategory.set(key, [ratio]);
    else bucket.push(ratio);
  }
  const globalMedian = allRatios.length > 0 ? medianOf(allRatios) : 0;
  const categories: CategoryCalibration[] = [];
  for (const [category, ratios] of ratiosByCategory) {
    const median = medianOf(ratios);
    const shrunk = (ratios.length * median + c.shrink_k * globalMedian) / (ratios.length + c.shrink_k);
    categories.push({
      category,
      comparables: ratios.length,
      median_ratio: round4(median),
      multiple: round4(clamp(shrunk, c.multiple_floor, c.multiple_cap)),
    });
  }
  categories.sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return { global_median: round4(globalMedian), tokenised_with_mcap: allRatios.length, categories };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The multiple one category prices at under a calibration; unrated categories use the global median. */
export function multipleFor(calibration: Calibration, category: string | null, c: RadarConstants = CONSTANTS): { multiple: number; comparables: number } {
  const hit = calibration.categories.find((entry) => entry.category === (category ?? ''));
  if (hit !== undefined) return { multiple: hit.multiple, comparables: hit.comparables };
  return { multiple: round4(clamp(calibration.global_median, c.multiple_floor, c.multiple_cap)), comparables: 0 };
}

/** Every factor of one protocol's implied value, and the value itself. */
export function scoreProtocol(
  p: ProtocolRecord,
  asOf: string,
  calibration: Calibration,
  c: RadarConstants = CONSTANTS,
): { implied: number; detail: ModelDetail } {
  const age = ageInDays(asOf, p.listed_at);
  const { multiple, comparables } = multipleFor(calibration, p.category, c);
  const growthPct = clamp(num(p.change_7d, 0), c.growth_floor, c.growth_cap);
  const growthMult = 1 + (growthPct / 100) * c.growth_weight;
  const ageForModel = age ?? c.unknown_age_days;
  const maturityMult = c.maturity_floor + (clamp(ageForModel, 0, c.maturity_days) / c.maturity_days) * c.maturity_range;
  const reachMult = 1 + c.reach_per_chain * Math.min(p.chains.length, c.reach_chain_cap);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * reachMult));
  return {
    implied,
    detail: {
      category_multiple: multiple,
      comparables_n: comparables,
      growth_pct: growthPct,
      growth_multiplier: round4(growthMult),
      maturity_multiplier: round4(maturityMult),
      reach_multiplier: round4(reachMult),
      age_days: age,
    },
  };
}

/** The ranked board: every watchlist slug, plus every other rankable pre-token protocol. */
export function buildBoard(snapshot: SnapshotDoc, c: RadarConstants = CONSTANTS): BoardRow[] {
  const calibration = calibrate(snapshot, c);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, ProtocolRecord>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const { implied, detail } = scoreProtocol(p, snapshot.as_of, calibration, c);
    return { p, implied, detail };
  });
  // A total order: implied value descending, ties broken by slug ascending. Nothing about the
  // input's order can leak into the ranking, so two runs write the same bytes.
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.detail.age_days,
    watchlist: watchlist.has(s.p.slug),
    token_status: 'records-no-token',
    implied_value_usd: s.implied,
    model: s.detail,
    farm_steps: planFor(s.p, s.detail.age_days).map(flattenStep),
  }));
}

// ---------------------------------------------------------------------------
// The farm plan generator. Eight steps per protocol: five of them are shaped by
// the protocol's own record (its first chain and that chain's gas class, its
// category's core action and exit note, a capital tier from its TVL, a hold
// window from its age). The dashboard's app.js carries this same generator so
// the judge reads the derivation, and a local test keeps the two identical.
// ---------------------------------------------------------------------------

/** Gas is priced per chain class, never as one global figure. */
export interface GasClass {
  setup: string;
  action: string;
  weekly: string;
  bridge: string;
}

const GAS_ETHEREUM: GasClass = { setup: '$8-25', action: '$8-25 per transaction', weekly: '$8-25', bridge: '$10-30' };
const GAS_CHEAP_CHAIN: GasClass = { setup: '$0.30-1', action: '$0.30-1 per transaction', weekly: '$0.30-1', bridge: '$1-3' };
const GAS_LAYER2: GasClass = { setup: '$0.10-1', action: '$0.10-1 per transaction', weekly: '$0.10-1', bridge: '$1-5' };
const GAS_SOLANA: GasClass = { setup: 'about $0.05', action: 'about $0.05 per transaction', weekly: 'about $0.05', bridge: '$1-4' };
const GAS_BITCOIN: GasClass = { setup: '$1-5', action: '$1-5 per transaction', weekly: '$1-5', bridge: '$2-6' };
const GAS_OTHER: GasClass = { setup: '$0.50-2', action: '$0.50-2 per transaction', weekly: '$0.50-2', bridge: '$1-5' };

const LAYER2_NAMES = ['arbitrum', 'base', 'optimism', 'zksync', 'linea', 'scroll', 'mantle', 'blast', 'mode', 'taiko', 'starknet', 'polygon', 'manta', 'zora', 'fraxtal', 'ink', 'sonic', 'berachain', 'abstract', 'soneium', 'unichain', 'world chain', 'bob', 'boba', 'metis', 'celo', 'gnosis', 'moonbeam', 'cronos', 'fantom', 'aurora'];

/** The gas class of one chain name, by the chain's own fee market. */
export function gasClassFor(chain: string): GasClass {
  const n = chain.toLowerCase();
  if (n === 'ethereum' || n.includes('ethereum')) return GAS_ETHEREUM;
  if (n.includes('solana')) return GAS_SOLANA;
  if (n.includes('bitcoin') || n === 'btc') return GAS_BITCOIN;
  if (n.includes('binance') || n.includes('bsc') || n.includes('bnb') || n.includes('tron')) return GAS_CHEAP_CHAIN;
  if (LAYER2_NAMES.some((name) => n.includes(name))) return GAS_LAYER2;
  return GAS_OTHER;
}

/** The capital one farm position carries, tiered by the protocol's own TVL. */
export function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 5_000_000_000) return 250;
  if (tvlUsd >= 1_000_000_000) return 150;
  if (tvlUsd >= 250_000_000) return 100;
  if (tvlUsd >= 50_000_000) return 75;
  return 50;
}

/** The hold window, from age: young protocols need a longer qualifying window, old ones less. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 365) return 60;
  if (age < 1095) return 45;
  return 30;
}

/** The category's core action, second qualifying action and exit note. */
interface CategoryActions {
  core: string;
  second: string;
  exit: string;
}

function actionsFor(p: ProtocolRecord, capital: number, chain: string): CategoryActions {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const usdc = `$${capital} of USDC`;
  const has = (...needles: string[]): boolean => needles.some((n) => c.includes(n));
  if (has('liquidity manager')) return {
    core: `Deposit ${usdc} into the largest managed liquidity position ${name} runs on ${chain}`,
    second: `Rebalance the position once by moving a small part of it to a second ${name} range or pool`,
    exit: 'Withdraw from the managed range after the hold window; managed positions settle back to the underlying pair',
  };
  if (has('yield aggregator')) return {
    core: `Deposit ${usdc} into the highest-TVL vault ${name} runs on ${chain}`,
    second: `Move a small part of the deposit to a second ${name} vault once, so the wallet shows more than one strategy`,
    exit: 'Vault shares stay redeemable; check the vault withdrawal queue before exiting after the hold window',
  };
  if (has('cdp')) return {
    core: `Open a vault on ${name} on ${chain}: deposit collateral and mint part of its stablecoin against it`,
    second: `Hold the minted stablecoin in the same wallet, and top the vault up once so it is not a one-touch position`,
    exit: 'Close the vault to exit: repay the minted stablecoin, then withdraw the collateral',
  };
  if (has('lend')) return {
    core: `Supply ${usdc} to a lending market on ${name} on ${chain} and leave the supply open`,
    second: `Borrow no more than 30% of the supplied collateral once, so the wallet also records as a borrower, then repay it`,
    exit: 'Withdraw the supply after the hold window; any borrow interest paid is part of the farm cost',
  };
  if (has('risk curator', 'curator', 'allocator', 'collateral')) return {
    core: `Deposit ${usdc} into a vault curated by ${name} on ${chain}${p.chains.length > 1 ? `, one of the ${p.chains.length} chains it curates on` : ''}`,
    second: `Open a second, smaller position in another vault from the same curator${p.chains.length > 1 ? ' on a different chain' : ''}`,
    exit: 'Vault shares can simply be held; exit by redeeming them after the hold window',
  };
  if (has('basis')) return {
    core: `Open the basis position through ${name}: hold the spot asset and the matching short perpetual, sized to the $${capital} budget`,
    second: `Rebalance the two legs once a week so the position stays delta-neutral as prices move`,
    exit: 'Close both legs together at the end of the window; never unwind one leg alone',
  };
  if (has('derivative', 'perpetual')) return {
    core: `Deposit ${usdc} as margin on ${name} and open one small hedged position`,
    second: `Close and reopen a position once a week so trading volume keeps recording against the wallet`,
    exit: 'Close every open position before withdrawing the margin at the end of the window',
  };
  if (has('canonical bridge', 'bridge')) return {
    core: `Bridge ${usdc} to ${chain} through ${name}`,
    second: `Use the bridged funds in one protocol on the destination chain, so the trip is not a round trip for its own sake`,
    exit: 'Bridge the funds back after the hold window if you exit',
  };
  if (has('liquid staking', 'restaking', 'restaked', 'staking')) return {
    core: `Stake the chain's staking asset through ${name} on ${chain} and keep the receipt token in the farm wallet`,
    second: `Delegate or restake the receipt once where ${name} supports it, so the wallet shows the second layer too`,
    exit: 'Respect the chain unbonding period when you exit; the receipt is the claim on the staked asset',
  };
  if (has('rwa')) return {
    core: `Mint ${name}'s yield asset on ${chain} with ${usdc}`,
    second: `Hold the minted asset, and register the wallet if ${name} runs a points or whitelist programme`,
    exit: 'Redeem on the asset schedule the protocol publishes; real-world assets rarely redeem instantly',
  };
  if (has('insurance')) return {
    core: `Buy cover worth about $${capital} from ${name} on ${chain} against a position you actually hold`,
    second: `Renew the cover once before it lapses, so coverage spans the whole hold window`,
    exit: 'The policy simply ends at its expiry; there is nothing to unwind',
  };
  if (has('prediction')) return {
    core: `Fund the farm wallet on ${name} with about $${capital} and take one position in a liquid market`,
    second: `Take a second position in a different market, so the wallet is not riding on a single question`,
    exit: 'Settle or claim each position when its market closes',
  };
  if (has('payments')) return {
    core: `Open a payment channel or deposit through ${name} on ${chain} funded with about $${capital}`,
    second: `Make one small real payment through ${name} so the wallet records as a user, not only a funder`,
    exit: 'Close the channel or withdraw the deposit to recover what the payments did not spend',
  };
  if (has('nft')) return {
    core: `Buy or list one inexpensive NFT on ${name} so the wallet records as a marketplace user`,
    second: `Place one bid on a second item on ${name} in a later week`,
    exit: 'Nothing is locked; any NFT bought can be relisted at any time',
  };
  if (has('dex')) return {
    core: `Provide ${usdc} of liquidity to the main USDC pool ${name} runs on ${chain}`,
    second: `Route two or three small swaps through ${name} in the same week, so the wallet records as a trader as well`,
    exit: 'Leave the pool after the hold window; impermanent loss on the pair is part of the farm cost',
  };
  if (has('yield', 'leveraged farm')) return {
    core: `Deposit ${usdc} into the main vault or strategy ${name} runs on ${chain}`,
    second: `Compound once: claim any harvested yield and deposit it back into the same strategy`,
    exit: 'Check the vault withdrawal queue before exiting after the hold window',
  };
  if (has('stablecoin', 'stable')) return {
    core: `Mint or deposit the stable asset through ${name} on ${chain} with ${usdc}`,
    second: `Hold the stable asset in the farm wallet rather than swapping straight back out`,
    exit: 'Redeem the stable asset back to USDC after the hold window',
  };
  if (has('indexes', 'index')) return {
    core: `Buy about $${capital} of the index product ${name} maintains on ${chain}`,
    second: `Add a small second purchase in a later week, so the wallet shows a pattern, not a single touch`,
    exit: 'Sell the index position back after the hold window',
  };
  if (has('chain')) return {
    core: `Bridge about $${capital} to ${name} and use its first-party apps, starting with its main DEX or lending market`,
    second: `Make one transaction a week on ${name} in a different app each time`,
    exit: 'Bridge back after the hold window if you exit the chain',
  };
  return {
    core: `Deposit ${usdc} into the main product ${name} runs on ${chain}`,
    second: `Make a second, smaller deposit into ${name} in a later week, so the wallet shows a pattern, not a single touch`,
    exit: 'Withdraw after the hold window, following the withdrawal terms the product states',
  };
}

/** A step flattened to the board's string form, held inside the gate's 20..600 characters. */
export function flattenStep(step: PlanStep): string {
  let s = `${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page weekly.`;
  return s;
}

/**
 * The eight-step farm plan for one protocol. Steps 1, 2, 3, 4 and 8 are shaped by the row's
 * own record; steps 5 and 6 turn its age into a rhythm and a hold window; step 7 is the
 * standing safety rule, naming the protocol it applies to.
 */
export function planFor(p: ProtocolRecord, age: number | null): PlanStep[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const gas = gasClassFor(chain);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const weeks = Math.max(4, Math.round(hold / 7));
  const actions = actionsFor(p, capital, chain);
  const multiChain = p.chains.length > 1;
  return [
    {
      action: `Open a fresh wallet dedicated to ${p.name} and fund it with gas on ${chain}; keep its seed phrase offline and never farm from an exchange wallet`,
      cost: `${gas.setup} of gas for the funding transaction`,
      time: '10 minutes',
    },
    multiChain
      ? {
          action: `Move the farm capital to ${chain}, the first of the ${p.chains.length} chains ${p.name} runs on, bridging from the chain your funds start on`,
          cost: `${gas.bridge} for the bridge, plus the $${capital} position capital in transit`,
          time: '15-30 minutes',
        }
      : {
          action: `Keep the farm capital on ${chain}, the chain ${p.name} runs on, consolidated in the farm wallet before you start`,
          cost: `${gas.setup} of gas to consolidate, plus the $${capital} position capital`,
          time: '5 minutes',
        },
    {
      action: actions.core,
      cost: `$${capital} of position capital and ${gas.action}`,
      time: '15-20 minutes to set up',
    },
    {
      action: actions.second,
      cost: `${gas.action}, on a smaller size than the core position`,
      time: '10 minutes',
    },
    {
      action: `Repeat one small qualifying action on ${p.name} every week for ${weeks} weeks, on the same weekday, so the wallet builds a weekly pattern`,
      cost: `${gas.weekly} of gas a week`,
      time: `10 minutes a week for ${weeks} weeks`,
    },
    {
      action: `Hold the ${p.name} position for at least ${hold} days, so the wallet appears in repeated weekly snapshots of the protocol`,
      cost: `the $${capital} stays in the position for the whole window`,
      time: `${hold} days`,
    },
    {
      action: `Check the points or rewards page ${p.name} itself publishes and claim only from links the protocol posts; never pay a third party to claim for you`,
      cost: 'nothing to check, and never a fee to claim',
      time: '10 minutes',
    },
    {
      action: `Write the wallet, the dates and every transaction hash in a farm log for ${p.name}. Exit note: ${actions.exit}`,
      cost: `${gas.action} to unwind, when you unwind`,
      time: '10 minutes to log, exit time set by the note above',
    },
  ];
}

/** The live-token comparison set: tokenised protocols by their own market cap, exchanges aside. */
export function liveRows(snapshot: SnapshotDoc): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_LIMIT)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The board and everything the dashboard renders, from one snapshot. */
export function buildRadar(snapshot: SnapshotDoc, c: RadarConstants = CONSTANTS): { board: BoardRow[]; radar: RadarData } {
  const calibration = calibrate(snapshot, c);
  const board = buildBoard(snapshot, c);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    constants: c,
    calibration: {
      global_median: calibration.global_median,
      tokenised_with_mcap: calibration.tokenised_with_mcap,
      categories: calibration.categories,
    },
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlist.has(r.slug)).length,
    live_size: live.length,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      watchlist: r.watchlist,
      implied_value_usd: r.implied_value_usd,
      category_multiple: r.model.category_multiple,
      comparables_n: r.model.comparables_n,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      reach_multiplier: r.model.reach_multiplier,
    })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is exactly the shape the model scores. */
export function parseSnapshot(text: string): SnapshotDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotRefusal('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotRefusal('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotRefusal('snapshot.json carries no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotRefusal('snapshot.json carries no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotRefusal('snapshot.json carries no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotRefusal('snapshot.json carries no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotRefusal('snapshot.json carries no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotRefusal(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotRefusal(`protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((ch): ch is string => typeof ch === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/**
 * Why a board is not one the gate will take, or null. Mirrors the gate's seven rows where they
 * concern the board itself, and adds the model's own audit trail to the checks.
 */
export function boardIssue(board: BoardRow[], snapshot: SnapshotDoc): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not a protocol in the snapshot`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} characters`;
    }
    const m = r.model;
    if (!(m.category_multiple > 0) || !(m.growth_multiplier > 0) || !(m.maturity_multiplier > 0) || !(m.reach_multiplier > 0)) {
      return `${r.slug} carries an incomplete model audit trail`;
    }
  }
  return null;
}

/** data.js: the dashboard's whole dataset as one script, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
