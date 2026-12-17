"use server";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { normaliserUrlLien } from "@/lib/liens";
import { compterSegments, nomComplet } from "@/lib/format";
import { RESEAUX_SOCIAUX } from "@/lib/social";
import type { EtatAction } from "@/server/actions";
import { flushSms } from "@/server/engine";
import { ecrireParametres } from "@/server/parametres";
import { chargerEtapePourAcces } from "@/server/etape-acces";
import {
  aLeRole,
  estLectureSeule,
  filtreParRoles,
  intervientSurEtape,
  peutSaisirPriseDeVue,
  peutAgirPartieProcedure,
  peutEcrireSocial,
  peutFixerObjectifs,
  peutGererLogements,
  peutGererRh,
  peutLiensDossier,
  peutPointsCandidat,
  peutProgrammerFormation,
  peutSupprimerClient,
  voitLogements,
  voitObjectifs,
} from "@/server/permissions";
import { lienDemande } from "@/lib/liens";
import { heureValide, lireReglagesRh } from "@/server/rh";
import { requireUser } from "@/server/session";

function rafraichir() {
  revalidatePath("/", "layout");
}

function entier(valeur: FormDataEntryValue | null) {
  const brut = String(valeur ?? "").replace(/\s/g, "");
  if (!brut) return null;
  const nombre = Number(brut);
  return Number.isInteger(nombre) ? nombre : null;
}

function jourSaisi(valeur: FormDataEntryValue | null) {
  const jour = String(valeur ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(jour) ? new Date(`${jour}T12:00:00.000Z`) : null;
}

export async function fusionnerClients(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutSupprimerClient(user)) return { error: "La fusion est réservée à la direction et à la responsable commerciale." };
  const sourceId = String(formData.get("sourceId") ?? "");
  const cibleId = String(formData.get("cibleId") ?? "");
  if (!sourceId || !cibleId || sourceId === cibleId) return { error: "Choisissez le client à conserver." };
  const [source, cible] = await Promise.all([
    prisma.client.findUnique({ where: { id: sourceId } }),
    prisma.client.findUnique({ where: { id: cibleId } }),
  ]);
  if (!source || !cible || source.archiveLe || cible.archiveLe) return { error: "Les deux fiches doivent être actives." };
  const dossiers = await prisma.dossier.findMany({ where: { clientId: source.id }, select: { id: true } });
  const ids = dossiers.map((dossier) => dossier.id);
  const nom = `${cible.prenom} ${cible.nom}`.trim();
  await prisma.$transaction(async (tx) => {
    if (ids.length) {
      await tx.dossier.updateMany({ where: { id: { in: ids } }, data: { clientId: cible.id } });
      await tx.facture.updateMany({ where: { dossierId: { in: ids } }, data: { clientNom: nom } });
      await tx.devis.updateMany({ where: { dossierId: { in: ids } }, data: { clientNom: nom } });
    }
    await tx.paiement.updateMany({ where: { clientId: source.id }, data: { clientId: cible.id } });
    await tx.garant.updateMany({ where: { clientId: source.id }, data: { clientId: cible.id } });
    await tx.accesExterne.updateMany({ where: { clientId: source.id }, data: { clientId: cible.id } });
    await tx.prospect.updateMany({ where: { clientId: source.id }, data: { clientId: cible.id } });
    const groupeCible = await tx.groupe.findUnique({ where: { clientId: cible.id } });
    if (!groupeCible) {
      await tx.groupe.updateMany({ where: { clientId: source.id }, data: { clientId: cible.id } });
    }
    await tx.client.update({
      where: { id: source.id },
      data: { archiveLe: new Date(), archiveParId: user.id },
    });
    await tx.audit.create({
      data: {
        userId: user.id,
        action: "CLIENT_FUSIONNE",
        entite: "Client",
        entiteId: cible.id,
        detail: `${source.prenom} ${source.nom} fusionné dans ${nom}. Les paiements sont conservés.`,
      },
    });
  });
  rafraichir();
  redirect(`/clients/${cible.id}`);
}

