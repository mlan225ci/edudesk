"use server";

import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import type { AcompteExige, CategorieDepense, EtapePipeline, EtatMateriel, ModePaiement, Role, SourceProspect, TypeConge, TypePaiement } from "@prisma/client";
import { prisma } from "@/lib/db";
import { debutJourAbidjan, normaliserTelephone, telephoneValide } from "@/lib/format";
import { CATEGORIES_DEPENSE, CATEGORIES_DOCUMENT, ETATS_MATERIEL, MODES, ROLES, TYPES_CONGE, categorieDocument, estLettreDefinitive, typePourAcompte } from "@/lib/labels";
import {
  peutAnnulerDepense,
  peutCorrigerMontant,
  peutDevisProspect,
  peutAcompteProspect,
  peutArchiverClient,
  peutSupprimerDossier,
  peutSupprimerClient,
  peutRestaurer,
  peutRouvrir,
  peutSupprimerProspect,
  peutAttribuerClient,
  peutCreerClient,
  peutEncaisser,
  peutGererEquipe,
  peutInventaire,
  peutRetirerMateriel,
  chargeEtape,
  intervientSurEtape,
  peutAgirPartieProcedure,
  peutCloturer,
  peutManipulerTache,
  peutPiece,
  peutPiloter,
  rolesClotureDeLEtape,
  rolesDeLEtape,
  peutModifierMontant,
  peutParametrer,
  peutSigner,
  peutValiderConges,
  aLeRole,
  filtreParRoles,
  voitCompta,
  voitDepenses,
  voitDirection,
  voitPartenaires,
  voitToutLeDossier,
  type SessionUser, estLectureSeule } from "@/server/permissions";
import { aLeDroit } from "@/server/acces";
import { demarrerVerification, exigeDoubleAuth, renvoyerCodeConnexion, verifierCodeConnexion } from "@/server/deux-facteurs";
import { chargerEtapePourAcces } from "@/server/etape-acces";
import { emailValide } from "@/server/mail";
import { regleActive } from "@/server/regles";
import { avecNumeroClient } from "@/server/numeros";
import { fermerAttenteCode, fermerSession, lireAttenteCode, ouvrirSession, requireUser } from "@/server/session";
import {
  cloturerEtape,
  creerDossier,
  enregistrerDepense,
  reglerDepense,
  enregistrerPaiement,
  envoyerCodeSuivi,
  envoyerPiecesManquantes,
  flushSms,
  refuserDepotClient,
  reorienterDossier,
  scannerAlertes,
} from "@/server/engine";

export type EtatAction = { error?: string; info?: string; manques?: string[] } | null;

function rafraichir() {
  revalidatePath("/", "layout");
}

function paiementAvantTache(libelle: string) {
  return estLettreDefinitive(libelle) || /d[ée]poser le passeport|lettre de d[ée]p[oô]t/i.test(libelle);
}

function messagePaiementBloquant(libelle: string) {
  if (/passeport|d[ée]p[oô]t/i.test(libelle)) {
    return "Encaissez d'abord : le dépôt du passeport reste bloqué tant que le paiement n'est pas enregistré.";
  }
  return "Encaissez d'abord l'acompte : la lettre d'admission définitive en dépend.";
}

async function bloqueParAcompte(libelle: string, etape: { dossierId: string; acompte: AcompteExige }) {
  const type = typePourAcompte(etape.acompte);
  if (!type || !paiementAvantTache(libelle)) return false;
  const paiement = await prisma.paiement.findFirst({ where: { dossierId: etape.dossierId, type }, select: { id: true } });
  return !paiement;
}

async function urlDuSite() {
  const entetes = await headers();
  const hote = entetes.get("x-forwarded-host") ?? entetes.get("host");
  if (!hote) return null;
  return `${entetes.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https")}://${hote}`;
}

async function interdirePartenaire(user: SessionUser) {
  if (user.role === "PARTENAIRE") return "Action réservée aux collaborateurs.";
  return null;
}

export async function login(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const motDePasse = String(formData.get("motDePasse") ?? "");
  const user = await prisma.user.findUnique({ where: { email } });
  if (user?.verrouilleJusquau && user.verrouilleJusquau > new Date()) {
    return { error: "Compte verrouillé après plusieurs échecs. Réessayez dans 15 minutes." };
  }
  const bon = Boolean(user?.actif) && (await bcrypt.compare(motDePasse, user!.motDePasseHash));
  if (!user || !bon) {
    if (user?.actif) {
      const echecs = user.echecsConnexion + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: echecs >= 5 ? { echecsConnexion: 0, verrouilleJusquau: new Date(Date.now() + 15 * 60 * 1000) } : { echecsConnexion: echecs },
      });
      if (echecs >= 5) return { error: "Compte verrouillé après plusieurs échecs. Réessayez dans 15 minutes." };
    }
    return { error: "Identifiants incorrects, ou compte désactivé." };
  }
  const souvenir = formData.get("souvenir") === "on";
  await prisma.user.update({ where: { id: user.id }, data: { echecsConnexion: 0, verrouilleJusquau: null } });
  if (!(await exigeDoubleAuth(user))) {
    await ouvrirSession(user.id, souvenir);
    redirect(user.role === "PARTENAIRE" ? "/dossiers" : "/tableau-de-bord");
  }
  const envoi = await demarrerVerification(user, souvenir);
  if ("error" in envoi) return envoi;
  if (envoi.ok === "direct") {
    await ouvrirSession(user.id, souvenir);
    redirect(user.role === "PARTENAIRE" ? "/dossiers" : "/tableau-de-bord");
  }
  redirect("/login?verification=1");
}

export async function confirmerCode(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const resultat = await verifierCodeConnexion(String(formData.get("code") ?? ""));
  if ("error" in resultat) return resultat;
  await ouvrirSession(resultat.userId, resultat.souvenir);
  redirect(resultat.role === "PARTENAIRE" ? "/dossiers" : "/tableau-de-bord");
}

export async function renvoyerCode(_etat: EtatAction, _formData: FormData): Promise<EtatAction> {
  const resultat = await renvoyerCodeConnexion();
  if ("error" in resultat) return resultat;
  return { info: "Un nouveau code a été envoyé." };
}

export async function annulerCode() {
  const attente = await lireAttenteCode();
  if (attente) {
    await prisma.user.updateMany({
      where: { id: attente.userId },
      data: { codeConnexionHash: null, codeConnexionExpire: null, codeConnexionEnvoie: null, codeConnexionEssais: 0 },
    });
  }
  await fermerAttenteCode();
  redirect("/login");
}

export async function logout() {
  await fermerSession();
  redirect("/login");
}

export async function creerProspect(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!(await aLeDroit(user, "prospects"))) return { error: "Vous ne pouvez pas saisir de prospect." };
  const prenom = String(formData.get("prenom") ?? "").trim();
  const nom = String(formData.get("nom") ?? "").trim();
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const source = String(formData.get("source") ?? "") as SourceProspect;
  const partenaireId = String(formData.get("partenaireId") ?? "") || null;
  const notes = String(formData.get("notes") ?? "").trim();
  const relance = String(formData.get("relanceLe") ?? "");
  const procedureId = String(formData.get("procedureId") ?? "");

  if (!prenom || !nom) return { error: "Le nom et le prénom sont obligatoires." };
  if (!telephoneValide(telephone)) return { error: "Le téléphone doit être au format international, par exemple +2250700000000." };

  const [prospectExistant, clientExistant, emailProspect, emailClient] = await Promise.all([
    prisma.prospect.findFirst({ where: { telephone, converti: false } }),
    prisma.client.findFirst({ where: { telephone } }),
    email ? prisma.prospect.findFirst({ where: { email, converti: false } }) : null,
    email ? prisma.client.findFirst({ where: { email } }) : null,
  ]);
  if (prospectExistant || clientExistant) {
    return { error: "Ce téléphone existe déjà. Ouvrez la fiche existante au lieu de créer un doublon." };
  }
  if (emailProspect || emailClient) {
    return { error: "Cet e-mail existe déjà." };
  }
  if (source === "PARTENAIRE" && !partenaireId) {
    return { error: "Indiquez le partenaire qui a apporté ce contact." };
  }
  if (procedureId && !(await prisma.procedure.findFirst({ where: { id: procedureId, actif: true }, select: { id: true } }))) {
    return { error: "Choisissez une procédure ouverte." };
  }

  await prisma.prospect.create({
    data: {
      prenom,
      nom,
      telephone,
      email: email || null,
      source,
      partenaireId: partenaireId || null,
      notes: notes || null,
      procedureId: procedureId || null,
      relanceLe: relance ? new Date(`${relance}T12:00:00.000Z`) : null,
      activiteLe: new Date(),
      creeParId: user.id,
    },
  });
  rafraichir();
  return null;
}

const ETAPES_DEPLACABLES = ["CONTACT", "RENDEZ_VOUS", "PROPOSITION", "CONTRAT", "PAIEMENT"] as const;

export async function deplacerProspect(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!(await aLeDroit(user, "prospects"))) return;
  const id = String(formData.get("prospectId") ?? "");
  const etape = String(formData.get("etape") ?? "") as EtapePipeline;
  if (!ETAPES_DEPLACABLES.includes(etape as (typeof ETAPES_DEPLACABLES)[number])) return;
  const prospect = await prisma.prospect.findUnique({ where: { id } });
  if (!prospect || prospect.converti) return;
  if (aLeRole(user, "COMMERCIAL") && !aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE") && prospect.creeParId !== user.id) return;
  await prisma.prospect.update({ where: { id }, data: { etape, activiteLe: new Date() } });
  rafraichir();
}

export async function recevoirProspectPublic(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const prenom = String(formData.get("prenom") ?? "").trim();
  const nom = String(formData.get("nom") ?? "").trim();
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const notes = String(formData.get("notes") ?? "").trim();
  if (!prenom || !nom) return { error: "Le nom et le prénom sont obligatoires." };
  if (!telephoneValide(telephone)) return { error: "Indiquez un téléphone international, par exemple +2250700000000." };
  const [prospectExistant, clientExistant] = await Promise.all([
    prisma.prospect.findFirst({ where: { telephone, converti: false } }),
    prisma.client.findFirst({ where: { telephone } }),
  ]);
  if (prospectExistant || clientExistant) return { error: "Ce numéro est déjà enregistré. L'agence vous recontactera." };
  if (email) {
    const doublon = await prisma.prospect.findFirst({ where: { email, converti: false } });
    if (doublon) return { error: "Cet e-mail est déjà enregistré." };
  }
  const responsable = await prisma.user.findFirst({
    where: { actif: true, ...filtreParRoles(["RESPONSABLE_COMMERCIALE", "CEO"]) },
    orderBy: { role: "desc" },
  });
  if (!responsable) return { error: "Le formulaire est momentanément indisponible." };
  await prisma.prospect.create({
    data: {
      prenom,
      nom,
      telephone,
      email: email || null,
      source: "FORMULAIRE",
      notes: notes || null,
      etape: "CONTACT",
      activiteLe: new Date(),
      creeParId: responsable.id,
    },
  });
  await prisma.notificationInterne.create({
    data: {
      userId: responsable.id,
      titre: "Nouveau prospect",
      message: `${prenom} ${nom} a écrit via le formulaire public.`,
      lien: "/prospects",
    },
  });
  return null;
}

