"use server";

import type { EtatAction } from "@/server/actions";
import { prisma } from "@/lib/db";
import { nomComplet } from "@/lib/format";
import { labelRolesCompte } from "@/lib/labels";
import { debutJourAbidjan } from "@/lib/format";
import { estLectureSeule, peutEcrireObservation, peutGererRh } from "@/server/permissions";
import { heureAbidjan, heureNormalisee, jourDepuisCle, jourOuvre, lieuHorsSiege, lireReglagesRh } from "@/server/rh";
import { requireUser } from "@/server/session";
import { revalidatePath } from "next/cache";

function rafraichirRh() {
  revalidatePath("/rh");
  revalidatePath("/profil");
  revalidatePath("/reunions");
  revalidatePath("/calendrier");
  revalidatePath("/tableau-de-bord");
}

function lireDate(valeur: FormDataEntryValue | null) {
  const texte = String(valeur ?? "").trim();
  if (!texte) return null;
  return jourDepuisCle(texte);
}

function positionDemandee(formData: FormData, reglages: Awaited<ReturnType<typeof lireReglagesRh>>) {
  const latitude = Number(String(formData.get("latitude") ?? ""));
  const longitude = Number(String(formData.get("longitude") ?? ""));
  const precisionBrute = String(formData.get("precision") ?? "");
  const precision = precisionBrute ? Number(precisionBrute) : null;
  return lieuHorsSiege(latitude, longitude, precision != null && Number.isFinite(precision) ? precision : null, reglages);
}

function motifDepart(formData: FormData, depart: string, fermeture: string) {
  const motif = String(formData.get("motif") ?? "").trim();
  if (depart < fermeture && motif.length < 3) return { error: "Un motif est obligatoire pour un départ avant la fermeture.", motif: "" };
  return { error: null, motif: depart < fermeture ? motif : null };
}

export async function pointerMaJournee(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") return { error: "Le pointage concerne les collaborateurs." };
  const aujourdhui = debutJourAbidjan();
  if (!jourOuvre(aujourdhui)) return { error: "Le pointage se fait les jours ouvrés." };
  const ferie = await prisma.ferie.findUnique({ where: { jour: aujourdhui } });
  if (ferie) return { error: "Aujourd'hui est férié." };
  const reglages = await lireReglagesRh();
  const geste = String(formData.get("geste") ?? "");
  const existant = await prisma.pointage.findUnique({ where: { userId_jour: { userId: user.id, jour: aujourdhui } } });
  if (geste === "arrivee") {
    if (existant?.arrivee) return { error: "L'arrivée est déjà pointée. Vous pouvez corriger l'heure." };
    const loin = positionDemandee(formData, reglages);
    if (loin) return { error: loin };
    const heure = heureAbidjan();
    await prisma.pointage.upsert({
      where: { userId_jour: { userId: user.id, jour: aujourdhui } },
      update: { arrivee: heure },
      create: { userId: user.id, jour: aujourdhui, arrivee: heure },
    });
    const destinataires = await prisma.user.findMany({
      where: { actif: true, role: { in: ["CEO", "ADMINISTRATEUR", "ASSISTANTE_ADMINISTRATIVE"] }, NOT: { id: user.id } },
      select: { id: true },
    });
    if (destinataires.length > 0) {
      await prisma.notificationInterne.createMany({
        data: destinataires.map((d) => ({
          userId: d.id,
          titre: "Pointage arrivée",
          message: `${nomComplet(user)} a pointé son arrivée à ${heure}.`,
          lien: "/rh?onglet=pointage",
        })),
      });
    }
  } else if (geste === "pause_debut") {
    if (!existant?.arrivee) return { error: "Pointez d'abord l'arrivée." };
    if (existant.pauseDebut) return { error: "Le début de pause est déjà pointé." };
    await prisma.pointage.update({
      where: { userId_jour: { userId: user.id, jour: aujourdhui } },
      data: { pauseDebut: heureAbidjan() },
    });
  } else if (geste === "pause_fin") {
    if (!existant?.pauseDebut) return { error: "Pointez d'abord le début de pause." };
    if (existant.pauseFin) return { error: "La fin de pause est déjà pointée." };
    await prisma.pointage.update({
      where: { userId_jour: { userId: user.id, jour: aujourdhui } },
      data: { pauseFin: heureAbidjan() },
    });
  } else if (geste === "depart") {
    if (!existant?.arrivee) return { error: "Pointez d'abord l'arrivée." };
    if (existant.depart) return { error: "Le départ est déjà pointé. Vous pouvez corriger l'heure." };
    const heure = heureAbidjan();
    if (heure < existant.arrivee) return { error: "Le départ est avant l'arrivée." };
    const motif = motifDepart(formData, heure, reglages.heureFermeture);
    if (motif.error) return { error: motif.error };
    await prisma.pointage.update({
      where: { userId_jour: { userId: user.id, jour: aujourdhui } },
      data: { depart: heure, motif: motif.motif },
    });
  } else if (geste === "corriger") {
    const arrivee = heureNormalisee(String(formData.get("arrivee") ?? ""));
    const depart = heureNormalisee(String(formData.get("depart") ?? ""));
    if (arrivee == null || depart == null) return { error: "Une heure n'est pas au format HH:MM." };
    if (depart && !arrivee) return { error: "L'arrivée est nécessaire avant le départ." };
    if (arrivee && depart && depart < arrivee) return { error: "Le départ est avant l'arrivée." };
    const motif = depart ? motifDepart(formData, depart, reglages.heureFermeture) : { error: null, motif: null };
    if (motif.error) return { error: motif.error };
    const changeArrivee = (arrivee || null) !== (existant?.arrivee ?? null);
    if (changeArrivee && arrivee) {
      const loin = positionDemandee(formData, reglages);
      if (loin) return { error: loin };
    }
    if (!arrivee && !depart) {
      await prisma.pointage.deleteMany({ where: { userId: user.id, jour: aujourdhui } });
    } else {
      await prisma.pointage.upsert({
        where: { userId_jour: { userId: user.id, jour: aujourdhui } },
        update: { arrivee: arrivee || null, depart: depart || null, motif: motif.motif },
        create: { userId: user.id, jour: aujourdhui, arrivee: arrivee || null, depart: depart || null, motif: motif.motif },
      });
    }
  } else {
    return { error: "Action de pointage inconnue." };
  }
  rafraichirRh();
  return null;
}

