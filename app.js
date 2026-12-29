'use strict';
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nieuwId = v => v + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- opslag in deze browser ---------- */
const DB = {
  open() {
    return this.p ??= new Promise((ok, fout) => {
      setTimeout(() => fout(new Error('wacht')), 5000); // nooit blijven wachten op een ander tabblad
      const r = indexedDB.open('familiearchief', 1);
      r.onupgradeneeded = () => ['personen', 'fotos', 'taken'].forEach(n => r.result.createObjectStore(n, { keyPath: 'id' }));
      r.onsuccess = () => ok(r.result); r.onerror = () => fout(r.error);
    });
  },
  async doe(vak, wijze, werk) {
    const db = await this.open();
    return new Promise((ok, fout) => {
      const t = db.transaction(vak, wijze), r = werk(t.objectStore(vak));
      t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => fout(t.error);
    });
  },
  alles(vak) { return this.doe(vak, 'readonly', s => s.getAll()); },
  zet(vak, items) { return this.doe(vak, 'readwrite', s => { [].concat(items).forEach(i => s.put(i)); }); },
  weg(vak, id) { return this.doe(vak, 'readwrite', s => { s.delete(id); }); },
  leeg(vak) { return this.doe(vak, 'readwrite', s => { s.clear(); }); }
};

/* ---------- toestand ---------- */
let eigen = new Map(), P = new Map(), fotos = [], taken = [];
// Een zip kan zeggen vanuit wie de stamboom wordt bekeken.
let begin = STAMBOOM.start; try { begin = localStorage.begin || begin; } catch {}
let midden = begin, metOnbewezen = true;

async function laad() {
  try {
    [eigen, fotos, taken] = await Promise.all([DB.alles('personen'), DB.alles('fotos'), DB.alles('taken')]);
    eigen = new Map(eigen.map(p => [p.id, p]));
  } catch (x) { eigen = new Map(); fotos = []; taken = []; meld(x?.message === 'wacht' ? 'Je eigen gegevens zijn nu niet bereikbaar, maar ze zijn niet weg. Sluit andere tabbladen met deze site en ververs de pagina.' : 'Deze browser staat opslaan niet toe. Je kunt kijken, maar toevoegingen blijven niet bewaard.'); }
  zetVerhalen();
  fotos = [...(STAMBOOM.fotos || []), ...fotos]; // openbare afbeeldingen horen bij de site en gaan niet mee in de zip
  voegSamen();
}
const eigenFotos = () => fotos.filter(f => !f.url);
function voegSamen() {
  P = new Map(STAMBOOM.personen.map(p => [p.id, p]));
  for (const p of eigen.values()) {
    const o = P.get(p.id);
    // Een ongewijzigde kopie uit een oudere zip mag nieuwere openbare gegevens niet verbergen.
    if (o && !p.weg && !p.gewijzigd) { P.set(p.id, o.afgeschermd ? { ...p, vader: p.vader || o.vader, moeder: p.moeder || o.moeder } : o); continue; }
    p.weg ? P.delete(p.id) : P.set(p.id, p);
  }
  if (!P.has(begin)) begin = STAMBOOM.start;
  if (!P.has(midden)) midden = begin;
}

const naam = p => p.schakel || p.afgeschermd ? p.schakel || 'Afgeschermd' : [p.voornamen, p.achternaam].filter(Boolean).join(' ') || 'Naam onbekend';
const jaar = d => (String(d ?? '').match(/\d{4}/) || [''])[0];
// Leeftijdsteller: hoe oud iemand is, of zou zijn geweest
const ontleed = d => {
  const t = String(d ?? '').trim(); if (!t || !/\d{4}/.test(t)) return null;
  const M = ['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
  let m = t.match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (m) return { j: +m[3], m: +m[2], d: +m[1], precies: !/ca|voor|na|\?/i.test(t) };
  m = t.match(new RegExp('(' + M.join('|') + ')\\s+(\\d{4})', 'i'));
  if (m) return { j: +m[2], m: M.indexOf(m[1].toLowerCase()) + 1, d: 1, precies: false };
  return { j: +t.match(/\d{4}/)[0], m: 7, d: 1, precies: false };
};
const verschil = (a, b) => {
  let j = b.j - a.j, mn = b.m - a.m, dg = b.d - a.d;
  if (dg < 0) { mn--; dg += new Date(b.j, b.m - 1, 0).getDate(); }
  if (mn < 0) { j--; mn += 12; }
  return { j, mn, dg };
};
const nuStip = () => { const n = new Date(); return { j: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; };
function leeftijd(p) {
  const g = ontleed(p.geb); if (!g) return '';
  const nu = nuStip(), zou = verschil(g, nu);
  if (zou.j < 0 || zou.j > 400) return '';
  const o = ontleed(p.ovl), dood = !!p.ovl, oud = zou.j > 110;
  const jm = x => `${x.j} jaar` + (x.mn ? ` en ${x.mn} ${x.mn === 1 ? 'maand' : 'maanden'}` : '');
  const net = x => g.precies ? jm(x) : `ongeveer ${x.j} jaar`;
  if (!dood && !oud) return `<b>${net(zou)}</b> oud`;
  let t = `zou nu <b>${net(zou)}</b> zijn`;
  if (o) { const w = verschil(g, o); if (w.j >= 0 && w.j < 125) t += `, werd ${g.precies && o.precies ? jm(w) : `ongeveer ${w.j} jaar`}`; }
  else if (!dood) t += ', maar het overlijden is nog niet bekend';
  return t;
}
const jaren = p => { const g = jaar(p.geb), o = jaar(p.ovl); return g || o ? `${g ? (/voor/.test(p.geb) ? 'voor ' : /ca|ged/.test(p.geb) ? 'ca. ' : '') : ''}${g || '?'}${o ? '–' + o : ''}` : ''; };
// Een onzekere persoon telt pas als bewezen zodra er een akte bij staat.
// koppeling: de akten kloppen, maar de stap van die persoon naar zijn ouders is nog niet bewezen.
const losseLijn = p => !!(p.koppeling && P.get(p.koppeling)?.ouderTwijfel);
const onzeker = p => losseLijn(p) || !!p.onzeker && !(p.bronnen || []).some(b => b.soort === 'akte');
const merk = p => bewezen(p) ? '' : `<span class="zonderakte">${onzeker(p) ? 'onzeker' : 'geen akte'}</span>`;
const bewezen = p => !onzeker(p) && (p.afgeschermd || !(p.bronnen || []).length || p.bronnen.some(b => b.soort === 'akte' || b.soort === 'familie'));
// Zonder het vinkje stopt elke lijn bij de laatste persoon met een akte of eigen opgave.
const ouder = (p, w) => { const o = p && P.get(p[w]); return o && (metOnbewezen || bewezen(o)) ? o : null; };
const verborgen = (p, w) => { const o = p && P.get(p[w]); return !!o && !bewezen(o) && !metOnbewezen; };
const kinderen = p => [...P.values()].filter(k => k.vader === p.id || k.moeder === p.id).sort((a, b) => sorteer(a.geb).localeCompare(sorteer(b.geb)));
const sorteer = d => { const m = String(d ?? '').match(/(\d{1,2})-(\d{1,2})-(\d{4})/); return m ? m[3] + m[2].padStart(2, 0) + m[1].padStart(2, 0) : jaar(d) || '9'; };
function partners(p) {
  const uit = new Map();
  for (const h of p.huwelijken || []) if (P.has(h.partner)) uit.set(h.partner, h);
  for (const q of P.values()) for (const h of q.huwelijken || []) if (h.partner === p.id && !uit.has(q.id)) uit.set(q.id, h);
  return uit;
}

function meld(t) { const m = $('#melding'); m.textContent = t; m.hidden = !t; }

/* ---------- waaier ---------- */
const STRALEN = [0, 118, 222, 336, 462, 600, 742, 890], TINT = ['#f6b873', '#e59aa8', '#b3a6e6', '#8fcdc1'];
const punt = (r, a) => `${(r * Math.cos(a)).toFixed(1)} ${(-r * Math.sin(a)).toFixed(1)}`;
function ring(r1, r2, a1, a2) { // a1 > a2, van links naar rechts
  const boog = a1 - a2 > Math.PI ? 1 : 0;
  return r1 ? `M${punt(r1, a1)}A${r1} ${r1} 0 ${boog} 1 ${punt(r1, a2)}L${punt(r2, a2)}A${r2} ${r2} 0 ${boog} 0 ${punt(r2, a1)}Z`
    : `M${punt(r2, a1)}A${r2} ${r2} 0 0 1 ${punt(r2, a2)}Z`;
}
function regels(t, max) {
  const uit = ['']; for (const w of t.split(' ')) { const l = uit.length - 1; if (uit[l] && (uit[l] + ' ' + w).length > max) uit.push(w); else uit[l] += (uit[l] ? ' ' : '') + w; }
  return uit;
}
// Lange rijen voornamen passen niet in een smal vak: daarna volgen voorletters.
function kort(p, max) {
  const v = (p.voornamen || '').split(' ').filter(Boolean), a = p.achternaam || '';
  if (naam(p).length <= max || v.length < 2) return naam(p);
  return [v[0], ...v.slice(1).map(x => x[0] + '.'), a].join(' ');
}
function tekenWaaier() {
  const s = $('#waaier'), W = STRALEN[7]; let h = '';
  s.setAttribute('viewBox', `${-W - 8} ${-W - 8} ${2 * W + 16} ${W + 16}`);
  const vakken = [[P.get(midden)]];
  for (let g = 1; g < 7; g++) vakken[g] = vakken[g - 1].flatMap(p => [ouder(p, 'vader'), ouder(p, 'moeder')]);
  vakken.forEach((rij, g) => rij.forEach((p, i) => {
    const stap = Math.PI / rij.length, a1 = Math.PI - i * stap, a2 = a1 - stap, m = (a1 + a2) / 2;
    const r1 = STRALEN[g], r2 = STRALEN[g + 1], kind = g ? vakken[g - 1][i >> 1] : null, w = i % 2 ? 'moeder' : 'vader';
    const d = ring(r1, r2, a1, a2), kleur = g > 1 ? TINT[Math.floor(i / (rij.length / 4))] : g ? '#d9d4ea' : '';
    if (!p && !kind) { h += `<g class="niks"><path d="${d}"/></g>`; return; }
    const radiaal = g >= 4, graden = 90 - m * 180 / Math.PI, r = g ? (r1 + r2) / 2 : 52;
    let draai = graden; if (radiaal) draai = graden + (m > Math.PI / 2 ? 90 : -90);
    const plek = `translate(${punt(r, m)}) rotate(${draai.toFixed(1)})`;
    const maat = g === 6 ? 15 : g === 5 ? 16 : g === 4 ? 14 : 17;
    let rg, klas = 'vak', label;
    if (p) {
      const max = g === 0 ? 17 : g === 1 ? 24 : g === 2 ? 20 : g === 3 ? 17 : g === 6 ? 24 : 19;
      rg = regels(kort(p, g === 6 ? 19 : g === 5 ? 34 : 46), max).slice(0, g === 6 ? 1 : g === 5 ? 2 : 3).map(t => ['naam', t]);
      if (jaren(p)) rg.push(['', jaren(p)]);
      klas += g ? '' : ' midden'; if (!bewezen(p)) klas += ' zonder'; label = `${naam(p)} ${jaren(p)}${verhalenVan(p.id).length ? ', heeft een verhaal' : ''}`;
    } else { rg = [['', verborgen(kind, w) ? 'Geen akte' : kind.afgeschermd ? '' : `+ ${w}`]]; klas += ' leeg'; label = `${w} van ${naam(kind)} ontbreekt`; }
    const lh = maat * 1.08, y0 = -(rg.length - 1) * lh / 2 + maat * .33;
    h += `<g class="${klas}" tabindex="0" role="button" aria-label="${esc(label)}" data-${p ? `id="${esc(p.id)}"` : `kind="${esc(kind.id)}" data-w="${w}"`}><path d="${d}"${p && kleur ? ` fill="${kleur}"` : ''}/>`
      + `<text transform="${plek}" font-size="${maat}">${rg.map(([k, t], n) => `<tspan class="${k}" x="0" y="${(y0 + n * lh).toFixed(1)}">${esc(t)}</tspan>`).join('')}</text>`
      + (p && g === 6 && (ouder(p, 'vader') || ouder(p, 'moeder')) ? `<circle class="meer" cx="${punt(r2 - 1, m).split(' ')[0]}" cy="${punt(r2 - 1, m).split(' ')[1]}" r="4.5"/>` : '')
      + (p && verhalenVan(p.id).length ? (([x, y]) => `<circle class="verhaalstip" cx="${x}" cy="${y}" r="${g > 4 ? 5 : 7}"/>`)(punt(g ? r1 + (g > 4 ? 8 : 11) : 100, g ? m : Math.PI / 2).split(' ')) : '') + '</g>';
  }));
  s.innerHTML = h;
  const v = ['vader', 'moeder'], leg = vakken[2].map((p, i) => p ? `<li><i style="background:${TINT[i]}"></i>${esc(p.achternaam || naam(p))}</li>` : '').join('');
  $('#legenda').innerHTML = leg + '<li>Leeg vak: voorouder nog niet gevonden. Klik om toe te voegen.</li><li>Zwarte stip: deze lijn gaat verder terug. Klik en kies "Zet in het midden".</li><li><i class="vstip"></i>Oranje stip: over deze persoon is een verhaal. Klik op de persoon en kies het verhaal.</li>'
    + (metOnbewezen ? '<li>Lichte kleur met stippellijn: zonder akte of onzeker.</li>' : '');
}
function kiesVak(e) {
  const g = e.target.closest('.vak'); if (!g) return;
  if (g.dataset.id) return toonPersoon(g.dataset.id);
  const kind = P.get(g.dataset.kind), w = g.dataset.w;
  if (verborgen(kind, w)) return toonPersoon(kind[w]);
  if (kind.afgeschermd) return paneel(`<h2>Afgeschermd</h2><p>Deze persoon leeft mogelijk nog en staat daarom niet in de openbare versie. Open het privébestand onder Archief om de namen op dit apparaat te zien.</p>`);
  bewerkPersoon(null, { kind: kind.id, w });
}
$('#waaier').addEventListener('click', kiesVak);
$('#waaier').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); kiesVak(e); } });

