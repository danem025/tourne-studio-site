// Options de production choisies au dépôt (combinables) ; production_offer reste dérivée pour compatibilité.
// Services (audio, livre animé ou les deux), leurs réglages et le genre viennent de offres.js (mêmes choix que la page d'un client).
function productionOptions(){
  const o=lireOffre(document.getElementById('upload-form'));
  return {voice_mode:o.voice_mode,with_music:o.with_music,with_ambience:o.with_ambience,with_effects:o.with_effects,production_offer:o.production_offer,audio_wanted:o.audio};
}
function optionsLabel(book){
  const multi=(book.voice_mode||(book.production_offer==='pro'?'multi':'single'))==='multi';
  const effects=book.with_effects??(book.production_offer==='basic_plus');
  const ambience=book.with_ambience??(book.production_offer==='basic_plus');
  return [multi?'Plusieurs voix':'Une voix',book.with_music?'musique':'',ambience?'ambiance':'',effects?'effets sonores':''].filter(Boolean).join(' · ');
}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { clearResumableUpload, uploadResumablePdf } from './resumable-upload.mjs?v=20261116-1';
import { retryUnavailableReason } from './retry-capability.mjs?v=20261121-1';
import { MAX_PDF_BYTES, batchEstimate, collectBooks, runPool } from './batch-intake.mjs?v=20261211-1';
import { champsOffre, lireOffre, erreurOffre } from './offres.js?v=20261231-1';
import { carteDevis } from './prix.js?v=20261231-1';
import { panneauAudio, panneauVideo, audioManque } from './demande.js?v=20261231-1';
import { compterPages } from './pages-pdf.mjs?v=20261231-1';
import { montrerClients, panneauClientLivre } from './clients.js?v=20261231-1';
import { aTraiter, raisonEchec, FILTRES, filtrerLivres, compterCategories } from './accueil.js?v=20261231-1';
import { SERVICES, lireService, parLivre, garderLivre, compter, badgesLivre, selecteur, montrerJournal, montrerProduction } from './service.js?v=20261231-1';

const CONFIG = window.TOURNE_STUDIO_CONFIG || {};
const STAGES = [
  ['intake', 'Réception et empreinte', 'Original privé, doublon et hash SHA-256'],
  ['pdf_audit', 'Audit du PDF', 'Intégrité et nombre de pages physiques'],
  ['page_extract', 'Extraction des pages', 'Une image dérivée par page, orientation contrôlée'],
  ['page_map', 'Carte des pages', 'Couverture, ordre, pages liminaires et folios'],
  ['ocr', 'OCR page par page', 'Texte rattaché à chaque image, pages silencieuses incluses'],
  ['metadata_extract', 'Fiche du livre', 'Titre, crédits et classement extraits du PDF'],
  ['visual_qa', 'Contrôle visuel', 'Texte, image, orientation, folio et ordre'],
  ['editorial_gate', 'Validation éditoriale', 'Blocage des pages ambiguës'],
  ['voice_intro', 'Voix et introduction', 'Voix du livre et voix interne séparées'],
  ['tts', 'Narration audio', 'Génération page par page, sous plafond'],
  ['speech_qa', 'Contrôle de la parole', 'Audio comparé au texte'],
  ['audio_assembly', 'Assemblage audio', 'Décodage, ordre, silences et signaux'],
  ['package', 'Optimisation du paquet', 'Images optimisées; MP3 source préservés'],
  ['reader_qa', 'Contrôle dans le lecteur', 'Navigation, médias, liens et pages complètes'],
  ['release_candidate', 'Préparation de la version', 'Manifestes et sommes de contrôle'],
  ['publish', 'Publication', 'Catalogue et médias, sans reconstruire le lecteur'],
  ['smoke_test', 'Vérification en ligne', 'Contrôle de production ou retour arrière'],
];
const ENGINE_STEPS = [
  ['ingest', 'Réception et pages', 'Empreinte du PDF, découpe en pages physiques'],
  ['read', 'Lecture des pages', 'Texte et type de chaque page ; crédits et 4e de couverture masqués'],
  ['narrate', 'Narration', 'Voix page par page et introduction'],
  ['check_audio', 'Contrôle audio', 'Durée de chaque piste cohérente avec son texte'],
  ['release', 'Préparation de la version', 'Images, doubles pages et fichiers vérifiés'],
  ['publish', 'Publication', 'Privée ou publique selon l’interrupteur unique'],
  ['smoke', 'Vérification en ligne', 'Fichiers relus et filtre de l’app d’écoute rejoué'],
];
function engineStepFacts(key,d){d=d||{};const f=[];
  if(key==='ingest'&&d.pages)f.push(`${d.pages} pages`);
  if(key==='read'){if(d.narrated!=null)f.push(`${d.narrated} pages lues`);if(d.hidden)f.push(`${d.hidden} masquées`);}
  if(key==='narrate'&&d.tracks)f.push(`${d.tracks} pistes`);
  if(key==='check_audio'&&d.pages_checked)f.push(`${d.pages_checked} pages contrôlées`);
  if(key==='release'&&d.visible_pages)f.push(`${d.visible_pages} pages visibles`);
  if(key==='publish'&&d.visibility)f.push(d.visibility==='public'?'publique':'privée');
  if(key==='smoke'){if(d.files_checked)f.push(`${d.files_checked} fichiers vérifiés`);if(d.audio_seconds)f.push(`${Math.round(d.audio_seconds)} s d’audio`);}
  return f;}
function engineStepsHtml(engine){const job=engine.job||{};const byStep=new Map((engine.steps||[]).map(s=>[s.step,s]));
  return ENGINE_STEPS.map(([key,label,desc],i)=>{const row=byStep.get(key);
    let state=row?row.status:(job.step===key&&job.state==='queued'?'queued':'pending');
    if(row&&row.status==='retry')state='retry_wait';
    const facts=row?engineStepFacts(key,row.details):[];
    if(row?.duration_ms!=null)facts.push(`${Math.max(1,Math.round(row.duration_ms/1000))} s`);
    const err=row&&['failed','retry'].includes(row.status)&&row.error_code?`<p class="detail-warning" role="note">${esc(row.error_code)}</p>`:'';
    return `<div class="step-row"><span class="step-num">${i+1}</span><div><div class="step-title">${esc(label)}</div><div class="step-desc">${esc(desc)}${facts.length?' · '+esc(facts.join(' · ')):''}</div>${err}</div><span class="step-status">${esc(LABELS[state]||state)}</span></div>`;}).join('');}
const LABELS = { uploading:'Import en cours', queued:'En file', running:'En cours', packaging:'Préparation du paquet', ready_for_review:'Candidat prêt · revue requise', waiting_review:'À vérifier', blocked_quota:'Quota atteint', failed:'Échec', ready_to_publish:'Prêt à publier', published:'Publié · En ligne', succeeded:'Terminé', pending:'En attente', warning:'Avertissement', blocked:'Bloqué', skipped:'Ignoré', retry_wait:'Nouvel essai prévu', cancelled:'Annulé', needs_review:'À vérifier', passed:'Vérifiée', leased:'Réservé', dispatched:'Envoyé à GitHub', started:'En cours', done:'Terminé', dead:'Échec de déclenchement', not_requested:'Non demandé', unconfirmed:'Envoyé · réponse en attente', unavailable:'Réveil indisponible', consumer_seen:'Pris en charge par le worker' };
const REVIEW_REASON_LABELS={confidence_not_high:'Confiance visuelle insuffisante',transcript_ocr_mismatch:'Texte relu différent de l’OCR',text_presence_unclear:'Présence de texte incertaine',split_quality_unclear:'Découpe en pages à vérifier',split_quality_invalid:'Découpe en pages incorrecte',text_presence_conflicts_with_transcript:'Texte détecté en conflit avec la transcription',ocr_suspicious_text:'OCR suspect : vérifier la page complète'};
const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];
let supabase;
let currentUser;
let books = [];
let jobs = [];
let events = [];
let readerReleaseStages = [];
let activeBookId = null;
// Service affiché partout (Tout / Audio / Vidéo) et productions de chaque livre (Livre audio, Livre animé).
let service = lireService();
let productions = [];
let prods = new Map();
let grille = null;   // grille de prix par page (administrateur seul), null si la base ne l'a pas encore
let toastTimer;
const draftTimers = new Map();
const draftWrites = new Map();

function draftKey(bookId,pageNo){return `tourne:page-draft:${bookId}:${pageNo}`;}
function readLocalDraft(bookId,pageNo){try{return JSON.parse(localStorage.getItem(draftKey(bookId,pageNo))||'null');}catch{return null;}}
function collectPageSegments(card){
  return [...(card?.querySelectorAll('[data-sequence-row]')||[])].map(row=>{
    const segment={
      segment_type:row.querySelector('[data-segment-type]')?.value||'narration',
      text:row.querySelector('[data-segment-text]')?.value.trim()||'',
      speaker_name:row.querySelector('[data-segment-speaker]')?.value.trim()||'',
      delivery_style:row.querySelector('[data-segment-delivery]')?.value.trim()||'',
      typography_style:row.querySelector('[data-segment-typography]')?.value||'unknown',
      source:'editor',
    };
    if(row.dataset.sourceRegion){
      try{segment.source_region=JSON.parse(row.dataset.sourceRegion);}catch{}
    }
    return segment;
  });
}
function updateSequenceRows(card){
  [...(card?.querySelectorAll('[data-sequence-row]')||[])].forEach((row,index)=>{
    const label=row.querySelector('[data-sequence-order]');if(label)label.textContent=String(index+1);
    const up=row.querySelector('[data-segment-move="up"]'),down=row.querySelector('[data-segment-move="down"]');
    if(up)up.disabled=row.dataset.locked==='true'||index===0;if(down)down.disabled=row.dataset.locked==='true'||index===card.querySelectorAll('[data-sequence-row]').length-1;
  });
}
function updateSegmentWarnings(card){
  const warnings=textQualityWarnings(collectPageSegments(card).map(segment=>segment.text).join(' '),card?.dataset.languageCode);
  const wrap=card?.querySelector('[data-ocr-ack-wrap]'),message=card?.querySelector('[data-edited-warning]');
  if(wrap)wrap.hidden=warnings.length===0;
  if(message){message.hidden=warnings.length===0;message.textContent=warnings.join(' ');}
  return warnings;
}
function showDraftState(card,message,tone='saved'){
  const output=card?.querySelector('[data-draft-state]');
  if(!output)return;
  output.textContent=message;
  output.dataset.state=tone;
}
function queuePageDraft(card){
  const pageId=card?.dataset.pageId, pageNo=card?.dataset.pageCard;
  if(!activeBookId||!pageId||!pageNo||(card.dataset.audioStatus||'pending')!=='pending')return;
  const draft={pageKind:card.querySelector('[data-page-kind]')?.value||'unknown',segments:collectPageSegments(card),savedAt:new Date().toISOString()};
  const bookId=activeBookId;
  localStorage.setItem(draftKey(bookId,pageNo),JSON.stringify(draft));
  showDraftState(card,'Brouillon en cours de sauvegarde…','saving');
  const key=`${activeBookId}:${pageNo}`;
  clearTimeout(draftTimers.get(key));
  draftTimers.set(key,setTimeout(()=>{
    const previous=draftWrites.get(key)||Promise.resolve();
    const write=previous.catch(()=>{}).then(async()=>{
      if(draft.segments.some(segment=>!segment.text)){showDraftState(card,'Brouillon gardé ici · termine le segment pour la sauvegarde cloud','saving');return;}
      const {data,error}=await supabase.rpc('tourne_save_page_segments',{p_book_id:bookId,p_page_id:pageId,p_segments:draft.segments,p_approve:false,p_page_kind:draft.pageKind});
      if(error)throw error;
      if(data===null||data===undefined)throw Error('La page a changé ou son audio a commencé.');
      const latest=readLocalDraft(bookId,pageNo);
      if(latest?.savedAt===draft.savedAt)showDraftState(card,'Brouillon sauvegardé · non approuvé','saved');
    }).catch(error=>showDraftState(card,`Brouillon gardé sur cet appareil · sync impossible : ${safeError(error.message)}`,'error'));
    draftWrites.set(key,write);
  },550));
}