export async function enregistrerLien(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  const dossierId = String(formData.get("dossierId") ?? "");
  const code = String(formData.get("code") ?? "");
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: {
      procedure: { select: { code: true } },
      etapes: { select: { roles: true, responsableId: true, deleguesIds: true } },
    },
  });
  if (!dossier) return { error: "Dossier introuvable." };
  if (!peutLiensDossier(user) && !peutAgirPartieProcedure(user, dossier.etapes)) {
    return { error: "Vous ne gérez pas les liens de ce dossier." };
  }
  const connu = lienDemande(dossier.procedure.code, code);
  if (!connu) return { error: "Ce lien n'est pas demandé dans cette procédure." };
  const saisie = normaliserUrlLien(String(formData.get("url") ?? ""));
  if ("error" in saisie) return { error: saisie.error };
  const url = saisie.url;
  const lienId = String(formData.get("lienId") ?? "");
  const libelle = code === "AUTRE" ? String(formData.get("libelle") ?? "").trim().slice(0, 80) : null;
  if (code === "AUTRE" && url && !libelle) return { error: "Indiquez le type de ce lien." };
  if (!url) {
    if (lienId) await prisma.lienEcheance.deleteMany({ where: { id: lienId, dossierId } });
    rafraichir();
    return null;
  }
  const saisi = jourSaisi(formData.get("echeanceLe"));
  const echeance = saisi ?? (connu.mois ? new Date(Date.now() + connu.mois * 30 * 864e5) : null);
  if (!echeance) return { error: "Indiquez la date de fin de validité." };
  try {
    if (lienId) {
      const existant = await prisma.lienEcheance.findFirst({ where: { id: lienId, dossierId } });
      if (!existant) return { error: "Lien introuvable." };
      await prisma.lienEcheance.update({
        where: { id: existant.id },
        data: { code, libelle, url, echeanceLe: echeance, alerteEnvoyee: false },
      });
    } else {
      await prisma.lienEcheance.create({ data: { dossierId, code, libelle, url, echeanceLe: echeance } });
    }
  } catch {
    return { error: "Le lien n'a pas pu être enregistré. Vérifiez l'adresse et réessayez." };
  }
  rafraichir();
  return null;
}

export async function supprimerLien(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("lienId") ?? "");
  const lien = await prisma.lienEcheance.findUnique({
    where: { id },
    include: { dossier: { select: { etapes: { select: { roles: true, responsableId: true, deleguesIds: true } } } } },
  });
  if (!lien) return;
  if (!peutLiensDossier(user) && !peutAgirPartieProcedure(user, lien.dossier.etapes)) return;
  await prisma.lienEcheance.delete({ where: { id: lien.id } });
  rafraichir();
}

export async function enregistrerEcoleAdmission(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const dossierId = String(formData.get("dossierId") ?? "");
  const ecoleAdmission = String(formData.get("ecoleAdmission") ?? "").trim().slice(0, 200);
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: { id: true, etapes: { select: { roles: true, responsableId: true, deleguesIds: true } } },
  });
  if (!dossier) return { error: "Dossier introuvable." };
  if (!peutAgirPartieProcedure(user, dossier.etapes) && !aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE", "INFORMATICIEN_FRANCE", "INFORMATICIEN_ECOLE")) {
    return { error: "Vous n'intervenez pas sur cette procédure." };
  }
  await prisma.dossier.update({
    where: { id: dossier.id },
    data: { ecoleAdmission: ecoleAdmission || null },
  });
  rafraichir();
  return null;
}

