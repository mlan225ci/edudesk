import type { Prisma, Role } from "@prisma/client";
import type { AccesEffectif } from "@/server/acces";
import { lienAutorise, type ModulesActifs } from "@/server/modules";

export type SessionUser = {
  id: string;
  prenom: string;
  nom: string;
  email: string;
  telephone: string;
  role: Role;
  autresRoles: Role[];
  actif: boolean;
  partenaireId: string | null;
};

/** Un rôle seul, ou un compte avec rôle principal et rôles additionnels. */
export type PorteurRoles = Role | { role: Role; autresRoles?: readonly Role[] | null };

const FINANCE = new Set<Role>(["CEO", "ADMINISTRATEUR", "COMPTABLE", "RESPONSABLE_COMMERCIALE"]);
const PROSPECTS = new Set<Role>(["CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "COMMERCIAL", "COMMUNITY_MANAGER"]);
const PROCEDURES = new Set<Role>(["CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "COMMERCIAL", "ASSISTANTE_ADMINISTRATIVE"]);
const DIRECTION = new Set<Role>(["CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE"]);
const ENCAISSER = new Set<Role>(["CEO", "ADMINISTRATEUR", "COMPTABLE", "RESPONSABLE_COMMERCIALE"]);
const REAFFECTER = new Set<Role>([
  "CEO",
  "ADMINISTRATEUR",
  "RESPONSABLE_COMMERCIALE",
  "INFORMATICIEN_VISA",
  "COMPTABLE",
  "ASSISTANTE_ADMINISTRATIVE",
  "COMMUNITY_MANAGER",
  "MOYENS_GENERAUX",
  "COACH_RP",
]);
const EQUIPE = new Set<Role>(["CEO", "ADMINISTRATEUR"]);
const DEPENSES = new Set<Role>(["CEO", "ADMINISTRATEUR", "COMPTABLE", "MOYENS_GENERAUX"]);
const PARTENAIRES = new Set<Role>(["CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "COMPTABLE"]);
const INVENTAIRE = new Set<Role>(["CEO", "ADMINISTRATEUR", "MOYENS_GENERAUX"]);
const MONTANTS = new Set<Role>(["CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "COMPTABLE"]);

export function rolesEffectifs(porteur: PorteurRoles): Role[] {
  if (typeof porteur === "string") return [porteur];
  return [...new Set([porteur.role, ...(porteur.autresRoles ?? [])])];
}

export function aLeRole(porteur: PorteurRoles, ...candidats: Role[]) {
  const roles = rolesEffectifs(porteur);
  return candidats.some((role) => roles.includes(role));
}

/** Consultation de tout l'écran, sans enregistrement, modification ni suppression. Les montants lui sont masqués. */
export function estLectureSeule(porteur: PorteurRoles) {
  return aLeRole(porteur, "ADMINISTRATEUR_SYSTEME");
}

/** Un commercial, sans rôle de direction, ne contacte que les clients qui lui sont confiés. */
export function limiteAuxClientsAttribues(porteur: PorteurRoles) {
  return aLeRole(porteur, "COMMERCIAL") && !aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function masqueChiffres(porteur: PorteurRoles) {
  return estLectureSeule(porteur);
}

export function unDesRoles(porteur: PorteurRoles, candidats: Iterable<Role>) {
  const cherche = new Set(candidats);
  return rolesEffectifs(porteur).some((role) => cherche.has(role));
}

/** Filtre Prisma : utilisateurs dont le rôle principal ou un rôle additionnel est dans la liste. */
export function filtreParRoles(roles: Role[]): Prisma.UserWhereInput {
  return { OR: [{ role: { in: roles } }, { autresRoles: { hasSome: roles } }] };
}

export function voitDepenses(porteur: PorteurRoles) {
  return unDesRoles(porteur, DEPENSES);
}

export function peutAnnulerDepense(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMPTABLE");
}

export function peutCorrigerMontant(porteur: PorteurRoles) {
  return peutAnnulerDepense(porteur);
}

export function voitPartenaires(porteur: PorteurRoles) {
  return unDesRoles(porteur, PARTENAIRES);
}

export function peutInventaire(porteur: PorteurRoles) {
  return unDesRoles(porteur, INVENTAIRE);
}

/** Calendrier, visuels, publications et statistiques : direction, social media et responsable commercial. */
export function voitPlanSocial(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "COMMUNITY_MANAGER", "RESPONSABLE_COMMERCIALE");
}

export function peutEcrireSocial(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMMUNITY_MANAGER", "RESPONSABLE_COMMERCIALE");
}

export function peutDemanderVisuel(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMMUNITY_MANAGER", "RESPONSABLE_COMMERCIALE");
}

export function voitDemandesVisuel(porteur: PorteurRoles) {
  return voitPlanSocial(porteur);
}

export function peutStatutDepannage(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "MOYENS_GENERAUX", "COMMUNITY_MANAGER");
}

export function voitTousDepannages(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "MOYENS_GENERAUX", "COMMUNITY_MANAGER");
}

export function peutDemanderFonds(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "COMMUNITY_MANAGER", "MOYENS_GENERAUX");
}

export function peutValiderFonds(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMPTABLE");
}

export function voitFonds(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "COMPTABLE", "COMMUNITY_MANAGER", "MOYENS_GENERAUX");
}

export function voitRdvVideo(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE", "COMMERCIAL", "ASSISTANTE_ADMINISTRATIVE", "COMMUNITY_MANAGER");
}

export function peutMarquerRdv(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE");
}

export function peutStatutVideo(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMMUNITY_MANAGER");
}

/** Saisie des prises de vue : réservée au social manager. Les autres profils consultent seulement. */
export function peutSaisirPriseDeVue(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "COMMUNITY_MANAGER");
}

export function peutPiloter(user: { id: string }, pilotageIds?: string | null) {
  return (pilotageIds ?? "").split(",").map((id) => id.trim()).filter(Boolean).includes(user.id);
}

export function peutModifierMontant(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && unDesRoles(porteur, MONTANTS);
}

export function peutValiderConges(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ASSISTANTE_ADMINISTRATIVE");
}

export function peutVoirRh(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "ASSISTANTE_ADMINISTRATIVE");
}

export function peutGererRh(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ASSISTANTE_ADMINISTRATIVE");
}

export function peutEcrireObservation(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ASSISTANTE_ADMINISTRATIVE", "RESPONSABLE_COMMERCIALE");
}

export function voitRapports(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMPTABLE");
}

export function voitTousLesDossiers(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE") || (typeof porteur !== "string" && porteur.role === "PARTENAIRE");
}

export function voitFinance(porteur: PorteurRoles) {
  return unDesRoles(porteur, FINANCE);
}

export function voitCompta(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMPTABLE");
}

export function peutProspects(porteur: PorteurRoles) {
  return unDesRoles(porteur, PROSPECTS);
}

export function peutProcedures(porteur: PorteurRoles) {
  return unDesRoles(porteur, PROCEDURES);
}

export function estProduction(porteur: PorteurRoles) {
  return aLeRole(porteur, "INFORMATICIEN_VISA", "INFORMATICIEN_ECOLE", "INFORMATICIEN_FRANCE");
}

export function chargeEtape(porteur: PorteurRoles, roles: string) {
  const liste = roles.split(",").filter(Boolean) as Role[];
  return rolesEffectifs(porteur).some((role) => liste.includes(role));
}

/** Rôles effectifs de l'étape : le modèle de procédure fait foi (ajout comme retrait). */
export function rolesDeLEtape(etape: {
  roles: string;
  rolesCloture?: string | null;
  etapeModele?: { roles?: string | null; rolesCloture?: string | null } | null;
}) {
  const source = (etape.etapeModele?.roles ?? etape.roles ?? "").split(",");
  return Array.from(new Set(source.map((role) => role.trim()).filter(Boolean))).join(",");
}

export function rolesClotureDeLEtape(etape: {
  roles: string;
  rolesCloture?: string | null;
  etapeModele?: { roles?: string | null; rolesCloture?: string | null } | null;
}) {
  const sourceCloture = etape.etapeModele
    ? (etape.etapeModele.rolesCloture ?? etape.etapeModele.roles ?? etape.rolesCloture ?? etape.roles ?? "")
    : (etape.rolesCloture ?? etape.roles ?? "");
  return Array.from(new Set(sourceCloture.split(",").map((role) => role.trim()).filter(Boolean))).join(",");
}

type EtapeAcces = {
  responsableId: string | null;
  deleguesIds?: string | null;
  delegation?: boolean;
  roles: string;
  rolesCloture?: string | null;
  clotureIds?: string | null;
  tachesVisiblesATous?: boolean;
  jalon?: string | null;
  choixEcole?: boolean;
  etapeModele?: { roles?: string | null; rolesCloture?: string | null; tachesVisiblesATous?: boolean | null } | null;
};

/** Personne nommée sur l'étape (responsable ou délégué). */
export function estDesigneSurEtape(user: SessionUser, etape: EtapeAcces) {
  if (etape.responsableId === user.id) return true;
  if (etape.deleguesIds && etape.deleguesIds.split(",").includes(user.id)) return true;
  return false;
}

/** Un rôle placé sur l'étape (ou le responsable / délégué) peut agir sur toute la partie. */
export function intervientSurEtape(user: SessionUser, etape: EtapeAcces) {
  if (estLectureSeule(user) || user.role === "PARTENAIRE") return false;
  if (aLeRole(user, "CEO", "ADMINISTRATEUR")) return true;
  if (estDesigneSurEtape(user, etape)) return true;
  return chargeEtape(user, rolesDeLEtape(etape));
}

/**
 * Cocher / reprendre une tâche : réservé aux personnes désignées sur l'étape
 * (responsable, délégués) ou, à défaut de désignation stricte, aux profils de l'étape.
 * Direction / admin passent toujours.
 */
export function peutManipulerTache(user: SessionUser, etape: EtapeAcces, tache?: { assigneIds?: string | null }) {
  if (estLectureSeule(user) || user.role === "PARTENAIRE") return false;
  if (aLeRole(user, "CEO", "ADMINISTRATEUR")) return true;
  const assignes = (tache?.assigneIds ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (assignes.length > 0) return assignes.includes(user.id);
  if (estDesigneSurEtape(user, etape)) {
    if (etape.delegation) return true;
    return chargeEtape(user, rolesDeLEtape(etape));
  }
  if (!etape.responsableId && !etape.deleguesIds) return chargeEtape(user, rolesDeLEtape(etape));
  return false;
}

/** Consultation d'une tâche : distincte du droit de la cocher. */
export function voitTache(user: SessionUser, etape: EtapeAcces, tache?: { assigneIds?: string | null }) {
  if (voitToutLeDossier(user)) return true;
  const visible = etape.etapeModele?.tachesVisiblesATous ?? etape.tachesVisiblesATous;
  if (visible !== false) return true;
  return peutManipulerTache(user, etape, tache);
}

export function intervientSurDossier(user: SessionUser, etapes: EtapeAcces[]) {
  if (aLeRole(user, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE")) return true;
  return etapes.some((etape) => intervientSurEtape(user, etape));
}

/** Accès aux commandes liées à une partie de procédure dès qu'on figure sur l'étape concernée. */
export function peutAgirPartieProcedure(user: SessionUser, etapes: EtapeAcces[], filtre?: (etape: EtapeAcces) => boolean) {
  if (estLectureSeule(user) || user.role === "PARTENAIRE") return false;
  const cibles = filtre ? etapes.filter(filtre) : etapes;
  return cibles.some((etape) => intervientSurEtape(user, etape));
}

/** Direction / responsable : voient tout le dossier. Les autres ne voient que leurs étapes. */
export function voitToutLeDossier(user: SessionUser) {
  return aLeRole(user, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE");
}

/** Étapes encore visibles pour ce profil (modèle de procédure à jour). */
export function etapesConcernant<T extends EtapeAcces>(user: SessionUser, etapes: T[]): T[] {
  if (voitToutLeDossier(user)) return etapes;
  return etapes.filter((etape) => intervientSurEtape(user, etape));
}

export function peutRetirerMateriel(user: SessionUser, materiel: { ajouteParId: string | null }) {
  if (estLectureSeule(user) || !peutInventaire(user)) return false;
  if (aLeRole(user, "CEO", "ADMINISTRATEUR")) return true;
  return materiel.ajouteParId === user.id;
}

export function voitLogements(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE", "INFORMATICIEN_VISA", "INFORMATICIEN_ECOLE", "INFORMATICIEN_FRANCE");
}

export function peutGererLogements(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "INFORMATICIEN_VISA", "INFORMATICIEN_ECOLE", "INFORMATICIEN_FRANCE");
}

export function voitObjectifs(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE", "COMMERCIAL");
}

export function peutFixerObjectifs(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function peutProgrammerFormation(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ASSISTANTE_ADMINISTRATIVE", "RESPONSABLE_COMMERCIALE");
}

export function peutLiensDossier(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE", "INFORMATICIEN_VISA", "COACH", "COACH_RP");
}

export function peutPointsCandidat(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE");
}

export function peutEcoles(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "INFORMATICIEN_ECOLE", "INFORMATICIEN_FRANCE");
}

export function peutCandidatures(porteur: PorteurRoles, _restreindreCommercial = true) {
  return peutEcoles(porteur);
}

export function voitDirection(porteur: PorteurRoles) {
  return unDesRoles(porteur, DIRECTION);
}

export function peutHistorique(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO");
}

export function peutSigner(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR");
}

export function peutArchiverClient(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function voitArchives(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "RESPONSABLE_COMMERCIALE");
}

export function voitEcoles(porteur: PorteurRoles) {
  const socialSeul =
    aLeRole(porteur, "COMMUNITY_MANAGER") &&
    !aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME", "INFORMATICIEN_ECOLE", "INFORMATICIEN_VISA", "INFORMATICIEN_FRANCE", "ASSISTANTE_ADMINISTRATIVE");
  return !socialSeul;
}

export function peutSupprimerClient(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function peutSupprimerDossier(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function peutSupprimerProspect(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "COMMERCIAL", "RESPONSABLE_COMMERCIALE", "ADMINISTRATEUR", "CEO");
}

export function voitTelephoneClient(porteur: PorteurRoles) {
  return aLeRole(porteur, "RESPONSABLE_COMMERCIALE", "COMMERCIAL", "ASSISTANTE_ADMINISTRATIVE", "ADMINISTRATEUR", "CEO", "INFORMATICIEN_VISA");
}

export function peutDemanderPiece(porteur: PorteurRoles) {
  if (estLectureSeule(porteur) || (typeof porteur !== "string" && porteur.role === "PARTENAIRE")) return false;
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "INFORMATICIEN_VISA", "INFORMATICIEN_ECOLE", "INFORMATICIEN_FRANCE");
}

export function peutRestaurer(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR_SYSTEME");
}

export function peutAttribuerClient(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function peutEncaisser(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && unDesRoles(porteur, ENCAISSER);
}

export function peutReaffecter(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && unDesRoles(porteur, REAFFECTER);
}

export function peutGererEquipe(porteur: PorteurRoles) {
  if (aLeRole(porteur, "ADMINISTRATEUR_SYSTEME")) return true;
  return !estLectureSeule(porteur) && unDesRoles(porteur, EQUIPE);
}

export function peutParametrer(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME");
}

export function peutRegles(porteur: PorteurRoles) {
  return aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME");
}

export function peutDevisProspect(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
}

export function peutAcompteProspect(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMPTABLE");
}

export function peutDevis(porteur: PorteurRoles) {
  return rolesEffectifs(porteur).some((role) => role !== "COMMUNITY_MANAGER" && (FINANCE.has(role) || PROSPECTS.has(role)));
}

export function peutFacturer(porteur: PorteurRoles) {
  return unDesRoles(porteur, FINANCE);
}

export function peutAnnulerFacture(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "CEO", "ADMINISTRATEUR", "COMPTABLE");
}

export function voitTraductions(porteur: PorteurRoles) {
  return aLeRole(porteur, "TRADUCTEUR", "ASSISTANTE_ADMINISTRATIVE", "CEO", "ADMINISTRATEUR");
}

export function peutTraduire(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && aLeRole(porteur, "TRADUCTEUR", "CEO", "ADMINISTRATEUR");
}

function filtrerLiens(liens: Lien[], modules?: ModulesActifs): Lien[] {
  return liens.flatMap((lien) => {
    const enfants = lien.enfants ? filtrerLiens(lien.enfants, modules) : undefined;
    if (!lienAutorise(lien.href, modules)) return enfants ?? [];
    return [{ ...lien, enfants: enfants?.length ? enfants : undefined }];
  });
}

export function ongletsParametres(porteur: PorteurRoles, modules?: ModulesActifs): Lien[] {
  if (!peutParametrer(porteur)) return [];
  const onglets: Lien[] = [
    { href: "/parametres/entreprise", label: "Entreprise", icone: "entreprise" },
    ...(peutRegles(porteur) ? [{ href: "/parametres/regles", label: "Règles de gestion", icone: "regles" }] : []),
    { href: "/parametres/documents", label: "Devis et factures", icone: "facturation" },
    { href: "/parametres/procedures", label: "Procédures", icone: "procedures" },
    { href: "/parametres/equipe", label: "Utilisateurs", icone: "equipe" },
    { href: "/parametres/acces", label: "Accès", icone: "acces" },
    { href: "/parametres/securite", label: "Sécurité", icone: "securite" },
    { href: "/parametres/sms", label: "SMS", icone: "sms" },
    { href: "/parametres/email", label: "E-mail", icone: "email" },
    { href: "/parametres/automatisation", label: "Automatisation", icone: "automatisation" },
    { href: "/parametres/comptabilite", label: "Comptabilité", icone: "comptabilite" },
    { href: "/parametres/fonctionnalites", label: "Fonctionnalités", icone: "modules" },
  ];
  return filtrerLiens(onglets, modules);
}

export function peutCloturer(user: SessionUser, etape: EtapeAcces) {
  if (estLectureSeule(user)) return false;
  if (aLeRole(user, "CEO", "ADMINISTRATEUR")) return true;
  const personnes = (etape.clotureIds ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (personnes.length > 0) return personnes.includes(user.id);
  return chargeEtape(user, rolesClotureDeLEtape(etape));
}

export function peutRouvrir(user: SessionUser) {
  return !estLectureSeule(user) && aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "INFORMATICIEN_VISA");
}

export function peutPiece(user: SessionUser, etape: EtapeAcces) {
  if (estLectureSeule(user) || user.role === "PARTENAIRE") return false;
  // Aligné sur l'étape : plus de passe-droit global production / commerciale.
  return intervientSurEtape(user, etape);
}

/** Consultation d'un dossier (URL) : direction, lecture globale, ou au moins une étape concernée. */
export function peutConsulterDossier(
  user: SessionUser,
  etapes: EtapeAcces[],
  options?: { lectureGlobale?: boolean; partenaireId?: string | null },
) {
  if (user.role === "PARTENAIRE") {
    return Boolean(options?.partenaireId && user.partenaireId === options.partenaireId);
  }
  if (voitToutLeDossier(user) || options?.lectureGlobale) return true;
  return etapes.some((etape) => intervientSurEtape(user, etape) || estDesigneSurEtape(user, etape));
}

/** Voir un fichier / une pièce rattachée à un dossier. */
export function peutVoirPiece(
  user: SessionUser,
  etape: EtapeAcces | null | undefined,
  etapesDossier: EtapeAcces[],
  options?: { lectureGlobale?: boolean },
) {
  if (user.role === "PARTENAIRE") return false;
  if (voitToutLeDossier(user) || options?.lectureGlobale) return true;
  if (etape && (intervientSurEtape(user, etape) || estDesigneSurEtape(user, etape))) return true;
  return etapesDossier.some((item) => intervientSurEtape(user, item) || estDesigneSurEtape(user, item));
}

export type Lien = { href: string; label: string; icone: string; sous?: boolean; enfants?: Lien[] };
export type SectionNavigation = { titre: string; liens: Lien[] };

export function peutCreerClient(porteur: PorteurRoles) {
  return !estLectureSeule(porteur) && (unDesRoles(porteur, PROSPECTS) || aLeRole(porteur, "ASSISTANTE_ADMINISTRATIVE"));
}

export function actionsRapides(porteur: PorteurRoles, modules?: ModulesActifs, droits?: AccesEffectif): Lien[] {
  if (estLectureSeule(porteur)) return [];
  if (typeof porteur !== "string" && porteur.role === "PARTENAIRE" && !(porteur.autresRoles?.length)) return [];
  if (typeof porteur === "string" && porteur === "PARTENAIRE") return [];
  const oui = (id: keyof AccesEffectif, sinon: boolean) => (droits ? droits[id] : sinon);
  const actions: Lien[] = [];
  if (oui("prospects", peutProspects(porteur))) actions.push({ href: "/prospects?nouveau=1", label: "Prospect", icone: "prospects" });
  if (oui("clients", peutCreerClient(porteur))) actions.push({ href: "/clients?nouveau=1", label: "Client et dossier", icone: "clients" });
  if (oui("devis", peutDevis(porteur))) actions.push({ href: "/facturation?nouveau=devis", label: "Devis", icone: "devis" });
  if (oui("factures", peutFacturer(porteur))) actions.push({ href: "/facturation?vue=factures&nouveau=facture", label: "Facture", icone: "facture" });
  if (oui("caisse", peutEncaisser(porteur))) actions.push({ href: "/caisse", label: "Encaissement", icone: "caisse" });
  if (voitDepenses(porteur) && oui("depenses", true)) actions.push({ href: "/depenses?nouveau=1", label: "Dépense", icone: "depenses" });
  if (peutDemanderFonds(porteur) && oui("depenses", true)) actions.push({ href: "/depenses?vue=fonds", label: "Demande de fonds", icone: "depenses" });
  if (oui("conges", true)) actions.push({ href: "/conges?nouveau=1", label: "Demande d'absence", icone: "conges" });
  return filtrerLiens(actions, modules);
}

export function navigation(porteur: PorteurRoles, modules?: ModulesActifs, droits?: AccesEffectif): SectionNavigation[] {
  const oui = (id: keyof AccesEffectif, sinon: boolean) => (droits ? droits[id] : sinon);
  const principal = typeof porteur === "string" ? porteur : porteur.role;
  if (principal === "PARTENAIRE") {
    const liens: Lien[] = [];
    if (oui("dossiers", true)) liens.push({ href: "/dossiers", label: "Mes clients", icone: "dossiers" });
    if (oui("social", true)) liens.push({ href: "/calendrier-tiktok", label: "Calendrier TikTok", icone: "calendrier" });
    if (oui("calendrier", true)) liens.push({ href: "/calendrier", label: "Jours fériés", icone: "calendrier" });
    return [{ titre: "Espace partenaire", liens: filtrerLiens(liens, modules) }].filter((section) => section.liens.length > 0);
  }

  const rhEnfants: Lien[] = [];
  if (oui("conges", true)) rhEnfants.push({ href: "/conges", label: "Congés et absences", icone: "conges" });
  rhEnfants.push({ href: "/formations", label: "Formations", icone: "formations" });
  if (oui("calendrier", true)) rhEnfants.push({ href: "/calendrier", label: "Jours fériés", icone: "calendrier" });

  const clientsEnfants: Lien[] = [];
  if (oui("prospects", peutProspects(porteur))) clientsEnfants.push({ href: "/prospects", label: "Prospects", icone: "prospects" });
  if (voitObjectifs(porteur)) clientsEnfants.push({ href: "/objectifs", label: "Objectifs", icone: "objectifs" });
  if (oui("clients", true)) clientsEnfants.push({ href: "/clients", label: "Clients", icone: "clients" });
  if (oui("clients", true) && voitArchives(porteur)) clientsEnfants.push({ href: "/clients?archives=1", label: "Archives", icone: "archives" });
  const commercialDabord = aLeRole(porteur, "COMMERCIAL", "RESPONSABLE_COMMERCIALE") && !aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME");
  clientsEnfants.sort((a, b) => ordreDe(a.href, commercialDabord ? ["/prospects", "/objectifs", "/clients", "/clients?archives=1"] : ["/clients", "/prospects", "/objectifs", "/clients?archives=1"]) - ordreDe(b.href, commercialDabord ? ["/prospects", "/objectifs", "/clients", "/clients?archives=1"] : ["/clients", "/prospects", "/objectifs", "/clients?archives=1"]));

  const journalDepenses = voitDepenses(porteur) || estLectureSeule(porteur);
  const financesEnfants: Lien[] = [];
  if (oui("devis", peutDevis(porteur))) financesEnfants.push({ href: "/facturation", label: "Devis", icone: "devis" });
  if (oui("factures", peutFacturer(porteur))) financesEnfants.push({ href: "/facturation?vue=factures", label: "Factures", icone: "facture" });
  if (oui("caisse", peutEncaisser(porteur))) financesEnfants.push({ href: "/caisse", label: "Caisse", icone: "caisse" });
  if (oui("creances", voitFinance(porteur))) financesEnfants.push({ href: "/creances", label: "Créances", icone: "creances" });
  if (oui("comptabilite", voitCompta(porteur))) financesEnfants.push({ href: "/comptabilite", label: "Comptabilité", icone: "comptabilite" });
  financesEnfants.sort((a, b) => ordreDe(a.href, ordreFinances(porteur)) - ordreDe(b.href, ordreFinances(porteur)));

  const missionsEnfants: Lien[] = [];
  if (oui("ecoles", true) && voitEcoles(porteur)) missionsEnfants.push({ href: "/ecoles", label: "Écoles", icone: "ecoles" });
  if (voitLogements(porteur)) missionsEnfants.push({ href: "/logements", label: "Logements", icone: "logements" });
  if (oui("traductions", voitTraductions(porteur))) missionsEnfants.push({ href: "/traductions", label: "Traductions", icone: "traductions" });
  missionsEnfants.sort((a, b) => ordreDe(a.href, ordreMissions(porteur)) - ordreDe(b.href, ordreMissions(porteur)));

  const rapportsEnfants: Lien[] = [];
  if (oui("rapports", voitRapports(porteur))) rapportsEnfants.push({ href: "/rapports", label: "Rapports", icone: "rapports" });
  if (oui("historique", peutHistorique(porteur))) rapportsEnfants.push({ href: "/historique", label: "Historique", icone: "historique" });

  const adminEnfants: Lien[] = [];
  if (oui("inventaire", peutInventaire(porteur))) adminEnfants.push({ href: "/inventaire", label: "Inventaire", icone: "inventaire" });

  const liens: Lien[] = [{ href: "/tableau-de-bord", label: "Tableau de bord", icone: "tableau" }];
  if (oui("rh", peutVoirRh(porteur) || peutEcrireObservation(porteur))) {
    liens.push({ href: "/rh", label: "Ressources humaines", icone: "rh", enfants: rhEnfants });
  } else if (rhEnfants.length) {
    liens.push(...rhEnfants);
  }
  if (clientsEnfants.length) {
    const parentClients = clientsEnfants.find((lien) => lien.href === "/clients") ?? clientsEnfants[0];
    liens.push({ href: parentClients.href, label: "Clients et prospects", icone: "clients", enfants: clientsEnfants.filter((lien) => lien.href !== parentClients.href) });
  }
  if (oui("partenaires", voitPartenaires(porteur))) {
    liens.push({
      href: "/partenaires",
      label: "Partenaires",
      icone: "partenaires",
      enfants: [
        { href: "/partenaires#apporteurs", label: "Apporteurs d'affaires", icone: "prospects" },
        { href: "/partenaires#agences", label: "Agences de relais et écoles", icone: "ecoles" },
      ],
    });
  }
  if (journalDepenses && oui("depenses", true)) liens.push({ href: "/depenses", label: "Dépenses", icone: "depenses" });
  if (voitFonds(porteur) && oui("depenses", true)) liens.push({ href: "/depenses?vue=fonds", label: "Demandes de fonds", icone: "depenses" });
  if (financesEnfants.length === 1) liens.push(financesEnfants[0]);
  else if (financesEnfants.length) {
    const premier = financesEnfants[0];
    liens.push({
      href: premier.href,
      label: "Finances",
      icone: "comptabilite",
      enfants: financesEnfants.filter((lien) => lien.href !== premier.href),
    });
  }
  if (oui("dossiers", true)) {
    liens.push({ href: "/dossiers", label: voitTousLesDossiers(porteur) ? "Suivi des dossiers" : "Dossiers", icone: "dossiers" });
    liens.push({ href: "/documents", label: "Documents", icone: "documents" });
    liens.push({ href: "/courriers", label: "Courriers", icone: "email" });
  }
  if (oui("missions", true) || missionsEnfants.length) {
    liens.push({ href: "/missions", label: "Missions et projets", icone: "missions", enfants: missionsEnfants.length ? missionsEnfants : undefined });
  }
  if (oui("social", voitPlanSocial(porteur))) {
    liens.push({ href: "/social", label: "Social media", icone: "social" });
  }
  if (oui("social", true)) liens.push({ href: "/calendrier-tiktok", label: "Calendrier TikTok", icone: "calendrier" });
  if (oui("depannage", true)) liens.push({ href: "/depannage", label: "Dépannage", icone: "depannage" });
  if (oui("reunions", true)) liens.push({ href: "/reunions", label: "Réunions et activités", icone: "reunion" });
  if (rapportsEnfants.length) liens.push({ href: rapportsEnfants[0].href, label: "Rapports et statistiques", icone: "rapports", enfants: rapportsEnfants });
  if (adminEnfants.length === 1) liens.push(adminEnfants[0]);
  else if (adminEnfants.length) liens.push({ href: adminEnfants[0].href, label: "Administration", icone: "equipe", enfants: adminEnfants });
  if (ongletsParametres(porteur, modules).length > 0) liens.push({ href: "/parametres", label: "Paramètres", icone: "parametres" });

  const ordonnes = ordonnerMenu(filtrerLiens(liens, modules), porteur);
  const groupeDe = (lien: Lien): string => {
    const cle = cleMenu(lien);
    if (cle === "tableau" || cle === "missions") return "Principal";
    if (cle === "clients" || cle === "dossiers" || cle === "documents" || cle === "courriers" || cle === "partenaires") return "Commercial & Dossiers";
    if (cle === "finances" || cle === "depenses" || cle === "fonds") return "Finances";
    if (cle === "rh" || cle === "reunions" || cle === "social" || cle === "tiktok" || cle === "depannage") return "Équipe & Vie interne";
    return "Pilotage & Administration";
  };
  const ordreGroupes = ["Principal", "Commercial & Dossiers", "Finances", "Équipe & Vie interne", "Pilotage & Administration"];
  return ordreGroupes
    .map((titre) => ({ titre, liens: ordonnes.filter((l) => groupeDe(l) === titre) }))
    .filter((section) => section.liens.length > 0);
}

function ordreDe(href: string, ordre: string[]) {
  const index = ordre.indexOf(href);
  return index === -1 ? ordre.length : index;
}

function ordreFinances(porteur: PorteurRoles) {
  if (aLeRole(porteur, "COMPTABLE", "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME")) {
    return ["/caisse", "/comptabilite", "/creances", "/facturation?vue=factures", "/facturation"];
  }
  return ["/facturation", "/facturation?vue=factures", "/caisse", "/creances", "/comptabilite"];
}

function ordreMissions(porteur: PorteurRoles) {
  if (aLeRole(porteur, "INFORMATICIEN_ECOLE")) return ["/ecoles", "/dossiers", "/logements", "/traductions"];
  if (aLeRole(porteur, "TRADUCTEUR")) return ["/traductions", "/dossiers", "/ecoles", "/logements"];
  return ["/dossiers", "/ecoles", "/logements", "/traductions"];
}

function cleMenu(lien: Lien) {
  if (lien.href.startsWith("/tableau-de-bord")) return "tableau";
  if (lien.href === "/depenses") return "depenses";
  if (lien.href.startsWith("/depenses")) return "fonds";
  if (lien.href.startsWith("/inventaire")) return "inventaire";
  if (lien.href.startsWith("/calendrier-tiktok") || lien.href.includes("vue=tiktok")) return "tiktok";
  if (lien.href.startsWith("/rh") || lien.href.startsWith("/conges") || lien.href.startsWith("/formations") || lien.href.startsWith("/calendrier")) return "rh";
  if (lien.label === "Clients et prospects" || lien.href.startsWith("/clients") || lien.href.startsWith("/prospects") || lien.href.startsWith("/objectifs")) return "clients";
  if (lien.href.startsWith("/partenaires")) return "partenaires";
  if (lien.label === "Finances" || lien.href.startsWith("/facturation") || lien.href.startsWith("/caisse") || lien.href.startsWith("/creances") || lien.href.startsWith("/comptabilite")) return "finances";
  if (lien.href === "/dossiers" || lien.href.startsWith("/dossiers/")) return "dossiers";
  if (lien.href.startsWith("/documents")) return "documents";
  if (lien.href.startsWith("/courriers")) return "courriers";
  if (lien.href.startsWith("/missions") || lien.label === "Missions et projets") return "missions";
  if (lien.href.includes("vue=tiktok")) return "tiktok";
  if (lien.href.startsWith("/social")) return "social";
  if (lien.href.startsWith("/depannage")) return "depannage";
  if (lien.href.startsWith("/reunions")) return "reunions";
  if (lien.href.startsWith("/messages")) return "messages";
  if (lien.href.startsWith("/notifications")) return "notifications";
  if (lien.href.startsWith("/rapports") || lien.href.startsWith("/historique") || lien.label.startsWith("Rapports")) return "rapports";
  if (lien.href.startsWith("/parametres")) return "parametres";
  return "autre";
}

function ordreMenu(porteur: PorteurRoles) {
  if (aLeRole(porteur, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME")) {
    return ["tableau", "rh", "clients", "dossiers", "documents", "courriers", "depenses", "fonds", "finances", "missions", "partenaires", "rapports", "messages", "notifications", "social", "tiktok", "depannage", "reunions", "inventaire", "parametres"];
  }
  if (aLeRole(porteur, "COMPTABLE")) {
    return ["tableau", "depenses", "fonds", "finances", "rapports", "clients", "dossiers", "documents", "courriers", "partenaires", "messages", "notifications", "rh", "missions", "reunions", "parametres"];
  }
  if (aLeRole(porteur, "COMMUNITY_MANAGER", "MOYENS_GENERAUX")) {
    return ["tableau", "social", "tiktok", "depannage", "fonds", "depenses", "inventaire", "missions", "dossiers", "documents", "courriers", "messages", "notifications", "rh", "reunions", "clients"];
  }
  if (aLeRole(porteur, "RESPONSABLE_COMMERCIALE")) {
    return ["tableau", "clients", "dossiers", "documents", "courriers", "missions", "finances", "partenaires", "messages", "notifications", "rh", "rapports", "social", "tiktok", "reunions", "parametres"];
  }
  if (aLeRole(porteur, "COMMERCIAL")) {
    return ["tableau", "clients", "dossiers", "documents", "courriers", "missions", "finances", "messages", "notifications", "rh", "social", "tiktok", "reunions"];
  }
  if (aLeRole(porteur, "ASSISTANTE_ADMINISTRATIVE")) {
    return ["tableau", "dossiers", "documents", "courriers", "missions", "clients", "messages", "notifications", "rh", "finances", "reunions", "rapports"];
  }
  if (aLeRole(porteur, "INFORMATICIEN_ECOLE")) {
    return ["tableau", "missions", "dossiers", "documents", "courriers", "messages", "notifications", "rh", "clients", "reunions"];
  }
  if (aLeRole(porteur, "TRADUCTEUR")) {
    return ["tableau", "missions", "documents", "courriers", "dossiers", "messages", "notifications", "rh", "reunions"];
  }
  if (aLeRole(porteur, "COACH", "COACH_RP")) {
    return ["tableau", "dossiers", "documents", "courriers", "missions", "messages", "notifications", "rh", "reunions", "clients"];
  }
  return ["tableau", "dossiers", "documents", "courriers", "missions", "messages", "notifications", "rh", "clients", "finances", "reunions", "depenses", "fonds"];
}

function ordonnerMenu(liens: Lien[], porteur: PorteurRoles) {
  const ordre = ordreMenu(porteur);
  const rang = (lien: Lien) => {
    const index = ordre.indexOf(cleMenu(lien));
    return index === -1 ? ordre.length : index;
  };
  return [...liens].sort((a, b) => rang(a) - rang(b));
}