function statusClass(status) {
  if (['published','ready_to_publish','succeeded','done'].includes(status)) return 'done-pill';
  if (['queued','retry_wait'].includes(status)) return 'queued-pill';
  if (['running','uploading','packaging','leased','dispatched','started','consumer_seen'].includes(status)) return 'running-pill';
  if (['waiting_review','warning','ready_for_review','unconfirmed'].includes(status)) return 'review-pill';
  if (['failed','blocked','blocked_quota','dead','unavailable'].includes(status)) return 'error-pill';
  return 'muted-pill';
}
function pill(status, label=LABELS[status]||status) { return `<span class="status-pill ${statusClass(status)}"><i></i>${esc(label)}</span>`; }
function isPublicationProof(stage) { return stage?.status==='published'||Boolean(stage?.published_at&&stage?.public_catalog_sha256); }
function isPublishedOnline(book) { return book?.status==='published'||readerReleaseStages.some(stage=>stage.book_id===book?.id&&isPublicationProof(stage)); }
function bookStatusPill(book) { return isPublishedOnline(book)?pill('published','Publié · En ligne'):pill(book.status); }
function esc(value='') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtDate(value) { return new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)); }
function fmtSize(bytes) { if (!bytes) return '—'; const units=['o','Ko','Mo','Go']; let i=0,n=bytes; while(n>=1024&&i<units.length-1){n/=1024;i++;} return `${n.toLocaleString('fr-FR',{maximumFractionDigits:1})} ${units[i]}`; }
function fmtUsd(value) { return `${Number(value||0).toFixed(4)} $`; }
function costAmount(value,missingCount=0){if(missingCount>0)return Number(value)>0?`${fmtUsd(value)} connu · inconnu / reçu indisponible (${missingCount})`:`inconnu / reçu indisponible (${missingCount})`;return fmtUsd(value);}
function renderCostContent(result){
  if(result?.loading)return '<p class="muted" role="status">Chargement des coûts du traitement…</p>';
  if(result?.error)return `<p class="detail-warning" role="alert">Coûts indisponibles : ${esc(safeError(result.error.message||result.error))}</p><button type="button" class="button secondary" data-cost-retry>Réessayer</button>`;
  const d=result?.data;
  if(!d||Number(d.request_count||0)===0)return '<p class="muted">Aucun reçu ni coût de traitement enregistré pour ce livre.</p>';
  const missing=Number(d.missing_usage_receipt_count||0), services=Array.isArray(d.services)?d.services:[];
  return `<div class="detail-kv"><span>Coût estimé</span><strong>${costAmount(d.estimated_cost_usd,Number(d.request_count)-Number(d.estimated_request_count))}</strong></div>
    <div class="detail-kv"><span>Coût actuellement réservé</span><strong>${fmtUsd(d.reserved_cost_usd)}</strong></div>
    <div class="detail-kv"><span>Tarifé selon l’usage (reçus fournisseur)</span><strong>${costAmount(d.usage_priced_cost_usd,missing)}</strong></div>
    <div class="detail-kv"><span>Contrôle Scribe calculé selon la durée</span><strong>${fmtUsd(d.duration_priced_cost_usd)}</strong></div>
    <div class="detail-kv"><span>Couverture des estimations</span><strong>${Number(d.estimated_request_count||0)} / ${Number(d.request_count||0)} requêtes · ${d.estimated_coverage_complete?'complète':'partielle'}</strong></div>
    <div class="detail-kv"><span>Reçus fournisseur manquants</span><strong>${missing}</strong></div>
    <div class="detail-kv"><span>Requêtes non résolues</span><strong>${Number(d.unresolved_request_count||0)}</strong></div>
    <div class="detail-kv"><span>Unités fournisseur</span><strong>${Number(d.provider_characters||0).toLocaleString('fr-FR')} caractères · ${Number(d.input_tokens||0).toLocaleString('fr-FR')} tokens entrants · ${Number(d.output_tokens||0).toLocaleString('fr-FR')} sortants</strong></div>
    <h4>Détail par service</h4>${services.length?services.map(s=>{const m=Number(s.missing_usage_receipt_count||0),n=Number(s.request_count||0),e=Number(s.estimated_request_count||0);return `<article class="outbox-row"><div class="outbox-row-head"><strong>${esc(s.service_key)}</strong><span>${n} requête${n===1?'':'s'}</span></div><div class="outbox-facts"><span>Estimation : ${costAmount(s.estimated_cost_usd,n-e)}</span><span>Réservé : ${fmtUsd(s.reserved_cost_usd)}</span><span>Usage tarifé : ${costAmount(s.usage_priced_cost_usd,m)}</span><span>Durée : ${fmtUsd(s.duration_priced_cost_usd)}</span><span>Caractères fournisseur : ${Number(s.provider_characters||0).toLocaleString('fr-FR')}</span><span>Tokens : ${Number(s.input_tokens||0).toLocaleString('fr-FR')} entrants · ${Number(s.output_tokens||0).toLocaleString('fr-FR')} sortants</span></div><p class="field-note">Base de calcul : ${esc(s.cost_basis||'inconnue')}</p></article>`}).join(''):'<p class="muted">Aucun détail par service.</p>'}`;
}
function blockerAction(stage) {
  const actions={
    metadata_extract:'Vérifier le titre et le nom de l’auteur sur le PDF dans « Crédits du livre ». L’illustrateur est facultatif.',
    page_map:'Vérifier l’ordre des pages et les doubles pages dans « Pages du livre ». Aucune page ne doit être supprimée.',
    ocr:'Relire le texte OCR et confirmer chaque page; marquer sans narration uniquement si la page est réellement sans texte.',
    visual_qa:'Ouvrir les pages signalées ci-dessous, corriger le texte ou le type, puis enregistrer la revue.',
    editorial_gate:'Ouvrir les pages qui ne sont pas marquées « Vérifiée » et confirmer leur texte ou leur absence de narration.',
    voice_intro:'Vérifier que les crédits requis sont présents et que la voix interne est configurée.',
    tts:'Vérifier le quota ou l’état ElevenLabs; les audios déjà enregistrés ne seront pas redemandés.',
    speech_qa:'Consulter le rapport de contrôle audio et corriger uniquement les pistes signalées.',
    publish:'La publication garde le catalogue précédent. Le worker réessaie automatiquement les pannes temporaires.',
    smoke_test:'Consulter les contrôles du lecteur en ligne; corriger les éléments signalés avant de déclarer la publication terminée.',
  };
  return actions[stage]||'Consulter les événements récents et le détail de cette étape avant toute relance.';
}
function safeError(value) {
  return String(value||'Erreur inconnue.')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/gi,'[secret masqué]')
    .replace(/\bBearer\s+[^\s,;]+/gi,'Bearer [secret masqué]')
    .replace(/\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,'[jeton masqué]')
    .replace(/(xi-api-key\s*[:=]\s*)[^\s,;]+/gi,'$1[secret masqué]')
    .slice(0,500);
}
function renderOutboxPanel(rows,error,bookId) {
  if(error) return `<p class="muted">Le suivi des déclenchements n’est pas disponible : ${esc(safeError(error.message))}. Vérifier que la migration outbox est installée.</p>`;
  if(!rows.length) return '<p class="muted">Aucun déclenchement ou retry enregistré pour ce run.</p>';
  return `<div class="outbox-list">${rows.map(row=>`<article class="outbox-row"><div class="outbox-row-head"><strong>${esc(row.requested_stage_key||row.stage_key||'Étape inconnue')}</strong>${pill(row.state)}</div><div class="outbox-facts"><span>Type : ${esc(row.transition_kind||'—')}</span><span>Étape exécutée : ${esc(row.target_stage_key||row.stage_key||'—')}</span><span>Réveil : ${pill(row.wake_status||'not_requested')}</span><span>Tentatives : ${Number(row.attempt_count||0)} / ${Number(row.max_attempts||0)}</span><span>Coût prévu : ${fmtUsd(row.estimated_cost_usd)}</span><span>Coût constaté : ${fmtUsd(row.actual_cost_usd)}</span></div>${row.workflow_ref?`<p class="muted outbox-action">Workflow : <code>${esc(row.workflow_ref)}</code></p>`:''}${row.wake_requested_at?`<small>Réveil demandé : ${esc(fmtDate(row.wake_requested_at))}</small>`:''}${row.started_at?`<small>Worker démarré : ${esc(fmtDate(row.started_at))}</small>`:''}${row.last_error_code||row.last_error?`<p class="outbox-error"><strong>${esc(safeError(row.last_error_code||'Erreur'))}</strong>${row.last_error?` · ${esc(safeError(row.last_error))}`:''}</p>`:''}<p class="muted outbox-action">${esc(row.recommended_action||'')}</p>${row.state==='dead'&&row.dispatch_required&&Number(row.manual_delivery_retries||0)<5?`<button type="button" class="button secondary" data-outbox-retry="${esc(row.id)}" data-book="${esc(bookId)}">Relancer le déclenchement</button>`:''}<small>Actualisé : ${esc(fmtDate(row.updated_at||row.created_at))}</small></article>`).join('')}</div>`;
}
function notify(message) { const el=$('#toast'); el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3200); }
function showAuth() { $('#login').hidden=false; $('#app').hidden=true; }
function showApp() { $('#login').hidden=true; $('#app').hidden=false; $('#user-email').textContent=currentUser.email||''; }
function bookPermalink(bookId) { const url=new URL(window.location.pathname,window.location.origin);url.searchParams.set('book',bookId);return url.href; }
const STUDIO_VIEWS=['overview','books','queue','logs','couts','prix','services','clients','styles','effets','wiki'];
let clientList=[];
let routeApplied=false;
function updateStudioHistory(view,{bookId=activeBookId,mode='push'}={}) {
  const url=new URL(window.location.href);
  if(view==='book'&&bookId){url.searchParams.set('book',bookId);url.searchParams.delete('page');}
  else{url.searchParams.delete('book');if(STUDIO_VIEWS.includes(view))url.searchParams.set('page',view);else url.searchParams.delete('page');}
  url.hash='';
  if(url.href===window.location.href&&mode!=='replace')return;
  const state={...(window.history.state||{}),tourneStudioView:view,bookId:view==='book'?bookId:null};
  if(mode==='none')return;
  window.history[mode==='replace'?'replaceState':'pushState'](state,'',url);
}

