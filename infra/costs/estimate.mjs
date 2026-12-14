#!/usr/bin/env node
/**
 * Portée : estimation des coûts mensuels sur Google Cloud et Firebase (région europe-west9, Paris).
 *
 * Utilisation :
 *   node infra/costs/estimate.mjs                                    tableaux Markdown des scénarios types
 *   node infra/costs/estimate.mjs --stockage 3000 --streaming 400    scénario personnalisé (Go, Go/mois)
 *   node infra/costs/estimate.mjs --json                             mêmes résultats, bruts (non arrondis), en JSON
 *   npm run costs -- --stockage 3000 --streaming 400
 *
 * Aucune dépendance (Node.js 24). Montants en dollars US, hors TVA et autres taxes.
 * Unités : 1 Go = 1 Gio = 2^30 octets et 1 To = 1 024 Go, comme dans l’application
 * (src/lib/format.ts, base 1024) et comme dans la facturation Google (GiB).
 *
 * Organisation : PRIX (prix unitaires officiels), HYPOTHESES et PROFILS (usage supposé), puis les
 * calculs et l’affichage. Explications et résultats commentés : docs/COUTS.md.
 */

const VERIFICATION = 'décembre 2026'
const REGION = 'europe-west9'

// ─────────────────────────────────────────────────────────────────────────────
// Prix unitaires officiels, en USD hors taxes. Source et date de vérification sur chaque ligne.
// Volumes en Gio (« Go » dans ce fichier) sauf Firebase Hosting, publié en GB décimaux.
// ─────────────────────────────────────────────────────────────────────────────

const PRIX = {
  cloudStorage: {
    // Stockage, bucket régional europe-west9, $ par Go et par mois
    standardGoMois: 0.023, // https://cloud.google.com/storage/pricing — décembre 2026
    nearlineGoMois: 0.013, // https://cloud.google.com/storage/pricing — décembre 2026
    coldlineGoMois: 0.006, // https://cloud.google.com/storage/pricing — décembre 2026
    archiveGoMois: 0.0025, // https://cloud.google.com/storage/pricing — décembre 2026
    // Opérations, bucket régional, espace de noms plat, $ pour 1 000 opérations
    classeAMille: 0.005, // classe Standard — https://cloud.google.com/storage/pricing — décembre 2026
    classeBMille: 0.0004, // classe Standard — https://cloud.google.com/storage/pricing — décembre 2026
    nearlineClasseAMille: 0.01, // https://cloud.google.com/storage/pricing — décembre 2026
    nearlineClasseBMille: 0.001, // https://cloud.google.com/storage/pricing — décembre 2026
    coldlineClasseAMille: 0.02, // https://cloud.google.com/storage/pricing — décembre 2026
    coldlineClasseBMille: 0.01, // https://cloud.google.com/storage/pricing — décembre 2026
    archiveClasseAMille: 0.05, // https://cloud.google.com/storage/pricing — décembre 2026
    archiveClasseBMille: 0.05, // https://cloud.google.com/storage/pricing — décembre 2026
    // Frais de récupération des classes froides, $ par Go lu
    recuperationNearlineGo: 0.01, // https://cloud.google.com/storage/pricing — décembre 2026
    recuperationColdlineGo: 0.02, // https://cloud.google.com/storage/pricing — décembre 2026
    recuperationArchiveGo: 0.05, // https://cloud.google.com/storage/pricing — décembre 2026
    // Durées minimales de stockage (suppression anticipée facturée comme si l’objet était resté)
    dureeMinNearlineJours: 30, // https://cloud.google.com/storage/pricing — décembre 2026
    dureeMinColdlineJours: 90, // https://cloud.google.com/storage/pricing — décembre 2026
    dureeMinArchiveJours: 365, // https://cloud.google.com/storage/pricing — décembre 2026
    // Transfert sortant vers Internet, destinations mondiales hors Asie et Australie,
    // paliers mensuels par compte de facturation ($ par Go)
    transfertInternet: [
      { jusquaGo: 10 * 1024, usdParGo: 0.12 }, // 0 à 10 Tio — https://cloud.google.com/storage/pricing — décembre 2026
      { jusquaGo: 150 * 1024, usdParGo: 0.11 }, // 10 à 150 Tio — https://cloud.google.com/storage/pricing — décembre 2026
      { jusquaGo: Infinity, usdParGo: 0.08 }, // au-delà de 150 Tio — https://cloud.google.com/storage/pricing — décembre 2026
    ],
    // Bucket lu par un service Google Cloud d’une autre région d’Europe (Transcoder en europe-west1), $ par Go
    transfertEuropeVersEuropeGo: 0.02, // https://cloud.google.com/storage/pricing — décembre 2026
    // Offre « Always Free » de Cloud Storage : réservée à ces régions, donc NON appliquée à europe-west9.
    // Les quotas sans frais de Cloud Storage for Firebase suivent la même règle pour les buckets *.firebasestorage.app.
    alwaysFree: {
      regions: ['us-central1', 'us-east1', 'us-west1'], // https://cloud.google.com/storage/pricing — décembre 2026
      stockageGoMois: 5, // https://cloud.google.com/storage/pricing — décembre 2026
      classeA: 5_000, // https://cloud.google.com/storage/pricing — décembre 2026
      classeB: 50_000, // https://cloud.google.com/storage/pricing — décembre 2026
      sortantGo: 100, // depuis l’Amérique du Nord seulement — https://cloud.google.com/storage/pricing — décembre 2026
    },
  },

  firestore: {
    // Édition Standard, base (default) en europe-west9, $ pour 100 000 opérations
    lecturesCentMille: 0.036, // https://cloud.google.com/firestore/pricing — décembre 2026
    ecrituresCentMille: 0.107, // https://cloud.google.com/firestore/pricing — décembre 2026
    suppressionsCentMille: 0.012, // https://cloud.google.com/firestore/pricing — décembre 2026
    suppressionsTtlCentMille: 0.012, // sans quota gratuit — https://cloud.google.com/firestore/pricing — décembre 2026
    stockageGoMois: 0.179, // https://cloud.google.com/firestore/pricing — décembre 2026
    // Quota gratuit (une seule base gratuite par projet, quotas remis à zéro chaque jour vers minuit, heure du Pacifique)
    gratuitLecturesParJour: 50_000, // https://cloud.google.com/firestore/pricing — décembre 2026
    gratuitEcrituresParJour: 20_000, // https://cloud.google.com/firestore/pricing — décembre 2026
    gratuitSuppressionsParJour: 20_000, // https://cloud.google.com/firestore/pricing — décembre 2026
    gratuitStockageGo: 1, // https://cloud.google.com/firestore/pricing — décembre 2026
    gratuitSortantGoMois: 10, // https://cloud.google.com/firestore/pricing — décembre 2026
    sortantGo: 0.12, // de 10 Gio à 1 Tio par mois — https://cloud.google.com/firestore/pricing — décembre 2026
  },

  hosting: {
    // Firebase Hosting, forfait Blaze (GB décimaux)
    gratuitStockageGB: 10, // https://firebase.google.com/docs/hosting/usage-quotas-pricing — décembre 2026
    stockageGB: 0.026, // https://firebase.google.com/docs/hosting/usage-quotas-pricing — décembre 2026
    // La page https://firebase.google.com/pricing l’exprime en « 360 MB/jour » ; la documentation Hosting, en 10 GB/mois.
    gratuitTransfertGBMois: 10, // https://firebase.google.com/docs/hosting/usage-quotas-pricing — décembre 2026
    transfertGB: 0.15, // https://firebase.google.com/docs/hosting/usage-quotas-pricing — décembre 2026
  },

  fonctions: {
    // Cloud Run functions (= Cloud Functions for Firebase 2e génération), europe-west9 classée « Tier 1 »,
    // facturation à la requête, temps d’instance arrondi à 100 ms
    vcpuSeconde: 0.000024, // https://cloud.google.com/run/pricing — décembre 2026
    goSeconde: 0.0000025, // https://cloud.google.com/run/pricing — décembre 2026
    millionRequetes: 0.4, // https://cloud.google.com/run/pricing — décembre 2026
    gratuitVcpuSecondes: 180_000, // par mois et par compte de facturation — https://cloud.google.com/run/pricing — décembre 2026
    gratuitGoSecondes: 360_000, // par mois et par compte de facturation — https://cloud.google.com/run/pricing — décembre 2026
    gratuitRequetes: 2_000_000, // par mois et par compte de facturation — https://cloud.google.com/run/pricing — décembre 2026
    arrondiSecondes: 0.1, // https://cloud.google.com/run/pricing — décembre 2026
    // Réponses des fonctions vers Internet : niveau Premium, vers l’Europe, palier 1 Gio à 1 Tio (aucune franchise appliquée)
    sortantInternetGo: 0.12, // https://cloud.google.com/vpc/network-pricing — décembre 2026
  },

  artifactRegistry: {
    gratuitGoMois: 0.5, // par compte de facturation — https://cloud.google.com/artifact-registry/pricing — décembre 2026
    goMois: 0.1, // https://cloud.google.com/artifact-registry/pricing — décembre 2026
  },

  cloudBuild: {
    gratuitMinutesMois: 2_500, // e2-standard-2, pool par défaut, offre promotionnelle — https://cloud.google.com/build/pricing — décembre 2026
    minuteE2Standard2: 0.006, // https://cloud.google.com/build/pricing — décembre 2026
  },

  logging: {
    gratuitGoMois: 50, // par projet — https://cloud.google.com/stackdriver/pricing — décembre 2026
    go: 0.5, // https://cloud.google.com/stackdriver/pricing — décembre 2026
  },

  authentification: {
    connexionGoogle: 0, // sans Identity Platform : sans frais — https://firebase.google.com/pricing — décembre 2026
    gratuitMauIdentityPlatform: 50_000, // si Identity Platform était activé — https://firebase.google.com/pricing — décembre 2026
  },

  transcoder: {
    // $ par minute de sortie et par flux vidéo produit (le prix ne dépend que de la résolution de sortie)
    SD: 0.015, // moins de 1280×720 — https://cloud.google.com/transcoder/pricing — décembre 2026
    HD: 0.03, // de 1280×720 à 1920×1080 — https://cloud.google.com/transcoder/pricing — décembre 2026
    UHD: 0.06, // au-delà de 1920×1080 — https://cloud.google.com/transcoder/pricing — décembre 2026
    audioSeul: 0.005, // sortie audio seule — https://cloud.google.com/transcoder/pricing — décembre 2026
  },

  cdn: {
    // Cloud CDN, NON utilisé : sert seulement à chiffrer l’alternative
    sortieCacheEurope: [
      { jusquaGo: 10 * 1024, usdParGo: 0.08 }, // https://cloud.google.com/cdn/pricing — décembre 2026
      { jusquaGo: 150 * 1024, usdParGo: 0.055 }, // https://cloud.google.com/cdn/pricing — décembre 2026
      { jusquaGo: 1000 * 1024, usdParGo: 0.03 }, // https://cloud.google.com/cdn/pricing — décembre 2026
      { jusquaGo: Infinity, usdParGo: 0.02 }, // https://cloud.google.com/cdn/pricing — décembre 2026
    ],
    remplissageEuropeGo: 0.01, // remplissage du cache à l’intérieur de l’Europe — https://cloud.google.com/cdn/pricing — décembre 2026
    recherchesDixMille: 0.0075, // requêtes GET/HEAD — https://cloud.google.com/cdn/pricing — décembre 2026
  },

  equilibreur: {
    // Équilibreur de charge d’application externe, NON utilisé (requis par Cloud CDN)
    regleTransfertHeure: 0.025, // 5 premières règles, soit 18,25 $/mois — https://cloud.google.com/load-balancing/pricing — décembre 2026
    traitementSortantGo: 0.00936, // europe-west9 — https://cloud.google.com/load-balancing/pricing — décembre 2026
    traitementEntrantGo: 0.00936, // europe-west9 — https://cloud.google.com/load-balancing/pricing — décembre 2026
  },
}