export async function enregistrerPoste(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) throw new Error("Seuls l'administrateur et le directeur modifient les postes.");
  const id = String(formData.get("posteId") ?? "");
  const libelle = String(formData.get("libelle") ?? "").trim();
  if (!libelle) throw new Error("Le nom du poste est obligatoire.");
  const embaucheLe = lireDate(formData.get("embaucheLe"));
  const contratFinLe = lireDate(formData.get("contratFinLe"));
  if (contratFinLe && embaucheLe && contratFinLe < embaucheLe) throw new Error("La fin de contrat est avant l'embauche.");
  await prisma.poste.update({ where: { id }, data: { libelle, embaucheLe, contratFinLe } });
  rafraichirRh();
}

export async function ajouterPoste(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return { error: "Seuls l'administrateur et le directeur ajoutent un poste." };
  const libelle = String(formData.get("libelle") ?? "").trim();
  const userId = String(formData.get("userId") ?? "") || null;
  if (!libelle) return { error: "Le nom du poste est obligatoire." };
  if (userId) {
    const deja = await prisma.poste.findUnique({ where: { userId } });
    if (deja) return { error: "Cette personne a déjà un poste. Modifiez sa ligne." };
    const compte = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!compte || compte.role === "PARTENAIRE") return { error: "Choisissez un collaborateur." };
  }
  await prisma.poste.create({
    data: {
      libelle,
      userId,
      embaucheLe: lireDate(formData.get("embaucheLe")),
      contratFinLe: lireDate(formData.get("contratFinLe")),
    },
  });
  rafraichirRh();
  return null;
}

export async function retirerPoste(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) throw new Error("Seuls l'administrateur et le directeur retirent un poste.");
  const id = String(formData.get("posteId") ?? "");
  const poste = await prisma.poste.findUnique({ where: { id }, select: { userId: true } });
  if (!poste || poste.userId) throw new Error("Un poste occupé se retire en désactivant le compte, dans Utilisateurs.");
  await prisma.poste.delete({ where: { id } });
  rafraichirRh();
}

export async function ajouterFerie(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return { error: "Seuls l'administrateur et le directeur marquent un jour férié." };
  const jour = lireDate(formData.get("jour"));
  const libelle = String(formData.get("libelle") ?? "").trim();
  if (!jour || !libelle) return { error: "La date et le nom du jour férié sont obligatoires." };
  await prisma.ferie.upsert({ where: { jour }, update: { libelle }, create: { jour, libelle } });
  rafraichirRh();
  return null;
}

