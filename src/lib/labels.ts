import type {
  AcompteExige,
  CategorieDepense,
  EtatMateriel,
  ModePaiement,
  Role,
  SourceProspect,
  StatutCandidature,
  StatutConge,
  StatutDossier,
  StatutTraduction,
  TypeConge,
  TypePaiement,
} from "@prisma/client";
import { xof } from "@/lib/format";

export const ROLES: { value: Role; label: string }[] = [
  { value: "CEO", label: "Direction" },
  { value: "ADMINISTRATEUR", label: "Administrateur" },
  { value: "ADMINISTRATEUR_SYSTEME", label: "Administrateur système" },
  { value: "RESPONSABLE_COMMERCIALE", label: "Responsable commerciale" },
  { value: "COMMERCIAL", label: "Commercial" },
  { value: "ASSISTANTE_ADMINISTRATIVE", label: "Assistante" },
  { value: "INFORMATICIEN_VISA", label: "Responsable production" },
  { value: "INFORMATICIEN_ECOLE", label: "Informaticien 2" },
  { value: "INFORMATICIEN_FRANCE", label: "Informaticien 3" },
  { value: "COACH", label: "Coach CF" },
  { value: "COACH_RP", label: "Coach RP" },
  { value: "TRADUCTEUR", label: "Traducteur" },
  { value: "COMMUNITY_MANAGER", label: "Social manager" },
  { value: "COMPTABLE", label: "Comptable" },
  { value: "MOYENS_GENERAUX", label: "Responsable moyens généraux" },
  { value: "PARTENAIRE", label: "Partenaire local" },
];

export function labelRole(role: Role) {
  return ROLES.find((item) => item.value === role)?.label ?? role;
}

export function labelRoles(roles: string) {
  return roles
    .split(",")
    .filter(Boolean)
    .map((role) => labelRole(role as Role))
    .join(", ");
}

/** Affiche le rôle principal et les rôles additionnels d'un compte. */
export function labelRolesCompte(role: Role, autresRoles: readonly Role[] = []) {
  return [...new Set([role, ...autresRoles])].map(labelRole).join(" · ");
}

export const ACTIONS_AUDIT: Record<string, string> = {
  OUVERTURE: "Dossier ouvert",
  CONVERSION: "Prospect converti",
  CLIENT: "Client créé",
  CLIENT_ARCHIVE: "Client archivé",
  CLIENT_RESTAURE: "Client restauré",
  CLIENT_SUPPRIME: "Client supprimé",
  CLIENT_ATTRIBUE: "Client attribué",
  CLIENT_FUSIONNE: "Clients fusionnés",
  COMPTE: "Compte utilisateur",
  COMPTE_SUPPRIME: "Compte supprimé",
  CLOTURE_ETAPE: "Étape clôturée",
  PAIEMENT: "Encaissement",
  DEPENSE: "Dépense saisie",
  DEPENSE_ANNULEE: "Dépense annulée",
  MONTANT_DEPENSE: "Montant de dépense corrigé",
  MONTANT_PAIEMENT: "Montant d'encaissement corrigé",
  PIECE_RECUE: "Pièce reçue",
  PIECE_CONSULTEE: "Document consulté",
  REAFFECTATION: "Réaffectation",
  RELANCE: "Mise en relance",
  REORIENTATION: "Réorientation",
  BOUCLE: "Étape reprise",
  MATERIEL: "Matériel ajouté",
  MATERIEL_SUPPRIME: "Matériel retiré de l'inventaire",
  DEMANDE_FONDS: "Demande de fonds",
  MONTANT_CONVENU: "Montant convenu modifié",
  TACHE_FAITE: "Tâche faite",
  TACHE_REPRISE: "Tâche rouverte",
  DELAI: "Échéance modifiée",
  CONTRAT_REQUIS: "Contrat et acompte exigés",
  CODE_SUIVI: "Suivi client",
  PROCEDURE: "Procédure",
  ECOLE: "École",
  CANDIDATURE: "Candidature",
  PARAMETRES: "Paramètres",
  PIECES_RELANCE: "Pièces manquantes demandées",
  PIECE_DEPOSEE_CLIENT: "Pièce déposée par le client",
  PIECE_REFUSEE: "Pièce refusée",
  PIECE_MANQUANTE: "Pièce signalée manquante",
  SIGNATURE: "Contrat signé",
  FACTURE_ENVOYEE: "Facture envoyée",
  COURRIER: "E-mail envoyé",
  DEVIS: "Devis",
  TRADUCTION: "Traduction",
  AUTOMATISATION: "Automatisation",
};

