/* Atlas Drill: countries, capitals, flags, maps. Plain JS, no build step. */
(() => {
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('atlas.' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('atlas.' + k, JSON.stringify(v)); },
};
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const flagSrc = c => `flags/${c.id.toLowerCase()}.png`;

let C = [], byId = {}, world = null, feats = {};
const REGIONS = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'];

const MODES = {
  flag2country: { label: 'Flag → Country', desc: 'See a flag, name the country' },
  country2flag: { label: 'Country → Flag', desc: 'Pick the right flag' },
  flag2capital: { label: 'Flag → Capital', desc: 'See a flag, name its capital' },
  country2capital: { label: 'Country → Capital', desc: 'Classic capitals' },
  capital2country: { label: 'Capital → Country', desc: 'Reverse capitals' },
  locate: { label: 'Find on map', desc: 'Tap the country on the map' },
  flag2map: { label: 'Flag → Map', desc: 'Tap where this flag belongs' },
  chain: { label: 'Full chain', desc: 'Flag → country → capital → map' },
};

let state = { view: 'home', scope: LS.get('scope', 'world'), mode: LS.get('mode', 'flag2country'), len: LS.get('len', 10) };

// ---------- spaced repetition (Leitner boxes 1-5 per mode+country) ----------
const SR = LS.get('sr', {});
const boxOf = (mode, id) => SR[mode + '|' + id] || 0; // 0 = never seen
function grade(mode, id, ok) {
  const k = mode + '|' + id, b = SR[k] || 0;
  SR[k] = ok ? Math.min(5, Math.max(1, b) + 1) : 1;
  LS.set('sr', SR);
  const day = new Date().toISOString().slice(0, 10), st = LS.get('streakd', {});
  st[day] = (st[day] || 0) + 1; LS.set('streakd', st);
}
function pickDeck(pool, mode, n) {
  // weight: unseen and low boxes first, with some randomness
  const w = pool.map(c => { const b = boxOf(mode, c.id); return { c, s: (b === 0 ? 2.5 : 6 - b) + Math.random() * 2.2 }; });
  return w.sort((a, b) => b.s - a.s).slice(0, Math.min(n, pool.length)).map(x => x.c);
}
function streak() {
  const st = LS.get('streakd', {}); let n = 0; const d = new Date();
  for (;;) { const k = d.toISOString().slice(0, 10); if (st[k]) { n++; d.setDate(d.getDate() - 1); } else break; }
  return n;
}

// ---------- scope helpers ----------
function scopePool(scope) {
  if (scope === 'world') return C;
  if (REGIONS.includes(scope)) return C.filter(c => c.reg === scope);
  return C.filter(c => c.sub === scope);
}
const subsOf = r => [...new Set(C.filter(c => c.reg === r).map(c => c.sub))].sort();
function distractors(c, key, n, pool) {
  const val = x => key(x);
  const near = shuffle(pool.filter(x => x.id !== c.id && val(x) && val(x) !== val(c)));
  const sameSub = near.filter(x => x.sub === c.sub), sameReg = near.filter(x => x.reg === c.reg && x.sub !== c.sub);
  const rest = shuffle(C.filter(x => x.id !== c.id && val(x) && val(x) !== val(c)));
  const out = []; const seen = new Set([val(c)]);
  for (const x of [...sameSub, ...sameReg, ...rest]) { if (out.length >= n) break; if (!seen.has(val(x))) { seen.add(val(x)); out.push(x); } }
  return out;
}

// ---------- map ----------
function circMeanLon(cs) {
  let x = 0, y = 0; cs.forEach(c => { const r = c.ll[1] * Math.PI / 180; x += Math.cos(r); y += Math.sin(r); });
  return Math.atan2(y, x) * 180 / Math.PI;
}
function renderMap(host, scopeList, onPick) {
  const W = Math.min(host.clientWidth || 360, 720), H = Math.round(W * 0.78);
  const lon = circMeanLon(scopeList);
  const proj = scopeList.length > 60 ? d3.geoNaturalEarth1().rotate([-lon, 0]) : d3.geoMercator().rotate([-lon, 0]);
  const scopeIds = new Set(scopeList.map(c => c.id));
  // fit to scope: real shapes when present, otherwise points
  const fitFeats = scopeList.map(c => feats[c.id] && !c.tiny ? feats[c.id] : { type: 'Feature', geometry: { type: 'Point', coordinates: [c.ll[1], c.ll[0]] } });
  // Russia/France etc. would blow up the extent; for big scopes fit to points instead
  const fc = { type: 'FeatureCollection', features: scopeList.length > 8 ? scopeList.map(c => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [c.ll[1], c.ll[0]] } })) : fitFeats };
  proj.fitExtent([[16, 16], [W - 16, H - 16]], fc);
  const path = d3.geoPath(proj);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'map');
  const g = document.createElementNS(ns, 'g'); svg.appendChild(g);
  const nodes = {};
  for (const f of world) {
    const d = path(f); if (!d) continue;
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d);
    const c = f.__c;
    if (c && scopeIds.has(c.id)) { p.setAttribute('class', 'sc'); p.addEventListener('click', () => onPick(c, p)); nodes[c.id] = p; }
    else p.setAttribute('class', 'ctx');
    g.appendChild(p);
  }
  // dots for tiny/missing countries
  for (const c of scopeList) {
    if (!feats[c.id] || c.tiny) {
      const pt = proj([c.ll[1], c.ll[0]]); if (!pt) continue;
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', pt[0]); dot.setAttribute('cy', pt[1]); dot.setAttribute('r', Math.max(5, W / 90));
      dot.setAttribute('class', 'dot'); dot.addEventListener('click', e => { e.stopPropagation(); onPick(c, dot); });
      g.appendChild(dot); nodes[c.id] = dot;
    }
  }
  host.innerHTML = ''; host.appendChild(svg);
  // pinch/double-tap zoom: simple 2x toggle centered on tap
  let z = 1;
  svg.addEventListener('dblclick', e => {
    const r = svg.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    z = z === 1 ? 2.5 : 1; g.setAttribute('transform', z === 1 ? '' : `translate(${x * (1 - z)},${y * (1 - z)}) scale(${z})`);
  });
  return nodes;
}

