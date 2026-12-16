(function () {
  const WA = (window.WA = window.WA || { team: null, season: null, boardSeason: null, sort: 'km', dir: -1, stat: 'FT%', play: 0 });
  const fmt = d3.format(',');
  const sgn = d3.format('+.1f');
  const f1 = d3.format('.1f');
  const pct0 = (v) => `${Math.round(v)}%`;
  // chart colours, checked for colour-blind separation on the dark panel (#0c1222)
  const C = { blue: '#3d8ef0', orange: '#ec7a2f', teal: '#10b08a', muted: '#4a5573', hot: '#ffb547', red: '#ff5d6c',
    ink: '#eef2fb', ink2: '#a6b1ca', ink3: '#6f7b98', grid: 'rgba(148,163,194,0.10)', zero: 'rgba(148,163,194,0.45)', panel: '#0c1222' };
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LATE = 'Late body-clock tip on a West trip';

  // ---------- derived values (shown on the page, so declared as calcs) ----------
  dash.calc('league', {
    title: 'League travel totals by season',
    description: 'Sums of the travel board per season: total km, km per team, laps of the Earth (40,075 km), back-to-backs and back-to-backs per team.',
    inputs: ['travel_board'],
    fn: (board) => {
      const by = d3.group(board, (r) => +r.season);
      return Array.from(by, ([season, rs]) => {
        const total = d3.sum(rs, (r) => +r.km);
        return { season, total_km: total, teams: rs.length, km_per_team: Math.round(total / rs.length),
                 earth_laps: Math.round((total / 40075) * 10) / 10, b2b: d3.sum(rs, (r) => +r.b2b),
                 b2b_per_team: Math.round((d3.sum(rs, (r) => +r.b2b) / rs.length) * 10) / 10 };
      }).sort((a, b) => a.season - b.season);
    },
  });
  dash.calc('ranks', {
    title: 'Km rank within season',
    description: 'Each team ranked by km flown that season (1 = most).',
    inputs: ['travel_board'],
    fn: (board) => {
      const out = [];
      for (const [season, rs] of d3.group(board, (r) => +r.season)) {
        rs.slice().sort((a, b) => b.km - a.km).forEach((r, i) => out.push({ season, team: r.team, km_rank: i + 1, teams: rs.length }));
      }
      return out;
    },
  });
  dash.calc('records', {
    title: 'Win-loss record by team and season',
    description: 'Wins and losses counted from the season flight legs (one row per game).',
    inputs: ['legs'],
    fn: (legs) => d3.rollups(legs, (v) => ({ wins: d3.sum(v, (r) => +r.win), losses: v.length - d3.sum(v, (r) => +r.win) }), (r) => r.team, (r) => +r.season)
      .flatMap(([team, ss]) => ss.map(([season, x]) => ({ team, season, ...x }))),
  });
  dash.calc('teams_sig', {
    title: 'Franchises significantly hurt by distance',
    description: 'How many franchises have a negative distance effect with p < 0.05, out of all franchises.',
    inputs: ['team_slopes'],
    fn: (t) => [{ hurt: t.filter((r) => +r.slope < 0 && +r.p < 0.05).length, teams: t.length }],
  });

  // ---------- helpers ----------
  function get(id) { const r = dash.data(id); return r.status === 'ok' ? r.data : null; }
  function failed(id) { return dash.data(id).status === 'error'; }
  function placeholder(el, id) { el.replaceChildren(); el.textContent = failed(id) ? 'This could not load.' : ''; }
  function mark(node, source, field, where) {
    node.setAttribute('data-source', source); node.setAttribute('data-field', field);
    if (where) node.setAttribute('data-where', Object.entries(where).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'));
    return node;
  }
  function h(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  // a short code for each team, from the cities in the flight legs (older franchises get their first letters)
  function teamCode(team) {
    const legs = get('legs'); const r = legs && legs.find((x) => x.team === team && x.home_code);
    if (r) return r.home_code;
    const w = team.split(' ');
    return (w.length > 1 ? w.map((x) => x[0]).join('') : team.slice(0, 3)).toUpperCase();
  }
  function codeBadge(team, small) { return h('span', `wa-code${small ? ' sm' : ''}`, teamCode(team)); }
  function tip(el) {
    const t = h('div', 'wa-tip'); t.hidden = true; el.appendChild(t);
    return {
      show(lines, x, y) {
        t.replaceChildren(...lines.map((l, i) => h('div', i ? 'wa-tip-dim' : '', l)));
        t.hidden = false;
        const W = el.clientWidth, tw = t.offsetWidth;
        let left = x + 16; if (left + tw > W) left = Math.max(0, x - tw - 16);
        t.style.left = left + 'px'; t.style.top = Math.max(0, y - 14) + 'px';
      },
      hide() { t.hidden = true; },
    };
  }
  function pointer(el, ev) { const b = el.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; }
  function clock(hr) { if (hr == null) return '—'; let hh = Math.floor(hr + 1e-6), mm = Math.round((hr - hh) * 60); if (mm === 60) { hh += 1; mm = 0; } hh %= 24; const ap = hh >= 12 ? 'pm' : 'am'; return `${hh % 12 || 12}:${String(mm).padStart(2, '0')}${ap}`; }
  function svgFor(el, w, ht, label) {
    return d3.select(el).append('svg').attr('width', w).attr('height', ht).attr('viewBox', `0 0 ${w} ${ht}`).attr('role', 'img').attr('aria-label', label).style('display', 'block').style('overflow', 'visible');
  }
  function styleAxis(g) { g.selectAll('.domain').remove(); g.selectAll('.tick line').attr('stroke', C.grid); g.selectAll('text').attr('fill', C.ink3).style('font-size', '11px').style('font-weight', 600); }
  // run fn once, the first time el scrolls into view (at once if motion is reduced or there is no observer)
  function onView(el, fn) {
    if (reduceMotion() || !('IntersectionObserver' in window)) { fn(); return; }
    let done = false; const go = () => { if (!done) { done = true; io.disconnect(); fn(); } };
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) go(); }, { threshold: 0.25 });
    io.observe(el); setTimeout(go, 4000);
  }
  // count a number up from zero; it always ends on the exact value
  function countUp(node, to, f, dur = 1200) {
    if (reduceMotion() || !isFinite(to)) { node.textContent = f(to); return; }
    node.textContent = f(0);
    onView(node, () => d3.select(node).transition().duration(dur).ease(d3.easeCubicOut)
      .tween('text', () => (t) => { node.textContent = f(to * t); }).on('end interrupt', () => { node.textContent = f(to); }));
  }

  // the season the travel board shows: the latest one until the reader picks another
  function boardSeason() {
    if (!WA.boardSeason) { const b = get('travel_board'); if (b && b.length) WA.boardSeason = d3.max(b, (r) => +r.season); }
    return WA.boardSeason;
  }

  // ---------- hero ----------
  const eraVal = (era, scen = LATE) => { const r = get('eras'); const v = r && r.find((x) => x.scen === scen && x.era === era); return v ? +v.c : null; };
  dash.draw('hero-then', (el) => { const v = eraVal('2010-16'); if (v == null) { el.textContent = '—'; return; } countUp(el, v, sgn); });
  dash.draw('hero-now', (el) => { const v = eraVal('2024-26 (charters)'); if (v == null) { el.textContent = '—'; return; } countUp(el, v, sgn); });
  dash.draw('hero-kick', (el) => { const L = get('league'); const yr = boardSeason() || (L && L.length ? L[L.length - 1].season : ''); el.textContent = `WNBA · ${yr} regular season · every game since 2003`; });

  // ---------- pickers ----------
  function chips(el, items, current, onPick) {
    el.replaceChildren(...items.map(([value, label, title]) => {
      const b = h('button', 'wa-chip', label); b.type = 'button'; if (title) b.title = title;
      b.setAttribute('aria-pressed', String(value === current)); b.onclick = () => onPick(value); return b;
    }));
  }
  dash.draw('pick-team', (el) => {
    const legs = get('legs'); if (!legs) { el.replaceChildren(); return; }
    const teams = Array.from(new Set(legs.map((r) => r.team))).sort();
    if (!WA.team) {
      const last = d3.max(legs, (r) => +r.season);
      const km = d3.rollups(legs.filter((r) => +r.season === last), (v) => d3.sum(v, (r) => +r.km), (r) => r.team).sort((a, b) => b[1] - a[1]);
      WA.team = km[0][0]; WA.season = last;
    }
    chips(el, teams.map((t) => [t, t.toUpperCase()]), WA.team, (t) => {
      WA.team = t;
      const seasons = new Set(legs.filter((r) => r.team === t).map((r) => +r.season));
      if (!seasons.has(WA.season)) WA.season = d3.max(seasons);
      WA.play += 1; dash.draw('pick-team'); dash.draw('pick-season'); dash.draw('map');
    });
  });
  dash.draw('pick-season', (el) => {
    const legs = get('legs'); if (!legs || !WA.team) { el.replaceChildren(); return; }
    const seasons = Array.from(new Set(legs.filter((r) => r.team === WA.team).map((r) => +r.season))).sort((a, b) => a - b);
    if (!seasons.includes(WA.season)) WA.season = seasons[seasons.length - 1];
    chips(el, seasons.map((s) => [s, String(s)]), WA.season, (s) => { WA.season = s; WA.play += 1; dash.draw('pick-season'); dash.draw('map'); });
  });
  dash.draw('pick-board-season', (sel) => {
    const b = get('travel_board'); if (!b) { sel.replaceChildren(new Option('Season', '')); return; }
    const seasons = Array.from(new Set(b.map((r) => +r.season))).sort((x, y) => y - x);
    boardSeason();
    sel.replaceChildren(...seasons.map((s) => new Option(`${s} season`, String(s))));
    sel.value = String(WA.boardSeason);
    sel.onchange = () => { WA.boardSeason = +sel.value; for (const n of ['board', 'tiles', 'leaders', 'bottom-line', 'hero-kick', 'board-title', 'board-avg']) dash.draw(n); };
  });
  dash.draw('pick-stat', (el) => {
    const p = get('players'); if (!p) { el.replaceChildren(); return; }
    const stats = Array.from(new Set(p.map((r) => r.stat)));
    chips(el, stats.map((s) => [s, s.toUpperCase()]), WA.stat, (s) => { WA.stat = s; dash.draw('pick-stat'); dash.draw('players'); });
  });

  // ---------- the flight map ----------
  const PLANE = 'M0,-9 C1.2,-9 1.6,-7.5 1.6,-5.5 L1.6,-2 L9,2.5 L9,4.3 L1.6,2.3 L1.3,6.2 L3.6,8 L3.6,9.3 L0,8.4 L-3.6,9.3 L-3.6,8 L-1.3,6.2 L-1.6,2.3 L-9,4.3 L-9,2.5 L-1.6,-2 L-1.6,-5.5 C-1.6,-7.5 -1.2,-9 0,-9Z';
  function curve(p0, p1) {
    const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2, dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy) || 1; const k = 0.22 * len;
    let nx = -dy / len, ny = dx / len; if (ny > 0) { nx = -nx; ny = -ny; } // bow upward, like a flight arc
    return `M${p0[0]},${p0[1]}Q${mx + nx * k},${my + ny * k} ${p1[0]},${p1[1]}`;
  }
  const ARC = 'rgba(226,230,240,0.30)', ARC_DONE = 'rgba(226,230,240,0.58)';

  dash.draw('map', {
    mount(el) {
      const made = { stop: null, seen: WA.play };
      // fly the season by itself the first time the map comes into view
      if (!reduceMotion() && 'IntersectionObserver' in window) {
        const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); if (made.seen === WA.play) { WA.play += 1; dash.draw('map'); } } }, { threshold: 0.35 });
        io.observe(el); made.io = io;
      }
      return made;
    },
    update(el, made) {
      if (made.stop) { made.stop(); made.stop = null; }
      const legsAll = get('legs'), board = get('travel_board'), ranks = get('ranks'), recs = get('records');
      if (!legsAll || !board || !WA.team) { placeholder(el, 'legs'); return; }
      const legs = legsAll.filter((r) => r.team === WA.team && +r.season === WA.season).sort((a, b) => a.g - b.g);
      const brow = board.find((r) => r.team === WA.team && +r.season === WA.season);
      const rec = recs && recs.find((r) => r.team === WA.team && +r.season === WA.season);
      const where = { season: WA.season, team: WA.team };
      el.replaceChildren();
      const W = Math.max(300, el.clientWidth);
      const box = d3.select(el).append('div').attr('class', 'wa-mapbox');

      // header: code badge, team, rank line, big km
      const head = box.append('div').attr('class', 'wa-maphead');
      const left = head.append('div').attr('class', 'wa-mapteam');
      left.node().append(codeBadge(WA.team));
      const tl = left.append('div');
      tl.append('div').attr('class', 'wa-team').text(WA.team);
      const rank = tl.append('div').attr('class', 'wa-mono').style('margin-top', '5px');
      rank.append('span').text(`${WA.season} season route · No. `);
      const rk = ranks && ranks.find((r) => r.team === WA.team && +r.season === WA.season);
      mark(rank.append('span').text(rk ? rk.km_rank : '—').node(), 'ranks', 'km_rank', where);
      rank.append('span').text(` of ${rk ? rk.teams : '—'} in km`);
      const right = head.append('div').attr('class', 'wa-big');
      const kmEl = right.append('div').attr('class', 'wa-bignum').text(brow ? fmt(brow.km) : '—').node();
      if (brow) mark(kmEl, 'travel_board', 'km', where);
      right.append('div').attr('class', 'wa-mono').text('km flown');

      // map
      const allPts = []; for (const r of legsAll) { allPts.push([+r.flon, +r.flat], [+r.tlon, +r.tlat]); }
      const mw = W - 2;
      const mp = { type: 'MultiPoint', coordinates: allPts };
      const Hmax = Math.round(Math.min(620, Math.max(320, W * 0.6)));
      const probe = d3.geoConicConformal().parallels([30, 46]).rotate([96, 0]).fitWidth(mw - 60, mp);
      const bb = d3.geoPath(probe).bounds(mp);
      const H = Math.round(Math.min(Hmax, Math.max(220, bb[1][1] - bb[0][1] + 60)));
      const proj = d3.geoConicConformal().parallels([30, 46]).rotate([96, 0]).fitExtent([[30, 26], [mw - 30, H - 22]], mp);
      const svg = box.append('svg').attr('width', mw).attr('height', H).attr('viewBox', `0 0 ${mw} ${H}`).attr('role', 'img')
        .attr('aria-label', `Flight map of ${WA.team}'s ${WA.season} season`).attr('class', 'wa-mapsvg').style('display', 'block').style('margin-top', '4px');
      const defs = svg.append('defs');
      const glow = defs.append('filter').attr('id', 'wa-glow').attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%');
      glow.append('feGaussianBlur').attr('stdDeviation', 2.4).attr('result', 'b');
      const fm = glow.append('feMerge'); fm.append('feMergeNode').attr('in', 'b'); fm.append('feMergeNode').attr('in', 'SourceGraphic');
      const ring = (pts) => 'M' + pts.map((p) => proj(p).map((v) => v.toFixed(1)).join(',')).join('L');
      const bm = window.WNBA_BASEMAP || { land: [], lines: [] };
      svg.append('g').selectAll('path').data(bm.land).join('path').attr('d', (r) => ring(r) + 'Z').attr('fill', 'rgba(255,255,255,0.035)').attr('stroke', 'rgba(255,255,255,0.10)').attr('stroke-width', 0.8);
      svg.append('g').selectAll('path').data(bm.lines).join('path').attr('d', ring).attr('fill', 'none').attr('stroke', 'rgba(255,255,255,0.06)').attr('stroke-width', 0.7);
      const P = (lon, lat) => proj([+lon, +lat]);
      const flights = legs.filter((r) => +r.km > 0);
      const arcG = svg.append('g').attr('fill', 'none');
      const arcs = arcG.selectAll('path').data(flights).join('path').attr('d', (r) => curve(P(r.flon, r.flat), P(r.tlon, r.tlat)))
        .attr('stroke', ARC).attr('stroke-width', 1.1).attr('stroke-linecap', 'round');
      const active = svg.append('path').attr('fill', 'none').attr('stroke', C.hot).attr('stroke-width', 2.4).attr('stroke-linecap', 'round').attr('filter', 'url(#wa-glow)').style('display', 'none');

      const cities = new Map(); // one dot per city code (a team that moved arenas keeps one code)
      for (const r of legs) { const c = cities.get(r.to_code); cities.set(r.to_code, c ? { ...c, n: c.n + 1 } : { code: r.to_code, city: r.to, lon: +r.tlon, lat: +r.tlat, n: 1 }); }
      const home = legs.length ? legs[0].home_code : null;
      if (home && !cities.has(home)) cities.set(home, { code: home, city: legs[0].frm, lon: +legs[0].flon, lat: +legs[0].flat, n: 0 });
      const cityData = Array.from(cities.values(), (c) => ({ ...c, xy: P(c.lon, c.lat) }));
      const isHome = (c) => c.code === home;
      const cg = svg.append('g');
      const hc = cityData.find(isHome);
      if (hc) {
        cg.append('circle').attr('class', 'wa-pulse').attr('cx', hc.xy[0]).attr('cy', hc.xy[1]).attr('r', 7).attr('fill', 'none').attr('stroke', C.hot).attr('stroke-width', 1.2);
        cg.append('circle').attr('cx', hc.xy[0]).attr('cy', hc.xy[1]).attr('r', 8).attr('fill', 'none').attr('stroke', '#fff').attr('stroke-width', 1.5);
      }
      const dots = cg.selectAll('circle.wa-city').data(cityData).join('circle').attr('class', 'wa-city').attr('cx', (c) => c.xy[0]).attr('cy', (c) => c.xy[1])
        .attr('r', (c) => (isHome(c) ? 4.5 : 2.6)).attr('fill', '#e8ebf2');
      const labels = cg.selectAll('text').data(cityData).join('text').attr('x', (c) => c.xy[0] + 7).attr('y', (c) => c.xy[1] - 7)
        .attr('x', (c) => c.xy[0] + (isHome(c) ? 0 : 6)).attr('y', (c) => c.xy[1] - (isHome(c) ? 13 : 6)).attr('text-anchor', (c) => (isHome(c) ? 'middle' : 'start'))
        .text((c) => c.code).attr('fill', (c) => (isHome(c) ? '#fff' : 'rgba(244,245,248,0.6)'))
        .style('font-size', (c) => (isHome(c) ? '11px' : W < 560 ? '8.5px' : '9.5px')).style('letter-spacing', '0.06em').style('font-weight', 700);
      const fx = svg.append('g');
      const plane = svg.append('g').style('display', 'none');
      plane.append('circle').attr('r', 14).attr('fill', C.hot).attr('opacity', 0.16);
      const planeBody = plane.append('path').attr('d', PLANE).attr('fill', '#fff').attr('filter', 'url(#wa-glow)');

      const minis = box.append('div').attr('class', 'wa-minis');
      const mini = (label) => { const m = minis.append('div').attr('class', 'wa-mini'); const v = m.append('div').attr('class', 'wa-mini-v'); m.append('div').attr('class', 'wa-mono').text(label); return v; };
      const gNum = mini('games').text(brow ? brow.games : legs.length).node(); if (brow) mark(gNum, 'travel_board', 'games', where);
      const recV = mini('record');
      const wEl = recV.append('span').text(rec ? rec.wins : '—').node(); recV.append('span').text('–'); const lEl = recV.append('span').text(rec ? rec.losses : '—').node();
      if (rec) { mark(wEl, 'records', 'wins', where); mark(lEl, 'records', 'losses', where); }
      const zNum = mini('zone hours').text(brow ? f1(brow.tz_hours) : '—').node(); if (brow) mark(zNum, 'travel_board', 'tz_hours', where);
      const tV = mini('longest road trip'); const tNum = tV.append('span').text(brow ? brow.long_trip_games : '—').node(); 
      if (brow) mark(tNum, 'travel_board', 'long_trip_games', where);
      const ticker = box.append('div').attr('class', 'wa-ticker');
      const say = (parts) => { ticker.selectAll('*').remove(); ticker.text(''); for (const [t, bold] of parts) ticker.append(bold ? 'b' : 'span').text(t); };
      say([['Press ', false], ['▶ FLY THE SEASON', true], [' to watch it game by game.', false]]);

      // game strip
      const strip = box.append('div').attr('class', 'wa-strip');
      const sw = mw - 48, gap = 3, cell = Math.max(4, Math.min(18, Math.floor((sw + gap) / Math.max(1, legs.length)) - gap));
      const ssvg = strip.append('svg').attr('width', sw).attr('height', 38).attr('viewBox', `0 0 ${sw} 38`).style('display', 'block')
        .attr('role', 'img').attr('aria-label', 'Each game of the season: green for a win, red outline for a loss; a dot marks a late or early tip on the home clock');
      const cellG = ssvg.selectAll('g').data(legs).join('g').attr('transform', (r, i) => `translate(${i * (cell + gap)},12)`);
      const cells = cellG.append('rect').attr('width', cell).attr('height', 20).attr('rx', 3)
        .attr('fill', (r) => (+r.win ? C.teal : 'rgba(255,93,108,0.14)')).attr('stroke', (r) => (+r.win ? 'none' : 'rgba(255,93,108,0.6)'));
      cellG.filter((r) => +r.tip_home >= 20.75 || +r.tip_home < 14).append('circle').attr('cx', cell / 2).attr('cy', -5).attr('r', 2.4)
        .attr('fill', (r) => (+r.tip_home >= 20.75 ? C.hot : '#7fb8ff'));
      const lg = box.append('div').attr('class', 'wa-maplegend wa-mono');
      const li = (color, text, round, outline) => { const s = lg.append('span'); s.append('i').style('background', color).style('border-radius', round ? '50%' : '2px').style('border', outline || 'none'); s.append('span').text(text); };
      li(C.teal, 'Win'); li('rgba(255,93,108,0.14)', 'Loss', false, '1px solid rgba(255,93,108,0.6)');
      li(C.hot, 'Tip 8:45pm or later on the home clock', true); li('#7fb8ff', 'Tip before 2pm on the home clock', true);

      const tt = tip(el);
      const fmtDate = d3.utcFormat('%b %-d');
      const res = (r) => `${+r.win ? 'W' : 'L'} ${sgn(+r.margin).replace('.0', '')}`;
      const describe = (r) => [`Game ${r.g} · ${fmtDate(new Date(r.date + 'T00:00:00Z'))} · ${r.ha === 'home' ? 'vs' : 'at'} ${r.opp} (${res(r)})`,
        `Tip ${clock(+r.tip_local)} local · ${clock(+r.tip_home)} on the home clock`,
        +r.km > 0 ? `Flight ${r.frm_code} → ${r.to_code}: ${fmt(+r.km)} km` : 'No flight before this game'];
      cellG.append('rect').attr('y', -12).attr('width', cell + gap).attr('height', 36).attr('fill', 'transparent')
        .on('pointermove', (ev, r) => { const [x, y] = pointer(el, ev); tt.show(describe(r), x, y); }).on('pointerleave', () => tt.hide());
      arcs.on('pointermove', (ev, r) => { const [x, y] = pointer(el, ev); tt.show(describe(r), x, y); }).on('pointerleave', () => tt.hide());
      dots.on('pointermove', (ev, c) => { const [x, y] = pointer(el, ev); tt.show([`${c.city} (${c.code})`, isHome(c) ? 'Home' : `${c.n} game${c.n === 1 ? '' : 's'} here this season`], x, y); }).on('pointerleave', () => tt.hide());

      // ---- animation
      if (made.seen === WA.play || !legs.length) return;
      made.seen = WA.play;
      if (reduceMotion()) { say([['Animation is off because your system asks for reduced motion.', false]]); return; }
      const durs = legs.map((r) => 160 + 0.14 * +r.km);
      const starts = []; let acc = 0; for (const d of durs) { starts.push(acc); acc += d; }
      const total = acc;
      const pathEls = new Map(); arcs.each(function (r) { pathEls.set(r.g, this); });
      arcs.attr('stroke', 'rgba(226,230,240,0.06)');
      cells.attr('opacity', 0.18);
      plane.style('display', null); active.style('display', null);
      const running = [kmEl, gNum, wEl, lEl, zNum];
      for (const n of running) for (const a of ['data-source', 'data-field', 'data-where']) n.removeAttribute(a);
      let kmDone = 0, tzDone = 0, wins = 0, last = -1;
      const tzSteps = legs.map((r, i) => Math.abs(+r.tz - (i ? +legs[i - 1].tz : 0)));
      const kmTotal = brow ? +brow.km : d3.sum(legs, (r) => +r.km);
      const land = (r) => {
        const xy = P(r.tlon, r.tlat);
        fx.append('circle').attr('cx', xy[0]).attr('cy', xy[1]).attr('r', 4).attr('fill', 'none').attr('stroke', C.hot).attr('stroke-width', 2)
          .transition().duration(900).ease(d3.easeCubicOut).attr('r', 22).attr('stroke-opacity', 0).remove();
      };
      const timer = d3.timer((t) => {
        const i = Math.min(legs.length - 1, d3.bisectRight(starts, t) - 1);
        const r = legs[i]; const f = Math.min(1, (t - starts[i]) / durs[i]);
        if (i !== last) {
          for (let j = Math.max(0, last); j < i; j++) {
            kmDone += +legs[j].km; tzDone += tzSteps[j]; wins += +legs[j].win;
            const p = pathEls.get(legs[j].g); if (p) d3.select(p).attr('stroke', ARC_DONE);
            land(legs[j]);
          }
          last = i;
          cells.attr('opacity', (x, k) => (k < i ? 1 : k === i ? 0.6 : 0.18)).attr('stroke', (x, k) => (k === i ? C.hot : +x.win ? 'none' : 'rgba(255,93,108,0.6)')).attr('stroke-width', (x, k) => (k === i ? 2 : 1));
          labels.attr('fill', (c) => (c.code === r.to_code ? C.hot : isHome(c) ? '#fff' : 'rgba(244,245,248,0.6)'));
          say([[`GAME ${r.g}`, true], [` · ${fmtDate(new Date(r.date + 'T00:00:00Z'))} · ${r.ha === 'home' ? 'vs' : 'at'} ${r.opp} · ${res(r)} · tip ${clock(+r.tip_local)} local, `, false], [`${clock(+r.tip_home)} back home`, true]]);
          gNum.textContent = `${i + 1}/${legs.length}`;
          wEl.textContent = wins; lEl.textContent = i - wins;
          const p = pathEls.get(r.g); active.attr('d', p ? p.getAttribute('d') : null);
        }
        const p = pathEls.get(r.g);
        let pos = P(r.tlon, r.tlat), ang = null;
        if (p) {
          const L = p.getTotalLength(); const e = d3.easeCubicInOut(f);
          const pt = p.getPointAtLength(L * e), pt2 = p.getPointAtLength(Math.min(L, L * e + 1)), pt0 = p.getPointAtLength(Math.max(0, L * e - 1));
          pos = [pt.x, pt.y]; ang = (Math.atan2(pt2.y - pt0.y, pt2.x - pt0.x) * 180) / Math.PI + 90;
          active.attr('stroke-dasharray', `${L * e} ${L}`);
          kmEl.textContent = fmt(Math.round(kmDone + e * +r.km));
        } else { active.attr('d', null); kmEl.textContent = fmt(Math.round(kmDone)); }
        plane.attr('transform', `translate(${pos[0]},${pos[1]})`);
        if (ang != null) planeBody.attr('transform', `rotate(${ang})`);
        zNum.textContent = f1(tzDone + (f >= 1 ? tzSteps[i] : 0));
        if (t >= total) {
          timer.stop(); made.stop = null;
          arcs.attr('stroke', ARC_DONE); cells.attr('opacity', 1).attr('stroke', (x) => (+x.win ? 'none' : 'rgba(255,93,108,0.6)')).attr('stroke-width', 1);
          active.style('display', 'none'); land(r);
          kmEl.textContent = fmt(kmTotal);
          if (brow) { zNum.textContent = f1(brow.tz_hours); gNum.textContent = brow.games; }
          if (rec) { wEl.textContent = rec.wins; lEl.textContent = rec.losses; }
          if (brow) { mark(kmEl, 'travel_board', 'km', where); mark(gNum, 'travel_board', 'games', where); mark(zNum, 'travel_board', 'tz_hours', where); }
          if (rec) { mark(wEl, 'records', 'wins', where); mark(lEl, 'records', 'losses', where); }
          labels.attr('fill', (c) => (isHome(c) ? '#fff' : 'rgba(244,245,248,0.6)'));
          say([['SEASON COMPLETE', true], [` · ${fmt(kmTotal)} km in the air${rec ? ` · ${rec.wins}–${rec.losses}` : ''}. Pick another team to fly it.`, false]]);
        }
      });
      made.stop = () => timer.stop();
    },
    unmount(el, made) { if (made && made.stop) made.stop(); if (made && made.io) made.io.disconnect(); },
  });

  // ---------- travel board ----------
  dash.draw('tiles', (el) => {
    const L = get('league'); if (!L) { placeholder(el, 'travel_board'); return; }
    const row = L.find((r) => +r.season === boardSeason()) || L[L.length - 1];
    el.replaceChildren();
    const items = [['total_km', 'air km, league-wide', (v) => fmt(Math.round(v))], ['earth_laps', 'times around the Earth', f1],
      ['km_per_team', 'km per team', (v) => fmt(Math.round(v))], ['b2b', 'back-to-backs', (v) => fmt(Math.round(v))]];
    for (const [field, lab, f] of items) {
      const c = h('div', 'wa-tile'); const v = h('div', 'wa-tile-v'); mark(v, 'league', field, { season: row.season });
      c.append(v, h('div', 'wa-tile-k', lab)); el.append(c); countUp(v, +row[field], f);
    }
  });

  function leader(board, field) {
    const best = d3.max(board, (r) => +r[field]);
    const top = board.filter((r) => +r[field] === best);
    return { row: top[0], ties: top.length - 1 };
  }
  dash.draw('leaders', (el) => {
    const B = get('travel_board'); if (!B) { placeholder(el, 'travel_board'); return; }
    const b = B.filter((r) => +r.season === boardSeason());
    el.replaceChildren();
    for (const [field, title, unit] of [['km', 'Most km', 'km'], ['b2b', 'Most back-to-backs', 'back-to-backs'], ['tired', 'Most often tired', 'games on less rest'], ['long_trip_games', 'Longest road trip', 'games in a row']]) {
      const { row, ties } = leader(b, field); if (!row) continue;
      const c = h('div', 'wa-leader'); const v = h('div', 'wa-leader-v');
      mark(v, 'travel_board', field, { season: row.season, team: row.team });
      c.append(h('div', 'wa-mono', title), codeBadge(row.team), v, h('div', 'wa-leader-k', `${row.team}${ties > 0 ? ` + ${ties} tied` : ''} · ${unit}`));
      el.append(c); countUp(v, +row[field], (x) => fmt(Math.round(x)));
    }
  });
  dash.draw('bottom-line', (el) => {
    const B = get('travel_board'); if (!B) { el.textContent = '—'; return; }
    const b = B.filter((r) => +r.season === boardSeason());
    if (!b.length) { el.textContent = '—'; return; }
    const far = leader(b, 'km'), near = d3.least(b, (r) => +r.km), tired = leader(b, 'tired');
    el.replaceChildren();
    const s = (t) => el.append(document.createTextNode(t));
    const n = (row, field, txt) => { const x = h('b', '', txt); mark(x, 'travel_board', field, { season: row.season, team: row.team }); el.append(x); };
    s(`${far.row.team} flew the farthest (`); n(far.row, 'km', fmt(far.row.km)); s(' km), ');
    s(`${near.team} the least (`); n(near, 'km', fmt(near.km)); s(' km). ');
    s(`${tired.row.team}${tired.ties > 0 ? ` (+${tired.ties} tied)` : ''} played the most games on less rest than the opponent (`); n(tired.row, 'tired', tired.row.tired); s('). Rest edges barely move results, though: about ±0.4 points a game.');
  });

  dash.draw('board-title', (el) => { const B = get('travel_board'); const n = B ? B.filter((r) => +r.season === boardSeason()).length : null; el.textContent = n ? `All ${n} teams` : 'All teams'; });
  dash.draw('board-avg', (el) => {
    const L = get('league'); el.replaceChildren(); if (!L) return;
    const row = L.find((r) => +r.season === boardSeason()); if (!row) return;
    const a = h('span', '', fmt(row.km_per_team)); mark(a, 'league', 'km_per_team', { season: row.season });
    const b = h('span', '', f1(row.b2b_per_team)); mark(b, 'league', 'b2b_per_team', { season: row.season });
    el.append('League average ', a, ' km · ', b, ' back-to-backs');
  });
  dash.draw('board', (tbody) => {
    const B = get('travel_board');
    if (!B) { tbody.replaceChildren(); return; }
    const b = B.filter((r) => +r.season === boardSeason());
    const k = WA.sort;
    if (k === 'team') b.sort((x, y) => (WA.dir > 0 ? d3.ascending(x.team, y.team) : d3.descending(x.team, y.team)));
    else b.sort((x, y) => (WA.dir < 0 ? +y[k] - +x[k] : +x[k] - +y[k]));
    const cols = ['km', 'tz_hours', 'b2b', 'g3in4', 'long_trip_games', 'tired', 'rested', 'win_pct'];
    const heat = { tz_hours: '#3d8ef0', b2b: '#f5a524', g3in4: '#f5a524', long_trip_games: '#8b6cf0', tired: '#e5484d', rested: '#2fa86b' };
    const ext = Object.fromEntries(cols.map((c) => [c, d3.extent(b, (r) => +r[c])]));
    const maxKm = ext.km[1] || 1;
    tbody.replaceChildren(...b.map((r, i) => {
      const tr = h('tr', i === 0 ? 'wa-top' : ''); tr.setAttribute('data-key', `${encodeURIComponent(r.season)},${encodeURIComponent(r.team)}`);
      const td0 = h('td'); const tc = h('div', 'wa-teamcell'); tc.append(h('span', 'wa-rk', String(i + 1)), codeBadge(r.team, true), document.createTextNode(r.team)); td0.append(tc); tr.append(td0);
      for (const c of cols) {
        const td = h('td');
        if (c === 'km') {
          td.className = 'wa-kmcell';
          const box = h('div', 'wa-km'); const track = h('div', 'wa-kmtrack'); const bar = h('div', 'wa-kmbar'); bar.style.width = `${Math.round(100 * (+r.km / maxKm))}%`;
          track.append(bar); box.append(h('span', '', fmt(+r.km)), track); td.append(box);
        } else td.textContent = c === 'tz_hours' ? fmt(Math.round(+r[c])) : c === 'win_pct' ? f1(+r[c]) : fmt(+r[c]);
        if (c in heat) {
          const [lo, hi] = ext[c]; const t = hi > lo ? (+r[c] - lo) / (hi - lo) : 0;
          td.style.backgroundColor = `color-mix(in srgb, ${heat[c]} ${Math.round(3 + 52 * t * t)}%, rgba(255,255,255,0.035))`;
        }
        tr.append(td);
      }
      return tr;
    }));
  });

  // ---------- finding headline numbers ----------
  function statLine(el, parts) {
    el.replaceChildren();
    for (const p of parts) {
      if (p.arrow) { el.append(h('span', 'wa-stat-arrow', '→')); continue; }
      if (p.text) { el.append(h('span', 'wa-stat-k', p.text)); continue; }
      const v = h('span', `wa-stat-v ${p.tone || ''}`); mark(v, p.source, p.field, p.where); el.append(v); countUp(v, p.value, p.f);
    }
  }
  dash.draw('stat-era', (el) => {
    const a = eraVal('2010-16'), b = eraVal('2024-26 (charters)'); if (a == null || b == null) { placeholder(el, 'eras'); return; }
    statLine(el, [{ value: a, f: sgn, tone: 'hot', source: 'eras', field: 'c', where: { scen: LATE, era: '2010-16' } }, { arrow: true },
      { value: b, f: sgn, tone: 'cool', source: 'eras', field: 'c', where: { scen: LATE, era: '2024-26 (charters)' } },
      { text: 'points of road win chance after a late west tip: 2010–16, then 2024–26' }]);
  });
  dash.draw('stat-clock', (el) => {
    const c = get('clock'); if (!c) { placeholder(el, 'clock'); return; }
    const late = c.find((r) => r.tip === '9:30pm or later'), norm = c.find((r) => r.tip === '5-8:45pm (normal)'); if (!late || !norm) { el.replaceChildren(); return; }
    statLine(el, [{ value: +late.win, f: pct0, tone: 'hot', source: 'clock', field: 'win', where: { tip: late.tip } }, { arrow: true },
      { value: +norm.win, f: pct0, tone: 'cool', source: 'clock', field: 'win', where: { tip: norm.tip } },
      { text: 'road win chance with a 9:30pm+ tip on the home clock, against a normal evening tip' }]);
  });
  dash.draw('stat-zones', (el) => {
    const z = get('zones'); if (!z) { placeholder(el, 'zones'); return; }
    const r = z.find((x) => +x.zone === -3); if (!r) { el.replaceChildren(); return; }
    statLine(el, [{ value: +r.raw, f: pct0, source: 'zones', field: 'raw', where: { zone: r.zone } }, { arrow: true },
      { value: +r.fair, f: pct0, tone: 'cool', source: 'zones', field: 'fair', where: { zone: r.zone } },
      { text: 'road win rate three zones west of home: as recorded, then compared fairly' }]);
  });
  dash.draw('stat-players', (el) => {
    const p = get('players'); if (!p) { placeholder(el, 'players'); return; }
    const r = p.find((x) => x.stat === 'FT%' && x.scenario === 'West trip, late body clock'); if (!r) { el.replaceChildren(); return; }
    statLine(el, [{ value: +r.est, f: sgn, tone: 'teal', source: 'players', field: 'est', where: { stat: 'FT%', scenario: r.scenario } },
      { text: 'percentage points of free-throw shooting after a late-night west trip: no change' }]);
  });
  dash.draw('stat-teams', (el) => {
    const t = get('teams_sig'); if (!t || !t.length) { placeholder(el, 'team_slopes'); return; }
    el.replaceChildren();
    const v = h('span', 'wa-stat-v teal'); mark(v, 'teams_sig', 'hurt'); const of = h('span', 'wa-stat-arrow', '/'); const n = h('span', 'wa-stat-v'); mark(n, 'teams_sig', 'teams');
    el.append(v, of, n, h('span', 'wa-stat-k', 'franchises significantly hurt by how far they fly'));
    countUp(v, t[0].hurt, (x) => String(Math.round(x))); countUp(n, t[0].teams, (x) => String(Math.round(x)));
  });
  dash.draw('stat-home', (el) => {
    const hc = get('home_court'); if (!hc || !hc.length) { placeholder(el, 'home_court'); return; }
    const a = hc.reduce((m, r) => (+r.season < +m.season ? r : m)), b = hc.reduce((m, r) => (+r.season > +m.season ? r : m));
    statLine(el, [{ value: +a.home_win, f: pct0, source: 'home_court', field: 'home_win', where: { season: a.season } }, { arrow: true },
      { value: +b.home_win, f: pct0, tone: 'hot', source: 'home_court', field: 'home_win', where: { season: b.season } },
      { text: `home teams' win rate, ${a.season} then ${b.season}` }]);
  });

  // ---------- finding charts ----------
  function vbars(el, cfg) {
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = 270, m = { t: 22, r: 6, b: 46, l: 38 };
    const svg = svgFor(el, W, H, cfg.aria);
    const x = d3.scaleBand().domain(cfg.groups).range([m.l, W - m.r]).paddingInner(0.28).paddingOuter(0.08);
    const xs = d3.scaleBand().domain(cfg.series.map((s) => s.key)).range([0, x.bandwidth()]).padding(0.1);
    const y = d3.scaleLinear().domain(cfg.yDomain).nice().range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(cfg.yFmt)).call(styleAxis);
    const z = y.domain()[0] < 0 ? y(0) : H - m.b;
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', z).attr('y2', z).attr('stroke', C.zero);
    const tt = tip(el);
    const anim = [];
    let k = 0;
    for (const r of cfg.rows) {
      for (const s of cfg.series) {
        const g = cfg.group(r); if (g == null) continue;
        const v = s.get(r); if (!v || v.v == null || isNaN(v.v)) continue;
        const bx = x(g) + xs(s.key), bw = xs.bandwidth();
        const y0 = y(Math.max(0, y.domain()[0])), y1 = y(v.v);
        const bar = svg.append('rect').attr('x', bx).attr('width', bw).attr('rx', Math.min(4, bw / 4)).style('fill', s.color(r))
          .attr('y', y0).attr('height', 0);
        const parts = [bar];
        if (v.lo != null && !isNaN(v.lo)) {
          const eg = svg.append('g').attr('stroke', C.ink2).attr('stroke-width', 1.3).attr('opacity', 0);
          const cx = bx + bw / 2, cap = Math.min(6, bw / 3);
          eg.append('line').attr('x1', cx).attr('x2', cx).attr('y1', y(v.lo)).attr('y2', y(v.hi));
          eg.append('line').attr('x1', cx - cap).attr('x2', cx + cap).attr('y1', y(v.lo)).attr('y2', y(v.lo));
          eg.append('line').attr('x1', cx - cap).attr('x2', cx + cap).attr('y1', y(v.hi)).attr('y2', y(v.hi));
          parts.push(eg);
        }
        if (cfg.label !== false && bw >= 20) {
          const top = Math.min(y0, y1, v.hi != null && !isNaN(v.hi) ? y(v.hi) : Infinity), bot = Math.max(y0, y1, v.lo != null && !isNaN(v.lo) ? y(v.lo) : -Infinity);
          parts.push(svg.append('text').attr('x', bx + bw / 2).attr('y', v.v >= 0 ? top - 6 : bot + 14).attr('text-anchor', 'middle').attr('fill', C.ink)
            .style('font-size', '11.5px').style('font-weight', 700).style('font-variant-numeric', 'tabular-nums').text(cfg.valFmt(v.v)).attr('opacity', 0));
        }
        anim.push({ bar, y0, y1, extras: parts.slice(1), k: k++ });
        svg.append('rect').attr('x', bx - 2).attr('width', bw + 4).attr('y', m.t).attr('height', H - m.b - m.t).attr('fill', 'transparent')
          .on('pointermove', (ev) => { const [px, py] = pointer(el, ev); tt.show(cfg.tipLines(r, s), px, py); }).on('pointerleave', () => tt.hide());
      }
    }
    const xa = svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickSize(0).tickPadding(10)).call(styleAxis);
    xa.selectAll('text').style('fill', C.ink2).each(function (d) { const t = d3.select(this); const parts = String(d).split('|'); if (parts.length > 1) { t.text(null); parts.forEach((p, i) => t.append('tspan').attr('x', 0).attr('dy', i ? '1.15em' : '0.71em').text(p)); } });
    const show = (instant) => {
      for (const a of anim) {
        const tr = instant ? a.bar : a.bar.transition().delay(a.k * 45).duration(850).ease(d3.easeCubicOut);
        tr.attr('y', Math.min(a.y0, a.y1)).attr('height', Math.max(1, Math.abs(a.y1 - a.y0)));
        for (const e of a.extras) (instant ? e : e.transition().delay(a.k * 45 + 550).duration(400)).attr('opacity', 1);
      }
    };
    if (reduceMotion()) show(true); else onView(el, () => show(false));
  }
  const ci = (r) => `95% range ${sgn(+r.lo)} to ${sgn(+r.hi)}`;

  dash.draw('era', (el) => {
    const e = get('eras'); if (!e) { placeholder(el, 'eras'); return; }
    const eraLab = (s) => s.replace(' (charters)', '|charters');
    const scen = [LATE, 'First game after flying 2-3 zones east'];
    vbars(el, {
      rows: e, groups: Array.from(new Set(e.map((r) => eraLab(r.era)))), group: (r) => eraLab(r.era),
      series: scen.map((sc, i) => ({ key: sc, color: () => (i ? C.orange : C.blue), get: (r) => (r.scen === sc ? { v: +r.c, lo: +r.lo, hi: +r.hi } : null) })),
      yDomain: [Math.min(-16, d3.min(e, (r) => +r.lo)), Math.max(10, d3.max(e, (r) => +r.hi))], yFmt: (v) => (v > 0 ? '+' : '') + v, valFmt: sgn,
      tipLines: (r) => [`${r.scen}, ${r.era}`, `${sgn(+r.c)} pts of road win chance`, ci(r), `${fmt(+r.n)} games`],
      aria: 'Grouped bars: change in road win chance for two jet-lag situations across four eras',
    });
  });
  dash.draw('clock', (el) => {
    const c = get('clock'); if (!c) { placeholder(el, 'clock'); return; }
    const LAB = { 'Before 2pm': 'Before|2pm', '2-5pm': '2–5pm', '5-8:45pm (normal)': '5–8:45pm|normal', '8:45-9:30pm': '8:45–|9:30pm', '9:30pm or later': '9:30pm|or later' };
    const lab = (t) => LAB[t] || t;
    const tone = (r) => (r.lo == null ? C.muted : /^(8:45|9:30)/.test(r.tip) ? C.orange : C.blue);
    vbars(el, {
      rows: c, groups: c.map((r) => lab(r.tip)), group: (r) => lab(r.tip),
      series: [{ key: 'win', color: tone, get: (r) => ({ v: +r.win, lo: r.lo == null ? null : +r.lo, hi: r.hi == null ? null : +r.hi }) }],
      yDomain: [0, 55], yFmt: (v) => v + '%', valFmt: pct0,
      tipLines: (r) => [`Tip ${r.tip} on the visitors' home clock`, `Road win chance ${f1(+r.win)}%`, r.lo == null ? 'Baseline (normal evening tip)' : `95% range ${f1(+r.lo)}% to ${f1(+r.hi)}%`, `${fmt(+r.n)} games`],
      aria: 'Bars: road win chance by tip-off time on the visitors home clock',
    });
  });
  dash.draw('zones', (el) => {
    const z = get('zones'); if (!z) { placeholder(el, 'zones'); return; }
    const lab = (r) => (+r.zone === 0 ? 'Same|zone' : `${Math.abs(+r.zone)} ${+r.zone < 0 ? 'W' : 'E'}`);
    vbars(el, {
      rows: z, groups: z.map(lab), group: lab,
      series: [
        { key: 'raw', color: () => C.muted, get: (r) => ({ v: +r.raw }) },
        { key: 'fair', color: () => C.blue, get: (r) => ({ v: +r.fair, lo: r.fair_lo == null ? null : +r.fair_lo, hi: r.fair_hi == null ? null : +r.fair_hi }) },
      ],
      yDomain: [0, 55], yFmt: (v) => v + '%', valFmt: (v) => Math.round(v) + '',
      tipLines: (r, s) => [`${r.label} from home`, s.key === 'raw' ? `As recorded: ${f1(+r.raw)}% road wins` : `Fair comparison: ${f1(+r.fair)}%`, `${fmt(+r.n)} games`],
      aria: 'Paired bars: raw and fair road win rate by time zones from home',
    });
  });

  // split a label into at most two lines of about `max` characters: [[index, text, lineCount]]
  function wrap(t, max) {
    if (t.length <= max) return [[0, t, 1]];
    const w = t.split(' '); let a = '', i = 0;
    while (i < w.length && (a + ' ' + w[i]).trim().length <= Math.max(max, t.length / 2)) a = (a + ' ' + w[i++]).trim();
    const b = w.slice(i).join(' ');
    return b ? [[0, a, 2], [1, b, 2]] : [[0, a, 1]];
  }
  function dots(el, cfg) {
    el.replaceChildren();
    const rows = cfg.rows;
    const W = Math.max(280, el.clientWidth), rowH = 34, m = { t: 8, r: 50, b: 30, l: Math.min(190, W * 0.42) };
    const H = m.t + m.b + rows.length * rowH;
    const svg = svgFor(el, W, H, cfg.aria);
    const lim = Math.max(1, d3.max(rows, (r) => Math.max(Math.abs(+r.lo), Math.abs(+r.hi))));
    const x = d3.scaleLinear().domain([-lim, lim]).nice().range([m.l, W - m.r]);
    const y = d3.scaleBand().domain(rows.map(cfg.key)).range([m.t, H - m.b]).padding(0.3);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickSize(-(H - m.b - m.t)).tickFormat(cfg.xFmt)).call(styleAxis);
    svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', C.zero);
    const tt = tip(el);
    const moves = [];
    rows.forEach((r, k) => {
      const cy = y(cfg.key(r)) + y.bandwidth() / 2;
      const lt = svg.append('text').attr('x', m.l - 12).attr('y', cy).attr('text-anchor', 'end').attr('fill', C.ink2).style('font-size', '12px').style('font-weight', 600);
      for (const [i, line, n] of wrap(cfg.key(r), Math.floor((m.l - 14) / 6.6))) lt.append('tspan').attr('x', m.l - 12).attr('dy', i ? '1.15em' : `${0.35 - (n - 1) * 0.575}em`).text(line);
      const ln = svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', cy).attr('y2', cy).style('stroke', cfg.color(r)).attr('stroke-width', 3).attr('stroke-linecap', 'round').attr('opacity', 0.55);
      const dt = svg.append('circle').attr('cx', x(0)).attr('cy', cy).attr('r', 6).style('fill', cfg.color(r)).attr('stroke', C.panel).attr('stroke-width', 2);
      const lb = svg.append('text').attr('x', Math.min(W - m.r + 44, x(+r.hi) + 9)).attr('y', cy).attr('dy', '0.35em').attr('fill', C.ink).style('font-size', '11.5px').style('font-weight', 700).style('font-variant-numeric', 'tabular-nums').text(sgn(+r.est)).attr('opacity', 0);
      moves.push({ ln, dt, lb, r, k });
      svg.append('rect').attr('x', 0).attr('width', W).attr('y', cy - rowH / 2).attr('height', rowH).attr('fill', 'transparent')
        .on('pointermove', (ev) => { const [px, py] = pointer(el, ev); tt.show(cfg.tipLines(r), px, py); }).on('pointerleave', () => tt.hide());
    });
    const show = (instant) => {
      for (const { ln, dt, lb, r, k } of moves) {
        const T = (s) => (instant ? s : s.transition().delay(k * 40).duration(800).ease(d3.easeCubicOut));
        T(ln).attr('x1', x(+r.lo)).attr('x2', x(+r.hi)); T(dt).attr('cx', x(+r.est)); T(lb).attr('opacity', 1);
      }
    };
    if (reduceMotion()) show(true); else onView(el, () => show(false));
  }
  dash.draw('players', (el) => {
    const p = get('players'); if (!p) { placeholder(el, 'players'); return; }
    const rows = p.filter((r) => r.stat === WA.stat);
    const pct = WA.stat.endsWith('%');
    dots(el, {
      rows, key: (r) => r.scenario, color: (r) => (r.scenario.startsWith('Normal') ? C.muted : C.blue), xFmt: (v) => (v > 0 ? '+' : '') + v,
      tipLines: (r) => [r.scenario, `${WA.stat}: ${sgn(+r.est)} ${pct ? 'pct. points' : '% vs own rate'}`, ci(r), `${fmt(+r.player_games)} player-games`],
      aria: `Dot chart: ${WA.stat} compared with each player's own road average, by travel situation`,
    });
  });
  dash.draw('teams', (el) => {
    const t = get('team_slopes'); if (!t) { placeholder(el, 'team_slopes'); return; }
    const rows = t.map((r) => ({ ...r, est: +r.slope })).sort((a, b) => a.est - b.est);
    dots(el, {
      rows, key: (r) => r.team, color: (r) => (+r.p < 0.05 ? C.red : C.blue), xFmt: (v) => (v > 0 ? '+' : '') + v,
      tipLines: (r) => [r.team, `${sgn(r.est)} net rating per 1,000 km`, ci(r), `${fmt(+r.games)} road games, ${r.seasons} season${+r.seasons === 1 ? '' : 's'}`],
      aria: 'Dot chart: net rating change per 1,000 km flown for each franchise',
    });
  });
  dash.draw('home', (el) => {
    const hc = get('home_court'); if (!hc) { placeholder(el, 'home_court'); return; }
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = 270, m = { t: 26, r: 16, b: 28, l: 38 };
    const svg = svgFor(el, W, H, 'Line chart: home team win rate by season');
    const rows = hc.map((r) => ({ season: +r.season, v: +r.home_win }));
    const x = d3.scaleLinear().domain(d3.extent(rows, (r) => r.season)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([45, 70]).range([H - m.b, m.t]);
    const gid = 'wa-homegrad';
    const gr = svg.append('defs').append('linearGradient').attr('id', gid).attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
    gr.append('stop').attr('offset', '0%').attr('stop-color', C.blue).attr('stop-opacity', 0.35);
    gr.append('stop').attr('offset', '100%').attr('stop-color', C.blue).attr('stop-opacity', 0);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat((v) => v + '%')).call(styleAxis);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.min(6, Math.floor(W / 70))).tickFormat(d3.format('d')).tickSize(0).tickPadding(10)).call(styleAxis);
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(50)).attr('y2', y(50)).attr('stroke', C.zero).attr('stroke-dasharray', '3 4');
    svg.append('text').attr('x', m.l + 6).attr('y', y(50) + 15).attr('text-anchor', 'start').attr('fill', C.ink3).style('font-size', '10.5px').style('font-weight', 600).text('50% = no home edge');
    // the line breaks at the missing 2020 season
    const segs = [rows.filter((r) => r.season < 2020), rows.filter((r) => r.season > 2020)];
    const area = d3.area().x((r) => x(r.season)).y0(H - m.b).y1((r) => y(r.v)).curve(d3.curveMonotoneX);
    const line = d3.line().x((r) => x(r.season)).y((r) => y(r.v)).curve(d3.curveMonotoneX);
    const areas = segs.map((s) => svg.append('path').datum(s).attr('fill', `url(#${gid})`).attr('d', area).attr('opacity', 0));
    const lines = segs.map((s) => svg.append('path').datum(s).attr('fill', 'none').style('stroke', C.blue).attr('stroke-width', 2.5).attr('d', line));
    const pts = svg.selectAll('circle.pt').data(rows).join('circle').attr('class', 'pt').attr('cx', (r) => x(r.season)).attr('cy', (r) => y(r.v)).attr('r', 3).style('fill', C.blue).attr('stroke', C.panel).attr('stroke-width', 1.5).attr('opacity', 0);
    const ends = [rows[0], rows[rows.length - 1]].map((r, i) => svg.append('text').attr('x', x(r.season)).attr('y', i === 0 ? y(d3.max(rows.slice(0, 3), (q) => q.v)) - 10 : y(d3.max(rows.slice(-4), (q) => q.v)) - 10)
      .attr('text-anchor', i === 0 ? 'start' : 'end').attr('fill', C.ink).style('font-size', '12px').style('font-weight', 700).text(`${f1(r.v)}%`).attr('opacity', 0));
    const show = (instant) => {
      for (const l of lines) {
        const L = l.node().getTotalLength();
        if (instant) continue;
        l.attr('stroke-dasharray', `${L} ${L}`).attr('stroke-dashoffset', L).transition().duration(1400).ease(d3.easeCubicInOut).attr('stroke-dashoffset', 0).on('end', () => l.attr('stroke-dasharray', null));
      }
      for (const s of [...areas, ...ends]) (instant ? s : s.transition().delay(900).duration(600)).attr('opacity', 1);
      (instant ? pts : pts.transition().delay(1000).duration(400)).attr('opacity', 1);
    };
    if (reduceMotion()) show(true);
    else { for (const l of lines) { const L = l.node().getTotalLength(); l.attr('stroke-dasharray', `${L} ${L}`).attr('stroke-dashoffset', L); } onView(el, () => show(false)); }
    const tt = tip(el);
    const focus = svg.append('circle').attr('r', 6).style('fill', C.hot).attr('stroke', C.panel).attr('stroke-width', 2).style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('width', W - m.l - m.r).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev) => { const [px, py] = pointer(el, ev); const s = x.invert(px); const r = d3.least(rows, (q) => Math.abs(q.season - s)); focus.style('display', null).attr('cx', x(r.season)).attr('cy', y(r.v)); tt.show([`${r.season} season`, `Home teams won ${f1(r.v)}%`], px, py); })
      .on('pointerleave', () => { tt.hide(); focus.style('display', 'none'); });
  });

  // ---------- finding 07: the Leota et al. (2026) replication ----------
  const STUDY_ROWS = [['home', 'eastward jet lag', 'Home, flew east'], ['away', '7-day miles (per 1,000)', 'Away, per 1,000 mi']];
  dash.draw('stat-study', (el) => {
    const L = get('leota'); if (!L) { placeholder(el, 'leota'); return; }
    const f = (smp) => L.find((r) => r.side === 'home' && r.term === 'eastward jet lag' && r.sample === smp);
    const a = f('2007-2016'), b = f('2024-2026'); if (!a || !b) { el.replaceChildren(); return; }
    statLine(el, [{ value: +a.beta, f: sgn, tone: 'hot', source: 'leota', field: 'beta', where: { sample: a.sample, side: 'home', term: a.term } }, { arrow: true },
      { value: +b.beta, f: sgn, tone: 'cool', source: 'leota', field: 'beta', where: { sample: b.sample, side: 'home', term: b.term } },
      { text: 'points of margin for home teams just back from flying east: 2007–16, then 2024–26' }]);
  });
  dash.draw('study', (el) => {
    const L = get('leota'); if (!L) { placeholder(el, 'leota'); return; }
    const order = ['2007-2024 (paper)', '2007-2016', '2017-2023', '2024-2026'];
    const rows = [];
    for (const [side, term, lab] of STUDY_ROWS) for (const smp of order) {
      const r = L.find((x) => x.side === side && x.term === term && x.sample === smp);
      if (r) rows.push({ ...r, est: +r.beta, key: `${lab} · ${smp.replace(/-20/g, '–').replace(' (paper)', ' (paper)')}` });
    }
    dots(el, {
      rows, key: (r) => r.key, color: (r) => (+r.p < 0.05 ? C.orange : C.blue), xFmt: (v) => (v > 0 ? '+' : '') + v,
      tipLines: (r) => [r.key, `${sgn(r.est)} points of margin`, ci(r), `p = ${(+r.p).toFixed(3)} · ${fmt(+r.n_term)} ${r.term.startsWith('7-day') ? 'games' : 'games with jet lag'}`],
      aria: 'Dot chart: point margin effect of eastward jet lag for home teams and of recent travel for away teams, by era',
    });
  });

  // ---------- listeners (outside drawings: listen and set class only) ----------
  for (const b of document.querySelectorAll('#wa-play')) b.addEventListener('click', () => { WA.play += 1; dash.draw('map'); });
  for (const th of document.querySelectorAll('#board th[data-sort]')) {
    if (th.dataset.sort === WA.sort) th.classList.add('wa-sorted');
    th.addEventListener('click', () => {
      const k = th.dataset.sort; WA.dir = WA.sort === k ? -WA.dir : (k === 'team' ? 1 : -1); WA.sort = k;
      for (const o of document.querySelectorAll('#board th[data-sort]')) { o.classList.toggle('wa-sorted', o === th); o.classList.toggle('wa-asc', o === th && WA.dir > 0); }
      dash.draw('board');
    });
  }
  // sections below the fold slide in as they scroll into view
  if (!reduceMotion() && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.remove('wa-pre'); io.unobserve(e.target); } }, { threshold: 0.08 });
    for (const s of document.querySelectorAll('.wa-reveal')) { if (s.getBoundingClientRect().top > window.innerHeight) { s.classList.add('wa-pre'); io.observe(s); } }
    setTimeout(() => { for (const s of document.querySelectorAll('.wa-pre')) s.classList.remove('wa-pre'); }, 5000);
  }
})();
