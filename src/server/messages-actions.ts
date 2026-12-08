"use server";

import { prisma } from "@/lib/db";
import { aLeRole } from "@/server/permissions";
import { verifierReponse } from "@/server/fichiers-messages";
import { requireUser } from "@/server/session";
import { diffuser, INCLURE_FLUX, versFlux, type MessageFlux } from "@/server/temps-reel";

export async function posterMessage(
  aId: string,
  texteBrut: string,
  cle: string,
  reponseAId?: string | null,
): Promise<{ message: MessageFlux } | { error: string }> {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") return { error: "Messagerie réservée aux collaborateurs." };
  const texte = String(texteBrut ?? "").replace(/\r/g, "").trim();
  if (!texte) return { error: "Écrivez un message." };
  if (texte.length > 4000) return { error: "Message trop long (4 000 caractères au plus)." };
  const destinataire = await prisma.user.findFirst({
    where: { id: String(aId ?? ""), actif: true, role: { not: "PARTENAIRE" } },
    select: { id: true },
  });
  if (!destinataire || destinataire.id === user.id) return { error: "Destinataire introuvable." };
  const cree = await prisma.message.create({
    data: { deId: user.id, aId: destinataire.id, texte, reponseAId: await verifierReponse(reponseAId, user.id, destinataire.id) },
    include: INCLURE_FLUX,
  });
  const message = versFlux(cree, String(cle ?? "").slice(0, 40) || undefined);
  diffuser(destinataire.id, { type: "message", message });
  diffuser(user.id, { type: "message", message });
  return { message };
}

/** Message de l'auteur seulement, qui n'a pas été supprimé. */
async function messageDeAuteur(id: string, userId: string) {
  const message = await prisma.message.findUnique({
    where: { id: String(id ?? "") },
    select: { id: true, deId: true, aId: true, texte: true, fichierChemin: true, supprimeLe: true },
  });
  if (!message || message.deId !== userId) return { ok: false as const, error: "Message introuvable." };
  if (message.supprimeLe) return { ok: false as const, error: "Ce message a déjà été supprimé." };
  return { ok: true as const, message };
}

function diffuserMaj(message: MessageFlux, deId: string, aId: string) {
  diffuser(deId, { type: "message-maj", message });
  diffuser(aId, { type: "message-maj", message });
}

export async function modifierMessage(id: string, texteBrut: string): Promise<{ message: MessageFlux } | { error: string }> {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") return { error: "Messagerie réservée aux collaborateurs." };
  const texte = String(texteBrut ?? "").replace(/\r/g, "").trim();
  if (!texte) return { error: "Écrivez un message. Pour l'effacer, utilisez Supprimer." };
  if (texte.length > 4000) return { error: "Message trop long (4 000 caractères au plus)." };
  const trouve = await messageDeAuteur(id, user.id);
  if (!trouve.ok) return { error: trouve.error };
  const existant = trouve.message;
  if (existant.fichierChemin) return { error: "Un fichier ne se modifie pas : supprimez-le et renvoyez-le." };
  if (existant.texte === texte) return { error: "Le texte est inchangé." };

  const cree = await prisma.$transaction(async (tx) => {
    await tx.versionMessage.create({
      data: { messageId: existant.id, action: "MODIFICATION", texte: existant.texte, auteurId: user.id },
    });
    return tx.message.update({
      where: { id: existant.id },
      data: { texte, modifieLe: new Date() },
      include: INCLURE_FLUX,
    });
  });
  const message = versFlux(cree);
  diffuserMaj(message, existant.deId, existant.aId);
  return { message };
}

export async function supprimerMessage(id: string): Promise<{ message: MessageFlux } | { error: string }> {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") return { error: "Messagerie réservée aux collaborateurs." };
  const trouve = await messageDeAuteur(id, user.id);
  if (!trouve.ok) return { error: trouve.error };
  const existant = trouve.message;

  // Le texte n'est plus affiché ni recherchable, mais la version supprimée reste en base pour la trace.
  const cree = await prisma.$transaction(async (tx) => {
    await tx.versionMessage.create({
      data: { messageId: existant.id, action: "SUPPRESSION", texte: existant.texte, auteurId: user.id },
    });
    return tx.message.update({
      where: { id: existant.id },
      data: { texte: "", supprimeLe: new Date() },
      include: INCLURE_FLUX,
    });
  });
  const message = versFlux(cree);
  diffuserMaj(message, existant.deId, existant.aId);
  return { message };
}

export type VersionAffichee = { id: string; action: "MODIFICATION" | "SUPPRESSION"; texte: string; auteur: string; creeLe: string };

/** Trace des modifications et suppressions : réservée à la direction. */
export async function historiqueMessage(id: string): Promise<{ versions: VersionAffichee[] } | { error: string }> {
  const user = await requireUser();
  if (!aLeRole(user, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME")) return { error: "Réservé à la direction." };
  const versions = await prisma.versionMessage.findMany({
    where: { messageId: String(id ?? "") },
    orderBy: { creeLe: "asc" },
  });
  const auteurs = await prisma.user.findMany({
    where: { id: { in: [...new Set(versions.map((version) => version.auteurId))] } },
    select: { id: true, prenom: true, nom: true },
  });
  const noms = new Map(auteurs.map((auteur) => [auteur.id, `${auteur.prenom} ${auteur.nom}`.trim()]));
  return {
    versions: versions.map((version) => ({
      id: version.id,
      action: version.action === "SUPPRESSION" ? "SUPPRESSION" : "MODIFICATION",
      texte: version.texte,
      auteur: noms.get(version.auteurId) ?? "Compte supprimé",
      creeLe: version.creeLe.toISOString(),
    })),
  };
}

export async function marquerLu(deId: string) {
  const user = await requireUser();
  const { count } = await prisma.message.updateMany({ where: { deId: String(deId ?? ""), aId: user.id, lu: false }, data: { lu: true } });
  if (count > 0) {
    diffuser(deId, { type: "lu", par: user.id });
    diffuser(user.id, { type: "compteur", nonLus: await prisma.message.count({ where: { aId: user.id, lu: false } }) });
  }
}
