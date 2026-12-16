import { ic } from '../icons.js';
import { esc, $, skeletonList, errorState, emptyState, offlineBanner, pullToRefresh, sheet, tap } from '../ui.js';
import { get } from '../api.js';
import { push } from '../nav.js';
import { controlItem } from '../components.js';

const FILTERS = [
  ['all', 'Tous'], ['late', 'En retard'], ['soon', 'À prévoir'], ['ok', 'À jour'], ['none', 'Sans échéance'],
];

export function controlsView(page, params = {}) {
  const api = { dirty: false, onShow() { if (this.dirty) { this.dirty = false; load(true); } } };
  let data = null, filter = params.filter || 'all', q = '', building = params.building || null, buildings = [];

  page.innerHTML = `
    <div class="page-head"><h1>Contrôles</h1><p>Le dernier rapport de chaque contrôle fait foi.</p></div>
    <div class="search">${ic('search')}<input type="search" placeholder="Installation, organisme, n° de rapport…" enterkeyhint="search"></div>
    <div class="chips" data-chips></div>
    <div class="section" style="margin-top:12px" data-list>${skeletonList(6)}</div>`;
  const list = $('[data-list]', page), chips = $('[data-chips]', page);
  $('.search input', page).addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); renderList(); });

  async function load(silent) {
    if (!silent) list.innerHTML = skeletonList(6);
    try {
      const [d, b] = await Promise.all([get('controls'), get('buildings')]);
      data = d; buildings = b.buildings;
      renderChips(); renderList();
    } catch (e) {
      list.innerHTML = errorState(e.message);
      $('[data-retry]', list).onclick = () => load();
    }
  }

  function scoped() { return data.reports.filter((r) => !building || r.building_id === building); }

  function renderChips() {
    const rs = scoped();
    const n = (k) => (k === 'all' ? rs.length : rs.filter((r) => r.status === k).length);
    const bName = building ? (buildings.find((b) => b.id === building)?.name || 'Bâtiment') : 'Tous les bâtiments';
    chips.innerHTML = `<button class="chip ${building ? 'on' : ''}" data-bfilter>${ic('buildings')} ${esc(bName)}</button>` +
      FILTERS.map(([k, l]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${l}<span class="n">${n(k)}</span></button>`).join('');
  }

  function renderList() {
    if (!data) return;
    let rs = scoped();
    if (filter !== 'all') rs = rs.filter((r) => r.status === filter);
    if (q) rs = rs.filter((r) => [r.title, r.subtitle, r.building, r.organisme, r.report_no, r.equipment, r.etab].join(' ').toLowerCase().includes(q));
    list.innerHTML = (data.stale ? offlineBanner() : '') + (rs.length
      ? `<div class="list">${rs.map((r) => controlItem(r, { showBuilding: !building })).join('')}</div>`
      : emptyState(filter === 'late' ? 'Aucun retard' : 'Aucun contrôle', q ? 'Aucun résultat pour cette recherche.' : 'Rien à afficher pour ce filtre.', filter === 'late' ? 'shield' : 'search'));
  }

  chips.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-f]');
    if (f) { tap(); filter = f.dataset.f; renderChips(); renderList(); return; }
    if (e.target.closest('[data-bfilter]')) {
      const v = await sheet(`<h3>Filtrer par bâtiment</h3><p>Affichez les contrôles d’un seul site.</p>
        <div class="card" style="overflow:hidden">
          <button class="menu-row" data-v="0"><div class="ic">${ic('layers')}</div><div class="body"><div class="t">Tous les bâtiments</div></div>${!building ? ic('ok') : ''}</button>
          ${buildings.map((b) => `<button class="menu-row" data-v="${b.id}"><div class="ic">${ic('building')}</div><div class="body"><div class="t">${esc(b.name)}</div><div class="s">${b.controls.total} contrôle(s) · ${b.controls.late} en retard</div></div>${building === b.id ? ic('ok') : ''}</button>`).join('')}
        </div>`);
      if (v === null) return;
      building = +v || null;
      renderChips(); renderList();
    }
  });
  list.addEventListener('click', (e) => {
    const r = e.target.closest('[data-report]');
    if (r) push('report', { id: +r.dataset.report });
  });

  pullToRefresh(page, () => load(true));
  load();
  return api;
}