export async function signerContrat(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const dossierId = String(formData.get("dossierId") ?? "");
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: {
      id: true,
      reference: true,
      contratSigneLe: true,
      etapes: { select: { jalon: true, roles: true, responsableId: true, deleguesIds: true } },
    },
  });
  if (!dossier || dossier.contratSigneLe) return;
  const autorise = peutSigner(user) || peutAgirPartieProcedure(user, dossier.etapes, (etape) => etape.jalon === "CONTRAT");
  if (!autorise) return { error: "Seuls les rôles de l'étape contrat (ou la direction) peuvent signer." };
  await prisma.dossier.update({ where: { id: dossier.id }, data: { contratSigneLe: new Date(), contratSigneParId: user.id } });
  await prisma.audit.create({
    data: { userId: user.id, action: "SIGNATURE", entite: "Dossier", entiteId: dossier.id, detail: dossier.reference },
  });
  rafraichir();
}

export async function signalerManquante(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (user.role === "PARTENAIRE" || user.role === "COMPTABLE" || user.role === "MOYENS_GENERAUX") return;
  const piece = await prisma.pieceDossier.findUnique({ where: { id: String(formData.get("pieceId") ?? "") } });
  if (!piece || piece.recue) return;
  await prisma.pieceDossier.update({ where: { id: piece.id }, data: { manquante: true, categorie: categorieDocument(piece.libelle) } });
  await prisma.dossier.update({ where: { id: piece.dossierId }, data: { attentePieces: true } });
  await prisma.audit.create({
    data: { userId: user.id, action: "PIECE_MANQUANTE", entite: "Dossier", entiteId: piece.dossierId, detail: piece.libelle },
  });
  await envoyerPiecesManquantes({ dossierId: piece.dossierId, actor: user, baseUrl: await urlDuSite() });
  rafraichir();
}

export async function creerClient(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutCreerClient(user)) return { error: "Vous ne pouvez pas créer de client." };
  const prenom = String(formData.get("prenom") ?? "").trim();
  const nom = String(formData.get("nom") ?? "").trim();
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const procedureId = String(formData.get("procedureId") ?? "");
  if (!prenom || !nom) return { error: "Le nom et le prénom sont obligatoires." };
  if (!telephoneValide(telephone)) return { error: "Le téléphone doit être au format international, par exemple +2250700000000." };
  if ((await regleActive("emailClient")) && !emailValide(email)) return { error: "L'e-mail du client est obligatoire : le suivi de procédure part par e-mail." };
  const existant = await prisma.client.findFirst({ where: { telephone } });
  if (existant) {
    return {
      error: existant.archiveLe
        ? `Ce téléphone appartient à ${existant.prenom} ${existant.nom}, dont la fiche est archivée.`
        : `Ce téléphone appartient déjà à ${existant.prenom} ${existant.nom}. Ouvrez sa fiche pour lui créer un dossier.`,
    };
  }
  const procedure = procedureId ? await prisma.procedure.findUnique({ where: { id: procedureId }, select: { destination: true } }) : null;

  const client = await avecNumeroClient((numero) => prisma.client.create({
    data: {
      numero,
      prenom,
      nom,
      telephone,
      email: email || null,
      paysVise: String(formData.get("paysVise") ?? "").trim() || procedure?.destination || null,
      partenaireId: String(formData.get("partenaireId") ?? "") || null,
      responsableId: aLeRole(user, "COMMERCIAL") ? user.id : null,
      garantNom: String(formData.get("garantNom") ?? "").trim() || null,
      garantTelephone: normaliserTelephone(String(formData.get("garantTelephone") ?? "")) || null,
      ...champsAcces(formData),
    },
  }));
  await enregistrerAnnexesClient(client.id, formData);
  await prisma.audit.create({ data: { userId: user.id, action: "CLIENT", entite: "Client", entiteId: client.id, detail: telephone } });
  if (!procedureId) redirect(`/clients/${client.id}`);
  const cree = await creerDossier({ clientId: client.id, procedureId, actor: user });
  if (!cree.ok) return { error: `Client créé, mais le dossier n'a pas pu s'ouvrir : ${cree.error}` };
  redirect(`/dossiers/${cree.dossierId}`);
}

export async function modifierClient(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (user.role === "PARTENAIRE") return { error: "Action réservée aux collaborateurs." };
  const id = String(formData.get("clientId") ?? "");
  const prenom = String(formData.get("prenom") ?? "").trim();
  const nom = String(formData.get("nom") ?? "").trim();
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!prenom || !nom) return { error: "Le nom et le prénom sont obligatoires." };
  if (!telephoneValide(telephone)) return { error: "Téléphone international invalide." };
  if ((await regleActive("emailClient")) && !emailValide(email)) return { error: "L'e-mail du client est obligatoire : le suivi de procédure part par e-mail." };
  const doublon = await prisma.client.findFirst({ where: { telephone, NOT: { id } } });
  if (doublon) return { error: "Ce téléphone appartient déjà à un autre client." };
  const avant = await prisma.client.findUnique({ where: { id }, select: { prenom: true, nom: true } });
  if (!avant) return { error: "Client introuvable." };
  const identite = `${prenom} ${nom}`.trim();
  await prisma.$transaction([
    prisma.client.update({
      where: { id },
      data: {
        prenom,
        nom,
        telephone,
        email: email || null,
        paysVise: String(formData.get("paysVise") ?? "").trim() || null,
        partenaireId: String(formData.get("partenaireId") ?? "") || null,
        garantNom: String(formData.get("garantNom") ?? "").trim() || null,
        garantTelephone: normaliserTelephone(String(formData.get("garantTelephone") ?? "")) || null,
        ...champsAcces(formData),
      },
    }),
    ...(avant.prenom !== prenom || avant.nom !== nom
      ? [
          prisma.facture.updateMany({ where: { dossier: { clientId: id } }, data: { clientNom: identite } }),
          prisma.devis.updateMany({ where: { dossier: { clientId: id } }, data: { clientNom: identite } }),
          prisma.audit.create({
            data: { userId: user.id, action: "CLIENT_MODIFIE", entite: "Client", entiteId: id, detail: `${avant.prenom} ${avant.nom} → ${identite}` },
          }),
        ]
      : []),
  ]);
  await enregistrerAnnexesClient(id, formData);
  rafraichir();
  return null;
}

export async function attribuerClient(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) throw new Error("Ce profil consulte seulement. Les modifications et les suppressions sont fermées.");
  if (!peutAttribuerClient(user)) return;
  const id = String(formData.get("clientId") ?? "");
  const responsableId = String(formData.get("responsableId") ?? "") || null;
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, archiveLe: true } });
  if (!client || client.archiveLe) return;
  if (responsableId) {
    const responsable = await prisma.user.findUnique({ where: { id: responsableId }, select: { id: true, prenom: true, nom: true, role: true, actif: true } });
    if (!responsable?.actif || (responsable.role !== "COMMERCIAL" && responsable.role !== "RESPONSABLE_COMMERCIALE")) return;
    await prisma.client.update({ where: { id }, data: { responsableId } });
    await prisma.audit.create({
      data: { userId: user.id, action: "CLIENT_ATTRIBUE", entite: "Client", entiteId: id, detail: `${client.prenom} ${client.nom} → ${responsable.prenom} ${responsable.nom}` },
    });
  } else {
    await prisma.client.update({ where: { id }, data: { responsableId: null } });
    await prisma.audit.create({
      data: { userId: user.id, action: "CLIENT_ATTRIBUE", entite: "Client", entiteId: id, detail: `${client.prenom} ${client.nom} sans responsable` },
    });
  }
  rafraichir();
}

export async function archiverClient(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) throw new Error("Ce profil consulte seulement. Les modifications et les suppressions sont fermées.");
  if (!peutArchiverClient(user)) return;
  const id = String(formData.get("clientId") ?? "");
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, archiveLe: true } });
  if (!client || client.archiveLe) return;
  await prisma.client.update({ where: { id }, data: { archiveLe: new Date(), archiveParId: user.id } });
  await prisma.audit.create({
    data: { userId: user.id, action: "CLIENT_ARCHIVE", entite: "Client", entiteId: id, detail: `${client.prenom} ${client.nom}` },
  });
  rafraichir();
  redirect("/clients");
}

function lireGarants(formData: FormData) {
  return [1, 2, 3]
    .map((index) => ({
      ordre: index,
      nom: String(formData.get(index === 1 ? "garantNom" : `garantNom${index}`) ?? "").trim(),
      telephone: normaliserTelephone(String(formData.get(index === 1 ? "garantTelephone" : `garantTelephone${index}`) ?? "")) || null,
    }))
    .filter((garant) => garant.nom);
}

function lireAccesExternes(formData: FormData) {
  return [1, 2, 3]
    .map((index) => ({
      ordre: index,
      libelle: String(formData.get(`accesLibelle${index}`) ?? "").trim(),
      identifiant: String(formData.get(`accesIdentifiant${index}`) ?? "").trim(),
      secret: String(formData.get(`accesSecret${index}`) ?? "").trim(),
    }))
    .filter((acces) => acces.libelle && acces.identifiant);
}

function champsAcces(formData: FormData) {
  return {
    accesCf: String(formData.get("accesCf") ?? "").trim() || null,
    motDePasseCf: String(formData.get("motDePasseCf") ?? "").trim() || null,
  };
}

async function enregistrerAnnexesClient(clientId: string, formData: FormData) {
  const garants = lireGarants(formData);
  const acces = lireAccesExternes(formData);
  await prisma.garant.deleteMany({ where: { clientId } });
  await prisma.accesExterne.deleteMany({ where: { clientId } });
  if (garants.length) await prisma.garant.createMany({ data: garants.map((garant) => ({ clientId, ...garant })) });
  if (acces.length) await prisma.accesExterne.createMany({ data: acces.map((ligne) => ({ clientId, ...ligne })) });
}