export async function enregistrerTarifsDossier(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const dossierId = String(formData.get("dossierId") ?? "");
  const lire = (cle: string) => {
    const brut = String(formData.get(cle) ?? "").replace(/\s+/g, "");
    if (!brut) return null;
    const n = Number(brut);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  const fraisProcedureXof = lire("fraisProcedureXof");
  const honorairesXof = lire("honorairesXof");
  const acomptePrevuXof = lire("acomptePrevuXof");
  const total = (fraisProcedureXof ?? 0) + (honorairesXof ?? 0);
  await prisma.dossier.update({
    where: { id: dossierId },
    data: {
      fraisProcedureXof,
      honorairesXof,
      acomptePrevuXof,
      ...(total > 0 ? { montantConvenu: total } : {}),
    },
  });
  rafraichir();
  return null;
}

/** FORM-3 & FORM-4 : Observations après séance de formation ou coaching. */
export async function enregistrerObservationFormation(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const sessionId = String(formData.get("sessionId") ?? "");
  const observations = String(formData.get("observations") ?? "").trim();
  const categorie = String(formData.get("categorie") ?? "FORMATION") === "COACHING" ? "COACHING" : "FORMATION";
  await prisma.sessionFormation.update({
    where: { id: sessionId },
    data: { observations: observations || null, categorie },
  });
  rafraichir();
  return null;
}

/** MEDIA-2 & MEDIA-3 : Dépôt du lien vidéo + délai automatique de 48 h. */
export async function enregistrerVideoLien(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const videoLien = String(formData.get("videoLien") ?? "").trim();
  const etape = await chargerEtapePourAcces(String(formData.get("etapeId") ?? ""));
  if (!etape) return { error: "Étape introuvable." };
  if (!peutSaisirPriseDeVue(user)) return { error: "Seul le social manager enregistre les prises de vue." };
  if (videoLien.length > 8000) return { error: "Ce lien vidéo est trop long." };
  if (videoLien && !/^https?:\/\//i.test(videoLien)) return { error: "Le lien vidéo doit commencer par http:// ou https://." };
  await prisma.dossierEtape.update({
    where: { id: etape.id },
    data: {
      videoLien: videoLien || null,
      videoLimiteLe: etape.videoLimiteLe ?? new Date(Date.now() + 48 * 3600_000),
    },
  });
  rafraichir();
  return null;
}

/** TCF-2, TCF-3, TCF-7 : Évaluation TCF (avec Refus), marqueur « Prêt étape suivante », et relance/observation privée à l'assistante. */
export async function enregistrerSuiviTcf(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const dossierId = String(formData.get("dossierId") ?? "");
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: { id: true, etapes: { select: { roles: true, responsableId: true, deleguesIds: true } } },
  });
  if (!dossier) return { error: "Dossier introuvable." };
  if (
    !peutAgirPartieProcedure(user, dossier.etapes) &&
    !aLeRole(user, "COACH_RP", "ASSISTANTE_ADMINISTRATIVE", "INFORMATICIEN_VISA", "CEO", "ADMINISTRATEUR")
  ) {
    return { error: "Vous n'intervenez pas sur cette procédure." };
  }
  const evaluationTcfStatut = String(formData.get("evaluationTcfStatut") ?? "").trim() || null;
  const tcfPretEtapeSuivante = formData.get("tcfPretEtapeSuivante") === "oui";
  const observationAssistante = String(formData.get("observationAssistante") ?? "").trim();
  await prisma.dossier.update({
    where: { id: dossier.id },
    data: {
      evaluationTcfStatut,
      tcfPretEtapeSuivante,
      ...(observationAssistante
        ? { observationAssistante, observationAssistanteParId: user.id, observationAssistanteLe: new Date() }
        : {}),
    },
  });
  rafraichir();
  return null;
}

export async function enregistrerPoints(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  const dossierId = String(formData.get("dossierId") ?? "");
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: { id: true, etapes: { select: { roles: true, responsableId: true, deleguesIds: true } } },
  });
  if (!dossier) return { error: "Dossier introuvable." };
  if (!peutPointsCandidat(user) && !peutAgirPartieProcedure(user, dossier.etapes)) {
    return { error: "Le secrétariat, la responsable commerciale ou un rôle de l'étape saisit les points." };
  }
  const points = entier(formData.get("pointsCandidat"));
  if (points == null || points < 0 || points > 2000) return { error: "Indiquez le nombre de points." };
  await prisma.dossier.update({
    where: { id: dossier.id },
    data: { pointsCandidat: points },
  });
  rafraichir();
  return null;
}

export async function enregistrerObjectif(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutFixerObjectifs(user)) return { error: "La responsable commerciale fixe les objectifs." };
  const mois = String(formData.get("mois") ?? "");
  if (!/^\d{4}-\d{2}$/.test(mois)) return { error: "Mois invalide." };
  const userId = String(formData.get("userId") ?? "");
  const data = {
    prospects: Math.max(0, entier(formData.get("prospects")) ?? 0),
    conversions: Math.max(0, entier(formData.get("conversions")) ?? 0),
    caXof: Math.max(0, entier(formData.get("caXof")) ?? 0),
    dossiers: Math.max(0, entier(formData.get("dossiers")) ?? 0),
  };
  await prisma.objectifCommercial.upsert({
    where: { mois_userId: { mois, userId } },
    create: { mois, userId, ...data },
    update: data,
  });
  rafraichir();
  return null;
}

