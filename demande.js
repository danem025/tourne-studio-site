// Fiche d'un livre : demander le service qui manque (livre audio ou livre animé), voir, modifier ou annuler une demande.
// RPC tourne_request_production et tourne_cancel_production (admin). Une demande de vidéo ne démarre rien : c'est l'agent
// vidéo (video-agent.js), lancé à la main, qui fait sortir la demande de l'état « Demandé ».
import { el } from './service.js?v=20261231-1';
import { champsDemande, lireOffre, erreurOffre, resumeVideo, resumeAudio } from './offres.js?v=20261231-1';
import { carteDevis } from './prix.js?v=20261231-1';

// Le livre audio manque-t-il ? Vidéo seule (audio_wanted = false), ou livre jamais passé par la voix.
export function audioManque(book, production) {
  if (book.audio_wanted === false) return true;
  return !production && ['failed', 'cancelled'].includes(book.status);
}
// La vidéo peut-elle être demandée ? Rien, un ancien essai, un échec ou une annulation.
export function videoDemandable(production) { return !production || ['prototype', 'failed', 'cancelled'].includes(production.state); }

export function messageDemande(m = '') {
  if (m.includes('invalid_video_pages')) return 'Extrait : ces pages n’existent pas dans le livre.';
  if (m.includes('video_already_started')) return 'La vidéo est déjà lancée : actualise la page.';
  if (m.includes('voice_in_progress')) return 'La voix s’enregistre en ce moment : redemande quand elle sera finie.';
  if (m.includes('audio_already_there')) return 'Ce livre a déjà son livre audio.';
  if (m.includes('pdf_missing')) return 'Le PDF d’origine n’est plus là : redépose le livre.';
  if (m.includes('not_cancellable')) return 'Trop tard pour annuler : actualise la page.';
  return `Demande non enregistrée : ${m || 'erreur inconnue'}`;
}

// ctx : { supabase, book, production, audio, grille, notify, recharger }
export function formulaireDemande(service, ctx, { titre, intro, bouton, fermer } = {}) {
  const { supabase, book, production, grille, notify, recharger } = ctx;
  const video = service === 'video';
  const pages = book.page_count || null;
  const prive = el('input', { type: 'checkbox', name: 'prive', checked: book.bibliographic_metadata?.engine_visibility === 'private' });
  const casePrivee = video ? [] : [el('label', { class: 'offre-choix offer-check' }, prive, el('span', {}, el('strong', {}, 'Privé'), el('small', {}, 'Jamais publié dans l’app Tourne : livré seulement.')))];
  const defaut = video ? (production?.settings?.format === 'anime' ? production.settings : {}) : book;
  const champs = champsDemande(service, defaut, { pages, extra: casePrivee });
  const devis = el('div', {});
  const message = el('p', { class: 'form-message', role: 'status' });
  const envoi = el('button', { type: 'submit', class: 'button primary' }, bouton);
  const form = el('form', { class: 'demande-form' }, el('h3', {}, titre), intro ? el('p', { class: 'muted' }, intro) : null, champs, devis, message,
    el('div', { class: 'metadata-actions' }, fermer ? el('button', { type: 'button', class: 'button secondary', onclick: fermer }, 'Ne rien changer') : null, envoi));
  const offre = () => { const o = lireOffre(form); return video ? { ...o, voice_mode: book.voice_mode || 'single' } : o; };
  const maj = () => { if (grille) devis.replaceChildren(carteDevis(grille, offre(), pages, { titre: 'Prix de vente', voixFaite: video ? ctx.audio?.state === 'succeeded' : book.audio_wanted === false && book.voice_mode === offre().voice_mode })); };
  form.addEventListener('input', maj); form.addEventListener('change', maj); maj();
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const o = lireOffre(form); const e = erreurOffre(o, pages);
    message.className = 'form-message'; message.textContent = '';
    if (e) { message.classList.add('error'); message.textContent = e; return; }
    envoi.disabled = true;
    const settings = video ? o.video : { voice_mode: o.voice_mode, with_music: o.with_music, with_ambience: o.with_ambience, with_effects: o.with_effects };
    const r = await supabase.rpc('tourne_request_production', { p_book: book.id, p_service: service, p_settings: settings, p_private: video ? null : prive.checked });
    if (r.error) { envoi.disabled = false; message.classList.add('error'); message.textContent = messageDemande(r.error.message); return; }
    notify?.(video ? 'Livre animé demandé. Rien ne démarre tout seul.' : 'Livre audio demandé : il est dans la file.');
    await recharger?.();
  });
  return form;
}

