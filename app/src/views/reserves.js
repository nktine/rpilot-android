import { ic } from '../icons.js';
import { $, skeletonList, errorState, emptyState, offlineBanner, pullToRefresh, tap } from '../ui.js';
import { get } from '../api.js';
import { push } from '../nav.js';
import { reportReservesItem } from '../components.js';

export function reservesView(page, params = {}) {
  const api = { dirty: false, onShow() { if (this.dirty) { this.dirty = false; load(true); } } };
  let data = null, filter = params.filter || 'open';

  page.innerHTML = `
    <div class="page-head"><h1>Levée des réserves</h1><p>Par rapport en vigueur : combien au départ, combien restent.</p></div>
    <div class="section" style="margin-top:14px" data-summary></div>
    <div class="chips" style="margin-top:14px" data-chips></div>
    <div class="section" style="margin-top:12px" data-list>${skeletonList(5, 112)}</div>`;
  const list = $('[data-list]', page), chips = $('[data-chips]', page), summary = $('[data-summary]', page);

  async function load(silent) {
    if (!silent) list.innerHTML = skeletonList(5, 112);
    try { data = await get('reports'); render(); }
    catch (e) { list.innerHTML = errorState(e.message); $('[data-retry]', list).onclick = () => load(); }
  }

  function render() {
    const rs = data.reports;
    const t = rs.reduce((a, r) => ({ total: a.total + r.reserves.total, open: a.open + r.reserves.open, high: a.high + r.reserves.high }), { total: 0, open: 0, high: 0 });
    const pct = t.total ? Math.round(100 * (t.total - t.open) / t.total) : 100;
    summary.innerHTML = `<div class="card pad">
      <div style="display:flex;justify-content:space-between;align-items:flex-end">
        <div><div class="label" style="margin:0">Avancement global</div>
          <div style="font-family:var(--font-display);font-weight:800;font-size:30px;letter-spacing:-.03em;margin-top:4px">${t.total - t.open}<span style="color:var(--muted);font-size:16px"> / ${t.total} levées</span></div></div>
        <div style="font-family:var(--font-display);font-weight:800;font-size:22px;color:#0b8794">${pct}%</div>
      </div>
      <div class="bar" style="margin-top:12px;height:10px"><i style="width:0" data-w="${pct}"></i></div>
    </div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const i = summary.querySelector('[data-w]'); if (i) i.style.width = i.dataset.w + '%'; }));
    const cnt = { open: rs.filter((r) => r.reserves.open).length, high: rs.filter((r) => r.reserves.high).length, done: rs.filter((r) => !r.reserves.open).length, all: rs.length };
    chips.innerHTML = [['open', 'À lever'], ['high', 'Priorité haute'], ['done', 'Terminés'], ['all', 'Tous']]
      .map(([k, l]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${l}<span class="n">${cnt[k]}</span></button>`).join('');
    let shown = rs;
    if (filter === 'open') shown = rs.filter((r) => r.reserves.open);
    if (filter === 'high') shown = rs.filter((r) => r.reserves.high);
    if (filter === 'done') shown = rs.filter((r) => !r.reserves.open);
    list.innerHTML = (data.stale ? offlineBanner() : '') + (shown.length
      ? `<div class="list">${shown.map(reportReservesItem).join('')}</div>`
      : emptyState(filter === 'done' ? 'Rien de terminé pour l’instant' : 'Aucune réserve à lever', filter === 'done' ? '' : 'Bravo, tout est traité sur ce filtre.', filter === 'done' ? 'reserves' : 'check'));
  }

  chips.addEventListener('click', (e) => { const f = e.target.closest('[data-f]'); if (f) { tap(); filter = f.dataset.f; render(); } });
  list.addEventListener('click', (e) => { const r = e.target.closest('[data-report]'); if (r) push('report', { id: +r.dataset.report, tab: 'reserves' }); });

  pullToRefresh(page, () => load(true));
  load();
  return api;
}
