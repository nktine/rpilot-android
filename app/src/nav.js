import { ic } from './icons.js';
import { el, $, $$, tap, closeSheet } from './ui.js';

/**
 * Navigation : 5 onglets + pile de pages poussées (glissement natif).
 * Une vue = fonction (page, ctx) qui remplit l'élément `page` et peut renvoyer { refresh, onShow }.
 */
const TABS = [
  { id: 'home', label: 'Accueil', icon: 'home' },
  { id: 'controls', label: 'Contrôles', icon: 'controls' },
  { id: 'reserves', label: 'Réserves', icon: 'reserves' },
  { id: 'buildings', label: 'Bâtiments', icon: 'buildings' },
  { id: 'more', label: 'Plus', icon: 'more' },
];

const state = { views: {}, tab: 'home', roots: {}, stack: [], tabbar: null, container: null, params: {} };

export function initNav(container, views) {
  state.views = views;
  state.container = container;
  container.innerHTML = '';
  const stack = el('<div class="stack"></div>');
  container.appendChild(stack);
  state.stackEl = stack;
  state.roots = {}; state.stack = [];
  state.tabbar = el(`<nav class="tabbar">${TABS.map((t) => `<button class="tab" data-tab="${t.id}">${ic(t.icon)}<span>${t.label}</span></button>`).join('')}</nav>`);
  state.tabbar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tap();
    if (b.dataset.tab === state.tab && !state.stack.length) {
      const r = state.roots[state.tab];
      r?.el.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    switchTab(b.dataset.tab);
  });
  container.appendChild(state.tabbar);
}

export function setBadge(tab, n) {
  const b = state.tabbar?.querySelector(`[data-tab="${tab}"]`);
  if (!b) return;
  let s = b.querySelector('.badge');
  if (!n) { s?.remove(); return; }
  if (!s) { s = el('<span class="badge"></span>'); b.appendChild(s); }
  s.textContent = n > 99 ? '99+' : n;
}

export function switchTab(id, params = {}) {
  // Ferme les pages poussées
  state.stack.forEach((p) => p.el.remove());
  state.stack = [];
  state.tab = id;
  state.params[id] = params;
  $$('.tab', state.tabbar).forEach((t) => t.classList.toggle('on', t.dataset.tab === id));
  state.tabbar.classList.remove('hidden');
  Object.entries(state.roots).forEach(([k, r]) => { r.el.style.display = k === id ? '' : 'none'; });
  let root = state.roots[id];
  if (!root || Object.keys(params).length) {
    root?.el.remove();
    const page = el('<div class="page fade"></div>');
    state.stackEl.appendChild(page);
    root = state.roots[id] = { el: page, api: null };
    root.api = state.views[id](page, params) || null;
  } else {
    root.el.classList.remove('fade'); void root.el.offsetWidth; root.el.classList.add('fade');
    root.api?.onShow?.();
  }
}

export function push(viewName, params = {}) {
  tap();
  const below = state.stack.length ? state.stack[state.stack.length - 1].el : state.roots[state.tab]?.el;
  const page = el('<div class="page pushed enter"></div>');
  state.stackEl.appendChild(page);
  below?.classList.remove('undim'); below?.classList.add('dim');
  state.tabbar.classList.add('hidden');
  const entry = { el: page, api: null, below };
  state.stack.push(entry);
  entry.api = state.views[viewName](page, params) || null;
  page.addEventListener('animationend', () => page.classList.remove('enter'), { once: true });
}

export function pop() {
  const top = state.stack.pop();
  if (!top) return false;
  top.el.classList.add('leave');
  top.below?.classList.remove('dim'); top.below?.classList.add('undim');
  setTimeout(() => { top.el.remove(); top.below?.classList.remove('undim'); }, 290);
  if (!state.stack.length) state.tabbar.classList.remove('hidden');
  const now = state.stack.length ? state.stack[state.stack.length - 1] : state.roots[state.tab];
  now?.api?.onShow?.();
  return true;
}

/** Bouton retour Android : feuille > page poussée > onglet Accueil > sortie. */
export function back() {
  if (closeSheet()) return true;
  if (pop()) return true;
  if (state.tab !== 'home') { switchTab('home'); return true; }
  return false;
}

/** Marque les données comme modifiées : les vues racines se rafraîchiront à l'affichage. */
export function invalidate() {
  Object.values(state.roots).forEach((r) => { if (r.api) r.api.dirty = true; });
  state.stack.forEach((p) => { if (p.api) p.api.dirty = true; });
}

export function topbar(title, { light = true, actions = '' } = {}) {
  const t = el(`<header class="topbar ${light ? 'light' : ''}"><button class="back" aria-label="Retour">${ic('back')}</button><div class="title">${title}</div>${actions}</header>`);
  t.querySelector('.back').onclick = () => { tap(); pop(); };
  return t;
}
export function watchScroll(page, bar) {
  page.addEventListener('scroll', () => bar.classList.toggle('scrolled', page.scrollTop > 6), { passive: true });
}
export const currentTab = () => state.tab;
export { $ };