export async function enregistrerLogement(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutGererLogements(user)) return { error: "Réservé à la production et à la direction." };
  const nom = String(formData.get("nom") ?? "").trim();
  if (nom.length < 2) return { error: "Indiquez le nom du logement." };
  const data = {
    nom,
    ville: String(formData.get("ville") ?? "").trim() || null,
    type: String(formData.get("type") ?? "").trim() || null,
    loyerXof: entier(formData.get("loyerXof")),
    contactNom: String(formData.get("contactNom") ?? "").trim() || null,
    telephone: String(formData.get("telephone") ?? "").trim() || null,
    siteWeb: String(formData.get("siteWeb") ?? "").trim() || null,
    notes: String(formData.get("notes") ?? "").trim() || null,
  };
  const id = String(formData.get("id") ?? "");
  if (id) await prisma.logement.update({ where: { id }, data });
  else await prisma.logement.create({ data });
  rafraichir();
  return null;
}

export async function retirerLogement(formData: FormData) {
  const user = await requireUser();
  if (!voitLogements(user) || estLectureSeule(user) || !aLeRole(user, "CEO", "ADMINISTRATEUR")) return;
  await prisma.logement.update({ where: { id: String(formData.get("id") ?? "") }, data: { actif: false } });
  rafraichir();
}

export async function programmerFormation(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutProgrammerFormation(user)) return { error: "La direction ou la responsable commerciale programme les formations." };
  const theme = String(formData.get("theme") ?? "").trim();
  const formateur = String(formData.get("formateur") ?? "").trim() || "Formation en ligne";
  const jour = jourSaisi(formData.get("jour")) ?? new Date();
  const lien = String(formData.get("lien") ?? "").trim();
  if (lien && !/^https?:\/\//i.test(lien)) return { error: "Le lien doit commencer par http:// ou https://." };
  if (theme.length < 3) return { error: "Indiquez au moins le thème de la formation." };
  const participants = [...new Set(formData.getAll("participants").map(String).filter(Boolean))];
  if (!participants.length) return { error: "Choisissez au moins un participant." };
  const detailTexte = [lien, String(formData.get("detail") ?? "").trim()].filter(Boolean).join("\n") || null;
  await prisma.sessionFormation.create({
    data: {
      theme,
      formateur,
      jour,
      detail: detailTexte,
      creeParId: user.id,
      participants: { create: participants.map((userId) => ({ userId })) },
    },
  });
  await prisma.notificationInterne.createMany({
    data: participants.filter((id) => id !== user.id).map((userId) => ({
      userId,
      titre: "Formation à venir",
      message: `${theme} · ${formateur}`,
      lien: "/formations",
    })),
  });
  rafraichir();
  return null;
}

export async function ajouterSupportFormation(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const session = await prisma.sessionFormation.findUnique({
    where: { id: String(formData.get("sessionId") ?? "") },
    include: { participants: true },
  });
  if (!session) return { error: "Formation introuvable." };
  const autorise = peutProgrammerFormation(user) || session.participants.some((ligne) => ligne.userId === user.id);
  if (!autorise) return { error: "Réservé aux participants et à l'organisateur." };
  const fichier = formData.get("fichier");
  if (!(fichier instanceof File) || fichier.size === 0) return { error: "Choisissez un support." };
  if (fichier.size > 10 * 1024 * 1024) return { error: "Le fichier doit faire moins de 10 Mo." };
  const dossier = path.join(process.cwd(), "storage", "formations");
  await mkdir(dossier, { recursive: true });
  const extension = path.extname(fichier.name).slice(0, 8);
  const chemin = `${session.id}-${Date.now()}${extension}`;
  await writeFile(path.join(dossier, chemin), Buffer.from(await fichier.arrayBuffer()));
  await prisma.supportFormation.create({ data: { sessionId: session.id, nom: fichier.name.slice(0, 180), chemin } });
  rafraichir();
  return null;
}

export async function enregistrerStatsReseau(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutEcrireSocial(user)) return { error: "Réservé à l'administration et au social media." };
  const mois = String(formData.get("mois") ?? "");
  const reseau = String(formData.get("reseau") ?? "");
  if (!/^\d{4}-\d{2}$/.test(mois) || !RESEAUX_SOCIAUX.includes(reseau as (typeof RESEAUX_SOCIAUX)[number])) {
    return { error: "Choisissez le mois et le réseau." };
  }
  const data = {
    abonnes: Math.max(0, entier(formData.get("abonnes")) ?? 0),
    portee: Math.max(0, entier(formData.get("portee")) ?? 0),
    interactions: Math.max(0, entier(formData.get("interactions")) ?? 0),
  };
  await prisma.statReseau.upsert({
    where: { mois_reseau: { mois, reseau } },
    create: { mois, reseau, ...data },
    update: data,
  });
  rafraichir();
  return null;
}

