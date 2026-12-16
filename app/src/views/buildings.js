import { ic } from '../icons.js';
import { esc, $, skeletonList, errorState, emptyState, offlineBanner, pullToRefresh, animateRings, ring, scoreColor, STATUS, tap } from '../ui.js';
import { get } from '../api.js';
import { push, topbar, watchScroll } from '../nav.js';
import { buildingCard, controlItem } from '../components.js';
import { openSite } from '../open.js';

export function buildingsView(page) {
  const api = { dirty: false, onShow() { if (this.dirty) { this.dirty = false; load(true); } } };
  let data = null, q = '';
  page.innerHTML = `<div class="page-head"><h1>Bâtiments</h1><p>État réglementaire par site.</p></div>
    <div class="search">${ic('search')}<input type="search" placeholder="Rechercher un bâtiment…"></div>
    <div class="section" style="margin-top:12px" data-list>${skeletonList(5, 104)}</div>`;
  const list = $('[data-list]', page);
  $('.search input', page).addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); render(); });

  async function load(silent) {
    if (!silent) list.innerHTML = skeletonList(5, 104);
    try { data = await get('buildings'); render(); }
    catch (e) { list.innerHTML = errorState(e.message); $('[data-retry]', list).onclick = () => load(); }
  }
  function render() {
    const bs = data.buildings.filter((b) => !q || (b.name + ' ' + b.activity + ' ' + b.exploitation).toLowerCase().includes(q));
    list.innerHTML = (data.stale ? offlineBanner() : '') + (bs.length
      ? `<div class="list">${bs.map((b) => buildingCard(b, 'bcard bcard-full')).join('')}</div>`
      : emptyState('Aucun bâtiment', q ? 'Aucun résultat.' : 'Aucun bâtiment n’est rattaché à votre compte.', 'buildings'));
    animateRings(list);
  }
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-building]'); if (b) push('building', { id: +b.dataset.building }); });
  pullToRefresh(page, () => load(true));
  load();
  return api;
}

export function buildingView(page, { id }) {
  const api = { dirty: false, onShow() { if (this.dirty) { this.dirty = false; load(); } } };
  let data = null, filter = 'all';
  const bar = topbar('Bâtiment', { light: false });
  page.appendChild(bar);
  const body = document.createElement('div');
  page.appendChild(body);
  body.innerHTML = `<div class="detail-hero"><div class="sk" style="height:70px;opacity:.15"></div></div><div class="section">${skeletonList(4)}</div>`;

  async function load() {
    try { data = await get('building', { id }); render(); }
    catch (e) { body.innerHTML = `<div class="section">${errorState(e.message)}</div>`; $('[data-retry]', body).onclick = load; }
  }
  function render() {
    const b = data.building, c = data.controls, r = data.reserves;
    $('.title', bar).textContent = b.name;
    const reps = filter === 'all' ? data.reports : data.reports.filter((x) => x.status === filter);
    body.innerHTML = `
      <div class="detail-hero" style="display:flex;gap:16px;align-items:center">
        <div class="ring sm">${ring(c.compliance, 88, 9, scoreColor(c.compliance)).replace('class="track"', 'class="track" style="stroke:rgba(255,255,255,.12)"')}
          <div class="lbl"><b style="font-size:21px;color:#fff">${c.compliance === null ? '—' : c.compliance + '%'}</b><span style="color:rgba(255,255,255,.6)">à jour</span></div></div>
        <div style="flex:1;min-width:0"><h1 style="margin:0;font-size:21px">${esc(b.name)}</h1>
          <div class="sub">${c.total} contrôle(s) · ${r.open} réserve(s) à lever</div></div>
      </div>
      ${b.facts.length ? `<div class="section" style="margin-top:16px"><div class="facts card">${b.facts.map((f, i) => `<div class="fact ${b.facts.length % 2 && i === b.facts.length - 1 ? 'wide' : ''}"><span>${esc(f.label)}</span><b>${esc(f.value)}</b></div>`).join('')}</div></div>` : ''}
      ${b.etablissements.length ? `<div class="section"><div class="label">Établissements rattachés</div><div class="card" style="overflow:hidden">${b.etablissements.map((e) => `<div class="menu-row"><div class="ic">${ic('building')}</div><div class="body"><div class="t">${esc(e.nom)}</div><div class="s">${esc([e.activite, e.categorie_erp ? 'cat. ' + e.categorie_erp : '', e.type_exploitation].filter(Boolean).join(' · '))}</div></div></div>`).join('')}</div></div>` : ''}
      <div class="section">
        <div class="section-title"><h2>Contrôles</h2><button data-site>Tableau complet ${ic('external')}</button></div>
        <div class="chips" style="padding:0 0 10px">${[['all', 'Tous', c.total], ['late', STATUS.late.label, c.late], ['soon', STATUS.soon.label, c.soon], ['ok', STATUS.ok.label, c.ok]]
          .map(([k, l, n]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${l}<span class="n">${n}</span></button>`).join('')}</div>
        ${reps.length ? `<div class="list">${reps.map((x) => controlItem(x, { showBuilding: false })).join('')}</div>` : emptyState('Rien à afficher', 'Aucun contrôle pour ce filtre.', 'controls')}
      </div>`;
    animateRings(body);
  }
  body.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]');
    if (f) { tap(); filter = f.dataset.f; render(); return; }
    if (e.target.closest('[data-site]')) return openSite('controles_obligatoires.php?batiment_id=' + id);
    const rp = e.target.closest('[data-report]');
    if (rp) push('report', { id: +rp.dataset.report });
  });
  watchScroll(page, bar);
  load();
  return api;
}