export async function supprimerClient(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutSupprimerClient(user)) return { error: "La suppression d'un client est réservée à la direction, à l'administrateur et à la responsable commerciale." };
  const id = String(formData.get("clientId") ?? "");
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, archiveLe: true } });
  if (!client) return { error: "Client introuvable." };
  if (client.archiveLe) return { error: "Ce client est déjà archivé." };
  await prisma.client.update({ where: { id }, data: { archiveLe: new Date(), archiveParId: user.id } });
  await prisma.audit.create({
    data: { userId: user.id, action: "CLIENT_ARCHIVE", entite: "Client", entiteId: id, detail: `${client.prenom} ${client.nom} (archivé, dossiers et paiements conservés)` },
  });
  rafraichir();
  redirect("/clients?archives=1");
}

export async function supprimerDossier(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutSupprimerDossier(user)) return { error: "Seuls la direction, l'administrateur et la responsable commerciale peuvent archiver un dossier." };
  const id = String(formData.get("dossierId") ?? "");
  const dossier = await prisma.dossier.findUnique({ where: { id }, select: { id: true, reference: true, archiveLe: true, client: { select: { prenom: true, nom: true } } } });
  if (!dossier) return { error: "Dossier introuvable." };
  if (dossier.archiveLe) return { error: "Ce dossier est déjà archivé." };
  await prisma.dossier.update({ where: { id }, data: { archiveLe: new Date(), archiveParId: user.id } });
  await prisma.audit.create({
    data: { userId: user.id, action: "CLIENT_ARCHIVE", entite: "Dossier", entiteId: id, detail: `${dossier.reference} ${dossier.client.prenom} ${dossier.client.nom} (archivé, paiements conservés)` },
  });
  rafraichir();
  redirect("/dossiers");
}

export async function restaurerDossier(formData: FormData) {
  const user = await requireUser();
  if (!peutRestaurer(user)) return { error: "Seul le directeur ou l'administrateur système restaure un dossier." };
  const id = String(formData.get("dossierId") ?? "");
  const dossier = await prisma.dossier.findUnique({ where: { id }, select: { id: true, reference: true, archiveLe: true } });
  if (!dossier?.archiveLe) return { error: "Ce dossier n'est pas archivé." };
  await prisma.dossier.update({ where: { id }, data: { archiveLe: null, archiveParId: null } });
  await prisma.audit.create({
    data: { userId: user.id, action: "CLIENT_RESTAURE", entite: "Dossier", entiteId: id, detail: dossier.reference },
  });
  rafraichir();
  redirect(`/dossiers/${id}`);
}

export async function supprimerProspect(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) throw new Error("Ce profil consulte seulement. Les modifications et les suppressions sont fermées.");
  if (!peutSupprimerProspect(user)) throw new Error("Vous ne pouvez pas supprimer ce prospect.");
  const id = String(formData.get("prospectId") ?? "");
  const prospect = await prisma.prospect.findUnique({ where: { id } });
  if (!prospect || prospect.converti) return;
  const commercialSeul = aLeRole(user, "COMMERCIAL") && !aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
  if (commercialSeul && prospect.creeParId !== user.id) throw new Error("Vous ne supprimez que vos propres prospects.");
  await prisma.prospect.delete({ where: { id } });
  await prisma.audit.create({
    data: { userId: user.id, action: "CLIENT_SUPPRIME", entite: "Prospect", entiteId: id, detail: `${prospect.prenom} ${prospect.nom}` },
  });
  rafraichir();
  redirect("/prospects");
}

export async function restaurerClient(formData: FormData) {
  const user = await requireUser();
  if (!peutRestaurer(user) && !peutArchiverClient(user)) return { error: "Vous ne pouvez pas restaurer cette fiche." };
  if (estLectureSeule(user) && !peutRestaurer(user)) return { error: "Ce profil consulte seulement." };
  const id = String(formData.get("clientId") ?? "");
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, archiveLe: true } });
  if (!client?.archiveLe) return;
  await prisma.client.update({ where: { id }, data: { archiveLe: null, archiveParId: null } });
  await prisma.audit.create({
    data: { userId: user.id, action: "CLIENT_RESTAURE", entite: "Client", entiteId: id, detail: `${client.prenom} ${client.nom}` },
  });
  rafraichir();
}

export async function ouvrirDossier(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutCreerClient(user)) return { error: "Vous ne pouvez pas ouvrir de dossier." };
  const clientId = String(formData.get("clientId") ?? "");
  const procedureId = String(formData.get("procedureId") ?? "");
  const commentaire = String(formData.get("commentaire") ?? "").trim().slice(0, 4000);
  const cree = await creerDossier({ clientId, procedureId, actor: user, commentaire });
  if (!cree.ok) return { error: cree.error, manques: cree.manques };
  const procedure = await prisma.procedure.findUnique({ where: { id: procedureId }, select: { destination: true } });
  if (procedure) await prisma.client.updateMany({ where: { id: clientId, paysVise: null }, data: { paysVise: procedure.destination } });
  redirect(`/dossiers/${cree.dossierId}`);
}

export async function modifierProspect(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!(await aLeDroit(user, "prospects"))) return { error: "Modification non autorisée." };
  const relance = String(formData.get("relanceLe") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  await prisma.prospect.update({
    where: { id: String(formData.get("prospectId") ?? "") },
    data: {
      email: email || null,
      notes: String(formData.get("notes") ?? "").trim() || null,
      relanceLe: relance ? new Date(`${relance}T12:00:00.000Z`) : null,
    },
  });
  rafraichir();
  return null;
}

export async function etablirDevisProspect(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutDevisProspect(user)) return { error: "La responsable commerciale, l'administrateur ou le directeur établit le devis." };
  const montant = entier(formData.get("devisMontant"));
  if (montant == null || montant <= 0) return { error: "Indiquez le montant du devis." };
  const prospect = await prisma.prospect.findUnique({ where: { id: String(formData.get("prospectId") ?? "") }, select: { id: true, converti: true } });
  if (!prospect || prospect.converti) return { error: "Ce prospect n'est plus modifiable." };
  await prisma.prospect.update({
    where: { id: prospect.id },
    data: { devisMontant: montant, devisLe: new Date(), devisParId: user.id },
  });
  rafraichir();
  return null;
}

export async function encaisserAcompteProspect(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutAcompteProspect(user)) return { error: "La comptable, l'administrateur ou le directeur enregistre l'acompte." };
  const montant = entier(formData.get("acompteMontant"));
  const mode = String(formData.get("mode") ?? "") as ModePaiement;
  if (montant == null || montant <= 0) return { error: "Indiquez le montant encaissé." };
  if (!MODES.some((item) => item.value === mode)) return { error: "Choisissez le moyen de paiement." };
  const prospect = await prisma.prospect.findUnique({ where: { id: String(formData.get("prospectId") ?? "") }, select: { id: true, converti: true, devisLe: true } });
  if (!prospect || prospect.converti) return { error: "Ce prospect n'est plus modifiable." };
  if (!prospect.devisLe) return { error: "Le devis doit être établi avant l'acompte." };
  await prisma.prospect.update({
    where: { id: prospect.id },
    data: { acompteMontant: montant, acompteMode: mode, acompteLe: new Date(), acompteParId: user.id },
  });
  rafraichir();
  return null;
}

export async function changerMotDePasse(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const actuel = String(formData.get("actuel") ?? "");
  const nouveau = String(formData.get("nouveau") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");
  const compte = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await bcrypt.compare(actuel, compte.motDePasseHash))) return { error: "Le mot de passe actuel est incorrect." };
  if (nouveau.length < 8) return { error: "Le nouveau mot de passe contient au moins 8 caractères." };
  if (nouveau !== confirmation) return { error: "La confirmation ne correspond pas." };
  await prisma.user.update({ where: { id: user.id }, data: { motDePasseHash: await bcrypt.hash(nouveau, 10) } });
  return null;
}

export async function reinitialiserMotDePasse(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutGererEquipe(user)) return { error: "Réservé à la direction." };
  const motDePasse = String(formData.get("motDePasse") ?? "");
  if (motDePasse.length < 8) return { error: "Le mot de passe contient au moins 8 caractères." };
  await prisma.user.update({
    where: { id: String(formData.get("userId") ?? "") },
    data: { motDePasseHash: await bcrypt.hash(motDePasse, 10) },
  });
  return null;
}

export async function marquerNotificationsLues() {
  const user = await requireUser();
  await prisma.notificationInterne.updateMany({ where: { userId: user.id, lue: false }, data: { lue: true } });
  rafraichir();
}

export async function convertirProspect(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!(await aLeDroit(user, "prospects"))) return { error: "Conversion non autorisée." };
  const prospectId = String(formData.get("prospectId") ?? "");
  const procedureId = String(formData.get("procedureId") ?? "");
  const prospect = await prisma.prospect.findUnique({ where: { id: prospectId } });
  if (!prospect || prospect.converti) return { error: "Ce prospect est déjà converti." };
  if (!procedureId) return { error: "Choisissez une procédure." };
  if (!prospect.devisLe) return { error: "La responsable commerciale doit d'abord établir le devis." };
  const commercialSeul = aLeRole(user, "COMMERCIAL") && !aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE");
  if ((commercialSeul || !prospect.acompteLe) && formData.get("conditions") !== "oui") {
    return { error: "Cochez la case confirmant que les 80 000 F sont encaissés (et les pièces / lettre d'engagement reçues) avant de convertir." };
  }

  const procedure = await prisma.procedure.findUnique({ where: { id: procedureId }, select: { destination: true } });
  let client = await prisma.client.findFirst({ where: { telephone: prospect.telephone } });
  if (client?.archiveLe) return { error: "Ce téléphone correspond à un client archivé. Restaurez sa fiche avant de le convertir." };
  if (!client) {
    client = await avecNumeroClient((numero) => prisma.client.create({
      data: {
        numero,
        prenom: prospect.prenom,
        nom: prospect.nom,
        telephone: prospect.telephone,
        email: prospect.email,
        partenaireId: prospect.partenaireId,
        paysVise: procedure?.destination ?? null,
        responsableId: aLeRole(user, "COMMERCIAL") ? user.id : null,
      },
    }));
  } else if (!client.paysVise && procedure) {
    client = await prisma.client.update({ where: { id: client.id }, data: { paysVise: procedure.destination } });
  }
  if (!client.convertiLe || (aLeRole(user, "COMMERCIAL") && !client.responsableId)) {
    client = await prisma.client.update({
      where: { id: client.id },
      data: {
        ...(!client.convertiLe ? { convertiLe: new Date(), convertiParId: user.id } : {}),
        ...(aLeRole(user, "COMMERCIAL") && !client.responsableId ? { responsableId: user.id } : {}),
      },
    });
  }

  const recent = await prisma.dossier.findFirst({
    where: {
      clientId: client.id,
      procedureId,
      archiveLe: null,
      ouvertLe: { gte: new Date(Date.now() - 20 * 60 * 1000) },
      paiements: { none: { type: "ACOMPTE_DOSSIER" } },
    },
    orderBy: { ouvertLe: "desc" },
    select: { id: true },
  });
  const cree = recent ? { ok: true as const, dossierId: recent.id } : await creerDossier({ clientId: client.id, procedureId, actor: user });
  if (!cree.ok) return { error: cree.error, manques: cree.manques };
  const dejaEncaisse = await prisma.paiement.findFirst({ where: { dossierId: cree.dossierId, type: "ACOMPTE_DOSSIER" }, select: { id: true } });
  if (!dejaEncaisse && prospect.acompteMontant && prospect.acompteMode && prospect.acompteLe) {
    const reglement = await enregistrerPaiement({
      dossierId: cree.dossierId!,
      type: "ACOMPTE_DOSSIER",
      montant: prospect.acompteMontant,
      mode: prospect.acompteMode,
      dateEncaissement: prospect.acompteLe,
      actor: { ...user, id: prospect.acompteParId || user.id },
    });
    if (!reglement.ok) return { error: `Le dossier est ouvert, mais l'acompte n'est pas en caisse. ${reglement.error}` };
  }

  await prisma.prospect.update({
    where: { id: prospect.id },
    data: { converti: true, clientId: client.id, etape: "CLIENT", activiteLe: new Date() },
  });
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "CONVERSION",
      entite: "Dossier",
      entiteId: cree.dossierId!,
      detail: prospect.telephone,
    },
  });
  redirect(`/dossiers/${cree.dossierId}`);
}

