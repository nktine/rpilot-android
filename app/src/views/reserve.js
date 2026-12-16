import { Camera } from '@capacitor/camera';
import { ic } from '../icons.js';
import { esc, md, $, $$, el, fdate, skeletonList, errorState, toast, success, warn, tap, sheet, confirmSheet, compressImage, native } from '../ui.js';
import { get, post } from '../api.js';
import { pop, topbar, watchScroll, invalidate } from '../nav.js';
import { openDocument } from '../open.js';

const STATUS_LABEL = { nouvelle: 'Nouvelle', a_traiter: 'À traiter', en_cours: 'En cours', en_attente_validation: 'En attente de validation', levee: 'Levée', abandonnee: 'Abandonnée' };

export function reserveView(page, { id, report }) {
  const api = { dirty: false };
  let data = null, photos = [], progress = 0, priority = 'normale';
  const bar = topbar('Réserve');
  page.appendChild(bar);
  const body = document.createElement('div');
  page.appendChild(body);
  body.innerHTML = `<div class="section">${skeletonList(3, 110)}</div>`;

  async function load() {
    try {
      data = await get('reserve', { id });
      progress = data.reserve.progress; priority = data.reserve.priority; photos = [];
      render();
    } catch (e) { body.innerHTML = `<div class="section">${errorState(e.message)}</div>`; $('[data-retry]', body).onclick = load; }
  }

  function render() {
    const x = data.reserve;
    const editable = data.can_edit && !x.closed && !x.abandoned;
    $('.title', bar).textContent = 'Réserve ' + (x.numero ? 'n° ' + x.numero : '');
    body.innerHTML = `
      <div class="section" style="margin-top:8px">
        ${report ? `<div style="color:var(--muted);font-size:13px;font-weight:600;margin:0 4px 10px">${esc(report.title)} · ${esc(report.building)}</div>` : ''}
        <div class="card pad">
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
            <span class="pill ${x.closed ? 'st-ok' : x.abandoned ? 'st-none' : 'st-cyan'}">${STATUS_LABEL[x.status] || esc(x.status)}</span>
            ${x.overdue ? '<span class="pill st-late">Échue</span>' : ''}
            ${x.recurrent ? '<span class="pill plain st-soon">Récurrente</span>' : ''}
            ${x.page ? `<span class="pill plain st-none">p. ${esc(x.page)}</span>` : ''}
          </div>
          <div class="block-text">${md(x.text || x.title)}</div>
          ${x.actions ? `<div class="label" style="margin-top:16px">Actions à mener</div><div class="block-text">${md(x.actions)}</div>` : ''}
          ${(x.due || x.assignee) ? `<div style="display:flex;gap:16px;margin-top:16px;font-size:13.5px;color:var(--text-2)">
            ${x.due ? `<span>${ic('calendar')} ${fdate(x.due)}</span>` : ''}${x.assignee ? `<span>${ic('user')} ${esc(x.assignee)}</span>` : ''}</div>` : ''}
        </div>
      </div>
      ${editable ? `
      <div class="section">
        <div class="label">Priorité</div>
        <div class="seg" data-prio>
          <button data-p="normale" class="${priority !== 'haute' && priority !== 'critique' ? 'on' : ''}">Normale</button>
          <button data-p="haute" class="high ${priority === 'haute' || priority === 'critique' ? 'on' : ''}">${ic('flag')} Haute</button>
        </div>
      </div>
      <div class="section">
        <div style="display:flex;justify-content:space-between;align-items:baseline"><div class="label">Avancement</div><b data-pv style="font-family:var(--font-display);color:#0b8794">${progress}%</b></div>
        <input type="range" min="0" max="90" step="10" value="${Math.min(progress, 90)}" style="--p:${Math.min(progress, 90) / 0.9}%" data-range>
      </div>
      <div class="section">
        <div class="label">Constat sur place</div>
        <textarea class="ta" data-comment placeholder="Travaux réalisés, intervenant, observations…"></textarea>
        <div class="thumbs" style="margin-top:12px" data-thumbs></div>
      </div>
      <div class="section" style="display:grid;gap:10px">
        <button class="btn success" data-lift data-label="Lever la réserve">${ic('check')} Lever la réserve</button>
        <button class="btn subtle" data-save data-label="Enregistrer le suivi">${ic('message')} Enregistrer le suivi</button>
      </div>` : !data.can_edit ? `<div class="section"><div class="card pad" style="color:var(--muted);font-size:14px">${ic('lock')} Votre profil est en consultation seule.</div></div>` : ''}
      ${data.files.length ? `<div class="section"><div class="label">Justificatifs</div><div class="card" style="overflow:hidden">
        ${data.files.map((f) => `<button class="file-row" data-file="${f.id}" data-mime="${esc(f.mime)}" data-name="${esc(f.name)}">
          <div class="ic" style="width:38px;height:38px;border-radius:11px;display:grid;place-items:center;background:#eef3fa;color:var(--navy-700)">${ic(f.mime.startsWith('image/') ? 'images' : 'file')}</div>
          <div style="flex:1;min-width:0"><div style="font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.name)}</div><div style="font-size:12px;color:var(--muted)">${esc(f.description)} · ${fdate(f.date)}</div></div>${ic('chevron')}</button>`).join('')}
      </div></div>` : ''}
      ${data.history.length ? `<div class="section"><div class="label">Historique</div><div class="card pad"><div class="timeline">
        ${data.history.map((h) => `<div class="tl ${h.status === 'levee' ? 'levee' : ''}"><div class="who">${esc(h.by)} · ${fdate(h.date)}${h.status ? ' · ' + esc(STATUS_LABEL[h.status] || h.status) : ''}${h.progress !== null && h.status !== 'levee' ? ' · ' + h.progress + '%' : ''}</div>${h.comment ? `<div class="what">${esc(h.comment)}</div>` : ''}</div>`).join('')}
      </div></div></div>` : ''}`;
    if (editable) wireEditor();
  }

  function renderThumbs() {
    const t = $('[data-thumbs]', body);
    if (!t) return;
    t.innerHTML = photos.map((p, i) => `<div class="thumb"><img src="${p.data}" alt=""><button data-rm="${i}" aria-label="Retirer">${ic('x')}</button></div>`).join('')
      + (photos.length < 4 ? `<button class="thumb add" data-add>${ic('camera')}</button>` : '');
  }

  function wireEditor() {
    renderThumbs();
    const range = $('[data-range]', body);
    range.addEventListener('input', () => {
      progress = +range.value; range.style.setProperty('--p', (progress / 0.9) + '%');
      $('[data-pv]', body).textContent = progress + '%';
    });
    range.addEventListener('change', tap);
    $('[data-prio]', body).addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      tap(); priority = b.dataset.p;
      $$('[data-p]', body).forEach((x) => x.classList.toggle('on', x === b));
    });
    $('[data-thumbs]', body).addEventListener('click', async (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { photos.splice(+rm.dataset.rm, 1); renderThumbs(); return; }
      if (e.target.closest('[data-add]')) addPhoto();
    });
    $('[data-lift]', body).onclick = lift;
    $('[data-save]', body).onclick = save;
  }

  async function addPhoto() {
    const src = await sheet(`<h3>Ajouter une photo</h3><p>Joignez une preuve de la levée ou de l’avancement.</p>
      <div style="display:grid;gap:10px"><button class="btn primary" data-v="camera">${ic('camera')} Prendre une photo</button>
      <button class="btn ghost" data-v="gallery">${ic('images')} Choisir dans la galerie</button></div>`);
    if (!src) return;
    try {
      let paths = [];
      if (!native) {
        paths = await pickFileWeb(src === 'camera', 4 - photos.length);
      } else if (src === 'camera') {
        const r = await Camera.takePhoto({ quality: 80, targetWidth: 1800, targetHeight: 1800, correctOrientation: true, saveToGallery: false });
        if (r.webPath) paths = [r.webPath];
      } else {
        const r = await Camera.chooseFromGallery({ allowMultipleSelection: true, limit: 4 - photos.length, quality: 80 });
        paths = (r.results || []).map((m) => m.webPath).filter(Boolean);
      }
      for (const p of paths.slice(0, 4 - photos.length)) {
        photos.push({ name: `photo_${Date.now()}.jpg`, data: await compressImage(p) });
      }
      renderThumbs();
    } catch (e) {
      if (!/cancel/i.test(String(e?.message || e))) toast("Impossible d'ajouter la photo.", 'error');
    }
  }

  function payload() {
    return { id, comment: $('[data-comment]', body).value.trim(), photos };
  }
  const busy = (btn, on) => { btn.disabled = on; btn.innerHTML = on ? '<span class="spin"></span>' : (btn === $('[data-lift]', body) ? ic('check') + ' ' : ic('message') + ' ') + btn.dataset.label; };

  async function lift() {
    const ok = await confirmSheet({ title: 'Lever cette réserve ?', text: photos.length ? `La réserve sera marquée comme levée avec ${photos.length} photo(s) jointe(s).` : 'La réserve sera marquée comme levée. Vous pouvez joindre une photo avant de confirmer.', ok: 'Oui, lever la réserve', okClass: 'success' });
    if (!ok) return;
    const btn = $('[data-lift]', body); busy(btn, true);
    try {
      const p = payload();
      if (priority !== data.reserve.priority) await post('reserve/update', { id, priority });
      await post('reserve/lift', p);
      success(); invalidate(); toast('Réserve levée');
      setTimeout(() => pop(), 350);
    } catch (e) { warn(); toast(e.message, 'error'); busy(btn, false); }
  }

  async function save() {
    const p = payload();
    const body2 = { ...p };
    if (priority !== data.reserve.priority) body2.priority = priority;
    if (progress !== data.reserve.progress) body2.progress = progress;
    if (!body2.comment && !body2.photos.length && body2.priority === undefined && body2.progress === undefined) { toast('Aucune modification à enregistrer.', 'error'); return; }
    const btn = $('[data-save]', body); busy(btn, true);
    try {
      await post('reserve/update', body2);
      success(); invalidate(); toast('Suivi enregistré');
      await load();
    } catch (e) { warn(); toast(e.message, 'error'); busy(btn, false); }
  }

  body.addEventListener('click', (e) => {
    const f = e.target.closest('[data-file]');
    if (f) openDocument({ id: f.dataset.file }, f.dataset.name, f.dataset.mime);
  });
  watchScroll(page, bar);
  load();
  return api;
}

function pickFileWeb(camera, max) {
  return new Promise((res) => {
    const i = el(`<input type="file" accept="image/*" ${camera ? 'capture="environment"' : 'multiple'}>`);
    i.onchange = () => res([...i.files].slice(0, max).map((f) => URL.createObjectURL(f)));
    i.click();
  });
}
