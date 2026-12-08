"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ModePaiement, TypePaiement } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { EtatAction } from "@/server/actions";
import { supprimerDevis } from "@/server/devis-actions";
import { annulerFacture, creerFacture, enregistrerPaiement, facturerDevis } from "@/server/engine";
import { aLeDroit } from "@/server/acces";
import { lireModules } from "@/server/modules";
import { peutAnnulerFacture, peutEncaisser, peutFacturer, estLectureSeule } from "@/server/permissions";
import { requireUser } from "@/server/session";

function entier(valeur: FormDataEntryValue | null) {
  return Number(String(valeur ?? "").replace(/[\s\u00a0\u202f]/g, ""));
}

function jours(valeur: FormDataEntryValue | null) {
  const nombre = entier(valeur);
  return Number.isInteger(nombre) && nombre > 0 ? nombre : null;
}

export async function nouvelleFacture(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!(await aLeDroit(user, "factures"))) return { error: "La facturation est réservée à la finance et à la direction." };
  if (!(await lireModules()).factures) return { error: "Les factures sont désactivées." };
  const objet = String(formData.get("objet") ?? "").trim();
  if (!objet) return { error: "Indiquez l'objet de la facture." };
  const libelles = formData.getAll("libelle").map((valeur) => String(valeur));
  const quantites = formData.getAll("quantite");
  const prix = formData.getAll("prix");
  const resultat = await creerFacture({
    dossierId: String(formData.get("dossierId") ?? ""),
    objet,
    lignes: libelles.map((libelle, index) => ({ libelle, quantite: entier(quantites[index]) || 1, prixUnitaire: entier(prix[index]) })),
    echeanceJours: jours(formData.get("echeance")),
    conditions: String(formData.get("conditions") ?? "").trim() || null,
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  revalidatePath("/", "layout");
  return null;
}

export async function transformerDevis(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!(await aLeDroit(user, "factures"))) return { error: "La facturation est réservée à la finance et à la direction." };
  if (!(await lireModules()).factures) return { error: "Les factures sont désactivées." };
  const resultat = await facturerDevis({ devisId: String(formData.get("devisId") ?? ""), echeanceJours: jours(formData.get("echeance")), actor: user });
  if (!resultat.ok) return { error: resultat.error };
  revalidatePath("/", "layout");
  return null;
}

export async function supprimerDevisEtRevenir(devisId: string) {
  await supprimerDevis(devisId);
  redirect("/facturation");
}

export async function reglerFacture(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutEncaisser(user)) return { error: "Vous ne pouvez pas enregistrer un encaissement." };
  if (!(await lireModules()).factures) return { error: "Les factures sont désactivées." };
  const facture = await prisma.facture.findUnique({ where: { id: String(formData.get("factureId") ?? "") }, select: { id: true, dossierId: true } });
  if (!facture) return { error: "Facture introuvable." };
  const jour = String(formData.get("date") ?? "");
  const resultat = await enregistrerPaiement({
    dossierId: facture.dossierId,
    factureId: facture.id,
    type: (String(formData.get("type") ?? "") || "FRAIS") as TypePaiement,
    montant: entier(formData.get("montant")),
    mode: String(formData.get("mode") ?? "") as ModePaiement,
    precision: String(formData.get("precision") ?? "").trim(),
    referenceExterne: String(formData.get("referenceExterne") ?? "").trim(),
    dateEncaissement: jour ? new Date(`${jour}T12:00:00.000Z`) : new Date(),
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  revalidatePath("/", "layout");
  return null;
}

export async function annulerFactureAction(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutAnnulerFacture(user)) return { error: "L'annulation d'une facture est réservée à la direction et à la comptabilité." };
  if (!(await lireModules()).factures) return { error: "Les factures sont désactivées." };
  const motif = String(formData.get("motif") ?? "").trim();
  if (!motif) return { error: "Indiquez le motif de l'annulation." };
  const resultat = await annulerFacture({ factureId: String(formData.get("factureId") ?? ""), motif, actor: user });
  if (!resultat.ok) return { error: resultat.error };
  revalidatePath("/", "layout");
  return null;
}

/** COM-1 : Permet de modifier un devis (objet, montant, validité, notes, conditions) sans qu'il soit figé. */
export async function modifierDevis(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  if (!peutFacturer(user)) return { error: "Modification réservée à la facturation et à la direction." };
  const devisId = String(formData.get("devisId") ?? "");
  const objet = String(formData.get("objet") ?? "").trim();
  if (!objet) return { error: "L'objet du devis est requis." };
  const conditions = String(formData.get("conditions") ?? "").trim() || null;
  const valable = String(formData.get("validiteLe") ?? "").trim();
  const totalBrut = entier(formData.get("total"));
  const { prisma } = await import("@/lib/db");
  const existant = await prisma.devis.findUnique({ where: { id: devisId } });
  if (!existant) return { error: "Devis introuvable." };
  await prisma.devis.update({
    where: { id: devisId },
    data: {
      objet,
      conditions,
      ...(valable ? { validiteLe: new Date(`${valable}T12:00:00.000Z`) } : {}),
      ...(totalBrut > 0 ? { total: totalBrut } : {}),
    },
  });
  revalidatePath("/", "layout");
  return null;
}