export async function basculerTache(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const refus = await interdirePartenaire(user);
  if (refus) return;
  const tache = await prisma.tacheDossier.findUnique({
    where: { id: String(formData.get("tacheId") ?? "") },
    include: {
      etape: {
        include: {
          dossier: { select: { procedure: { select: { code: true } } } },
        },
      },
    },
  });
  if (!tache || tache.etape.statut !== "EN_COURS") return;
  const etapeAcces = await chargerEtapePourAcces(tache.etape.id);
  if (!etapeAcces || !peutManipulerTache(user, etapeAcces, tache)) return { error: "Seules les personnes attribuées à cette tâche peuvent la cocher." };
  const direction = aLeRole(user, "CEO", "ADMINISTRATEUR");
  const explicitementAttribuee = (tache.assigneIds ?? "").split(",").map((id) => id.trim()).includes(user.id);
  const [limiterEcole, limiterAssistante, limiterCommercial, prevenir] = await Promise.all([
    regleActive("informaticienEcole"),
    regleActive("assistanteEtape3"),
    regleActive("commercialSansChoix"),
    regleActive("notifierTache"),
  ]);
  // Une attribution individuelle prime sur les blocages par mot-clé : la personne désignée peut traiter sa tâche.
  if (!explicitementAttribuee) {
    if (limiterEcole && !direction && aLeRole(user, "INFORMATICIEN_ECOLE") && /formation|soumettre/i.test(tache.libelle)) {
      return { error: "Cette tâche n'est pas attribuée à votre profil." };
    }
    if (
      limiterAssistante &&
      !direction &&
      aLeRole(user, "ASSISTANTE_ADMINISTRATIVE") &&
      tache.etape.dossier.procedure.code === "FRANCE_PUBLIC" &&
      tache.etape.titre !== "Analyse et proposition"
    ) {
      return { error: "Cette tâche n'est pas dans votre étape." };
    }
    if (limiterCommercial && !direction && aLeRole(user, "COMMERCIAL") && !aLeRole(user, "RESPONSABLE_COMMERCIALE") && /traduction|choix d'école|choix ecole/i.test(tache.libelle)) {
      return { error: "Cette tâche n'est pas attribuée à votre profil." };
    }
    if (!direction && aLeRole(user, "COMMUNITY_MANAGER") && /signature|contrat/i.test(tache.libelle) && /vidéo|video/i.test(tache.etape.titre)) {
      return { error: "Cette tâche n'est pas attribuée à votre profil." };
    }
    if (aLeRole(user, "ADMINISTRATEUR") && !aLeRole(user, "CEO") && /vidéo|video/i.test(tache.libelle) && /vidéo|video/i.test(tache.etape.titre)) {
      return { error: "Cette tâche n'est pas attribuée à votre profil." };
    }
  }
  if (!tache.faite && (await bloqueParAcompte(tache.libelle, tache.etape))) {
    throw new Error(messagePaiementBloquant(tache.libelle));
  }
  const faite = !tache.faite;
  await prisma.tacheDossier.update({
    where: { id: tache.id },
    data: { faite, faiteLe: faite ? new Date() : null, faiteParId: faite ? user.id : null },
  });
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: faite ? "TACHE_FAITE" : "TACHE_REPRISE",
      entite: "Dossier",
      entiteId: tache.etape.dossierId,
      detail: tache.libelle,
    },
  });
  if (faite && prevenir) {
    const roles = rolesDeLEtape(etapeAcces).split(",").filter(Boolean) as Role[];
    const collegues = roles.length
      ? await prisma.user.findMany({
          where: { actif: true, id: { not: user.id }, ...filtreParRoles(roles) },
          select: { id: true },
        })
      : [];
    if (collegues.length) {
      await prisma.notificationInterne.createMany({
        data: collegues.map((collegue) => ({
          userId: collegue.id,
          titre: "Tâche terminée",
          message: `${user.prenom} ${user.nom} a terminé « ${tache.libelle} ».`,
          lien: `/dossiers/${tache.etape.dossierId}`,
        })),
      });
    }
  }
  rafraichir();
}

async function pilotageAutorise(user: { id: string }, dossierId: string) {
  const dossier = await prisma.dossier.findUnique({
    where: { id: dossierId },
    select: { procedure: { select: { pilotageIds: true } } },
  });
  return Boolean(dossier && peutPiloter(user, dossier.procedure.pilotageIds));
}

export async function attribuerTache(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const tache = await prisma.tacheDossier.findUnique({
    where: { id: String(formData.get("tacheId") ?? "") },
    include: { etape: { include: { etapeModele: { select: { roles: true, rolesCloture: true } } } } },
  });
  if (!tache || tache.etape.statut !== "EN_COURS") return { error: "Cette étape n'est pas en cours." };
  if (!(await pilotageAutorise(user, tache.etape.dossierId))) return { error: "Le pilotage de cette procédure ne vous est pas ouvert." };
  const ids = [...new Set(formData.getAll("assigneId").map((valeur) => String(valeur).trim()).filter(Boolean))];
  const etapeAcces = await chargerEtapePourAcces(tache.etape.id);
  const roles = rolesDeLEtape(etapeAcces ?? tache.etape);
  const personnes = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids }, actif: true }, select: { id: true, role: true, autresRoles: true } })
    : [];
  const valides = personnes.filter((personne) => personne.id === tache.etape.responsableId || (tache.etape.deleguesIds ?? "").split(",").includes(personne.id) || chargeEtape(personne, roles));
  if (valides.length !== ids.length) return { error: "Choisissez uniquement des personnes autorisées sur cette étape." };
  await prisma.tacheDossier.update({
    where: { id: tache.id },
    data: { assigneIds: ids.length ? ids.join(",") : null },
  });
  rafraichir();
}

export async function definirClotureEtape(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const etapeId = String(formData.get("etapeId") ?? "");
  const etape = await prisma.dossierEtape.findUnique({ where: { id: etapeId }, select: { id: true, statut: true, dossierId: true } });
  if (!etape || etape.statut !== "EN_COURS") return { error: "Cette étape n'est pas en cours." };
  if (!(await pilotageAutorise(user, etape.dossierId))) return { error: "Le pilotage de cette procédure ne vous est pas ouvert." };
  const ids = [...new Set(formData.getAll("clotureId").map((valeur) => String(valeur).trim()).filter(Boolean))];
  const etapeAcces = await chargerEtapePourAcces(etape.id);
  const roles = `${rolesDeLEtape(etapeAcces ?? { roles: "" })},${rolesClotureDeLEtape(etapeAcces ?? { roles: "" })}`;
  const personnes = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids }, actif: true }, select: { id: true, role: true, autresRoles: true } })
    : [];
  if (personnes.some((personne) => !chargeEtape(personne, roles))) return { error: "La clôture se limite aux intervenants et aux rôles de cette étape." };
  await prisma.dossierEtape.update({
    where: { id: etape.id },
    data: { clotureIds: ids.length ? ids.join(",") : null },
  });
  rafraichir();
}

export async function revenirEtape(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const etape = await prisma.dossierEtape.findUnique({
    where: { id: String(formData.get("etapeId") ?? "") },
    include: { dossier: { include: { etapes: { orderBy: { rang: "asc" } } } } },
  });
  if (!etape || etape.statut !== "EN_COURS") return { error: "Cette étape n'est pas ouverte." };
  if (!(await regleActive("retourEtape"))) return { error: "Le retour d'étape est désactivé." };
  if (!peutRouvrir(user)) return { error: "La réouverture est réservée à la direction, à l'administrateur, à la responsable commerciale et au responsable production." };
  const precedente = [...etape.dossier.etapes].reverse().find((item) => item.rang < etape.rang && item.statut === "CLOTUREE");
  if (!precedente) return;
  await prisma.$transaction([
    prisma.dossierEtape.update({
      where: { id: etape.id },
      data: {
        statut: "A_VENIR",
        debutLe: null,
        limiteLe: null,
        responsableId: null,
        deleguesIds: null,
        delegation: false,
        clotureLe: null,
      },
    }),
    prisma.dossierEtape.update({
      where: { id: precedente.id },
      data: { statut: "EN_COURS", clotureLe: null, debutLe: new Date() },
    }),
    prisma.audit.create({
      data: {
        userId: user.id,
        action: "RETOUR_ETAPE",
        entite: "Dossier",
        entiteId: etape.dossierId,
        detail: `${etape.titre} → ${precedente.titre}`,
      },
    }),
  ]);
  rafraichir();
}