// ─────────────────────────────────────────────────────────────────────────────
// Hypothèses d’usage (1 propriétaire et jusqu’à 3 comptes invités), tirées de l’architecture.
// ─────────────────────────────────────────────────────────────────────────────

const HYPOTHESES = {
  foyer: {
    comptes: 4, // 1 propriétaire + 3 comptes invités
    appareils: 8, // 2 appareils par compte (téléphone, ordinateur, tablette ou téléviseur)
    ouverturesParAppareilParJour: 2, // chaque ouverture : 4 requêtes delta (syncedAt > curseur) + le profil, 1 lecture minimum chacune
    reconnexionsParAppareilParJour: 2, // écoute coupée plus de 30 min (veille) : Firestore facture la requête comme une nouvelle
    appareilsOuvertsParEcriture: 2, // appareils dont l’écoute temps réel reçoit chaque modification (1 lecture chacun)
    resynchronisationsCompletesParMois: 1, // nouveau navigateur, cache effacé ou absence de plus de 150 jours : relecture complète
    connexionsGoogleParMois: 8, // appels à activateAccess (la revendication d’accès reste ensuite dans le jeton)
    modificationsManuellesParJour: 10, // favoris, collections, titres, réglages (1 écriture chacune)
  },

  exploitation: {
    deploiementsParMois: 4, // chaque déploiement : nouvelles ressources Hosting et reconstruction des fonctions
  },

  bibliotheque: {
    // Répartition du volume stocké et taille moyenne d’un fichier. Films et épisodes : débit vidéo du profil × durée,
    // ce qui donne des fichiers plus lourds (remux, 4K) dans les grandes bibliothèques.
    composition: [
      { genre: 'film', part: 0.5, dureeH: 2, sousTitres: 1 },
      { genre: 'episode', part: 0.25, dureeH: 0.75, sousTitres: 1 },
      { genre: 'video', part: 0.08, tailleMo: 300 }, // vidéos personnelles de quelques minutes
      { genre: 'musique', part: 0.08, tailleMo: 15 }, // mélange MP3, AAC et FLAC
      { genre: 'photo', part: 0.06, tailleMo: 4 }, // JPEG, HEIC
      { genre: 'livreAudio', part: 0.02, tailleMo: 250 }, // M4B ou MP3
      { genre: 'livre', part: 0.004, tailleMo: 5 }, // EPUB, PDF
      { genre: 'partition', part: 0.001, tailleMo: 2 },
      { genre: 'document', part: 0.005, tailleMo: 2 },
    ],
    vignetteKo: 55, // WebP de 30 à 80 Ko, une par média
    sousTitreKo: 60, // WebVTT, un par film ou épisode
    partVignettesParResync: 0.25, // part des vignettes affichées, donc téléchargées, par un nouvel appareil
    croissanceMensuelle: 0.02, // nouveaux imports : 2 % du volume par mois
    suppressionsMensuelles: 0.01, // éléments purgés de la corbeille : 1 % du volume par mois
    softDeleteJours: 7, // suppression réversible du bucket : octets supprimés facturés 7 jours de plus
  },

  envoi: {
    // Envoi reprenable depuis le navigateur (src/lib/cloud/uploads.ts)
    blocMo: 8,
    blocGrosFichierMo: 32,
    seuilGrosFichierGo: 2,
    // Google documente « un envoi reprenable = 1 opération de classe A » pour l’API JSON, sans préciser le cas du
    // point d’accès Firebase utilisé ici : on compte prudemment 1 opération A par requête (démarrage + chaque bloc).
    classeAParRequete: true,
  },

  lecture: {
    dureeSeanceVideoH: 1,
    requetesRangeParSeance: 20, // démarrage, index MP4, reprises après pause, déplacements dans la vidéo
    moParRequeteRange: 8, // plus 1 requête Range par tranche de 8 Mo transférée (Safari et iOS découpent beaucoup)
    appelsUrlParSeanceVideo: 2, // getMediaUrls : flux puis sous-titres
    ecrituresProgressionParHeure: 240, // position enregistrée au plus toutes les 15 s pendant la lecture
    ecrituresParSeance: 2, // pause et sortie
    morceauxParHeure: 15, // musique : 1 écriture (lastOpenedAt) par morceau
    requetesParMorceau: 3,
    appelsUrlParHeureMusique: 1, // file d’attente signée par lots de 50, URL valables 6 h
    goParHeureLivreAudio: 0.03, // environ 64 kbit/s
    dureeSeanceLivreAudioH: 1,
    ecrituresParHeureLecture: 60, // livres et partitions : position enregistrée à chaque page, au plus toutes les 15 s
    dureeSeanceLectureH: 0.5,
    moParFichierAutre: 5, // photos, livres, documents lus par le point d’accès Firebase : 1 opération B par fichier
  },

  firestore: {
    koParDocument: 3, // document média (2 à 4 Ko)
    koIndexParDocument: 7, // index automatiques et métadonnées comptés dans le stockage facturé
    koParTombe: 1, // élément purgé conservé 180 jours (TTL)
    dureeTombeJours: 180,
    partDocumentsAnnexes: 0.02, // collections, listes de lecture, séries, profils
    lecturesMinParOuverture: 5,
    lecturesParImport: 6, // prepareUpload (3), règles de sécurité Storage (2), completeUpload (1)
    ecrituresParImport: 3, // création, puis transaction de fin (média + profil)
    ecrituresParSuppression: 3, // mise à la corbeille, puis purge (pierre tombale + profil)
  },

  fonctions: {
    nombre: 11, // fonctions déployées (functions/src/index.ts)
    dureeAppelS: 0.25, // exécution typique de 50 à 400 ms, facturée 0,3 s
    partDemarrageAFroid: 0.3, // minInstances 0 : 30 % des appels démarrent une instance
    dureeDemarrageS: 3, // démarrage facturé
    vcpu: 1, // valeur par défaut de firebase-functions pour 256 Mio
    memoireGo: 0.25,
    reponseKo: 4,
    journalKo: 2, // journal structuré + journal de requête Cloud Run
    appelsMaintenanceParAppareilParJour: 2, // purgeExpiredTrash et cleanupStaleUploads, une fois par jour
    suppressionsParAppel: 10, // purgeMedia traite les éléments par lots
    imagesGo: 0.4, // images des fonctions dans Artifact Registry
    minutesBuildParFonction: 1.5,
  },

  hebergement: {
    moParAppareilEtDeploiement: 6, // 2 Mo de JS/CSS au premier chargement + modules à la demande (PDF.js, mediainfo)
    indexKo: 2, // index.html revalidé à chaque ouverture
    moParVersion: 12, // taille de dist/
    versionsConservees: 50,
  },

  cdn: {
    tauxSuccesCache: 0.1, // bibliothèque personnelle : la plupart des fichiers ne sont vus qu’une fois
  },

  importInitial: {
    jours: 30, // import de toute la bibliothèque étalé sur un mois
    partDemarrageAFroid: 0.01, // instances chaudes pendant un import continu
  },
}