export async function retirerFerie(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return;
  await prisma.ferie.delete({ where: { id: String(formData.get("ferieId") ?? "") } }).catch(() => undefined);
  rafraichirRh();
}

export async function ajouterReunion(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return { error: "Seuls l'administrateur et le directeur inscrivent une réunion." };
  const titre = String(formData.get("titre") ?? "").trim();
  const texte = String(formData.get("texte") ?? "").trim();
  const statut = String(formData.get("statut") ?? "A_VENIR");
  const jour = lireDate(formData.get("jour"));
  const heureDebut = heureNormalisee(String(formData.get("heureDebut") ?? ""));
  const heureFin = heureNormalisee(String(formData.get("heureFin") ?? ""));
  const lien = String(formData.get("lien") ?? "").trim();
  if (lien && !/^https?:\/\//i.test(lien)) return { error: "Le lien de réunion doit commencer par http:// ou https://." };
  if (!titre || !texte) return { error: "Le titre et le détail sont obligatoires." };
  if (!jour) return { error: "La date de la réunion est obligatoire." };
  if (!["A_VENIR", "PLANIFIEE", "CONFIRMEE"].includes(statut)) return { error: "Choisissez un statut." };
  if (heureDebut == null || heureFin == null) return { error: "L'horaire doit être au format HH:MM." };
  if ((heureDebut && !heureFin) || (!heureDebut && heureFin)) return { error: "Indiquez l'heure de début et l'heure de fin, ou laissez les deux vides." };
  if (heureDebut && heureFin && heureFin <= heureDebut) return { error: "L'heure de fin doit être après l'heure de début." };
  await prisma.reunion.create({
    data: {
      titre,
      texte,
      jour,
      heureDebut: heureDebut || null,
      heureFin: heureFin || null,
      lien: lien || null,
      statut,
      auteurId: user.id,
      auteurNom: nomComplet(user),
    },
  });
  rafraichirRh();
  return null;
}

export async function retirerReunion(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return;
  await prisma.reunion.delete({ where: { id: String(formData.get("reunionId") ?? "") } }).catch(() => undefined);
  rafraichirRh();
}

export async function ajouterObservation(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutEcrireObservation(user)) return { error: "Vous ne pouvez pas écrire une observation." };
  const texte = String(formData.get("texte") ?? "").trim();
  const cibleId = String(formData.get("cibleId") ?? "") || null;
  if (!texte) return { error: "L'observation est vide." };
  let cibleNom = "Toute l'équipe";
  if (cibleId) {
    const cible = await prisma.user.findUnique({ where: { id: cibleId }, select: { prenom: true, nom: true, role: true, autresRoles: true } });
    if (!cible || cible.role === "PARTENAIRE") return { error: "Choisissez une personne de l'équipe." };
    cibleNom = `${nomComplet(cible)} · ${labelRolesCompte(cible.role, cible.autresRoles)}`;
  }
  await prisma.observationRh.create({
    data: { texte, cibleId, cibleNom, auteurId: user.id, auteurNom: nomComplet(user) },
  });
  rafraichirRh();
  return null;
}

export async function ajouterSanction(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return { error: "Seuls l'administrateur et le directeur inscrivent une sanction." };
  const userId = String(formData.get("userId") ?? "");
  const motif = String(formData.get("motif") ?? "").trim();
  const jour = lireDate(formData.get("jour"));
  if (!userId || !motif || !jour) return { error: "La personne, la date et le motif sont obligatoires." };
  const cible = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!cible || cible.role === "PARTENAIRE") return { error: "Choisissez une personne de l'équipe." };
  await prisma.sanction.create({ data: { userId, motif, jour, auteurNom: nomComplet(user) } });
  rafraichirRh();
  return null;
}

export async function supprimerPointage(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return;
  const id = String(formData.get("pointageId") ?? "");
  if (!id) return;
  await prisma.pointage.deleteMany({ where: { id } });
  rafraichirRh();
}

export async function retirerSanction(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user) || !peutGererRh(user)) return;
  await prisma.sanction.delete({ where: { id: String(formData.get("sanctionId") ?? "") } }).catch(() => undefined);
  rafraichirRh();
}