async function init() {
  if (!CONFIG.url || !CONFIG.publishableKey) {
    showAuth();
    $('#login-message').classList.add('error');
    $('#login-message').textContent='Configuration manquante : ajoutez l’URL et la clé publique Supabase dans config.js.';
    $('#login-form button').disabled=true;
    return;
  }
  supabase = createClient(CONFIG.url, CONFIG.publishableKey, { auth:{ persistSession:true, autoRefreshToken:true, detectSessionInUrl:true } });
  const authHash = new URLSearchParams(window.location.hash.slice(1));
  const authError = authHash.get('error_code') || authHash.get('error');
  if (authError) {
    showAuth();
    $('#login-message').classList.add('error');
    $('#login-message').textContent = authError.includes('expired') || authError.includes('invalid')
      ? 'Ce lien a expiré ou a déjà été utilisé. Demandez un nouveau lien depuis cette page.'
      : 'La connexion n’a pas abouti. Demandez un nouveau lien et ouvrez le plus récent.';
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
  const {data:{session},error}=await supabase.auth.getSession();
  if(error) console.warn('Session:',error.message);
  if(session?.user) { currentUser=session.user; await enterApp(); } else showAuth();
  supabase.auth.onAuthStateChange(async (_event,sessionNow)=>{
    if(sessionNow?.user){currentUser=sessionNow.user;setTimeout(()=>enterApp(),0);}else{currentUser=null;showAuth();}
  });
}

async function enterApp() {
  showApp();
  const {error}=await supabase.from('books').select('id').limit(1);
  if(error) {
    await supabase.auth.signOut();
    showAuth();
    $('#login-message').classList.add('error');
    $('#login-message').textContent='Cette adresse n’est pas autorisée, ou l’API du projet n’est pas encore configurée.';
    return;
  }
  // Sans droit administrateur, la sécurité des lignes renvoie « 0 livre » SANS erreur : on le dit au lieu d'afficher une liste vide trompeuse.
  const admin=await supabase.rpc('tourne_is_admin');
  if(!admin.error&&admin.data===false){
    await supabase.auth.signOut();
    showAuth();
    $('#login-message').classList.add('error');
    $('#login-message').textContent='Cette session n’est pas administratrice : les livres ne s’afficheraient pas. Reconnectez-vous avec l’adresse du propriétaire.';
    return;
  }
  await refreshAll();
}

async function refreshAll() {
  const [b,j,e,p]=await Promise.all([
    supabase.from('books').select('*').order('created_at',{ascending:false}),
    supabase.from('pipeline_jobs').select('*, books(title,source_filename), processing_runs(run_number)').order('created_at',{ascending:false}),
    supabase.from('audit_events').select('*').order('created_at',{ascending:false}).limit(100),
    supabase.rpc('tourne_list_reader_release_stages'),
  ]);
  const err=[b.error,j.error,e.error].find(Boolean);
  if(err){notify(`Erreur de chargement : ${err.message}`);return;}
  books=b.data||[]; jobs=j.data||[]; events=e.data||[]; readerReleaseStages=p.error?[]:(p.data||[]);
  try{const r=await supabase.rpc('tourne_productions');productions=r.error?[]:(r.data||[]);}catch{productions=[];}
  try{const r=await supabase.from('clients').select('id,name,status,defaults,publish_in_app').order('name');clientList=r.error?[]:(r.data||[]);}catch{clientList=[];}
  try{const r=await supabase.rpc('tourne_prices');grille=r.error?null:r.data;}catch{grille=null;}
  {const seules=new Set(books.filter(b=>b.audio_wanted===false).map(b=>b.id));for(const p of productions)if(p.service==='audio'&&seules.has(p.book_id))p.voix_seule=true;}
  prods=parLivre(productions);
  renderOverview(); renderBooks(); renderQueue(); renderLogs(); refreshQueue();
  $('#nav-book-count').textContent=books.filter(x=>garderLivre(x,prods,service)).length;
  const requestedBookId=new URL(window.location.href).searchParams.get('book');
  if(requestedBookId){
    if(books.some(book=>book.id===requestedBookId)){
      activeBookId=requestedBookId;
      if($('#view-book').hidden)showView('book',{bookId:requestedBookId,historyMode:'none'});
      renderBookDetail(requestedBookId);
    }else{
      activeBookId=null;showView('books',{historyMode:'replace'});notify('Ce lien de livre n’est plus disponible.');
    }
  }else if(activeBookId) renderBookDetail(activeBookId);
  else if(!routeApplied){const page=(new URL(window.location.href).searchParams.get('page')||'').replace(/^projets$/,'services');if(STUDIO_VIEWS.includes(page)&&page!=='overview')showView(page,{historyMode:'replace'});}
  routeApplied=true;
}

let bookFilter={etat:'all',client:'',texte:''};
const clientName=id=>clientList.find(c=>c.id===id)?.name||'';
function renderTodo(){
  const items=aTraiter(books.filter(x=>garderLivre(x,prods,service)),engineQueue,{publie:isPublishedOnline,productions});
  const urgent=items.filter(i=>i.niveau!=='info').length;
  const badge=$('#nav-todo-count');if(badge){badge.hidden=!urgent;badge.textContent=urgent;}
  $('#todo-empty').hidden=items.length>0;
  $('#todo-summary').textContent=items.length?(urgent?`${urgent} point${urgent>1?'s':''} à regarder`:'Rien d’urgent'):'';
  const list=$('#todo-list');list.replaceChildren(...items.map(i=>{
    const li=document.createElement('li');li.className=`todo-item ${i.niveau}`;
    const a=document.createElement('a');
    if(i.bookId){a.href=`?book=${encodeURIComponent(i.bookId)}`;a.dataset.book=i.bookId;}else{a.href=`?page=${i.page}`;a.dataset.view=i.page;}
    const t=document.createElement('strong');t.textContent=i.titre;const d=document.createElement('span');d.textContent=i.detail;
    const go=document.createElement('span');go.className='todo-go';go.textContent=i.bookId?'Ouvrir →':'Voir →';
    a.append(t,d,go);li.append(a);return li;}));
}
function renderOverview() {
  const list=books.filter(x=>garderLivre(x,prods,service));
  if(service==='tout'||!productions.length){
    const queued=list.filter(x=>!isPublishedOnline(x)&&!['waiting_review','failed','blocked_quota','ready_to_publish'].includes(x.status)).length;
    const review=list.filter(x=>!isPublishedOnline(x)&&['waiting_review','failed','blocked_quota'].includes(x.status)).length;
    const done=list.filter(x=>isPublishedOnline(x)||x.status==='ready_to_publish').length;
    $('#stat-total').textContent=list.length;$('#stat-queued').textContent=queued;$('#stat-review').textContent=review;$('#stat-done').textContent=done;
  }else{
    const c=compter(productions,service);
    $('#stat-total').textContent=list.length;$('#stat-queued').textContent=c.enFile+(service==='video'?c.essais:0);$('#stat-review').textContent=c.aVerifier;$('#stat-done').textContent=c.prets;
  }
  $('#stat-label-total').textContent=service==='tout'?'Livres reçus':service==='audio'?'Livres audio':'Livres animés';
  $('#stat-label-queued').textContent=service==='video'?'En cours ou essais':'En cours';
  renderTodo();
  const cards=$('#overview-services');
  if(cards){
    const n=(k)=>SERVICES[k];
    cards.replaceChildren(...Object.keys(SERVICES).filter(k=>service==='tout'||k===service).map(k=>{
      const c=compter(productions,k);const card=document.createElement('a');card.className=`svc-card svc-${k}`;card.href=`?page=books&service=${k}`;
      card.addEventListener('click',ev=>{if(ev.metaKey||ev.ctrlKey)return;ev.preventDefault();setService(k);showView('books');});
      const h=document.createElement('strong');h.textContent=`${n(k).icone} ${n(k).nom}`;
      const p=document.createElement('span');p.textContent=c.total?`${c.total} production${c.total>1?'s':''} · ${c.prets} publiée${c.prets>1?'s':''} · ${c.enFile} en cours${c.demandes?` · ${c.demandes} demandé${c.demandes>1?'s':''}`:''}${c.essais?` · ${c.essais} essai${c.essais>1?'s':''}`:''}`:(k==='video'?'Aucun livre animé pour le moment. Demande-le depuis la fiche d’un livre.':'Aucune production.');
      const m=document.createElement('small');m.textContent=`Ce mois : ${c.coutMois.toLocaleString('fr-FR',{style:'currency',currency:'USD'})} · depuis le début : ${c.coutTotal.toLocaleString('fr-FR',{style:'currency',currency:'USD'})}`;
      card.append(h,p,m);return card;}));
  }
  const rows=list.slice(0,6);
  $('#overview-empty').hidden=rows.length>0;
  $('#recent-books').innerHTML=rows.map(b=>`<tr class="table-row" data-book="${esc(b.id)}"><td><div class="book-cell"><span class="book-cover" aria-hidden="true"></span><strong>${esc(b.title)}</strong></div></td><td>${esc(clientName(b.client_id)||'—')}</td><td data-svc-book="${esc(b.id)}"></td><td>${bookStatusPill(b)}</td><td class="nowrap">${fmtDate(b.created_at)}</td></tr>`).join('');
  fillServiceBadges($('#recent-books'));
}
function fillServiceBadges(root){root?.querySelectorAll('[data-svc-book]').forEach(cell=>cell.replaceChildren(badgesLivre(cell.dataset.svcBook,prods,service)));}
function setService(next){
  service=next;
  const sw=$('#service-switch');if(sw)sw.replaceChildren(selecteur(service,s=>setService(s)));
  document.body.dataset.service=service;
  $('#nav-book-count').textContent=books.filter(x=>garderLivre(x,prods,service)).length;
  renderOverview();renderBooks();
  if(!$('#view-logs').hidden)renderLogs();
  if(!$('#view-couts').hidden)showView('couts',{historyMode:'none'});
  if(!$('#view-services').hidden)showView('services',{historyMode:'none'});
  if(!$('#view-book').hidden&&activeBookId)showProductionTab(service==='video'?'video':'audio');
}
function stageFor(status) { return status==='uploading'?'Import PDF':status==='queued'?'File de traitement':status==='published'?'Publié · En ligne':status==='waiting_review'?'Revue nécessaire':status==='failed'?'Étape en échec':status==='ready_to_publish'?'Prêt à publier':'À démarrer'; }
function renderBooks() {
  const list=books.filter(x=>garderLivre(x,prods,service));
  const counts=compterCategories(list,isPublishedOnline);
  $('#books-chips').replaceChildren(...FILTRES.map(([k,l])=>{const b=document.createElement('button');b.type='button';b.className='chip'+(bookFilter.etat===k?' active':'');b.setAttribute('aria-pressed',String(bookFilter.etat===k));b.dataset.bookChip=k;b.append(l,' ');const n=document.createElement('b');n.textContent=counts[k];b.append(n);return b;}));
  const sel=$('#books-client');if(sel){const keep=bookFilter.client;sel.replaceChildren(new Option('Tous les clients',''),new Option('Sans client','aucun'),...clientList.map(c=>new Option(c.name,c.id)));sel.value=keep;sel.hidden=!clientList.length;}
  const shown=filtrerLivres(list,bookFilter,isPublishedOnline);
  const filtered=bookFilter.etat!=='all'||bookFilter.client||bookFilter.texte;
  $('#books-empty').hidden=shown.length>0;
  $('#books-empty-title').textContent=list.length?'Aucun livre ne correspond':'Aucun livre pour le moment';
  $('#books-empty-text').textContent=list.length?'Changez la recherche ou les filtres.':'Importez un PDF pour commencer une nouvelle production.';
  $('#books-filter-note').textContent=service==='tout'?(filtered?`${shown.length} livre(s) sur ${list.length}.`:''):`${list.length} livre(s) avec une production ${SERVICES[service].nom.toLowerCase()}. Choisissez « Tout » en haut pour voir tous les livres.`;
  $('#books-list').innerHTML=shown.map(b=>{const cl=clientName(b.client_id);return `<article class="book-card" data-book="${esc(b.id)}"><span class="book-cover" aria-hidden="true"></span><div class="book-meta"><h3>${esc(b.title)}</h3><p>${cl?`<span class="book-client">${esc(cl)}</span> · `:''}${fmtDate(b.created_at)}<span class="book-file"> · ${esc(b.source_filename)} · ${fmtSize(b.source_bytes)}</span></p><div data-svc-book="${esc(b.id)}"></div></div><span class="book-card-status">${bookStatusPill(b)}</span><span class="chev" aria-hidden="true">›</span></article>`;}).join('');
  fillServiceBadges($('#books-list'));
}
function renderLogs() {
  // Journal unifié (étapes du moteur, alertes, événements du Studio), filtré par service ; repli : événements du Studio.
  $('#logs-empty').hidden=true;
  montrerJournal($('#logs-list'),{supabase,service,repli:()=>events.map(e=>({at:e.created_at,book_id:e.book_id,title:books.find(b=>b.id===e.book_id)?.title,service:'audio',level:e.level,kind:'studio',message:e.message}))});
}
async function loadBookCostSummary(bookId,button=null){
  const panel=$('#book-detail [data-cost-panel]'),content=panel?.querySelector('[data-cost-content]');
  if(!content||activeBookId!==bookId)return;
  if(button){button.disabled=true;button.textContent='Chargement…';}
  else content.innerHTML=renderCostContent({loading:true});
  let result;
  try{result=await supabase.rpc('tourne_admin_book_cost_summary',{p_book_id:bookId});}
  catch(error){result={error};}
  if(activeBookId!==bookId||!content.isConnected)return;
  content.innerHTML=renderCostContent(result.error?{error:result.error}:{data:result.data});
  if(button?.isConnected){button.disabled=false;button.textContent='Réessayer';}
}
async function renderBookDetail(id) {
  activeBookId=id;
  const book=books.find(b=>b.id===id); if(!book)return;
  const directUrl=bookPermalink(id);
  const [runResult,stageResult,eventResult,candidateResult,readerStageResult]=await Promise.all([
    supabase.from('processing_runs').select('*').eq('book_id',id).order('run_number',{ascending:false}).limit(1).maybeSingle(),
    supabase.from('processing_runs').select('id,run_number').eq('book_id',id).order('run_number',{ascending:false}).limit(1).maybeSingle(),
    supabase.from('audit_events').select('*').eq('book_id',id).order('created_at',{ascending:false}).limit(12),
    supabase.rpc('tourne_list_release_candidates',{p_book_id:id}),
    supabase.rpc('tourne_list_reader_release_stages',{p_book_id:id}),
  ]);
  const run=runResult.data;
  let stageRows=[];
  if(stageResult.data) { const s=await supabase.from('stage_runs').select('*').eq('run_id',stageResult.data.id).order('stage_order'); stageRows=s.data||[]; }
  // Livre produit par le moteur : ses étapes réelles remplacent celles de l'ancien pipeline (restées « en attente »).
  let engine=null;
  try{const r=await supabase.rpc('tourne_engine_book_status',{p_book_id:id});if(!r.error&&r.data&&r.data.job)engine=r.data;}catch(error){engine=null;}
  if(engine)stageRows=[];
  let outboxResult;
  try{outboxResult=await supabase.rpc('tourne_list_stage_transition_outbox',{p_book_id:id,p_run_id:run?.id??null});}
  catch(error){outboxResult={data:null,error};}
  const [pageResult,segmentResult,characterResult,chapterResult]=await Promise.all([
    supabase.from('book_pages').select('id,physical_page,chapter_id,source_scan_index,page_side,printed_folio,page_kind,is_silent,image_object_path,ocr_text,qa_status,approved_text,text_approval_status,draft_text,draft_page_kind,draft_segments,audio_status,review_reasons').eq('book_id',id).order('physical_page'),
    supabase.from('book_text_segments').select('id,page_id,sequence_number,segment_type,text,character_id,delivery_style,typography_style,source_region,review_status,book_characters(display_name)').eq('book_id',id).order('sequence_number'),
    supabase.from('book_characters').select('id,display_name,character_key,voice_provider,voice_id').eq('book_id',id).order('display_name'),
    supabase.from('book_chapters').select('id,sequence_number,title,start_physical_page,end_physical_page').eq('book_id',id).order('sequence_number'),
  ]);
  const pages=pageResult.data||[];
  const segmentsByPage=new Map();
  for(const segment of segmentResult.data||[]){const list=segmentsByPage.get(segment.page_id)||[];list.push(segment);segmentsByPage.set(segment.page_id,list);}
  const characters=characterResult.data||[];
  const chapters=chapterResult.data||[];
  const imageUrls=new Map();
  const imagePaths=pages.map(page=>page.image_object_path).filter(Boolean);
  if(imagePaths.length){
    const publicWebps=imagePaths.filter(path=>path.includes('/releases/')&&path.toLowerCase().endsWith('.webp'));
    const privateWorkingImages=imagePaths.filter(path=>!publicWebps.includes(path));
    if(privateWorkingImages.length){
      const signed=await supabase.storage.from('tourne-derived').createSignedUrls(privateWorkingImages,3600);
      if(!signed.error)for(const item of signed.data||[])if(item.signedUrl)imageUrls.set(item.path,item.signedUrl);
    }
    for(const path of publicWebps){
      const published=supabase.storage.from('tourne-reader-public').getPublicUrl(path);
      if(published.data?.publicUrl)imageUrls.set(path,published.data.publicUrl);
    }
  }
  const releaseCandidate=(candidateResult.data||[])[0]||null;
  const privateReaderStage=(readerStageResult.data||[])[0]||null;
  const publishedOnline=book.status==='published'||isPublicationProof(privateReaderStage);
  const overallStatus=publishedOnline?'published':book.status;
  const byKey=new Map(stageRows.map(s=>[s.stage_key,s]));
  if(releaseCandidate)byKey.set('release_candidate',{stage_key:'release_candidate',status:releaseCandidate.status});
  const pageCount=book.page_count===null?'À détecter':`${book.page_count} pages physiques`;
  const pdfPageCount=engine?((engine.steps||[]).find(s=>s.step==='ingest')?.details?.pages??null):byKey.get('pdf_audit')?.metadata?.pdf_page_count;
  const physicalPageMap=new Map((byKey.get('page_map')?.metadata?.source_pages||[]).flatMap(source=>
    (source.physical_pages||[]).map((physical,index)=>[physical,{pdfPage:source.pdf_page,layout:source.layout,index}])
  ));
  const pageKinds={cover:'Couverture (ancienne classification)',front_cover:'Couverture avant',back_cover:'Couverture arrière',title_page:'Page de titre',credits_page:'Crédits / copyright',dedication:'Dédicace',contents:'Sommaire',front_matter:'Autre page liminaire',story:'Page de l’histoire',blank:'Page blanche',end_matter:'Autre page de fin',unknown:'Type à confirmer'};
  const warningPriority=['editorial_gate','visual_qa','metadata_extract','speech_qa','page_map','ocr'];
  const blockingStage=stageRows.find(row=>['failed','blocked'].includes(row.status))||warningPriority.map(key=>stageRows.find(row=>row.stage_key===key&&row.status==='warning')).find(Boolean)||stageRows.find(row=>row.status==='warning');
  const blockingMetadata=blockingStage?.metadata||{};
  const gateMetadata=byKey.get('editorial_gate')?.metadata||{};
  const pendingPageList=(blockingMetadata.pending_pages||gateMetadata.pending_pages||[]).map(Number).filter(Number.isFinite);
  const blockerReason=blockingStage?.error_message||blockingStage?.error_code||blockingMetadata.error_code||blockingMetadata.reason||blockingMetadata.failure||(blockingStage?.stage_key==='editorial_gate'?`${pendingPageList.length} page(s) n’ont pas encore de décision éditoriale. Aucun audio de récit ne sera lancé avant la revue.`:'Cette étape a besoin d’une vérification avant de continuer.');
  const completedBefore=stageRows.filter(row=>row.status==='succeeded').map(row=>row.label||row.stage_key);
  const runDiagnostics=STAGES.map(([key,label])=>{const row=byKey.get(key);return row?{...row,label:row.label||label}:null;}).filter(row=>row&& !['succeeded','skipped'].includes(row.status));
  $('#book-detail').innerHTML=`<div class="book-detail-head"><span class="book-cover">▤</span><div class="book-detail-title"><p class="eyebrow">FICHE DE PRODUCTION</p><h1>${esc(book.title)}</h1><p>${esc(book.source_filename)} · ${pageCount} · PDF ${fmtSize(book.source_bytes)}</p><div class="book-direct-url"><label for="book-direct-url">Lien direct vers ce livre</label><div><input id="book-direct-url" type="url" readonly value="${esc(directUrl)}"><button type="button" class="button secondary" data-copy-book-url="${esc(id)}">Copier le lien</button></div></div></div>${pill(overallStatus)}</div>
    <div class="detail-grid"><section class="detail-panel"><h3>Étapes du livre</h3>${engine?engineStepsHtml(engine):STAGES.map((st,i)=>{const row=byKey.get(st[0]);const state=row?.status||'pending';const previous=row?stageRows.filter(candidate=>candidate.stage_order<row.stage_order).sort((a,b)=>b.stage_order-a.stage_order)[0]:null;const active=stageRows.some(candidate=>candidate.status==='running');const retryable=['failed','warning','blocked'].includes(state);const startable=['pending','queued'].includes(state)&&(!previous||['succeeded','warning','skipped'].includes(previous.status));const unavailableReason=retryUnavailableReason(st[0],book.status);const action=run&&row&&!active&&(retryable||startable)?unavailableReason?`<p class="detail-warning retry-unavailable" role="note">${esc(unavailableReason)}</p>`:`<button type="button" class="button secondary step-retry" data-stage-retry="${esc(st[0])}" data-run="${esc(run.id)}" data-book="${esc(id)}">${retryable?'Relancer cette étape':'Démarrer cette étape'}</button>`:'';return `<div class="step-row"><span class="step-num">${i+1}</span><div><div class="step-title">${esc(st[1])}</div><div class="step-desc">${esc(st[2])}</div>${action}</div><span class="step-status">${esc(LABELS[state]||state)}</span></div>`}).join('')}</section>
    <aside><section class="detail-panel"><h3>Résumé</h3><div class="detail-kv"><span>État global</span><strong>${esc(LABELS[overallStatus]||overallStatus)}</strong></div><div class="detail-kv"><span>Pages dans le PDF</span><strong>${pdfPageCount??'À vérifier'}</strong></div><div class="detail-kv"><span>Pages physiques</span><strong>${book.page_count??'À détecter'}</strong></div><div class="detail-kv"><span>Fichier original</span><strong>${fmtSize(book.source_bytes)}</strong></div>${engine?`<div class="detail-kv"><span>Coût</span><strong>${Number(engine.cost_usd||0).toFixed(2)} $ · ${engine.paid_calls||0} appels</strong></div><div class="detail-kv"><span>Temps de travail</span><strong>${engine.job.finished_at?Math.round((engine.steps||[]).reduce((t,s)=>t+(s.duration_ms||0),0)/1000)+' s':'En cours'}</strong></div>`:`<div class="detail-kv"><span>Run</span><strong>${run?`#${run.run_number}`:'—'}</strong></div>`}<div class="detail-kv"><span>Options</span><strong>${esc(optionsLabel(book))}</strong></div><div class="detail-kv"><span>Ajouté le</span><strong>${fmtDate(book.created_at)}</strong></div>${engine?`<div class="detail-warning">Produit automatiquement par le moteur, sans intervention.${engine.job.last_error?' Dernière erreur : '+esc(engine.job.last_error):''}</div>`:`<div class="detail-warning">Le PDF original est conservé dans le stockage privé. Les aperçus et le texte extraits sont des brouillons à vérifier avant toute production audio.</div>`}</section>
    <section class="detail-panel blocker-panel" style="margin-top:14px"><h3>${publishedOnline?'Diagnostics du run':blockingStage?'Étape à débloquer':'Aucun blocage détecté'}</h3>${publishedOnline?`<p class="field-note">Ces statuts décrivent les contrôles enregistrés pour ce run. Ils restent visibles sans remplacer l’état global de publication.</p>${runDiagnostics.length?runDiagnostics.map(row=>{const metadata=row.metadata||{};const detail=row.error_message||row.error_code||metadata.error_code||metadata.reason||metadata.failure||metadata.warning;return `<div class="step-row"><span class="step-num">·</span><div><div class="step-title">${esc(row.label||row.stage_key)}</div><div class="step-desc">${detail?esc(safeError(detail)):'Aucun détail supplémentaire enregistré.'}</div></div>${pill(row.status)}</div>`}).join(''):'<p class="muted">Aucun diagnostic non terminé enregistré pour ce run.</p>'}`:blockingStage?`<div class="detail-kv"><span>Étape</span><strong>${esc(blockingStage.label||blockingStage.stage_key)}</strong></div><div class="detail-kv"><span>Cause enregistrée</span><strong>${esc(safeError(blockerReason))}</strong></div>${pendingPageList.length?`<div class="detail-kv"><span>Pages à revoir</span><strong>${pendingPageList.join(', ')}</strong></div>`:''}<div class="blocker-copy"><strong>Déjà terminé</strong><p>${completedBefore.length?esc(completedBefore.join(' · ')):'Aucune étape terminée sur ce run.'}</p><strong>Action utile</strong><p>${esc(blockerAction(blockingStage.stage_key))}</p></div>`:'<p class="muted">Les étapes avancent automatiquement. Si une étape passe en avertissement, échec ou blocage, sa cause et la prochaine action apparaîtront ici.</p>'}</section>
    <section class="detail-panel" style="margin-top:14px" data-cost-panel><div class="outbox-heading"><div><h3>Coûts du traitement</h3><p class="field-note">Estimations, réservations et montants tarifés sont affichés séparément; les reçus fournisseurs ne sont pas une facture.</p></div></div><div data-cost-content>${renderCostContent({loading:true})}</div></section>
    <section class="detail-panel" style="margin-top:14px"><h3>Paquet QA</h3>${candidateResult.error?`<p class="muted">État du paquet privé indisponible : ${esc(safeError(candidateResult.error.message))}</p>`:releaseCandidate?`<div class="detail-kv"><span>Statut</span>${pill(releaseCandidate.status)}</div><div class="detail-kv"><span>Pages physiques</span><strong>${releaseCandidate.physical_page_count??'—'}</strong></div><div class="detail-kv"><span>Pages racontées</span><strong>${releaseCandidate.story_page_count??'—'}</strong></div><div class="detail-kv"><span>Pages silencieuses</span><strong>${releaseCandidate.silent_page_count??'—'}</strong></div>${releaseCandidate.manifest_sha256?`<div class="detail-kv"><span>Empreinte du manifeste</span><code>${esc(releaseCandidate.manifest_sha256.slice(0,16))}…</code></div>`:''}${releaseCandidate.error_code?`<div class="detail-warning">${esc(safeError(releaseCandidate.error_code))}</div>`:''}<p class="field-note">Manifeste de lecture vérifié après les contrôles éditoriaux et audio.</p>`:'<p class="muted">Aucun candidat pour le moment. La recette sera créée après la validation complète des pages et de la parole.</p>'}</section>
    <section class="detail-panel" style="margin-top:14px"><h3>Publication du livre</h3>${readerStageResult.error?`<p class="muted">État de publication indisponible : ${esc(safeError(readerStageResult.error.message))}</p>`:privateReaderStage?`<div class="detail-kv"><span>État</span>${pill(privateReaderStage.status)}</div><div class="detail-kv"><span>Pages / doubles pages</span><strong>${privateReaderStage.physical_page_count??'—'} / ${privateReaderStage.spread_count??'—'}</strong></div><div class="detail-kv"><span>Assets vérifiés</span><strong>${privateReaderStage.asset_count??'—'}</strong></div><div class="detail-kv"><span>Images de pages</span><strong>${fmtSize(privateReaderStage.image_bytes_before)} → ${fmtSize(privateReaderStage.image_bytes_after)}</strong></div>${privateReaderStage.published_at?`<div class="detail-kv"><span>Publié le</span><strong>${fmtDate(privateReaderStage.published_at)}</strong></div>`:''}${privateReaderStage.public_catalog_sha256?`<div class="detail-kv"><span>Catalogue SHA-256</span><code>${esc(privateReaderStage.public_catalog_sha256.slice(0,16))}…</code></div>`:''}${privateReaderStage.receipt_sha256?`<div class="detail-kv"><span>Reçu SHA-256</span><code>${esc(privateReaderStage.receipt_sha256.slice(0,16))}…</code></div>`:''}${privateReaderStage.error_code?`<div class="detail-warning">${esc(safeError(privateReaderStage.error_code))}</div>`:''}<p class="field-note">${privateReaderStage.status==='published'?'Le catalogue public a été mis à jour après vérification des médias. Les PDF originaux et le staging restent privés.':privateReaderStage.status==='publish_blocked'?'Publication bloquée : le catalogue garde la version précédente. Le worker réessaiera automatiquement.':privateReaderStage.status==='publishing'?'Copie des médias publics en cours. Le livre apparaîtra quand le catalogue aura été validé.':'Les médias optimisés sont vérifiés avant leur ajout au catalogue public. Les MP3 ElevenLabs restent inchangés.'}</p>`:releaseCandidate?.status==='ready_for_review'?'<p class="muted">Le candidat est validé. Les médias seront optimisés puis publiés automatiquement après les contrôles finaux.</p>':'<p class="muted">La publication commencera après la validation complète des pages et de la parole.</p>'}</section>
    <section class="detail-panel" style="margin-top:14px"><div class="outbox-heading"><div><h3>Déclenchements et reprises${run?` · run #${Number(run.run_number)||'?'}`:''}</h3><p class="field-note">État du déclenchement, des tentatives et des coûts. Les actions manuelles ciblent uniquement cette étape et ce run.</p></div><button type="button" class="button secondary" data-book-refresh="${esc(id)}">Actualiser</button></div>${renderOutboxPanel(outboxResult.data||[],outboxResult.error,id)}</section>
    <section class="detail-panel" style="margin-top:14px"><h3>Derniers événements</h3>${(eventResult.data||[]).length?(eventResult.data||[]).map(ev=>`<div class="step-row"><span class="step-num">${ev.level==='error'?'!':'·'}</span><div><div class="step-title">${esc(ev.message)}</div><div class="step-desc">${fmtDate(ev.created_at)}</div></div><span class="step-status">${esc(ev.level)}</span></div>`).join(''):'<p class="muted">Aucun événement.</p>'}</section></aside></div>
    <section class="detail-panel metadata-editor"><h3>Fiche catalogue</h3><p class="muted">Le fichier original reste identifié séparément. Vérifie les informations imprimées; les genres et tags servent au classement et à la recherche.</p><form id="book-metadata-form">
      ${book.title_candidate?`<div class="metadata-suggestion"><strong>Proposition de titre à confirmer</strong><span>${esc(book.title_candidate)}</span><button class="button secondary" type="button" data-accept-title>Utiliser cette proposition</button></div>`:''}
      <h4>Identification</h4><div class="metadata-fields">
        <label>Titre du livre<input name="title" type="text" maxlength="180" value="${esc(book.title||'')}" required></label>
        <label>Sous-titre<input name="subtitle" type="text" maxlength="180" value="${esc(book.subtitle||'')}"></label>
        <label>Écrit par<input name="author" type="text" maxlength="180" value="${esc(book.author||'')}" placeholder="Nom de l’auteur"></label>
        <label>Illustré par <span class="muted">(facultatif)</span><input name="illustrator" type="text" maxlength="180" value="${esc(book.illustrator||'')}" placeholder="Si indiqué dans le livre"></label>
        <label>Traduit par<input name="translator" type="text" maxlength="180" value="${esc(book.translator||'')}"></label>
        <label>Maison d’édition<input name="publisher" type="text" maxlength="180" value="${esc(book.publisher||'')}"></label>
        <label>Collection<input name="collection_name" type="text" maxlength="180" value="${esc(book.collection_name||'')}"></label>
        <label>Série<input name="series_name" type="text" maxlength="180" value="${esc(book.series_name||'')}"></label>
        <label>Numéro dans la série<input name="series_volume" type="text" maxlength="60" value="${esc(book.series_volume||'')}"></label>
        <label>ISBN<input name="isbn" type="text" maxlength="32" value="${esc(book.isbn||'')}"></label>
        <label>Année de publication<input name="publication_year" type="number" min="1400" max="2100" value="${esc(book.publication_year||'')}"></label>
        <label>Langue du livre<input name="original_language_code" type="text" maxlength="12" value="${esc(book.original_language_code||book.language_code||'')}" placeholder="fr"></label>
        <label>Langue de lecture audio<input name="language_code" type="text" maxlength="12" value="${esc(book.language_code||'fr')}" placeholder="fr"></label>
        <label>Âge minimum conseillé<input name="age_min" type="number" min="0" max="18" value="${esc(book.age_min??'')}"></label>
        <label>Âge maximum conseillé<input name="age_max" type="number" min="0" max="18" value="${esc(book.age_max??'')}"></label>
        <label>Édition / mention d’édition<input name="edition_statement" type="text" maxlength="180" value="${esc(book.edition_statement||'')}"></label>
      </div>
      <label>Description<textarea name="description" rows="3" maxlength="800">${esc(book.description||'')}</textarea></label>
      <div class="metadata-fields"><label>Genres <span class="muted">(séparés par des virgules)</span><input name="genres" type="text" value="${esc((book.genres||[]).join(', '))}" placeholder="Aventure, humour"></label><label>Tags de recherche <span class="muted">(séparés par des virgules)</span><input name="tags" type="text" value="${esc((book.tags||[]).join(', '))}" placeholder="pirates, loup, mer"></label></div>
      <p class="field-note">Les crédits doivent être lisibles dans le livre. Genres et tags peuvent être proposés automatiquement, puis corrigés ici. Le nom du fichier source reste : <strong>${esc(book.source_filename||'—')}</strong>.</p>
      <label class="check-row"><input name="metadata_verified" type="checkbox" ${book.metadata_verified?'checked':''}><span>Titre et auteur vérifiés sur le PDF</span></label><p class="field-note">${book.metadata_verified?'Le titre et l’auteur sont confirmés.':'La voix d’ouverture attend la vérification du titre et de l’auteur.'}</p>
      <div class="metadata-actions"><span class="form-message" id="metadata-message" role="status"></span><button class="button primary" type="submit">Enregistrer la fiche</button></div></form></section>
    <section class="detail-panel page-review-panel"><div class="page-review-heading"><div><h3>Pages du livre</h3><p class="muted">${pages.length} page${pages.length===1?'':'s'} physiques · vérifie l’image, puis construis l’ordre de lecture avant confirmation.</p></div><div class="review-progress">${pages.filter(p=>p.qa_status==='passed').length} / ${pages.length} vérifiées</div></div><datalist id="book-character-options">${characters.map(character=>`<option value="${esc(character.display_name)}"></option>`).join('')}</datalist>
    <div class="chapter-editor"><div class="dialogue-heading"><div><strong>Chapitres</strong><small>Facultatifs · titres libres, ordre défini par les numéros. À la fin, l’app propose le chapitre suivant; après le dernier, elle revient au premier.</small></div></div>${chapters.length?`<div class="chapter-list">${chapters.map(c=>`<div class="chapter-item"><span><strong>${esc(c.sequence_number)} · ${esc(c.title)}</strong><small>Pages ${c.start_physical_page}–${c.end_physical_page}</small></span><button type="button" class="dialogue-remove" data-delete-chapter="${esc(c.id)}" aria-label="Supprimer le chapitre ${esc(c.title)}">×</button></div>`).join('')}</div>`:'<p class="dialogue-empty">Aucun chapitre défini.</p>'}<form class="chapter-form" data-chapter-form><input name="title" required maxlength="160" placeholder="Titre du chapitre"><input name="start" required type="number" min="1" max="${pages.length}" placeholder="Page début"><input name="end" required type="number" min="1" max="${pages.length}" placeholder="Page fin"><button class="button secondary" type="submit">Ajouter le chapitre</button></form></div>
    ${pageResult.error?`<p class="muted">Impossible de charger les pages : ${esc(safeError(pageResult.error.message))}</p>`:pages.length?`<div class="page-review-grid">${pages.map(page=>renderPageCard(page,{bookId:id,imageUrl:imageUrls.get(page.image_object_path),source:physicalPageMap.get(page.physical_page),pageKinds,segments:segmentsByPage.get(page.id)||[],characters,languageCode:book.language_code||book.original_language_code||'fr'})).join('')}</div>`:'<div class="page-review-empty"><span class="empty-icon">▤</span><p>Les aperçus apparaîtront après l’intake du PDF.</p></div>'}</section>`;
  $$('#book-detail [data-page-card]').forEach(card=>{updateSequenceRows(card);updateSegmentWarnings(card);});
  const metaPanel=$('#book-detail .metadata-editor');
  if(metaPanel)metaPanel.before(panneauClientLivre(book,clientList,{supabase,notify,apres:()=>refreshAll()}));
  buildProductionTabs(id);
  loadBookCostSummary(id);
  if(releaseCandidate?.status==='ready_for_review'){
    const panel=[...$('#book-detail').querySelectorAll('.detail-panel')].find(el=>el.querySelector('h3')?.textContent==='Paquet de prépublication');
    if(panel){const button=document.createElement('button');button.type='button';button.className='button secondary';button.dataset.candidatePreview='';button.dataset.book=id;button.dataset.run=releaseCandidate.run_id;button.textContent='Prévisualiser le paquet';panel.append(button);const output=document.createElement('div');output.id='release-candidate-preview';panel.append(output);}
  }
  $('#book-metadata-form [data-accept-title]')?.addEventListener('click',()=>{const form=$('#book-metadata-form');form.elements.title.value=book.title_candidate||'';form.elements.title.focus();});
  $('#book-metadata-form')?.addEventListener('submit',async ev=>{
    ev.preventDefault();
    const form=ev.currentTarget;const value=name=>form.elements[name].value.trim();
    const list=name=>[...new Map(value(name).split(/[,\n;]/).map(item=>item.trim()).filter(Boolean).map(item=>[item.toLocaleLowerCase('fr'),item])).values()].slice(0,name==='tags'?20:5);
    const title=value('title'),author=value('author'),illustrator=value('illustrator'),translator=value('translator');
    const genres=list('genres'),tags=list('tags');
    const publicationYear=value('publication_year')?Number(value('publication_year')):null;
    const ageMin=value('age_min')?Number(value('age_min')):null,ageMax=value('age_max')?Number(value('age_max')):null;
    const metadata_verified=form.elements.metadata_verified.checked;const message=$('#metadata-message');
    message.className='form-message';message.textContent='';
    if(metadata_verified&&(!title||!author)){message.classList.add('error');message.textContent='Le titre et le nom de l’auteur doivent être présents avant de confirmer les crédits. L’illustrateur est facultatif.';return;}
    if(publicationYear!==null&&(!Number.isInteger(publicationYear)||publicationYear<1400||publicationYear>2100)){message.classList.add('error');message.textContent='Vérifie l’année de publication (1400–2100).';return;}
    if((ageMin!==null&&(ageMin<0||ageMin>18))||(ageMax!==null&&(ageMax<0||ageMax>18))||(ageMin!==null&&ageMax!==null&&ageMin>ageMax)){message.classList.add('error');message.textContent='Vérifie les âges conseillés (0–18) et leur ordre.';return;}
    const patch={title,subtitle:value('subtitle')||null,author:author||null,illustrator:illustrator||null,translator:translator||null,publisher:value('publisher')||null,collection_name:value('collection_name')||null,series_name:value('series_name')||null,series_volume:value('series_volume')||null,isbn:value('isbn')||null,publication_year:publicationYear,original_language_code:value('original_language_code')||null,language_code:value('language_code')||null,edition_statement:value('edition_statement')||null,age_min:ageMin,age_max:ageMax,description:value('description')||null,genres,tags,metadata_verified};
    if(title!==book.title||title===book.title_candidate)patch.title_candidate=null;
    const save=form.querySelector('button[type="submit"]');save.disabled=true;save.textContent='Enregistrement…';
    try{
      const {error}=await supabase.from('books').update(patch).eq('id',id);
      if(error)throw error;
      const event=await supabase.from('audit_events').insert({book_id:id,run_id:run?.id||null,stage_key:'metadata_extract',level:'info',event_type:'book_metadata_updated',message:metadata_verified?'Fiche catalogue enregistrée; titre et auteur vérifiés.':'Fiche catalogue enregistrée.',details:{metadata_verified,genres_count:genres.length,tags_count:tags.length,source_filename_preserved:true}});
      if(event.error)console.warn('Audit fiche catalogue:',event.error.message);
      notify(metadata_verified?'Fiche enregistrée et crédits vérifiés.':'Fiche catalogue enregistrée.');
      await refreshAll();
    }catch(error){message.classList.add('error');message.textContent=safeError(error.message);save.disabled=false;save.textContent='Enregistrer la fiche';}
  });
}

// Fiche livre : un onglet par production. « Livre audio » garde tout le suivi existant (étapes, pages, publication) ;
// « Livre animé » montre la production vidéo (état, coûts, journal, livrables) ; « Le livre » porte la fiche catalogue,
// commune aux deux services.
function buildProductionTabs(id){
  const root=$('#book-detail');const head=root.querySelector('.book-detail-head');if(!head)return;
  const audio=document.createElement('div');audio.dataset.productionTab='audio';
  const livre=document.createElement('div');livre.dataset.productionTab='livre';
  const video=document.createElement('div');video.dataset.productionTab='video';
  const audioProd=document.createElement('div');audio.append(audioProd);
  for(const node of [...root.children]){if(node===head)continue;if(node.classList?.contains('metadata-editor'))livre.append(node);else audio.append(node);}
  const e=prods.get(id)||{};
  const tabs=document.createElement('div');tabs.className='svc-tabs';tabs.setAttribute('role','tablist');
  const defs=[['audio',`${SERVICES.audio.icone} ${SERVICES.audio.nom}`,!audioManque(books.find(b=>b.id===id)||{},e.audio)],['video',`${SERVICES.video.icone} ${SERVICES.video.nom}`,e.video],['livre','Le livre (PDF et fiche)',true]];
  for(const [k,label,on] of defs){const b=document.createElement('button');b.type='button';b.setAttribute('role','tab');b.dataset.productionTabButton=k;b.textContent=label+(on?'':' · à demander');if(!on)b.classList.add('svc-absent');b.addEventListener('click',()=>showProductionTab(k));tabs.append(b);}
  root.append(tabs,audio,video,livre);
  // Ce qui manque se demande ici ; ce qui est demandé s'y modifie. Dessous : l'agent vidéo, puis le suivi de la production.
  const book=books.find(b=>b.id===id);const ctx={supabase,book,audio:e.audio,grille,notify,recharger:()=>refreshAll()};
  const demandeAudio=panneauAudio({...ctx,production:e.audio});if(demandeAudio)audio.prepend(demandeAudio);
  const videoDemande=panneauVideo({...ctx,production:e.video});const videoAgent=document.createElement('div');const videoProd=document.createElement('div');
  video.append(...[videoDemande,videoAgent,e.video?videoProd:null].filter(Boolean));
  montrerProduction(audioProd,{supabase,bookId:id,service:'audio',production:e.audio});
  if(e.video)montrerProduction(videoProd,{supabase,bookId:id,service:'video',production:e.video});
  if(e.video?.settings?.format==='anime'&&e.video.state!=='cancelled')import('./video-agent.js?v=20270101-2').then(m=>m.montrerAgent(videoAgent,{supabase,book,production:e.video,notify,recharger:()=>refreshAll()})).catch(()=>{});
  showProductionTab(productionTab.id===id&&productionTab.tab?productionTab.tab:service==='video'?'video':'audio');
}
// Onglet ouvert, gardé quand la fiche se redessine (après une demande, par exemple).
let productionTab={id:null,tab:null};
function showProductionTab(k){
  productionTab={id:activeBookId,tab:k};
  $$('#book-detail [data-production-tab]').forEach(t=>t.hidden=t.dataset.productionTab!==k);
  $$('#book-detail [data-production-tab-button]').forEach(b=>{const on=b.dataset.productionTabButton===k;b.classList.toggle('actif',on);b.setAttribute('aria-selected',String(on));});
}

function textQualityWarnings(text,languageCode='fr'){
  const value=String(text||'').trim();if(!value)return [];
  const warnings=[];
  const french=/^(fr|fra)/i.test(languageCode||'fr');
  if(french&&/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u.test(value))warnings.push('Caractères arabes inattendus pour un texte français. Vérifie cette page sur l’image.');
  if(french&&/[\u0400-\u052F\u0590-\u05FF\u0900-\u097F\u3040-\u30FF\u3400-\u9FFF]/u.test(value))warnings.push('Alphabet inattendu pour un texte français. Vérifie cette page sur l’image.');
  const letters=(value.match(/[\p{L}]/gu)||[]).length;
  const symbols=(value.match(/[^\p{L}\p{N}\s.,!?;:'’“”«»()\-–—…]/gu)||[]).length;
  const words=value.match(/[\p{L}\p{N}]+/gu)||[];
  const vowelWords=words.filter(word=>word.length>=6&&!/[aeiouyàâäéèêëîïôöùûüÿœ]/iu.test(word));
  if(letters>=16&&symbols/Math.max(1,letters+symbols)>.32)warnings.push('Beaucoup de signes illisibles ou parasites dans ce texte.');
  if(words.length>=6&&vowelWords.length/words.length>.35)warnings.push('Plusieurs mots semblent mal reconnus par l’OCR.');
  return warnings;
}

async function retryStageFromCms(button) {
  const bookId=button.dataset.book,runId=button.dataset.run,stageKey=button.dataset.stageRetry;
  const label=STAGES.find(stage=>stage[0]===stageKey)?.[1]||stageKey;
  if(!bookId||!runId||!stageKey||!window.confirm(`Lancer ou relancer « ${label} » pour ce livre ? La demande vise uniquement ce run; le serveur refusera l’action si le run n’est pas dans un état sûr.`))return;
  button.disabled=true;button.textContent='Demande en cours…';
  try{
    const {data,error}=await supabase.rpc('tourne_request_stage_retry',{p_run_id:runId,p_stage_key:stageKey,p_reason:'Demande depuis Tourne Studio',p_request_id:crypto.randomUUID()});
    if(error)throw error;
    const row=Array.isArray(data)?data[0]:data;
    if(!row?.outbox_id)throw Error('Le serveur n’a pas confirmé la reprise de cette étape.');
    notify('Demande enregistrée; le suivi va se mettre à jour.');
    await refreshAll();
  }catch(error){notify(`Reprise non lancée : ${safeError(error.message)}`);button.disabled=false;button.textContent='Réessayer';}
}

async function retryOutboxDelivery(button) {
  const bookId=button.dataset.book,outboxId=button.dataset.outboxRetry;
  if(!bookId||!outboxId||!window.confirm('Relancer uniquement le déclenchement GitHub ? Cela ne regénère pas l’audio et ne republie pas le livre.'))return;
  button.disabled=true;button.textContent='Demande en cours…';
  try{
    const {data,error}=await supabase.rpc('tourne_retry_stage_transition_delivery',{p_outbox_id:outboxId,p_request_id:crypto.randomUUID()});
    if(error)throw error;
    if(data!==true)throw Error('Le serveur n’a pas accepté la relance du déclenchement.');
    notify('Nouveau déclenchement demandé; le succès sera confirmé après prise en charge par le worker.');
    await refreshAll();
  }catch(error){notify(`Déclenchement non relancé : ${safeError(error.message)}`);button.disabled=false;button.textContent='Réessayer le déclenchement';}
}

function renderPageCard(page,{bookId,imageUrl,source,pageKinds,segments=[],characters=[],languageCode='fr'}) {
  const pageSide={left:'gauche',right:'droite',single:'page entière'}[page.page_side];
  const sourceLabel=source?`PDF ${source.pdfPage} · ${source.layout==='landscape_split_candidate'?(source.index===0?'gauche':'droite'):'page entière'}`:page.source_scan_index?`PDF ${page.source_scan_index} · ${pageSide||'côté à vérifier'}`:'Origine PDF à vérifier';
  const reviewed=page.qa_status==='passed';
  // A visually confirmed silent page must never surface Tesseract's false-positive
  // draft as if it were story text. Unreviewed OCR can also be gibberish, so never
  // prefill it as narration: only explicitly approved text goes in the text field.
  const silentConfirmed=page.text_approval_status==='silent';
  const silentSuggestion=page.is_silent===true&&!silentConfirmed;
  const silent=silentConfirmed||silentSuggestion;
  const textApproved=page.text_approval_status==='approved';
  const localDraft=!textApproved&&page.text_approval_status!=='silent'?readLocalDraft(bookId,page.physical_page):null;
  const hasDraft=page.draft_text!==null&&page.draft_text!==undefined||page.draft_page_kind!==null&&page.draft_page_kind!==undefined||(Array.isArray(page.draft_segments)&&page.draft_segments.length>0)||Boolean(localDraft);
  const selectedKind=page.draft_page_kind||localDraft?.pageKind||page.page_kind;
  const kinds=['cover','front_cover','back_cover','title_page','credits_page','dedication','contents','front_matter','story','blank','end_matter','unknown'];
  const options=kinds.map(kind=>`<option value="${kind}" ${selectedKind===kind?'selected':''}>${esc(pageKinds[kind])}</option>`).join('');
  const approval=textApproved?'Texte confirmé':silentConfirmed?'Sans narration':'À vérifier';
  const reviewReasons=(page.review_reasons||[]).map(reason=>REVIEW_REASON_LABELS[reason]||'Contrôle à vérifier');
  const draftSegments=Array.isArray(page.draft_segments)?page.draft_segments:null;
  // The DB column defaults to [], so test for content rather than relying on nullish coalescing.
  let selectedSegments=draftSegments?.length?draftSegments:localDraft?.segments?.length?localDraft.segments:segments;
  if(!selectedSegments.length&&!textApproved&&page.draft_text)selectedSegments=[{segment_type:'narration',text:page.draft_text}];
  if(!selectedSegments.length&&textApproved&&page.approved_text)selectedSegments=[{segment_type:'narration',text:page.approved_text,review_status:'approved'}];
  else if(textApproved&&page.approved_text&&!selectedSegments.some(segment=>segment.segment_type==='narration'))selectedSegments=[{segment_type:'narration',text:page.approved_text,review_status:'approved'},...selectedSegments];
  const dialogueLocked=page.audio_status!=='pending';
  const segmentMarkup=selectedSegments.map(segment=>renderSequenceRow(segment,characters,dialogueLocked)).join('');
  const ocrWarnings=textQualityWarnings(page.ocr_text,languageCode);
  const editedWarnings=textQualityWarnings(selectedSegments.map(segment=>segment.text||'').join(' '),languageCode);
  const concernMarkup=ocrWarnings.length?`<div class="ocr-warning" role="note"><strong>Le brouillon OCR paraît douteux</strong><ul>${ocrWarnings.map(message=>`<li>${esc(message)}</li>`).join('')}</ul><small>Le brouillon ne sera jamais approuvé automatiquement. Compare chaque segment avec l’image.</small></div>`:'';
  const acknowledgement=`<label class="ocr-ack" data-ocr-ack-wrap ${editedWarnings.length?'':'hidden'}><input type="checkbox" data-ocr-ack><span>J’ai vérifié chaque segment sur l’image complète.</span></label><p class="ocr-edit-warning" data-edited-warning ${editedWarnings.length?'':'hidden'}>${editedWarnings.map(esc).join(' ')}</p>`;
  return `<article class="page-review-card ${reviewed?'is-reviewed':''}" data-page-card="${page.physical_page}" data-page-id="${esc(page.id)}" data-audio-status="${esc(page.audio_status||'pending')}" data-language-code="${esc(languageCode)}">
    <div class="page-review-image">${imageUrl?`<button type="button" class="page-preview-trigger" data-page-preview="" data-preview-src="${esc(imageUrl)}" data-preview-page="${page.physical_page}" aria-label="Afficher la page ${page.physical_page} en grand"><img src="${esc(imageUrl)}" alt="Page ${page.physical_page}" loading="lazy"><span>Agrandir</span></button>`:'<span>Aperçu privé indisponible</span>'}</div>
    <div class="page-review-meta"><strong>Page ${page.physical_page}</strong><span>${esc(sourceLabel)}</span></div>
    <div class="page-review-meta"><span>${page.printed_folio?`Folio ${esc(page.printed_folio)}`:'Folio non renseigné'}</span><span class="status-pill ${statusClass(page.qa_status)}"><i></i>${esc(LABELS[page.qa_status]||page.qa_status)}</span></div>
    <label class="page-review-field">Type de page<select data-page-kind>${options}</select></label>
    <section class="dialogue-editor sequence-editor" data-sequence-editor data-page-id="${esc(page.id)}"><div class="dialogue-heading"><div><strong>Ordre de lecture de cette page</strong><small>Ajoute les passages dans l’ordre exact : narration, bulle, narration… Plusieurs personnages sont possibles.</small></div><div class="sequence-add-actions"><button class="button secondary" type="button" data-add-segment="narration" ${dialogueLocked?'disabled':''}>+ Narration</button><button class="button secondary" type="button" data-add-segment="dialogue" ${dialogueLocked?'disabled':''}>+ Bulle</button></div></div>
      <div class="dialogue-rows sequence-rows">${segmentMarkup||'<p class="dialogue-empty">Aucun segment. Ajoute seulement le texte visible sur la page.</p>'}</div>
      <div class="dialogue-footer"><span class="field-note">Type, personnage, typographie et ton sont indépendants. Les brouillons restent exclus de l’audio.</span><span class="page-draft-state" data-draft-state data-state="${hasDraft?'saved':'idle'}">${hasDraft?'Brouillon sauvegardé · non approuvé':'Sauvegarde automatique du brouillon'}</span></div>
      ${dialogueLocked?'<p class="page-review-note">L’audio de cette page existe déjà. La structure du texte est verrouillée pour éviter un décalage avec sa lecture.</p>':''}
    </section>
    ${concernMarkup}${acknowledgement}
    ${!textApproved&&page.ocr_text?`<details class="ocr-raw"><summary>Voir le brouillon OCR brut (peut être faux)</summary><pre>${esc(page.ocr_text)}</pre></details>`:''}
    <div class="page-review-meta"><span>Décision narration</span><strong>${esc(approval)}</strong></div>
    ${reviewReasons.length?`<p class="page-review-note"><strong>Pourquoi cette page est à vérifier :</strong> ${reviewReasons.map(esc).join(' · ')}</p>`:''}
    <div class="page-review-actions"><button class="button primary" type="button" data-page-review="approve-text" data-page="${page.physical_page}">${silent?'Confirmer une narration':'Confirmer le texte'}</button><button class="button secondary" type="button" data-page-review="mark-silent" data-page="${page.physical_page}" ${silentConfirmed?'disabled aria-pressed="true"':''}>${silentConfirmed?'Sans narration ✓':silentSuggestion?'Confirmer sans narration (suggestion)':'Confirmer sans narration'}</button></div>
    ${page.audio_status==='complete'?'<p class="page-review-note"><em>Audio présent · empreinte validée</em></p>':''}
  </article>`;
}

function renderSequenceRow(segment={},characters=[],locked=false) {
  const lock=locked?'disabled':'';
  const characterName=segment.book_characters?.display_name||'';
  const type=segment.segment_type||'narration';
  const typeLabels={narration:'Narration',dialogue:'Bulle / dialogue',sound_effect:'Effet sonore',caption:'Texte intégré à l’image',other:'Autre texte'};
  const typeOptions=Object.entries(typeLabels).map(([value,label])=>`<option value="${value}" ${type===value?'selected':''}>${label}</option>`).join('');
  const typographyLabels={unknown:'À préciser',serif:'Sérif',sans_serif:'Sans sérif',cursive:'Attachée / cursive',handwritten:'Manuscrite',display:'Lettrage décoratif',other:'Autre'};
  const typographyOptions=Object.entries(typographyLabels).map(([value,label])=>`<option value="${value}" ${segment.typography_style===value?'selected':''}>${label}</option>`).join('');
  const region=segment.source_region&&typeof segment.source_region==='object'?JSON.stringify(segment.source_region):'';
  return `<div class="dialogue-row sequence-row" data-sequence-row data-locked="${locked?'true':'false'}" data-source-region="${esc(region)}"><div class="sequence-row-controls"><span class="sequence-order" data-sequence-order></span><button type="button" class="sequence-move" data-segment-move="up" aria-label="Monter le segment" ${lock}>↑</button><button type="button" class="sequence-move" data-segment-move="down" aria-label="Descendre le segment" ${lock}>↓</button><button type="button" class="dialogue-remove" data-remove-segment aria-label="Supprimer ce segment" ${lock}>×</button></div><label>Type<select data-segment-type ${lock}>${typeOptions}</select></label><label>Texte à lire<textarea data-segment-text rows="3" maxlength="5000" placeholder="Transcris uniquement ce qui se lit sur cette page" ${lock}>${esc(segment.text||'')}</textarea></label><label>Personnage facultatif<input data-segment-speaker type="text" maxlength="120" list="book-character-options" value="${esc(characterName||segment.speaker_name||'')}" placeholder="Ex. le capitaine" ${lock}></label><label>Typographie visible<select data-segment-typography ${lock}>${typographyOptions}</select></label><label>Ton / diction facultatif<input data-segment-delivery type="text" maxlength="120" value="${esc(segment.delivery_style||'')}" placeholder="Ex. chuchoté, étonné" ${lock}></label></div>`;
}

async function saveChapter(form) {
  const title=form.elements.title.value.trim();
  const start=Number(form.elements.start.value),end=Number(form.elements.end.value);
  const book=books.find(item=>item.id===activeBookId);
  const pages=await supabase.from('book_pages').select('id,physical_page').eq('book_id',activeBookId).order('physical_page');
  if(pages.error)throw pages.error;
  if(!title||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end>pages.data.length)throw Error('Vérifie le titre et la plage de pages.');
  const current=await supabase.from('book_chapters').select('id,sequence_number,title,start_physical_page,end_physical_page').eq('book_id',activeBookId);
  if(current.error)throw current.error;
  if((current.data||[]).some(chapter=>start<=chapter.end_physical_page&&end>=chapter.start_physical_page))throw Error('Cette plage chevauche un autre chapitre.');
  const sequence_number=Math.max(0,...(current.data||[]).map(chapter=>chapter.sequence_number))+1;
  const inserted=await supabase.from('book_chapters').insert({book_id:activeBookId,sequence_number,title,start_physical_page:start,end_physical_page:end}).select('id').single();
  if(inserted.error)throw inserted.error;
  const assigned=await supabase.from('book_pages').update({chapter_id:inserted.data.id}).eq('book_id',activeBookId).gte('physical_page',start).lte('physical_page',end);
  if(assigned.error){await supabase.from('book_chapters').delete().eq('id',inserted.data.id);throw assigned.error;}
  const audit=await supabase.from('audit_events').insert({book_id:activeBookId,stage_key:'editorial_gate',level:'info',event_type:'book_chapter_saved',message:`Chapitre « ${title} » ajouté.`,details:{start_physical_page:start,end_physical_page:end}});
  if(audit.error)console.warn('Audit chapitre:',audit.error.message);
  form.reset();notify(`Chapitre ajouté à ${book?.title||'la fiche'}.`);await renderBookDetail(activeBookId);
}

async function deleteChapter(button) {
  const chapterId=button.dataset.deleteChapter;
  const pages=await supabase.from('book_pages').update({chapter_id:null}).eq('book_id',activeBookId).eq('chapter_id',chapterId);
  if(pages.error){notify(`Chapitre non modifié : ${safeError(pages.error.message)}`);return;}
  const deleted=await supabase.from('book_chapters').delete().eq('book_id',activeBookId).eq('id',chapterId);
  if(deleted.error){notify(`Chapitre non supprimé : ${safeError(deleted.error.message)}`);return;}
  notify('Chapitre supprimé; les pages sont conservées.');await renderBookDetail(activeBookId);
}

function openPagePreview(button) {
  const src=button.dataset.previewSrc;
  if(!src)return;
  let dialog=document.querySelector('#page-image-preview');
  if(!dialog){
    dialog=document.createElement('dialog');
    dialog.id='page-image-preview';
    dialog.className='page-image-preview';
    dialog.innerHTML='<form method="dialog"><button class="page-preview-close" aria-label="Fermer l’aperçu">×</button></form><p class="page-preview-caption"></p><img alt="Aperçu complet de la page">';
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
    document.body.append(dialog);
  }
  dialog.querySelector('.page-preview-caption').textContent=`Page ${button.dataset.previewPage} · image complète`;
  const image=dialog.querySelector('img');
  image.src=src;
  image.alt=`Page ${button.dataset.previewPage} en entier`;
  dialog.showModal();
}

async function previewReleaseCandidate(button){
  const bookId=button.dataset.book,runId=button.dataset.run,output=$('#release-candidate-preview');
  if(!bookId||!runId||!output)return;
  button.disabled=true;button.textContent='Vérification…';output.textContent='Chargement privé du manifeste…';
  try{
    const {data,error}=await supabase.rpc('tourne_get_release_candidate_preview',{p_book_id:bookId,p_run_id:runId});
    if(error)throw error;
    const row=(data||[])[0];if(!row||row.status!=='ready_for_review')throw Error('Candidat indisponible.');
    const {data:signed,error:signedError}=await supabase.storage.from('tourne-derived').createSignedUrl(row.manifest_object_path,180);
    if(signedError||!signed?.signedUrl)throw signedError||Error('Lien privé indisponible.');
    const response=await fetch(signed.signedUrl,{cache:'no-store'});if(!response.ok)throw Error('Manifeste indisponible.');
    const bytes=await response.arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==row.manifest_sha256)throw Error('L’empreinte du manifeste ne correspond pas.');
    const manifest=JSON.parse(new TextDecoder().decode(bytes));
    if(!Array.isArray(manifest.pages)||manifest.pages.length!==Number(manifest.physical_page_count))throw Error('La liste des pages est incomplète.');
    const pageRows=manifest.pages.map((page,index)=>{
      if(Number(page.physical_page)!==index+1)throw Error('L’ordre physique des pages est invalide.');
      const kind=page.page_kind==='story'?'Récit':page.page_kind==='blank'?'Page blanche':'Page sans narration';
      return `<li><strong>Page ${page.physical_page}</strong> · ${esc(kind)}${page.printed_folio?` · Folio ${esc(page.printed_folio)}`:''}<p>${page.text?esc(page.text):'<em>Cette page n’a pas de texte.</em>'}</p>${page.audio_object_path?`<audio controls preload="none" aria-label="Audio de la page ${page.physical_page}" data-preview-audio="${esc(page.audio_object_path)}"></audio>`:`<small>Pause de ${Number(page.dwell_seconds)||4} s</small>`}</li>`;
    }).join('');
    output.innerHTML=`<div class="detail-warning">Manifeste vérifié · ${manifest.pages.length} pages · empreinte SHA-256 confirmée. Aperçu privé temporaire.</div><h4>${esc(manifest.title||'Livre')}</h4><ol class="candidate-preview-pages">${pageRows}</ol>`;
    const paths=[...output.querySelectorAll('[data-preview-audio]')].map(el=>el.dataset.previewAudio);
    if(paths.length){const urls=await supabase.storage.from('tourne-derived').createSignedUrls(paths,180);if(urls.error)throw urls.error;const byPath=new Map((urls.data||[]).map(item=>[item.path,item.signedUrl]));output.querySelectorAll('[data-preview-audio]').forEach(el=>{el.src=byPath.get(el.dataset.previewAudio)||'';});}
    button.textContent='Paquet vérifié';
  }catch(error){output.innerHTML=`<p class="detail-warning">Aperçu refusé : ${esc(safeError(error.message||'Erreur de vérification.'))}</p>`;button.disabled=false;button.textContent='Réessayer l’aperçu';}
}

async function reviewPage(button) {
  const card=button.closest('[data-page-card]');
  const physicalPage=Number(button.dataset.page);
  const pageKind=card.querySelector('[data-page-kind]').value;
  const isSilent=button.dataset.pageReview==='mark-silent';
  const segments=collectPageSegments(card).filter(segment=>segment.text||segment.speaker_name||segment.delivery_style);
  if(!activeBookId||!physicalPage)return;
  if((card.dataset.audioStatus||'pending')!=='pending'){
    notify('Cette page a déjà une demande audio en cours ou terminée. Il faut la réconcilier avant de modifier le texte.');return;
  }
  if(isSilent&&!['cover','front_cover','back_cover','title_page','credits_page','dedication','contents','story','blank','front_matter','end_matter'].includes(pageKind)){
    notify('Choisis d’abord un type de page qui peut rester sans narration.');return;
  }
  if(!isSilent&&!segments.length){notify('Ajoute au moins un segment visible sur cette page avant de le confirmer.');return;}
  if(!isSilent&&segments.some(segment=>!segment.text)){notify('Chaque segment doit contenir son texte avant la confirmation.');return;}
  if(!isSilent&&pageKind!=='story'){notify('Le texte audio ne peut être confirmé que pour une page de récit.');return;}
  if(!isSilent&&textQualityWarnings(segments.map(segment=>segment.text).join(' '),card.dataset.languageCode).length&&!card.querySelector('[data-ocr-ack]')?.checked){notify('Le texte présente un signal OCR douteux. Vérifie l’image entière puis coche la confirmation visuelle.');return;}
  const draftWriteKey=`${activeBookId}:${physicalPage}`;
  clearTimeout(draftTimers.get(draftWriteKey));
  try{await draftWrites.get(draftWriteKey);}catch{}
  button.disabled=true;
  let error=null;
  if(isSilent){
    const result=await supabase.from('book_pages').update({page_kind:pageKind,is_silent:true,approved_text:null,text_approval_status:'silent',text_approved_at:new Date().toISOString(),text_approved_by:currentUser.id,qa_status:'passed',audio_status:'pending',draft_text:null,draft_page_kind:null,draft_segments:[]}).eq('book_id',activeBookId).eq('physical_page',physicalPage).eq('audio_status','pending').select('id').maybeSingle();
    error=result.error||(!result.data?Error('La page a changé ou son audio a commencé.'):null);
  }else{
    const result=await supabase.rpc('tourne_save_page_segments',{p_book_id:activeBookId,p_page_id:card.dataset.pageId,p_segments:segments,p_approve:true,p_page_kind:pageKind});
    error=result.error;
  }
  if(error){button.disabled=false;notify(`Enregistrement refusé : ${safeError(error.message||String(error))}`);return;}
  localStorage.removeItem(draftKey(activeBookId,physicalPage));
  await supabase.from('audit_events').insert({book_id:activeBookId,stage_key:'editorial_gate',level:'info',event_type:isSilent?'page_confirmed_silent':'page_text_approved',message:isSilent?`Page ${physicalPage} confirmée sans narration.`:`Séquence de lecture confirmée pour la page ${physicalPage}.`,details:{physical_page:physicalPage,page_kind:pageKind,ordered_segments:isSilent?0:segments.length,segment_types:isSilent?[]:segments.map(segment=>segment.segment_type)}});
  await updateEditorialStage(activeBookId);
  notify(isSilent?'Page enregistrée sans narration.':'Texte de la page confirmé.');
  await renderBookDetail(activeBookId);
}

async function updateEditorialStage(bookId) {
  const [runResult,pageResult]=await Promise.all([
    supabase.from('processing_runs').select('id').eq('book_id',bookId).order('run_number',{ascending:false}).limit(1).maybeSingle(),
    supabase.from('book_pages').select('physical_page,page_kind,qa_status,text_approval_status').eq('book_id',bookId).order('physical_page'),
  ]);
  if(runResult.error||pageResult.error||!runResult.data)return;
  const pages=pageResult.data||[];
  const complete=pages.length>0&&pages.every(p=>p.qa_status==='passed'&&p.page_kind!=='unknown'&&['approved','silent'].includes(p.text_approval_status));
  const pending=pages.filter(p=>p.qa_status!=='passed'||p.page_kind==='unknown'||!['approved','silent'].includes(p.text_approval_status)).map(p=>p.physical_page);
  await supabase.from('stage_runs').update({
    status:complete?'succeeded':'warning',
    started_at:new Date().toISOString(),
    finished_at:complete?new Date().toISOString():null,
    metadata:{physical_pages:pages.length,approved_story_pages:pages.filter(p=>p.text_approval_status==='approved').length,silent_pages:pages.filter(p=>p.text_approval_status==='silent').length,pending_pages:pending},
  }).eq('run_id',runResult.data.id).eq('stage_key','editorial_gate');
}

function renderOfferFields(clientId){
  const client=clientList.find(c=>c.id===clientId);
  const sel=$('#upload-client');
  if(sel){sel.replaceChildren(new Option('— Aucun client (livre de Tourne) —',''),...clientList.filter(c=>c.status!=='termine').map(c=>new Option(c.name,c.id)));sel.value=client?client.id:'';}
  $('#upload-client-row').hidden=!clientList.length;
  const priv=document.createElement('label');priv.className='offre-choix offer-check';
  priv.innerHTML='<input type="checkbox" id="batch-private" name="batch_private"><span><strong>Privé</strong><small>Jamais publié dans l’app Tourne : livré seulement (essai, ou livre d’un client).</small></span>';
  priv.querySelector('input').checked=client?!client.publish_in_app:false;
  $('#offer-slot').replaceChildren(champsOffre(client?.defaults||{},{extra:[priv]}));
  renderBatchPrice();
}
function openUpload(clientId) { if(!batchRunning){resetUploadForm();renderOfferFields(typeof clientId==='string'?clientId:'');$('#upload-message').textContent='';$('#upload-message').className='form-message';}$('#upload-dialog').showModal(); }
function progress(percent,label) { $('#upload-progress').hidden=false;$('#upload-progress-bar').style.width=`${percent}%`;$('#upload-percent').textContent=`${Math.round(percent)} %`;$('#upload-status').textContent=label; }
function sha256(file) { return new Promise(async(resolve,reject)=>{try{const data=await file.arrayBuffer();const hash=await crypto.subtle.digest('SHA-256',data);resolve([...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join(''));}catch(e){reject(e)}}); }
function uploadPdf(file,path,onProgress) {
  return (async()=>{
    const {data:{session},error:sessionError}=await supabase.auth.getSession();
    if(sessionError||!session?.access_token)throw new Error('La session a expiré. Reconnectez-vous puis sélectionnez à nouveau le même PDF pour reprendre.');
    const endpoint=`${(CONFIG.storageUrl||CONFIG.url.replace('.supabase.co','.storage.supabase.co')).replace(/\/$/,'')}/storage/v1/upload/resumable`;
    try {
      await uploadResumablePdf({
        file,path,endpoint,accessToken:session.access_token,publishableKey:CONFIG.publishableKey,
        onProgress:(bytes,total,resumed)=>{
          const pct=total?bytes/total*100:0;
          onProgress(pct);
          if(resumed&&bytes<total)$('#upload-status').textContent='Reprise de l’envoi sécurisé…';
        },
      });
    } catch(tusError) {
      // Keep the already proven SDK path as a safe fallback. An unfinished TUS
      // session has no visible Storage object; the standard upload writes the
      // same unique path only if it can complete successfully.
      console.warn('Resumable PDF upload failed; retrying with standard Storage upload.');
      $('#upload-status').textContent='Nouvel essai de l’envoi sécurisé…';
      onProgress(5);
      const {error}=await supabase.storage.from('tourne-originals').upload(path,file,{
        cacheControl:'3600',contentType:'application/pdf',upsert:false
      });
      if(error)throw new Error(`Envoi interrompu. Sélectionnez à nouveau le même PDF pour reprendre. (${safeError(error.message||tusError.message)})`);
    }
    onProgress(100);
  })();
}
async function recordFailure(bookId,runId,message) {
  await supabase.from('books').update({status:'failed'}).eq('id',bookId);
  await supabase.from('processing_runs').update({status:'failed',finished_at:new Date().toISOString()}).eq('id',runId);
  await supabase.from('audit_events').insert({book_id:bookId,run_id:runId,level:'error',event_type:'upload_failed',message:safeError(message)});
}
const LIVE_INGEST_JOB_STATUSES=new Set(['queued','running','retry_wait']);
async function findExactIngestJob(bookId,runId) {
  const result=await supabase.from('pipeline_jobs').select('id,book_id,run_id,job_type,status,last_error')
    .eq('book_id',bookId).eq('run_id',runId).eq('job_type','ingest_book')
    .order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(result.error)throw result.error;
  return result.data||null;
}
function jobProgressLabel(job) {
  if(job.status==='running')return 'Traitement du livre en cours';
  if(job.status==='retry_wait')return 'Nouvel essai automatique programmé';
  if(job.status==='succeeded')return 'Traitement terminé';
  if(job.status==='failed')return 'Échec réel du traitement';
  if(job.status==='cancelled')return 'Traitement annulé';
  return 'PDF reçu · traitement en file';
}
async function reconcileIntakeJob(bookId,runId,job) {
  if(!job||job.book_id!==bookId||job.run_id!==runId||job.job_type!=='ingest_book')return {matched:false,statusSynced:false,error:'Job non concordant avec ce livre et ce run.'};
  // Keep the visible book/run status aligned with the durable job. These are
  // status-only updates for this exact run; the PDF and downstream data remain untouched.
  if(LIVE_INGEST_JOB_STATUSES.has(job.status)){
    const status=job.status==='running'?'running':'queued';
    let results;
    try { results=await Promise.all([
      supabase.from('books').update({status}).eq('id',bookId),
      supabase.from('processing_runs').update({status,finished_at:null}).eq('id',runId).eq('book_id',bookId),
    ]); } catch(error) { return {matched:true,status,statusSynced:false,error:safeError(error?.message||error)}; }
    const failures=results.filter(result=>result?.error).map(result=>safeError(result.error.message||result.error));
    const book=books.find(item=>item.id===bookId);
    if(book)book.status=status;
    return {matched:true,status,statusSynced:failures.length===0,error:failures.join(' · ')};
  }
  return {matched:true,status:job.status,statusSynced:true,error:''};
}
function intakeStatusSyncNotice(result) {
  return result?.statusSynced===false
    ? ` Le job reste bien en file ou en cours; la synchronisation du statut livre/run a échoué${result.error?` (${result.error.slice(0,180)})`:''}. Le traitement n’est pas marqué en échec.`
    : '';
}
function taxonomySlug(label) {
  return label.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
}
async function persistBookTaxonomies(bookId,{author,illustrator,publisher,seriesName,ageMin,ageMax,genres}) {
  const values=[...genres.map(label=>['genre',label]),...[["publisher",publisher],["author",author],["illustrator",illustrator],["series",seriesName]].filter(([,label])=>label),
    ...(ageMin||ageMax?[["age_band",`${ageMin||0}–${ageMax||'+'} ans`]]:[])].map(([taxonomy_key,label])=>({taxonomy_key,label,slug:taxonomySlug(label)})).filter(v=>v.slug);
  if(!values.length)return;
  const {data,error}=await supabase.from('book_taxonomy_values').upsert(values,{onConflict:'taxonomy_key,slug'}).select('id,taxonomy_key,slug');
  if(error)throw error;
  const assignments=(data||[]).map(v=>({book_id:bookId,taxonomy_value_id:v.id}));
  if(assignments.length){const result=await supabase.from('book_taxonomy_assignments').upsert(assignments,{onConflict:'book_id,taxonomy_value_id',ignoreDuplicates:true});if(result.error)throw result.error;}
}
// ---------------------------------------------------------------- Dépôt par lots (un PDF, plusieurs PDF ou un ZIP)
let batchPicked={items:[],skipped:[]},batchRunning=false,batchEstimateData=null;
function batchOptionsPayload(){const o=productionOptions();const x=lireOffre($('#upload-form'));return {...o,private:!!$('#batch-private')?.checked,client_id:$('#upload-client')?.value||null,video:x.video,book_kind:x.book_kind};}
async function scanPicked(fileList){
  const box=$('#batch-summary');box.hidden=false;box.innerHTML='<p class="muted">Lecture des fichiers…</p>';
  batchPicked=await collectBooks(fileList);
  const n=batchPicked.items.length,total=batchPicked.items.reduce((s,i)=>s+i.size,0);
  $('#file-name').textContent=n?`${n} livre${n>1?'s':''} prêt${n>1?'s':''} · ${fmtSize(total)}`:'Aucun PDF trouvé · choisir d’autres fichiers';
  await renderBatchSummary();
  countBatchPages();
}
// Pages de chaque PDF, comptées dans le navigateur pour estimer le prix (40 livres au plus : au-delà, trop long à lire).
let batchPages=new Map();
async function countBatchPages(){
  const items=batchPicked.items,pages=new Map();batchPages=pages;
  if(!grille||items.length>40)return renderBatchPrice();
  for(const it of items){if(batchPicked.items!==items||batchRunning)return;try{pages.set(it,await compterPages(await it.load()));}catch{pages.set(it,null);}renderBatchPrice();}
}
function renderBatchPrice(){
  const slot=$('#batch-price');if(!slot)return;
  if(!grille){slot.replaceChildren();return;}
  const {items}=batchPicked;const known=items.map(i=>batchPages.get(i)).filter(Boolean);const total=known.reduce((s,n)=>s+n,0);
  const o=lireOffre($('#upload-form'));const refus=erreurOffre(o);
  // Un extrait se compte par livre : on multiplie les pages demandées par le nombre de livres.
  const n=known.length;const video=o.video?.etendue==='extrait'&&n>1&&!refus?{...o.video,page_from:1,page_to:(o.video.page_to-o.video.page_from+1)*n}:o.video;
  const note=!items.length?'Choisis un PDF pour compter ses pages.':items.length>40?'Plus de 40 livres : le total se calcule une fois les livres reçus.':n<items.length?(batchPages.size<items.length?`Pages comptées : ${n} livre${n>1?'s':''} sur ${items.length}…`:`${items.length-n} livre${items.length-n>1?'s':''} sans nombre de pages lisible, non compté${items.length-n>1?'s':''}.`):`${total} pages dans ${n>1?`${n} PDF`:'le PDF'}. Une double page scannée comptera pour deux.`;
  slot.replaceChildren(refus?'':carteDevis(grille,{...o,video},total,{titre:items.length>1?`Prix de vente des ${items.length} livres`:'Prix de vente',note}));
}
async function renderBatchSummary(){
  const box=$('#batch-summary');const {items,skipped}=batchPicked;
  if(!items.length&&!skipped.length){box.hidden=true;return;}
  const o=productionOptions();
  try{const r=await supabase.rpc('tourne_engine_estimate',{p_voice_mode:o.voice_mode,p_with_music:o.with_music,p_with_ambience:o.with_ambience,p_with_effects:o.with_effects});batchEstimateData=r.error?null:r.data;}catch{batchEstimateData=null;}
  const est=batchEstimate(batchEstimateData,items.length);
  const usd=v=>`${v.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})} $`;
  const reset=est.resetAt?new Date(est.resetAt).toLocaleDateString('fr-FR',{day:'numeric',month:'long'}):'la prochaine remise à zéro';
  let credit='';
  if(items.length&&est.fitNow!=null){
    credit=est.waiting>0
      ?`<p class="batch-warn">Crédit de voix ElevenLabs : environ <strong>${est.fitNow}</strong> livre${est.fitNow>1?'s':''} passent tout de suite. Les <strong>${est.waiting}</strong> autres attendent en file (statut « en pause ») la remise à zéro du ${esc(reset)}${est.monthsNeeded>1?`, sur environ ${est.monthsNeeded} mois avec le forfait actuel`:''}. Rien n’échoue.</p>`
      :`<p class="muted">Crédit de voix ElevenLabs suffisant pour tout le lot.</p>`;
  }
  box.hidden=false;
  box.innerHTML=(items.length?`<p><strong>${items.length} livre${items.length>1?'s':''}</strong> · coût estimé <strong>${usd(est.usd)}</strong> (jusqu’à ${usd(est.usdHigh)} pour des livres plus longs ; plafond ${usd(Number(batchEstimateData?.max_cost_per_book_usd||10))} par livre avec coupe-circuit). Les options cochées s’appliquent à tout le lot.</p>`:'')
    +credit
    +(skipped.length?`<details class="batch-skipped"><summary>${skipped.length} fichier${skipped.length>1?'s':''} ignoré${skipped.length>1?'s':''}</summary><ul>${skipped.slice(0,200).map(s=>`<li>${esc(s.name)} · ${esc(s.reason)}</li>`).join('')}</ul></details>`:'')
    +`<ol id="batch-results" class="batch-results" hidden></ol>`;
  $('#upload-submit').textContent=items.length>1?`Importer les ${items.length} livres et mettre en file`:'Importer et mettre en file';
}
async function intakeOne(file,{batchId,opts,seen}){
  if(file.size>MAX_PDF_BYTES)return {status:'skipped',message:'trop lourd (50 Mo au plus)'};
  const header=new TextDecoder().decode(await file.slice(0,1024).arrayBuffer());
  if(!header.includes('%PDF-'))return {status:'skipped',message:'ce n’est pas un PDF valide'};
  const hash=await sha256(file);
  if(seen.has(hash))return {status:'duplicate',message:`doublon dans ce lot (${seen.get(hash)})`};
  seen.set(hash,file.name);
  const dup=await supabase.from('books').select('id,title,status,source_object_path,source_bytes,batch_id').eq('source_sha256',hash).maybeSingle();
  if(dup.error)throw dup.error;
  let bookId,runId,path;
  if(dup.data){
    if(dup.data.status!=='uploading')return {status:'duplicate',bookId:dup.data.id,message:`déjà dans le Studio (« ${dup.data.title} »)`};
    // Envoi interrompu lors d'un dépôt précédent : on reprend ce même livre, sans en créer un autre.
    bookId=dup.data.id;path=dup.data.source_object_path;
    const run=await supabase.from('processing_runs').select('id').eq('book_id',bookId).order('run_number',{ascending:false}).limit(1).maybeSingle();
    if(run.error||!run.data?.id)throw run.error||new Error('reprise impossible (run introuvable)');
    runId=run.data.id;
    const info=await supabase.storage.from('tourne-originals').info(path);
    if(!info.data||Number(info.data.size)!==file.size)await uploadPdf(file,path,()=>{});
  }else{
    const safeName=file.name.normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^a-zA-Z0-9._-]+/g,'-').slice(-120);
    bookId=crypto.randomUUID();path=`${bookId}/original/${safeName}`;
    const title=file.name.replace(/\.pdf$/i,'').replace(/[._-]+/g,' ').replace(/\s+/g,' ').trim().slice(0,180)||'Livre à identifier';
    const {private:isPrivate,client_id,video:_video,book_kind,...production}=opts;
    const row={id:bookId,title,language_code:'fr',metadata_verified:false,source_filename:file.name,source_object_path:path,source_sha256:hash,source_bytes:file.size,status:'uploading',created_by:currentUser.id,batch_id:batchId,...production};
    if(client_id)row.client_id=client_id;
    if(book_kind)row.book_kind=book_kind;
    if(isPrivate||!opts.audio_wanted)row.bibliographic_metadata={engine_visibility:'private',engine_tag:client_id?'client':'lot-prive'};
    else if(client_id)row.bibliographic_metadata={engine_tag:'client'};
    const ins=await supabase.from('books').insert(row);
    if(ins.error){if(ins.error.code==='23505')return {status:'duplicate',message:'déjà dans le Studio'};throw ins.error;}
    const run=await supabase.from('processing_runs').insert({book_id:bookId,run_number:1,status:'queued'}).select().single();
    if(run.error)throw run.error;runId=run.data.id;
    const st=await supabase.from('stage_runs').insert(STAGES.map((s,i)=>({run_id:runId,stage_key:s[0],stage_order:i+1,label:s[1],status:i===0?'queued':'pending'})));
    if(st.error)throw st.error;
    await uploadPdf(file,path,()=>{});
  }
  const q=await supabase.rpc('tourne_enqueue_book',{p_book_id:bookId,p_run_id:runId});
  if(q.error)throw q.error;
  // Livre animé demandé : noté à l'état « Demandé » avec ses réglages. Rien ne démarre seul (feu vert de Dany).
  let videoNotee=true;
  if(opts.video){
    const v=await supabase.rpc('tourne_request_production',{p_book:bookId,p_service:'video',p_settings:opts.video});
    if(v.error){videoNotee=false;console.warn('Demande vidéo non notée :',v.error.message);}
  }
  clearResumableUpload(undefined,path,file);
  await supabase.from('audit_events').insert({book_id:bookId,run_id:runId,level:'info',event_type:'upload_queued',message:batchId?'PDF reçu dans un lot et mis en file.':'PDF reçu et mis en file.',details:{filename:file.name,bytes:file.size,sha256:hash,batch_id:batchId}});
  return {status:'queued',bookId,...(videoNotee?{}:{message:'en file · livre animé non noté, demande-le depuis sa fiche'})};
}
async function handleUpload(ev){
  ev.preventDefault();
  if(batchRunning)return;
  const message=$('#upload-message');message.className='form-message';message.textContent='';
  const {items}=batchPicked;
  if(!items.length){message.classList.add('error');message.textContent='Choisissez un ou plusieurs PDF, ou un ZIP de PDF.';return;}
  const refus=erreurOffre(lireOffre($('#upload-form')),items.length===1?batchPages.get(items[0]):null);
  if(refus){message.classList.add('error');message.textContent=refus;return;}
  const submit=$('#upload-submit');submit.disabled=true;batchRunning=true;
  const opts=batchOptionsPayload();const seen=new Map();let batchId=null;
  const leaveGuard=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',leaveGuard);
  try{
    if(items.length>1){
      const est=batchEstimate(batchEstimateData,items.length);
      const sources=[...new Set(items.map(i=>i.source||'PDF'))].slice(0,3).join(', ');
      const label=`${new Date().toLocaleDateString('fr-FR')} · ${items.length} livres · ${sources}`.slice(0,200);
      const b=await supabase.from('book_batches').insert({label,options:opts,file_count:items.length,estimate:{usd:est.usd,usd_high:est.usdHigh,chars:est.charsNeeded,fit_now:est.fitNow}}).select('id').single();
      if(b.error)throw b.error;batchId=b.data.id;
    }
    const list=$('#batch-results');if(list){list.hidden=false;list.innerHTML=items.map((it,i)=>`<li id="batch-r-${i}"><span>${esc(it.name)}</span><em>en attente d’envoi</em></li>`).join('');}
    let done=0;const counts={queued:0,duplicate:0,skipped:0,error:0};
    progress(1,`Envoi · 0 sur ${items.length}`);
    const mark=(i,cls,text)=>{const li=$(`#batch-r-${i}`);if(li){li.className=cls;li.querySelector('em').textContent=text;}};
    await runPool(items,2,async(it,i)=>{
      mark(i,'is-running','envoi…');
      let r;
      try{r=await intakeOne(await it.load(),{batchId,opts,seen});}
      catch(error){r={status:'error',message:safeError(error?.message||String(error))};}
      counts[r.status]=(counts[r.status]||0)+1;done++;
      mark(i,`is-${r.status}`,r.message||(r.status==='queued'?'en file':r.status));
      progress(done/items.length*100,`Envoi · ${done} sur ${items.length}`);
      return r;
    });
    const parts=[`${counts.queued} en file`];
    if(counts.duplicate)parts.push(`${counts.duplicate} doublon${counts.duplicate>1?'s':''} ignoré${counts.duplicate>1?'s':''}`);
    if(counts.skipped)parts.push(`${counts.skipped} écarté${counts.skipped>1?'s':''}`);
    if(counts.error)parts.push(`${counts.error} en erreur (redéposez le même lot pour les reprendre)`);
    message.textContent=`${parts.join(' · ')}. Suivi dans la file de traitement.`;
    if(counts.error)message.classList.add('error');
    $('#upload-status').textContent='Lot envoyé';
    await refreshAll().catch(()=>{});
    if(items.length===1&&counts.queued===1){$('#upload-dialog').close();resetUploadForm();notify('PDF reçu · traitement en file.');showView('queue');}
    else notify(`Lot envoyé : ${parts.join(' · ')}.`);
  }catch(error){
    message.classList.add('error');message.textContent=safeError(error?.message||'Erreur inconnue pendant l’import.');
  }finally{
    window.removeEventListener('beforeunload',leaveGuard);batchRunning=false;submit.disabled=false;
  }
}
function resetUploadForm(){$('#upload-form').reset();batchPages=new Map();batchPicked={items:[],skipped:[]};$('#batch-summary').hidden=true;$('#batch-summary').innerHTML='';$('#file-name').textContent='Choisir des PDF ou un ZIP, ou les déposer ici';$('#upload-submit').textContent='Importer et mettre en file';$('#upload-progress').hidden=true;}

