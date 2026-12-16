import { ic } from '../icons.js';
import { el, $, tap } from '../ui.js';

/** Préférence d'interface au démarrage (version web uniquement) : 'ask' | 'mobile' | 'site'. */
const KEY = 'rpilot.startup';
export const SITE_HOME = '/menu_modules_regipilot.php';
export const getStartup = () => { try { return localStorage.getItem(KEY) || 'ask'; } catch { return 'ask'; } };
export const setStartup = (v) => { try { localStorage.setItem(KEY, v); } catch {} };

/** Écran de choix : résout 'mobile' (l'app continue) ou redirige vers le registre complet. */
export function chooseInterface(container) {
  return new Promise((resolve) => {
    container.innerHTML = '';
    const root = el(`<div class="login launch">
      <div class="login-top">
        <img class="mark" src="./logo-mark-light.png" alt="">
        <img class="word" src="./logo-word-light.png" alt="RPilot">
        <p>Quelle interface voulez-vous ouvrir ?</p>
      </div>
      <div class="login-sheet">
        <button class="card choice pressable" data-c="mobile">
          <div class="choice-ic" style="background:linear-gradient(135deg,#12c7d6,#0097a7);color:#fff">${ic('reserves')}</div>
          <div class="choice-body"><b>Terrain</b><span>Contrôles en retard, levée des réserves avec photo, pensé pour le téléphone.</span></div>
          ${ic('chevron')}
        </button>
        <button class="card choice pressable" data-c="site">
          <div class="choice-ic" style="background:linear-gradient(135deg,var(--navy-700),var(--navy-900));color:#fff">${ic('gauge')}</div>
          <div class="choice-body"><b>Registre complet</b><span>Toutes les pages du site : dépôts, analyses IA, commissions, administration.</span></div>
          ${ic('chevron')}
        </button>
        <label class="remember"><input type="checkbox" data-remember> Se souvenir de mon choix</label>
        <div class="hint" style="margin:6px 0 0;text-align:center;font-size:12.5px">Modifiable ensuite dans « Plus » ou depuis le site.</div>
      </div>
    </div>`);
    container.appendChild(root);
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      tap();
      if ($('[data-remember]', root).checked) setStartup(b.dataset.c);
      if (b.dataset.c === 'site') { location.href = SITE_HOME; return; }
      resolve('mobile');
    });
  });
}