export async function ajouterDocuments(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const refus = await interdirePartenaire(user);
  if (refus) return { error: refus };
  const etape = await chargerEtapePourAcces(String(formData.get("etapeId") ?? ""));
  if (!etape || (etape.statut !== "EN_COURS" && etape.statut !== "CLOTUREE")) return { error: "Cette étape n'accepte pas de document pour le moment." };
  if (!(await regleActive("documentsMultiples"))) return { error: "L'ajout de plusieurs documents est désactivé dans les règles de gestion." };
  if (!peutPiece(user, etape)) return { error: "Vous ne déposez pas de documents sur cette étape." };
  const fichiers = formData.getAll("fichiers").filter((fichier): fichier is File => fichier instanceof File && fichier.size > 0);
  if (fichiers.length === 0) return { error: "Choisissez au moins un fichier." };
  const nature = String(formData.get("nature") ?? "").trim() || "Autre";
  const precision = String(formData.get("precision") ?? "").trim();
  const natures = [...CATEGORIES_DOCUMENT, "Autre"];
  const categorie = natures.includes(nature) ? nature : "Autre";
  if (fichiers.some((fichier) => fichier.size > 10 * 1024 * 1024)) return { error: "Chaque fichier doit faire moins de 10 Mo." };
  const dernier = await prisma.pieceDossier.aggregate({ where: { dossierEtapeId: etape.id }, _max: { ordre: true } });
  let ordre = dernier._max.ordre ?? 0;
  const dossier = path.join(process.cwd(), "storage", "pieces");
  await mkdir(dossier, { recursive: true });
  for (const fichier of fichiers) {
    ordre += 1;
    const base = fichier.name.replace(/\.[^.]+$/, "") || fichier.name;
    const piece = await prisma.pieceDossier.create({
      data: {
        dossierId: etape.dossierId,
        dossierEtapeId: etape.id,
        ordre,
        libelle: categorie === "Autre" && precision && fichiers.length === 1 ? precision : base,
        categorie,
        obligatoire: false,
        recue: true,
        recueLe: new Date(),
        recueParId: user.id,
        fichierNom: fichier.name,
      },
    });
    const nom = `${piece.id}-${Date.now()}-${fichier.name.replace(/[^\w.\-]+/g, "_")}`;
    await writeFile(path.join(dossier, nom), Buffer.from(await fichier.arrayBuffer()));
    await prisma.pieceDossier.update({ where: { id: piece.id }, data: { fichierChemin: nom } });
  }
  // DOS-4 : notifier les personnes en charge de l'étape lors d'un ajout de document
  const destinataires = [...new Set([etape.responsableId, ...(etape.deleguesIds?.split(",") ?? [])].filter((id): id is string => Boolean(id && id !== user.id)))];
  if (destinataires.length > 0) {
    await prisma.notificationInterne.createMany({
      data: destinataires.map((userId) => ({
        userId,
        titre: "Nouveau document ajouté",
        message: `${fichiers.length} document(s) ajouté(s) sur l'étape « ${etape.titre} ».`,
        lien: `/dossiers/${etape.dossierId}`,
      })),
    });
  }
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "PIECE_RECUE",
      entite: "Dossier",
      entiteId: etape.dossierId,
      detail: `${fichiers.length} document(s) ajouté(s)`,
    },
  });
  rafraichir();
  return null;
}

export async function deposerPiece(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const refus = await interdirePartenaire(user);
  if (refus) return { error: refus };
  const piece = await prisma.pieceDossier.findUnique({
    where: { id: String(formData.get("pieceId") ?? "") },
    include: { etape: true },
  });
  if (!piece) return { error: "Pièce introuvable." };
  if (piece.etape) {
    const etapeAcces = await chargerEtapePourAcces(piece.etape.id);
    if (!etapeAcces || !peutPiece(user, etapeAcces)) return { error: "Vous ne déposez pas de documents sur cette étape." };
  }
  if (piece.etape && (await bloqueParAcompte(piece.libelle, piece.etape))) {
    return { error: messagePaiementBloquant(piece.libelle) };
  }
  const fichier = formData.get("fichier");
  let fichierNom: string | null = piece.fichierNom;
  let fichierChemin: string | null = piece.fichierChemin;

  if (fichier instanceof File && fichier.size > 0) {
    if (fichier.size > 10 * 1024 * 1024) return { error: "Le fichier dépasse 10 Mo." };
    const dossier = path.join(process.cwd(), "storage", "pieces");
    await mkdir(dossier, { recursive: true });
    if (piece.fichierChemin) {
      await prisma.pieceVersion.create({
        data: {
          pieceId: piece.id,
          version: piece.version,
          fichierNom: piece.fichierNom || piece.libelle,
          fichierChemin: piece.fichierChemin,
          deposeParId: piece.recueParId,
          deposeLe: piece.recueLe ?? new Date(),
        },
      });
    }
    const nom = `${piece.id}-${Date.now()}-${fichier.name.replace(/[^\w.\-]+/g, "_")}`;
    await writeFile(path.join(dossier, nom), Buffer.from(await fichier.arrayBuffer()));
    fichierNom = fichier.name;
    fichierChemin = nom;
  }

  await prisma.pieceDossier.update({
    where: { id: piece.id },
    data: {
      recue: true,
      recueLe: new Date(),
      recueParId: user.id,
      fichierNom,
      fichierChemin,
      manquante: false,
      categorie: piece.categorie === "Dossier" ? categorieDocument(piece.libelle) : piece.categorie,
      version: piece.fichierChemin && fichier instanceof File && fichier.size > 0 ? piece.version + 1 : piece.version,
    },
  });
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "PIECE_RECUE",
      entite: "Dossier",
      entiteId: piece.dossierId,
      detail: piece.libelle,
    },
  });
  const reste = await prisma.pieceDossier.count({ where: { dossierId: piece.dossierId, recue: false, fichierChemin: null } });
  if (reste === 0) await prisma.dossier.update({ where: { id: piece.dossierId }, data: { attentePieces: false } });
  rafraichir();
  return null;
}

export async function retirerPiece(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (user.role === "PARTENAIRE") return;
  const piece = await prisma.pieceDossier.findUnique({
    where: { id: String(formData.get("pieceId") ?? "") },
    include: { etape: true },
  });
  if (!piece) return;
  if (piece.etape) {
    const etapeAcces = await chargerEtapePourAcces(piece.etape.id);
    if (!etapeAcces || !peutPiece(user, etapeAcces)) return { error: "Vous ne retirez pas de documents sur cette étape." };
  }
  if (!piece.recue && piece.fichierChemin) {
    const chemin = await refuserDepotClient({ pieceId: piece.id, actor: user });
    if (chemin) await unlink(path.join(process.cwd(), "storage", "pieces", path.basename(chemin))).catch(() => undefined);
    rafraichir();
    return;
  }
  await prisma.pieceDossier.update({
    where: { id: piece.id },
    data: { recue: false, recueLe: null, recueParId: null },
  });
  rafraichir();
}

export async function cloturer(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const resultat = await cloturerEtape({
    etapeId: String(formData.get("etapeId") ?? ""),
    issueId: String(formData.get("issueId") ?? "") || undefined,
    observation: String(formData.get("observation") ?? "").trim(),
    actor: user,
    baseUrl: await urlDuSite(),
  });
  if (!resultat.ok) return { error: resultat.error, manques: resultat.manques };
  rafraichir();
  return null;
}

export async function renvoyerCodeSuivi(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const refus = await interdirePartenaire(user);
  if (refus) return { error: refus };
  const resultat = await envoyerCodeSuivi({
    dossierId: String(formData.get("dossierId") ?? ""),
    actor: user,
    baseUrl: await urlDuSite(),
  });
  if (!resultat.ok) return { error: resultat.error };
  rafraichir();
  return null;
}

export async function renommerPiece(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const pieceId = String(formData.get("pieceId") ?? "");
  const libelle = String(formData.get("libelle") ?? "").trim().slice(0, 180);
  if (libelle.length < 2) return { error: "Indiquez un nom valide (2 caractères minimum)." };
  const piece = await prisma.pieceDossier.findUnique({
    where: { id: pieceId },
    select: { id: true, dossierId: true, dossierEtapeId: true },
  });
  if (!piece) return { error: "Document introuvable." };
  if (piece.dossierEtapeId) {
    const etapeAcces = await chargerEtapePourAcces(piece.dossierEtapeId);
    if (!etapeAcces || !peutPiece(user, etapeAcces)) return { error: "Vous ne renommez pas de documents sur cette étape." };
  } else if (!aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE")) {
    return { error: "Renommage réservé à l'équipe en charge." };
  }
  await prisma.pieceDossier.update({ where: { id: piece.id }, data: { libelle } });
  rafraichir();
  return null;
}

export async function relancerResponsable(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement." };
  const etapeId = String(formData.get("etapeId") ?? "");
  const urgent = formData.get("urgent") === "on";
  const note = String(formData.get("message") ?? "").trim().slice(0, 240);
  const etapeAcces = await chargerEtapePourAcces(etapeId);
  if (!etapeAcces || etapeAcces.statut !== "EN_COURS") return { error: "Étape introuvable." };
  const etape = await prisma.dossierEtape.findUnique({
    where: { id: etapeId },
    include: { dossier: { select: { reference: true, id: true } } },
  });
  if (!etape) return { error: "Étape introuvable." };
  if (!(await pilotageAutorise(user, etape.dossier.id))) return { error: "Le pilotage de cette procédure ne vous est pas ouvert." };
  const roles = rolesDeLEtape(etapeAcces).split(",").filter(Boolean) as Role[];
  const ids = [...new Set([etape.responsableId, ...(etape.deleguesIds?.split(",") ?? [])].filter((id): id is string => Boolean(id)))];
  const cibles = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids }, actif: true } })
    : roles.length
      ? await prisma.user.findMany({ where: { actif: true, ...filtreParRoles(roles) } })
      : [];
  if (cibles.length === 0) return { error: "Aucun responsable trouvé pour cette étape." };

  const titre = urgent ? "Relance URGENTE" : "Relance dossier";
  const texte = `${etape.dossier.reference} · ${etape.titre}${note ? ` — ${note}` : ""}`;
  await prisma.notificationInterne.createMany({
    data: cibles.map((c) => ({
      userId: c.id,
      titre,
      message: texte,
      lien: `/dossiers/${etape.dossier.id}`,
    })),
  });
  if (urgent) {
    const smsIds: string[] = [];
    for (const cible of cibles) {
      const sms = await prisma.notificationSms.create({
        data: {
          telephone: cible.telephone,
          type: "COLLABORATEUR",
          dossierId: etape.dossier.id,
          texte: `EDUDESK URGENT: relance sur ${etape.dossier.reference} (${etape.titre}).`,
          segments: 1,
        },
      });
      smsIds.push(sms.id);
    }
    await flushSms(smsIds);
  }
  rafraichir();
  return null;
}