// Profil d’usage type associé à chaque volume stocké (foyer de 1 à 4 personnes), par mois.
// « autresGo » : photos, livres, documents et téléchargements d’originaux.
const PROFILS = [
  { libelle: '100 Go', stockageGo: 100, heuresVideo: 8, goParHeureVideo: 2, heuresMusique: 30, heuresLivresAudio: 4, heuresLecture: 8, autresGo: 2 },
  { libelle: '500 Go', stockageGo: 500, heuresVideo: 20, goParHeureVideo: 2.5, heuresMusique: 40, heuresLivresAudio: 6, heuresLecture: 10, autresGo: 3 },
  { libelle: '1 To', stockageGo: 1024, heuresVideo: 35, goParHeureVideo: 3, heuresMusique: 50, heuresLivresAudio: 8, heuresLecture: 10, autresGo: 5 },
  { libelle: '2 To', stockageGo: 2048, heuresVideo: 45, goParHeureVideo: 4, heuresMusique: 60, heuresLivresAudio: 8, heuresLecture: 12, autresGo: 8 },
  { libelle: '5 To', stockageGo: 5120, heuresVideo: 60, goParHeureVideo: 6, heuresMusique: 60, heuresLivresAudio: 10, heuresLecture: 12, autresGo: 10 },
  { libelle: '10 To', stockageGo: 10240, heuresVideo: 70, goParHeureVideo: 8, heuresMusique: 60, heuresLivresAudio: 10, heuresLecture: 12, autresGo: 15 },
  { libelle: '20 To', stockageGo: 20480, heuresVideo: 80, goParHeureVideo: 10, heuresMusique: 60, heuresLivresAudio: 10, heuresLecture: 12, autresGo: 20 },
]

// Simulations du streaming : volumes regardés ou téléchargés par mois, pour deux volumes stockés.
const STREAMING_SIMULES_GO = [20, 100, 500, 1024, 2048, 5120]
const STOCKAGES_SIMULES_GO = [1024, 10240]

