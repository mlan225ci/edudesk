"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { nomComplet } from "@/lib/format";
import { HEURES_TIKTOK, JOURS_TIKTOK, NATURES_SOCIAL, PRIORITES_SOCIALES, RESEAUX_SOCIAUX, STATUTS_SOCIAUX } from "@/lib/social";
import { statutsVideo } from "@/lib/videos";
import { enregistrerDepenseAPayer } from "@/server/engine";
import type { Role } from "@prisma/client";
import type { EtatAction } from "@/server/actions";
import { chargerEtapePourAcces } from "@/server/etape-acces";
import {
  estLectureSeule,
  filtreParRoles,
  intervientSurEtape,
  peutAgirPartieProcedure,
  peutDemanderFonds,
  peutDemanderVisuel,
  peutEcrireSocial,
  peutMarquerRdv,
  peutStatutDepannage,
  peutStatutVideo,
  peutValiderFonds,
} from "@/server/permissions";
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

async function prevenir(roles: Role[], titre: string, message: string, lien: string, saufId: string) {
  const gens = await prisma.user.findMany({
    where: { actif: true, id: { not: saufId }, ...filtreParRoles(roles) },
    select: { id: true },
  });
  if (!gens.length) return;
  await prisma.notificationInterne.createMany({
    data: gens.map((personne) => ({ userId: personne.id, titre, message, lien })),
  });
}

function moisDe(date: Date) {
  return date.toISOString().slice(0, 7);
}

export async function ajouterPublication(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  if (!peutEcrireSocial(user)) return { error: "Réservé à l'administration et au social media." };
  const nature = String(formData.get("nature") ?? "");
  if (!NATURES_SOCIAL.includes(nature as (typeof NATURES_SOCIAL)[number])) return { error: "Type de mission inconnu." };
  const titre = String(formData.get("titre") ?? "").trim();
  if (!titre) return { error: "Indiquez un titre." };
  const reseau = String(formData.get("reseau") ?? "");
  if (nature === "PUBLICATION" && !RESEAUX_SOCIAUX.includes(reseau as (typeof RESEAUX_SOCIAUX)[number])) return { error: "Choisissez le réseau." };
  const priorite = String(formData.get("priorite") ?? "NORMALE");
  const statut = String(formData.get("statut") ?? "A_TRAITER");
  if (!PRIORITES_SOCIALES.some((item) => item.value === priorite)) return { error: "Priorité inconnue." };
  if (!STATUTS_SOCIAUX.some((item) => item.value === statut)) return { error: "Statut inconnu." };
  const echeance = jourSaisi(formData.get("echeanceLe"));
  const moisSaisi = String(formData.get("mois") ?? "");
  const mois = /^\d{4}-\d{2}$/.test(moisSaisi) ? moisSaisi : moisDe(echeance ?? new Date());
  await prisma.publicationSociale.create({
    data: {
      nature,
      mois,
      reseau: nature === "PUBLICATION" ? reseau : null,
      titre,
      detail: String(formData.get("detail") ?? "").trim() || null,
      priorite,
      statut,
      echeanceLe: echeance,
      auteurId: user.id,
      auteurNom: nomComplet(user),
    },
  });
  rafraichir();
  return null;
}

export async function majPublication(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutEcrireSocial(user)) return { error: "Modification réservée à l'administration et au social media." };
  const statut = String(formData.get("statut") ?? "");
  const priorite = String(formData.get("priorite") ?? "");
  if (!STATUTS_SOCIAUX.some((item) => item.value === statut) || !PRIORITES_SOCIALES.some((item) => item.value === priorite)) {
    return { error: "Statut ou priorité inconnu." };
  }
  await prisma.publicationSociale.update({
    where: { id: String(formData.get("id") ?? "") },
    data: { statut, priorite },
  });
  rafraichir();
}

export async function supprimerPublication(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutEcrireSocial(user)) return { error: "Suppression réservée à l'administration et au social media." };
  await prisma.publicationSociale.delete({ where: { id: String(formData.get("id") ?? "") } });
  rafraichir();
}

