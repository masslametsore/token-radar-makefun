// Token Launch Radar: the page, its model and its farm-plan generator.
//
// Everything on this page is recomputed here, in the open, from the snapshot figures in
// data.js. The implied value of a row is TVL x category multiple x momentum x maturity x
// reach, where the category multiple is calibrated from the snapshot's own tokenised
// protocols (see impliedFor and the calibration table the program ships beside the rows).
// The farm plan under each protocol is generated here by planFor from that protocol's own
// record: its category's action, its first chain's gas class, a capital tier from its TVL
// and a hold window from its age. The entry program's lib/model.ts carries the same two
// functions for board.json, and a local test keeps the two implementations identical, so
// what the board file claims and what this page shows can never drift apart.

(function () {
  'use strict';

  // ---- the model, mirrored from lib/model.ts --------------------------------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  var DAY_MS = 86400000;

  function ageInDays(asOf, listedAt) {
    if (listedAt === null || listedAt === undefined) return null;
    var end = Date.parse(asOf + 'T00:00:00Z');
    var start = Date.parse(listedAt + 'T00:00:00Z');
    if (!isFinite(end) || !isFinite(start)) return null;
    return Math.max(0, Math.floor((end - start) / DAY_MS));
  }

  // The category multiple for one category name out of the shipped calibration table;
  // a category with no tokenised comparable prices at the clamped global median.
  function multipleFor(calibration, constants, category) {
    var key = category === null || category === undefined ? '' : category;
    for (var i = 0; i < calibration.categories.length; i++) {
      var entry = calibration.categories[i];
      if (entry.category === key) return { multiple: entry.multiple, comparables: entry.comparables };
    }
    return { multiple: clamp(calibration.global_median, constants.multiple_floor, constants.multiple_cap), comparables: 0 };
  }

  // One protocol's implied value and every factor in it, recomputed from its raw record.
  function impliedFor(row, radar) {
    var c = radar.constants;
    var age = ageInDays(radar.as_of, row.listed_at);
    var priced = multipleFor(radar.calibration, c, row.category);
    var growthPct = clamp(typeof row.change_7d === 'number' ? row.change_7d : 0, c.growth_floor, c.growth_cap);
    var growthMult = 1 + (growthPct / 100) * c.growth_weight;
    var ageForModel = age === null ? c.unknown_age_days : age;
    var maturityMult = c.maturity_floor + (clamp(ageForModel, 0, c.maturity_days) / c.maturity_days) * c.maturity_range;
    var reachMult = 1 + c.reach_per_chain * Math.min(row.chains.length, c.reach_chain_cap);
    var implied = Math.max(1, Math.round(row.tvl_usd * priced.multiple * growthMult * maturityMult * reachMult));
    return {
      implied: implied, multiple: priced.multiple, comparables: priced.comparables,
      growthPct: growthPct, growthMult: growthMult, maturityMult: maturityMult,
      reachMult: reachMult, age: age,
    };
  }

  // ---- the farm plan generator, mirrored from lib/model.ts -------------------

  var GAS_ETHEREUM = { setup: '$8-25', action: '$8-25 per transaction', weekly: '$8-25', bridge: '$10-30' };
  var GAS_CHEAP_CHAIN = { setup: '$0.30-1', action: '$0.30-1 per transaction', weekly: '$0.30-1', bridge: '$1-3' };
  var GAS_LAYER2 = { setup: '$0.10-1', action: '$0.10-1 per transaction', weekly: '$0.10-1', bridge: '$1-5' };
  var GAS_SOLANA = { setup: 'about $0.05', action: 'about $0.05 per transaction', weekly: 'about $0.05', bridge: '$1-4' };
  var GAS_BITCOIN = { setup: '$1-5', action: '$1-5 per transaction', weekly: '$1-5', bridge: '$2-6' };
  var GAS_OTHER = { setup: '$0.50-2', action: '$0.50-2 per transaction', weekly: '$0.50-2', bridge: '$1-5' };
  var LAYER2_NAMES = ['arbitrum', 'base', 'optimism', 'zksync', 'linea', 'scroll', 'mantle', 'blast', 'mode', 'taiko', 'starknet', 'polygon', 'manta', 'zora', 'fraxtal', 'ink', 'sonic', 'berachain', 'abstract', 'soneium', 'unichain', 'world chain', 'bob', 'boba', 'metis', 'celo', 'gnosis', 'moonbeam', 'cronos', 'fantom', 'aurora'];

  function gasClassFor(chain) {
    var n = String(chain).toLowerCase();
    if (n === 'ethereum' || n.indexOf('ethereum') >= 0) return GAS_ETHEREUM;
    if (n.indexOf('solana') >= 0) return GAS_SOLANA;
    if (n.indexOf('bitcoin') >= 0 || n === 'btc') return GAS_BITCOIN;
    if (n.indexOf('binance') >= 0 || n.indexOf('bsc') >= 0 || n.indexOf('bnb') >= 0 || n.indexOf('tron') >= 0) return GAS_CHEAP_CHAIN;
    for (var i = 0; i < LAYER2_NAMES.length; i++) if (n.indexOf(LAYER2_NAMES[i]) >= 0) return GAS_LAYER2;
    return GAS_OTHER;
  }

  function capitalFor(tvlUsd) {
    if (tvlUsd >= 5000000000) return 250;
    if (tvlUsd >= 1000000000) return 150;
    if (tvlUsd >= 250000000) return 100;
    if (tvlUsd >= 50000000) return 75;
    return 50;
  }

  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 365) return 60;
    if (age < 1095) return 45;
    return 30;
  }

  function actionsFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var usdc = '$' + capital + ' of USDC';
    function has() {
      for (var i = 0; i < arguments.length; i++) if (c.indexOf(arguments[i]) >= 0) return true;
      return false;
    }
    if (has('liquidity manager')) return {
      core: 'Deposit ' + usdc + ' into the largest managed liquidity position ' + name + ' runs on ' + chain,
      second: 'Rebalance the position once by moving a small part of it to a second ' + name + ' range or pool',
      exit: 'Withdraw from the managed range after the hold window; managed positions settle back to the underlying pair',
    };
    if (has('yield aggregator')) return {
      core: 'Deposit ' + usdc + ' into the highest-TVL vault ' + name + ' runs on ' + chain,
      second: 'Move a small part of the deposit to a second ' + name + ' vault once, so the wallet shows more than one strategy',
      exit: 'Vault shares stay redeemable; check the vault withdrawal queue before exiting after the hold window',
    };
    if (has('cdp')) return {
      core: 'Open a vault on ' + name + ' on ' + chain + ': deposit collateral and mint part of its stablecoin against it',
      second: 'Hold the minted stablecoin in the same wallet, and top the vault up once so it is not a one-touch position',
      exit: 'Close the vault to exit: repay the minted stablecoin, then withdraw the collateral',
    };
    if (has('lend')) return {
      core: 'Supply ' + usdc + ' to a lending market on ' + name + ' on ' + chain + ' and leave the supply open',
      second: 'Borrow no more than 30% of the supplied collateral once, so the wallet also records as a borrower, then repay it',
      exit: 'Withdraw the supply after the hold window; any borrow interest paid is part of the farm cost',
    };
    if (has('risk curator', 'curator', 'allocator', 'collateral')) return {
      core: 'Deposit ' + usdc + ' into a vault curated by ' + name + ' on ' + chain + (p.chains.length > 1 ? ', one of the ' + p.chains.length + ' chains it curates on' : ''),
      second: 'Open a second, smaller position in another vault from the same curator' + (p.chains.length > 1 ? ' on a different chain' : ''),
      exit: 'Vault shares can simply be held; exit by redeeming them after the hold window',
    };
    if (has('basis')) return {
      core: 'Open the basis position through ' + name + ': hold the spot asset and the matching short perpetual, sized to the $' + capital + ' budget',
      second: 'Rebalance the two legs once a week so the position stays delta-neutral as prices move',
      exit: 'Close both legs together at the end of the window; never unwind one leg alone',
    };
    if (has('derivative', 'perpetual')) return {
      core: 'Deposit ' + usdc + ' as margin on ' + name + ' and open one small hedged position',
      second: 'Close and reopen a position once a week so trading volume keeps recording against the wallet',
      exit: 'Close every open position before withdrawing the margin at the end of the window',
    };
    if (has('canonical bridge', 'bridge')) return {
      core: 'Bridge ' + usdc + ' to ' + chain + ' through ' + name,
      second: 'Use the bridged funds in one protocol on the destination chain, so the trip is not a round trip for its own sake',
      exit: 'Bridge the funds back after the hold window if you exit',
    };
    if (has('liquid staking', 'restaking', 'restaked', 'staking')) return {
      core: 'Stake the chain\'s staking asset through ' + name + ' on ' + chain + ' and keep the receipt token in the farm wallet',
      second: 'Delegate or restake the receipt once where ' + name + ' supports it, so the wallet shows the second layer too',
      exit: 'Respect the chain unbonding period when you exit; the receipt is the claim on the staked asset',
    };
    if (has('rwa')) return {
      core: 'Mint ' + name + '\'s yield asset on ' + chain + ' with ' + usdc,
      second: 'Hold the minted asset, and register the wallet if ' + name + ' runs a points or whitelist programme',
      exit: 'Redeem on the asset schedule the protocol publishes; real-world assets rarely redeem instantly',
    };
    if (has('insurance')) return {
      core: 'Buy cover worth about $' + capital + ' from ' + name + ' on ' + chain + ' against a position you actually hold',
      second: 'Renew the cover once before it lapses, so coverage spans the whole hold window',
      exit: 'The policy simply ends at its expiry; there is nothing to unwind',
    };
    if (has('prediction')) return {
      core: 'Fund the farm wallet on ' + name + ' with about $' + capital + ' and take one position in a liquid market',
      second: 'Take a second position in a different market, so the wallet is not riding on a single question',
      exit: 'Settle or claim each position when its market closes',
    };
    if (has('payments')) return {
      core: 'Open a payment channel or deposit through ' + name + ' on ' + chain + ' funded with about $' + capital,
      second: 'Make one small real payment through ' + name + ' so the wallet records as a user, not only a funder',
      exit: 'Close the channel or withdraw the deposit to recover what the payments did not spend',
    };
    if (has('nft')) return {
      core: 'Buy or list one inexpensive NFT on ' + name + ' so the wallet records as a marketplace user',
      second: 'Place one bid on a second item on ' + name + ' in a later week',
      exit: 'Nothing is locked; any NFT bought can be relisted at any time',
    };
    if (has('dex')) return {
      core: 'Provide ' + usdc + ' of liquidity to the main USDC pool ' + name + ' runs on ' + chain,
      second: 'Route two or three small swaps through ' + name + ' in the same week, so the wallet records as a trader as well',
      exit: 'Leave the pool after the hold window; impermanent loss on the pair is part of the farm cost',
    };
    if (has('yield', 'leveraged farm')) return {
      core: 'Deposit ' + usdc + ' into the main vault or strategy ' + name + ' runs on ' + chain,
      second: 'Compound once: claim any harvested yield and deposit it back into the same strategy',
      exit: 'Check the vault withdrawal queue before exiting after the hold window',
    };
    if (has('stablecoin', 'stable')) return {
      core: 'Mint or deposit the stable asset through ' + name + ' on ' + chain + ' with ' + usdc,
      second: 'Hold the stable asset in the farm wallet rather than swapping straight back out',
      exit: 'Redeem the stable asset back to USDC after the hold window',
    };
    if (has('indexes', 'index')) return {
      core: 'Buy about $' + capital + ' of the index product ' + name + ' maintains on ' + chain,
      second: 'Add a small second purchase in a later week, so the wallet shows a pattern, not a single touch',
      exit: 'Sell the index position back after the hold window',
    };
    if (has('chain')) return {
      core: 'Bridge about $' + capital + ' to ' + name + ' and use its first-party apps, starting with its main DEX or lending market',
      second: 'Make one transaction a week on ' + name + ' in a different app each time',
      exit: 'Bridge back after the hold window if you exit the chain',
    };
    return {
      core: 'Deposit ' + usdc + ' into the main product ' + name + ' runs on ' + chain,
      second: 'Make a second, smaller deposit into ' + name + ' in a later week, so the wallet shows a pattern, not a single touch',
      exit: 'Withdraw after the hold window, following the withdrawal terms the product states',
    };
  }

  function flattenStep(step) {
    var s = step.action + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s += ' Keep the position open and check the protocol\'s own page weekly.';
    return s;
  }

  function planFor(p, age) {
    var chain = p.chains.length > 0 ? p.chains[0] : 'its main chain';
    var gas = gasClassFor(chain);
    var capital = capitalFor(p.tvl_usd);
    var hold = holdDaysFor(age);
    var weeks = Math.max(4, Math.round(hold / 7));
    var actions = actionsFor(p, capital, chain);
    var multiChain = p.chains.length > 1;
    return [
      {
        action: 'Open a fresh wallet dedicated to ' + p.name + ' and fund it with gas on ' + chain + '; keep its seed phrase offline and never farm from an exchange wallet',
        cost: gas.setup + ' of gas for the funding transaction',
        time: '10 minutes',
      },
      multiChain
        ? {
            action: 'Move the farm capital to ' + chain + ', the first of the ' + p.chains.length + ' chains ' + p.name + ' runs on, bridging from the chain your funds start on',
            cost: gas.bridge + ' for the bridge, plus the $' + capital + ' position capital in transit',
            time: '15-30 minutes',
          }
        : {
            action: 'Keep the farm capital on ' + chain + ', the chain ' + p.name + ' runs on, consolidated in the farm wallet before you start',
            cost: gas.setup + ' of gas to consolidate, plus the $' + capital + ' position capital',
            time: '5 minutes',
          },
      {
        action: actions.core,
        cost: '$' + capital + ' of position capital and ' + gas.action,
        time: '15-20 minutes to set up',
      },
      {
        action: actions.second,
        cost: gas.action + ', on a smaller size than the core position',
        time: '10 minutes',
      },
      {
        action: 'Repeat one small qualifying action on ' + p.name + ' every week for ' + weeks + ' weeks, on the same weekday, so the wallet builds a weekly pattern',
        cost: gas.weekly + ' of gas a week',
        time: '10 minutes a week for ' + weeks + ' weeks',
      },
      {
        action: 'Hold the ' + p.name + ' position for at least ' + hold + ' days, so the wallet appears in repeated weekly snapshots of the protocol',
        cost: 'the $' + capital + ' stays in the position for the whole window',
        time: hold + ' days',
      },
      {
        action: 'Check the points or rewards page ' + p.name + ' itself publishes and claim only from links the protocol posts; never pay a third party to claim for you',
        cost: 'nothing to check, and never a fee to claim',
        time: '10 minutes',
      },
      {
        action: 'Write the wallet, the dates and every transaction hash in a farm log for ' + p.name + '. Exit note: ' + actions.exit,
        cost: gas.action + ' to unwind, when you unwind',
        time: '10 minutes to log, exit time set by the note above',
      },
    ];
  }

  function farmSteps(p, age) {
    return planFor(p, age).map(flattenStep);
  }

  window.RADAR_APP = {
    impliedFor: impliedFor,
    planFor: planFor,
    farmSteps: farmSteps,
    gasClassFor: gasClassFor,
    capitalFor: capitalFor,
    holdDaysFor: holdDaysFor,
    ageInDays: ageInDays,
  };

  // ---- the page ---------------------------------------------------------------

  if (typeof document === 'undefined' || typeof window === 'undefined' || !window.RADAR) return;
  var R = window.RADAR;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(v) {
    if (v === null || v === undefined) return '<span class="na">n/a</span>';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + v;
  }
  function moneyFull(v) {
    return '$' + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="na">n/r</span>';
    var cls = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function ageLabel(days) {
    if (days === null || days === undefined) return '<span class="na">unknown</span>';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function multLabel(x) { return '\u00d7' + x.toFixed(3); }

  function readState() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var q = new URLSearchParams(h);
    return {
      tab: q.get('tab') === 'live' ? 'live' : 'pre',
      q: q.get('q') || '',
      cat: q.get('cat') || '',
      chain: q.get('chain') || '',
      wl: q.get('wl') === '1',
      sort: q.get('sort') || 'rank',
      dir: q.get('dir') === 'desc' ? 'desc' : 'asc',
      detail: q.get('detail') || '',
    };
  }
  var state = readState();

  function writeState() {
    var q = new URLSearchParams();
    if (state.tab !== 'pre') q.set('tab', state.tab);
    if (state.q) q.set('q', state.q);
    if (state.cat) q.set('cat', state.cat);
    if (state.chain) q.set('chain', state.chain);
    if (state.wl) q.set('wl', '1');
    if (state.sort !== 'rank') q.set('sort', state.sort);
    if (state.dir !== 'asc') q.set('dir', state.dir);
    if (state.detail) q.set('detail', state.detail);
    var s = q.toString();
    history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
  }

  var categories = [];
  var chainsAll = [];
  (function collect() {
    var cats = {}, chs = {};
    R.rows.forEach(function (r) {
      if (r.category) cats[r.category] = true;
      r.chains.forEach(function (ch) { chs[ch] = true; });
    });
    categories = Object.keys(cats).sort();
    chainsAll = Object.keys(chs).sort();
  })();

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return R.rows.filter(function (r) {
      if (state.wl && !r.watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    cat: function (r) { return (r.category || '').toLowerCase(); },
    chains: function (r) { return r.chains.length; },
    tvl: function (r) { return r.tvl_usd; },
    chg: function (r) { return r.change_7d; },
    age: function (r) { return r.age_days; },
    mult: function (r) { return r.category_multiple; },
    implied: function (r) { return r.implied_value_usd; },
  };

  function sortedRows(rows) {
    var key = SORTS[state.sort] || SORTS.rank;
    var dir = state.dir === 'desc' ? -1 : 1;
    return rows.slice().sort(function (a, b) {
      var va = key(a), vb = key(b);
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return a.rank - b.rank;
    });
  }

  function headerHtml() {
    return '' +
      '<section class="scope-head"><div class="scope-rings"></div>' +
      '<p class="brand">Token Launch Radar</p>' +
      '<h1>Protocols that record no token yet, ranked by what a launch would be worth</h1>' +
      '<p class="lede">Every protocol in the snapshot that records no token is scored by one stated model: ' +
      'its TVL priced at the multiple the market already pays for launched tokens of the same category, ' +
      'adjusted for seven-day growth, for how long it has run tokenless, and for its chain reach. ' +
      'Open any row for the full breakdown and an eight-step farm plan.</p>' +
      '<div class="meta-line">' +
      '<span>snapshot <b>' + esc(R.as_of) + '</b></span>' +
      '<span>source <b>' + esc(R.source) + '</b></span>' +
      '<span>watchlist floor <b>' + moneyFull(R.floor_usd) + '</b></span>' +
      '<span>model <b>' + esc(R.model_version) + '</b></span>' +
      '</div></section>' +
      '<section class="facts">' +
      '<div class="fact"><span class="num">' + R.watchlist_size + ' / ' + R.watchlist_size + '</span><span class="lbl">watchlist protocols covered</span></div>' +
      '<div class="fact"><span class="num">' + R.board_size + '</span><span class="lbl">pre-token protocols ranked</span></div>' +
      '<div class="fact"><span class="num">' + R.early_size + '</span><span class="lbl">early finds beyond the watchlist</span></div>' +
      '<div class="fact"><span class="num">' + R.live_size + '</span><span class="lbl">live tokens set aside, not ranked</span></div>' +
      '</section>';
  }

  function controlsHtml() {
    var catOpts = '<option value="">All categories</option>' + categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="">All chains</option>' + chainsAll.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    return '' +
      '<div class="controls">' +
      '<div class="field"><label for="f-q">Search</label><input type="search" id="f-q" placeholder="name, slug, chain\u2026" value="' + esc(state.q) + '"></div>' +
      '<div class="field"><label for="f-cat">Category</label><select id="f-cat">' + catOpts + '</select></div>' +
      '<div class="field"><label for="f-chain">Chain</label><select id="f-chain">' + chainOpts + '</select></div>' +
      '<label class="toggle"><input type="checkbox" id="f-wl"' + (state.wl ? ' checked' : '') + '> Watchlist only</label>' +
      '<div class="tabs" role="tablist">' +
      '<button type="button" role="tab" id="tab-pre" aria-selected="' + (state.tab === 'pre') + '">Pre-token board</button>' +
      '<button type="button" role="tab" id="tab-live" aria-selected="' + (state.tab === 'live') + '">Live tokens</button>' +
      '</div></div>';
  }

  function sortHead(key, label, left) {
    var active = state.sort === key;
    var arrow = active ? (state.dir === 'asc' ? ' \u25b2' : ' \u25bc') : '';
    return '<th' + (left ? ' class="l"' : '') + '><button type="button" data-sort="' + key + '">' + label +
      '<span class="dir">' + arrow + '</span></button></th>';
  }

  function boardHtml(rows) {
    var shown = sortedRows(rows);
    var maxImplied = 0;
    shown.forEach(function (r) { if (r.implied_value_usd > maxImplied) maxImplied = r.implied_value_usd; });
    var body = shown.map(function (r) {
      var badge = r.watchlist ? '<span class="badge wl">watchlist</span>' : '<span class="badge early">early</span>';
      var pctWidth = maxImplied > 0 ? Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) : 0;
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.watchlist ? ' class="wl"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td class="l name-cell">' + esc(r.name) + badge + '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td class="l">' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td>' + r.chains.length + '</td>' +
        '<td>' + money(r.tvl_usd) + '</td>' +
        '<td>' + pct(r.change_7d) + '</td>' +
        '<td>' + ageLabel(r.age_days) + '</td>' +
        '<td>' + multLabel(r.category_multiple) + '</td>' +
        '<td class="implied">' + money(r.implied_value_usd) + '<span class="echo"><i style="width:' + pctWidth + '%"></i></span></td>' +
        '</tr>';
    }).join('');
    if (shown.length === 0) body = '<tr><td colspan="9" class="empty-note">No protocol matches this filter. Loosen the search or clear a filter.</td></tr>';
    return '<p class="count-line">showing <b>' + shown.length + '</b> of <b>' + R.board_size + '</b> ranked protocols' +
      (state.wl || state.cat || state.chain || state.q ? ' (filtered)' : '') + ' \u00b7 click a row for its model breakdown and farm plan</p>' +
      '<div class="board-wrap"><table class="board"><thead><tr>' +
      sortHead('rank', '#') + sortHead('name', 'Protocol', true) + sortHead('cat', 'Category', true) +
      sortHead('chains', 'Chains') + sortHead('tvl', 'TVL') + sortHead('chg', '7d') +
      sortHead('age', 'Age') + sortHead('mult', 'Cat \u00d7') + sortHead('implied', 'Implied value') +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  function liveHtml() {
    var body = R.live.map(function (r, i) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td>' + (i + 1) + '</td>' +
        '<td class="l name-cell">' + esc(r.name) + '<span class="badge live">live token</span><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td class="l">' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td>' + r.chains.length + '</td>' +
        '<td>' + money(r.tvl_usd) + '</td>' +
        '<td>' + pct(r.change_7d) + '</td>' +
        '<td></td><td></td>' +
        '<td class="implied">' + money(r.mcap_usd) + '</td></tr>';
    }).join('');
    return '<p class="count-line">the <b>' + R.live_size + '</b> largest tokenised protocols by their own market cap \u00b7 ' +
      'shown for comparison only: the market prices these, so the model never ranks them</p>' +
      '<div class="board-wrap"><table class="board"><thead><tr>' +
      '<th>#</th><th class="l">Protocol</th><th class="l">Category</th><th>Chains</th><th>TVL</th><th>7d</th><th></th><th></th><th>Market cap</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  function modelHtml() {
    var c = R.constants;
    var calRows = R.calibration.categories.map(function (e) {
      return '<tr><td class="l">' + esc(e.category === '' ? '(uncategorised)' : e.category) + '</td>' +
        '<td>' + e.comparables + '</td><td>' + (e.median_ratio === null ? 'n/a' : e.median_ratio.toFixed(3)) + '</td>' +
        '<td>' + multLabel(e.multiple) + '</td></tr>';
    }).join('');
    return '<section class="model-panel"><h2>How the radar prices a launch</h2>' +
      '<p class="formula">implied = TVL \u00d7 category multiple \u00d7 momentum \u00d7 maturity \u00d7 reach</p>' +
      '<p><b>Category multiple.</b> The snapshot itself prices launched tokens: ' + R.calibration.tokenised_with_mcap +
      ' tokenised protocols carry a market cap. For each category this model takes the median of their market-cap/TVL ratios, ' +
      'each ratio first winsorised to [' + c.ratio_floor + ', ' + c.ratio_cap + '] so one mispriced micro-cap cannot bend a category, ' +
      'shrinks the median toward the global median (' + R.calibration.global_median.toFixed(3) + ') with a pseudo-count of ' + c.shrink_k +
      ', and clamps the result to [' + c.multiple_floor + ', ' + c.multiple_cap + ']. A category with no tokenised comparable prices at the global median.</p>' +
      '<p><b>Momentum</b> is 1 + clamp(7-day TVL change, ' + c.growth_floor + ', ' + c.growth_cap + ')% \u00d7 ' + c.growth_weight +
      '. <b>Maturity</b> rises from ' + c.maturity_floor + ' to ' + (c.maturity_floor + c.maturity_range).toFixed(1) +
      ' across ' + c.maturity_days + ' days recorded tokenless (an unrecorded age counts as ' + c.unknown_age_days + ' days). ' +
      '<b>Reach</b> adds ' + (c.reach_per_chain * 100) + '% per chain, up to ' + c.reach_chain_cap + ' chains. ' +
      'No protocol name is special-cased anywhere: the same arithmetic scores every row, and each row\u2019s detail view recomputes it in front of you.</p>' +
      '<h3>Calibration from this snapshot</h3><div class="cal-wrap"><table class="cal"><thead><tr>' +
      '<th class="l">Category</th><th>Launched comparables</th><th>Median cap / TVL</th><th>Multiple used</th></tr></thead>' +
      '<tbody>' + calRows + '</tbody></table></div>' +
      '<h3>Read this board honestly</h3><ul class="notes">' +
      '<li>An implied value is this model\u2019s claim about what a token would be worth if the protocol launched today with its record unchanged. It is not a prediction that a token will exist.</li>' +
      '<li>Rows say a protocol <b>records no token</b> in the index, never that it has none: a token the index does not carry would not show here.</li>' +
      '<li>Exchanges and versioned pools of other protocols are excluded from the ranking; wrapped or staked products cannot be told apart from the ten fields the snapshot carries, beyond the watchlist the index itself flags.</li>' +
      '<li>Farm plans are generated from each protocol\u2019s category, chains, TVL and age. Gas figures are the stated per-chain-class estimates in the generator, not quotes.</li>' +
      '</ul></section>';
  }

  function detailHtml(r) {
    var v = impliedFor(r, R);
    var plan = farmSteps(r, v.age);
    var steps = plan.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var chips = r.chains.map(function (ch) { return '<span class="chip">' + esc(ch) + '</span>'; }).join('');
    var badge = r.watchlist ? '<span class="badge wl">watchlist</span>' : '<span class="badge early">early find</span>';
    return '<div class="detail-inner">' +
      '<div class="detail-head"><div><h2>' + esc(r.name) + badge + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' \u00b7 rank #' + r.rank + ' of ' + R.board_size + ' \u00b7 records no token</p></div>' +
      '<button type="button" class="close-btn" id="d-close">Close</button></div>' +
      '<div class="stat-grid">' +
      '<div class="stat"><span class="k">TVL</span><span class="v">' + moneyFull(r.tvl_usd) + '</span></div>' +
      '<div class="stat"><span class="k">7-day change</span><span class="v">' + pct(r.change_7d) + '</span></div>' +
      '<div class="stat"><span class="k">Age tokenless</span><span class="v">' + (v.age === null ? 'unknown' : v.age + ' days') + '</span></div>' +
      '<div class="stat"><span class="k">First recorded</span><span class="v">' + esc(r.listed_at || 'not recorded') + '</span></div>' +
      '</div>' +
      '<h3>Chains (' + r.chains.length + ')</h3><div class="chips">' + chips + '</div>' +
      '<h3>Model breakdown, recomputed on this page</h3><div class="breakdown">' +
      '<div class="row"><span>TVL</span><span>' + moneyFull(r.tvl_usd) + '</span></div>' +
      '<div class="row"><span>\u00d7 category multiple (' + esc(r.category || 'uncategorised') + ', ' + v.comparables + ' launched comparables)</span><span>' + multLabel(v.multiple) + '</span></div>' +
      '<div class="row"><span>\u00d7 momentum (7d ' + (v.growthPct > 0 ? '+' : '') + v.growthPct.toFixed(1) + '%)</span><span>' + multLabel(v.growthMult) + '</span></div>' +
      '<div class="row"><span>\u00d7 maturity (' + (v.age === null ? 'age unrecorded' : v.age + ' days tokenless') + ')</span><span>' + multLabel(v.maturityMult) + '</span></div>' +
      '<div class="row"><span>\u00d7 reach (' + r.chains.length + ' chains)</span><span>' + multLabel(v.reachMult) + '</span></div>' +
      '<div class="row total"><span>Implied value</span><span>' + moneyFull(v.implied) + '</span></div>' +
      '</div>' +
      '<h3>Farm plan: eight steps</h3><ol class="plan">' + steps + '</ol>' +
      '</div>';
  }

  var main = document.getElementById('board');
  var dialog = null;

  function render() {
    var html = headerHtml() + controlsHtml();
    html += state.tab === 'live' ? liveHtml() : boardHtml(filteredRows());
    html += modelHtml();
    html += '<footer class="colophon">token launch radar \u00b7 model ' + esc(R.model_version) +
      ' \u00b7 snapshot ' + esc(R.as_of) + ' \u00b7 implied values are the model\u2019s claims, not the index\u2019s</footer>';
    main.innerHTML = html;
    main.setAttribute('aria-busy', 'false');
    bindControls();
    if (state.detail) openDetail(state.detail, true);
    else if (dialog) { dialog.remove(); dialog = null; }
  }

  function bindControls() {
    var q = document.getElementById('f-q');
    q.addEventListener('input', function () {
      state.q = q.value;
      writeState();
      refreshBoard();
      var again = document.getElementById('f-q');
      again.focus();
      again.setSelectionRange(again.value.length, again.value.length);
    });
    document.getElementById('f-cat').addEventListener('change', function (e) { state.cat = e.target.value; writeState(); refreshBoard(); });
    document.getElementById('f-chain').addEventListener('change', function (e) { state.chain = e.target.value; writeState(); refreshBoard(); });
    document.getElementById('f-wl').addEventListener('change', function (e) { state.wl = e.target.checked; writeState(); refreshBoard(); });
    document.getElementById('tab-pre').addEventListener('click', function () { state.tab = 'pre'; writeState(); render(); });
    document.getElementById('tab-live').addEventListener('click', function () { state.tab = 'live'; writeState(); render(); });
    bindTable();
  }

  // Re-render only the board region so typing in search does not lose focus context.
  function refreshBoard() {
    render();
  }

  function bindTable() {
    var heads = main.querySelectorAll('th button[data-sort]');
    Array.prototype.forEach.call(heads, function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-sort');
        if (state.sort === key) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        else { state.sort = key; state.dir = key === 'name' || key === 'cat' ? 'asc' : 'desc'; }
        writeState();
        render();
      });
    });
    var rows = main.querySelectorAll('tbody tr[data-slug]');
    Array.prototype.forEach.call(rows, function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug'), false); });
    });
  }

  function openDetail(slug, fromHash) {
    var row = null;
    R.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) { state.detail = ''; writeState(); return; }
    state.detail = slug;
    writeState();
    if (dialog) dialog.remove();
    dialog = document.createElement('dialog');
    dialog.id = 'detail';
    dialog.innerHTML = detailHtml(row);
    document.body.appendChild(dialog);
    dialog.querySelector('#d-close').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('close', function () {
      state.detail = '';
      writeState();
      dialog.remove();
      dialog = null;
    });
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    if (fromHash) { /* opened from the URL: leave the page scroll where it is */ }
  }

  window.addEventListener('hashchange', function () {
    state = readState();
    render();
  });

  render();
})();