// Exemples de conversion (même calcul que functions/src/conversion.ts).
const CONVERSIONS = [
  { libelle: 'Film de 2 h, source 1080p (8 Go)', dureeS: 7200, hauteur: 1080, mode: 'mp4', sourceGo: 8, nombre: 1 },
  { libelle: 'Film de 2 h, source 1080p (8 Go)', dureeS: 7200, hauteur: 1080, mode: 'hls', sourceGo: 8, nombre: 1 },
  { libelle: 'Film de 2 h, source 4K (50 Go), sortie limitée à 1080p', dureeS: 7200, hauteur: 2160, mode: 'mp4', sourceGo: 50, nombre: 1 },
  { libelle: 'Épisode de 45 min, source 1080p (2 Go)', dureeS: 2700, hauteur: 1080, mode: 'mp4', sourceGo: 2, nombre: 1 },
  { libelle: 'Saison de 10 épisodes de 45 min', dureeS: 2700, hauteur: 1080, mode: 'mp4', sourceGo: 2, nombre: 10 },
  { libelle: '100 films de 2 h', dureeS: 7200, hauteur: 1080, mode: 'mp4', sourceGo: 8, nombre: 100 },
]

// ─────────────────────────────────────────────────────────────────────────────
// Calculs
// ─────────────────────────────────────────────────────────────────────────────

const MO_PAR_GO = 1024
const KO_PAR_GO = 1024 ** 2
const OCTETS_PAR_MO = 1024 ** 2
const HEURES_PAR_MOIS = 730 // convention de Google pour passer des prix horaires aux prix mensuels
const JOURS_PAR_MOIS = 365 / 12

const POSTES = ['stockage', 'transfert', 'requetes', 'baseDeDonnees', 'hebergement', 'backend', 'conversionVideo', 'cdn']

const somme = (valeurs) => valeurs.reduce((total, valeur) => total + valeur, 0)
const exces = (valeur, franchise) => Math.max(0, valeur - franchise)
const centimes = (montant) => Math.round(Number((montant * 100).toPrecision(12))) / 100

/** Coût d’un volume facturé par paliers mensuels. */
function parPaliers(quantite, paliers) {
  let cout = 0
  let debut = 0
  for (const { jusquaGo, usdParGo } of paliers) {
    if (quantite <= debut) break
    cout += (Math.min(quantite, jusquaGo) - debut) * usdParGo
    debut = jusquaGo
  }
  return cout
}

/** Gratuité Cloud Storage effectivement applicable dans la région du bucket (aucune en europe-west9). */
function gratuiteCloudStorage() {
  const offre = PRIX.cloudStorage.alwaysFree
  return offre.regions.includes(REGION) ? offre : { stockageGoMois: 0, classeA: 0, classeB: 0, sortantGo: 0 }
}

/** Profil type d’un volume quelconque : interpolation linéaire entre les deux profils voisins. */
function profilType(stockageGo) {
  const premier = PROFILS[0]
  const dernier = PROFILS[PROFILS.length - 1]
  if (stockageGo <= premier.stockageGo) return { ...premier, stockageGo, origine: `celui du scénario ${premier.libelle}` }
  if (stockageGo >= dernier.stockageGo) return { ...dernier, stockageGo, origine: `celui du scénario ${dernier.libelle}` }
  const index = PROFILS.findIndex((profil) => profil.stockageGo >= stockageGo)
  const [a, b] = [PROFILS[index - 1], PROFILS[index]]
  if (b.stockageGo === stockageGo) return { ...b, origine: `celui du scénario ${b.libelle}` }
  const t = (stockageGo - a.stockageGo) / (b.stockageGo - a.stockageGo)
  const profil = { stockageGo, origine: `interpolé entre les scénarios ${a.libelle} et ${b.libelle}` }
  for (const champ of ['heuresVideo', 'goParHeureVideo', 'heuresMusique', 'heuresLivresAudio', 'heuresLecture', 'autresGo']) {
    profil[champ] = a[champ] + (b[champ] - a[champ]) * t
  }
  return profil
}

/** Même profil, toutes les durées multipliées pour atteindre le volume de streaming demandé. */
function ajusterStreaming(profil, streamingGo) {
  const base = activite(profil).streamingGo
  const facteur = base > 0 ? streamingGo / base : 0
  return {
    ...profil,
    facteur,
    heuresVideo: profil.heuresVideo * facteur,
    heuresMusique: profil.heuresMusique * facteur,
    heuresLivresAudio: profil.heuresLivresAudio * facteur,
    heuresLecture: profil.heuresLecture * facteur,
    autresGo: profil.autresGo * facteur,
  }
}

const genre = (nom) => HYPOTHESES.bibliotheque.composition.find((entree) => entree.genre === nom)

/** Activité mensuelle déduite d’un profil. */
function activite(profil) {
  const L = HYPOTHESES.lecture
  const morceaux = profil.heuresMusique * L.morceauxParHeure
  const goVideo = profil.heuresVideo * profil.goParHeureVideo
  const goMusique = (morceaux * genre('musique').tailleMo) / MO_PAR_GO
  const goLivresAudio = profil.heuresLivresAudio * L.goParHeureLivreAudio
  // Flux servis par URL signée (vidéo, musique, livres audio) ; les « autres » passent par le point d’accès Firebase.
  const goSignes = goVideo + goMusique + goLivresAudio
  return {
    seancesVideo: profil.heuresVideo / L.dureeSeanceVideoH,
    seancesLivresAudio: profil.heuresLivresAudio / L.dureeSeanceLivreAudioH,
    seancesLecture: profil.heuresLecture / L.dureeSeanceLectureH,
    morceaux,
    goVideo,
    goMusique,
    goLivresAudio,
    goSignes,
    fichiersAutres: (profil.autresGo * MO_PAR_GO) / L.moParFichierAutre,
    streamingGo: goSignes + profil.autresGo,
  }
}

/** Nombre de médias de chaque genre pour un volume stocké. */
function genres(stockageGo, profil) {
  return HYPOTHESES.bibliotheque.composition.map((entree) => {
    const tailleGo = entree.dureeH ? profil.goParHeureVideo * entree.dureeH : entree.tailleMo / MO_PAR_GO
    return { ...entree, tailleGo, sousTitres: entree.sousTitres ?? 0, elements: (stockageGo * entree.part) / tailleGo }
  })
}

/** Opérations Cloud Storage d’un import (fraction de chaque genre importée). */
function envoi(liste, fraction) {
  const E = HYPOTHESES.envoi
  const resultat = { fichiers: 0, classeAPrudente: 0, classeADocumentee: 0, classeB: 0 }
  for (const entree of liste) {
    const n = entree.elements * fraction
    const blocMo = entree.tailleGo > E.seuilGrosFichierGo ? E.blocGrosFichierMo : E.blocMo
    const blocs = Math.max(1, Math.ceil((entree.tailleGo * MO_PAR_GO) / blocMo))
    resultat.fichiers += n
    // Original : démarrage + 1 requête par bloc ; vignette et sous-titres : démarrage + 1 bloc.
    resultat.classeAPrudente += n * (1 + blocs + 2 + 2 * entree.sousTitres)
    // Règle documentée pour l’API JSON : 1 opération A par objet envoyé.
    resultat.classeADocumentee += n * (2 + entree.sousTitres)
    // completeUpload : existence, métadonnées et premiers octets de l’original, puis de la vignette et des sous-titres.
    resultat.classeB += n * (3 + 2 + 2 * entree.sousTitres)
  }
  return resultat
}