/* ---------- lijnen voorbij de waaier ---------- */
function tekenLijnen() {
  const kant = kanten(), uit = [], gezien = new Set();
  const start = P.get(midden), rij = [[start, 0]];
  for (let n = 0; n < rij.length && n < 4000; n++) {
    const [kop, g0] = rij[n]; const lijn = []; let p = kop;
    while (p && !gezien.has(p.id)) { gezien.add(p.id); lijn.push(p); const m = ouder(p, 'moeder'); if (m) rij.push([m, g0 + lijn.length]); p = ouder(p, 'vader'); }
    const naamgever = lijn.find(x => !x.afgeschermd && x.achternaam), eind = lijn[lijn.length - 1];
    if (naamgever && lijn.length > 1 && g0 + lijn.length > 6) uit.push({ lijn, g0, kop: naamgever.achternaam, eind, kant: [...(kant.get(lijn[lijn.length - 1].id) || ['v'])][0] });
  }
  uit.sort((a, b) => (b.g0 + b.lijn.length) - (a.g0 + a.lijn.length));
  const blok = l => `<details><summary><b>${esc(l.kop)}</b> <span>tot ${esc(l.eind.schakel ? 'een onbekende schakel' : naam(l.eind))}${jaren(l.eind) ? `, ${jaren(l.eind)}` : ''}</span> ${merk(l.eind)}</summary><ol>${l.lijn.map(p => `<li><button class="link" data-id="${esc(p.id)}">${esc(naam(p))}</button> <span class="stil">${esc(regelOver(p))}</span> ${merk(p)}</li>`).join('')}</ol></details>`;
  const deel = (k, t) => { const r = uit.filter(l => l.kant === k); return r.length ? `<div><h3>${t}</h3>${r.map(blok).join('')}</div>` : ''; };
  $('#lijnen').innerHTML = uit.length ? `<h2>Hoe ver gaat elke lijn terug?</h2><p>Dit zijn de families die verder gaan dan de waaier. Open een naam om de lijn van kind naar vader te zien.</p><div class="lijnen">${deel('v', 'Kant van vader')}${deel('m', 'Kant van moeder')}</div>` : '';
}
$('#lijnen').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) toonPersoon(b.dataset.id); });

/* ---------- families: nakomelingen ---------- */
let stamouder = 'k8'; try { stamouder = localStorage.stam || stamouder; } catch {}
function tekenFamilies() {
  const keus = [['k8', 'Zuijdervliet en Lips'], ['k4', 'Zuijdervliet en Van den Bulk'], ['k12', 'Van Zeeland en Vogel'], ['k14', 'Ivens en Müller'], ['k30', 'Müller en Althaus']].filter(([i]) => P.has(i));
  let aantal = 0, dicht = 0;
  const tak = (p, pad) => {
    const ps = [...partners(p)].map(([q]) => P.get(q)), ks = pad.includes(p.id) ? [] : kinderen(p); aantal++; if (p.afgeschermd) dicht++;
    const wie = q => q.afgeschermd ? '<span class="stil">Afgeschermd</span>' : `<button class="link" data-id="${esc(q.id)}">${esc(naam(q))}</button>${q.roepnaam ? ` (${esc(q.roepnaam)})` : ''}${jaren(q) ? ` <span class="stil">${jaren(q)}</span>` : ''}`;
    return `<li>${wie(p)}${ps.length ? `<br><span class="stil">met</span> ${ps.map(wie).join(' <span class="stil">en</span> ')}` : ''}${ks.length ? `<ul>${ks.map(k => tak(k, [...pad, p.id])).join('')}</ul>` : ''}</li>`;
  };
  const boom = P.has(stamouder) ? `<ul class="takken">${tak(P.get(stamouder), [])}</ul>` : '';
  $('#tab-families').innerHTML = `<h2>Families</h2><p>Kies een echtpaar en zie al hun kinderen, kleinkinderen en verder.</p><div class="rij">${keus.map(([i, t]) => `<button data-stam="${i}" aria-pressed="${i === stamouder}">${t}</button>`).join('')}</div>
    <p class="stil">${aantal} ${aantal === 1 ? 'persoon' : 'personen'}, zonder de partners.</p>${dicht || !eigen.size ? '<p class="tip">Hier ontbreken mensen. Levende familie en een deel van de broers en zussen staan alleen in de privé-zip. Open die onder Archief.</p>' : ''}${boom}`;
}
$('#tab-families').addEventListener('click', e => { const s = e.target.closest('[data-stam]'), b = e.target.closest('[data-id]'); if (s) { stamouder = s.dataset.stam; tekenFamilies(); } else if (b) toonPersoon(b.dataset.id); });

/* ---------- kwartierstaat ---------- */
const GEN = ['Kwartierdrager', 'Ouders', 'Grootouders', 'Overgrootouders', 'Betovergrootouders', 'Oudouders', 'Oudgrootouders', 'Oudovergrootouders', 'Oudbetovergrootouders', 'Stamouders', 'Stamgrootouders', 'Stamovergrootouders'];
function kwartieren() {
  const uit = []; let rij = [[1, P.get(midden)]];
  while (rij.length && uit.length < 40) {
    uit.push(rij);
    // Voorbij een ontbrekende schakel is het aantal generaties onbekend, dus ook het nummer.
    rij = rij.flatMap(([n, p]) => { const m = p.schakel ? null : n; return [[m && m * 2, ouder(p, 'vader')], [m && m * 2 + 1, ouder(p, 'moeder')]]; }).filter(x => x[1]);
  }
  return uit;
}
function regelOver(p) {
  const d = [];
  if (p.geb || p.gebplaats) d.push('geb. ' + [p.geb, p.gebplaats].filter(Boolean).join(', '));
  if (p.ovl || p.ovlplaats) d.push('overl. ' + [p.ovl, p.ovlplaats].filter(Boolean).join(', '));
  if (p.beroep) d.push(p.beroep[0].toLowerCase() + p.beroep.slice(1));
  return d.join('; ');
}
function tekenLijst() {
  $('#tab-lijst').innerHTML = '<p>De vader heeft altijd het dubbele nummer van zijn kind, de moeder dat plus één.</p>' + kwartieren().map((rij, g) =>
    `<div class="generatie"><h3>${rij[0][0] ? GEN[g] || `Generatie ${g + 1}` : 'Verder terug, generatie onbekend'}</h3>${g && g < 9 ? `<p class="stil">${rij.length} van ${2 ** g} bekend</p>` : ''}<ol>${rij.map(([n, p]) =>
      `<li><button data-id="${esc(p.id)}"><span class="nr">${n || '?'}</span><span><b>${esc(naam(p))}</b> ${merk(p)}<br><span class="stil">${esc(regelOver(p))}</span></span></button></li>`).join('')}</ol></div>`).join('');
}

/* ---------- detailpaneel ---------- */
const dlg = $('#paneel');
let tijdelijk = [];
const fotoUrl = (f, maat) => { if (f.url) return f.url; const b = f[maat]; const u = URL.createObjectURL(b); tijdelijk.push(u); return u; };
function paneel(html) { dlg.innerHTML = `<button class="sluit" data-sluit>Sluiten</button>${html}`; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
dlg.addEventListener('close', () => { tijdelijk.forEach(URL.revokeObjectURL); tijdelijk = []; });
dlg.addEventListener('click', e => {
  const a = e.target.closest('a[data-sluit]'); if (a && a.getAttribute('href') === location.hash) tab(location.hash.slice(1)); // zelfde adres geeft geen hashchange
  if (e.target === dlg || e.target.closest('[data-sluit]')) return dlg.close();
  const b = e.target.closest('[data-doe]'); if (!b) return;
  const { doe, id } = b.dataset;
  if (doe === 'persoon') toonPersoon(id);
  if (doe === 'foto') toonFoto(id);
  if (doe === 'midden') { midden = id; dlg.close(); teken(); scrollTo(0, 0); }
  if (doe === 'bewerk') bewerkPersoon(id);
  if (doe === 'tijd') { const p = P.get(id); tijdreis(p.gebplaats.replace(/\s*\(.*?\)/g, ''), PL[plaatsSleutel(p.gebplaats)], Math.max(1850, +jaar(p.geb))); }
  if (doe === 'ouder') bewerkPersoon(null, { kind: id, w: b.dataset.w });
  if (doe === 'kindvan') bewerkPersoon(null, { ouder: id });
  if (doe === 'wispersoon') wisPersoon(id);
  if (doe === 'wisfoto') wisFoto(id);
  if (doe === 'download') { const f = fotos.find(x => x.id === id); bewaarBestand(f.blob, f.bestand); }
});
const plink = p => `<button class="link" data-doe="persoon" data-id="${esc(p.id)}">${esc(naam(p))}</button>${jaren(p) ? ` <span class="stil">${jaren(p)}</span>` : ''} ${merk(p)}`;
const SOORT = { akte: 'Akte', familie: 'Familie', stamboom: 'Online stamboom', naslag: 'Naslagwerk' };
const veiligeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';

function toonPersoon(id) {
  const p = P.get(id); if (!p) return;
  if (p.afgeschermd) return paneel(`<h2>Afgeschermd</h2><p>Deze persoon leeft mogelijk nog en staat daarom niet in de openbare versie. Open het privébestand onder Archief om de namen op dit apparaat te zien.</p><div class="rij"><button data-doe="midden" data-id="${esc(id)}">Zet in het midden</button></div>`);
  const va = P.get(p.vader), mo = P.get(p.moeder), rij = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
  const zelf = fotos.filter(f => (f.personen || []).includes(id));
  const broers = [...P.values()].filter(q => q.id !== id && ((p.vader && q.vader === p.vader) || (p.moeder && q.moeder === p.moeder)));
  const lijst = l => l.map(q => `<li>${plink(q)}</li>`).join('');
  paneel(`<h2>${esc(naam(p))}</h2>
    ${bewezen(p) ? '' : `<p class="zonderakte">${losseLijn(p) ? `Nog niet bevestigd. ${(p.bronnen || []).some(b => b.soort === 'akte') ? 'De akten van deze persoon zijn echt, maar' : 'De gegevens komen uit een online stamboom, en'} het is nog niet bewezen dat ${esc(naam(P.get(p.koppeling)))} van deze familie afstamt.` : onzeker(p) ? 'Onzeker. Het is niet bewezen dat deze persoon bij jullie voorouders hoort. Dit moet verder worden uitgezocht.' : 'Van deze persoon hebben we zelf nog geen akte gezien. Alles hieronder komt uit een online stamboom.'}</p>`}
    <dl>${rij('Roepnaam', esc(p.roepnaam))}${rij('Geboren', esc([p.geb, p.gebplaats].filter(Boolean).join(', ')))}${rij('Overleden', esc([p.ovl, p.ovlplaats].filter(Boolean).join(', ')))}${rij('Beroep', esc(p.beroep))}${rij('Leeftijd', leeftijd(p))}
    ${rij('Vader', va && plink(va))}${rij('Moeder', mo && plink(mo))}
    ${[...partners(p)].map(([q, h]) => rij('Partner', plink(P.get(q)) + (h.datum || h.plaats ? `<br><span class="stil">Getrouwd ${esc([h.datum, h.plaats].filter(Boolean).join(', '))}</span>` : ''))).join('')}</dl>
    ${p.notitie ? `<p>${esc(p.notitie).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="rij">${id !== midden ? `<button class="hoofd" data-doe="midden" data-id="${esc(id)}">Zet in het midden</button>` : ''}${P.get(begin) && !P.get(begin).afgeschermd && id !== begin ? `<a class="knop" href="#band:${esc(begin)}:${esc(id)}" data-sluit>Hoe is dit familie van mij?</a>` : ''}${brieven().some(b => b.van === id) ? `<a class="knop" href="#brieven" data-sluit>Lees de brieven</a>` : ''}${(() => { const k = plaatsSleutel(p.gebplaats); return k && inNL(PL[k]) && jaar(p.geb) ? `<button data-doe="tijd" data-id="${esc(id)}">Tijdreis naar ${esc(p.gebplaats.replace(/\s*\(.*?\)/g, ''))}, ${esc(jaar(p.geb))}</button>` : ''; })()}<button data-doe="bewerk" data-id="${esc(id)}">Bewerken</button>
      ${va ? '' : `<button data-doe="ouder" data-w="vader" data-id="${esc(id)}">Vader toevoegen</button>`}${mo ? '' : `<button data-doe="ouder" data-w="moeder" data-id="${esc(id)}">Moeder toevoegen</button>`}<button data-doe="kindvan" data-id="${esc(id)}">Kind toevoegen</button></div>
    ${kinderen(p).length ? `<h3>Kinderen</h3><ul>${lijst(kinderen(p))}</ul>` : ''}
    ${broers.length ? `<h3>Broers en zussen</h3><ul>${lijst(broers)}</ul>` : ''}
    ${verhalenVan(id).length ? `<h3>Verhalen</h3><ul>${verhalenVan(id).map(v => { const t = (v.tijdlijn || []).find(x => (x.personen || []).includes(id)); return `<li><a href="#verhaal-${esc(v.id)}" data-sluit>${esc(v.titel)}</a>${t ? ` <span class="stil">of</span> <a href="#verhaal-${esc(v.id)}:${esc(t.id)}" data-sluit>op de tijdlijn: ${esc(t.datum)}</a>` : ''}</li>`; }).join('')}</ul>` : ''}
    ${zelf.length ? `<h3>Foto's</h3><div class="mini">${zelf.map(f => `<button data-doe="foto" data-id="${esc(f.id)}"><img src="${fotoUrl(f, 'klein')}" alt="${esc(f.titel || f.bestand)}"></button>`).join('')}</div>` : ''}
    ${(p.route || []).length || (p.vaart || []).length ? `<h3>${p.geslacht === 'v' ? 'Haar' : 'Zijn'} reis</h3><p class="stil">De stippellijn volgt de route zoals die uit de akten en de verhalen bekend is. Het is geen precieze reisweg: de lijn loopt recht van stip naar stip.</p><div id="persroute" class="routekaart"><p class="stil">De kaart wordt geladen...</p></div><ol class="routelijst">${(p.route || []).map(x => `<li><b>${esc(x.plaats)}</b>${x.jaar ? ` <span class="stil">${esc(x.jaar)}</span>` : ''}${x.bijbenadering ? ' <span class="stil">(plek bij benadering)</span>' : ''}${x.wat ? `<br>${esc(x.wat)}` : ''}</li>`).join('')}</ol>${(p.vaart || []).map(v => `<p class="vaartuitleg"><b>${esc(v.naam)}</b>${v.uitleg ? `<br>${esc(v.uitleg)}` : ''}</p>`).join('')}` : ''}
    ${(p.bronnen || []).length ? `<h3>Bronnen</h3><ul>${p.bronnen.map(b => `<li><b>${SOORT[b.soort] || 'Bron'}:</b> ${veiligeUrl(b.url) ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.tekst)}</a>` : esc(b.tekst)}</li>`).join('')}</ul>` : '<p class="stil">Nog geen bron vermeld.</p>'}`);
  if ((p.route || []).length || (p.vaart || []).length) tekenRoute(p.route || [], p.vaart || []);
}