// ---------- quiz ----------
let Q = null;
function startQuiz() {
  const pool = scopePool(state.scope);
  const deck = pickDeck(pool, state.mode, state.len === 'all' ? pool.length : state.len);
  Q = { pool, deck, i: 0, right: 0, missed: [], step: 0, mode: state.mode };
  state.view = 'quiz'; render();
}
function next() { Q.i++; Q.step = 0; if (Q.i >= Q.deck.length) { state.view = 'done'; } render(); }
function answerFeedback(host, ok, c, extra = '') {
  const hooks = LS.get('hooks', {});
  const fb = document.createElement('div'); fb.className = 'feedback';
  fb.innerHTML = `<div class="${ok ? 'ok' : 'no'}">${ok ? 'Correct!' : 'Not quite'}</div>
    <div><b>${esc(c.name)}</b>: capital <b>${esc(c.cap || '-')}</b><span class="muted"> · ${esc(c.sub)}</span></div>${extra}
    ${hooks[c.id] ? `<div class="hook">🧠 ${esc(hooks[c.id])}</div>` : ''}
    <div class="row" style="margin-top:10px"><button class="btn ghost" id="hookBtn">${hooks[c.id] ? 'Edit' : 'Add'} memory hook</button><button class="btn" id="nextBtn">Next</button></div>
    <div id="hookEd" hidden style="margin-top:8px"><textarea rows="2" placeholder="e.g. Canberra: a CAN of BERRies wearing a kangaroo pouch">${esc(hooks[c.id] || '')}</textarea>
    <button class="btn ghost" id="hookSave" style="margin-top:6px">Save hook</button></div>`;
  host.appendChild(fb);
  $('#nextBtn', fb).onclick = next;
  $('#hookBtn', fb).onclick = () => { $('#hookEd', fb).hidden = false; $('textarea', fb).focus(); };
  $('#hookSave', fb).onclick = () => { const h = LS.get('hooks', {}); const v = $('textarea', fb).value.trim(); if (v) h[c.id] = v; else delete h[c.id]; LS.set('hooks', h); $('#hookEd', fb).hidden = true; };
  fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function mc(host, c, opts, renderOpt, isFlag, onDone) {
  const wrap = document.createElement('div'); wrap.className = 'opts' + (isFlag ? ' flags' : '');
  let locked = false;
  for (const o of shuffle([c, ...opts])) {
    const b = document.createElement('button'); b.className = 'opt' + (isFlag ? ' flagopt' : ''); b.innerHTML = renderOpt(o);
    b.onclick = () => {
      if (locked) return; locked = true; const ok = o.id === c.id;
      b.classList.add(ok ? 'good' : 'bad');
      if (!ok) [...wrap.children].forEach((x, k) => { if (x.dataset.id === c.id) x.classList.add('good'); });
      onDone(ok);
    };
    b.dataset.id = o.id; wrap.appendChild(b);
  }
  host.appendChild(wrap);
}
function renderQuiz() {
  const c = Q.deck[Q.i], m = Q.mode, total = Q.deck.length;
  app.innerHTML = `<div class="meta"><span>${MODES[m].label} · ${esc(scopeLabel(state.scope))}</span><span>${Q.i + 1}/${total} · ✓ ${Q.right}</span></div>
    <div class="progress"><i style="width:${(Q.i / total) * 100}%"></i></div><div id="qa"></div>`;
  const qa = $('#qa');
  const done = ok => { grade(m, c.id, ok); if (ok) Q.right++; else Q.missed.push(c); answerFeedback(qa, ok, c); };
  const flagImg = `<img class="flag" src="${flagSrc(c)}" alt="flag">`;
  if (m === 'flag2country') { qa.innerHTML = `<div class="q"><small>Which country?</small></div>${flagImg}`; mc(qa, c, distractors(c, x => x.name, 3, Q.pool), o => esc(o.name), false, done); }
  else if (m === 'country2flag') { qa.innerHTML = `<div class="q"><small>Pick the flag of</small>${esc(c.name)}</div>`; mc(qa, c, distractors(c, x => x.id, 3, Q.pool), o => `<img src="${flagSrc(o)}" alt="">`, true, done); }
  else if (m === 'flag2capital') { qa.innerHTML = `<div class="q"><small>This flag's capital?</small></div>${flagImg}`; mc(qa, c, distractors(c, x => x.cap, 3, Q.pool), o => esc(o.cap), false, done); }
  else if (m === 'country2capital') { qa.innerHTML = `<div class="q"><small>Capital of</small>${esc(c.name)}</div>`; mc(qa, c, distractors(c, x => x.cap, 3, Q.pool), o => esc(o.cap), false, done); }
  else if (m === 'capital2country') { qa.innerHTML = `<div class="q"><small>Which country's capital is</small>${esc(c.cap)}</div>`; mc(qa, c, distractors(c, x => x.name, 3, Q.pool), o => esc(o.name), false, done); }
  else if (m === 'locate' || m === 'flag2map') {
    qa.innerHTML = m === 'locate' ? `<div class="q"><small>Tap on the map</small>${esc(c.name)}</div>` : `<div class="q"><small>Tap where this flag belongs</small></div>${flagImg.replace('class="flag"', 'class="flag" style="max-height:110px"')}`;
    const host = document.createElement('div'); qa.appendChild(host);
    const hint = document.createElement('div'); hint.className = 'zoomhint'; hint.textContent = 'Double-tap the map to zoom'; qa.appendChild(hint);
    let locked = false;
    const nodes = renderMap(host, Q.pool, (picked, el) => {
      if (locked) return; locked = true; const ok = picked.id === c.id;
      el.classList.add(ok ? 'good' : 'bad'); if (!ok && nodes[c.id]) nodes[c.id].classList.add('ans');
      done(ok);
    });
  }
  else if (m === 'chain') {
    const stepNames = ['Name the country', 'Name its capital', 'Find it on the map'];
    qa.innerHTML = `<div class="q"><small>Step ${Q.step + 1}/3: ${stepNames[Q.step]}</small></div>${flagImg}`;
    const fail = () => { grade(m, c.id, false); Q.missed.push(c); answerFeedback(qa, false, c, `<div class="muted">Missed at step ${Q.step + 1}</div>`); };
    const adv = () => { Q.step++; if (Q.step === 3) { grade(m, c.id, true); Q.right++; answerFeedback(qa, true, c); } else setTimeout(renderQuiz, 450); };
    if (Q.step === 0) mc(qa, c, distractors(c, x => x.name, 3, Q.pool), o => esc(o.name), false, ok => ok ? adv() : fail());
    else if (Q.step === 1) { qa.querySelector('.q').insertAdjacentHTML('beforeend', esc(c.name)); mc(qa, c, distractors(c, x => x.cap, 3, Q.pool), o => esc(o.cap), false, ok => ok ? adv() : fail()); }
    else {
      qa.querySelector('.q').insertAdjacentHTML('beforeend', `${esc(c.name)} · ${esc(c.cap)}`);
      qa.querySelector('.flag').style.maxHeight = '90px';
      const host = document.createElement('div'); qa.appendChild(host);
      let locked = false;
      const nodes = renderMap(host, Q.pool, (picked, el) => { if (locked) return; locked = true; const ok = picked.id === c.id; el.classList.add(ok ? 'good' : 'bad'); if (!ok && nodes[c.id]) nodes[c.id].classList.add('ans'); ok ? adv() : fail(); });
    }
  }
}
function renderDone() {
  const pct = Math.round(100 * Q.right / Q.deck.length);
  app.innerHTML = `<div class="card center"><div style="font-size:2.6rem;font-weight:800">${pct}%</div>
    <div class="muted">${Q.right}/${Q.deck.length} · ${MODES[Q.mode].label} · ${esc(scopeLabel(state.scope))}</div></div>
    ${Q.missed.length ? `<h2>Review these</h2><div class="card"><table>${Q.missed.map(rowHtml).join('')}</table></div>` : '<p class="center">Perfect run. 🎉</p>'}
    <div class="row">${Q.missed.length ? '<button class="btn ghost" id="redo">Drill misses</button>' : ''}<button class="btn" id="again">New round</button></div>`;
  $('#again').onclick = startQuiz;
  const r = $('#redo'); if (r) r.onclick = () => { Q = { pool: Q.pool, deck: shuffle(Q.missed), i: 0, right: 0, missed: [], step: 0, mode: Q.mode }; state.view = 'quiz'; render(); };
}
const rowHtml = c => { const h = LS.get('hooks', {})[c.id]; return `<tr><td><img src="${flagSrc(c)}" alt=""></td><td><b>${esc(c.name)}</b><div class="cap">${esc(c.caps.join(' / ') || '-')}</div>${h ? `<div class="hook">🧠 ${esc(h)}</div>` : ''}</td><td class="muted" style="font-size:.8rem">${esc(c.sub)}</td></tr>`; };
const scopeLabel = s => s === 'world' ? 'Whole world' : s;

// ---------- home ----------
function scopeChips() {
  let h = `<button class="chip ${state.scope === 'world' ? 'on' : ''}" data-scope="world">🌍 Whole world</button>`;
  for (const r of REGIONS) {
    h += `<div style="margin-top:8px"><button class="chip ${state.scope === r ? 'on' : ''}" data-scope="${r}"><b>${r}</b></button>`;
    for (const s of subsOf(r)) h += `<button class="chip ${state.scope === s ? 'on' : ''}" data-scope="${esc(s)}">${esc(s)} <span class="muted">${scopePool(s).length}</span></button>`;
    h += '</div>';
  }
  return h;
}
function renderHome() {
  const pool = scopePool(state.scope);
  const mastered = pool.filter(c => boxOf(state.mode, c.id) >= 4).length;
  app.innerHTML = `<h2>Mode</h2><div class="grid">${Object.entries(MODES).map(([k, m]) => `<button class="mode ${state.mode === k ? 'on' : ''}" data-mode="${k}"><b>${m.label}</b><span>${m.desc}</span></button>`).join('')}</div>
    <h2>Region</h2><div class="card">${scopeChips()}</div>
    <h2>Round length</h2><div>${[10, 20, 'all'].map(n => `<button class="chip ${state.len === n ? 'on' : ''}" data-len="${n}">${n === 'all' ? `All ${pool.length}` : n}</button>`).join('')}</div>
    <p class="muted">${esc(scopeLabel(state.scope))}: ${pool.length} countries · ${mastered} mastered in this mode. Misses come back more often.</p>
    <button class="btn" id="go">Start</button>`;
  app.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.mode = b.dataset.mode; LS.set('mode', state.mode); renderHome(); });
  app.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => { state.scope = b.dataset.scope; LS.set('scope', state.scope); renderHome(); });
  app.querySelectorAll('[data-len]').forEach(b => b.onclick = () => { state.len = b.dataset.len === 'all' ? 'all' : +b.dataset.len; LS.set('len', state.len); renderHome(); });
  $('#go').onclick = startQuiz;
}