export async function reaffecter(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const etape = await prisma.dossierEtape.findUnique({
    where: { id: String(formData.get("etapeId") ?? "") },
    include: { etapeModele: { select: { roles: true, rolesCloture: true } } },
  });
  const ids = [...new Set(formData.getAll("userId").map((v) => String(v).trim()).filter(Boolean))];
  if (!etape || etape.statut !== "EN_COURS" || ids.length === 0) return { error: "Choisissez au moins une personne." };
  if (!(await pilotageAutorise(user, etape.dossierId))) return { error: "Le pilotage de cette procédure ne vous est pas ouvert." };
  const trouves = await prisma.user.findMany({ where: { id: { in: ids }, actif: true } });
  // Conserve l'ordre coché dans le formulaire : le premier reste le responsable principal.
  const parId = new Map(trouves.map((cible) => [cible.id, cible]));
  const cibles = ids.map((id) => parId.get(id)).filter((cible): cible is NonNullable<typeof cible> => Boolean(cible));
  if (cibles.length === 0) return { error: "Réaffectation impossible." };
  const delegation = cibles.some((cible) => !chargeEtape(cible, rolesDeLEtape(etape)));
  await prisma.dossierEtape.update({
    where: { id: etape.id },
    data: {
      responsableId: cibles[0].id,
      deleguesIds: cibles.map((c) => c.id).join(","),
      delegation,
    },
  });
  const smsIds: string[] = [];
  for (const cible of cibles) {
    await prisma.notificationInterne.create({
      data: {
        userId: cible.id,
        titre: delegation ? "Délégation" : "Mission",
        message: `Dossier réaffecté : ${etape.titre}`,
        lien: `/dossiers/${etape.dossierId}`,
      },
    });
    const sms = await prisma.notificationSms.create({
      data: {
        telephone: cible.telephone,
        type: "COLLABORATEUR",
        dossierId: etape.dossierId,
        texte: `EDUDESK: dossier reaffecte, etape "${etape.titre}".`,
        segments: 1,
      },
    });
    smsIds.push(sms.id);
  }
  await flushSms(smsIds);
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "REAFFECTATION",
      entite: "Dossier",
      entiteId: etape.dossierId,
      detail: cibles.map((c) => `${c.prenom} ${c.nom}`).join(", "),
    },
  });
  rafraichir();
  return null;
}

export async function encaisser(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutEncaisser(user) && !(await aLeDroit(user, "caisse"))) return { error: "Vous ne pouvez pas enregistrer un encaissement." };
  const montant = Number(String(formData.get("montant") ?? "").replace(/\s/g, ""));
  const jour = String(formData.get("date") ?? "");
  const resultat = await enregistrerPaiement({
    dossierId: String(formData.get("dossierId") ?? ""),
    type: String(formData.get("type") ?? "") as TypePaiement,
    montant,
    mode: String(formData.get("mode") ?? "") as ModePaiement,
    precision: String(formData.get("precision") ?? "").trim(),
    referenceExterne: String(formData.get("referenceExterne") ?? "").trim(),
    dateEncaissement: jour ? new Date(`${jour}T12:00:00.000Z`) : new Date(),
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  rafraichir();
  return null;
}

export async function rapprocher(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!voitCompta(user)) return;
  await prisma.paiement.update({
    where: { id: String(formData.get("paiementId") ?? "") },
    data: { statut: "RAPPROCHE" },
  });
  rafraichir();
}

export async function reorienter(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (user.role === "PARTENAIRE") return { error: "Action non autorisée." };
  const resultat = await reorienterDossier({
    dossierId: String(formData.get("dossierId") ?? ""),
    procedureId: String(formData.get("procedureId") ?? ""),
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  redirect(`/dossiers/${resultat.dossierId}`);
}

export async function modifierDelai(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutParametrer(user)) return { error: "Réservé à la direction et à l'administrateur." };
  const brut = String(formData.get("delaiHeures") ?? "").trim();
  const delaiHeures = brut === "" ? null : Number(brut);
  if (delaiHeures != null && (!Number.isInteger(delaiHeures) || delaiHeures < 0)) {
    return { error: "Le délai est un nombre d'heures, ou vide." };
  }
  const etape = await prisma.etapeModele.update({
    where: { id: String(formData.get("etapeId") ?? "") },
    data: { delaiHeures },
  });
  await prisma.procedure.update({ where: { id: etape.procedureId }, data: { version: { increment: 1 } } });
  rafraichir();
  return null;
}

export async function modifierLimite(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const valeur = String(formData.get("limite") ?? "");
  const etape = await prisma.dossierEtape.findUnique({ where: { id: String(formData.get("etapeId") ?? "") } });
  if (!etape || etape.statut !== "EN_COURS") return { error: "Étape introuvable." };
  if (!(await pilotageAutorise(user, etape.dossierId))) return { error: "Le pilotage de cette procédure ne vous est pas ouvert." };
  await prisma.dossierEtape.update({
    where: { id: etape.id },
    data: {
      limiteLe: valeur ? new Date(`${valeur}:00.000Z`) : null,
      alerteJ1: false,
      alerteRetard: false,
    },
  });
  await prisma.audit.create({
    data: { userId: user.id, action: "DELAI", entite: "Dossier", entiteId: etape.dossierId, detail: valeur || "sans délai" },
  });
  rafraichir();
  return null;
}

export async function ajouterEtape(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutParametrer(user)) return { error: "Réservé à la direction et à l'administrateur." };
  const procedureId = String(formData.get("procedureId") ?? "");
  const titre = String(formData.get("titre") ?? "").trim();
  const tache = String(formData.get("tache") ?? "").trim();
  const piece = String(formData.get("piece") ?? "").trim();
  const roles = formData.getAll("roles").map(String).filter((role) => ROLES.some((item) => item.value === role));
  const brutRang = Number(formData.get("rang") ?? "");
  const brutDelai = String(formData.get("delaiHeures") ?? "").trim();
  if (!titre || !tache || roles.length === 0) {
    return { error: "Titre, au moins un responsable et une tâche sont obligatoires." };
  }
  const delaiHeures = brutDelai === "" ? null : Number(brutDelai);
  if (delaiHeures != null && (!Number.isInteger(delaiHeures) || delaiHeures < 0)) {
    return { error: "Délai invalide." };
  }

  await prisma.$transaction(async (tx) => {
    const compte = await tx.etapeModele.count({ where: { procedureId } });
    const rang = Number.isInteger(brutRang) && brutRang >= 1 && brutRang <= compte + 1 ? brutRang : compte + 1;
    await tx.etapeModele.updateMany({
      where: { procedureId, rang: { gte: rang } },
      data: { rang: { increment: 1 } },
    });
    await tx.etapeModele.create({
      data: {
        procedureId,
        rang,
        titre,
        delaiHeures,
        roles: roles.join(","),
        taches: { create: [{ ordre: 1, libelle: tache, obligatoire: true }] },
        pieces: piece ? { create: [{ ordre: 1, libelle: piece, obligatoire: true }] } : undefined,
      },
    });
    await tx.procedure.update({
      where: { id: procedureId },
      data: { version: { increment: 1 } },
    });
  });
  rafraichir();
  return null;
}

export async function ajouterElementModele(formData: FormData) {
  const user = await requireUser();
  if (!peutParametrer(user)) return;
  const etapeId = String(formData.get("etapeId") ?? "");
  const sorte = String(formData.get("sorte") ?? "");
  const libelle = String(formData.get("libelle") ?? "").trim();
  if (!libelle) return;
  const etape = await prisma.etapeModele.findUnique({ where: { id: etapeId } });
  if (!etape) return;
  if (sorte === "tache") {
    const ordre = (await prisma.tacheModele.count({ where: { etapeModeleId: etapeId } })) + 1;
    await prisma.tacheModele.create({ data: { etapeModeleId: etapeId, ordre, libelle, obligatoire: true } });
  } else {
    const ordre = (await prisma.pieceModele.count({ where: { etapeModeleId: etapeId } })) + 1;
    await prisma.pieceModele.create({ data: { etapeModeleId: etapeId, ordre, libelle, obligatoire: true } });
  }
  await prisma.procedure.update({ where: { id: etape.procedureId }, data: { version: { increment: 1 } } });
  rafraichir();
}

export async function modifierCommission(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutParametrer(user)) return { error: "Réservé à la direction et à l'administrateur." };
  const montant = entier(formData.get("commissionXof"));
  const tarif = entier(formData.get("tarifXof"));
  if (montant == null || montant < 0 || tarif == null || tarif < 0) return { error: "Montant invalide." };
  await prisma.procedure.update({
    where: { id: String(formData.get("procedureId") ?? "") },
    data: { commissionXof: montant, tarifXof: tarif },
  });
  rafraichir();
  return null;
}

function entier(valeur: FormDataEntryValue | null) {
  const brut = String(valeur ?? "").replace(/\s/g, "");
  if (brut === "") return 0;
  const nombre = Number(brut);
  return Number.isInteger(nombre) ? nombre : null;
}

function jourSaisi(valeur: FormDataEntryValue | null) {
  const jour = String(valeur ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(jour) ? new Date(`${jour}T12:00:00.000Z`) : null;
}

export async function modifierMontantConvenu(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutModifierMontant(user)) return { error: "Vous ne pouvez pas modifier le montant convenu." };
  const montant = entier(formData.get("montantConvenu"));
  if (montant == null || montant < 0) return { error: "Montant invalide." };
  const id = String(formData.get("dossierId") ?? "");
  const avant = await prisma.dossier.findUnique({ where: { id }, select: { id: true, montantConvenu: true } });
  if (!avant) return { error: "Dossier introuvable." };
  const dossier = await prisma.dossier.update({
    where: { id },
    data: { montantConvenu: montant },
  });
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "MONTANT_CONVENU",
      entite: "Dossier",
      entiteId: dossier.id,
      detail: `${avant.montantConvenu ?? "non fixé"} → ${montant}`,
    },
  });
  rafraichir();
  return null;
}

function motifSaisi(formData: FormData) {
  const motif = String(formData.get("motif") ?? "").trim();
  if (motif.length < 3) return { error: "Le motif de la correction est obligatoire." };
  return { motif };
}

function lignesDeContrepassation(
  ecritures: { journal: string; compte: string; debit: number; credit: number; factureId: string | null }[],
  montantActuel: number,
  montantNouveau: number,
  numero: string,
  motif: string,
) {
  if (ecritures.some((ecriture) => ecriture.debit > 0 && ecriture.credit > 0)) {
    return { error: "Cette écriture n'est pas une ligne simple. Elle n'a pas été modifiée." as const };
  }
  const nets = new Map<string, { journal: string; compte: string; net: number; factureId: string | null }>();
  for (const ecriture of ecritures) {
    const cle = `${ecriture.journal}|${ecriture.compte}`;
    const courant = nets.get(cle) ?? { journal: ecriture.journal, compte: ecriture.compte, net: 0, factureId: ecriture.factureId };
    courant.net += ecriture.debit - ecriture.credit;
    if (!courant.factureId && ecriture.factureId) courant.factureId = ecriture.factureId;
    nets.set(cle, courant);
  }
  const utiles = [...nets.values()].filter((ligne) => ligne.net !== 0);
  if (utiles.length === 0) return { error: "Ces écritures sont déjà soldées. Le montant n'a pas été modifié." as const };
  if (utiles.some((ligne) => Math.abs(ligne.net) !== montantActuel)) {
    return { error: "Le solde des écritures ne correspond pas au montant. La correction a été refusée." as const };
  }
  const date = new Date();
  const annulation = `Annulation ${numero} — ${motif}`.slice(0, 180);
  const rectificatif = `Rectificatif ${numero} — ${motif}`.slice(0, 180);
  const lignes = utiles.flatMap((ligne) => [
    {
      date,
      journal: ligne.journal,
      compte: ligne.compte,
      libelle: annulation,
      debit: ligne.net < 0 ? -ligne.net : 0,
      credit: ligne.net > 0 ? ligne.net : 0,
      factureId: ligne.factureId,
    },
    {
      date,
      journal: ligne.journal,
      compte: ligne.compte,
      libelle: rectificatif,
      debit: ligne.net > 0 ? montantNouveau : 0,
      credit: ligne.net < 0 ? montantNouveau : 0,
      factureId: ligne.factureId,
    },
  ]);
  return { lignes };
}

