import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { ic } from './icons.js';

export const native = Capacitor.isNativePlatform();

/* ---------------------------------------------------------------- Texte */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const md = (v) => esc(v).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\s)\*(\S[^*]*?\S)\*(?=\s|$|[.,;:])/g, '$1<em>$2</em>');
export const plain = (v) => String(v ?? '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
export const cap = (v) => { const s = String(v ?? ''); return s.charAt(0).toUpperCase() + s.slice(1); };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export function fdate(iso, withYear = true) {
  if (!iso) return '—';
  const d = new Date(String(iso).replace(' ', 'T'));
  if (isNaN(d)) return '—';
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + (withYear ? ' ' + d.getFullYear() : '');
}
export function relDays(days) {
  if (days === null || days === undefined) return '';
  const a = Math.abs(days);
  const unit = a >= 60 ? Math.round(a / 30) + ' mois' : a + ' j';
  if (days < 0) return 'Retard ' + unit;
  if (days === 0) return "Aujourd'hui";
  return 'Dans ' + unit;
}
export const STATUS = {
  late: { label: 'En retard', cls: 'st-late', color: 'var(--late)' },
  soon: { label: 'À prévoir', cls: 'st-soon', color: 'var(--soon)' },
  ok: { label: 'À jour', cls: 'st-ok', color: 'var(--ok)' },
  none: { label: 'Sans échéance', cls: 'st-none', color: 'var(--none)' },
};
export const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
export const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('');

/* ---------------------------------------------------------------- Graphiques */
export function ring(pct, size = 104, stroke = 11, color = 'var(--cyan)') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const off = pct === null ? c : c * (1 - pct / 100);
  return `<svg viewBox="0 0 ${size} ${size}"><circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
    <circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c}" data-off="${off}"/></svg>`;
}
export function animateRings(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => $$('circle.val', root).forEach((c) => { c.style.strokeDashoffset = c.dataset.off; })));
}
export const scoreColor = (p) => (p === null ? '#cbd5e1' : p >= 90 ? 'var(--ok)' : p >= 70 ? 'var(--cyan)' : p >= 50 ? 'var(--soon)' : 'var(--late)');

/* ---------------------------------------------------------------- Retours haptiques */
export const tap = () => native && Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
export const success = () => native && Haptics.notification({ type: NotificationType.Success }).catch(() => {});
export const warn = () => native && Haptics.notification({ type: NotificationType.Warning }).catch(() => {});

/* ---------------------------------------------------------------- Toasts */
export function toast(msg, type = 'ok') {
  const t = el(`<div class="toast ${type}"><div class="ti">${ic(type === 'error' ? 'alertCircle' : 'check')}</div><div>${esc(msg)}</div></div>`);
  document.getElementById('app').appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, 2800);
}

/* ---------------------------------------------------------------- Feuilles modales */
let openSheet = null;
export function sheet(html, { onMount } = {}) {
  return new Promise((resolve) => {
    const w = el(`<div class="sheet-wrap"><div class="sheet-backdrop"></div><div class="sheet"><div class="grab"></div>${html}</div></div>`);
    const close = (v) => {
      if (!w.isConnected) return;
      w.classList.add('closing');
      setTimeout(() => w.remove(), 250);
      openSheet = null;
      resolve(v);
    };
    w.querySelector('.sheet-backdrop').onclick = () => close(null);
    w.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { tap(); close(b.dataset.v); } });
    document.getElementById('app').appendChild(w);
    openSheet = close;
    onMount?.(w, close);
  });
}
export function closeSheet() { if (openSheet) { openSheet(null); return true; } return false; }

export function confirmSheet({ title, text, ok = 'Confirmer', okClass = 'primary', icon = 'check' }) {
  return sheet(`<h3>${esc(title)}</h3><p>${esc(text)}</p>
    <div style="display:grid;gap:10px"><button class="btn ${okClass}" data-v="ok">${ic(icon)} ${esc(ok)}</button>
    <button class="btn ghost" data-v="cancel">Annuler</button></div>`).then((v) => v === 'ok');
}

/* ---------------------------------------------------------------- Squelettes / états */
export const skeletonList = (n = 4, h = 78) => `<div class="list">${Array.from({ length: n }, () => `<div class="sk" style="height:${h}px;border-radius:20px"></div>`).join('')}</div>`;
export const emptyState = (title, text, icon = 'check') => `<div class="empty"><div class="ei">${ic(icon)}</div><h3>${esc(title)}</h3><div>${esc(text)}</div></div>`;
export const errorState = (msg) => `<div class="empty"><div class="ei" style="background:var(--late-bg);color:var(--late)">${ic('offline')}</div><h3>Chargement impossible</h3><div>${esc(msg)}</div><button class="btn subtle small" style="margin-top:16px" data-retry>${ic('refresh')} Réessayer</button></div>`;
export const offlineBanner = () => `<div class="offline">${ic('offline')} Hors ligne — dernières données enregistrées</div>`;

/* ---------------------------------------------------------------- Tirer pour actualiser */
export function pullToRefresh(page, onRefresh) {
  const ptr = el(`<div class="ptr"><div class="pi">${ic('refresh')}</div></div>`);
  page.prepend(ptr);
  let y0 = null, dy = 0, busy = false;
  page.addEventListener('touchstart', (e) => { if (page.scrollTop <= 0 && !busy) y0 = e.touches[0].clientY; }, { passive: true });
  page.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0 && page.scrollTop <= 0) { ptr.style.transition = 'none'; ptr.style.height = Math.min(70, dy * 0.45) + 'px'; ptr.querySelector('svg').style.transform = `rotate(${dy * 2}deg)`; }
  }, { passive: true });
  page.addEventListener('touchend', async () => {
    if (y0 === null) return;
    y0 = null; ptr.style.transition = '';
    if (dy * 0.45 > 56) {
      busy = true; tap(); ptr.style.height = '58px'; ptr.classList.add('loading');
      try { await onRefresh(); } finally { busy = false; ptr.classList.remove('loading'); ptr.style.height = '0'; }
    } else ptr.style.height = '0';
    dy = 0;
  });
}

/* ---------------------------------------------------------------- Image -> JPEG compressé */
export async function compressImage(src, max = 1800, quality = 0.82) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