/* ---------- reisroute van een persoon ---------- */
async function tekenRoute(route, vaart = []) {
  const el = $('#persroute'); if (!el) return;
  try { await laadLeaflet(); } catch { el.innerHTML = '<p class="stil">De kaart kon niet worden geladen. Is er internet? De plaatsen staan hieronder.</p>'; return; }
  if (!$('#persroute')) return;
  el.innerHTML = '';
  const m = L.map(el, { scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
  const punten = route.map(x => x.ll), alles = [...punten];
  vaart.forEach(v => {
    alles.push(...v.punten);
    L.polyline(v.punten, { color: '#1d6f8b', weight: 3, dashArray: '2 7', opacity: .9 }).addTo(m).bindPopup(`<b class="kplek">${esc(v.naam)}</b>${v.uitleg ? `<p>${esc(v.uitleg)}</p>` : ''}`);
    (v.halt || []).forEach(x => L.circleMarker(x.ll, { radius: 6, color: '#1d6f8b', weight: 2.5, fillColor: '#fff', fillOpacity: 1 }).addTo(m)
      .bindPopup(`<b class="kplek">${esc(x.plaats)}</b>${x.wat ? `<p>${esc(x.wat)}</p>` : ''}`));
  });
  if (punten.length > 1) L.polyline(punten, { color: '#6a58b5', weight: 3, dashArray: '5 9', opacity: .95 }).addTo(m);
  route.forEach((x, i) => {
    L.circleMarker(x.ll, { radius: 11, color: '#6a58b5', weight: 2.5, fillColor: x.bijbenadering ? '#efeaff' : '#fff', fillOpacity: 1, dashArray: x.bijbenadering ? '3 3' : null }).addTo(m)
      .bindTooltip(String(i + 1), { permanent: true, direction: 'center', className: 'routenr' })
      .bindPopup(`<b class="kplek">${esc(x.plaats)}</b>${x.jaar ? `<br><span class="stil">${esc(x.jaar)}</span>` : ''}${x.wat ? `<p>${esc(x.wat)}</p>` : ''}`);
  });
  m.fitBounds(L.latLngBounds(alles).pad(.18));
  setTimeout(() => m.invalidateSize(), 80);
}

/* ---------- persoon bewerken ---------- */
const keuzes = (gekozen, zonder) => '<option value="">Onbekend</option>' + [...P.values()].filter(p => !p.afgeschermd && p.id !== zonder).sort((a, b) => naam(a).localeCompare(naam(b), 'nl')).map(p => `<option value="${esc(p.id)}"${p.id === gekozen ? ' selected' : ''}>${esc(naam(p))}${jaren(p) ? ` (${jaren(p)})` : ''}</option>`).join('');
function bewerkPersoon(id, nieuw) {
  const p = id ? P.get(id) : { geslacht: nieuw.w === 'moeder' ? 'v' : 'm', achternaam: nieuw.w === 'vader' ? P.get(nieuw.kind).achternaam : '', bronnen: [] };
  if (nieuw?.ouder) { const o = P.get(nieuw.ouder), q = [...partners(o).keys()]; p[o.geslacht === 'v' ? 'moeder' : 'vader'] = o.id; if (q.length === 1) p[o.geslacht === 'v' ? 'vader' : 'moeder'] = q[0]; p.achternaam = P.get(p.vader)?.achternaam || ''; }
  const titel = id ? naam(p) : nieuw.w ? `${nieuw.w === 'vader' ? 'Vader' : 'Moeder'} van ${naam(P.get(nieuw.kind))}` : `Kind van ${naam(P.get(nieuw.ouder))}`;
  const v = (n, l, x = '') => `<label ${x}>${l}<input name="${n}" value="${esc(p[n])}"></label>`;
  paneel(`<h2>${esc(titel)}</h2><form class="veld">
    ${v('voornamen', 'Voornamen')}${v('achternaam', 'Achternaam')}${v('roepnaam', 'Roepnaam')}
    <label>Geslacht<select name="geslacht"><option value="m">Man</option><option value="v"${p.geslacht === 'v' ? ' selected' : ''}>Vrouw</option><option value="o"${p.geslacht === 'o' ? ' selected' : ''}>Onbekend</option></select></label>
    ${v('geb', 'Geboren (dd-mm-jjjj of ca. 1900)')}${v('gebplaats', 'Geboorteplaats')}${v('ovl', 'Overleden')}${v('ovlplaats', 'Plaats van overlijden')}${v('beroep', 'Beroep', 'class="breed"')}
    <label>Vader<select name="vader">${keuzes(p.vader, id)}</select></label><label>Moeder<select name="moeder">${keuzes(p.moeder, id)}</select></label>
    <label class="breed">Notitie<textarea name="notitie" rows="4">${esc(p.notitie)}</textarea></label>
    <label>Bron erbij: soort<select name="bsoort"><option value="akte">Akte</option><option value="familie">Familie</option><option value="stamboom">Online stamboom</option></select></label>
    <label>Bron erbij: omschrijving<input name="btekst" placeholder="Bijvoorbeeld: geboorteakte 460"></label>
    <label class="breed">Bron erbij: webadres<input name="burl" type="url" placeholder="https://"></label>
    <div class="rij breed"><button class="hoofd">Opslaan</button><button type="button" data-sluit>Annuleren</button>${id && id !== STAMBOOM.start ? `<button type="button" class="weg" data-doe="wispersoon" data-id="${esc(id)}">Persoon verwijderen</button>` : ''}</div></form>`);
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target)), q = { ...p, gewijzigd: true, id: id || nieuwId('p'), bronnen: [...(p.bronnen || [])] };
    for (const k of ['voornamen', 'achternaam', 'roepnaam', 'geslacht', 'geb', 'gebplaats', 'ovl', 'ovlplaats', 'beroep', 'vader', 'moeder', 'notitie']) { const w = d[k].trim(); if (w) q[k] = w; else delete q[k]; }
    if (d.btekst.trim() || d.burl.trim()) q.bronnen.push({ soort: d.bsoort, tekst: d.btekst.trim() || d.burl.trim(), url: d.burl.trim() });
    if (maaktKring(q)) return alert('Dit kan niet: iemand zou dan een voorouder van zichzelf zijn.');
    const op = [q]; if (nieuw?.kind) op.push({ ...P.get(nieuw.kind), [nieuw.w]: q.id });
    if (await bewaar('personen', op)) { op.forEach(x => eigen.set(x.id, x)); voegSamen(); teken(); toonPersoon(q.id); }
  };
}
function maaktKring(q) {
  const langs = [q.vader, q.moeder], gezien = new Set();
  while (langs.length) { const i = langs.pop(); if (!i || gezien.has(i)) continue; if (i === q.id) return true; gezien.add(i); const p = P.get(i); if (p) langs.push(p.vader, p.moeder); }
  return false;
}
async function bewaar(vak, items) {
  try { await DB.zet(vak, items); navigator.storage?.persist?.(); return true; }
  catch (e) { alert(e?.name === 'QuotaExceededError' ? 'De opslag van deze browser is vol. Sla het archief op als zip en maak ruimte.' : 'Opslaan is niet gelukt. Privévenster? Probeer het in een gewoon venster.'); return false; }
}
async function wisPersoon(id) {
  if (!confirm(`${naam(P.get(id))} verwijderen? Kinderen en foto's blijven staan.`)) return;
  const op = [{ id, weg: true }];
  for (const k of P.values()) if (k.vader === id || k.moeder === id) { const q = { ...k }; if (q.vader === id) delete q.vader; if (q.moeder === id) delete q.moeder; op.push(q); }
  if (await bewaar('personen', op)) { op.forEach(x => eigen.set(x.id, x)); voegSamen(); dlg.close(); teken(); }
}

/* ---------- foto's ---------- */
async function verklein(blob) {
  const b = await createImageBitmap(blob), s = Math.min(1, 640 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.max(1, b.width * s); c.height = Math.max(1, b.height * s);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .82));
}
async function voegFotos(lijst) {
  const mis = [], bij = [];
  for (const f of lijst) {
    if (fotos.some(x => x.bestand === f.name && x.blob?.size === f.size)) { mis.push(`${f.name} (staat er al)`); continue; }
    try { const n = { id: nieuwId('f'), bestand: f.name, blob: new Blob([await f.arrayBuffer()], { type: f.type }), klein: await verklein(f), titel: '', jaar: '', plaats: '', personen: [], bron: '', achterop: '' };
      if (!await bewaar('fotos', n)) break; fotos.push(n); bij.push(n); } catch { mis.push(`${f.name} (deze browser kan dit formaat niet lezen)`); }
  }
  tekenFotos(); stand(); meld(mis.length ? `Niet toegevoegd: ${mis.join(', ')}` : '');
  if (bij.length === 1) toonFoto(bij[0].id);
}
let albumUrls = [];
// Verdeelt iedereen over de kant van vader (v) en de kant van moeder (m), gezien vanaf het startpunt van de boom.
function kanten() {
  const uit = new Map(), start = P.get(begin), zet = (id, k) => { const o = uit.get(id) || new Set(), n = o.size; [...k].forEach(x => o.add(x)); uit.set(id, o); return o.size > n; };
  const omhoog = (id, k) => { while (id && P.has(id) && !uit.get(id)?.has(k)) { zet(id, k); omhoog(P.get(id).moeder, k); id = P.get(id).vader; } };
  omhoog(start?.vader, 'v'); omhoog(start?.moeder, 'm');
  const voor = new Set(uit.keys());
  for (let bezig = true; bezig;) { // broers, zussen en nakomelingen volgen hun ouders, hun partners volgen hen
    bezig = false;
    for (const p of P.values()) if (!voor.has(p.id)) for (const o of [p.vader, p.moeder]) if (uit.has(o) && zet(p.id, uit.get(o))) bezig = true;
    for (const p of P.values()) for (const h of p.huwelijken || []) for (const [a, b] of [[p.id, h.partner], [h.partner, p.id]]) if (uit.has(a) && !voor.has(b) && P.has(b) && zet(b, uit.get(a))) bezig = true;
  }
  return uit;
}
function kantnaam(k) {
  if (begin === STAMBOOM.start) return k === 'v' ? 'Zuijdervliet' : 'Van Zeeland';
  const a = P.get(P.get(begin)?.[k === 'v' ? 'vader' : 'moeder'])?.achternaam || 'Familie'; return a[0].toUpperCase() + a.slice(1);
}
const isPrent = f => f.soort === 'prentje' || /prentje|gedachtenis|communie|doodsbrief|rouwkaart/i.test(f.titel || '');
const albumdelen = () => [['p', 'Bidprentjes en herinneringsprentjes'], ['v', `${kantnaam('v')}, de kant van vader`], ['m', `${kantnaam('m')}, de kant van moeder`], ['vm', 'Beide kanten'], ['', begin === STAMBOOM.start ? 'Nog niet ingedeeld' : 'Andere families op deze site']];
function tekenFotos() {
  const k = $('#fotoFilter').value, inFoto = new Set(fotos.flatMap(f => f.personen || []));
  $('#fotoFilter').innerHTML = `<option value="">Alle foto's</option><option value="=v"${k === '=v' ? ' selected' : ''}>Alleen ${esc(kantnaam('v'))}</option><option value="=m"${k === '=m' ? ' selected' : ''}>Alleen ${esc(kantnaam('m'))}</option><option value="-"${k === '-' ? ' selected' : ''}>Nog zonder namen</option><option value="=p"${k === '=p' ? ' selected' : ''}>Alleen bidprentjes</option>` + albums().map(x => `<option value="a:${esc(x.id)}"${k === 'a:' + x.id ? ' selected' : ''}>Album: ${esc(x.naam)}</option>`).join('') + [...inFoto].map(i => P.get(i)).filter(Boolean).sort((a, b) => naam(a).localeCompare(naam(b), 'nl')).map(p => `<option value="${esc(p.id)}"${k === p.id ? ' selected' : ''}>${esc(naam(p))}</option>`).join('');
  const kant = kanten(), deel = f => { if (isPrent(f)) return 'p'; const d = new Set((f.personen || []).flatMap(i => [...(kant.get(i) || [])])); return (d.has('v') ? 'v' : '') + (d.has('m') ? 'm' : ''); };
  const l = fotos.filter(f => !k || (k.startsWith('a:') ? f.album === k.slice(2) : k[0] === '=' ? deel(f).includes(k[1]) : k === '-' ? !(f.personen || []).length : (f.personen || []).includes(k))).sort((a, b) => (jaar(a.jaar) || '9999').localeCompare(jaar(b.jaar) || '9999'));
  albumUrls.forEach(URL.revokeObjectURL); albumUrls = [];
  const figuur = f => { const u = f.url || URL.createObjectURL(f.klein); if (!f.url) albumUrls.push(u);
    const wie = (f.personen || []).map(i => P.get(i)).filter(Boolean).map(naam).join(', ');
    return `<figure><button data-id="${esc(f.id)}"><img loading="lazy" src="${u}" alt="${esc(f.titel || wie || f.bestand)}"><figcaption><b>${esc(f.titel || wie || 'Nog geen bijschrift')}</b><br>${esc([f.jaar, f.plaats].filter(Boolean).join(', '))}</figcaption></button></figure>`; };
  if (k.startsWith('a:') && l.length) { // een album: per bladzijde, eerst de hele bladzijde en dan de losse foto's
    const bl = [...new Set(l.map(f => f.blz || 0))].sort((x, y) => x - y);
    $('#album').innerHTML = bl.map(b => { const r = l.filter(f => (f.blz || 0) === b).sort((x, y) => (x.nr || 0) - (y.nr || 0)); return `<h3>${b ? `Bladzijde ${b}` : 'Zonder bladzijde'}<span>${r.length} ${r.length === 1 ? 'foto' : "foto's"}</span></h3>${r.map(figuur).join('')}`; }).join('');
    return;
  }
  $('#album').innerHTML = l.length ? albumdelen().map(([d, kop]) => { const r = l.filter(f => deel(f) === d); return r.length ? `<h3>${kop}<span>${r.length} ${r.length === 1 ? 'foto' : "foto's"}</span></h3>${r.map(figuur).join('')}` : ''; }).join('')
    : `<p class="leegte">${fotos.length ? 'Geen foto\'s bij deze keuze.' : 'Sleep foto\'s hierheen of kies Foto\'s toevoegen. Daarna zet je erbij wie erop staat.'}</p>`;
}
$('#album').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) toonFoto(b.dataset.id); });
$('#fotoFilter').onchange = tekenFotos;
$('#albumsKnop').onclick = () => toonAlbums();
$('#fotoKies').onchange = async e => { await voegFotos([...e.target.files]); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); if (!$('#tab-fotos').hidden) $('#album').classList.add('sleep'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('#album').classList.remove('sleep'); });
addEventListener('drop', e => { e.preventDefault(); $('#album').classList.remove('sleep'); if (!$('#tab-fotos').hidden) voegFotos([...e.dataTransfer.files].filter(f => f.type.startsWith('image/'))); });