/** Fonctions : temps d’instance facturé, gratuité mensuelle déduite, réseau sortant et journaux. */
function calculFonctions(appels, partDemarrageAFroid) {
  const F = HYPOTHESES.fonctions
  const P = PRIX.fonctions
  const factureParAppel = Math.ceil(F.dureeAppelS / P.arrondiSecondes - 1e-9) * P.arrondiSecondes
  const secondes = appels * (factureParAppel + partDemarrageAFroid * F.dureeDemarrageS)
  const vcpuSecondes = secondes * F.vcpu
  const goSecondes = secondes * F.memoireGo
  const calcul =
    exces(vcpuSecondes, P.gratuitVcpuSecondes) * P.vcpuSeconde +
    exces(goSecondes, P.gratuitGoSecondes) * P.goSeconde +
    (exces(appels, P.gratuitRequetes) / 1e6) * P.millionRequetes
  const reseau = ((appels * F.reponseKo) / KO_PAR_GO) * P.sortantInternetGo
  const journaux = exces((appels * F.journalKo) / KO_PAR_GO, PRIX.logging.gratuitGoMois) * PRIX.logging.go
  return { appels, vcpuSecondes, goSecondes, cout: calcul + reseau + journaux }
}

function totaliser(composantes) {
  const arrondies = Object.fromEntries(POSTES.map((poste) => [poste, centimes(composantes[poste])]))
  return { composantes, arrondies, total: centimes(somme(POSTES.map((poste) => arrondies[poste]))) }
}

/** Coût mensuel d’un scénario : volume stocké + profil d’usage. */
function estimer(libelle, stockageGo, profil) {
  const { foyer, bibliotheque: B, lecture: L, firestore: F, fonctions: Fn, hebergement: Hh } = HYPOTHESES
  const D = JOURS_PAR_MOIS
  const gratuit = gratuiteCloudStorage()
  const liste = genres(stockageGo, profil)
  const medias = somme(liste.map((entree) => entree.elements))
  const sousTitres = somme(liste.map((entree) => entree.elements * entree.sousTitres))
  const imports = envoi(liste, B.croissanceMensuelle)
  const suppressions = medias * B.suppressionsMensuelles
  const a = activite(profil)

  // Stockage : originaux, vignettes, sous-titres et octets supprimés encore conservés 7 jours.
  const vignettesGo = (medias * B.vignetteKo) / KO_PAR_GO
  const sousTitresGo = (sousTitres * B.sousTitreKo) / KO_PAR_GO
  const softDeleteGo = stockageGo * B.suppressionsMensuelles * (B.softDeleteJours / D)
  const stockeGo = stockageGo + vignettesGo + sousTitresGo + softDeleteGo
  const stockage = exces(stockeGo, gratuit.stockageGoMois) * PRIX.cloudStorage.standardGoMois

  // Transfert sortant : streaming et téléchargements, plus les vignettes vues sur chaque appareil.
  const vignettesLues = imports.fichiers * foyer.appareils + medias * B.partVignettesParResync * foyer.resynchronisationsCompletesParMois
  const transfertGo = a.streamingGo + (vignettesLues * B.vignetteKo) / KO_PAR_GO
  const transfert = parPaliers(exces(transfertGo, gratuit.sortantGo), PRIX.cloudStorage.transfertInternet)

  // Requêtes Cloud Storage : lectures Range (classe B), envois et listes avant purge (classe A).
  const requetesRange =
    (a.seancesVideo + a.seancesLivresAudio) * L.requetesRangeParSeance +
    ((a.goVideo + a.goLivresAudio) * MO_PAR_GO) / L.moParRequeteRange +
    a.morceaux * L.requetesParMorceau
  const operationsB = requetesRange + a.fichiersAutres + vignettesLues + imports.classeB
  const operationsA = (HYPOTHESES.envoi.classeAParRequete ? imports.classeAPrudente : imports.classeADocumentee) + suppressions * 2
  const requetes =
    (exces(operationsA, gratuit.classeA) / 1000) * PRIX.cloudStorage.classeAMille +
    (exces(operationsB, gratuit.classeB) / 1000) * PRIX.cloudStorage.classeBMille

  // Firestore : quotas gratuits quotidiens, relectures complètes comptées le jour où elles ont lieu.
  const ecrituresMois =
    profil.heuresVideo * L.ecrituresProgressionParHeure +
    a.seancesVideo * L.ecrituresParSeance +
    a.morceaux +
    profil.heuresLivresAudio * L.ecrituresProgressionParHeure +
    a.seancesLivresAudio * L.ecrituresParSeance +
    profil.heuresLecture * L.ecrituresParHeureLecture +
    imports.fichiers * F.ecrituresParImport +
    suppressions * F.ecrituresParSuppression +
    foyer.connexionsGoogleParMois
  const ecrituresJour = ecrituresMois / D + foyer.modificationsManuellesParJour
  const modifiesJour =
    (a.seancesVideo + a.morceaux + a.seancesLivresAudio + a.seancesLecture + imports.fichiers + suppressions) / D +
    foyer.modificationsManuellesParJour
  const lecturesJour =
    foyer.appareils * foyer.ouverturesParAppareilParJour * F.lecturesMinParOuverture +
    foyer.appareils * modifiesJour +
    foyer.appareils * foyer.reconnexionsParAppareilParJour * (F.lecturesMinParOuverture + modifiesJour / 2) +
    ecrituresJour * foyer.appareilsOuvertsParEcriture +
    (a.seancesVideo * L.appelsUrlParSeanceVideo + a.morceaux + a.seancesLivresAudio) / D +
    (imports.fichiers * F.lecturesParImport + foyer.connexionsGoogleParMois * 2 + suppressions) / D +
    foyer.appareils * Fn.appelsMaintenanceParAppareilParJour
  const documents = medias * (1 + F.partDocumentsAnnexes)
  const tombes = suppressions * (F.dureeTombeJours / D)
  const firestoreGo = (documents * (F.koParDocument + F.koIndexParDocument) + tombes * F.koParTombe) / KO_PAR_GO
  const Pf = PRIX.firestore
  const resync = foyer.resynchronisationsCompletesParMois
  const lecturesFacturees =
    D * exces(lecturesJour, Pf.gratuitLecturesParJour) +
    resync * (exces(lecturesJour + documents, Pf.gratuitLecturesParJour) - exces(lecturesJour, Pf.gratuitLecturesParJour))
  const ecrituresFacturees = D * exces(ecrituresJour, Pf.gratuitEcrituresParJour)
  const sortantFirestoreGo = ((lecturesJour * D + resync * documents) * F.koParDocument) / KO_PAR_GO
  const baseDeDonnees =
    (lecturesFacturees / 1e5) * Pf.lecturesCentMille +
    (ecrituresFacturees / 1e5) * Pf.ecrituresCentMille +
    (suppressions / 1e5) * Pf.suppressionsTtlCentMille +
    exces(firestoreGo, Pf.gratuitStockageGo) * Pf.stockageGoMois +
    exces(sortantFirestoreGo, Pf.gratuitSortantGoMois) * Pf.sortantGo

  // Firebase Hosting : ressources téléchargées après chaque déploiement, index.html à chaque ouverture.
  const deploiements = HYPOTHESES.exploitation.deploiementsParMois
  const hostingTransfertGB =
    (deploiements * foyer.appareils * Hh.moParAppareilEtDeploiement * OCTETS_PAR_MO +
      foyer.appareils * foyer.ouverturesParAppareilParJour * D * Hh.indexKo * 1024) /
    1e9
  const hostingStockageGB = (Hh.versionsConservees * Hh.moParVersion * OCTETS_PAR_MO) / 1e9
  const hebergement =
    exces(hostingTransfertGB, PRIX.hosting.gratuitTransfertGBMois) * PRIX.hosting.transfertGB +
    exces(hostingStockageGB, PRIX.hosting.gratuitStockageGB) * PRIX.hosting.stockageGB

  // Backend : fonctions, images Artifact Registry, minutes Cloud Build, journaux. Authentification Google sans frais.
  const appels =
    a.seancesVideo * L.appelsUrlParSeanceVideo +
    profil.heuresMusique * L.appelsUrlParHeureMusique +
    a.seancesLivresAudio +
    imports.fichiers * 2 +
    foyer.appareils * Fn.appelsMaintenanceParAppareilParJour * D +
    foyer.connexionsGoogleParMois +
    suppressions / Fn.suppressionsParAppel
  const fonctions = calculFonctions(appels, Fn.partDemarrageAFroid)
  const registre = exces(Fn.imagesGo, PRIX.artifactRegistry.gratuitGoMois) * PRIX.artifactRegistry.goMois
  const minutesBuild = deploiements * Fn.nombre * Fn.minutesBuildParFonction
  const build = exces(minutesBuild, PRIX.cloudBuild.gratuitMinutesMois) * PRIX.cloudBuild.minuteE2Standard2
  const backend = fonctions.cout + registre + build + PRIX.authentification.connexionGoogle

  const composantes = { stockage, transfert, requetes, baseDeDonnees, hebergement, backend, conversionVideo: 0, cdn: 0 }
  const volumes = {
    medias,
    objets: 2 * medias + sousTitres,
    stockeGo,
    transfertGo,
    goSignes: a.goSignes,
    requetesRange,
    operationsA,
    operationsB,
    documentsFirestore: documents,
    firestoreGo,
    lecturesFirestoreParJour: lecturesJour,
    ecrituresFirestoreParJour: ecrituresJour,
    appelsFonctions: appels,
    vcpuSecondes: fonctions.vcpuSecondes,
    minutesBuild,
  }
  return { libelle, stockageGo, streamingGo: a.streamingGo, profil, volumes, ...totaliser(composantes), cdn: alternativeCdn(composantes, volumes) }
}

