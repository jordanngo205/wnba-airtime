(function () {
  const WA = (window.WA = window.WA || { team: null, season: null, boardSeason: null, sort: 'km', dir: -1, stat: 'FT%', play: 0 });
  const fmt = d3.format(',');
  const sgn = d3.format('+.1f');
  const f1 = d3.format('.1f');
  const col = (i) => dash.colors[i % dash.colors.length];
  const EARTH_KM = 40075;
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- derived values (shown on the page, so declared as calcs) ----------
  dash.calc('league', {
    title: 'League travel totals by season',
    description: 'Sums of the travel board per season: total km, km per team, laps of the Earth (40,075 km) and back-to-backs.',
    inputs: ['travel_board'],
    fn: (board) => {
      const by = d3.group(board, (r) => +r.season);
      return Array.from(by, ([season, rs]) => {
        const total = d3.sum(rs, (r) => +r.km);
        return { season, total_km: total, teams: rs.length, km_per_team: Math.round(total / rs.length),
                 earth_laps: Math.round((total / 40075) * 10) / 10, b2b: d3.sum(rs, (r) => +r.b2b) };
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

  // ---------- helpers ----------
  function get(id) { const r = dash.data(id); return r.status === 'ok' ? r.data : null; }
  function failed(id) { return dash.data(id).status === 'error'; }
  function placeholder(el, id) { el.replaceChildren(); el.textContent = failed(id) ? 'This chart could not load.' : '—'; }
  function mark(node, source, field, where) {
    node.setAttribute('data-source', source); node.setAttribute('data-field', field);
    if (where) node.setAttribute('data-where', Object.entries(where).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'));
    return node;
  }
  function tip(el) {
    const t = document.createElement('div'); t.className = 'wa-tip'; t.hidden = true; el.appendChild(t);
    return {
      show(lines, x, y) {
        t.replaceChildren(...lines.map((l, i) => { const d = document.createElement('div'); d.textContent = l; if (i) d.className = 'wa-tip-dim'; return d; }));
        t.hidden = false;
        const W = el.clientWidth, tw = t.offsetWidth;
        let left = x + 14; if (left + tw > W) left = Math.max(0, x - tw - 14);
        t.style.left = left + 'px'; t.style.top = Math.max(0, y - 12) + 'px';
      },
      hide() { t.hidden = true; },
    };
  }
  function pointer(el, ev) { const b = el.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; }
  function clock(h) { if (h == null) return '—'; let hh = Math.floor(h + 1e-6), mm = Math.round((h - hh) * 60); if (mm === 60) { hh += 1; mm = 0; } hh %= 24; const ap = hh >= 12 ? 'pm' : 'am'; const h12 = hh % 12 || 12; return `${h12}:${String(mm).padStart(2, '0')}${ap}`; }
  function svgFor(el, w, h, label) {
    return d3.select(el).append('svg').attr('width', w).attr('height', h).attr('viewBox', `0 0 ${w} ${h}`).attr('role', 'img').attr('aria-label', label).style('display', 'block').style('overflow', 'visible');
  }
  function styleAxis(g) { g.selectAll('.domain').remove(); g.selectAll('.tick line').attr('stroke', 'var(--cds-chart-grid)'); g.selectAll('text').attr('fill', 'var(--cds-text-secondary)').style('font-size', 'var(--cds-font-size-caption)'); }

  // ---------- takeaway numbers ----------
  for (const [name, era] of [['t-west-1016', '2010-16'], ['t-west-1723', '2017-23'], ['t-west-2426', '2024-26 (charters)']]) {
    dash.draw(name, (el) => {
      const r = get('eras'); if (!r) { el.textContent = '—'; return; }
      const v = r.find((x) => x.scen === 'Late body-clock tip on a West trip' && x.era === era);
      el.textContent = v ? sgn(+v.c) : '—';
    });
  }
  dash.draw('sw-era-0', (el) => { el.style.background = col(0); });
  dash.draw('sw-era-1', (el) => { el.style.background = col(1); });
  dash.draw('sw-zones', (el) => { el.style.background = col(0); });

  // ---------- pickers ----------
  dash.draw('pick-team', (sel) => {
    const legs = get('legs'); if (!legs) { sel.replaceChildren(new Option('Loading teams…', '')); return; }
    const teams = Array.from(new Set(legs.map((r) => r.team))).sort();
    if (!WA.team) {
      const last = d3.max(legs, (r) => +r.season);
      const km = d3.rollups(legs.filter((r) => +r.season === last), (v) => d3.sum(v, (r) => +r.km), (r) => r.team).sort((a, b) => b[1] - a[1]);
      WA.team = km[0][0]; WA.season = last;
    }
    sel.replaceChildren(...teams.map((t) => new Option(t, t)));
    sel.value = WA.team;
    sel.onchange = () => { WA.team = sel.value; dash.draw('pick-season'); dash.draw('map'); };
  });
  dash.draw('pick-season', (sel) => {
    const legs = get('legs'); if (!legs) { sel.replaceChildren(new Option('Season', '')); return; }
    const seasons = Array.from(new Set(legs.filter((r) => r.team === WA.team).map((r) => +r.season))).sort((a, b) => b - a);
    if (!seasons.includes(WA.season)) WA.season = seasons[0];
    sel.replaceChildren(...seasons.map((s) => new Option(String(s), String(s))));
    sel.value = String(WA.season);
    sel.onchange = () => { WA.season = +sel.value; dash.draw('map'); };
  });
  dash.draw('pick-board-season', (sel) => {
    const b = get('travel_board'); if (!b) { sel.replaceChildren(new Option('Season', '')); return; }
    const seasons = Array.from(new Set(b.map((r) => +r.season))).sort((x, y) => y - x);
    if (!WA.boardSeason) WA.boardSeason = seasons[0];
    sel.replaceChildren(...seasons.map((s) => new Option(`${s} season`, String(s))));
    sel.value = String(WA.boardSeason);
    sel.onchange = () => { WA.boardSeason = +sel.value; dash.draw('board'); dash.draw('tiles'); dash.draw('leaders'); dash.draw('bottom-line'); };
  });
  dash.draw('pick-stat', (sel) => {
    const p = get('players'); if (!p) { sel.replaceChildren(new Option('FT%', 'FT%')); return; }
    const stats = Array.from(new Set(p.map((r) => r.stat)));
    sel.replaceChildren(...stats.map((s) => new Option(s === 'Points' ? 'Points (% vs own rate)' : s === 'Turnovers' ? 'Turnovers (% vs own rate)' : s, s)));
    sel.value = WA.stat;
    sel.onchange = () => { WA.stat = sel.value; dash.draw('players'); };
  });

  // ---------- the flight map ----------
  const MAP = { bg: '#0d1220', land: '#18203a', border: '#27304d', arc: 'rgba(196,208,232,0.42)', arcDone: 'rgba(214,224,245,0.75)', dot: '#e9eefb', label: '#9aa6c4', hot: '#f5a524', text: '#f4f6fb', dim: '#9aa6c4' };

  function curve(p0, p1) {
    const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2, dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy) || 1; const k = 0.2 * len;
    let nx = -dy / len, ny = dx / len; if (ny > 0) { nx = -nx; ny = -ny; } // bow upward, like a flight arc
    return `M${p0[0]},${p0[1]}Q${mx + nx * k},${my + ny * k} ${p1[0]},${p1[1]}`;
  }

  dash.draw('map', {
    mount(el) {
      const made = { stop: null, seen: WA.play };
      return made;
    },
    update(el, made) {
      if (made.stop) { made.stop(); made.stop = null; }
      const legsAll = get('legs'), board = get('travel_board'), ranks = get('ranks');
      if (!legsAll || !board || !WA.team) { placeholder(el, 'legs'); return; }
      const legs = legsAll.filter((r) => r.team === WA.team && +r.season === WA.season).sort((a, b) => a.g - b.g);
      const brow = board.find((r) => r.team === WA.team && +r.season === WA.season);
      el.replaceChildren();
      const W = Math.max(300, el.clientWidth), Hmax = Math.round(Math.min(560, Math.max(300, W * 0.56)));
      const box = d3.select(el).append('div').style('background', MAP.bg).style('border-radius', 'var(--cds-radius)').style('padding', '16px').style('position', 'relative').style('color', MAP.text);
      // header: team, rank, big km
      const head = box.append('div').style('display', 'flex').style('justify-content', 'space-between').style('align-items', 'flex-start').style('gap', '12px').style('flex-wrap', 'wrap');
      const left = head.append('div');
      left.append('div').text(WA.team.toUpperCase()).style('font-family', 'var(--font-anthropic-sans)').style('font-weight', '700').style('font-size', 'clamp(22px, 4vw, 34px)').style('letter-spacing', '0.02em').style('line-height', '1.05');
      const sub = left.append('div').style('font-size', 'var(--cds-font-size-caption)').style('letter-spacing', '0.12em').style('color', MAP.dim).style('margin-top', '4px');
      sub.append('span').text(`${WA.season} SEASON ROUTE · NO. `);
      const rk = ranks && ranks.find((r) => r.team === WA.team && +r.season === WA.season);
      const rkEl = sub.append('span').text(rk ? rk.km_rank : '—').node();
      mark(rkEl, 'ranks', 'km_rank', { season: WA.season, team: WA.team });
      sub.append('span').text(` OF ${rk ? rk.teams : '—'} IN KM`);
      const right = head.append('div').style('text-align', 'right');
      const kmEl = right.append('div').style('font-family', 'var(--font-anthropic-sans)').style('font-weight', '700').style('font-size', 'clamp(26px, 5vw, 44px)').style('font-variant-numeric', 'tabular-nums').style('line-height', '1').text(brow ? fmt(brow.km) : '—').node();
      if (brow) mark(kmEl, 'travel_board', 'km', { season: WA.season, team: WA.team });
      right.append('div').text('KM FLOWN').style('font-size', 'var(--cds-font-size-caption)').style('letter-spacing', '0.12em').style('color', MAP.dim);
      const statRow = box.append('div').style('display', 'flex').style('gap', '18px').style('flex-wrap', 'wrap').style('margin-top', '10px').style('font-size', 'var(--cds-font-size-caption)').style('color', MAP.dim);
      const gEl = statRow.append('span');
      gEl.append('span').text('Games ');
      const gNum = gEl.append('b').style('color', MAP.text).text(brow ? brow.games : legs.length).node();
      if (brow) mark(gNum, 'travel_board', 'games', { season: WA.season, team: WA.team });
      const zEl = statRow.append('span'); zEl.append('span').text('Time-zone hours ');
      const zNum = zEl.append('b').style('color', MAP.text).text(brow ? f1(brow.tz_hours) : '—').node();
      if (brow) mark(zNum, 'travel_board', 'tz_hours', { season: WA.season, team: WA.team });
      const tEl = statRow.append('span'); tEl.append('span').text('Longest road trip ');
      const tNum = tEl.append('b').style('color', MAP.text).text(brow ? brow.long_trip_games : '—').node();
      if (brow) mark(tNum, 'travel_board', 'long_trip_games', { season: WA.season, team: WA.team });
      tEl.append('span').text(' games');
      const now = box.append('div').style('min-height', '1.4em').style('margin-top', '6px').style('font-size', 'var(--cds-font-size-body)').style('color', MAP.text).style('font-variant-numeric', 'tabular-nums');

      // map
      const allPts = []; for (const r of legsAll) { allPts.push([+r.flon, +r.flat], [+r.tlon, +r.tlat]); }
      const mw = W - 32;
      const mp = { type: 'MultiPoint', coordinates: allPts };
      // size the map to the cities' shape: fit the width first, then use the height the cities need
      const probe = d3.geoConicConformal().parallels([30, 46]).rotate([96, 0]).fitWidth(mw - 48, mp);
      const bb = d3.geoPath(probe).bounds(mp);
      const H = Math.round(Math.min(Hmax, Math.max(200, bb[1][1] - bb[0][1] + 44)));
      const proj = d3.geoConicConformal().parallels([30, 46]).rotate([96, 0]).fitExtent([[24, 18], [mw - 24, H - 18]], mp);
      const svg = box.append('svg').attr('width', mw).attr('height', H).attr('viewBox', `0 0 ${mw} ${H}`).attr('role', 'img')
        .attr('aria-label', `Flight map of ${WA.team}'s ${WA.season} season`).style('display', 'block').style('margin-top', '8px');
      const ring = (pts) => 'M' + pts.map((p) => proj(p).map((v) => v.toFixed(1)).join(',')).join('L');
      const bm = window.WNBA_BASEMAP || { land: [], lines: [] };
      svg.append('g').selectAll('path').data(bm.land).join('path').attr('d', (r) => ring(r) + 'Z').attr('fill', MAP.land);
      svg.append('g').selectAll('path').data(bm.lines).join('path').attr('d', ring).attr('fill', 'none').attr('stroke', MAP.border).attr('stroke-width', 0.8);
      const P = (lon, lat) => proj([+lon, +lat]);
      const flights = legs.filter((r) => +r.km > 0);
      const arcG = svg.append('g').attr('fill', 'none');
      const arcs = arcG.selectAll('path').data(flights).join('path').attr('d', (r) => curve(P(r.flon, r.flat), P(r.tlon, r.tlat)))
        .attr('stroke', MAP.arc).attr('stroke-width', 1.2);
      // cities
      const cities = new Map();
      // one dot and label per city code (a team that moved arenas, like Dallas to Arlington, keeps one code)
      for (const r of legs) { const c = cities.get(r.to_code); cities.set(r.to_code, c ? { ...c, n: c.n + 1 } : { code: r.to_code, city: r.to, lon: +r.tlon, lat: +r.tlat, n: 1 }); }
      const home = legs.length ? legs[0].home_code : null;
      if (home && !cities.has(home)) cities.set(home, { code: home, city: legs[0].frm, lon: +legs[0].flon, lat: +legs[0].flat, n: 0 });
      const cg = svg.append('g');
      const cityData = Array.from(cities, ([name, c]) => ({ name, ...c, xy: P(c.lon, c.lat) }));
      cg.selectAll('circle').data(cityData).join('circle').attr('cx', (c) => c.xy[0]).attr('cy', (c) => c.xy[1])
        .attr('r', (c) => (c.code === legs[0]?.home_code ? 5.5 : 3)).attr('fill', MAP.dot);
      const labels = cg.selectAll('text').data(cityData).join('text').attr('x', (c) => c.xy[0] + 6).attr('y', (c) => c.xy[1] - 6)
        .text((c) => c.code).attr('fill', (c) => (c.code === legs[0]?.home_code ? MAP.text : MAP.label))
        .style('font-size', '10px').style('letter-spacing', '0.08em').style('font-weight', (c) => (c.code === legs[0]?.home_code ? 700 : 500));
      const plane = svg.append('g').style('display', 'none');
      plane.append('circle').attr('r', 9).attr('fill', MAP.hot).attr('opacity', 0.25);
      plane.append('circle').attr('r', 4.5).attr('fill', MAP.hot);

      // game strip
      const sw = mw, cell = Math.max(4, Math.min(16, Math.floor((sw - 2) / Math.max(1, legs.length)) - 2));
      const strip = box.append('svg').attr('width', sw).attr('height', 40).attr('viewBox', `0 0 ${sw} 40`).style('display', 'block').style('margin-top', '6px')
        .attr('role', 'img').attr('aria-label', 'Each game of the season: filled for a win, outlined for a loss; a dot marks a tip at 8:45pm or later on the home clock');
      const cellG = strip.selectAll('g').data(legs).join('g').attr('transform', (r, i) => `translate(${1 + i * (cell + 2)},12)`);
      cellG.append('rect').attr('width', cell).attr('height', 18).attr('rx', 2)
        .attr('fill', (r) => (+r.win ? 'rgba(214,224,245,0.85)' : 'transparent')).attr('stroke', 'rgba(214,224,245,0.55)');
      cellG.filter((r) => +r.tip_home >= 20.75 || +r.tip_home < 14).append('circle').attr('cx', cell / 2).attr('cy', -5).attr('r', 2.4)
        .attr('fill', (r) => (+r.tip_home >= 20.75 ? MAP.hot : '#6fb4ff'));
      const legend = box.append('div').style('display', 'flex').style('gap', '14px').style('flex-wrap', 'wrap').style('font-size', 'var(--cds-font-size-caption)').style('color', MAP.dim).style('margin-top', '4px');
      legend.append('span').text('■ win  □ loss');
      legend.append('span').text('● orange: tip 8:45pm or later on the home clock');
      legend.append('span').text('● blue: tip before 2pm on the home clock');

      const tt = tip(el);
      const describe = (r) => {
        const res = `${+r.win ? 'W' : 'L'} ${sgn(+r.margin).replace('.0', '')}`;
        return [`Game ${r.g} · ${d3.utcFormat('%b %-d')(new Date(r.date + 'T00:00:00Z'))} · ${r.ha === 'home' ? 'vs' : 'at'} ${r.opp} (${res})`,
          `Tip ${clock(+r.tip_local)} local · ${clock(+r.tip_home)} on the home clock`,
          +r.km > 0 ? `Flight ${r.frm_code} → ${r.to_code}: ${fmt(+r.km)} km` : 'No flight before this game'];
      };
      cellG.append('rect').attr('y', -10).attr('width', cell + 2).attr('height', 32).attr('fill', 'transparent')
        .on('pointermove', (ev, r) => { const [x, y] = pointer(el, ev); tt.show(describe(r), x, y); })
        .on('pointerleave', () => tt.hide());
      arcs.on('pointermove', (ev, r) => { const [x, y] = pointer(el, ev); tt.show(describe(r), x, y); }).on('pointerleave', () => tt.hide())
        .style('cursor', 'default');
      cg.selectAll('circle').on('pointermove', (ev, c) => { const [x, y] = pointer(el, ev); tt.show([`${c.city} (${c.code})`, `${c.n} game${c.n === 1 ? '' : 's'} here this season`], x, y); }).on('pointerleave', () => tt.hide());

      now.text('Press Play to fly the season game by game.');

      // ---- animation
      if (made.seen === WA.play || !legs.length) return;
      made.seen = WA.play;
      if (reduceMotion()) { now.text('Animation is off because your system asks for reduced motion.'); return; }
      const durs = legs.map((r) => 180 + 0.17 * +r.km);
      const starts = []; let acc = 0; for (const d of durs) { starts.push(acc); acc += d; }
      const total = acc;
      const pathEls = new Map(); arcs.each(function (r) { pathEls.set(r.g, this); });
      arcs.attr('stroke', 'rgba(196,208,232,0.10)');
      plane.style('display', null);
      let kmDone = 0, tzDone = 0, last = -1;
      const tzSteps = legs.map((r, i) => Math.abs(+r.tz - (i ? +legs[i - 1].tz : 0)));
      const kmTotal = brow ? +brow.km : d3.sum(legs, (r) => +r.km);
      const timer = d3.timer((t) => {
        const i = Math.min(legs.length - 1, d3.bisectRight(starts, t) - 1);
        const r = legs[i]; const f = Math.min(1, (t - starts[i]) / durs[i]);
        if (i !== last) {
          for (let j = Math.max(0, last); j < i; j++) { kmDone += +legs[j].km; tzDone += tzSteps[j]; const p = pathEls.get(legs[j].g); if (p) d3.select(p).attr('stroke', MAP.arcDone).attr('stroke-dasharray', null); }
          last = i;
          cellG.select('rect').attr('stroke', (x, k) => (k === i ? MAP.hot : 'rgba(214,224,245,0.55)')).attr('stroke-width', (x, k) => (k === i ? 2 : 1));
          labels.attr('fill', (c) => (c.code === r.to_code ? MAP.hot : c.code === legs[0].home_code ? MAP.text : MAP.label));
          now.text(describe(r)[0] + ' · ' + describe(r)[1]);
          gNum.textContent = `${i + 1} / ${legs.length}`;
        }
        const p = pathEls.get(r.g);
        let pos = P(r.tlon, r.tlat);
        if (p) {
          const L = p.getTotalLength(); const pt = p.getPointAtLength(L * f); pos = [pt.x, pt.y];
          d3.select(p).attr('stroke', MAP.hot).attr('stroke-dasharray', `${L * f} ${L}`);
        }
        plane.attr('transform', `translate(${pos[0]},${pos[1]})`);
        kmEl.textContent = fmt(Math.round(kmDone + f * +r.km));
        zNum.textContent = f1(tzDone + (f >= 1 ? tzSteps[i] : 0));
        if (t >= total) {
          timer.stop(); made.stop = null;
          arcs.attr('stroke', MAP.arcDone).attr('stroke-dasharray', null);
          kmEl.textContent = fmt(kmTotal); if (brow) { zNum.textContent = f1(brow.tz_hours); gNum.textContent = brow.games; }
          now.text(`Season complete: ${fmt(kmTotal)} km flown.`);
        }
      });
      made.stop = () => timer.stop();
    },
    unmount(el, made) { if (made && made.stop) made.stop(); },
  });

  // ---------- season at a glance ----------
  dash.draw('tiles', (el) => {
    const L = get('league'); if (!L) { placeholder(el, 'travel_board'); return; }
    const row = L.find((r) => +r.season === WA.boardSeason) || L[L.length - 1];
    el.replaceChildren();
    const items = [['total_km', fmt(row.total_km), 'km flown, league-wide'], ['earth_laps', f1(row.earth_laps), 'times around the Earth'],
      ['km_per_team', fmt(row.km_per_team), 'km per team'], ['b2b', fmt(row.b2b), 'back-to-backs (team-games)']];
    for (const [field, val, lab] of items) {
      const c = document.createElement('div'); c.className = 'wa-tile';
      const v = document.createElement('div'); v.className = 'wa-tile-v'; v.textContent = val; mark(v, 'league', field, { season: row.season });
      const k = document.createElement('div'); k.className = 'wa-tile-k'; k.textContent = lab;
      c.append(v, k); el.append(c);
    }
  });

  function leader(board, field) {
    const best = d3.max(board, (r) => +r[field]);
    const top = board.filter((r) => +r[field] === best);
    return { row: top[0], ties: top.length - 1, best };
  }
  dash.draw('leaders', (el) => {
    const B = get('travel_board'); if (!B) { placeholder(el, 'travel_board'); return; }
    const b = B.filter((r) => +r.season === WA.boardSeason);
    el.replaceChildren();
    for (const [field, title, unit] of [['km', 'Most km', 'km'], ['b2b', 'Most back-to-backs', 'back-to-backs'], ['tired', 'Most often tired', 'games on less rest than the opponent'], ['long_trip_games', 'Longest road trip', 'road games in a row']]) {
      const { row, ties } = leader(b, field); if (!row) continue;
      const c = document.createElement('div'); c.className = 'wa-leader';
      const h = document.createElement('div'); h.className = 'wa-leader-h'; h.textContent = title.toUpperCase();
      const v = document.createElement('div'); v.className = 'wa-leader-v'; v.textContent = fmt(+row[field]); mark(v, 'travel_board', field, { season: row.season, team: row.team });
      const k = document.createElement('div'); k.className = 'wa-leader-k'; k.textContent = `${row.team}${ties > 0 ? ` + ${ties} tied` : ''} · ${unit}`;
      c.append(h, v, k); el.append(c);
    }
  });
  dash.draw('bottom-line', (el) => {
    const B = get('travel_board'); if (!B) { el.textContent = '—'; return; }
    const b = B.filter((r) => +r.season === WA.boardSeason);
    const far = leader(b, 'km'), near = d3.least(b, (r) => +r.km), tired = leader(b, 'tired');
    el.replaceChildren();
    const s = (t) => el.append(document.createTextNode(t));
    const n = (row, field, txt) => { const x = document.createElement('b'); x.textContent = txt; mark(x, 'travel_board', field, { season: row.season, team: row.team }); el.append(x); };
    s(`${far.row.team} flew the farthest (`); n(far.row, 'km', fmt(far.row.km)); s(' km), ');
    s(`${near.team} the least (`); n(near, 'km', fmt(near.km)); s(' km). ');
    s(`${tired.row.team}${tired.ties > 0 ? ` (+${tired.ties} tied)` : ''} played the most games on less rest than the opponent (`); n(tired.row, 'tired', tired.row.tired); s(').');
  });

  dash.draw('board', (tbody) => {
    const B = get('travel_board');
    if (!B) { tbody.replaceChildren(); return; }
    const b = B.filter((r) => +r.season === WA.boardSeason);
    const k = WA.sort;
    if (k === 'team') b.sort((x, y) => (WA.dir > 0 ? d3.ascending(x.team, y.team) : d3.descending(x.team, y.team)));
    else b.sort((x, y) => (WA.dir < 0 ? +y[k] - +x[k] : +x[k] - +y[k]));
    const cols = ['games', 'km', 'km_per_game', 'tz_hours', 'b2b', 'g3in4', 'long_trip_games', 'long_trip_km', 'tired', 'rested', 'win_pct'];
    const heat = { tz_hours: 0, b2b: 1, g3in4: 1, long_trip_games: 2, long_trip_km: 2, tired: 1, rested: 2 };
    const ext = Object.fromEntries(cols.map((c) => [c, d3.extent(b, (r) => +r[c])]));
    const maxKm = ext.km[1] || 1;
    tbody.replaceChildren(...b.map((r) => {
      const tr = document.createElement('tr'); tr.setAttribute('data-key', `${encodeURIComponent(r.season)},${encodeURIComponent(r.team)}`);
      const td0 = document.createElement('td'); td0.textContent = r.team; tr.append(td0);
      for (const c of cols) {
        const td = document.createElement('td');
        if (c === 'km') {
          const bar = document.createElement('span'); bar.className = 'wa-bar'; bar.style.width = `${Math.round(70 * (+r.km / maxKm))}px`; bar.style.background = col(1);
          td.append(bar, document.createTextNode(fmt(+r.km)));
        } else td.textContent = c === 'tz_hours' || c === 'win_pct' ? f1(+r[c]) : fmt(+r[c]);
        if (c in heat) {
          const [lo, hi] = ext[c]; const t = hi > lo ? (+r[c] - lo) / (hi - lo) : 0;
          td.style.backgroundColor = `color-mix(in srgb, ${col(heat[c])} ${Math.round(6 + 34 * t)}%, transparent)`;
        }
        tr.append(td);
      }
      return tr;
    }));
  });

  // ---------- finding charts ----------
  function vbars(el, cfg) {
    // cfg: {rows, groups: [label], series: [{key, color, get(row)->{v,lo,hi}, label}], yDomain, yFmt, tipLines(row,s), aria}
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = 260, m = { t: 14, r: 8, b: 44, l: 36 };
    const svg = svgFor(el, W, H, cfg.aria);
    const x = d3.scaleBand().domain(cfg.groups).range([m.l, W - m.r]).paddingInner(0.25).paddingOuter(0.1);
    const xs = d3.scaleBand().domain(cfg.series.map((s) => s.key)).range([0, x.bandwidth()]).padding(0.08);
    const y = d3.scaleLinear().domain(cfg.yDomain).nice().range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(cfg.yFmt)).call(styleAxis);
    const z = y.domain()[0] < 0 ? y(0) : H - m.b;
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', z).attr('y2', z).attr('stroke', 'var(--cds-chart-axis)');
    const tt = tip(el);
    for (const s of cfg.series) {
      for (const r of cfg.rows) {
        const g = cfg.group(r); if (g == null) continue;
        const v = s.get(r); if (!v || v.v == null || isNaN(v.v)) continue;
        const bx = x(g) + xs(s.key), bw = xs.bandwidth();
        const y0 = y(Math.max(0, y.domain()[0])), y1 = y(v.v);
        svg.append('rect').attr('x', bx).attr('width', bw).attr('y', Math.min(y0, y1)).attr('height', Math.max(1, Math.abs(y1 - y0))).attr('rx', 3).style('fill', s.color(r));
        if (v.lo != null && !isNaN(v.lo)) svg.append('line').attr('x1', bx + bw / 2).attr('x2', bx + bw / 2).attr('y1', y(v.lo)).attr('y2', y(v.hi)).attr('stroke', 'var(--color-fg)').attr('stroke-width', 1.2);
        if (cfg.label !== false && bw >= 22) svg.append('text').attr('x', bx + bw / 2).attr('y', v.v >= 0 ? Math.min(y0, y1) - 4 - (v.hi != null && y(v.hi) < y1 ? Math.min(y0, y1) - y(v.hi) : 0) : Math.max(y0, y1) + 12 + (v.lo != null && y(v.lo) > y1 ? y(v.lo) - Math.max(y0, y1) : 0))
          .attr('text-anchor', 'middle').attr('fill', 'var(--color-fg)').style('font-size', 'var(--cds-font-size-caption)').style('font-variant-numeric', 'tabular-nums').text(cfg.valFmt(v.v));
        svg.append('rect').attr('x', bx - 2).attr('width', bw + 4).attr('y', m.t).attr('height', H - m.b - m.t).attr('fill', 'transparent')
          .on('pointermove', (ev) => { const [px, py] = pointer(el, ev); tt.show(cfg.tipLines(r, s), px, py); }).on('pointerleave', () => tt.hide());
      }
    }
    const xa = svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickSize(0).tickPadding(8)).call(styleAxis);
    xa.selectAll('text').each(function (d) { const t = d3.select(this); const parts = String(d).split('|'); if (parts.length > 1) { t.text(null); parts.forEach((p, i) => t.append('tspan').attr('x', 0).attr('dy', i ? '1.1em' : '0.71em').text(p)); } });
  }
  const ci = (r) => `95% range ${sgn(+r.lo)} to ${sgn(+r.hi)}`;

  dash.draw('era', (el) => {
    const e = get('eras'); if (!e) { placeholder(el, 'eras'); return; }
    const eraLab = (s) => s.replace(' (charters)', '|charters');
    const scen = ['Late body-clock tip on a West trip', 'First game after flying 2-3 zones east'];
    vbars(el, {
      rows: e, groups: Array.from(new Set(e.map((r) => eraLab(r.era)))), group: (r) => eraLab(r.era),
      series: scen.map((sc, i) => ({ key: sc, color: () => col(i), get: (r) => (r.scen === sc ? { v: +r.c, lo: +r.lo, hi: +r.hi } : null) })),
      yDomain: [Math.min(-16, d3.min(e, (r) => +r.lo)), Math.max(10, d3.max(e, (r) => +r.hi))], yFmt: (v) => (v > 0 ? '+' : '') + v, valFmt: sgn,
      tipLines: (r) => [`${r.scen}, ${r.era}`, `${sgn(+r.c)} pts of road win chance`, ci(r), `${fmt(+r.n)} games`],
      aria: 'Grouped bars: change in road win chance for two jet-lag situations across four eras',
    });
  });
  dash.draw('clock', (el) => {
    const c = get('clock'); if (!c) { placeholder(el, 'clock'); return; }
    const LAB = { 'Before 2pm': 'Before|2pm', '2-5pm': '2–5pm', '5-8:45pm (normal)': '5–8:45pm|normal', '8:45-9:30pm': '8:45–|9:30pm', '9:30pm or later': '9:30pm|or later' };
    const lab = (t) => LAB[t] || t;
    vbars(el, {
      rows: c, groups: c.map((r) => lab(r.tip)), group: (r) => lab(r.tip),
      series: [{ key: 'win', color: (r) => (r.lo == null ? 'var(--cds-chart-muted)' : col(0)), get: (r) => ({ v: +r.win, lo: r.lo == null ? null : +r.lo, hi: r.hi == null ? null : +r.hi }) }],
      yDomain: [0, 55], yFmt: (v) => v + '%', valFmt: (v) => Math.round(v) + '%',
      tipLines: (r) => [`Tip ${r.tip} on the visitors' home clock`, `Road win chance ${f1(+r.win)}%`, r.lo == null ? 'Baseline (normal evening tip)' : `95% range ${f1(+r.lo)}% to ${f1(+r.hi)}%`, `${fmt(+r.n)} games`],
      aria: 'Bars: road win chance by tip-off time on the visitors home clock',
    });
  });
  dash.draw('zones', (el) => {
    const z = get('zones'); if (!z) { placeholder(el, 'zones'); return; }
    const lab = (r) => (+r.zone === 0 ? 'Same|zone' : `${Math.abs(+r.zone)} ${+r.zone < 0 ? 'W' : 'E'}`);
    vbars(el, {
      rows: z, groups: z.map(lab), group: lab, label: true,
      series: [
        { key: 'raw', color: () => 'var(--cds-chart-muted)', get: (r) => ({ v: +r.raw }) },
        { key: 'fair', color: () => col(0), get: (r) => ({ v: +r.fair, lo: r.fair_lo == null ? null : +r.fair_lo, hi: r.fair_hi == null ? null : +r.fair_hi }) },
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
    const W = Math.max(280, el.clientWidth), rowH = 34, m = { t: 8, r: 46, b: 28, l: Math.min(190, W * 0.45) };
    const H = m.t + m.b + rows.length * rowH;
    const svg = svgFor(el, W, H, cfg.aria);
    const lim = Math.max(1, d3.max(rows, (r) => Math.max(Math.abs(+r.lo), Math.abs(+r.hi))));
    const x = d3.scaleLinear().domain([-lim, lim]).nice().range([m.l, W - m.r]);
    const y = d3.scaleBand().domain(rows.map(cfg.key)).range([m.t, H - m.b]).padding(0.3);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickSize(-(H - m.b - m.t)).tickFormat(cfg.xFmt)).call(styleAxis);
    svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--cds-chart-reference)');
    const tt = tip(el);
    for (const r of rows) {
      const cy = y(cfg.key(r)) + y.bandwidth() / 2;
      const lt = svg.append('text').attr('x', m.l - 10).attr('y', cy).attr('text-anchor', 'end').attr('fill', 'var(--color-fg)').style('font-size', 'var(--cds-font-size-caption)');
      for (const [i, line, n] of wrap(cfg.key(r), Math.floor((m.l - 12) / 6.4))) lt.append('tspan').attr('x', m.l - 10).attr('dy', i ? '1.15em' : `${0.35 - (n - 1) * 0.575}em`).text(line);
      svg.append('line').attr('x1', x(+r.lo)).attr('x2', x(+r.hi)).attr('y1', cy).attr('y2', cy).style('stroke', cfg.color(r)).attr('stroke-width', 2.5).attr('stroke-linecap', 'round');
      svg.append('circle').attr('cx', x(+r.est)).attr('cy', cy).attr('r', 5.5).style('fill', cfg.color(r)).attr('stroke', 'var(--color-panel)').attr('stroke-width', 1.5);
      svg.append('text').attr('x', Math.min(W - m.r + 40, x(+r.hi) + 8)).attr('y', cy).attr('dy', '0.35em').attr('fill', 'var(--color-fg)').style('font-size', 'var(--cds-font-size-caption)').style('font-variant-numeric', 'tabular-nums').text(sgn(+r.est));
      svg.append('rect').attr('x', 0).attr('width', W).attr('y', cy - rowH / 2).attr('height', rowH).attr('fill', 'transparent')
        .on('pointermove', (ev) => { const [px, py] = pointer(el, ev); tt.show(cfg.tipLines(r), px, py); }).on('pointerleave', () => tt.hide());
    }
  }
  dash.draw('players', (el) => {
    const p = get('players'); if (!p) { placeholder(el, 'players'); return; }
    const rows = p.filter((r) => r.stat === WA.stat);
    const pct = WA.stat.endsWith('%');
    dots(el, {
      rows, key: (r) => r.scenario, color: (r) => (r.scenario.startsWith('Normal') ? 'var(--cds-chart-muted)' : col(0)), xFmt: (v) => (v > 0 ? '+' : '') + v,
      tipLines: (r) => [r.scenario, `${WA.stat}: ${sgn(+r.est)} ${pct ? 'pct. points' : '% vs own rate'}`, ci(r), `${fmt(+r.player_games)} player-games`],
      aria: `Dot chart: ${WA.stat} compared with each player's own road average, by travel situation`,
    });
  });
  dash.draw('teams', (el) => {
    const t = get('team_slopes'); if (!t) { placeholder(el, 'team_slopes'); return; }
    const rows = t.map((r) => ({ ...r, est: +r.slope })).sort((a, b) => a.est - b.est);
    dots(el, {
      rows, key: (r) => r.team, color: (r) => (+r.p < 0.05 ? 'var(--cds-chart-status-critical)' : col(0)), xFmt: (v) => (v > 0 ? '+' : '') + v,
      tipLines: (r) => [r.team, `${sgn(r.est)} net rating per 1,000 km`, ci(r), `${fmt(+r.games)} road games, ${r.seasons} season${+r.seasons === 1 ? '' : 's'}`],
      aria: 'Dot chart: net rating change per 1,000 km flown for each franchise',
    });
  });
  dash.draw('home', (el) => {
    const h = get('home_court'); if (!h) { placeholder(el, 'home_court'); return; }
    el.replaceChildren();
    const W = Math.max(280, el.clientWidth), H = 240, m = { t: 12, r: 14, b: 26, l: 36 };
    const svg = svgFor(el, W, H, 'Line chart: home team win rate by season');
    const rows = h.map((r) => ({ season: +r.season, v: +r.home_win }));
    const x = d3.scaleLinear().domain(d3.extent(rows, (r) => r.season)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([45, 70]).range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat((v) => v + '%')).call(styleAxis);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.min(6, Math.floor(W / 70))).tickFormat(d3.format('d')).tickSize(0).tickPadding(8)).call(styleAxis);
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(50)).attr('y2', y(50)).attr('stroke', 'var(--cds-chart-reference)');
    // break the line at the missing 2020 season
    const segs = [rows.filter((r) => r.season < 2020), rows.filter((r) => r.season > 2020)];
    for (const s of segs) svg.append('path').datum(s).attr('fill', 'none').style('stroke', col(0)).attr('stroke-width', 2).attr('d', d3.line().x((r) => x(r.season)).y((r) => y(r.v)));
    svg.selectAll('circle.pt').data(rows).join('circle').attr('class', 'pt').attr('cx', (r) => x(r.season)).attr('cy', (r) => y(r.v)).attr('r', 3).style('fill', col(0));
    for (const r of [rows[0], rows[rows.length - 1]]) svg.append('text').attr('x', x(r.season)).attr('y', r === rows[0] ? y(d3.max(rows.slice(0, 3), (q) => q.v)) - 10 : y(d3.max(rows.slice(-4), (q) => q.v)) - 10).attr('text-anchor', r === rows[0] ? 'start' : 'end').attr('fill', 'var(--color-fg)').style('font-size', 'var(--cds-font-size-caption)').text(`${f1(r.v)}%`);
    const tt = tip(el);
    const focus = svg.append('circle').attr('r', 5).style('fill', col(0)).attr('stroke', 'var(--color-panel)').attr('stroke-width', 2).style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('width', W - m.l - m.r).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev) => { const [px, py] = pointer(el, ev); const s = x.invert(px); const r = d3.least(rows, (q) => Math.abs(q.season - s)); focus.style('display', null).attr('cx', x(r.season)).attr('cy', y(r.v)); tt.show([`${r.season} season`, `Home teams won ${f1(r.v)}%`], px, py); })
      .on('pointerleave', () => { tt.hide(); focus.style('display', 'none'); });
  });

  // ---------- listeners (outside drawings: listen and set class only) ----------
  for (const b of document.querySelectorAll('#wa-play')) b.addEventListener('click', () => { WA.play += 1; dash.draw('map'); });
  for (const th of document.querySelectorAll('#board th[data-sort]')) {
    if (th.dataset.sort === WA.sort) th.classList.add('wa-sorted');
    th.addEventListener('click', () => {
      const k = th.dataset.sort; WA.dir = WA.sort === k ? -WA.dir : (k === 'team' ? 1 : -1); WA.sort = k;
      for (const o of document.querySelectorAll('#board th[data-sort]')) o.classList.toggle('wa-sorted', o === th);
      dash.draw('board');
    });
  }
})();