function toonFoto(id) {
  const f = fotos.find(x => x.id === id); if (!f) return;
  if (f.url) return paneel(`<h2>${esc(f.titel)}</h2><img class="groot" src="${esc(f.url)}" alt="${esc(f.titel)}"><p>${esc([f.jaar, f.plaats].filter(Boolean).join(', '))}</p><p>Geen familiefoto, maar een beeld van de plaats of het werk. Hoort bij:</p><ul>${f.personen.map(i => P.get(i)).filter(Boolean).map(p => `<li>${plink(p)}</li>`).join('')}</ul><p class="stil">${esc(f.bron)}${f.bronurl ? `. <a href="${esc(f.bronurl)}" target="_blank" rel="noopener">Bekijk het origineel</a>` : ''}</p>`);
  const v = (n, l, x = '') => `<label ${x}>${l}<input name="${n}" value="${esc(f[n])}"></label>`, wie = new Set(f.personen || []);
  const mensen = [...P.values()].filter(p => !p.afgeschermd).sort((a, b) => wie.has(b.id) - wie.has(a.id) || naam(a).localeCompare(naam(b), 'nl'));
  paneel(`<h2>${esc(f.titel || 'Foto')}</h2><img class="groot" src="${fotoUrl(f, 'blob')}" alt="${esc(f.titel || f.bestand)}"><form class="veld">
    ${v('titel', 'Bijschrift', 'class="breed"')}${v('jaar', 'Jaar of datum')}${v('plaats', 'Plaats')}
    <div class="breed"><span class="stil">Wie staan erop?</span><div class="kiezer">${mensen.map(p => `<label><input type="checkbox" name="personen" value="${esc(p.id)}"${wie.has(p.id) ? ' checked' : ''}>${esc(naam(p))}${jaren(p) ? ` (${jaren(p)})` : ''}</label>`).join('')}</div></div>
    ${v('bron', 'Van wie komt de foto?')}${v('achterop', 'Tekst achterop')}<label>Fotoalbum<select name="album"><option value="">Geen</option>${albums().map(x => `<option value="${esc(x.id)}"${f.album === x.id ? ' selected' : ''}>${esc(x.naam)}</option>`).join('')}</select></label>${v('blz', 'Bladzijde')}<label class="breed"><input type="checkbox" name="prentje"${isPrent(f) ? ' checked' : ''}> Dit is een bidprentje of herinneringsprentje</label>
    <div class="rij breed"><button class="hoofd">Opslaan</button><button type="button" data-doe="download" data-id="${esc(id)}">Origineel downloaden</button><button type="button" class="weg" data-doe="wisfoto" data-id="${esc(id)}">Foto verwijderen</button></div></form>`);
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const d = new FormData(e.target), n = { ...f, personen: d.getAll('personen') };
    ['titel', 'jaar', 'plaats', 'bron', 'achterop'].forEach(k => n[k] = d.get(k).trim()); n.album = d.get('album') || undefined; n.albumnaam = albums().find(x => x.id === n.album)?.naam; n.blz = +d.get('blz') || undefined; n.soort = d.get('prentje') ? 'prentje' : (n.soort === 'prentje' ? '' : n.soort);
    if (await bewaar('fotos', n)) { fotos[fotos.indexOf(f)] = n; dlg.close(); tekenFotos(); }
  };
}
async function wisFoto(id) { if (!confirm('Deze foto uit het archief op dit apparaat verwijderen?')) return; await DB.weg('fotos', id); fotos = fotos.filter(f => f.id !== id); dlg.close(); tekenFotos(); stand(); }

/* ---------- uitzoeken ---------- */
function tekenZoek() {
  const gaten = kwartieren().flat().filter(([, p]) => !p.afgeschermd && !p.schakel).flatMap(([n, p]) => ['vader', 'moeder'].filter(w => !P.has(p[w])).map(w => [p, w]));
  $('#tab-zoek').innerHTML = `<h2>Uitzoeken</h2>${taken.map(t => `<div class="taak${t.klaar ? ' klaar' : ''}"><label><input type="checkbox" data-taak="${esc(t.id)}"${t.klaar ? ' checked' : ''}><span>${esc(t.tekst)}</span></label><button class="weg" data-wistaak="${esc(t.id)}" aria-label="Verwijder: ${esc(t.tekst)}">Verwijder</button></div>`).join('') || '<p>Er staan nog geen vragen op de lijst.</p>'}
    <form class="nieuw"><input name="t" placeholder="Wat wil je uitzoeken?" aria-label="Wat wil je uitzoeken?" required><button>Toevoegen</button></form>
    <h3>Ontbrekende ouders</h3><p class="stil">Gezien vanaf ${esc(naam(P.get(midden)))}.</p><ul class="gaten">${gaten.map(([p, w]) => `<li><button class="link" data-gat="${esc(p.id)}" data-w="${w}">${w === 'vader' ? 'Vader' : 'Moeder'} van ${esc(naam(p))}</button></li>`).join('')}</ul>`;
}
$('#tab-zoek').addEventListener('submit', async e => { e.preventDefault(); const t = { id: nieuwId('t'), tekst: new FormData(e.target).get('t').trim(), klaar: false }; if (t.tekst && await bewaar('taken', t)) { taken.push(t); tekenZoek(); } });
$('#tab-zoek').addEventListener('change', async e => { const t = taken.find(x => x.id === e.target.dataset.taak); if (t) { t.klaar = e.target.checked; await bewaar('taken', t); tekenZoek(); } });
$('#tab-zoek').addEventListener('click', async e => {
  const g = e.target.closest('[data-gat]'), w = e.target.closest('[data-wistaak]');
  if (g) bewerkPersoon(null, { kind: g.dataset.gat, w: g.dataset.w });
  if (w) { await DB.weg('taken', w.dataset.wistaak); taken = taken.filter(t => t.id !== w.dataset.wistaak); tekenZoek(); }
});

/* ---------- archief ---------- */
function bewaarBestand(blob, n) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const uitgave = () => { try { return localStorage.uitgave || ''; } catch { return ''; } };
const vandaag = () => new Date().toLocaleDateString('sv');
function briefTab() { const b = $('nav [data-tab="brieven"]'); if (b) b.hidden = !brieven().length; }
function stand() {
  briefTab();
  const n = [...eigen.values()].filter(p => !p.weg).length, fn = eigenFotos().length;
  $('#stand').textContent = n || fn || taken.length ? `Op dit apparaat: ${n} eigen of aangepaste personen, ${fn} foto's en ${taken.length} zoekvragen.${uitgave() ? ` Uitgave van de zip: ${uitgave()}.` : ''}` : 'Op dit apparaat staat nog niets extra\'s. Je ziet alleen de openbare gegevens.';
}
$('#bewaar').onclick = async e => {
  e.target.disabled = true;
  try {
    const mijn = eigenFotos(), lijst = mijn.map(({ blob, klein, ...f }) => ({ ...f, type: blob.type, pad: `fotos/${f.id}-${f.bestand.replace(/[^\w.\-]+/g, '_')}` }));
    const j = { type: 'familiearchief', versie: 1, uitgave: uitgave(), stam: stamouder, begin, gemaakt: vandaag(), personen: [...eigen.values()], taken, fotos: lijst, verhalen: eigenVerhalen(), albums: albums(), brieven: brieven() };
    bewaarBestand(await Zip.maak([{ naam: 'archief.json', blob: new Blob([JSON.stringify(j, null, 1)]) }, ...lijst.map((f, i) => ({ naam: f.pad, blob: mijn[i].blob }))]), `familiearchief-${vandaag()}.zip`);
  } catch (x) { alert(x.message); }
  e.target.disabled = false;
};
async function leesArchief(f) {
  if (!f) return;
  try {
    const zip = /\.zip$/i.test(f.name) ? await Zip.lees(f) : null, tekst = zip ? zip.get('archief.json') : f;
    if (!tekst) throw new Error('In deze zip zit geen archief.json. Kies een zip die hier is opgeslagen.');
    let j; try { j = JSON.parse(await tekst.text()); } catch { throw new Error('Dit bestand is niet te lezen als archief.'); }
    if (j.type !== 'familiearchief') throw new Error('Dit is geen bestand van dit familiearchief.');
    if (j.soort === 'albumscan') { // een album dat met de telefoon is gescand: alleen de foto's erbij
      if (j.album && !albums().some(x => x.id === j.album.id)) zetAlbums([...albums(), j.album]);
      const nieuw = []; for (const { pad, type, ...x } of j.fotos || []) { if (fotos.some(q => q.id === x.id)) continue; const b = zip?.get(pad); if (!b) continue; const blob = new Blob([await b.arrayBuffer()], { type }); nieuw.push({ ...x, blob, klein: await verklein(blob) }); }
      if (await bewaar('fotos', nieuw)) { fotos.push(...nieuw); tekenFotos(); stand(); meld(`${nieuw.length} foto's toegevoegd aan het album ${j.album?.naam || ''}.${(j.fotos || []).length - nieuw.length ? ` ${(j.fotos || []).length - nieuw.length} stonden er al.` : ''}`); }
      return;
    }
    const ps = (j.personen || []).filter(p => typeof p.id === 'string'), dubbel = ps.filter(p => eigen.has(p.id)).length;
    if (dubbel && !confirm(`${dubbel} personen staan al op dit apparaat. Vervangen door de versie uit het bestand?`)) return;
    const fs = []; let mis = 0;
    for (const { pad, type, ...x } of j.fotos || []) { const b = zip?.get(pad); if (!b) { mis++; continue; } const blob = new Blob([await b.arrayBuffer()], { type }); fs.push({ ...x, blob, klein: await verklein(blob) }); }
    if (!(await bewaar('personen', ps) && await bewaar('taken', j.taken || []) && await bewaar('fotos', fs))) return;
    try { localStorage.uitgave = j.uitgave || ''; if (j.stam) localStorage.stam = j.stam; if (j.begin) localStorage.begin = j.begin; if ((j.verhalen || []).length) localStorage.verhalen = JSON.stringify(j.verhalen); else localStorage.removeItem('verhalen'); if (j.albums) localStorage.albums = JSON.stringify(j.albums); if ((j.brieven || []).length) localStorage.brieven = JSON.stringify(j.brieven); else localStorage.removeItem('brieven'); } catch {}
    if (j.begin) begin = midden = j.begin;
    if (j.stam) stamouder = j.stam;
    await blijvend();
    await laad(); teken(); meld(`Geopend (uitgave ${j.uitgave || 'onbekend'}): ${ps.length} personen, ${fs.length} foto's en ${(j.taken || []).length} zoekvragen.${mis ? ` ${mis} foto's ontbraken in de zip.` : ''}`);
    if (location.hash === '#begin') { location.hash = 'families'; scrollTo(0, 0); }
  } catch (x) { alert(x.message); }
};

$('#open').onchange = $('#openBegin').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; await leesArchief(f); };

/* ---------- als app op het beginscherm ---------- */
let installeren = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installeren = e; toonInstalleer(); });
addEventListener('appinstalled', () => { installeren = null; toonInstalleer(); blijvend(); });

function alsApp() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone; }

function toonInstalleer() {
  const kaart = $('#appkaart'), k = $('#installeer');
  const kan = !alsApp();
  if (k) k.hidden = !kan || !installeren;
  if (kaart) {
    kaart.hidden = !kan;
    const knop = $('#appknop'), uitleg = $('#appuitleg');
    if (knop) knop.hidden = !installeren;
    if (uitleg) uitleg.hidden = !!installeren;
  }
}

async function blijvend() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return null; }
}

async function opslagTekst() {
  try {
    const vast = await navigator.storage?.persisted?.();
    if (vast) return 'Deze app mag je gegevens blijvend bewaren; de browser ruimt ze niet zomaar op.';
    if (matchMedia('(display-mode: standalone)').matches) return 'Je gebruikt de app, maar blijvende opslag is nog niet toegekend. Open een archief, dan wordt het opnieuw gevraagd.';
    return 'Zet de site op je beginscherm, dan blijven je gegevens veel beter bewaard.';
  } catch { return ''; }
}

/* een zip die vanuit een ander programma is gedeeld */
async function gedeeldBestand() {
  if (!new URLSearchParams(location.search).has('gedeeld')) return;
  history.replaceState(null, '', location.pathname + location.hash);
  try {
    const c = await caches.open('fa-deel'), r = await c.match('/gedeeld');
    if (!r) return;
    await c.delete('/gedeeld');
    const naam = decodeURIComponent(r.headers.get('x-naam') || 'archief.zip');
    const f = new File([await r.blob()], naam);
    if (confirm(`Het bestand ${naam} openen in het familiearchief?`)) await leesArchief(f);
  } catch {}
}

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
async function vraagInstalleren() {
  if (!installeren) return;
  installeren.prompt(); await installeren.userChoice; installeren = null; toonInstalleer();
}
$('#installeer').onclick = vraagInstalleren;