// ---------- study ----------
function renderStudy() {
  const pool = scopePool(state.scope).slice().sort((a, b) => a.sub.localeCompare(b.sub) || a.name.localeCompare(b.name));
  app.innerHTML = `<p class="muted">Studying <b>${esc(scopeLabel(state.scope))}</b> (change it on the Quiz tab). Tap a row to add a memory hook.</p>
    <input type="text" id="filt" placeholder="Filter…" style="margin-bottom:10px">
    <div class="card" style="padding:4px 10px"><table id="tbl">${pool.map(c => rowHtml(c).replace('<tr>', `<tr data-id="${c.id}">`)).join('')}</table></div>`;
  $('#filt').oninput = e => { const q = e.target.value.toLowerCase(); app.querySelectorAll('#tbl tr').forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(q)); };
  app.querySelectorAll('#tbl tr').forEach(tr => tr.onclick = () => {
    const c = byId[tr.dataset.id], h = LS.get('hooks', {});
    const v = prompt(`Memory hook for ${c.name} (${c.cap}):`, h[c.id] || '');
    if (v === null) return; if (v.trim()) h[c.id] = v.trim(); else delete h[c.id]; LS.set('hooks', h); renderStudy();
  });
}

// ---------- progress ----------
function renderStats() {
  let h = `<div class="card center"><div style="font-size:2rem;font-weight:800">🔥 ${streak()}</div><div class="muted">day streak</div></div>`;
  for (const [k, m] of Object.entries(MODES)) {
    const seen = C.filter(c => boxOf(k, c.id) > 0).length, mast = C.filter(c => boxOf(k, c.id) >= 4).length;
    h += `<div class="card"><div class="meta"><b style="color:var(--text)">${m.label}</b><span>${mast}/${C.length} mastered · ${seen} seen</span></div><div class="bar"><i style="width:${100 * mast / C.length}%"></i></div></div>`;
  }
  h += `<button class="btn ghost" id="reset">Reset progress</button>`;
  app.innerHTML = h;
  $('#reset').onclick = () => { if (confirm('Reset all progress (memory hooks are kept)?')) { for (const k in SR) delete SR[k]; LS.set('sr', SR); LS.set('streakd', {}); renderStats(); } };
}

