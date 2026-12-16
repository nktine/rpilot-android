import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileOpener } from '@capawesome-team/capacitor-file-opener';
import { InAppBrowser, DefaultWebViewOptions, ToolbarPosition } from '@capacitor/inappbrowser';
import { post, fileUrl, getToken, SITE } from './api.js';
import { native, toast } from './ui.js';

/** Ouvre une page du site, déjà connecté (lien à usage unique). */
export async function openSite(path = 'menu_modules_regipilot.php', isPublic = false) {
  let url = SITE + '/' + path.replace(/^\//, '');
  if (!isPublic) {
    try { url = (await post('sso', { path })).url; }
    catch (e) { toast(e.message, 'error'); return; }
  }
  if (!native) { window.open(url, '_blank'); return; }
  try {
    await InAppBrowser.openInWebView({
      url,
      options: {
        ...DefaultWebViewOptions,
        showURL: false,
        showToolbar: true,
        showNavigationButtons: true,
        toolbarPosition: ToolbarPosition.TOP,
        closeButtonText: 'Fermer',
        android: { ...DefaultWebViewOptions.android, hardwareBack: true, allowZoom: false, pauseMedia: true },
      },
    });
  } catch {
    await InAppBrowser.openInSystemBrowser({ url }).catch(() => toast("Impossible d'ouvrir le site.", 'error'));
  }
}

/** Télécharge un document protégé puis l'ouvre dans la visionneuse du téléphone. */
const EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/zip': 'zip' };
export async function openDocument(query, name = 'document', mime = 'application/pdf') {
  const url = fileUrl(query);
  if (!native) {
    const r = await fetch(url, { headers: { 'X-Mobile-Token': getToken() } });
    if (!r.ok) return toast('Document indisponible.', 'error');
    window.open(URL.createObjectURL(await r.blob()), '_blank');
    return;
  }
  toast('Ouverture du document…');
  try {
    const safe = name.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'document';
    const res = await Filesystem.downloadFile({
      url, headers: { 'X-Mobile-Token': getToken() },
      path: `docs/${safe}-${Date.now()}.${EXT[mime] || 'pdf'}`, directory: Directory.Cache, recursive: true,
    });
    await FileOpener.openFile({ path: res.path, mimeType: mime });
  } catch (e) {
    toast('Impossible d’ouvrir ce document.', 'error');
  }
}