// ---------------------------------------------------------------- File de traitement (état réel du moteur)
const QUEUE_LABELS={uploading:'Envoi en cours',waiting:'En attente',running:'En cours',paused:'En pause · crédit',published:'Publié',failed:'Échoué'};
const QUEUE_PILLS={uploading:'queued-pill',waiting:'queued-pill',running:'running-pill',paused:'review-pill',published:'done-pill',failed:'error-pill'};
const STEP_LABELS={ingest:'Pages',read:'Lecture du texte',narrate:'Voix',check_audio:'Contrôle audio',sound:'Fond sonore',release:'Préparation',publish:'Publication',smoke:'Vérification finale',done:'Terminé'};
let engineQueue=null,queueTimer=null,queueFilter='all';
function queueReason(b){
  if(b.state==='paused'){
    if((b.last_error||'').includes('budget_day'))return 'plafond de dépense du jour atteint · reprend seul';
    const when=b.next_run_at?new Date(b.next_run_at).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
    return `crédit de voix épuisé · reprend seul${when?` vers le ${when}`:''}`;
  }
  if(b.state==='failed')return FAIL_TEXT(b.last_error);
  if(b.state==='running'||b.state==='waiting')return b.step?STEP_LABELS[b.step]||b.step:'';
  if(b.state==='published')return b.private?'privé (essai)':'en ligne';
  return '';
}
const FAIL_TEXT=raisonEchec;
async function refreshQueue(){
  try{const r=await supabase.rpc('tourne_engine_queue',{p_limit:600});if(!r.error)engineQueue=r.data;}catch{}
  renderQueue();renderTodo();
}
function renderQueue(){
  const rows=$('#queue-rows'),empty=$('#queue-empty');if(!rows)return;
  if(!engineQueue){ // RPC indisponible : ancien affichage
    empty.hidden=jobs.length>0;
    rows.innerHTML=jobs.map(j=>`<tr><td><strong>${esc(j.books?.title||'Livre')}</strong></td><td>${fmtDate(j.created_at)}</td><td>—</td><td>${pill(j.status)}</td><td></td></tr>`).join('');return;
  }
  const all=engineQueue.books||[],batches=new Map((engineQueue.batches||[]).map(b=>[b.id,b]));
  const counts=Object.fromEntries(Object.keys(QUEUE_LABELS).map(k=>[k,0]));all.forEach(b=>counts[b.state]=(counts[b.state]||0)+1);
  const s=engineQueue.settings||{};
  const head=$('#queue-summary');
  if(head){
    const order=['waiting','running','paused','published','failed','uploading'];
    head.innerHTML=`<div class="queue-chips">${['all',...order].map(k=>`<button type="button" class="queue-chip${queueFilter===k?' active':''}" data-queue-filter="${k}">${k==='all'?'Tous':QUEUE_LABELS[k]} <b>${k==='all'?all.length:counts[k]||0}</b></button>`).join('')}</div>`
      +(s.breaker_tripped_at?`<p class="batch-warn">Moteur arrêté par le coupe-circuit (${esc(s.breaker_reason||'')}). Les livres restent en file.</p>`:'')
      +(counts.paused?`<p class="batch-warn">${counts.paused} livre${counts.paused>1?'s':''} en pause : crédit de voix ElevenLabs épuisé${s.el_reset_at?`, remise à zéro le ${new Date(s.el_reset_at).toLocaleDateString('fr-FR',{day:'numeric',month:'long'})}`:''}. ${counts.paused>1?'Ils reprennent':'Il reprend'} seul${counts.paused>1?'s':''}.</p>`:'')
      +(s.el_chars_remaining!=null?`<p class="muted">Crédit de voix restant : ${Number(s.el_chars_remaining).toLocaleString('fr-FR')} caractères sur ${Number(s.el_chars_limit||0).toLocaleString('fr-FR')} (relevé ${fmtDate(s.el_checked_at)}). ${s.parallel||3} livres traités en même temps.</p>`:'');
  }
  const rank={running:0,paused:1,waiting:2,uploading:3,failed:4,published:5};
  let list=all.filter(b=>queueFilter==='all'||b.state===queueFilter);
  list=[...list].sort((a,b)=>(rank[a.state]-rank[b.state])||(['waiting','running','paused'].includes(a.state)?new Date(a.created_at)-new Date(b.created_at):new Date(b.created_at)-new Date(a.created_at)));
  empty.hidden=list.length>0;
  rows.innerHTML=list.slice(0,400).map(b=>`<tr class="table-row" data-book="${b.id}"><td><strong>${esc(b.title||b.source_filename||'Livre')}</strong>${b.private?' <span class="queue-label">privé</span>':''}</td><td>${fmtDate(b.created_at)}</td><td>${esc(batches.get(b.batch_id)?.label||'—')}</td><td><span class="status-pill ${QUEUE_PILLS[b.state]||''}"><i></i>${esc(QUEUE_LABELS[b.state]||b.state)}</span></td><td>${esc(queueReason(b))}${Number(b.cost_usd)>0?` · ${Number(b.cost_usd).toFixed(2)} $`:''}</td></tr>`).join('');
}