/** Même scénario si les flux signés passaient par un équilibreur de charge et Cloud CDN (alternative non retenue). */
function alternativeCdn(composantes, volumes) {
  const C = PRIX.cdn
  const E = PRIX.equilibreur
  const manques = volumes.goSignes * (1 - HYPOTHESES.cdn.tauxSuccesCache)
  const regle = E.regleTransfertHeure * HEURES_PAR_MOIS
  const cdn =
    regle +
    parPaliers(volumes.goSignes, C.sortieCacheEurope) +
    manques * (C.remplissageEuropeGo + E.traitementSortantGo) +
    (volumes.requetesRange / 10_000) * C.recherchesDixMille
  // Le transfert sortant de Cloud Storage n’est plus facturé pour les octets servis par Cloud CDN.
  const transfert = parPaliers(exces(volumes.transfertGo - volumes.goSignes, gratuiteCloudStorage().sortantGo), PRIX.cloudStorage.transfertInternet)
  return { regleMois: regle, ...totaliser({ ...composantes, transfert, cdn }) }
}

/** Import de toute la bibliothèque (coût unique). Le transfert entrant est gratuit. */
function estimerImport(libelle, stockageGo, profil) {
  const { firestore: F, foyer, importInitial: I } = HYPOTHESES
  const Pf = PRIX.firestore
  const operations = envoi(genres(stockageGo, profil), 1)
  const coutRequetes = (classeA) => (classeA / 1000) * PRIX.cloudStorage.classeAMille + (operations.classeB / 1000) * PRIX.cloudStorage.classeBMille
  const ecrituresJour = (operations.fichiers * F.ecrituresParImport) / I.jours
  const lecturesJour = (operations.fichiers * F.lecturesParImport) / I.jours + ecrituresJour * foyer.appareilsOuvertsParEcriture
  const baseDeDonnees =
    I.jours *
    ((exces(lecturesJour, Pf.gratuitLecturesParJour) / 1e5) * Pf.lecturesCentMille +
      (exces(ecrituresJour, Pf.gratuitEcrituresParJour) / 1e5) * Pf.ecrituresCentMille)
  const backend = calculFonctions(operations.fichiers * 2, I.partDemarrageAFroid).cout
  const requetes = coutRequetes(operations.classeAPrudente)
  return {
    libelle,
    stockageGo,
    fichiers: operations.fichiers,
    operationsA: operations.classeAPrudente,
    operationsADocumentees: operations.classeADocumentee,
    requetes,
    requetesDocumentees: coutRequetes(operations.classeADocumentee),
    baseDeDonnees,
    backend,
    total: centimes(centimes(requetes) + centimes(baseDeDonnees) + centimes(backend)),
  }
}

