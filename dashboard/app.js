// Token Launch Radar — dashboard. Reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the peer-priced board: spotlight cards, a filterable and sortable table, a live
// token view set apart from the ranking, and a per-protocol detail drawer whose implied value
// is recomputed in the page from the same figures board.json carries. No network, no fetch:
// every byte it shows arrived in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, watchOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // The model, recomputed in the page: peer multiple x momentum x maturity x reach on TVL.
  // peer_multiple arrives per row (the category median of live peers, shrunk to the global
  // median), so this arithmetic is exactly the arithmetic lib/model.ts ran for board.json.
  function impliedOf(row) {
    var m = DATA.model;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var reach = 1 + m.reach_per_chain * Math.min(Math.max((row.chains || []).length - 1, 0), m.reach_max_extra_chains);
    return Math.max(1, Math.round(row.tvl_usd * row.peer_multiple * growthMult * maturity * reach));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // ---- The farm plan, derived exactly as lib/model.ts derives it for board.json: the
  // protocol's family (from its category), its chains, its TVL and its age decide the action,
  // the second action, the capital, the hold and the risk check. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function secondChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : null; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 300;
    if (p.tvl_usd >= 1e9) return 250;
    if (p.tvl_usd >= 2.5e8) return 200;
    if (p.tvl_usd >= 1e8) return 150;
    if (p.tvl_usd >= 2.5e7) return 100;
    return 75;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function familyOf(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('basis') >= 0) return 'lending';
    if (c.indexOf('dex') >= 0 || c.indexOf('amm') >= 0) return 'dex';
    if (c.indexOf('bridge') >= 0) return 'bridge';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'staking';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'derivatives';
    if (c.indexOf('prediction') >= 0) return 'prediction';
    if (c.indexOf('stable') >= 0) return 'stable';
    if (c.indexOf('rwa') >= 0) return 'rwa';
    if (c.indexOf('insurance') >= 0) return 'insurance';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0) return 'yield';
    if (c === 'chain') return 'chain';
    if (c.indexOf('payment') >= 0) return 'payments';
    return 'other';
  }
  function actionFor(p, capital, chain) {
    var name = p.name;
    switch (familyOf(p)) {
      case 'lending': return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + '; if it runs curated vaults, pick the largest USDC vault and keep the vault shares in the wallet.';
      case 'dex': return 'Provide $' + capital + ' split evenly between USDC and the chain\'s main asset in ' + name + '\'s largest pool on ' + chain + ' and keep the LP position open.';
      case 'bridge': return 'Bridge $' + capital + ' of USDC from Ethereum to ' + chain + ' through ' + name + ', then deposit the bridged funds in its destination app instead of bridging straight back.';
      case 'staking': return 'Stake $' + capital + ' worth of the chain\'s staking asset through ' + name + ' on ' + chain + ' and keep the staking receipt token in the wallet.';
      case 'derivatives': return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position (long and short of equal size) so the account trades without directional risk.';
      case 'prediction': return 'Fund ' + name + ' with $' + capital + ' and place one position in its most liquid market, sized under a fifth of the deposit.';
      case 'stable': return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold the minted asset in the wallet.';
      case 'rwa': return 'Mint $' + capital + ' of ' + name + '\'s yield-bearing asset on ' + chain + ' and hold it; do not sell it into a thin pool.';
      case 'insurance': return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' for the longest term it offers and keep the policy NFT in the wallet.';
      case 'yield': return 'Deposit $' + capital + ' into ' + name + '\'s main vault on ' + chain + ' and keep the vault shares; switch auto-compounding on if it offers it.';
      case 'chain': return 'Bridge $' + capital + ' of USDC onto ' + name + ' and make it your active wallet chain: pay gas and make your weekly transactions there.';
      case 'payments': return 'Route $' + capital + ' of real payments or transfers through ' + name + ' over the hold period instead of a one-off test transaction.';
      default: return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' through its main app and keep the position open.';
    }
  }
  function secondFor(p, chain) {
    var name = p.name;
    switch (familyOf(p)) {
      case 'lending': return 'Borrow a small amount (under 30% of what you supplied) against the position on ' + name + ', then repay it a week later; a clean borrow-and-repay is the activity lending protocols count most.';
      case 'dex': return 'Make two swaps a week through ' + name + '\'s own interface on ' + chain + ', even small ones, so the wallet shows trading activity and not only liquidity.';
      case 'bridge': return 'Bridge a second, smaller amount through ' + name + ' at least two weeks after the first, in the opposite direction, so the wallet is active in more than one period.';
      case 'staking': return 'Claim or restake the staking rewards on ' + name + ' once, and vote with the receipt token if it carries governance weight.';
      case 'derivatives': return 'Close and reopen the hedge once a week on ' + name + ' so the account builds a trading history across several weeks, keeping the two legs equal.';
      case 'prediction': return 'Place one position a week on ' + name + ' in different markets, settling each before opening the next.';
      case 'stable': return 'Use the minted asset once inside ' + name + '\'s own ecosystem (a pool deposit or a payment) so the wallet shows the asset moving, not only minting.';
      case 'rwa': return 'Claim the yield on ' + name + ' once when it is offered, and keep the claim transaction in the farm log as proof of a full cycle.';
      case 'insurance': return 'Renew or extend the ' + name + ' cover once before it lapses, so the wallet holds cover in two separate periods.';
      case 'yield': return 'Harvest or claim the vault yield on ' + name + ' once, then redeposit it into the same vault.';
      case 'chain': return 'Use two different apps on ' + name + ' each week (a swap and a lending deposit, for example) so the wallet is a real chain user, not a bridge tourist.';
      case 'payments': return 'Make at least one payment a week through ' + name + ' for the whole hold, to the same counterparty where you can, so the history reads as real usage.';
      default: return 'Repeat the main action on ' + name + ' once a fortnight with a small amount, so the wallet is active in several separate weeks.';
    }
  }
  function riskFor(p) {
    var name = p.name;
    switch (familyOf(p)) {
      case 'lending': return 'Risk check: on ' + name + ', keep the borrow health factor above 2 and never borrow against a volatile asset you cannot top up within a day; liquidation, not the airdrop, is the real cost.';
      case 'dex': return 'Risk check: on ' + name + ', an LP position can drift from its starting mix (impermanent loss); withdraw a test amount first and compare what comes back with what went in.';
      case 'bridge': return 'Risk check: bridges are the most-hacked contracts in this list; on ' + name + ', move the position in two halves a day apart and never leave more on the bridge chain than the plan needs.';
      case 'staking': return 'Risk check: on ' + name + ', staking can carry an unbonding wait and slashing risk; read the exit window before staking and keep the receipt token, it is the claim on the stake.';
      case 'derivatives': return 'Risk check: on ' + name + ', a hedge that drifts is a directional bet; check both legs daily and close both if one leg is liquidated or closed by the venue.';
      case 'prediction': return 'Risk check: on ' + name + ', every position can settle at zero; the capital in the plan is the most this farm may lose, so never top it up to chase a market.';
      case 'stable': return 'Risk check: on ' + name + ', a minted stable asset can depeg; watch its price weekly and exit to USDC first if it trades under $0.98 for two checks in a row.';
      case 'rwa': return 'Risk check: on ' + name + ', redemptions can be gated or slow because the yield comes from off-chain assets; test a small redemption before the hold ends, not after.';
      case 'insurance': return 'Risk check: on ' + name + ', cover pays only for the events its terms name; read the exclusions page before buying, and keep the policy active for the full hold.';
      case 'yield': return 'Risk check: on ' + name + ', vault yield can come from incentives that end without notice; if the vault\'s rate halves, keep the position (the farm is the activity) but add nothing more.';
      case 'chain': return 'Risk check: on ' + name + ', a young chain\'s bridges and apps are its weak points; keep only the plan\'s capital on it and sweep spare funds back to Ethereum weekly.';
      case 'payments': return 'Risk check: on ' + name + ', send a $5 test payment first and confirm it arrives before routing the plan\'s full amount.';
      default: return 'Risk check: on ' + name + ', withdraw a small test amount in the first week; a protocol you cannot exit is not worth farming at any implied value.';
    }
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var second = secondChainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = capital >= 200 ? 8 : capital >= 150 ? 6 : 4;
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm ' + p.name + ' with, and keep its seed phrase offline, never in a screenshot or a cloud note.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: 'Open ' + p.name + '\'s app only from its official account or a listing you already trust, and check whether it runs a points or rewards page; if it does, enrol the fresh wallet before moving any money.', cost: 'nothing to check, and never pay anyone to enrol or to claim', time: '10 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: secondFor(p, chain), cost: 'about $2 of gas per action', time: '10 minutes a week' },
      { text: second === null ? 'Keep one qualifying action a week on ' + chain + ' for the whole hold, on different days, so the wallet reads as a regular user of ' + p.name + ' and not a single burst.' : 'Split the weekly action between ' + chain + ' and ' + second + ', the two chains ' + p.name + ' is largest on, so the wallet qualifies on both networks.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot, then check the points or rewards page before withdrawing anything.', cost: 'the $' + capital + ' stays in the position for the hold', time: hold + ' days' },
      { text: riskFor(p) + ' Log the wallet, dates and every transaction hash in a farm log as you go.', cost: 'nothing but the log, and the test withdrawal costs about $2 of gas', time: '10 minutes a week' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('wl') === '1') state.watchOnly = true;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchOnly) params.set('wl', '1');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchOnly && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.minTvl > 0 && r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'peer') { av = a.peer_multiple; bv = b.peer_multiple; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Launch Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function lede() {
    var totalTvl = DATA.rows.reduce(function (n, r) { return n + r.tvl_usd; }, 0);
    var totalImplied = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Every pre-token protocol, ranked by what its peers say it is worth' }),
        el('p', null,
          'The board prices each protocol with the multiple the market already pays for live protocols in its own category — ',
          el('b', { text: 'x' + DATA.peer_global + ' of TVL' }),
          ' across ' + DATA.peer_live_count + ' live peers on this snapshot — then adjusts for 7-day momentum, years run with no token on record, and chain reach. The 40-protocol watchlist is the floor, not the board: ' + DATA.early_size + ' early protocols below the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor are ranked too, because a radar that only sees giants finds nothing early. Implied value is this model\'s claim, not a promise, and no protocol here is predicted to issue a token.'
        )
      ),
      el('div', { class: 'kpis' },
        el('div', { class: 'kpi' }, el('span', { text: 'Pre-token protocols ranked' }), el('b', { text: String(DATA.board_size) }), el('em', { text: DATA.watchlist_size + ' watchlist + ' + DATA.early_size + ' early' })),
        el('div', { class: 'kpi' }, el('span', { text: 'Peer multiple (global median)' }), el('b', { text: 'x' + DATA.peer_global }), el('em', { text: 'from ' + DATA.peer_live_count + ' live-token peers' })),
        el('div', { class: 'kpi' }, el('span', { text: 'TVL covered by the board' }), el('b', { text: fmtUsd(totalTvl) }), el('em', { text: 'across every ranked row' })),
        el('div', { class: 'kpi' }, el('span', { text: 'Total implied value' }), el('b', { text: fmtUsd(totalImplied) }), el('em', { text: 'the board\'s own claim, summed' }))
      )
    );
  }

  function spotlight() {
    var top = DATA.rows.slice(0, 5);
    return el('section', { class: 'spot', 'aria-label': 'Top five by implied value' },
      top.map(function (r) {
        return el('button', { class: 'spot-card', type: 'button', onclick: function () { state.tab = 'pre-token'; render(); openDetail(r.slug); } },
          el('span', { class: 'rk', text: '#' + r.rank + (r.watchlist ? ' · WATCHLIST' : ' · EARLY') }),
          el('span', { class: 'nm', text: r.name }),
          el('span', { class: 'vl', text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'sb', text: (r.category || 'Other') + ' · TVL ' + fmtUsd(r.tvl_usd) + ' · peer x' + r.peer_multiple })
        );
      })
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); renderBoardOnly(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var tvlSel = el('select', { id: 'mintvl', 'aria-label': 'Minimum TVL' },
      el('option', { value: '0', text: 'Any TVL' }),
      el('option', { value: '25000000', text: 'TVL $25M+' }),
      el('option', { value: '50000000', text: 'TVL $50M+ (the floor)' }),
      el('option', { value: '100000000', text: 'TVL $100M+' }),
      el('option', { value: '500000000', text: 'TVL $500M+' })
    );
    tvlSel.value = String(state.minTvl);
    tvlSel.addEventListener('change', function () { state.minTvl = Number(tvlSel.value); render(); });
    var wl = el('input', { type: 'checkbox', id: 'wl' });
    if (state.watchOnly) wl.setAttribute('checked', 'checked');
    wl.addEventListener('change', function () { state.watchOnly = wl.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live tokens (the peers)', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('label', { for: 'mintvl', text: 'Size' }), tvlSel),
      el('label', { class: 'check' }, wl, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'View' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', id: 'rowcount', text: '' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    var count = document.getElementById('rowcount');
    if (count) count.textContent = list.length + ' of ' + DATA.board_size + ' rows shown';
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search, widen the size floor or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; state.watchOnly = false; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, r.watchlist ? el('span', { class: 'wl', text: 'WATCHLIST' }) : null),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: 'x' + r.peer_multiple }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token on record' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its pricing breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('peer', 'Peer x'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var count = document.getElementById('rowcount');
    if (count) count.textContent = DATA.live.length + ' live-token peers shown';
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_tvl === null ? 'n/a' : 'x' + r.mcap_tvl }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'The peers: these protocols already trade, so their market cap is a fact, not a model. Their mcap/TVL ratios are the raw material of the peer multiples that price the pre-token board; they are never ranked with it.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How each implied value is priced — model ' + DATA.model_version }),
      el('div', { class: 'formula', text: 'implied = round( TVL x peer_multiple(category) x (1 + clamp(7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age, ' + m.maturity_days + 'd) / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.reach_per_chain + ' x extra chains, max 4) )' }),
      el('div', { class: 'cols' },
        el('div', { class: 'col' }, el('b', { text: '1 · Peer multiple' }), el('span', { text: 'The median mcap/TVL of the live protocols in the same category, winsorised and shrunk toward the global median x' + DATA.peer_global + ' by sample size. No live peers in a category means the global median itself.' })),
        el('div', { class: 'col' }, el('b', { text: '2 · Momentum' }), el('span', { text: 'Seven-day TVL growth, clamped to +/-40% and weighted at 0.75, so one hot or cold week moves a price by at most 30%. Unreported growth counts as zero.' })),
        el('div', { class: 'col' }, el('b', { text: '3 · Maturity' }), el('span', { text: 'Years listed with no token on record, up to four. A protocol that has run for years has demonstrated the demand a launch would price; an unknown age counts as one year, stated openly.' })),
        el('div', { class: 'col' }, el('b', { text: '4 · Reach' }), el('span', { text: '5% per extra chain up to five chains: each network is another user base a token can be distributed to on day one.' }))
      ),
      el('p', { class: 'sub', text: 'One function scores every row; no protocol name is special-cased anywhere in the model or the farm plans. Run the program on a future snapshot and the peer multiples, the board and the plans all rebuild themselves from that snapshot alone. Source: ' + DATA.source + '.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); render(); });

  function meter(label, value, shown, frac) {
    return el('div', null,
      el('div', null, el('span', { text: label }), el('b', { class: 'num', text: shown })),
      el('div', { class: 'meter', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.min(100, Math.round(frac * 100))) + '%' }))
    );
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' · watchlist' : ' · early, below the floor') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + (row.listed_at ? ' · listed ' + row.listed_at : ' · listing date not recorded') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Pricing breakdown' }),
      el('div', { class: 'equation' },
        meter('TVL (snapshot)', row.tvl_usd, fmtUsd(row.tvl_usd), Math.min(1, row.tvl_usd / 3e9)),
        meter('Peer multiple x', row.peer_multiple, 'x' + row.peer_multiple, row.peer_multiple / 1.25),
        meter('Momentum x', row.growth_multiplier, 'x' + row.growth_multiplier + ' (' + fmtPct(row.change_7d) + ' in 7d)', (row.growth_multiplier - 0.7) / 0.6),
        meter('Maturity x', row.maturity_multiplier, 'x' + row.maturity_multiplier + ' (' + fmtAge(row.age_days) + ' with no token on record)', (row.maturity_multiplier - 0.72) / 0.38),
        meter('Reach x', row.reach_multiplier, 'x' + row.reach_multiplier + ' (' + (row.chains ? row.chains.length : 0) + ' chain' + (row.chains && row.chains.length === 1 ? '' : 's') + ')', (row.reach_multiplier - 1) / 0.2),
        meter('Implied value', row.implied_value_usd, fmtUsd(row.implied_value_usd), Math.min(1, row.implied_value_usd / 5e8))
      ),
      el('p', { class: 'note', text: row.peer_count > 0
        ? 'Peer basis: the x' + row.peer_multiple + ' multiple is the median market cap per TVL dollar of ' + row.peer_count + ' live-token protocol' + (row.peer_count === 1 ? '' : 's') + ' in ' + (row.category || 'this category') + ' on this snapshot, shrunk toward the global median x' + DATA.peer_global + '. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ' — the same number board.json carries.' : ' — which differs from the board, so the data would be stale.')
        : 'Peer basis: no live-token protocol in ' + (row.category || 'this category') + ' on this snapshot, so the global peer median x' + DATA.peer_global + ' (from ' + DATA.peer_live_count + ' live protocols) prices this row. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ' — the same number board.json carries.' : ' — which differs from the board, so the data would be stale.') })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — 7 steps' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      })),
      el('p', { class: 'sub', text: 'The plan is generated from this protocol\'s category, chains, TVL and age — the same derivation that wrote it into board.json. It assumes the protocol records no token today; if one appears, the plan\'s hold-and-check steps still apply.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  var boardSlot = el('div', { id: 'boardslot' });
  function renderBoardOnly() {
    boardSlot.textContent = '';
    boardSlot.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
  }
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'pre-token') shell.appendChild(spotlight());
    shell.appendChild(controls());
    boardSlot = el('div', { id: 'boardslot' });
    shell.appendChild(boardSlot);
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    renderBoardOnly();
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
  }

  readHash();
  render();
  if (state.selected) openDetail(state.selected);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
