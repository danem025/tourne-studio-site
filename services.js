// Page « Services » (ancienne page « Projets ») : un bloc par service — Livre audio, Livre animé, Commun — avec
// ce qu'il fait, son stack (fournisseurs et modèles), ses chiffres et son coût complet du mois, et ses chantiers.
// En tête : la comparaison des services (même calcul que la page Coûts). Le choix global Tout / Audio / Vidéo filtre.
// Sources : tourne_wiki_get (registre des services, modèles, étapes, fiches docs/projects) et tourne_spend_overview.
// Tout texte est inséré via textContent (jamais innerHTML).
import { fiche, listePR, filtrer as filtrerProjets } from './projets.js?v=20261212-2';
import { comparer } from './couts-onglets.js?v=20261224-1';
import { el, SERVICES } from './service.js?v=20261224-1';

export const BLOCS = [
  { id: 'audio', domaine: 'Audio', nom: 'Livre audio', icone: '♪',
    role: 'Un PDF d’éditeur devient un livre audio publié et vérifié : lecture des pages, voix, ambiance, publication.' },
  { id: 'video', domaine: 'Vidéo', nom: 'Livre animé', icone: '▶',
    role: 'Le même livre devient une vidéo animée : parallaxe des illustrations, caméra guidée par la lecture, plans IA en option.' },
  { id: 'commun', domaine: 'Commun', nom: 'Commun', icone: '◎',
    role: 'Ce qui sert aux deux : machines (GitHub Actions), base et fichiers (Supabase), alertes, Studio.' },
];

// Stack d'un service : fournisseurs du registre + modèles de ces fournisseurs (pur, testé).
export function stack(facts, domaine) {
  const services = (facts?.services || []).filter((s) => s.domaine === domaine);
  const noms = new Set(services.map((s) => s.nom.toLowerCase()));
  const modeles = (facts?.models || []).filter((m) => noms.has(String(m.provider || '').toLowerCase()));
  return { services, modeles };
}
export function blocsAffiches(service) {
  return service === 'tout' ? BLOCS : BLOCS.filter((b) => b.id === service || b.id === 'commun');
}

const usd = (n) => Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'USD' });
const quand = (s) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function blocService(b, { facts, projets, cout, voirTermines }) {
  const { services, modeles } = stack(facts, b.domaine);
  const chantiers = filtrerProjets(projets, { etat: voirTermines ? 'tous' : '', domaine: b.domaine });
  const chiffres = b.id === 'commun'
    ? (cout ? [`Ce mois : ${usd(cout.commun)} (réparti ${Math.round(cout.partAudio * 100)} % audio, ${Math.round(cout.partVideo * 100)} % animé)`] : [])
    : cout ? [`Coût complet ce mois : ${usd(cout[b.id].total)}`, `${cout[b.id].productions} production(s), ${cout[b.id].publiees} publiée(s)`,
      cout[b.id].parProduction != null ? `≈ ${usd(cout[b.id].parProduction)} par production du mois` : null] : [];
  return el('section', { class: `svc-bloc svc-${b.id}`, id: `service-${b.id}` },
    el('div', { class: 'svc-bloc-tete' }, el('h2', {}, `${b.icone} ${b.nom}`), el('p', { class: 'muted' }, b.role),
      chiffres.length ? el('p', { class: 'svc-chiffres' }, chiffres.filter(Boolean).join(' · ')) : null,
      b.id !== 'commun' ? el('p', { class: 'svc-liens' }, el('a', { href: `?page=books&service=${b.id}` }, 'Livres'), ' · ',
        el('a', { href: `?page=logs&service=${b.id}` }, 'Journal'), ' · ', el('a', { href: `?page=couts&service=${b.id}` }, 'Coûts')) : null),
    el('div', { class: 'svc-bloc-corps' },
      el('div', { class: 'wiki-carte' }, el('h3', {}, 'Stack'),
        services.length ? el('ul', {}, services.map((s) => el('li', {}, el('strong', {}, s.nom), ' : ', s.role || '', s.gratuit ? el('span', { class: 'wiki-muet' }, ' (gratuit)') : null)))
          : el('p', { class: 'wiki-muet' }, 'Aucun fournisseur déclaré.'),
        modeles.length ? [el('h4', {}, 'Modèles'), el('ul', {}, modeles.map((m) => el('li', {}, m.role, ' : ', el('code', {}, m.value))))] : null,
        b.id === 'audio' && facts?.steps?.length ? [el('h4', {}, 'Étapes du moteur'), el('p', {}, facts.steps.map((s) => el('code', {}, s)).flatMap((c, i) => (i ? [' → ', c] : [c])))] : null,
        b.id === 'video' ? el('p', { class: 'wiki-muet' }, 'Prototype : hors de la file du moteur. Ses étapes (nom commençant par « video ») et ses appels fal.ai sont comptés ici et dans la fiche du livre.') : null),
      el('div', { class: 'svc-chantiers' }, el('h3', {}, `Chantiers (${chantiers.length})`),
        chantiers.length ? chantiers.map(fiche) : el('p', { class: 'wiki-muet' }, 'Aucun chantier actif.'))));
}