export async function corrigerMontantDepense(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutCorrigerMontant(user)) return { error: "Seuls la comptabilité, l'administrateur et le directeur corrigent un montant." };
  const montant = entier(formData.get("montant"));
  const motif = motifSaisi(formData);
  if ("error" in motif) return motif;
  if (montant == null || montant <= 0) return { error: "Le montant doit être un nombre entier de francs CFA." };
  const depense = await prisma.depense.findUnique({ where: { id: String(formData.get("depenseId") ?? "") }, include: { ecritures: true } });
  if (!depense) return { error: "Dépense introuvable." };
  if (depense.aPayer) return { error: "Réglez d'abord la dépense. Le montant se corrige une fois l'écriture passée." };
  if (montant === depense.montant) return null;
  const contre = lignesDeContrepassation(depense.ecritures, depense.montant, montant, depense.numero, motif.motif);
  if ("error" in contre) return contre;
  await prisma.$transaction([
    prisma.depense.update({ where: { id: depense.id }, data: { montant } }),
    prisma.ecriture.createMany({ data: contre.lignes.map((ligne) => ({ ...ligne, depenseId: depense.id })) }),
    prisma.audit.create({
      data: { userId: user.id, action: "MONTANT_DEPENSE", entite: "Depense", entiteId: depense.id, detail: `${depense.numero} ${depense.montant} → ${montant} · ${motif.motif}` },
    }),
  ]);
  rafraichir();
  return null;
}

export async function corrigerMontantPaiement(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutCorrigerMontant(user)) return { error: "Seuls la comptabilité, l'administrateur et le directeur corrigent un montant." };
  const montant = entier(formData.get("montant"));
  const motif = motifSaisi(formData);
  if ("error" in motif) return motif;
  if (montant == null || montant <= 0) return { error: "Le montant doit être un nombre entier de francs CFA." };
  const paiement = await prisma.paiement.findUnique({
    where: { id: String(formData.get("paiementId") ?? "") },
    include: {
      ecritures: true,
      facture: { select: { id: true } },
      factureReglee: { include: { reglements: { select: { id: true, montant: true } } } },
    },
  });
  if (!paiement) return { error: "Paiement introuvable." };
  if (montant === paiement.montant) return null;
  if (paiement.factureReglee) {
    const autres = paiement.factureReglee.reglements.filter((reglement) => reglement.id !== paiement.id).reduce((somme, reglement) => somme + reglement.montant, 0);
    const plafond = paiement.factureReglee.montant - autres;
    if (montant > plafond) return { error: `Le montant dépasse le reste de la facture (${plafond} F CFA).` };
  }
  const contre = lignesDeContrepassation(paiement.ecritures, paiement.montant, montant, paiement.numero, motif.motif);
  if ("error" in contre) return contre;
  await prisma.$transaction([
    prisma.paiement.update({ where: { id: paiement.id }, data: { montant } }),
    ...(paiement.facture ? [prisma.facture.update({ where: { id: paiement.facture.id }, data: { montant, rectificatif: true } })] : []),
    prisma.ecriture.createMany({ data: contre.lignes.map((ligne) => ({ ...ligne, paiementId: paiement.id })) }),
    prisma.audit.create({
      data: { userId: user.id, action: "MONTANT_PAIEMENT", entite: "Dossier", entiteId: paiement.dossierId, detail: `${paiement.numero} ${paiement.montant} → ${montant} · ${motif.motif}` },
    }),
  ]);
  rafraichir();
  return null;
}

export async function creerDepense(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!voitDepenses(user)) return { error: "Vous ne pouvez pas saisir de dépense." };
  const categorie = String(formData.get("categorie") ?? "") as CategorieDepense;
  const mode = String(formData.get("mode") ?? "") as ModePaiement;
  if (!CATEGORIES_DEPENSE.some((item) => item.value === categorie)) return { error: "Choisissez une catégorie." };
  const libelle = String(formData.get("libelle") ?? "").trim();
  if (categorie === "AUTRE" && libelle.length < 3) return { error: "Précisez la nature de la dépense." };
  if (!MODES.some((item) => item.value === mode)) return { error: "Choisissez le moyen de paiement." };
  const montant = entier(formData.get("montant"));
  const resultat = await enregistrerDepense({
    date: jourSaisi(formData.get("date")) ?? new Date(),
    categorie,
    libelle: libelle,
    montant: montant ?? 0,
    mode,
    fournisseur: String(formData.get("fournisseur") ?? "").trim(),
    reference: String(formData.get("reference") ?? "").trim(),
    partenaireId: String(formData.get("partenaireId") ?? "") || null,
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  rafraichir();
  return null;
}

export async function payerDepense(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutAnnulerDepense(user)) return { error: "La comptabilité ou la direction règle cette dépense." };
  const mode = String(formData.get("mode") ?? "") as ModePaiement;
  if (!MODES.some((item) => item.value === mode)) return { error: "Choisissez le moyen de paiement." };
  const resultat = await reglerDepense({
    depenseId: String(formData.get("depenseId") ?? ""),
    mode,
    date: jourSaisi(formData.get("date")) ?? new Date(),
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  rafraichir();
  return null;
}

export async function annulerDepense(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutAnnulerDepense(user)) return;
  const depense = await prisma.depense.findUnique({ where: { id: String(formData.get("depenseId") ?? "") } });
  if (!depense) return;
  await prisma.$transaction([
    prisma.ecriture.deleteMany({ where: { depenseId: depense.id } }),
    prisma.depense.delete({ where: { id: depense.id } }),
    prisma.audit.create({
      data: { userId: user.id, action: "DEPENSE_ANNULEE", entite: "Depense", entiteId: depense.id, detail: `${depense.numero} ${depense.montant}` },
    }),
  ]);
  rafraichir();
}

export async function creerPartenaire(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!voitPartenaires(user)) return { error: "Réservé à la direction et au commercial." };
  const nom = String(formData.get("nom") ?? "").trim();
  const type = String(formData.get("type") ?? "").trim() || "Apporteur d'affaires";
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const convention = String(formData.get("convention") ?? "").trim();
  const statut = String(formData.get("statut") ?? "Actif");
  if (!nom) return { error: "Le nom du partenaire est obligatoire." };
  if (!telephoneValide(telephone)) return { error: "Téléphone international invalide." };
  if (!["Actif", "Suspendu", "En attente"].includes(statut)) return { error: "Choisissez un statut." };
  await prisma.partenaire.create({ data: { nom, type, telephone, email: email || null, convention: convention || null, statut } });
  rafraichir();
  return null;
}

export async function modifierPartenaire(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!voitPartenaires(user)) return { error: "Réservé à la direction et au commercial." };
  const id = String(formData.get("partenaireId") ?? "");
  const nom = String(formData.get("nom") ?? "").trim();
  const type = String(formData.get("type") ?? "").trim();
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const convention = String(formData.get("convention") ?? "").trim();
  const statut = String(formData.get("statut") ?? "Actif");
  if (!nom || !type) return { error: "Le nom et le type sont obligatoires." };
  if (!telephoneValide(telephone)) return { error: "Téléphone international invalide." };
  if (!["Actif", "Suspendu", "En attente"].includes(statut)) return { error: "Choisissez un statut." };
  await prisma.partenaire.update({ where: { id }, data: { nom, type, telephone, email: email || null, convention: convention || null, statut } });
  rafraichir();
  return null;
}

export async function verserCommission(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!voitDepenses(user)) return { error: "Le versement passe par la comptabilité ou la direction." };
  const partenaire = await prisma.partenaire.findUnique({ where: { id: String(formData.get("partenaireId") ?? "") } });
  if (!partenaire) return { error: "Partenaire introuvable." };
  const mode = String(formData.get("mode") ?? "") as ModePaiement;
  if (!MODES.some((item) => item.value === mode)) return { error: "Choisissez le moyen de paiement." };
  const resultat = await enregistrerDepense({
    date: jourSaisi(formData.get("date")) ?? new Date(),
    categorie: "COMMISSION",
    libelle: `Commission ${partenaire.nom}`,
    montant: entier(formData.get("montant")) ?? 0,
    mode,
    reference: String(formData.get("reference") ?? "").trim(),
    partenaireId: partenaire.id,
    actor: user,
  });
  if (!resultat.ok) return { error: resultat.error };
  rafraichir();
  return null;
}

export async function ajouterMateriel(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutInventaire(user)) return { error: "Réservé aux moyens généraux." };
  const designation = String(formData.get("designation") ?? "").trim();
  const categorie = String(formData.get("categorie") ?? "").trim() || "Divers";
  const valeur = entier(formData.get("valeurXof"));
  if (!designation) return { error: "Indiquez la désignation." };
  if (valeur == null || valeur < 0) return { error: "Valeur invalide." };
  const materiel = await prisma.materiel.create({
    data: {
      designation,
      categorie,
      numeroSerie: String(formData.get("numeroSerie") ?? "").trim() || null,
      valeurXof: valeur,
      acquisLe: jourSaisi(formData.get("acquisLe")),
      localisation: String(formData.get("localisation") ?? "").trim() || null,
      affecteAId: String(formData.get("affecteAId") ?? "") || null,
      ajouteParId: user.id,
    },
  });
  await prisma.audit.create({
    data: { userId: user.id, action: "MATERIEL", entite: "Materiel", entiteId: materiel.id, detail: designation },
  });
  rafraichir();
  return null;
}

export async function supprimerMateriel(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const materiel = await prisma.materiel.findUnique({ where: { id: String(formData.get("materielId") ?? "") } });
  if (!materiel || !peutRetirerMateriel(user, materiel)) return { error: "Vous ne retirez que le matériel que vous avez ajouté." };
  await prisma.materiel.delete({ where: { id: materiel.id } });
  await prisma.audit.create({
    data: { userId: user.id, action: "MATERIEL_SUPPRIME", entite: "Materiel", entiteId: materiel.id, detail: materiel.designation },
  });
  rafraichir();
}