/** Prix d’une conversion, calculé comme functions/src/conversion.ts, plus ses frais annexes. */
function estimerConversion(exemple) {
  const minutes = Math.max(1, Math.ceil(exemple.dureeS / 60))
  const haut = Math.min(exemple.hauteur || 720, 1080)
  const principal = { hauteur: haut - (haut % 2), mbits: haut >= 1080 ? 6 : haut >= 720 ? 3.5 : 1.5 }
  const rendus = exemple.mode === 'mp4' || haut <= 480 ? [principal] : [principal, { hauteur: 480, mbits: 1.4 }]
  const classe = (hauteur) => (hauteur < 720 ? 'SD' : hauteur <= 1080 ? 'HD' : 'UHD')
  const parMinute = somme(rendus.map((rendu) => PRIX.transcoder[classe(rendu.hauteur)]))
  const prixUnitaire = Math.round(minutes * parMinute * 100) / 100
  // Taille du résultat : débits vidéo de conversion.ts + une piste audio AAC à 160 kbit/s.
  const sortieGo = ((somme(rendus.map((rendu) => rendu.mbits)) + 0.16) * 1e6 * exemple.dureeS) / 8 / 1024 ** 3
  return {
    ...exemple,
    minutes: minutes * exemple.nombre,
    rendus: rendus.map((rendu) => `${rendu.hauteur}p ${classe(rendu.hauteur)}`).join(' + '),
    transcoder: prixUnitaire * exemple.nombre,
    lectureSource: exemple.sourceGo * PRIX.cloudStorage.transfertEuropeVersEuropeGo * exemple.nombre,
    stockageMois: sortieGo * PRIX.cloudStorage.standardGoMois * exemple.nombre,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Affichage
// ─────────────────────────────────────────────────────────────────────────────

const NBSP = '\u00a0'

function nombre(valeur, decimales = 0) {
  const [entier, fraction] = Math.abs(valeur).toFixed(decimales).split('.')
  const groupes = entier.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
  return `${valeur < 0 ? '−' : ''}${groupes}${fraction ? `,${fraction}` : ''}`
}

const usd = (montant) => `${nombre(centimes(montant), 2)}${NBSP}$`
const ecart = (montant) => `${montant > 0 ? '+' : ''}${usd(montant)}`
const pourcent = (part) => `${nombre(part * 100)}${NBSP}%`

function volume(go) {
  const to = go / 1024
  if (go >= 1024 && Math.abs(to - Math.round(to)) < 1e-9) return `${nombre(to)}${NBSP}To`
  if (go >= 1024 && !Number.isInteger(go)) return `${nombre(to, 2)}${NBSP}To`
  return `${nombre(go, go < 10 && !Number.isInteger(go) ? 1 : 0)}${NBSP}Go`
}

/** Tableau Markdown : les premières colonnes (texte) alignées à gauche, les suivantes (nombres) à droite. */
function tableau(entetes, lignes, colonnesTexte = 1) {
  const alignements = entetes.map((_, index) => (index < colonnesTexte ? '---' : '---:'))
  return [entetes, alignements, ...lignes].map((cellules) => `| ${cellules.join(' | ')} |`).join('\n')
}

const ENTETES_POSTES = ['Stockage', 'Transfert', 'Requêtes', 'Base de données', 'Hébergement', 'Backend', 'Conversion vidéo', 'CDN', 'Total/mois']
const cellulesCouts = (totaux) => [...POSTES.map((poste) => usd(totaux.arrondies[poste])), `**${usd(totaux.total)}**`]

/** Scénarios de stockage : une ligne par scénario, ou par scénario avec Cloud CDN. */
const tableauCouts = (resultats) =>
  tableau(
    ['Scénario', 'Streaming/mois', ...ENTETES_POSTES],
    resultats.map((r) => [r.libelle, volume(r.streamingGo), ...cellulesCouts(r)]),
  )

const tableauCdn = (resultats) =>
  tableau(
    ['Scénario', 'Streaming/mois', ...ENTETES_POSTES, 'Écart'],
    resultats.map((r) => [r.libelle, volume(r.streamingGo), ...cellulesCouts(r.cdn), ecart(r.cdn.total - r.total)]),
  )

/** Simulations du streaming : le volume stocké est fixe, une ligne par volume de streaming. */
const tableauSimulation = (resultats) =>
  tableau(
    ['Streaming/mois', ...ENTETES_POSTES, 'Part du transfert'],
    resultats.map((r) => [volume(r.streamingGo), ...cellulesCouts(r), pourcent(r.arrondies.transfert / r.total)]),
  )

const tableauSimulationCdn = (resultats) =>
  tableau(
    ['Streaming/mois', ...ENTETES_POSTES, 'Écart'],
    resultats.map((r) => [volume(r.streamingGo), ...cellulesCouts(r.cdn), ecart(r.cdn.total - r.total)]),
  )

const tableauVolumes = (resultats) =>
  tableau(
    ['Scénario', 'Médias', 'Objets', 'Opérations A/mois', 'Opérations B/mois', 'Lectures Firestore/jour', 'Écritures Firestore/jour', 'Appels de fonctions/mois', 'vCPU-s/mois'],
    resultats.map((r) => [
      r.libelle,
      nombre(r.volumes.medias),
      nombre(r.volumes.objets),
      nombre(r.volumes.operationsA),
      nombre(r.volumes.operationsB),
      nombre(r.volumes.lecturesFirestoreParJour),
      nombre(r.volumes.ecrituresFirestoreParJour),
      nombre(r.volumes.appelsFonctions),
      nombre(r.volumes.vcpuSecondes),
    ]),
  )

const tableauProfils = (resultats) =>
  tableau(
    ['Scénario', 'Vidéo', 'Débit vidéo moyen', 'Musique', 'Livres audio', 'Lecture', 'Autres fichiers', 'Streaming total'],
    resultats.map(({ libelle, profil, streamingGo }) => [
      libelle,
      `${nombre(profil.heuresVideo)}${NBSP}h`,
      `${nombre(profil.goParHeureVideo, 1)}${NBSP}Go/h`,
      `${nombre(profil.heuresMusique)}${NBSP}h`,
      `${nombre(profil.heuresLivresAudio)}${NBSP}h`,
      `${nombre(profil.heuresLecture)}${NBSP}h`,
      volume(profil.autresGo),
      volume(streamingGo),
    ]),
  )

function simulationStreaming(stockageGo) {
  const base = profilType(stockageGo)
  return STREAMING_SIMULES_GO.map((streamingGo) =>
    estimer(`stockage ${volume(stockageGo)}, streaming ${volume(streamingGo)}/mois`, stockageGo, ajusterStreaming(base, streamingGo)),
  )
}

function calculerTout() {
  const scenarios = PROFILS.map((profil) => estimer(profil.libelle, profil.stockageGo, profil))
  const simulations = STOCKAGES_SIMULES_GO.map((stockageGo) => ({ stockageGo, resultats: simulationStreaming(stockageGo) }))
  const conversions = CONVERSIONS.map(estimerConversion)
  const imports = PROFILS.map((profil) => estimerImport(profil.libelle, profil.stockageGo, profil))
  return { scenarios, simulations, conversions, imports }
}

function entete() {
  const { foyer } = HYPOTHESES
  return [
    `Estimation des coûts de Portée sur Google Cloud (${REGION}, Paris). Prix vérifiés en ${VERIFICATION}, en dollars US, hors TVA et autres taxes.`,
    `Unités : 1 Go = 2^30 octets, 1 To = 1${NBSP}024 Go. Montants mensuels arrondis au cent ; le total est la somme des postes arrondis.`,
    `Foyer supposé : ${foyer.comptes} comptes, ${foyer.appareils} appareils. Hypothèses détaillées dans infra/costs/estimate.mjs et docs/COUTS.md.`,
  ].join('\n')
}

function sortieMarkdown({ scenarios, simulations, conversions, imports }) {
  const blocs = [entete()]

  blocs.push(
    '### 1. Scénarios de stockage avec un profil d’usage type',
    tableauCouts(scenarios),
    'Profil d’usage associé à chaque scénario (par mois) :',
    tableauProfils(scenarios),
    'Volumes déduits, pour vérifier les quotas gratuits (Firestore : 50 000 lectures et 20 000 écritures par jour ; fonctions : 180 000 vCPU-s et 2 millions d’appels par mois) :',
    tableauVolumes(scenarios),
    'Alternative non retenue : flux vidéo et audio servis par un équilibreur de charge avec Cloud CDN ' +
      `(règle de transfert : ${usd(PRIX.equilibreur.regleTransfertHeure * HEURES_PAR_MOIS)}/mois ; ` +
      `taux de réussite du cache : ${pourcent(HYPOTHESES.cdn.tauxSuccesCache)}) :`,
    tableauCdn(scenarios),
  )

  simulations.forEach(({ stockageGo, resultats }, index) => {
    blocs.push(`### ${index + 2}. Simulation du streaming (volume stocké : ${volume(stockageGo)})`, tableauSimulation(resultats))
    if (index === 0) blocs.push('Même simulation avec Cloud CDN (alternative non retenue) :', tableauSimulationCdn(resultats))
  })

  const numero = simulations.length + 2
  blocs.push(
    `### ${numero}. Conversion vidéo : exemples (désactivée par défaut, rien n’est facturé sans confirmation)`,
    tableau(
      ['Exemple', 'Mode', 'Rendus', 'Minutes facturées', 'Transcoder', 'Lecture de la source (europe-west9 vers europe-west1)', 'Stockage du résultat'],
      conversions.map((c) => [
        c.libelle,
        c.mode === 'mp4' ? 'MP4' : 'HLS',
        c.rendus,
        nombre(c.minutes),
        `**${usd(c.transcoder)}**`,
        usd(c.lectureSource),
        `${usd(c.stockageMois)}/mois`,
      ]),
      3,
    ),
    `### ${numero + 1}. Import initial de toute la bibliothèque (coût unique, transfert entrant gratuit)`,
    tableau(
      ['Volume importé', 'Fichiers', 'Opérations A (1 par requête)', 'Requêtes', 'Base de données', 'Backend', 'Total', 'Requêtes si 1 opération par objet'],
      imports.map((i) => [
        i.libelle,
        nombre(i.fichiers),
        nombre(i.operationsA),
        usd(i.requetes),
        usd(i.baseDeDonnees),
        usd(i.backend),
        `**${usd(i.total)}**`,
        usd(i.requetesDocumentees),
      ]),
    ),
    `### ${numero + 2}. Gratuités prises en compte`,
    [
      '- Cloud Storage « Always Free » : non appliqué, réservé aux buckets us-central1, us-east1 et us-west1.',
      '- Firestore : 50 000 lectures, 20 000 écritures et 20 000 suppressions par jour, 1 Gio stocké, 10 Gio sortants par mois (base « (default) »).',
      '- Cloud Run functions : 180 000 vCPU-s, 360 000 Gio-s et 2 millions de requêtes par mois et par compte de facturation.',
      '- Firebase Hosting : 10 GB stockés et 10 GB transférés par mois.',
      '- Artifact Registry : 0,5 Gio. Cloud Build : 2 500 minutes par mois. Cloud Logging : 50 Gio par mois.',
      '- Authentification Google sans Identity Platform : sans frais. Transcoder, Cloud CDN, équilibreur de charge : aucune gratuité.',
    ].join('\n'),
  )
  return blocs.join('\n\n')
}

function sortiePersonnalisee(resultat) {
  const { profil } = resultat
  const ajustement =
    profil.facteur === undefined ? '' : `, durées multipliées par ${nombre(profil.facteur, 2)} pour atteindre le streaming demandé`
  return [
    entete(),
    `### Scénario personnalisé (volume stocké : ${volume(resultat.stockageGo)} ; streaming : ${volume(resultat.streamingGo)} par mois)`,
    `Profil d’usage : ${profil.origine}${ajustement}.`,
    tableau(
      ['Scénario', 'Streaming/mois', ...ENTETES_POSTES],
      [
        [resultat.libelle, volume(resultat.streamingGo), ...cellulesCouts(resultat)],
        ['Avec Cloud CDN (non retenu)', volume(resultat.streamingGo), ...cellulesCouts(resultat.cdn)],
      ],
    ),
    tableauProfils([resultat]),
    tableauVolumes([resultat]),
  ].join('\n\n')
}

// ─────────────────────────────────────────────────────────────────────────────
// Ligne de commande
// ─────────────────────────────────────────────────────────────────────────────

const AIDE = `Utilisation : node infra/costs/estimate.mjs [--stockage <Go>] [--streaming <Go/mois>] [--json]

  --stockage <Go>          volume stocké, en Go (1 To = 1 024 Go)
  --streaming <Go/mois>    volume regardé ou téléchargé par mois, en Go
  --json                   résultats bruts (non arrondis) au format JSON
  --aide                   affiche cette aide

Sans option : tableaux des scénarios types. Avec --stockage seul, le streaming suit le profil type de ce volume.
Avec --streaming seul, le volume stocké est de 1 To.

Exemple : npm run costs -- --stockage 3000 --streaming 400`

function lireOptions(argv) {
  const options = { json: false, aide: false, stockageGo: null, streamingGo: null }
  for (let index = 0; index < argv.length; index += 1) {
    const [nom, valeurDirecte] = argv[index].split(/=(.*)/s, 2)
    if (nom === '--json') options.json = true
    else if (nom === '--aide' || nom === '--help' || nom === '-h') options.aide = true
    else if (nom === '--stockage' || nom === '--streaming') {
      const texte = valeurDirecte ?? argv[++index]
      const valeur = Number(String(texte ?? '').replace(/\s/g, '').replace(',', '.'))
      if (texte === undefined || !Number.isFinite(valeur) || valeur < 0 || (nom === '--stockage' && valeur === 0)) {
        throw new Error(`Valeur invalide pour ${nom} : ${texte ?? '(absente)'}. Indiquez un nombre de Go, par exemple ${nom} 500.`)
      }
      options[nom === '--stockage' ? 'stockageGo' : 'streamingGo'] = valeur
    } else {
      throw new Error(`Option inconnue : ${argv[index]}`)
    }
  }
  return options
}

/** Remplace Infinity (dernier palier) par null dans le JSON. */
const sansInfini = (_, valeur) => (valeur === Infinity ? null : valeur)

function principal() {
  let options
  try {
    options = lireOptions(process.argv.slice(2))
  } catch (erreur) {
    console.error(`${erreur.message}\n\n${AIDE}`)
    process.exitCode = 1
    return
  }
  if (options.aide) {
    console.log(AIDE)
    return
  }
  const meta = { region: REGION, verification: VERIFICATION, devise: 'USD, hors TVA et autres taxes', unites: '1 Go = 2^30 octets, 1 To = 1024 Go' }

  if (options.stockageGo !== null || options.streamingGo !== null) {
    const stockageGo = options.stockageGo ?? 1024
    const type = profilType(stockageGo)
    const profil = options.streamingGo === null ? type : ajusterStreaming(type, options.streamingGo)
    const resultat = estimer(volume(stockageGo), stockageGo, profil)
    console.log(options.json ? JSON.stringify({ meta, scenario: resultat }, sansInfini, 2) : sortiePersonnalisee(resultat))
    return
  }

  const resultats = calculerTout()
  console.log(options.json ? JSON.stringify({ meta, prix: PRIX, hypotheses: HYPOTHESES, ...resultats }, sansInfini, 2) : sortieMarkdown(resultats))
}

principal()