// ---------- memory guide ----------
function renderGuide() {
  app.innerHTML = `<div class="guide">
<p>Brute-force flashcards work, but slowly. Memory athletes lean on two old tricks: tie new facts to <b>vivid, weird images</b>, and park those images in <b>places you already know</b>. This guide adapts the memory-palace method from Grace Juan's essay <a href="https://gracejuan.com/posts/memory-palaces.html" style="color:var(--accent)">“I don't care how dumb you think you are, you can memorize 100 digits of pi”</a> to countries, capitals and flags.</p>

<h3>1. The memory palace (method of loci)</h3>
<p>Your brain is very good at remembering <i>places</i> and <i>routes</i>. So:</p>
<ol>
<li><b>Pick a place you know cold</b>: your home, your commute, your gym.</li>
<li><b>Fix a route</b> through it (always clockwise, or one straight path) so the order never changes.</li>
<li><b>Choose stops</b> along the route: front door, couch, fridge, shower…</li>
<li><b>Put one vivid image at each stop</b>, then walk the route in your head to recall them in order.</li>
</ol>
<div class="ex"><b>Geography version:</b> make one palace per sub-region. For Western Africa (16 countries), walk your apartment: Senegal's capital Dakar becomes a <i>DAKAR rally truck</i> crashing through the front door; on the couch, <i>Ghana</i> is a pile of gold coins (it was the Gold Coast) with Accra as a <i>cracker</i> (“A-CRACK-er”) on top… One room = one region, and the route fixes the order.</div>

<h3>2. Make images weird and distinct</h3>
<p>Grace's key point: similar images blur together (an apple and an orange in neighboring spots get mixed up). <b>The stranger and more specific the image, the better it sticks.</b> Hook each fact onto something you already know well instead of storing it bare.</p>
<div class="ex">Not “Bern, Switzerland” but a <b>Swiss cheese wheel on fire</b> (“it's BERN-ing”). Not “Canberra” but a <b>CAN of BERRies</b> riding in a kangaroo's pouch.</div>

<h3>3. Sound-alike link words for capitals</h3>
<p>Turn the capital into a sound-alike phrase, then smash it into a picture of the country:</p>
<div class="ex">
<b>Ouagadougou</b> (Burkina Faso) → “WAGA-DOO-DOO”: a <i>wagging dog</i> doing a doo-doo dance on a <i>burly kin</i> sofa.<br>
<b>Astana</b> (Kazakhstan) → “A STAN-d of bananas”: a whole fruit stand galloping across the steppe on horseback.<br>
<b>Thimphu</b> (Bhutan) → <i>a THIN FOOt</i> in a Bhutanese dragon boot.<br>
<b>Ljubljana</b> (Slovenia) → “LOO-blee-ANNA”: Anna slipping on <i>loo</i> roll.
</div>

<h3>4. Flags: decode the story</h3>
<ul>
<li><b>Group look-alikes</b> and memorize only the <i>difference</i>: Chad vs Romania (Chad's blue is darker), Indonesia vs Monaco (Monaco's is shorter), Ireland vs Côte d'Ivoire (green is at the <i>hoist</i> side for Ireland: “Irish green comes first”).</li>
<li><b>Colour families:</b> pan-African (red-yellow-green), pan-Arab (red-white-black-green), pan-Slavic (white-blue-red), Nordic crosses. Knowing the family narrows it to a region instantly.</li>
<li><b>Symbols carry stories:</b> Lebanon's cedar, Cyprus's island map, Kenya's Maasai shield, Mozambique's AK-47. Ask “why is that there?” and the flag sticks.</li>
</ul>

<h3>5. Maps: shapes and neighbors</h3>
<ul>
<li><b>Shape mnemonics:</b> Italy is a boot, Chile is a chili pepper, Togo is a narrow ribbon, Gambia is a worm inside Senegal.</li>
<li><b>Neighbor chains:</b> learn a sub-region as a walk, e.g. Central America north to south: “<b>G</b>uatemala, <b>B</b>elize, <b>H</b>onduras, <b>E</b>l Salvador, <b>N</b>icaragua, <b>C</b>osta Rica, <b>P</b>anama”. Make a silly sentence from the first letters.</li>
</ul>

<h3>6. For numbers: the Major System</h3>
<p>If you go further (populations, areas, years), Grace's trick for pi applies: give each digit a consonant sound (0=s/z, 1=t/d, 2=n, 3=m, 4=r, 5=l, 6=j/sh/ch, 7=k/g, 8=f/v, 9=p/b), fill in vowels to make words, and place the word-images in a palace. “Mo<b>r</b>e” = 34 is easier to picture than 34.</p>

<h3>How to use this app with it</h3>
<ol>
<li><b>Study tab:</b> pick a sub-region and write a memory hook for each country (tap a row). Your hooks show up after every answer.</li>
<li><b>Quiz</b> that sub-region in <i>Flag → Country</i>, then <i>Country → Capital</i>, then <i>Find on map</i>, then <i>Full chain</i>.</li>
<li>Misses come back more often (spaced repetition). Aim for a little every day and protect the 🔥 streak.</li>
</ol>
<p class="muted" style="font-size:.85rem">Memory-palace method summarized from Grace Juan's essay, linked above. Read it for the full pi walkthrough.</p>
</div>`;
}

