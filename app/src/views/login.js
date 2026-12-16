import { ic } from '../icons.js';
import { esc, el, $, tap, success, warn, initials } from '../ui.js';
import { post, saveSession, API } from '../api.js';
import { Capacitor } from '@capacitor/core';

const DEVICE = Capacitor.getPlatform() === 'android' ? 'Application Android' : 'Navigateur';

export function loginView(container, onDone) {
  container.innerHTML = '';
  const root = el(`<div class="login">
    <div class="login-top">
      <img class="mark" src="./logo-mark-light.png" alt="">
      <img class="word" src="./logo-word-light.png" alt="RPilot">
      <p>Vos contrôles réglementaires et vos réserves, toujours sous la main.</p>
    </div>
    <div class="login-sheet"></div>
  </div>`);
  container.appendChild(root);
  const sheetEl = $('.login-sheet', root);
  let pending = null;

  const errBox = (m) => (m ? `<div class="err">${ic('alertCircle')}<div>${esc(m)}</div></div>` : '');
  const busy = (btn, on) => { btn.disabled = on; btn.innerHTML = on ? '<span class="spin"></span>' : btn.dataset.label; };

  function stepCredentials(error = '', email = '') {
    sheetEl.innerHTML = `<h2>Connexion</h2><div class="hint">Utilisez vos identifiants du registre.</div>${errBox(error)}
      <form autocomplete="on">
        <label class="field"><span>Adresse e-mail</span><div class="input">${ic('mail')}<input name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" required value="${esc(email)}" placeholder="vous@exemple.fr"></div></label>
        <label class="field"><span>Mot de passe</span><div class="input">${ic('lock')}<input name="password" type="password" autocomplete="current-password" required placeholder="••••••••"><button type="button" class="eye" aria-label="Afficher">${ic('eye')}</button></div></label>
        <button class="btn primary" style="margin-top:10px" data-label="Se connecter">Se connecter</button>
      </form>
      <div style="text-align:center;margin-top:18px"><button class="link" data-forgot>Mot de passe oublié ?</button></div>`;
    const f = $('form', sheetEl);
    const pw = f.password;
    $('.eye', f).onclick = () => { pw.type = pw.type === 'password' ? 'text' : 'password'; $('.eye', f).innerHTML = ic(pw.type === 'password' ? 'eye' : 'eyeOff'); };
    $('[data-forgot]', sheetEl).onclick = () => window.__openSite?.('forgot_password.php', true);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('.btn', f); busy(btn, true); tap();
      try {
        const r = await post('login', { email: f.email.value.trim(), password: pw.value, device: DEVICE });
        handle(r);
      } catch (er) { warn(); stepCredentials(er.message, f.email.value); }
    };
  }

  function stepChoose(r) {
    pending = r.pending;
    sheetEl.innerHTML = `<h2>Choisissez un espace</h2><div class="hint">Plusieurs comptes utilisent cette adresse.</div>
      ${r.accounts.map((a) => `<button class="card account-card pressable" data-uid="${a.id}"><div class="avatar">${esc(initials(a.name))}</div>
        <div style="flex:1;min-width:0"><b>${esc(a.name)}</b><div style="color:var(--muted);font-size:13px">${esc([a.societe, a.profil || a.role].filter(Boolean).join(' · '))}</div></div>${ic('chevron')}</button>`).join('')}
      <button class="link" data-back style="margin-top:8px">← Retour</button>`;
    sheetEl.onclick = async (e) => {
      if (e.target.closest('[data-back]')) { sheetEl.onclick = null; return stepCredentials(); }
      const b = e.target.closest('[data-uid]'); if (!b) return;
      sheetEl.onclick = null; tap();
      try { handle(await post('login/choose', { pending, user_id: +b.dataset.uid, device: DEVICE })); }
      catch (er) { stepCredentials(er.message); }
    };
  }

  function step2fa(r, error = '') {
    pending = r.pending;
    const isMail = r.method === 'email';
    sheetEl.innerHTML = `<h2>Vérification</h2>
      <div class="hint">${isMail ? `Un code a été envoyé à <b>${esc(r.email)}</b>.` : 'Saisissez le code de votre application d’authentification.'}</div>
      ${errBox(error || (isMail && r.sent === false ? "L'e-mail n'a pas pu être envoyé. Réessayez dans un instant." : ''))}
      <div class="otp">${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" maxlength="1" autocomplete="${i ? 'off' : 'one-time-code'}">`).join('')}</div>
      <button class="btn primary" data-label="Valider">Valider</button>
      <div style="display:flex;justify-content:space-between;margin-top:18px">
        <button class="link" data-back>← Retour</button>
        ${isMail ? '<button class="link" data-resend>Renvoyer le code</button>' : '<button class="link" data-backup>Code de secours</button>'}
      </div>`;
    const inputs = [...sheetEl.querySelectorAll('.otp input')];
    const code = () => inputs.map((i) => i.value).join('');
    const btn = $('.btn', sheetEl);
    const submit = async (c = code()) => {
      if (c.length < 6) return;
      busy(btn, true);
      try { handle(await post('login/2fa', { pending, code: c, device: DEVICE })); }
      catch (er) { warn(); if (er.code === 'pending') stepCredentials(er.message); else step2fa(r, er.message); }
    };
    inputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        const v = inp.value.replace(/\D/g, '');
        if (v.length > 1) { v.split('').slice(0, 6 - i).forEach((d, k) => { inputs[i + k].value = d; }); }
        else inp.value = v;
        const next = inputs.find((x) => !x.value);
        (next || inputs[5]).focus();
        if (code().length === 6) submit();
      });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !inp.value && i) inputs[i - 1].focus(); });
    });
    setTimeout(() => inputs[0].focus(), 250);
    btn.onclick = () => submit();
    $('[data-back]', sheetEl).onclick = () => stepCredentials();
    const rs = $('[data-resend]', sheetEl);
    if (rs) rs.onclick = async () => { try { await post('login/resend', { pending }); step2fa({ ...r, sent: true }); } catch (er) { step2fa(r, er.message); } };
    const bk = $('[data-backup]', sheetEl);
    if (bk) bk.onclick = () => {
      sheetEl.querySelector('.otp').outerHTML = `<label class="field" style="margin:6px 0 18px"><span>Code de secours</span><div class="input">${ic('lock')}<input class="bk" autocapitalize="characters" placeholder="XXXX-XXXX"></div></label>`;
      btn.onclick = () => submit($('.bk', sheetEl).value.trim());
      bk.remove();
    };
  }

  async function handle(r) {
    if (r.step === 'choose') return stepChoose(r);
    if (r.step === '2fa') return step2fa(r);
    if (r.step === 'done') {
      success();
      await saveSession(r.token, r.user);
      onDone(r.user);
    }
  }

  stepCredentials();
}
export { API };