export async function montrerServices(racine, { supabase, service = 'tout' }) {
  racine.classList.add('wiki-page');
  racine.replaceChildren(el('p', { class: 'wiki-muet' }, 'Chargement…'));
  const [w, c] = await Promise.all([
    supabase.rpc('tourne_wiki_get').then((r) => (r.error ? null : r.data), () => null),
    supabase.rpc('tourne_spend_overview').then((r) => (r.error ? null : r.data), () => null),
  ]);
  const proj = w?.projects; const facts = w?.facts || {};
  const entete = el('div', { class: 'page-heading' }, el('div', {}, el('h1', {}, 'Services et chantiers'),
    el('p', { class: 'muted' }, 'À quoi sert chaque service (Livre audio, Livre animé, Commun), avec quoi il tourne, ce qu’il coûte et ses chantiers en cours.'
      + (w?.published_at ? ` Mis à jour le ${quand(w.published_at)}.` : ''))));
  if (!w) { racine.replaceChildren(entete, el('div', { class: 'wiki-carte' }, el('p', {}, 'Services indisponibles pour le moment.'))); return; }
  const cout = c ? comparer(c) : null;
  let voirTermines = false;
  const zone = el('div', { class: 'svc-blocs' });
  const bascule = el('label', { class: 'svc-bascule' }, el('input', { type: 'checkbox', onchange: (ev) => { voirTermines = ev.target.checked; dessiner(); } }), ' Voir aussi les chantiers terminés');
  function dessiner() {
    zone.replaceChildren(...blocsAffiches(service).map((b) => blocService(b, { facts, projets: proj?.items || [], cout, voirTermines })));
  }
  dessiner();
  const alertes = [];
  if (proj?.problemes?.length) alertes.push(el('p', { class: 'wiki-alerte' }, 'Fiches à compléter : ', proj.problemes.join(' · ')));
  const seules = proj?.prs_sans_projet || [];
  const orphelines = seules.length ? el('details', { class: 'wiki-carte projet-orphelines' },
    el('summary', {}, `${seules.length} PR récente${seules.length > 1 ? 's' : ''} sans chantier`), listePR(seules, seules.length)) : null;
  const sommaire = el('nav', { class: 'chips svc-sommaire', 'aria-label': 'Aller à' }, blocsAffiches(service).map((b) => el('a', { class: 'chip', href: `#service-${b.id}`,
    onclick: (ev) => { ev.preventDefault(); racine.querySelector(`#service-${b.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, `${b.icone} ${b.nom}`)),
    c ? el('a', { class: 'chip', href: '?page=couts', 'data-view': 'couts' }, 'Comparer les coûts →') : null);
  racine.replaceChildren(...[entete, ...alertes, sommaire, bascule, zone, orphelines].filter(Boolean));
  if (service !== 'tout') racine.querySelector(`#service-${service}`)?.scrollIntoView?.({ block: 'start' });
}

export { SERVICES };
