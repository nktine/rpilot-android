import { ic } from './icons.js';
import { esc, plain, fdate, STATUS, ring, scoreColor } from './ui.js';

const ICON_BG = { late: 'var(--late-bg)', soon: 'var(--soon-bg)', ok: 'var(--ok-bg)', none: 'var(--none-bg)' };
const ICON_FG = { late: 'var(--late)', soon: 'var(--soon)', ok: 'var(--ok)', none: 'var(--none)' };
const ICON = { late: 'alert', soon: 'hourglass', ok: 'shield', none: 'file' };

export function controlItem(r, { showBuilding = true } = {}) {
  const st = STATUS[r.status];
  const right = r.status === 'none'
    ? `<span class="pill ${st.cls}">${st.label}</span>`
    : `<div class="days c-${r.status}">${r.days < 0 ? '−' : ''}${fmtDays(r.days)}<small>${r.days < 0 ? 'de retard' : 'restants'}</small></div>`;
  const sub = [showBuilding ? r.building + (r.etab ? ' · ' + r.etab : '') : (r.etab || ''), r.equipment].filter(Boolean).join(' · ');
  return `<button class="card item pressable" data-report="${r.id}">
    <div class="ic" style="background:${ICON_BG[r.status]};color:${ICON_FG[r.status]}">${ic(ICON[r.status])}</div>
    <div class="body">
      <div class="t">${esc(r.title)}</div>
      <div class="s">${esc(sub || r.subtitle || r.organisme || '')}</div>
      <div class="meta">${r.due ? `<span class="pill plain st-none">${ic('calendar')} ${fdate(r.due)}</span>` : ''}
        ${r.reserves.open ? `<span class="pill st-high">${r.reserves.open} réserve${r.reserves.open > 1 ? 's' : ''}</span>` : ''}</div>
    </div>
    <div class="right">${right}</div>
  </button>`;
}

function fmtDays(d) {
  const a = Math.abs(d);
  if (a >= 365) return (a / 365).toFixed(a >= 730 ? 0 : 1).replace('.', ',') + ' an' + (a >= 730 ? 's' : '');
  if (a >= 60) return Math.round(a / 30) + ' mois';
  return a + ' j';
}

export function reportReservesItem(r) {
  const x = r.reserves;
  const done = x.open === 0;
  return `<button class="card item pressable" data-report="${r.id}" style="align-items:stretch">
    <div class="ic" style="background:${done ? 'var(--ok-bg)' : x.high ? 'var(--high-bg)' : 'var(--cyan-soft)'};color:${done ? 'var(--ok)' : x.high ? 'var(--high)' : '#0b8794'}">${ic(done ? 'check' : 'reserves')}</div>
    <div class="body">
      <div class="t">${esc(r.title)}</div>
      <div class="s">${esc(r.building)}${r.organisme ? ' · ' + esc(r.organisme) : ''} · ${fdate(r.date)}</div>
      <div style="display:flex;align-items:center;gap:10px;margin-top:10px">
        <div class="bar" style="flex:1"><i style="width:${x.progress}%"></i></div>
        <b style="font-size:12.5px;font-family:var(--font-display)">${x.progress}%</b>
      </div>
      <div class="meta">
        ${done ? '<span class="pill st-ok">Toutes levées</span>' : `<span class="pill st-cyan">${x.open} restante${x.open > 1 ? 's' : ''} / ${x.total}</span>`}
        ${x.high ? `<span class="pill st-high">${x.high} priorité haute</span>` : ''}
        ${x.overdue ? `<span class="pill st-late">${x.overdue} échue${x.overdue > 1 ? 's' : ''}</span>` : ''}
      </div>
    </div>
  </button>`;
}

export function reserveItem(x) {
  const high = x.priority === 'haute' || x.priority === 'critique';
  return `<button class="card res-item pressable ${x.closed || x.abandoned ? 'closed' : ''}" data-reserve="${x.id}">
    <div class="num">${x.closed ? ic('ok') : esc(x.numero || '•')}</div>
    <div class="body" style="flex:1;min-width:0">
      <div class="t clamp3">${esc(plain(x.title))}</div>
      <div class="meta" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        ${x.closed ? `<span class="pill st-ok">Levée${x.done_at ? ' le ' + fdate(x.done_at, false) : ''}</span>`
          : x.abandoned ? '<span class="pill st-none">Abandonnée</span>'
          : `${high ? `<span class="pill st-high">Priorité ${esc(x.priority)}</span>` : '<span class="pill st-none">Normale</span>'}
             ${x.progress > 0 ? `<span class="pill st-cyan">${x.progress}%</span>` : ''}
             ${x.overdue ? '<span class="pill st-late">Échue</span>' : x.due ? `<span class="pill plain st-none">${ic('calendar')} ${fdate(x.due, false)}</span>` : ''}
             ${x.recurrent ? '<span class="pill plain st-soon">Récurrente</span>' : ''}`}
      </div>
    </div>
    <span class="chev">${ic('chevron')}</span>
  </button>`;
}

export function buildingCard(b, cls = 'bcard') {
  const c = b.controls;
  return `<button class="card ${cls} pressable" data-building="${b.id}">
    <div class="bh">
      <div class="mini-ring">${ring(c.compliance, 46, 6, scoreColor(c.compliance))}<b>${c.compliance === null ? '—' : c.compliance + '%'}</b></div>
      <div style="min-width:0;flex:1"><div class="bn" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(b.name)}</div>
      <div class="bs">${esc([b.type, b.category ? 'cat. ' + b.category : '', b.activity].filter(Boolean).join(' · ') || 'Bâtiment')}</div></div>
      ${cls.includes('bcard-full') ? `<span class="chev">${ic('chevron')}</span>` : ''}
    </div>
    <div class="bstats">
      ${c.late ? `<span class="pill st-late">${c.late} en retard</span>` : ''}
      ${c.soon ? `<span class="pill st-soon">${c.soon} à prévoir</span>` : ''}
      ${c.total && !c.late && !c.soon ? '<span class="pill st-ok">Tout est à jour</span>' : ''}
      ${!c.total ? '<span class="pill st-none">Aucun rapport</span>' : ''}
      ${b.open_reserves ? `<span class="pill st-high">${b.open_reserves} réserve${b.open_reserves > 1 ? 's' : ''}</span>` : ''}
    </div>
  </button>`;
}
