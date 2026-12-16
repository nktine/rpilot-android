import { ic } from '../icons.js';
import { esc, $, fdate, STATUS, skeletonList, errorState, emptyState, tap } from '../ui.js';
import { get } from '../api.js';
import { push, topbar, watchScroll } from '../nav.js';
import { reserveItem } from '../components.js';
import { openDocument, openSite } from '../open.js';

export function reportView(page, { id }) {
  const api = { dirty: false, onShow() { if (this.dirty) { this.dirty = false; load(true); } } };
  let data = null, filter = 'open';
  const bar = topbar('Rapport de contrôle', { light: false });
  page.appendChild(bar);
  const body = document.createElement('div');
  page.appendChild(body);
  body.innerHTML = `<div class="detail-hero"><div class="sk" style="height:70px;opacity:.15"></div></div><div class="section">${skeletonList(4)}</div>`;

  async function load() {
    try { data = await get('report', { id }); render(); }
    catch (e) { body.innerHTML = `<div class="section">${errorState(e.message)}</div>`; $('[data-retry]', body).onclick = () => load(); }
  }

  function render() {
    const r = data.report, st = STATUS[r.status];
    const res = data.reserves;
    const open = res.filter((x) => !x.closed && !x.abandoned);
    const done = res.filter((x) => x.closed);
    const high = open.filter((x) => x.priority === 'haute' || x.priority === 'critique').length;
    const total = res.filter((x) => !x.abandoned).length;
    const pct = total ? Math.round(100 * done.length / total) : 100;
    const shown = filter === 'open' ? open : filter === 'done' ? done : res;
    body.innerHTML = `
      <div class="detail-hero">
        <div class="kicker">${ic('building')} ${esc(r.building)}${r.etab ? ' · ' + esc(r.etab) : ''}</div>
        <h1>${esc(r.title)}</h1>
        ${r.subtitle ? `<div class="sub">${esc(r.subtitle)}</div>` : ''}
        <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
          <span class="pill ${st.cls}">${st.label}</span>
          ${r.days !== null ? `<span class="pill plain" style="background:rgba(255,255,255,.12);color:#fff">${ic('calendar')} ${r.days < 0 ? 'Échue le ' : 'Échéance '}${fdate(r.due)}</span>` : ''}
        </div>
      </div>
      <div class="section" style="margin-top:16px">
        <div class="facts card">
          <div class="fact"><span>Date du contrôle</span><b>${fdate(r.date)}</b></div>
          <div class="fact"><span>Périodicité</span><b>${r.months ? r.months + ' mois' : 'Sans échéance'}</b></div>
          <div class="fact"><span>Organisme</span><b>${esc(r.organisme || '—')}</b></div>
          <div class="fact"><span>N° de rapport</span><b>${esc(r.report_no || '—')}</b></div>
          ${r.equipment ? `<div class="fact wide"><span>Équipement</span><b>${esc(r.equipment)}</b></div>` : ''}
        </div>
        <div style="display:grid;grid-template-columns:${r.has_file ? '1fr 1fr' : '1fr'};gap:10px;margin-top:12px">
          ${r.has_file ? `<button class="btn ghost small" style="width:100%" data-pdf>${ic('file')} Rapport PDF</button>` : ''}
          <button class="btn ghost small" style="width:100%" data-site>${ic('external')} Sur le site</button>
        </div>
        ${r.superseded ? `<div style="color:var(--muted);font-size:12.5px;margin:10px 4px 0">${ic('layers')} Remplace ${r.superseded} rapport(s) précédent(s) du même contrôle.</div>` : ''}
      </div>
      <div class="section">
        <div class="section-title"><h2>Réserves</h2>${total ? `<span style="font-weight:700;color:#0b8794">${pct}% levées</span>` : ''}</div>
        ${total ? `<div class="card pad" style="margin-bottom:12px">
          <div style="display:flex;gap:18px">
            ${mini('Au départ', total)}${mini('Restantes', open.length, open.length ? 'var(--high)' : 'var(--ok)')}${mini('Priorité haute', high, high ? 'var(--high)' : '')}
          </div>
          <div class="bar" style="margin-top:14px"><i style="width:${pct}%"></i></div>
        </div>
        <div class="chips" style="padding:0 0 10px">${[['open', 'À lever', open.length], ['done', 'Levées', done.length], ['all', 'Toutes', res.length]]
          .map(([k, l, n]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${l}<span class="n">${n}</span></button>`).join('')}</div>
        ${shown.length ? `<div class="list">${shown.map(reserveItem).join('')}</div>` : emptyState(filter === 'open' ? 'Toutes les réserves sont levées' : 'Aucune réserve', '', 'check')}`
        : emptyState(r.reserves.none_declared ? 'Aucune réserve' : 'Aucune réserve enregistrée', r.reserves.none_declared ? 'Ce rapport a été déclaré sans réserve.' : 'Ajoutez ou analysez les réserves depuis le site.', 'check')}
      </div>`;
  }
  const mini = (l, n, color = '') => `<div><div style="font-family:var(--font-display);font-weight:800;font-size:24px;${color ? 'color:' + color : ''}">${n}</div><div style="font-size:12px;color:var(--muted);font-weight:600">${l}</div></div>`;

  body.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]');
    if (f) { tap(); filter = f.dataset.f; render(); return; }
    if (e.target.closest('[data-pdf]')) return openDocument({ report: id }, 'Rapport ' + (data.report.report_no || id));
    if (e.target.closest('[data-site]')) return openSite('controle_reserves.php?id=' + id);
    const rv = e.target.closest('[data-reserve]');
    if (rv) push('reserve', { id: +rv.dataset.reserve, report: data.report });
  });
  watchScroll(page, bar);
  load();
  return api;
}