export async function enregistrerCreneauTiktok(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  if (!peutEcrireSocial(user)) return { error: "Le calendrier TikTok est préparé par le social media." };
  const jour = String(formData.get("jour") ?? "");
  const heure = String(formData.get("heure") ?? "");
  const semaine = jourSaisi(formData.get("semaine"));
  const sujet = String(formData.get("sujet") ?? "").trim();
  if (!JOURS_TIKTOK.includes(jour as (typeof JOURS_TIKTOK)[number]) || !HEURES_TIKTOK.includes(heure) || !semaine) return { error: "Choisissez un jour et une heure du calendrier." };
  const cle = { semaine, jour, heure };
  if (!sujet) {
    await prisma.creneauTiktok.deleteMany({ where: cle });
  } else {
    await prisma.creneauTiktok.upsert({
      where: { semaine_jour_heure: cle },
      create: { ...cle, sujet, auteurId: user.id, auteurNom: nomComplet(user) },
      update: { sujet, auteurId: user.id, auteurNom: nomComplet(user) },
    });
  }
  rafraichir();
  return null;
}

export async function demanderDepannage(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  if (user.role === "PARTENAIRE") return { error: "Réservé aux collaborateurs." };
  const type = String(formData.get("type") ?? "");
  const detail = String(formData.get("detail") ?? "").trim();
  const urgence = String(formData.get("urgence") ?? "NORMALE");
  if (type !== "ACHAT" && type !== "DEPANNAGE") return { error: "Choisissez le type de demande." };
  if (urgence !== "NORMALE" && urgence !== "HAUTE") return { error: "Choisissez l'urgence." };
  if (detail.length < 5) return { error: "Précisez le besoin." };
  const besoinFonds = formData.get("besoinFonds") === "1";
  const montant = entier(formData.get("montantXof"));
  if (besoinFonds && (montant == null || montant <= 0)) return { error: "Indiquez le montant du fonds nécessaire." };
  await prisma.demandeDepannage.create({
    data: { type, detail, urgence, auteurId: user.id, auteurNom: nomComplet(user) },
  });
  if (besoinFonds && montant) {
    await prisma.demandeFonds.create({
      data: { motif: detail, montantXof: montant, auteurId: user.id, auteurNom: nomComplet(user) },
    });
    await prevenir(["CEO", "ADMINISTRATEUR", "COMPTABLE"], "Demande de fonds", `${detail} — ${montant} F`, "/depenses", user.id);
  }
  await prevenir(
    ["CEO", "ADMINISTRATEUR", "MOYENS_GENERAUX", "COMMUNITY_MANAGER"],
    urgence === "HAUTE" ? "Dépannage urgent" : "Demande de dépannage",
    detail,
    "/depannage",
    user.id,
  );
  rafraichir();
  return null;
}

export async function majDepannage(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutStatutDepannage(user)) return { error: "Le suivi est réservé aux moyens généraux et à la direction." };
  const statut = String(formData.get("statut") ?? "");
  if (!["EN_COURS", "TERMINE", "AUTRE"].includes(statut)) return { error: "Statut inconnu." };
  const precision = String(formData.get("precision") ?? "").trim();
  if (statut === "AUTRE" && precision.length < 3) return { error: "Indiquez la raison." };
  await prisma.demandeDepannage.update({
    where: { id: String(formData.get("id") ?? "") },
    data: { statut, precision: precision || null },
  });
  rafraichir();
  return null;
}

export async function demanderVisuel(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutDemanderVisuel(user)) return { error: "La direction et le service commercial peuvent demander un visuel." };
  const format = String(formData.get("format") ?? "").trim();
  const objectif = String(formData.get("objectif") ?? "").trim();
  const echeance = jourSaisi(formData.get("echeanceLe"));
  if (!format || objectif.length < 5 || !echeance) return { error: "Indiquez le format, l'objectif et la date de fin." };
  await prisma.demandeVisuel.create({
    data: {
      format,
      objectif,
      detail: String(formData.get("detail") ?? "").trim() || null,
      echeanceLe: echeance,
      auteurId: user.id,
      auteurNom: nomComplet(user),
    },
  });
  await prevenir(["CEO", "ADMINISTRATEUR", "COMMUNITY_MANAGER"], "Demande de visuel", `${format} — ${objectif}`, "/social", user.id);
  rafraichir();
  return null;
}