export const LANGUES = ["Français", "Anglais", "Espagnol", "Allemand", "Italien", "Portugais", "Néerlandais", "Arabe", "Chinois", "Russe", "Turc", "Polonais", "Roumain"];

export const STATUTS_TRADUCTION: Record<StatutTraduction, { label: string; ton: "edu" | "desk" | "vert" }> = {
  A_FAIRE: { label: "À faire", ton: "edu" },
  EN_COURS: { label: "En cours", ton: "desk" },
  TERMINEE: { label: "Livrée", ton: "vert" },
};

export const STATUTS_CANDIDATURE: Record<StatutCandidature, string> = {
  PROPOSEE: "Proposée",
  SOUMISE: "Soumise",
  ADMIS: "Admis",
  REFUSE: "Refusée",
  CHOISIE: "École retenue",
  ABANDONNEE: "Abandonnée",
};

export const TON_CANDIDATURE: Record<StatutCandidature, "edu" | "desk" | "mission" | "vert" | "cap" | "gris"> = {
  PROPOSEE: "edu",
  SOUMISE: "desk",
  ADMIS: "vert",
  REFUSE: "cap",
  CHOISIE: "mission",
  ABANDONNEE: "gris",
};

export const TYPES_ECOLE = ["Université publique", "École privée", "Collège", "École de langues", "Grande école"];

export function detailAudit(detail: string, masquer = false) {
  return detail
    .replace(/(?<![\w-])\d{4,}(?![\w-])/g, (montant) => (masquer ? "••••" : xof(Number(montant))))
    .replace(/\b[A-Z][A-Z_]{3,}\b/g, (code) => MODES.find((mode) => mode.value === code)?.label ?? code);
}

export function estLettreDefinitive(libelle: string) {
  return /d[ée]finitive/i.test(libelle) && /lettre|admission/i.test(libelle);
}

// Comme dans le cahier des charges, l'étape « vidéo d'information et signature du contrat » n'est pas numérotée.
export function numerosEtapes(etapes: { id: string; rang: number; jalon: string | null }[]) {
  const numeros = new Map<string, string>();
  let numero = 0;
  for (const etape of [...etapes].sort((a, b) => a.rang - b.rang)) {
    numeros.set(etape.id, etape.jalon === "CONTRAT" ? "Contrat" : String(++numero));
  }
  return numeros;
}

export const STATUTS: Record<StatutDossier, string> = {
  ORIENTATION: "Orientation",
  EN_COURS: "En cours",
  DECISION: "Décision",
  DEPART_SUIVI: "Départ et suivi",
  RELANCE: "Relance",
  REORIENTE: "Réorienté",
};

export const TON_STATUT: Record<StatutDossier, "edu" | "desk" | "mission" | "vert" | "cap" | "gris"> = {
  ORIENTATION: "edu",
  EN_COURS: "desk",
  DECISION: "mission",
  DEPART_SUIVI: "vert",
  RELANCE: "cap",
  REORIENTE: "gris",
};

export const SOURCES: { value: SourceProspect; label: string }[] = [
  { value: "TERRAIN", label: "Terrain" },
  { value: "RESEAUX_SOCIAUX", label: "Réseaux sociaux" },
  { value: "APPEL", label: "Appel" },
  { value: "APPORTEUR", label: "Apporteur d'affaire" },
  { value: "PARTENAIRE", label: "Partenaire local" },
];

export function labelSource(source: SourceProspect) {
  if (source === "FORMULAIRE") return "Formulaire public";
  return SOURCES.find((item) => item.value === source)?.label ?? source;
}

export const ETAPES_PIPELINE: { value: "CONTACT" | "RENDEZ_VOUS" | "PROPOSITION" | "CONTRAT" | "PAIEMENT"; label: string }[] = [
  { value: "CONTACT", label: "Premier contact" },
  { value: "RENDEZ_VOUS", label: "Rendez-vous de conseil" },
  { value: "PROPOSITION", label: "Proposition" },
  { value: "CONTRAT", label: "Contrat" },
  { value: "PAIEMENT", label: "Paiement" },
];