// ---------- shell ----------
function render() {
  $('#streak').textContent = streak() ? `🔥 ${streak()}` : '';
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === state.view || (state.view !== 'study' && state.view !== 'guide' && state.view !== 'stats' && b.dataset.view === 'home')));
  $('#backBtn').hidden = !(state.view === 'quiz' || state.view === 'done');
  $('#title').textContent = { home: 'Atlas Drill', quiz: 'Quiz', done: 'Results', study: 'Study', guide: 'Memory guide', stats: 'Progress' }[state.view];
  window.scrollTo(0, 0);
  ({ home: renderHome, quiz: renderQuiz, done: renderDone, study: renderStudy, guide: renderGuide, stats: renderStats })[state.view]();
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { state.view = b.dataset.view; render(); });
$('#backBtn').onclick = () => { state.view = 'home'; render(); };

Promise.all([fetch('countries.json').then(r => r.json()), fetch('world-50m.json').then(r => r.json())]).then(([cs, topo]) => {
  C = cs.filter(c => c.cap || c.id === 'NR'); C.forEach(c => { byId[c.id] = c; if (!c.cap && c.id === 'NR') { c.cap = 'Yaren (de facto)'; c.caps = ['Yaren (de facto)']; } });
  const byNum = {}; C.forEach(c => { if (c.n) byNum[c.n] = c; });
  world = topojson.feature(topo, topo.objects.countries).features;
  world.forEach(f => { const c = byNum[+f.id]; if (c) { f.__c = c; feats[c.id] = f; } });
  C.forEach(c => { c.tiny = (c.area || 0) < 5000; });
  render();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