export async function majVisuel(formData: FormData) {
  const user = await requireUser();
  if (!peutEcrireSocial(user)) return { error: "Le social media met à jour ces demandes." };
  const statut = String(formData.get("statut") ?? "");
  if (!STATUTS_SOCIAUX.some((item) => item.value === statut)) return { error: "Statut inconnu." };
  await prisma.demandeVisuel.update({
    where: { id: String(formData.get("id") ?? "") },
    data: { statut },
  });
  rafraichir();
}

export async function demanderFonds(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutDemanderFonds(user)) return { error: "Réservé au social media et aux moyens généraux." };
  const motif = String(formData.get("motif") ?? "").trim();
  const montant = entier(formData.get("montantXof"));
  if (motif.length < 5) return { error: "Précisez l'usage des fonds." };
  if (montant == null || montant <= 0) return { error: "Indiquez un montant." };
  await prisma.demandeFonds.create({
    data: { motif, montantXof: montant, auteurId: user.id, auteurNom: nomComplet(user) },
  });
  await prevenir(["CEO", "ADMINISTRATEUR", "COMPTABLE"], "Demande de fonds", `${motif} — ${montant} F`, "/depenses", user.id);
  rafraichir();
  return null;
}

export async function deciderFonds(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutValiderFonds(user)) return { error: "La direction ou la comptabilité valide ces demandes." };
  const statut = String(formData.get("statut") ?? "");
  if (statut !== "VALIDEE" && statut !== "REFUSEE") return { error: "Choisissez validée ou refusée." };
  const demande = await prisma.demandeFonds.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!demande || demande.statut !== "EN_ATTENTE") return { error: "Cette demande n'est plus en attente." };
  let depenseId = demande.depenseId;
  if (statut === "VALIDEE" && !depenseId) {
    const creee = await enregistrerDepenseAPayer({
      date: new Date(),
      categorie: "AUTRE",
      libelle: demande.motif,
      montant: demande.montantXof,
      actor: user,
    });
    if (!creee.ok) return { error: creee.error };
    depenseId = creee.id;
  }
  await prisma.demandeFonds.update({
    where: { id: demande.id },
    data: {
      statut,
      motifDecision: String(formData.get("motifDecision") ?? "").trim() || null,
      decideParId: user.id,
      decideParNom: nomComplet(user),
      depenseId,
    },
  });
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "DEMANDE_FONDS",
      entite: "DemandeFonds",
      entiteId: demande.id,
      detail: `${statut === "VALIDEE" ? "Validée" : "Refusée"} · ${demande.montantXof} F · ${demande.motif}`,
    },
  });
  rafraichir();
  return null;
}

export async function marquerRdvVideo(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  const dossierId = String(formData.get("dossierId") ?? "");
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: { id: true, etapes: { select: { roles: true, responsableId: true, deleguesIds: true } } },
  });
  if (!dossier) return { error: "Dossier introuvable." };
  if (!peutMarquerRdv(user) && !peutAgirPartieProcedure(user, dossier.etapes)) {
    return { error: "La responsable commerciale, le secrétariat ou un rôle de l'étape note le rendez-vous." };
  }
  const brut = String(formData.get("rdvVideoLe") ?? "");
  if (brut && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(brut)) return { error: "Indiquez la date et l'heure." };
  const rdv = brut ? new Date(`${brut}:00.000Z`) : null;
  if (rdv && Number.isNaN(rdv.getTime())) return { error: "Date invalide." };
  await prisma.dossier.update({
    where: { id: dossier.id },
    data: { rdvVideoLe: rdv, alerteRdvVideo: false },
  });
  rafraichir();
  return null;
}

export async function marquerStatutVideo(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  const etape = await chargerEtapePourAcces(String(formData.get("etapeId") ?? ""));
  if (!etape) return { error: "Étape introuvable." };
  if (!peutStatutVideo(user) && !intervientSurEtape(user, etape)) {
    return { error: "Le social media ou un rôle de cette étape indique le statut de la vidéo." };
  }
  const statut = String(formData.get("statutVideo") ?? "");
  const precision = String(formData.get("precisionVideo") ?? "").trim();
  if (statut && !statutsVideo().some((item) => item.value === statut)) return { error: "Statut inconnu." };
  if (statut === "AUTRE" && precision.length < 3) return { error: "Précisez le statut « Autre »." };
  await prisma.dossierEtape.update({
    where: { id: etape.id },
    data: { statutVideo: statut || null, precisionVideo: statut === "AUTRE" ? precision : null },
  });
  rafraichir();
  return null;
}
