import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export const SITE = 'https://registre.prevention-360.fr';
const native = Capacitor.isNativePlatform();
// En aperçu navigateur : ?api=http://hote/api/mobile/ ou même origine.
const params = new URLSearchParams(location.search);
export const API = native ? SITE + '/api/mobile/' : (params.get('api') || '/api/mobile/');

let token = null;
let onAuthLost = () => {};
export const setAuthLostHandler = (fn) => { onAuthLost = fn; };

export async function loadSession() {
  const t = await Preferences.get({ key: 'token' });
  const u = await Preferences.get({ key: 'user' });
  token = t.value || null;
  return token ? (u.value ? JSON.parse(u.value) : {}) : null;
}
export async function saveSession(t, user) {
  token = t;
  await Preferences.set({ key: 'token', value: t });
  await Preferences.set({ key: 'user', value: JSON.stringify(user) });
}
export async function clearSession() {
  token = null;
  const keys = (await Preferences.keys()).keys;
  await Promise.all(keys.map((key) => Preferences.remove({ key })));
}
export const getToken = () => token;

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

async function raw(method, route, { query = {}, body } = {}) {
  const qs = new URLSearchParams({ r: route, ...query }).toString();
  const url = API + (API.includes('?') ? '&' : '?') + qs;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (token) headers['X-Mobile-Token'] = token;
  let status, data;
  try {
    if (native) {
      const res = await CapacitorHttp.request({ method, url, headers, data: body, connectTimeout: 15000, readTimeout: 45000 });
      status = res.status;
      data = typeof res.data === 'string' ? safeJson(res.data) : res.data;
    } else {
      const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
      status = res.status;
      data = safeJson(await res.text());
    }
  } catch (e) {
    throw new ApiError('Connexion impossible. Vérifiez votre réseau.', 0, 'network');
  }
  if (!data || typeof data !== 'object') throw new ApiError('Réponse inattendue du serveur.', status, 'server');
  if (status === 401 && data.code === 'auth') { onAuthLost(); }
  if (!data.ok) throw new ApiError(data.error || 'Erreur', status, data.code);
  return data;
}
const safeJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

/** GET avec cache hors ligne : renvoie aussi `stale` si les données viennent du cache. */
export async function get(route, query = {}) {
  const key = 'c:' + route + ':' + JSON.stringify(query);
  try {
    const data = await raw('GET', route, { query });
    Preferences.set({ key, value: JSON.stringify(data) }).catch(() => {});
    return data;
  } catch (e) {
    if (e.code === 'network') {
      const c = await Preferences.get({ key });
      if (c.value) return { ...JSON.parse(c.value), stale: true };
    }
    throw e;
  }
}
export const post = (route, body) => raw('POST', route, { body });
export const fileUrl = (query) => API + (API.includes('?') ? '&' : '?') + new URLSearchParams({ r: 'file', ...query }).toString();