export function panneauVideo(ctx) {
  const { supabase, production, book, audio, grille, notify, recharger } = ctx;
  if (production?.state !== 'requested') {
    if (!videoDemandable(production)) return null;
    return el('section', { class: 'detail-panel demande' }, formulaireDemande('video', ctx, {
      titre: production?.state === 'failed' ? 'Redemander le livre animé' : 'Demander le livre animé', bouton: 'Demander le livre animé',
      intro: 'Ce livre n’a pas de film. Choisis les réglages : la demande est notée, et rien ne se fabrique tant que tu ne lances pas l’agent vidéo.' }));
  }
  const boite = el('section', { class: 'detail-panel demande' });
  const resume = () => {
    const annuler = el('button', { type: 'button', class: 'button secondary' }, 'Annuler la demande');
    annuler.addEventListener('click', async () => {
      if (annuler.dataset.confirme !== '1') { annuler.dataset.confirme = '1'; annuler.textContent = 'Confirmer l’annulation'; return; }
      const r = await supabase.rpc('tourne_cancel_production', { p_book: book.id });
      if (r.error) { notify?.(messageDemande(r.error.message)); return; }
      notify?.('Demande annulée.'); await recharger?.();
    });
    const offre = { audio: false, video: production.settings || {}, voice_mode: book.voice_mode || 'single' };
    boite.replaceChildren(el('h3', {}, 'Livre animé demandé'), el('p', { class: 'demande-resume' }, resumeVideo(production.settings)),
      el('p', { class: 'muted' }, `${production.settings?.requested_by === 'client' ? 'Demandé par le client. ' : ''}${audio?.state === 'succeeded' ? 'La voix est prête.' : 'La voix n’est pas encore prête : le film partira d’elle.'} Rien n’est lancé ni payé pour l’instant.`),
      grille ? carteDevis(grille, offre, book.page_count, { titre: 'Prix du livre animé', voixFaite: audio?.state === 'succeeded' }) : '',
      el('div', { class: 'metadata-actions' }, annuler, el('button', { type: 'button', class: 'button secondary', onclick: modifier }, 'Modifier les réglages')));
  };
  const modifier = () => boite.replaceChildren(formulaireDemande('video', ctx, { titre: 'Modifier la demande', bouton: 'Enregistrer la demande', fermer: resume }));
  resume();
  return boite;
}

export function panneauAudio(ctx) {
  const { book, production, audio, grille } = ctx;
  if (audioManque(book, production)) {
    const enCours = ['queued', 'running', 'paused'].includes(production?.state);
    if (enCours) return el('section', { class: 'detail-panel demande' }, el('h3', {}, 'Voix du film en cours'), el('p', { class: 'muted' }, 'Ce livre est commandé en vidéo seule. Quand la voix sera prête, tu pourras aussi demander le livre audio ici.'));
    return el('section', { class: 'detail-panel demande' }, formulaireDemande('audio', ctx, {
      titre: 'Demander le livre audio', bouton: 'Demander le livre audio',
      intro: book.audio_wanted === false ? 'Ce livre a été commandé en vidéo seule : sa voix existe déjà pour le film, mais le livre audio n’est pas livré. À la demande, il repasse dans la file ; ce qui est déjà payé ne l’est pas deux fois.'
        : 'Ce livre n’a pas de livre audio. À la demande, il entre dans la file et sort seul.' }));
  }
  if (!grille || !book.page_count) return null;
  const offre = { audio: true, video: null, voice_mode: book.voice_mode || 'single', with_music: !!book.with_music, with_ambience: !!book.with_ambience, with_effects: !!book.with_effects };
  return el('section', { class: 'detail-panel demande' }, el('h3', {}, 'Livre audio commandé'), el('p', { class: 'demande-resume' }, resumeAudio(offre)), carteDevis(grille, offre, book.page_count, { titre: 'Prix du livre audio' }));
}
