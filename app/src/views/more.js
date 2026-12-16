import { App } from '@capacitor/app';
import { ic } from '../icons.js';
import { esc, $, initials, confirmSheet, native, sheet } from '../ui.js';
import { getStartup, setStartup } from './launch.js';
import { openSite } from '../open.js';

const LINKS = [
  ['Tableau de bord du registre', 'Tous les modules du site', 'gauge', 'menu_modules_regipilot.php'],
  ['Contrôles obligatoires', 'Obligations, dépôts de rapports, analyses IA', 'controls', 'controles_obligatoires.php'],
  ['Suivi des réserves (contrôles)', 'Import Excel, analyse, relances', 'reserves', 'admin_controles_reserves.php'],
  ['Prescriptions des commissions', 'Cockpit des commissions de sécurité', 'shield', 'commissions_reserves_globales.php'],
  ['Mes bâtiments', 'Fiches et données techniques', 'buildings', 'batiments.php'],
  ['Mon compte', 'Profil, sécurité, double authentification', 'user', 'compte.php'],
];

export function moreView(page, _p, { onLogout }) {
  const u = window.__user || {};
  page.innerHTML = `
    <div class="page-head"><h1>Plus</h1><p>Accès complet au registre, sans vous reconnecter.</p></div>
    <div class="section" style="margin-top:14px">
      <div class="card pad" style="display:flex;gap:14px;align-items:center">
        <div class="avatar" style="width:54px;height:54px;font-size:18px">${esc(initials(u.name))}</div>
        <div style="flex:1;min-width:0"><div style="font-weight:750;font-family:var(--font-display);font-size:17px">${esc(u.name || '')}</div>
          <div style="color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(u.email || '')}</div>
          <div style="margin-top:6px"><span class="pill st-cyan">${esc(u.profil ? 'Portail · ' + u.profil : u.role === 'admin' ? 'Administrateur' : u.role === 'superadmin' ? 'Super-administrateur' : 'Utilisateur')}</span></div></div>
      </div>
    </div>
    <div class="section">
      <div class="label">Registre complet</div>
      <div class="card" style="overflow:hidden">${LINKS.map(([t, s, i, p]) => `<button class="menu-row" data-path="${p}"><div class="ic">${ic(i)}</div><div class="body"><div class="t">${t}</div><div class="s">${s}</div></div>${ic('external')}</button>`).join('')}</div>
    </div>
    ${native ? '' : `<div class="section">
      <div class="label">Interface au démarrage</div>
      <div class="card" style="overflow:hidden">
        <button class="menu-row" data-startup><div class="ic">${ic('layers')}</div><div class="body"><div class="t">À l’ouverture de l’app</div><div class="s" data-startup-label></div></div>${ic('chevron')}</button>
      </div>
    </div>`}
    <div class="section">
      <div class="card" style="overflow:hidden">
        <button class="menu-row" data-logout><div class="ic" style="background:var(--late-bg);color:var(--late)">${ic('logout')}</div><div class="body"><div class="t" style="color:var(--late)">Se déconnecter</div><div class="s">Retire l’accès de cet appareil</div></div></button>
      </div>
    </div>
    <div class="foot-note" data-ver>RPilot · Prevention-360</div>`;
  const LABELS = { ask: 'Me demander à chaque fois', mobile: 'Toujours l’interface terrain', site: 'Toujours le registre complet' };
  const lbl = $('[data-startup-label]', page);
  if (lbl) lbl.textContent = LABELS[getStartup()];
  page.addEventListener('click', async (e) => {
    if (e.target.closest('[data-startup]')) {
      const cur = getStartup();
      const v = await sheet(`<h3>Au démarrage</h3><p>Interface ouverte depuis l’icône de l’écran d’accueil.</p>
        <div class="card" style="overflow:hidden">${Object.entries(LABELS).map(([k, t]) => `<button class="menu-row" data-v="${k}"><div class="body"><div class="t">${t}</div></div>${k === cur ? ic('ok') : ''}</button>`).join('')}</div>`);
      if (v) { setStartup(v); lbl.textContent = LABELS[v]; }
      return;
    }
    const l = e.target.closest('[data-path]');
    if (l) return openSite(l.dataset.path);
    if (e.target.closest('[data-logout]')) {
      if (await confirmSheet({ title: 'Se déconnecter ?', text: 'Vous devrez saisir à nouveau vos identifiants sur cet appareil.', ok: 'Se déconnecter', okClass: 'primary', icon: 'logout' })) onLogout();
    }
  });
  if (native) App.getInfo().then((i) => { $('[data-ver]', page).textContent = `RPilot ${i.version} (${i.build}) · Prevention-360`; }).catch(() => {});
}
