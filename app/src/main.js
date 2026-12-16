import './style.css';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Network } from '@capacitor/network';
import { loadSession, clearSession, saveSession, post, get, setAuthLostHandler } from './api.js';
import { initNav, switchTab, push, back } from './nav.js';
import { native, toast } from './ui.js';
import { openSite } from './open.js';
import { loginView } from './views/login.js';
import { homeView } from './views/home.js';
import { controlsView } from './views/controls.js';
import { reservesView } from './views/reserves.js';
import { buildingsView, buildingView } from './views/buildings.js';
import { reportView } from './views/report.js';
import { reserveView } from './views/reserve.js';
import { moreView } from './views/more.js';
import { chooseInterface, getStartup, SITE_HOME } from './views/launch.js';

const app = document.getElementById('app');
window.__openSite = openSite;

async function logout(silent = false) {
  try { await post('logout', {}); } catch {}
  await clearSession();
  window.__user = null;
  if (!silent) toast('Vous êtes déconnecté');
  showLogin();
}

function showLogin() {
  loginView(app, (user) => { window.__user = user; showApp(); });
}

function showApp() {
  initNav(app, {
    home: homeView,
    controls: controlsView,
    reserves: reservesView,
    buildings: buildingsView,
    more: (page, p) => moreView(page, p, { onLogout: () => logout() }),
    report: reportView,
    reserve: reserveView,
    building: buildingView,
  });
  switchTab('home');
  // Rafraîchit le profil en arrière-plan
  get('me').then((r) => { window.__user = r.user; }).catch(() => {});
}

setAuthLostHandler(() => {
  if (!window.__user) return;
  window.__user = null;
  clearSession().then(() => { toast('Session expirée, reconnectez-vous.', 'error'); showLogin(); });
});

async function boot() {
  if (native) {
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    App.addListener('backButton', () => { if (!back()) App.minimizeApp(); });
    Network.addListener('networkStatusChange', (s) => { if (!s.connected) toast('Connexion perdue — mode hors ligne', 'error'); });
  }
  if (!native) {
    // Version web : choix de l'interface au lancement depuis l'écran d'accueil (start_url ?launch=1).
    const q = new URLSearchParams(location.search);
    if (q.has('launch')) {
      history.replaceState(null, '', location.pathname);
      const pref = getStartup();
      if (pref === 'site') { location.replace(SITE_HOME); return; }
      if (pref === 'ask') await chooseInterface(app);
    }
  }
  let user = await loadSession();
  if (!user && !native) {
    // Venu du site déjà connecté : récupère un jeton sans redemander les identifiants.
    try { const r = await post('session', { device: 'Application web' }); if (r.token) { await saveSession(r.token, r.user); user = r.user; } } catch {}
  }
  if (user) { window.__user = user; showApp(); } else showLogin();
  if (native) setTimeout(() => SplashScreen.hide({ fadeOutDuration: 300 }).catch(() => {}), 150);
}
boot();

// Version web (iPhone, navigateur) : coquille disponible hors ligne et installable.
if (!native && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
