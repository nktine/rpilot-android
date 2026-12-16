import { ic } from '../icons.js';
import { esc, cap, $, ring, animateRings, scoreColor, skeletonList, errorState, offlineBanner, pullToRefresh, plural, initials } from '../ui.js';
import { get } from '../api.js';
import { push, switchTab, setBadge } from '../nav.js';
import { controlItem, buildingCard } from '../components.js';

export function homeView(page) {
  const api = { dirty: false, onShow() { if (this.dirty) { this.dirty = false; load(true); } } };
  const user = window.__user || {};
  const hour = new Date().getHours();
  const hello = hour < 5 || hour >= 18 ? 'Bonsoir' : 'Bonjour';

  page.innerHTML = `
    <section class="hero">
      <div class="hero-top">
        <div class="brand"><img class="mark" src="./logo-mark-light.png" alt=""><img class="word" src="./logo-word-light.png" alt="RPilot"></div>
        <button class="icon-btn" data-profile aria-label="Compte"><b style="font-family:var(--font-display);font-size:14px">${esc(initials(user.name))}</b></button>
      </div>
      <div class="hello">${hello},</div>
      <h1>${esc(cap(user.prenom || user.name || ''))}</h1>
      <div class="sub" data-sub>${esc(user.societe || 'Pilotage réglementaire')}</div>
    </section>
    <div data-body>${loadingTpl()}</div>`;
  $('[data-profile]', page).onclick = () => switchTab('more');
  const body = $('[data-body]', page);

  async function load(silent = false) {
    if (!silent) body.innerHTML = loadingTpl();
    try {
      const [d, b] = await Promise.all([get('dashboard'), get('buildings')]);
      render(d, b);
    } catch (e) {
      body.innerHTML = `<div class="overlap"><div class="card">${errorState(e.message)}</div></div>`;
      $('[data-retry]', body).onclick = () => load();
    }
  }

  function render(d, b) {
    const c = d.controls, r = d.reserves;
    setBadge('controls', c.late);
    setBadge('reserves', r.high);
    $('[data-sub]', page).textContent = `${plural(d.buildings, 'bâtiment suivi', 'bâtiments suivis')} · ${plural(c.total, 'contrôle', 'contrôles')}`;
    body.innerHTML = `
      ${d.stale ? offlineBanner() : ''}
      <div class="overlap">
        <div class="card score">
          <div class="ring">${ring(c.compliance, 104, 11, scoreColor(c.compliance))}<div class="lbl"><b>${c.compliance === null ? '—' : c.compliance + '%'}</b><span>à jour</span></div></div>
          <div class="score-legend">
            ${legend('late', 'En retard', c.late)}${legend('soon', 'À prévoir (60 j)', c.soon)}${legend('ok', 'À jour', c.ok)}
          </div>
        </div>
      </div>
      <div class="section">
        <div class="kpis">
          <button class="card kpi dark pressable" data-go="reserves">
            <div class="kpi-ic">${ic('reserves')}</div>
            <div class="kpi-num">${r.open}<small>/ ${r.total}</small></div>
            <div class="kpi-lbl">Réserves à lever sur ${plural(r.reports_with_open, 'rapport', 'rapports')}</div>
          </button>
          <button class="card kpi pressable" data-go="reserves-high">
            <div class="kpi-ic" style="background:var(--high-bg);color:var(--high)">${ic('flag')}</div>
            <div class="kpi-num" style="color:${r.high ? 'var(--high)' : 'inherit'}">${r.high}</div>
            <div class="kpi-lbl">Réserves en priorité haute${r.overdue ? ` · <b style="color:var(--late)">${r.overdue} échues</b>` : ''}</div>
          </button>
        </div>
      </div>
      <div class="section">
        <div class="section-title"><h2>À traiter en priorité</h2><button data-go="controls">Tout voir ${ic('chevron')}</button></div>
        ${d.urgent.length
          ? `<div class="list">${d.urgent.slice(0, 5).map((x) => controlItem(x)).join('')}</div>`
          : `<div class="card pad" style="display:flex;gap:14px;align-items:center"><div class="ic" style="width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:var(--ok-bg);color:var(--ok)">${ic('shield')}</div><div><b>Aucune échéance proche</b><div style="color:var(--muted);font-size:13.5px">Tous vos contrôles sont à jour pour les 60 prochains jours.</div></div></div>`}
      </div>
      ${b.buildings.length ? `<div class="section" style="padding:0">
        <div class="section-title" style="padding:0 20px 10px"><h2>Vos bâtiments</h2><button data-go="buildings">Tous ${ic('chevron')}</button></div>
        <div class="hscroll">${b.buildings.slice().sort((x, y) => (y.controls.late - x.controls.late) || (y.open_reserves - x.open_reserves)).map((x) => buildingCard(x)).join('')}</div>
      </div>` : ''}
      <div class="foot-note">Mis à jour ${new Date(d.generated_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · tirez vers le bas pour actualiser</div>`;
    animateRings(body);
  }

  const legend = (k, label, n) => `<div class="legend-row"><span class="dot" style="background:var(--${k})"></span>${label}<b>${n}</b></div>`;

  body.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) return g.dataset.go === 'reserves-high' ? switchTab('reserves', { filter: 'high' }) : switchTab(g.dataset.go);
    const rep = e.target.closest('[data-report]');
    if (rep) return push('report', { id: +rep.dataset.report });
    const bd = e.target.closest('[data-building]');
    if (bd) return push('building', { id: +bd.dataset.building });
  });

  pullToRefresh(page, () => load(true));
  load();
  return api;
}

function loadingTpl() {
  return `<div class="overlap"><div class="sk" style="height:140px;border-radius:22px"></div></div>
    <div class="section"><div class="kpis"><div class="sk" style="height:128px;border-radius:22px"></div><div class="sk" style="height:128px;border-radius:22px"></div></div></div>
    <div class="section">${skeletonList(3)}</div>`;
}