export async function modifierMateriel(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutInventaire(user)) return;
  const etat = String(formData.get("etat") ?? "") as EtatMateriel;
  if (!ETATS_MATERIEL.some((item) => item.value === etat)) return;
  await prisma.materiel.update({
    where: { id: String(formData.get("materielId") ?? "") },
    data: { etat, affecteAId: String(formData.get("affecteAId") ?? "") || null },
  });
  rafraichir();
}

export async function demanderConge(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (user.role === "PARTENAIRE") return { error: "Réservé aux collaborateurs." };
  const type = String(formData.get("type") ?? "") as TypeConge;
  const debut = jourSaisi(formData.get("debut"));
  const fin = jourSaisi(formData.get("fin"));
  if (!TYPES_CONGE.some((item) => item.value === type)) return { error: "Choisissez le type d'absence." };
  if (!debut || !fin) return { error: "Indiquez les dates de début et de fin." };
  if (fin < debut) return { error: "La fin précède le début." };
  const aujourdhui = debutJourAbidjan();
  if (type === "CONGE" && debut < new Date(aujourdhui.getTime() + 7 * 864e5)) {
    return { error: "Un congé se demande au moins une semaine avant le jour de départ." };
  }
  if (type === "PERMISSION" && debut < new Date(aujourdhui.getTime() + 2 * 864e5)) {
    return { error: "Une permission se demande au moins 48 h avant le jour." };
  }
  const precision = String(formData.get("precision") ?? "").trim();
  if (type === "DEPLACEMENT" && precision !== "Administratif" && precision !== "Professionnel") {
    return { error: "Indiquez si le déplacement est administratif ou professionnel." };
  }
  const motif = String(formData.get("motif") ?? "").trim();
  await prisma.conge.create({
    data: { userId: user.id, type, debut, fin, motif: motif || null, precision: type === "DEPLACEMENT" ? precision : null },
  });
  const valideurs = await prisma.user.findMany({ where: { actif: true, ...filtreParRoles(["CEO", "ADMINISTRATEUR"]), NOT: { id: user.id } } });
  await prisma.notificationInterne.createMany({
    data: valideurs.map((valideur) => ({
      userId: valideur.id,
      titre: "Demande d'absence",
      message: `${user.prenom} ${user.nom} demande une absence.`,
      lien: "/conges",
    })),
  });
  rafraichir();
  return null;
}

export async function traiterConge(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!peutValiderConges(user)) return;
  const decision = String(formData.get("decision") ?? "");
  if (decision !== "VALIDE" && decision !== "REFUSE") return;
  const conge = await prisma.conge.findUnique({ where: { id: String(formData.get("congeId") ?? "") } });
  if (!conge || conge.statut !== "DEMANDE") return;
  const observation = String(formData.get("observation") ?? "").trim().slice(0, 300) || null;
  await prisma.conge.update({ where: { id: conge.id }, data: { statut: decision, traiteParId: user.id, observation } });
  await prisma.notificationInterne.create({
    data: {
      userId: conge.userId,
      titre: "Absence",
      message: decision === "VALIDE" ? "Votre demande d'absence est validée." : "Votre demande d'absence est refusée.",
      lien: "/conges",
    },
  });
  rafraichir();
}

export async function retirerConge(formData: FormData) {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  const conge = await prisma.conge.findUnique({ where: { id: String(formData.get("congeId") ?? "") } });
  if (!conge || conge.userId !== user.id || conge.statut !== "DEMANDE") return;
  await prisma.conge.delete({ where: { id: conge.id } });
  rafraichir();
}

function lireIdentiteCompte(formData: FormData) {
  const prenom = String(formData.get("prenom") ?? "").trim();
  const nom = String(formData.get("nom") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const telephone = normaliserTelephone(String(formData.get("telephone") ?? ""));
  const role = String(formData.get("role") ?? "") as Role;
  const autresRoles = [
    ...new Set(
      formData
        .getAll("autresRoles")
        .map(String)
        .filter((valeur): valeur is Role => valeur !== role && valeur !== "PARTENAIRE" && ROLES.some((item) => item.value === valeur))
        .map((valeur) => valeur as Role),
    ),
  ];
  const superieurId = String(formData.get("superieurId") ?? "") || null;
  return {
    prenom,
    nom,
    email,
    telephone,
    role,
    autresRoles: role === "PARTENAIRE" ? [] : autresRoles,
    superieurId,
  };
}

function validerIdentiteCompte(
  donnees: { prenom: string; nom: string; email: string; telephone: string; role: Role; autresRoles: Role[]; superieurId: string | null },
  userId?: string,
) {
  if (!donnees.prenom || !donnees.nom || !donnees.email || !ROLES.some((item) => item.value === donnees.role)) {
    return "Complétez l'identité et le rôle.";
  }
  if (!emailValide(donnees.email)) return "L'adresse e-mail n'est pas valide.";
  if (!telephoneValide(donnees.telephone)) return "Téléphone international invalide.";
  if (donnees.superieurId && donnees.superieurId === userId) return "Une personne ne peut pas être son propre supérieur.";
  return null;
}

export async function creerUtilisateur(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutGererEquipe(user)) return { error: "Réservé à la direction." };
  const donnees = lireIdentiteCompte(formData);
  const motDePasse = String(formData.get("motDePasse") ?? "");
  const erreur = validerIdentiteCompte(donnees);
  if (erreur) return { error: erreur };
  if (motDePasse.length < 8) return { error: "Le mot de passe contient au moins 8 caractères." };
  try {
    await prisma.user.create({
      data: {
        ...donnees,
        motDePasseHash: await bcrypt.hash(motDePasse, 10),
      },
    });
  } catch {
    return { error: "Cet e-mail ou ce téléphone est déjà utilisé." };
  }
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "COMPTE",
      entite: "User",
      entiteId: donnees.email,
      detail: `Compte créé : ${donnees.prenom} ${donnees.nom} (${[donnees.role, ...donnees.autresRoles].join(", ")})`,
    },
  });
  rafraichir();
  return null;
}

export async function modifierUtilisateur(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutGererEquipe(user)) return { error: "Réservé à la direction." };
  const id = String(formData.get("userId") ?? "");
  const cible = await prisma.user.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, role: true, autresRoles: true } });
  if (!cible) return { error: "Compte introuvable." };
  const donnees = lireIdentiteCompte(formData);
  const erreur = validerIdentiteCompte(donnees, id);
  if (erreur) return { error: erreur };
  try {
    await prisma.user.update({ where: { id }, data: donnees });
  } catch {
    return { error: "Cet e-mail ou ce téléphone est déjà utilisé." };
  }
  await prisma.audit.create({
    data: {
      userId: user.id,
      action: "COMPTE",
      entite: "User",
      entiteId: id,
      detail: `Compte modifié : ${cible.prenom} ${cible.nom} → ${donnees.prenom} ${donnees.nom} (${[donnees.role, ...donnees.autresRoles].join(", ")})`,
    },
  });
  rafraichir();
  return null;
}

export async function supprimerUtilisateur(formData: FormData) {
  const user = await requireUser();
  if (!peutGererEquipe(user)) return;
  const id = String(formData.get("userId") ?? "");
  if (!id || id === user.id) return;
  const cible = await prisma.user.findUnique({ where: { id }, select: { id: true, prenom: true, nom: true, role: true, email: true } });
  if (!cible) return;

  await prisma.$transaction(async (tx) => {
    await tx.user.updateMany({ where: { superieurId: id }, data: { superieurId: null } });
    await tx.client.updateMany({ where: { responsableId: id }, data: { responsableId: null } });
    await tx.materiel.updateMany({ where: { affecteAId: id }, data: { affecteAId: null } });
    await tx.traduction.updateMany({ where: { traducteurId: id }, data: { traducteurId: null } });
    // Étapes ouvertes : retire le responsable / délégué (CSV) avant suppression du compte.
    await tx.dossierEtape.updateMany({ where: { responsableId: id }, data: { responsableId: null } });
    const avecDelegue = await tx.dossierEtape.findMany({
      where: { deleguesIds: { contains: id } },
      select: { id: true, deleguesIds: true, responsableId: true },
    });
    for (const etape of avecDelegue) {
      const reste = (etape.deleguesIds ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item && item !== id);
      await tx.dossierEtape.update({
        where: { id: etape.id },
        data: {
          deleguesIds: reste.length ? reste.join(",") : etape.responsableId,
          delegation: false,
        },
      });
    }
    await tx.audit.updateMany({ where: { userId: id }, data: { userId: null } });
    await tx.groupe.updateMany({ where: { creeParId: id }, data: { creeParId: user.id } });
    await tx.notificationInterne.deleteMany({ where: { userId: id } });
    await tx.conge.deleteMany({ where: { userId: id } });
    const messages = await tx.message.findMany({ where: { OR: [{ deId: id }, { aId: id }] }, select: { id: true } });
    const messageIds = messages.map((message) => message.id);
    if (messageIds.length) {
      await tx.message.updateMany({ where: { reponseAId: { in: messageIds } }, data: { reponseAId: null } });
      await tx.message.deleteMany({ where: { id: { in: messageIds } } });
    }
    await tx.messageGroupe.deleteMany({ where: { deId: id } });
    await tx.user.delete({ where: { id } });
    await tx.audit.create({
      data: {
        userId: user.id,
        action: "COMPTE_SUPPRIME",
        entite: "User",
        entiteId: id,
        detail: `${cible.prenom} ${cible.nom} · ${cible.email} · ${cible.role}`,
      },
    });
  });
  rafraichir();
}

export async function basculerActif(formData: FormData) {
  const user = await requireUser();
  if (!peutGererEquipe(user)) return;
  const cible = await prisma.user.findUnique({ where: { id: String(formData.get("userId") ?? "") } });
  if (!cible || cible.id === user.id) return;
  await prisma.user.update({ where: { id: cible.id }, data: { actif: !cible.actif } });
  rafraichir();
}

export async function lancerAlertes() {
  const user = await requireUser();
  if (estLectureSeule(user)) return { error: "Ce profil consulte seulement. Les modifications et les suppressions sont fermées." };
  if (!voitDirection(user)) return;
  await scannerAlertes();
  rafraichir();
}

export async function modifierModele(_etat: EtatAction, formData: FormData): Promise<EtatAction> {
  const user = await requireUser();
  if (!peutParametrer(user)) return { error: "Réservé à la direction et à l'administrateur." };
  const corps = String(formData.get("corps") ?? "").trim();
  if (!corps) return { error: "Le message est vide." };
  await prisma.modeleSms.update({
    where: { code: String(formData.get("code") ?? "") },
    data: { corps },
  });
  rafraichir();
  return null;
}