export const CATEGORIES_DOCUMENT = ["Identité", "Cursus", "Financier", "Visa", "Dossier"];

export function categorieDocument(libelle: string) {
  const texte = libelle.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/passeport|identite|cni|naissance|photo/.test(texte)) return "Identité";
  if (/diplome|releve|bulletin|cursus|attestation/.test(texte)) return "Cursus";
  if (/paiement|recu|facture|rib|financier/.test(texte)) return "Financier";
  if (/visa|casier|residence/.test(texte)) return "Visa";
  return "Dossier";
}

export const MODES: { value: ModePaiement; label: string; compte: string }[] = [
  { value: "ESPECES", label: "Espèces", compte: "571" },
  { value: "VIREMENT", label: "Virement", compte: "521" },
  { value: "WAVE", label: "Wave", compte: "5581" },
  { value: "ORANGE_MONEY", label: "Orange Money", compte: "5582" },
];

export const JOURNAUX: Record<string, string> = {
  VTE: "Ventes",
  CAI: "Caisse",
  ACH: "Achats",
  BQ: "Banque",
  OD: "Opérations diverses",
  "MNE WAVE": "Monnaie électronique Wave",
  "MNE ORANGE": "Monnaie électronique Orange",
  AN: "À nouveau",
};

function texteCompte(valeur?: string | null) {
  return (valeur ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function labelMode(mode: ModePaiement | null | undefined) {
  if (!mode) return "À payer";
  if (mode === "MOBILE_MONEY") return "Mobile money";
  return MODES.find((item) => item.value === mode)?.label ?? mode;
}

export function compteTresorerie(mode: ModePaiement, precision?: string | null) {
  if (mode === "WAVE") return "5581";
  if (mode === "ORANGE_MONEY") return "5582";
  if (mode === "MOBILE_MONEY") {
    const texte = texteCompte(precision);
    if (texte.includes("wave")) return "5581";
    if (texte.includes("orange")) return "5582";
    return "558";
  }
  return MODES.find((item) => item.value === mode)?.compte ?? "571";
}

export function familleReglement(mode: ModePaiement, precision?: string | null) {
  const compte = compteTresorerie(mode, precision);
  if (compte === "5581") return "Wave";
  if (compte === "5582") return "Orange Money";
  if (compte === "558") return "Mobile money non ventilé";
  return labelMode(mode);
}

export function libelleReglement(mode: ModePaiement, precision?: string | null) {
  const famille = familleReglement(mode, precision);
  if (mode === "WAVE" || mode === "ORANGE_MONEY" || mode === "MOBILE_MONEY") return famille;
  return precision ? `${famille} · ${precision}` : famille;
}

export function journalEncaissement(mode: ModePaiement, precision?: string | null) {
  const compte = compteTresorerie(mode, precision);
  if (compte === "5581") return "MNE WAVE";
  if (compte === "5582") return "MNE ORANGE";
  if (mode === "VIREMENT") return "BQ";
  return "CAI";
}

export function journalDepense(categorie: CategorieDepense, mode: ModePaiement, precision?: string | null) {
  if (categorie === "SALAIRES" || categorie === "IMPOTS" || categorie === "CHARGES_SOCIALES") return "OD";
  const journal = journalEncaissement(mode, precision);
  return journal === "CAI" ? "ACH" : journal;
}

export const TYPES_PAIEMENT: { value: TypePaiement; label: string }[] = [
  { value: "ACOMPTE_DOSSIER", label: "Acompte d'ouverture" },
  { value: "ACOMPTE_SCOLARITE", label: "Acompte de scolarité" },
  { value: "FRAIS", label: "Frais de procédure" },
  { value: "HONORAIRES_BASSIN", label: "Honoraires de soumission" },
  { value: "HONORAIRES_INVITATION", label: "Honoraires d'invitation" },
  { value: "DEPOT_PASSEPORT", label: "Dépôt du passeport" },
  { value: "AUTRE", label: "Autre encaissement" },
];

export function labelTypePaiement(type: TypePaiement) {
  return TYPES_PAIEMENT.find((item) => item.value === type)?.label ?? type;
}

export function typePourAcompte(acompte: AcompteExige): TypePaiement | null {
  if (acompte === "DOSSIER") return "ACOMPTE_DOSSIER";
  if (acompte === "SCOLARITE") return "ACOMPTE_SCOLARITE";
  if (acompte === "FRAIS") return "FRAIS";
  if (acompte === "BASSIN") return "HONORAIRES_BASSIN";
  if (acompte === "INVITATION") return "HONORAIRES_INVITATION";
  if (acompte === "PASSEPORT") return "DEPOT_PASSEPORT";
  if (acompte === "AUTRE") return "AUTRE";
  return null;
}

export const COMPTES: Record<string, string> = {
  "101": "Capital",
  "571": "Caisse",
  "521": "Banque",
  "558": "Mobile money non ventilé",
  "5581": "Wave",
  "5582": "Orange Money",
  "664": "Charges fiscales et sociales",
  "411": "Clients",
  "706": "Prestations de services",
  "605": "Fournitures",
  "614": "Transport",
  "622": "Loyers",
  "624": "Entretien",
  "627": "Publicité",
  "628": "Télécommunications",
  "631": "Frais bancaires",
  "632": "Commissions",
  "638": "Frais consulaires",
  "641": "Impôts et taxes",
  "658": "Charges diverses",
  "661": "Salaires",
};

export const CATEGORIES_DEPENSE: { value: CategorieDepense; label: string; compte: string }[] = [
  { value: "LOYER", label: "Loyer", compte: "622" },
  { value: "SALAIRES", label: "Salaires", compte: "661" },
  { value: "TRANSPORT", label: "Transport", compte: "614" },
  { value: "TELECOM", label: "Téléphone et internet", compte: "628" },
  { value: "MARKETING", label: "Marketing", compte: "627" },
  { value: "FOURNITURES", label: "Fournitures", compte: "605" },
  { value: "ENTRETIEN", label: "Entretien", compte: "624" },
  { value: "FRAIS_CONSULAIRES", label: "Frais consulaires", compte: "638" },
  { value: "COMMISSION", label: "Commission partenaire", compte: "632" },
  { value: "FRAIS_BANCAIRES", label: "Frais bancaires", compte: "631" },
  { value: "FRAIS_WAVE", label: "Frais Wave", compte: "631" },
  { value: "FRAIS_ORANGE", label: "Frais Orange Money", compte: "631" },
  { value: "IMPOTS", label: "Impôts et taxes", compte: "641" },
  { value: "CHARGES_SOCIALES", label: "Charges fiscales et sociales", compte: "664" },
  { value: "AUTRE", label: "Autre dépense", compte: "658" },
];

export function labelCategorie(categorie: CategorieDepense) {
  return CATEGORIES_DEPENSE.find((item) => item.value === categorie)?.label ?? categorie;
}

export function compteCharge(categorie: CategorieDepense) {
  return CATEGORIES_DEPENSE.find((item) => item.value === categorie)?.compte ?? "658";
}

export const ETATS_MATERIEL: { value: EtatMateriel; label: string }[] = [
  { value: "BON", label: "Bon état" },
  { value: "USAGE", label: "Usé" },
  { value: "PANNE", label: "En panne" },
  { value: "REFORME", label: "Réformé" },
];

export function labelEtat(etat: EtatMateriel) {
  return ETATS_MATERIEL.find((item) => item.value === etat)?.label ?? etat;
}

export const TYPES_CONGE: { value: TypeConge; label: string }[] = [
  { value: "CONGE", label: "Congé" },
  { value: "MALADIE", label: "Maladie" },
  { value: "PERMISSION", label: "Permission" },
  { value: "FORMATION", label: "Formation" },
  { value: "DEPLACEMENT", label: "Déplacement" },
];

export const PRECISIONS_DEPLACEMENT = [
  { value: "Administratif", label: "Administratif" },
  { value: "Professionnel", label: "Professionnel" },
];

export function estAgenceOuEcole(type: string) {
  return /école|ecole|agence|relais/i.test(type);
}

export function labelTypeConge(type: TypeConge) {
  return TYPES_CONGE.find((item) => item.value === type)?.label ?? type;
}

export const STATUTS_CONGE: Record<StatutConge, string> = {
  DEMANDE: "En attente",
  VALIDE: "Validé",
  REFUSE: "Refusé",
};