function showView(view,{bookId=activeBookId,historyMode='push'}={}) {
  if(view==='projets')view='services';   // ancienne adresse de la page « Projets »
  if(view==='book'&&bookId)activeBookId=bookId;
  $$('.view').forEach(v=>v.hidden=true);
  const target=$(`#view-${view}`);if(target)target.hidden=false;
  $$('.nav-item').forEach(n=>{const on=n.dataset.view===view;n.classList.toggle('active',on);if(on)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
  $('#current-crumb').textContent=({overview:'Accueil',books:'Livres',queue:'File de traitement',logs:'Journal',couts:'Coûts',prix:'Prix',services:'Services et chantiers',clients:'Clients',styles:'Styles de film',effets:'Effets',wiki:'Wiki',book:'Fiche du livre'})[view]||'Tourne Studio';
  if(view!=='book')activeBookId=null;
  if(view==='services')import('./services.js?v=20261231-1').then(m=>m.montrerServices($('#view-services'),{supabase,service})).catch(()=>{$('#view-services').textContent='Services indisponibles pour le moment.';});
  if(view==='logs')renderLogs();
  if(view==='clients')montrerClients($('#view-clients'),{supabase,books,notify,etat:b=>stageFor(b.status),ouvrirLivre:id=>{showView('book',{bookId:id});renderBookDetail(id);},deposer:id=>openUpload(id)});
  if(view!=='clients'&&new URL(window.location.href).searchParams.has('client')){const u=new URL(window.location.href);u.searchParams.delete('client');u.searchParams.delete('onglet');window.history.replaceState(window.history.state,'',u);}
  if(view==='styles')import('./styles-film.js?v=20270101-2').then(m=>m.montrerStylesFilm($('#view-styles'),{supabase,notify})).catch(()=>{$('#view-styles').textContent='Styles indisponibles pour le moment.';});
  else document.body.classList.remove('presentation');
  if(view==='effets')import('./effets.js?v=20261229-1').then(m=>m.montrerEffets($('#view-effets'),{supabase})).catch(()=>{$('#view-effets').textContent='Effets indisponibles pour le moment.';});
  if(view==='wiki')import('./wiki.js?v=20261212-2').then(m=>m.montrerWiki($('#view-wiki'),{supabase})).catch(()=>{$('#view-wiki').textContent='Wiki indisponible pour le moment.';});
  if(view==='prix')import('./prix.js?v=20261231-1').then(m=>m.montrerPrix($('#view-prix'),{supabase,notify,surChange:g=>{grille=g;}})).catch(()=>{$('#view-prix').textContent='Prix indisponibles pour le moment.';});
  if(view==='couts')import('./couts-onglets.js?v=20270101-1').then(m=>m.montrerCoutsOnglets($('#view-couts'),{supabase,service})).catch(()=>{$('#view-couts').textContent='Coûts indisponible pour le moment.';});
  updateStudioHistory(view,{bookId,mode:historyMode});
  window.scrollTo({top:0,behavior:'smooth'});
}

$('#login-form').addEventListener('submit',async ev=>{
  ev.preventDefault();const email=$('#email').value.trim().toLowerCase();const message=$('#login-message');message.className='form-message';message.textContent='Envoi du lien…';
  const {error}=await supabase.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:window.location.origin+window.location.pathname.replace(/[^/]*$/,'')}});
  if(error){
    const reason=(error.message||'').toLowerCase();
    message.classList.add('error');
    message.textContent=reason.includes('rate limit')
      ? 'Trop de demandes en peu de temps. Attendez quelques minutes avant de réessayer.'
      : reason.includes('signups not allowed')
        ? 'Cette adresse n’est pas celle qui a été invitée. Vérifiez l’adresse préremplie du compte Tourne Studio.'
        : error.message;
    return;
  }
  message.textContent='Lien envoyé. Ouvrez le message reçu sur cette adresse.';
});
$('#sign-out').addEventListener('click',()=>supabase.auth.signOut());
// Délégation : fonctionne aussi pour les liens créés après coup (page Coûts) ; Ctrl/Cmd/Maj-clic garde l'ouverture dans un nouvel onglet.
document.addEventListener('click',ev=>{const link=ev.target.closest('[data-view]');if(!link||ev.defaultPrevented||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;ev.preventDefault();showView(link.dataset.view);});
$$('[data-action="new-book"]').forEach(el=>el.addEventListener('click',openUpload));
$('#close-upload').addEventListener('click',()=>$('#upload-dialog').close());$('#cancel-upload').addEventListener('click',()=>$('#upload-dialog').close());
$('#upload-dialog').addEventListener('cancel',ev=>{if(batchRunning){ev.preventDefault();notify('Envoi du lot en cours : gardez cette fenêtre ouverte.');}});
const pdfPicker=$('#pdf-file'),pdfDrop=$('.upload-drop');
pdfPicker.addEventListener('change',ev=>{if(batchRunning)return;const files=ev.target.files;if(files&&files.length)scanPicked(files).catch(error=>{$('#upload-message').className='form-message error';$('#upload-message').textContent=safeError(error.message);});});
pdfDrop.addEventListener('dragover',ev=>{ev.preventDefault();pdfDrop.classList.add('drag-over');});
pdfDrop.addEventListener('dragleave',ev=>{if(!pdfDrop.contains(ev.relatedTarget))pdfDrop.classList.remove('drag-over');});
pdfDrop.addEventListener('drop',ev=>{ev.preventDefault();pdfDrop.classList.remove('drag-over');if(batchRunning)return;const files=ev.dataTransfer?.files;if(!files||!files.length)return;scanPicked(files).catch(error=>{$('#upload-message').className='form-message error';$('#upload-message').textContent=safeError(error.message);});});
$('#upload-form').addEventListener('input',()=>{if(!batchRunning)renderBatchPrice();});
$('#upload-form').addEventListener('change',ev=>{if(!batchRunning)renderBatchPrice();if(ev.target.id==='upload-client'){renderOfferFields(ev.target.value);}if(ev.target.matches('input[name="voice_mode"],input[type="checkbox"],#upload-client')&&batchPicked.items.length&&!batchRunning)renderBatchSummary();});
document.addEventListener('click',ev=>{const chip=ev.target.closest('[data-queue-filter]');if(chip){queueFilter=chip.dataset.queueFilter;renderQueue();}});
// File visible : actualisée toutes les 20 s tant qu'elle est affichée.
setInterval(()=>{if(currentUser&&!$('#view-queue').hidden&&!document.hidden)refreshQueue();},20000);
$('#upload-form').addEventListener('submit',handleUpload);
$('#book-back').addEventListener('click',()=>showView('books'));
document.addEventListener('click',ev=>{const f=ev.target.closest('[data-book-filter]');if(f){bookFilter={...bookFilter,etat:f.dataset.bookFilter,texte:'',client:''};const i=$('#books-search');if(i)i.value='';renderBooks();}const chip=ev.target.closest('[data-book-chip]');if(chip){bookFilter.etat=chip.dataset.bookChip;renderBooks();}},true);
$('#books-search')?.addEventListener('input',ev=>{bookFilter.texte=ev.target.value;renderBooks();});
$('#books-client')?.addEventListener('change',ev=>{bookFilter.client=ev.target.value;renderBooks();});
$('#menu-toggle')?.addEventListener('click',()=>{const s=$('#sidebar');const open=!s.classList.contains('open');s.classList.toggle('open',open);$('#menu-toggle').setAttribute('aria-expanded',String(open));});
document.addEventListener('click',ev=>{if(ev.target.closest('#main-nav .nav-item, .side-add')){$('#sidebar')?.classList.remove('open');$('#menu-toggle')?.setAttribute('aria-expanded','false');}});
$('#refresh-logs').addEventListener('click',refreshAll);
window.addEventListener('popstate',async ev=>{
  if(!currentUser)return;
  const requestedBookId=new URL(window.location.href).searchParams.get('book');
  if(requestedBookId&&books.some(book=>book.id===requestedBookId)){
    activeBookId=requestedBookId;showView('book',{bookId:requestedBookId,historyMode:'none'});await renderBookDetail(requestedBookId);return;
  }
  const urlPage=(new URL(window.location.href).searchParams.get('page')||'').replace(/^projets$/,'services');const view=STUDIO_VIEWS.includes(urlPage)?urlPage:STUDIO_VIEWS.includes(ev.state?.tourneStudioView)?ev.state.tourneStudioView:'books';
  showView(view,{historyMode:'none'});
});
document.addEventListener('click',async ev=>{
  const button=ev.target.closest('[data-copy-book-url]');if(!button)return;
  const url=bookPermalink(button.dataset.copyBookUrl);
  try{await navigator.clipboard.writeText(url);notify('Lien direct copié.');}
  catch{const input=$('#book-direct-url');if(input){input.value=url;input.focus();input.select();if(document.execCommand('copy'))notify('Lien direct copié.');else notify('Sélectionne et copie le lien affiché.');}}
});
document.addEventListener('input',ev=>{const card=ev.target.closest('[data-page-card]');if(!card)return;if(ev.target.matches('[data-segment-text],[data-segment-speaker],[data-segment-delivery]')){queuePageDraft(card);updateSegmentWarnings(card);return;}});
document.addEventListener('change',ev=>{const card=ev.target.closest('[data-page-card]');if(!card)return;if(ev.target.matches('[data-page-kind],[data-segment-type],[data-segment-typography]')){queuePageDraft(card);updateSegmentWarnings(card);}});
document.addEventListener('submit',ev=>{const form=ev.target.closest('[data-chapter-form]');if(form){ev.preventDefault();saveChapter(form).catch(error=>notify(`Chapitre non enregistré : ${safeError(error.message)}`));}});
document.addEventListener('click',ev=>{const costRetry=ev.target.closest('[data-cost-retry]');if(costRetry){loadBookCostSummary(activeBookId,costRetry);return;}const refresh=ev.target.closest('[data-book-refresh]');if(refresh){refresh.disabled=true;refresh.textContent='Actualisation…';refreshAll().finally(()=>{if(refresh.isConnected){refresh.disabled=false;refresh.textContent='Actualiser';}});return;}const stageRetry=ev.target.closest('[data-stage-retry]');if(stageRetry){retryStageFromCms(stageRetry);return;}const deliveryRetry=ev.target.closest('[data-outbox-retry]');if(deliveryRetry){retryOutboxDelivery(deliveryRetry);return;}const pagePreview=ev.target.closest('[data-page-preview]');if(pagePreview){openPagePreview(pagePreview);return;}const preview=ev.target.closest('[data-candidate-preview]');if(preview){previewReleaseCandidate(preview);return;}const addSegment=ev.target.closest('[data-add-segment]');if(addSegment){const card=addSegment.closest('[data-page-card]'),list=card.querySelector('.sequence-rows');list.querySelector('.dialogue-empty')?.remove();list.insertAdjacentHTML('beforeend',renderSequenceRow({segment_type:addSegment.dataset.addSegment},[]));updateSequenceRows(card);queuePageDraft(card);return;}const removeSegment=ev.target.closest('[data-remove-segment]');if(removeSegment){const card=removeSegment.closest('[data-page-card]');removeSegment.closest('[data-sequence-row]').remove();updateSequenceRows(card);queuePageDraft(card);updateSegmentWarnings(card);return;}const moveSegment=ev.target.closest('[data-segment-move]');if(moveSegment){const card=moveSegment.closest('[data-page-card]'),row=moveSegment.closest('[data-sequence-row]'),before=row.previousElementSibling,after=row.nextElementSibling;if(moveSegment.dataset.segmentMove==='up'&&before)row.parentNode.insertBefore(row,before);if(moveSegment.dataset.segmentMove==='down'&&after)row.parentNode.insertBefore(after,row);updateSequenceRows(card);queuePageDraft(card);return;}const removeChapter=ev.target.closest('[data-delete-chapter]');if(removeChapter){deleteChapter(removeChapter);return;}const reviewButton=ev.target.closest('[data-page-review]');if(reviewButton){reviewPage(reviewButton);return;}const row=ev.target.closest('[data-book]');if(row){if(row.tagName==='A'){if(ev.metaKey||ev.ctrlKey)return;ev.preventDefault();}showView('book',{bookId:row.dataset.book});renderBookDetail(row.dataset.book);}});
$('#service-switch')?.replaceChildren(selecteur(service,s=>setService(s)));document.body.dataset.service=service;
init();