export async function envoyerAnnonce(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutEcrireSocial(user)) return { error: "Le social media envoie les annonces." };
  const segment = String(formData.get("segment") ?? "");
  let texte = String(formData.get("texte") ?? "").trim();
  if (segment !== "clients" && segment !== "prospects") return { error: "Choisissez les destinataires." };
  if (texte.length < 10) return { error: "Rédigez le message." };
  if (!/stop/i.test(texte)) texte = `${texte} Répondez STOP pour ne plus recevoir ces annonces.`;
  const telephones = segment === "clients"
    ? (await prisma.client.findMany({ where: { archiveLe: null, smsAnnonces: true }, select: { telephone: true } })).map((ligne) => ligne.telephone)
    : (await prisma.prospect.findMany({ where: { converti: false, smsAnnonces: true }, select: { telephone: true } })).map((ligne) => ligne.telephone);
  const uniques = [...new Set(telephones.filter(Boolean))];
  if (!uniques.length) return { error: "Aucun destinataire n'accepte les annonces." };
  const ids: string[] = [];
  for (const telephone of uniques) {
    const row = await prisma.notificationSms.create({
      data: { telephone, type: "CLIENT", texte: texte.slice(0, 480), segments: compterSegments(texte), statut: "EN_ATTENTE" },
    });
    ids.push(row.id);
  }
  await prisma.envoiGroupe.create({
    data: { segment, texte: texte.slice(0, 480), nombre: uniques.length, auteurId: user.id, auteurNom: nomComplet(user) },
  });
  await flushSms(ids);
  rafraichir();
  return null;
}

export async function basculerAnnonces(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "COMMERCIAL", "COMMUNITY_MANAGER")) return;
  const id = String(formData.get("id") ?? "");
  const cible = String(formData.get("cible") ?? "");
  const actif = String(formData.get("smsAnnonces") ?? "") === "1";
  if (cible === "prospect") await prisma.prospect.update({ where: { id }, data: { smsAnnonces: actif } });
  else await prisma.client.update({ where: { id }, data: { smsAnnonces: actif } });
  rafraichir();
}

export async function enregistrerCanaux(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  await prisma.user.update({
    where: { id: user.id },
    data: {
      notifPopup: formData.get("notifPopup") === "1",
      notifEmail: formData.get("notifEmail") === "1",
      notifSms: formData.get("notifSms") === "1",
    },
  });
  rafraichir();
  return null;
}

export async function enregistrerReglagesRh(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutGererRh(user)) return { error: "La direction règle ces paramètres." };
  const heure = String(formData.get("heureLimite") ?? "");
  const retard = String(formData.get("heureRetard") ?? "");
  const fermeture = String(formData.get("heureFermeture") ?? "");
  if (!heureValide(heure) || !heure || !heureValide(retard) || !retard || !heureValide(fermeture) || !fermeture) {
    return { error: "Une heure d'ouverture, de retard ou de fermeture est invalide." };
  }
  if (retard < heure) return { error: "Le retard marqué doit être à l'heure d'ouverture ou après." };
  if (fermeture <= heure) return { error: "La fermeture doit être après l'ouverture." };
  const jours = Number(String(formData.get("joursParMois") ?? "").replace(",", "."));
  const mois = entier(formData.get("moisPourConge"));
  const plafond = entier(formData.get("plafondPermissions"));
  const rayon = entier(formData.get("rayonMetres"));
  const lat = Number(String(formData.get("siegeLat") ?? "").replace(",", "."));
  const lng = Number(String(formData.get("siegeLng") ?? "").replace(",", "."));
  if (!Number.isFinite(jours) || jours <= 0 || jours > 10) return { error: "Jours de congé par mois invalides." };
  if (mois == null || mois < 0 || mois > 36) return { error: "Ancienneté invalide." };
  if (plafond == null || plafond < 0 || plafond > 60) return { error: "Plafond de permissions invalide." };
  if (rayon == null || rayon < 50 || rayon > 1000) return { error: "Le rayon du siège doit être entre 50 et 1 000 mètres." };
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { error: "Les coordonnées du siège sont invalides." };
  }
  await ecrireParametres("rh", {
    heureLimite: heure,
    heureRetard: retard,
    heureFermeture: fermeture,
    rayonMetres: String(rayon),
    siegeLat: String(lat),
    siegeLng: String(lng),
    joursParMois: String(jours),
    moisPourConge: String(mois),
    plafondPermissions: String(plafond),
  });
  rafraichir();
  return null;
}

export async function reglagesRhCourants() {
  return lireReglagesRh();
}