addEventListener('load', () => { toonInstalleer(); gedeeldBestand(); opslagTekst().then(t => { const p = $('#opslagstand'); if (p) p.textContent = t; }); });

$('#wis').onclick = async () => {
  if (!confirm('Alle eigen gegevens en foto\'s van dit apparaat wissen? Dit kan niet ongedaan worden gemaakt. Heb je een zip opgeslagen?')) return;
  await Promise.all(['personen', 'fotos', 'taken'].map(v => DB.leeg(v))); try { ['uitgave', 'stam', 'begin', 'verhalen', 'albums', 'brieven'].forEach(k => localStorage.removeItem(k)); } catch {} begin = midden = STAMBOOM.start; stamouder = 'k8'; await laad(); teken(); meld('Alles van dit apparaat is gewist.');
};
$('#gedcom').onclick = () => {
  const M = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const datum = d => { const m = String(d).match(/(\d{1,2})-(\d{1,2})-(\d{4})/); return m ? `${+m[1]} ${M[m[2] - 1]} ${m[3]}` : (/ca/.test(d) ? 'ABT ' : '') + jaar(d); };
  const L = ['0 HEAD', '1 SOUR FAMILIEARCHIEF', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', '1 SUBM @SUB@', '0 @SUB@ SUBM', '1 NAME Familiearchief'], gez = new Map(), sch = t => String(t).replace(/\s*\n\s*/g, ' ').replace(/@/g, '@@');
  const wie = [...P.values()].filter(p => !onzeker(p) && (metOnbewezen || bewezen(p))), er = new Set(wie.map(p => p.id));
  const gezin = (v, m) => { const k = `${v || ''}|${m || ''}`; if (!gez.has(k)) gez.set(k, { nr: gez.size + 1, v, m, kids: [] }); return gez.get(k); };
  for (const p of wie) {
    const v = er.has(p.vader) ? p.vader : '', m = er.has(p.moeder) ? p.moeder : ''; if (v || m) gezin(v, m).kids.push(p.id);
    for (const h of p.huwelijken || []) if (er.has(h.partner)) { const g = p.geslacht === 'v' ? gezin(h.partner, p.id) : gezin(p.id, h.partner); g.h = h; }
  }
  const lang = (n, tag, t) => { const s = sch(t); L.push(`${n} ${tag} ${s.slice(0, 200)}`); for (let i = 200; i < s.length; i += 200) L.push(`${n + 1} CONC ${s.slice(i, i + 200)}`); };
  for (const p of wie) {
    L.push(`0 @${p.id}@ INDI`, `1 NAME ${p.afgeschermd ? 'Afgeschermd //' : `${sch(p.voornamen || '')} /${sch(p.achternaam || '')}/`}`, `1 SEX ${{ m: 'M', v: 'F' }[p.geslacht] || 'U'}`);
    for (const [t, d, pl] of [['BIRT', p.geb, p.gebplaats], ['DEAT', p.ovl, p.ovlplaats]]) if (d || pl) { L.push(`1 ${t}`); if (d) L.push(`2 DATE ${datum(d)}`); if (pl) L.push(`2 PLAC ${sch(pl)}`); }
    if (p.beroep) L.push(`1 OCCU ${sch(p.beroep)}`); if (p.notitie) lang(1, 'NOTE', p.notitie);
    for (const b of p.bronnen || []) lang(1, 'NOTE', `Bron: ${b.tekst} ${b.url || ''}`);
    for (const g of gez.values()) { if (g.kids.includes(p.id)) L.push(`1 FAMC @F${g.nr}@`); if (g.v === p.id || g.m === p.id) L.push(`1 FAMS @F${g.nr}@`); }
  }
  for (const g of gez.values()) {
    L.push(`0 @F${g.nr}@ FAM`); if (g.v) L.push(`1 HUSB @${g.v}@`); if (g.m) L.push(`1 WIFE @${g.m}@`); g.kids.forEach(k => L.push(`1 CHIL @${k}@`));
    if (g.h) { L.push('1 MARR'); if (g.h.datum) L.push(`2 DATE ${datum(g.h.datum)}`); if (g.h.plaats) L.push(`2 PLAC ${sch(g.h.plaats)}`); }
  }
  bewaarBestand(new Blob(['\ufeff' + [...L, '0 TRLR', ''].join('\r\n')], { type: 'text/plain' }), `familiearchief-${vandaag()}.ged`);
};

/* ---------- tabs en start ---------- */
function teken() {
  const m = P.get(midden);
  $('#waaierTitel').textContent = m.afgeschermd ? 'Voorouders' : `Voorouders van ${naam(m)}`;
  $('#terug').hidden = midden === begin;
  $('#namen').innerHTML = [...P.values()].filter(p => !p.afgeschermd).map(p => `<option value="${esc(naam(p) + (jaren(p) ? ` (${jaren(p)})` : ''))}">`).join('');
  tekenWaaier(); tekenLijnen(); tekenFamilies(); tekenLijst(); tekenFotos(); tekenZoek(); stand();
}
/* ---------- verhalen ---------- */
// Openbare verhalen staan in data/verhalen.js. Privéverhalen komen uit een zip en blijven in deze browser.
let VH = window.VERHALEN || [];
const eigenVerhalen = () => { try { return JSON.parse(localStorage.verhalen || '[]'); } catch { return []; } };
function zetVerhalen() { const e = eigenVerhalen(); VH = [...(window.VERHALEN || []).filter(v => !e.some(x => x.id === v.id)), ...e.map(v => ({ ...v, prive: true }))]; }
let verhaalUrls = [];
// Een foto-id wijst naar een openbare foto of naar een foto uit de zip op dit apparaat.
function beeldVan(id) {
  if (!id || /[/.]/.test(id)) return id ? { src: id } : null;
  const o = (STAMBOOM.fotos || []).find(x => x.id === id); if (o) return { src: o.url, alt: o.titel, bron: o.bron, url: o.bronurl || '' };
  const f = fotos.find(x => x.id === id && x.blob); if (!f) return null;
  const u = URL.createObjectURL(f.blob); verhaalUrls.push(u); return { src: u, alt: f.titel, bron: f.bron, url: '' };
}
const verhalenVan = id => VH.filter(v => (v.personen || []).includes(id) || (v.tijdlijn || []).some(t => (t.personen || []).includes(id)));
// [[k14|tekst]] wordt een knop naar die persoon, [[#1923|tekst]] een sprong naar de tijdlijn.
const vtekst = t => esc(t).replace(/\[\[([#@]?)([^|\]]+)\|([^\]]+)\]\]/g, (_, h, d, w) => h === '#' ? `<a href="#" data-tl="${d}">${w}</a>` : h === '@' ? `<a href="#verhaal-${d}">${w}</a>` : P.get(d) && !P.get(d).afgeschermd ? `<button class="link" data-persoon="${d}">${w}</button>` : w);
const vfoto = f => { if (f.id) { const o = beeldVan(f.id); if (!o) return ''; f = { ...o, ...f }; } return `<figure class="vfoto"><img src="${esc(f.src)}" alt="${esc(f.alt)}"><figcaption>${esc(f.bij)} <span class="stil">${esc(f.bron)}. ${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">Origineel</a>` : ''}</span></figcaption></figure>`; };
function tekenVerhalen(id, tl) {
  verhaalUrls.forEach(URL.revokeObjectURL); verhaalUrls = [];
  const v = VH.find(x => x.id === id), el = $('#tab-verhalen');
  if (!v) {
    el.innerHTML = `<h2>Verhalen</h2><p>Verhalen over het leven van de voorouders: hun werk, hun reizen en hun tijd.</p><div class="vlijst">${VH.map(x => `<a class="vkaart" href="#verhaal-${esc(x.id)}"><img src="${esc(beeldVan(x.beeld)?.src || '')}" alt=""><span><b>${esc(x.titel)}</b><br>${esc(x.ondertitel)}${x.prive ? '<br><em class="prive">Alleen in jouw archief</em>' : ''}</span></a>`).join('')}</div>`;
    return;
  }
  el.innerHTML = `<article class="verhaal"><p><a href="#verhalen">Alle verhalen</a></p><h2>${esc(v.titel)}</h2><p class="stil">${esc(v.ondertitel)}.${(v.tijdlijn || []).length ? ` <a href="#" data-tl="">Naar de tijdlijn</a>` : ''}</p>${v.prive ? '<p class="prive">Dit verhaal komt uit jouw zip en staat niet op de openbare site.</p>' : ''}
    ${(() => { const w = (v.personen || []).map(i => P.get(i)).filter(p => p && !p.afgeschermd); return w.length ? `<p>Over: ${w.map(p => `<button class="link" data-persoon="${esc(p.id)}">${esc(naam(p))}</button>`).join(', ')}</p>` : ''; })()}
    ${v.delen.map(d => `${d.kop ? `<h3>${esc(d.kop)}</h3>` : ''}${(d.tekst || []).map(t => `<p>${vtekst(t)}</p>`).join('')}${d.lijst ? `<ul>${d.lijst.map(l => `<li>${l}</li>`).join('')}</ul>` : ''}${d.foto ? vfoto(d.foto) : ''}`).join('')}
    ${(v.tijdlijn || []).length ? `<h3 id="tijdlijn">Tijdlijn</h3>` : ''}<ol class="tijdlijn">${(v.tijdlijn || []).map(t => `<li id="tl-${esc(t.id)}"><b>${esc(t.datum)}</b><span>${esc(t.tekst)}${(t.personen || []).map(i => P.get(i)).filter(p => p && !p.afgeschermd).map(p => `<button class="link" data-persoon="${esc(p.id)}">${esc(naam(p))}</button>`).join(', ').replace(/^(?=.)/, '<br>')}</span></li>`).join('')}</ol>
    <h3>Bronnen</h3><ul>${v.bronnen.map(([t, u]) => `<li>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t)}</li>`).join('')}</ul></article>`;
  springTl(tl);
}
function springTl(tl) {
  if (tl === undefined) return scrollTo(0, 0);
  const doel = document.getElementById(tl ? 'tl-' + tl : 'tijdlijn') || $('#tijdlijn');
  document.querySelectorAll('.tijdlijn .nu').forEach(x => x.classList.remove('nu'));
  if (tl) doel.classList.add('nu');
  doel.scrollIntoView({ block: 'center' });
}
$('#tab-verhalen').addEventListener('click', e => {
  const p = e.target.closest('[data-persoon]'), t = e.target.closest('[data-tl]');
  if (p) toonPersoon(p.dataset.persoon);
  if (t) { e.preventDefault(); springTl(t.dataset.tl); }
});


/* ---------- landkaart ---------- */
const PL = window.PLAATSEN || {};
// Plekken die niet als geboorte-, trouw- of sterfplaats in de gegevens staan, maar wel in de verhalen.
const EXTRA = [
  ['neudeck', 'Neudeck', 'Hier woonde Alma waarschijnlijk als kind; haar vader was knecht op het landgoed', ['k15', 'k30', 'k31'], 'alma'],
  ['vohwinkel', 'Vohwinkel', 'Hier woonde Gustaf, de broer van Alma', ['k15'], 'alma'],
  ['paal', 'Paal', 'Het schippersdorp van de familie Ivens', ['k56', 'k28', 'k14'], 'ivens-graauw'],
  ['walsum', 'Walsum', 'Hier werd de rijnaak Bamberg gebouwd', ['k14'], 'rijnaken'],
  ['ugchelen', 'Ugchelen', 'Hier liggen Barend en Martha begraven', ['k6', 'k7']],
  ['van vlotenstraat', 'Van Vlotenstraat, Den Haag', 'Hier woonden Wilhelmus van Zeeland en Goo Vogel, op nummer 60', ['k12', 'k13'], 'goo-vogel', 1935],
  ['wolphaertstraat', 'Wolphaertstraat, Rotterdam', 'Hier woonde Martha in de oorlog, op nummer 43A, boven een garage, in de straat waar in een werkplaatsje Duitse soldaten lagen. Ze mocht hun etensbakjes uitschrapen', ['k7'], 'martha-oorlog', 1940]
];
function plaatsSleutel(t) {
  let s = String(t || '').toLowerCase().replace(/^waarschijnlijk\s+/, '').trim();
  if (PL[s]) return s;
  s = s.replace(/\s*\(.*?\)\s*/g, ' ').trim().split(',')[0].trim();
  const vast = { 'graauw en langendam': 'graauw', 'rijswijk of voorburg': 'rijswijk', 'nieuwkoop en noorden': 'nieuwkoop', 'walsum am rhein': 'walsum', 'land van ravenstein': 'ravenstein', 'rijswijk (zuid-holland)': 'rijswijk' };
  s = vast[s] || s;
  return PL[s] ? s : null;
}
function plekken() {
  const uit = new Map(), los = new Map(), zet = (plaats, p, wat) => {
    if (!plaats || !p || p.afgeschermd) return;
    const k = plaatsSleutel(plaats), m = k ? uit : los, sl = k || plaats;
    if (!m.has(sl)) m.set(sl, { naam: plaats.replace(/\s*\(.*?\)/g, '').split(',')[0], regels: [] });
    m.get(sl).regels.push({ p, wat });
  };
  for (const p of P.values()) {
    zet(p.gebplaats, p, `geboren${jaar(p.geb) ? ' ' + jaar(p.geb) : ''}`);
    zet(p.ovlplaats, p, `overleden${jaar(p.ovl) ? ' ' + jaar(p.ovl) : ''}`);
    for (const h of p.huwelijken || []) zet(h.plaats, p, `getrouwd${jaar(h.datum) ? ' ' + jaar(h.datum) : ''}${P.get(h.partner) && !P.get(h.partner).afgeschermd ? ' met ' + naam(P.get(h.partner)) : ''}`);
  }
  for (const [k, n, wat, ids, v, jr] of EXTRA) { const ps = ids.map(i => P.get(i)).filter(p => p && !p.afgeschermd); if (!ps.length) continue; if (!uit.has(k)) uit.set(k, { naam: n, regels: [] }); const o = uit.get(k); o.uitleg = wat; o.verhaal = v; o.vastJaar = jr; ps.forEach(p => o.regels.push({ p, wat: '' })); }
  for (const [k, o] of uit) { o.ll = PL[k]; o.jaar = Math.min(...o.regels.map(r => +(r.wat.match(/\d{4}/) || [9999])[0])); if (o.jaar === 9999) o.jaar = 1900; if (o.vastJaar) o.jaar = o.vastJaar; }
  return { uit, los };
}
let kaartObj = null, kaartLaag = null, leafletBezig = null;
function laadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletBezig ??= new Promise((ok, fout) => {
    const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'lib/leaflet/leaflet.css'; document.head.append(c);
    const s = document.createElement('script'); s.src = 'lib/leaflet/leaflet.js'; s.onload = ok; s.onerror = fout; document.head.append(s);
  });
}
const KANTKLEUR = { v: '#f08a1c', m: '#6a58b5', vm: '#2f8f7a', '': '#8a82a6' };
function popupHtml(o) {
  const per = new Map(); o.regels.forEach(r => { if (!per.has(r.p.id)) per.set(r.p.id, { p: r.p, wat: [] }); if (r.wat) per.get(r.p.id).wat.push(r.wat); });
  return `<b class="kplek">${esc(o.naam)}</b>${o.uitleg ? `<p>${esc(o.uitleg)}.</p>` : ''}<ul class="kmensen">${[...per.values()].map(({ p, wat }) => `<li><button class="link" data-persoon="${esc(p.id)}">${esc(naam(p))}</button>${wat.length ? ` <span class="stil">${esc(wat.join(', '))}</span>` : ''}</li>`).join('')}</ul>${o.verhaal && VH.some(v => v.id === o.verhaal) ? `<p><a href="#verhaal-${esc(o.verhaal)}">Lees het verhaal</a></p>` : ''}${o.ll && inNL(o.ll) ? `<p><button class="link" data-tijd="${esc(o.naam)}">Tijdreis: zo zag het er toen uit</button></p>` : ''}`;
}
function tipHtml(o) {
  const ps = [...new Map(o.regels.map(r => [r.p.id, r.p])).values()], j = o.regels.map(r => +jaar(r.wat)).filter(Boolean), van = Math.min(...j), tot = Math.max(...j);
  const namen = [...new Set(ps.map(p => p.achternaam).filter(Boolean))];
  return `<b class="kplek">${esc(o.naam)}</b><br>${ps.length} ${ps.length === 1 ? 'persoon' : 'personen'}${j.length ? `, ${van === tot ? van : `${van} tot ${tot}`}` : ''}${o.uitleg ? `<p>${esc(o.uitleg)}.</p>` : '<br>'}<span class="stil">${esc(namen.slice(0, 6).join(', '))}${namen.length > 6 ? ' en anderen' : ''}</span>`;
}
async function tekenKaart() {
  const el = $('#tab-kaart'), { uit, los } = plekken(), kant = kanten(), filter = el.querySelector('#kaartFilter')?.value || '';
  const kantVan = o => { const d = new Set(o.regels.flatMap(r => [...(kant.get(r.p.id) || [])])); return (d.has('v') ? 'v' : '') + (d.has('m') ? 'm' : ''); };
  const lijst = [...uit.values()].filter(o => !filter || kantVan(o).includes(filter)).sort((a, b) => b.regels.length - a.regels.length);
  el.innerHTML = `<div class="balk"><h2>Kaart</h2><select id="kaartFilter" aria-label="Toon plaatsen van"><option value="">Alle plaatsen</option><option value="v"${filter === 'v' ? ' selected' : ''}>Kant van ${esc(kantnaam('v'))}</option><option value="m"${filter === 'm' ? ' selected' : ''}>Kant van ${esc(kantnaam('m'))}</option></select></div>
    <p class="stil">Waar de familie werd geboren, trouwde en overleed. Een grotere stip betekent meer gebeurtenissen. Houd de muis op een stip voor uitleg, of klik erop voor de namen.</p>
    <div id="kaartvak"><p class="stil">De kaart wordt geladen...</p></div>
    <ul class="uitleg"><li><i style="background:${KANTKLEUR.v}"></i>Kant van ${esc(kantnaam('v'))}</li><li><i style="background:${KANTKLEUR.m}"></i>Kant van ${esc(kantnaam('m'))}</li><li><i style="background:${KANTKLEUR.vm}"></i>Beide kanten</li><li><i style="background:${KANTKLEUR['']}"></i>Aangetrouwd of nog niet ingedeeld</li></ul>
    <h3>Alle plaatsen</h3><ul class="plaatslijst">${lijst.map(o => `<li><button class="link" data-plek="${esc(o.naam)}">${esc(o.naam)}</button> <span class="stil">${o.regels.length}</span></li>`).join('')}</ul>
    ${los.size ? `<p class="stil">Nog niet op de kaart: ${[...los.values()].map(o => esc(o.naam)).join(', ')}.</p>` : ''}`;
  el.querySelector('#kaartFilter').onchange = tekenKaart;
  try { await laadLeaflet(); } catch { $('#kaartvak').innerHTML = '<p class="stil">De kaart kon niet worden geladen. Is er internet? De plaatsen staan hieronder.</p>'; return; }
  kaartObj?.remove(); $('#kaartvak').innerHTML = '';
  kaartObj = L.map('kaartvak', { scrollWheelZoom: false }); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(kaartObj);
  kaartObj.on('popupopen', e => e.popup.getElement().addEventListener('click', x => { const b = x.target.closest('[data-persoon]'); if (b) toonPersoon(b.dataset.persoon); const t = x.target.closest('[data-tijd]'); if (t) { const o = [...uit.values()].find(q => q.naam === t.dataset.tijd); tijdreis(o.naam, o.ll, Math.max(1850, o.jaar || 1900)); } }));
  const stippen = [];
  for (const [k, o] of [...uit].sort((a, b) => b[1].regels.length - a[1].regels.length)) { // grote stippen onderop
    if (!lijst.includes(o)) continue;
    const m = L.circleMarker(PL[k], { radius: Math.min(22, 6 + Math.sqrt(o.regels.length) * 3), color: '#241c3b', weight: 1.5, fillColor: KANTKLEUR[kantVan(o)], fillOpacity: .85 }).bindPopup(popupHtml(o), { maxWidth: 320 }).bindTooltip(tipHtml(o), { className: 'ktip', direction: 'top' }).on('popupopen', e => e.target.closeTooltip());
    m.addTo(kaartObj); m.plek = o.naam; stippen.push(m);
  }
  kaartLaag = stippen;
  if (stippen.length) kaartObj.fitBounds(L.featureGroup(stippen).getBounds().pad(.1)); else kaartObj.setView([52.1, 5.2], 7);
}
$('#tab-kaart').addEventListener('click', e => {
  const p = e.target.closest('[data-persoon]'), pl = e.target.closest('[data-plek]');
  if (p) toonPersoon(p.dataset.persoon);
  if (pl && kaartLaag) { const m = kaartLaag.find(x => x.plek === pl.dataset.plek); if (m) { $('#kaartvak').scrollIntoView({ block: 'center' }); kaartObj.setView(m.getLatLng(), 10); m.openPopup(); } }
});


/* ---------- hoe ben ik familie van ---------- */
const WIJ = { m: 0, v: 1 };
const g3 = (p, m, v, o) => p?.geslacht === 'm' ? m : p?.geslacht === 'v' ? v : o;
function voorouderNaam(n, p) {
  const s = [['vader', 'moeder', 'ouder'], ['grootvader', 'grootmoeder', 'grootouder'], ['overgrootvader', 'overgrootmoeder', 'overgrootouder'], ['betovergrootvader', 'betovergrootmoeder', 'betovergrootouder'], ['oudovergrootvader', 'oudovergrootmoeder', 'oudovergrootouder'], ['oudbetovergrootvader', 'oudbetovergrootmoeder', 'oudbetovergrootouder']][n - 1];
  return s ? g3(p, ...s) : `voorouder, ${n} generaties terug`;
}
function nakomelingNaam(n, p) {
  const s = [['zoon', 'dochter', 'kind'], ['kleinzoon', 'kleindochter', 'kleinkind'], ['achterkleinzoon', 'achterkleindochter', 'achterkleinkind'], ['achter-achterkleinzoon', 'achter-achterkleindochter', 'achter-achterkleinkind']][n - 1];
  return s ? g3(p, ...s) : `nakomeling, ${n} generaties later`;
}
// Alle voorouders met hun afstand (1 = ouder) en de weg erheen.
function voorouders(id) {
  const uit = new Map([[id, { n: 0, via: null }]]), rij = [id];
  while (rij.length) { const i = rij.shift(), p = P.get(i); if (!p) continue;
    for (const o of [p.vader, p.moeder]) if (o && P.has(o) && !uit.has(o)) { uit.set(o, { n: uit.get(i).n + 1, via: i }); rij.push(o); } }
  return uit;
}
// Voorouders die niet achter een onzekere schakel zitten.
function zekereVoorouders(id) {
  const uit = new Set(), rij = [id];
  while (rij.length) { const p = P.get(rij.shift()); if (!p) continue; for (const o of [p.vader, p.moeder]) { const q = P.get(o); if (q && !uit.has(o) && !onzeker(q) && !q.schakel) { uit.add(o); rij.push(o); } } }
  return uit;
}
function nakomelingen(id) {
  const uit = new Map(), rij = [[id, 0]];
  while (rij.length) { const [i, n] = rij.shift(); for (const k of P.values()) if ((k.vader === i || k.moeder === i) && !uit.has(k.id)) { uit.set(k.id, n + 1); rij.push([k.id, n + 1]); } }
  return uit;
}
const pad = (va, tot) => { const r = []; for (let i = tot; i; i = va.get(i).via) r.push(i); return r; }; // van voorouder omlaag naar de persoon
function bloedband(a, b) {
  const A = voorouders(a), B = voorouders(b); let best = null;
  for (const [i, x] of A) if (B.has(i)) { const s = x.n + B.get(i).n; if (!best || s < best.s) best = { i, s, na: x.n, nb: B.get(i).n }; }
  if (!best) return null;
  // Gedeeld echtpaar: dan zijn het volle broers, zussen of neven.
  const ouderVan = pad(A, best.i)[1], samen = ouderVan && P.get(ouderVan) && [P.get(ouderVan).vader, P.get(ouderVan).moeder].find(o => o && o !== best.i && B.has(o) && B.get(o).n === best.nb);
  return { ...best, samen, padA: pad(A, best.i), padB: pad(B, best.i) };
}
function bandNaam(r, a) {
  const pa = P.get(a), { na, nb } = r;
  if (!na && !nb) return 'dezelfde persoon';
  if (!na) return voorouderNaam(nb, pa);
  if (!nb) return nakomelingNaam(na, pa);
  if (na === 1 && nb === 1) return (r.samen ? '' : 'half') + g3(pa, 'broer', 'zus', 'broer of zus');
  const ach = n => n > 0 ? Array(n).fill('achter').join('-') : '';
  const neef = (voor, extra) => voor + g3(pa, 'neef', 'nicht', 'neef of nicht') + extra;
  if (na === 1) return (['', '', '', 'oud', 'overoud', 'betoveroud'][nb] ?? 'over'.repeat(nb - 3) + 'oud') + g3(pa, 'oom', 'tante', 'oom of tante');
  if (nb === 1) return neef(ach(na - 2), ` (${na === 2 ? 'kind' : na === 3 ? 'kleinkind' : 'nakomeling'} van een broer of zus)`);
  if (na === nb) return neef(na === 2 ? 'volle ' : ach(na - 2), '');
  return neef('verre ', '');
}
function familieband(a, b) {
  const r = bloedband(a, b); if (r) return { r };
  for (const [q] of partners(P.get(a))) { const s = bloedband(q, b); if (s) return { r: s, aan: q, kant: 'a' }; }
  for (const [q] of partners(P.get(b))) { const s = bloedband(a, q); if (s) return { r: s, aan: q, kant: 'b' }; }
  return null;
}
const kies = (naamVeld, gekozen) => `<select id="${naamVeld}" aria-label="${naamVeld === 'fbA' ? 'Eerste persoon' : 'Tweede persoon'}"><option value="">Kies iemand</option>${[...P.values()].filter(p => !p.afgeschermd && !p.schakel).sort((x, y) => naam(x).localeCompare(naam(y), 'nl')).map(p => `<option value="${esc(p.id)}"${p.id === gekozen ? ' selected' : ''}>${esc(naam(p))}${jaren(p) ? ` (${jaren(p)})` : ''}</option>`).join('')}</select>`;
const kort1 = p => esc(p.roepnaam || (p.voornamen || '').split(' ')[0] || naam(p));
function tekenBand(a, b) {
  const el = $('#tab-band'), ik = P.get(begin) && !P.get(begin).afgeschermd ? begin : '';
  a = a ?? ik; el.innerHTML = `<h2>Hoe ben ik familie van…?</h2><p>Kies twee mensen. De site zoekt de voorouder die ze delen en zegt in gewone woorden hoe ze familie zijn.</p>
    <div class="bandkeus">${kies('fbA', a)}<span>en</span>${kies('fbB', b)}<button id="fbWissel" type="button">Omdraaien</button></div><div id="bandUit"></div>`;
  const reken = () => {
    const x = $('#fbA').value, y = $('#fbB').value, uit = $('#bandUit');
    if (!x || !y) return uit.innerHTML = '<p class="stil">Kies hierboven twee mensen.</p>';
    if (x === y) return uit.innerHTML = '<p>Dat is twee keer dezelfde persoon.</p>';
    const px = P.get(x), py = P.get(y), h = partners(px).get(y);
    if (partners(px).has(y)) { uit.innerHTML = `<p class="bandzin"><b>${esc(naam(px))}</b> en <b>${esc(naam(py))}</b> waren met elkaar getrouwd${h?.datum ? `, in ${esc(jaar(h.datum))}` : ''}.</p>`; return; }
    const f = familieband(x, y);
    if (!f) { const ka = nakomelingen(x), kb = nakomelingen(y); let best = null;
      for (const [i, n] of ka) if (kb.has(i) && (!best || n + kb.get(i) < best.s)) best = { i, s: n + kb.get(i), na: n, nb: kb.get(i) };
      if (best) { const k = P.get(best.i), toon = !k.afgeschermd;
        return uit.innerHTML = `<p class="bandzin"><b>${esc(naam(px))}</b> en <b>${esc(naam(py))}</b> zijn geen bloedverwanten, maar hun families zijn samengekomen. ${toon ? `${esc(naam(k))} is de ${esc(nakomelingNaam(best.na, k))} van ${kort1(px)} en de ${esc(nakomelingNaam(best.nb, k))} van ${kort1(py)}.` : 'Ze hebben een gezamenlijke nakomeling.'}</p>`; } }
    if (!f) return uit.innerHTML = `<p class="bandzin">Er is in dit archief (nog) geen familieband gevonden tussen <b>${esc(naam(px))}</b> en <b>${esc(naam(py))}</b>.</p><p class="stil">Misschien ontbreekt er nog een ouder of een huwelijk in de stamboom.</p>`;
    const { r } = f, ax = f.kant === 'a' ? f.aan : x, by = f.kant === 'b' ? f.aan : y, top = P.get(r.i);
    let zin = `<b>${esc(naam(P.get(ax)))}</b> is de <b>${esc(bandNaam(r, ax))}</b> van <b>${esc(naam(P.get(by)))}</b>.`;
    if (f.kant === 'a') zin = `<b>${esc(naam(px))}</b> is aangetrouwd: de partner van ${esc(naam(P.get(f.aan)))}. En ${zin}`;
    if (f.kant === 'b') zin = `${zin} <b>${esc(naam(py))}</b> is daar de partner van.`;
    const stap = (lijst, n) => lijst.map((i, k) => `<li><button class="link" data-persoon="${esc(i)}">${esc(naam(P.get(i)))}</button> <span class="stil">${jaren(P.get(i))}</span>${k ? '' : ''}</li>`).join('');
    const uitleg = r.na && r.nb ? `<p>Ze delen ${r.samen ? 'het echtpaar' : ''} <button class="link" data-persoon="${esc(top.id)}">${esc(naam(top))}</button>${r.samen ? ` en <button class="link" data-persoon="${esc(r.samen)}">${esc(naam(P.get(r.samen)))}</button>` : ''}. ${r.samen ? 'Zij zijn' : g3(top, 'Hij is', 'Zij is', 'Dat is')} de ${esc(voorouderNaam(r.na, top))} van ${kort1(P.get(ax))} en de ${esc(voorouderNaam(r.nb, top))} van ${kort1(P.get(by))}.</p>` : '';
    uit.innerHTML = `<p class="bandzin">${zin}</p>${uitleg}
      <div class="bandboom"><div class="bandtop"><button class="link" data-persoon="${esc(top.id)}">${esc(naam(top))}</button>${r.samen ? `<br><span class="stil">en ${esc(naam(P.get(r.samen)))}</span>` : ''}<br><span class="stil">${jaren(top)}</span></div>
      <div class="bandtakken">${r.na ? `<ol>${stap(r.padA.slice(1))}</ol>` : ''}${r.nb ? `<ol>${stap(r.padB.slice(1))}</ol>` : ''}</div></div>`;
  };
  ['fbA', 'fbB'].forEach(i => $('#' + i).onchange = reken);
  $('#fbWissel').onclick = () => { const t = $('#fbA').value; $('#fbA').value = $('#fbB').value; $('#fbB').value = t; reken(); };
  reken();
}
$('#tab-band').addEventListener('click', e => { const p = e.target.closest('[data-persoon]'); if (p) toonPersoon(p.dataset.persoon); });

/* ---------- wist je dat ---------- */
const WJD = () => (window.WISTJEDAT || []).filter(w => (w.personen || []).every(i => P.has(i)));
function wistJeDat(voorkeur) {
  const l = WJD(); if (!l.length) return '';
  const eigen = voorkeur ? l.filter(w => w.personen.some(i => voorkeur.has(i))) : [], bron = eigen.length ? eigen : l;
  const w = bron[Math.floor(Math.random() * bron.length)];
  const wie = w.personen.map(i => P.get(i)).filter(p => p && !p.afgeschermd);
  const rel = voorkeur && wie[0] && voorkeur.has(wie[0].id) && P.get(begin) && !P.get(begin).afgeschermd ? ` <span class="stil">${esc(naam(wie[0]))} is je ${esc(voorouderNaam(voorkeur.get(wie[0].id), wie[0]))}.</span>` : '';
  return `<aside class="wjd"><b>Wist je dat…</b><p>${esc(w.tekst)}${rel}</p><div class="rij">${wie.map(p => `<button class="link" data-persoon="${esc(p.id)}">${esc(naam(p))}</button>`).join(' ')}${w.verhaal && VH.some(v => v.id === w.verhaal) ? ` <a href="#verhaal-${esc(w.verhaal)}">Lees het verhaal</a>` : ''}<button class="wjdnog" type="button">Nog een</button></div></aside>`;
}

/* ---------- welkom ---------- */
let welkomUrls = [];
function portret(p) {
  const papier = /akte|boekje|familienbuch|graf|kaartje|prentje|bladzijde|titelblad|verhaal|krant/i; // geen documenten als portret
  const f = fotos.find(x => (x.personen || []).includes(p.id) && !x.url && x.klein && (x.personen || []).length <= 4 && !papier.test(x.titel || ''));
  if (!f) return `<span class="letter">${esc((p.voornamen || p.achternaam || '?')[0])}</span>`;
  const u = f.url || URL.createObjectURL(f.klein); if (!f.url) welkomUrls.push(u); return `<img src="${esc(u)}" alt="">`;
}
function tekenWelkom() {
  welkomUrls.forEach(URL.revokeObjectURL); welkomUrls = [];
  const el = $('#tab-welkom'), ik = P.get(begin), eigen = ik && !ik.afgeschermd;
  const vo = eigen ? new Map([...voorouders(begin)].filter(([i, x]) => x.n > 0 && !P.get(i).schakel && !P.get(i).afgeschermd).map(([i, x]) => [i, x.n])) : null;
  const oudste = vo && [...vo.keys()].map(i => P.get(i)).filter(p => jaar(p.geb) && zekereVoorouders(begin).has(p.id)).sort((a, b) => jaar(a.geb) - jaar(b.geb))[0], twijfel = vo ? vo.size - zekereVoorouders(begin).size : 0;
  // de voorouders op hun eigen plek zetten, zodat de lijnen kloppen: plek 2i en 2i+1 zijn de ouders van plek i
  const toonbaar = p => p && !p.schakel && !p.afgeschermd;
  const ouderrijen = () => {
    const rr = []; let vorig = [ik];
    for (let g = 1; g <= 4; g++) {
      const r = [];
      vorig.forEach(p => { const v = p && P.get(p.vader), m = p && P.get(p.moeder); r.push(toonbaar(v) ? v : null, toonbaar(m) ? m : null); });
      if (!r.some(Boolean)) break;
      rr.push(r); vorig = r;
    }
    return rr;
  };
  const kaartje = p => p ? `<button data-persoon="${esc(p.id)}">${portret(p)}<b>${esc(naam(p))}</b><span>${jaren(p)}</span></button>` : '<div class="leeg"></div>';
  // de verbindingslijnen: een svg die met de kolommen meeschaalt, dus geen gemeten posities nodig
  const lijnen = (boven, onder) => {
    const x = (i, len) => (i + 0.5) / len;
    const d = [];
    boven.forEach((p, i) => { if (!p) return; [2 * i, 2 * i + 1].forEach(j => { if (onder[j]) d.push(`M${x(i, boven.length)} 0 V0.45 H${x(j, onder.length)} V1`); }); });
    return d.length ? `<svg class="lijnen" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path d="${d.join(' ')}" vector-effect="non-scaling-stroke"/></svg>` : '';
  };
  const koppen = ['Je ouders', 'Je grootouders', 'Je overgrootouders', 'Je betovergrootouders'];
  const kwartier = () => {
    const rr = ouderrijen(); if (!rr.length) return '';
    let h = `<div class="kwartier"><div class="kwrij ik"><div class="gezichten" style="--kol:1">${kaartje(ik)}</div></div>`;
    rr.forEach((r, g) => {
      h += `<div class="kwrij"><h3>${koppen[g]}</h3>${lijnen(g ? rr[g - 1] : [ik], r)}<div class="gezichten" style="--kol:${r.length}">${r.map(kaartje).join('')}</div></div>`;
    });
    return h + '</div>';
  };
  const mijnV = eigen ? VH.filter(v => v.personen.some(i => vo.has(i))) : VH;
  el.innerHTML = `<div class="welkomkop">${eigen ? `<h2>Welkom, ${kort1(ik)}!</h2><p>Dit is jouw familie. In dit archief staan <b>${vo.size}</b> voorouders van jou${twijfel ? `, van wie ${twijfel} nog onzeker` : ''}${oudste ? `. De oudste die zeker is, is ${esc(naam(oudste))}, uit ${esc(jaar(oudste.geb))}` : ''}.</p>`
      : `<h2>Welkom bij het familiearchief</h2><p>Hier staan de families Zuijdervliet en Van Zeeland, met de Ivens, Müller, Vogel en vele anderen: schippers, herbergiers, boeren en een meisje van een Pruisisch landgoed. Kijk rond, lees de verhalen en ontdek waar iedereen vandaan kwam.</p><p class="stil">Heb je een eigen bestand gekregen? <a href="#beheer">Open het onder Archief</a>, dan zie je hier je eigen familie.</p>`}
    <div class="rij"><a class="knop hoofd" href="#waaier">Bekijk de stamboom</a><a class="knop" href="#band">Hoe ben ik familie van…?</a><a class="knop" href="#verhalen">Verhalen</a><a class="knop" href="#kaart">Kaart</a></div></div>
    <div id="wjdvak">${wistJeDat(vo)}</div>
    <div class="appkaart" id="appkaart" hidden>
      <h3>Zet het archief als app op je telefoon</h3>
      <p>Dan staat het bij je andere apps, opent het met een tik, werkt het ook zonder internet en blijven je eigen gegevens veel beter bewaard.</p>
      <button id="appknop" class="knop hoofd" hidden>Nu installeren</button>
      <p id="appuitleg" class="stil" hidden>Op Android: tik op de drie puntjes rechtsboven in de browser en kies <b>App installeren</b> of <b>Toevoegen aan startscherm</b>. Op een iPhone: tik onderin op het deelteken en kies <b>Zet op beginscherm</b>.</p>
    </div>
    ${eigen ? kwartier() : ''}
    ${mijnV.length ? `<h3>${eigen ? 'Verhalen over jouw voorouders' : 'Verhalen'}</h3><div class="vlijst">${mijnV.slice(0, 6).map(x => `<a class="vkaart" href="#verhaal-${esc(x.id)}"><img src="${esc(beeldVan(x.beeld)?.src || '')}" alt=""><span><b>${esc(x.titel)}</b><br>${esc(x.ondertitel)}</span></a>`).join('')}</div>` : ''}`;
  toonInstalleer();
}

$('#tab-welkom').addEventListener('click', e => {
  if (e.target.closest('#appknop')) return vraagInstalleren();
  const p = e.target.closest('[data-persoon]'); if (p) toonPersoon(p.dataset.persoon);
  if (e.target.closest('.wjdnog')) { const ik = P.get(begin); $('#wjdvak').innerHTML = wistJeDat(ik && !ik.afgeschermd ? new Map([...voorouders(begin)].filter(([, x]) => x.n > 0).map(([i, x]) => [i, x.n])) : null); }
});

/* ---------- tijdreis: oude topografische kaarten van het Kadaster ---------- */
const TIJDJAREN = [1815, 1850, 1868, 1870, 1880, 1890, 1900, 1910, 1920, 1925, 1930, 1935, 1940, 1945, 1950, 1960, 1970, 1980, 1990, 2000, 2010];
const inNL = ([la, lo]) => la > 50.7 && la < 53.6 && lo > 3.3 && lo < 7.25;
const naastJaar = j => TIJDJAREN.reduce((b, x) => Math.abs(x - j) < Math.abs(b - j) ? x : b, TIJDJAREN[0]);
let tijdKaart = null, tijdLaag = null, tijdBezig = null;
function laadProj() {
  return tijdBezig ??= laadLeaflet().then(() => new Promise((ok, fout) => {
    const s = document.createElement('script'); s.src = 'lib/proj4/proj4.js'; s.onerror = fout;
    s.onload = () => { const t = document.createElement('script'); t.src = 'lib/proj4/proj4leaflet.js'; t.onload = ok; t.onerror = fout; document.head.append(t); };
    document.head.append(s);
  }));
}
async function tijdreis(plaats, ll, jaarWens) {
  paneel(`<h2>Tijdreis: ${esc(plaats)}</h2><p>Zo zag de omgeving eruit op de topografische kaart van het Kadaster. Kies een ander jaar om te zien wat er veranderde.</p>
    <div class="rij"><label>Jaar <select id="tijdJaar">${TIJDJAREN.map(j => `<option${j === naastJaar(jaarWens) ? ' selected' : ''}>${j}</option>`).join('')}</select></label><button type="button" id="tijdTerug">Eerder</button><button type="button" id="tijdVerder">Later</button></div>
    <div id="tijdvak"><p class="stil">De kaart wordt geladen…</p></div>
    <p class="stil">Kaarten: Kadaster en Esri Nederland, via <a href="https://www.topotijdreis.nl/" target="_blank" rel="noopener">Topotijdreis</a>. Een kaart laat zien wat er tot dat jaar in kaart was gebracht.</p>`);
  try { await laadProj(); } catch { $('#tijdvak').innerHTML = '<p class="stil">De oude kaart kon niet worden geladen. Is er internet?</p>'; return; }
  const res = [3251.206502413005, 1625.6032512065026, 812.8016256032513, 406.40081280162565, 203.20040640081282, 101.60020320040641, 50.800101600203206, 25.400050800101603, 12.700025400050801, 6.350012700025401, 3.1750063500127004, 1.5875031750063502];
  const rd = new L.Proj.CRS('EPSG:28992', '+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 +x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.417,50.3319,465.552,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs', { resolutions: res, origin: [-30515500, 31112400] });
  $('#tijdvak').innerHTML = '';
  tijdKaart = L.map('tijdvak', { crs: rd, minZoom: 3, maxZoom: 11, scrollWheelZoom: false }).setView(ll, 9);
  L.circleMarker(ll, { radius: 9, color: '#f08a1c', weight: 4, fill: false }).addTo(tijdKaart);
  const zet = j => { tijdLaag?.remove(); tijdLaag = L.tileLayer(`https://tiles.arcgis.com/tiles/nSZVuSZjHpEZZbRo/arcgis/rest/services/Historische_tijdreis_${j}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 11, attribution: 'Kadaster, Esri Nederland' }).addTo(tijdKaart); };
  zet($('#tijdJaar').value);
  $('#tijdJaar').onchange = e => zet(e.target.value);
  const stap = d => { const s = $('#tijdJaar'); s.selectedIndex = Math.max(0, Math.min(s.options.length - 1, s.selectedIndex + d)); zet(s.value); };
  $('#tijdTerug').onclick = () => stap(-1); $('#tijdVerder').onclick = () => stap(1);
}
dlg.addEventListener('close', () => { tijdKaart?.remove(); tijdKaart = null; });


/* ---------- fotoalbums met QR-code: met de telefoon bladzijden scannen ---------- */
const SITE = 'https://endless1977.github.io/Foto-boom/';
const albums = () => { try { return JSON.parse(localStorage.albums || '[]'); } catch { return []; } };
const zetAlbums = l => { try { localStorage.albums = JSON.stringify(l); } catch {} };
const scanUrl = a => `${SITE}#scan:${a.id}:${encodeURIComponent(a.naam)}`;
function laadQr() { return window.qrcode ? Promise.resolve() : new Promise((ok, fout) => { const s = document.createElement('script'); s.src = 'lib/qrcode/qrcode.js'; s.onload = ok; s.onerror = fout; document.head.append(s); }); }
const qrSvg = (tekst, cel = 5) => { const q = qrcode(0, 'M'); q.addData(tekst); q.make(); return q.createSvgTag({ cellSize: cel, margin: 2, scalable: true }); };
async function toonAlbums() {
  await laadQr();
  const l = albums(), n = a => fotos.filter(f => f.album === a.id).length;
  paneel(`<h2>Fotoalbums</h2><p>Maak voor elk echt fotoalbum een QR-code en plak die voorin het album. Scan de code met je telefoon: dan opent een scanpagina voor dat album. Elke foto die je daar maakt, komt in dat album in je archief.</p>
    <form class="veld" id="albumNieuw"><label class="breed">Naam van het album<input name="naam" required placeholder="Bijvoorbeeld: Album oma Martha, rood"></label><label>Van wie<input name="van" placeholder="Bijvoorbeeld: mama"></label><label>Jaren<input name="jaren" placeholder="Bijvoorbeeld: 1950-1965"></label><div class="rij breed"><button class="hoofd">Album toevoegen</button></div></form>
    ${l.length ? `<div class="rij"><button type="button" id="qrPrint">Alle QR-codes afdrukken</button></div><div class="albumlijst">${l.map(a => `<div class="albumkaart"><div class="qr">${qrSvg(scanUrl(a))}</div><div><b>${esc(a.naam)}</b><br><span class="stil">${esc([a.van, a.jaren].filter(Boolean).join(', '))}</span><br>${n(a)} ${n(a) === 1 ? 'foto' : "foto's"}<div class="rij"><a class="knop" href="#scan:${esc(a.id)}:${encodeURIComponent(a.naam)}" data-sluit>Scannen op dit apparaat</a><button type="button" data-albumfoto="${esc(a.id)}" data-sluit>Bekijk foto's</button><button type="button" class="weg" data-albumweg="${esc(a.id)}">Verwijder</button></div></div></div>`).join('')}</div>` : '<p class="stil">Nog geen albums.</p>'}`);
  $('#albumNieuw').onsubmit = e => { e.preventDefault(); const d = new FormData(e.target); zetAlbums([...albums(), { id: nieuwId('a'), naam: d.get('naam').trim(), van: d.get('van').trim(), jaren: d.get('jaren').trim() }]); toonAlbums(); };
  $('#qrPrint')?.addEventListener('click', drukQr);
  dlg.querySelectorAll('[data-albumweg]').forEach(b => b.onclick = () => { if (confirm("Dit album uit de lijst halen? De foto's blijven in je archief.")) { zetAlbums(albums().filter(a => a.id !== b.dataset.albumweg)); toonAlbums(); } });
  dlg.querySelectorAll('[data-albumfoto]').forEach(b => b.onclick = () => { location.hash = 'fotos'; setTimeout(() => { $('#fotoFilter').value = 'a:' + b.dataset.albumfoto; tekenFotos(); }, 50); });
}
function drukQr() {
  const w = open('', '_blank'); if (!w) return alert('Je browser blokkeert het printvenster. Sta pop-ups toe voor deze site.');
  w.document.write(`<!doctype html><html lang="nl"><meta charset="utf-8"><title>QR-codes fotoalbums</title><style>body{font:14px/1.3 sans-serif;margin:10mm}main{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}div{border:1px dashed #999;padding:4mm;text-align:center;break-inside:avoid}svg{width:40mm;height:40mm}b{display:block;margin-top:2mm;font-size:15px}</style><main>${albums().map(a => `<div>${qrSvg(scanUrl(a))}<b>${esc(a.naam)}</b>${esc([a.van, a.jaren].filter(Boolean).join(', '))}<br><small>Scan om foto's toe te voegen</small></div>`).join('')}</main><script>onload=()=>print()<\/script></html>`);
  w.document.close();
}
let scanUrls = [];
function tekenScan(id, naamIn) {
  scanUrls.forEach(URL.revokeObjectURL); scanUrls = [];
  let a = albums().find(x => x.id === id);
  if (!a && id) { a = { id, naam: naamIn || 'Album' }; zetAlbums([...albums(), a]); } // album van een QR-code van een ander apparaat
  const el = $('#tab-scan'); if (!a) { el.innerHTML = '<h2>Scannen</h2><p>Scan de QR-code voorin een fotoalbum, of maak een album aan onder Foto\'s.</p>'; return; }
  const mijn = fotos.filter(f => f.album === a.id).sort((x, y) => (x.blz || 0) - (y.blz || 0));
  el.innerHTML = `<h2>${esc(a.naam)}</h2><p>Leg een bladzijde of foto plat neer, in goed licht en zonder flits. Maak dan de foto. Hij komt meteen in dit album.</p>
    <form class="veld scanveld"><label>Bladzijde<input name="blz" type="number" min="1" value="${(mijn.at(-1)?.blz || 0) + 1}"></label><label class="breed">Wat staat erop? (mag later)<input name="titel" placeholder="Bijvoorbeeld: oma Martha met de kinderen op het strand"></label>
    <label class="knop hoofd scanknop">Foto maken<input id="scanCam" type="file" accept="image/*" capture="environment" multiple></label></form>
    <p id="scanStand" class="stil">${mijn.length} ${mijn.length === 1 ? 'foto' : "foto's"} in dit album op dit apparaat.</p>
    <div class="scanrij">${mijn.slice(-12).reverse().map(f => { const u = URL.createObjectURL(f.klein); scanUrls.push(u); return `<button data-id="${esc(f.id)}"><img src="${u}" alt=""><span>blz. ${f.blz || '?'}</span></button>`; }).join('')}</div>
    <h3>Klaar met scannen?</h3><p>De foto's staan nu op deze telefoon. Stuur ze naar je computer en open het bestand daar onder Archief. Ze worden dan bij je archief gevoegd.</p><div class="rij"><button type="button" id="scanStuur" class="hoofd"${mijn.length ? '' : ' disabled'}>Stuur dit album naar mijn computer</button></div>`;
  el.querySelector('#scanCam').onchange = async e => {
    const d = new FormData(el.querySelector('form')); let blz = +d.get('blz') || 1; const titel = d.get('titel').trim(), lijst = [...e.target.files]; e.target.value = '';
    $('#scanStand').textContent = 'Bezig met opslaan…';
    for (const f of lijst) {
      try { const blob = new Blob([await f.arrayBuffer()], { type: f.type || 'image/jpeg' });
        const n = { id: nieuwId('f'), bestand: `${a.naam} blz ${blz}.jpg`.replace(/[^\w .\-]+/g, ''), blob, klein: await verklein(blob), titel: titel || `${a.naam}, bladzijde ${blz}`, jaar: a.jaren || '', plaats: '', personen: [], bron: `Fotoalbum: ${a.naam}${a.van ? `, van ${a.van}` : ''}`, achterop: '', album: a.id, albumnaam: a.naam, blz };
        if (await bewaar('fotos', n)) fotos.push(n); blz++; } catch { meld('Deze foto kon niet worden opgeslagen.'); }
    }
    tekenScan(a.id); stand();
  };
  el.querySelector('#scanStuur').onclick = async () => {
    const lijst = mijn.map(({ blob, klein, ...f }) => ({ ...f, type: blob.type, pad: `fotos/${f.id}.jpg` }));
    const j = { type: 'familiearchief', versie: 1, soort: 'albumscan', album: a, gemaakt: vandaag(), personen: [], taken: [], fotos: lijst };
    const zip = await Zip.maak([{ naam: 'archief.json', blob: new Blob([JSON.stringify(j, null, 1)]) }, ...lijst.map((f, i) => ({ naam: f.pad, blob: mijn[i].blob }))]);
    const naamZip = `album-${a.naam.replace(/[^\w\-]+/g, '_')}-${vandaag()}.zip`, file = new File([zip], naamZip, { type: 'application/zip' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: a.naam }); return; } catch (x) { if (x.name === 'AbortError') return; } }
    bewaarBestand(zip, naamZip);
  };
  el.querySelector('.scanrij').onclick = e => { const b = e.target.closest('[data-id]'); if (b) toonFoto(b.dataset.id); };
}


/* ---------- brieven en mails ---------- */
const brieven = () => { try { return JSON.parse(localStorage.brieven || '[]'); } catch { return []; } };
function tekenBrieven(zoek) {
  const el = $('#tab-brieven'), L = brieven();
  if (!L.length) { el.innerHTML = '<h2>Brieven en mails</h2><p>Er zitten geen brieven in deze zip.</p>'; return; }
  const q = (zoek ?? $('#briefzoek')?.value ?? '').toLowerCase().trim();
  const t = q ? L.filter(b => (b.onderwerp + ' ' + b.tekst + ' ' + b.vannaam + ' ' + b.datum).toLowerCase().includes(q)) : L;
  const nm = id => { const p = P.get(id); return p ? naam(p) : ''; };
  const wie = [...new Set(L.map(b => b.van))].map(nm).filter(Boolean);
  el.innerHTML = `<h2>Brieven en mails</h2><p>${L.length} berichten${wie.length ? ', van ' + wie.join(' en ') : ''}. Ze staan op volgorde van datum.</p>
    <label>Zoeken in de brieven <input id="briefzoek" type="search" value="${esc(q)}" placeholder="bijvoorbeeld: Elvis, Hijo, computer"></label>
    ${q ? `<p class="stil">${t.length} ${t.length === 1 ? 'bericht' : 'berichten'} gevonden.</p>` : ''}
    <div class="brieflijst">${t.map(b => `<article class="brief dicht" data-brief="${esc(b.id)}"><button class="open" type="button">Lees</button><h3>${esc(b.onderwerp)}</h3>
      <div class="kop">${esc(b.vannaam || nm(b.van))} &middot; ${esc(b.datum)}</div>
      <p class="inkijk">${esc(b.tekst.replace(/\s+/g, ' ').slice(0, 180))}</p>
      ${b.tekst.split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join('')}</article>`).join('')}</div>`;
  $('#briefzoek').oninput = e => { clearTimeout(window._bz); window._bz = setTimeout(() => tekenBrieven(e.target.value), 250); };
  el.querySelectorAll('.brief').forEach(c => c.querySelector('button.open').onclick = () => {
    c.classList.toggle('dicht'); c.querySelector('button.open').textContent = c.classList.contains('dicht') ? 'Lees' : 'Inklappen';
  });
}

function tab(n) {
  const m = n.match(/^verhaal-([\w-]+)(?::([\w-]+))?$/);
  if (n === 'verhalen' || m) { tekenVerhalen(m?.[1], m?.[2]); n = 'verhalen'; }
  briefTab();
  if (n === 'brieven') tekenBrieven();
  if (n === 'kaart') setTimeout(tekenKaart);
  const sc = n.match(/^scan:([\w-]+)(?::(.*))?$/); if (sc) { tekenScan(sc[1], decodeURIComponent(sc[2] || '')); n = 'scan'; }
  const band = n.match(/^band(?::([\w-]*):([\w-]*))?$/); if (band) { tekenBand(band[1] || undefined, band[2] || ''); n = 'band'; }
  if (!document.getElementById('tab-' + n)) n = 'welkom';
  if (n === 'welkom') tekenWelkom();
  document.querySelectorAll('main>section').forEach(s => s.hidden = s.id !== 'tab-' + n);
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === n ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (n === 'waaier') { const v = $('.waaiervak'); v.scrollLeft = (v.scrollWidth - v.clientWidth) / 2; }
  $('#boombalk').hidden = !['waaier', 'lijst'].includes(n);
}
document.querySelector('nav').addEventListener('click', e => { const t = e.target.dataset.tab; if (t) location.hash = t; });
addEventListener('hashchange', () => tab(location.hash.slice(1)));
$('#tab-lijst').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) toonPersoon(b.dataset.id); });
$('#terug').onclick = () => { midden = begin; teken(); };
$('#onbewezen').onchange = e => { metOnbewezen = e.target.checked; teken(); };
$('#zoekNaam').addEventListener('change', e => {
  const t = e.target.value.trim().toLowerCase(); if (!t) return;
  const p = [...P.values()].filter(p => !p.afgeschermd), met = q => (naam(q) + (jaren(q) ? ` (${jaren(q)})` : '')).toLowerCase();
  const r = p.find(q => met(q) === t) || p.find(q => met(q).includes(t)); if (r) { toonPersoon(r.id); e.target.value = ''; } else meld(`Niemand gevonden met de naam "${e.target.value}".`);
});
// Duurt de opslag lang, toon dan alvast het openbare deel.
const eerstBegin = begin;
const alvast = setTimeout(() => { fotos = [...(STAMBOOM.fotos || [])]; voegSamen(); teken(); tab(location.hash.slice(1)); begin = midden = eerstBegin; }, 700);
laad().then(() => {
  clearTimeout(alvast); teken(); tab(location.hash.slice(1));
  if (eigen.size && uitgave() !== (STAMBOOM.uitgave || '')) meld(`Op dit apparaat staat een oudere zip (uitgave ${uitgave() || 'onbekend'}). Open de nieuwste zip (uitgave ${STAMBOOM.uitgave}) onder Archief om alles te zien.`);
});
