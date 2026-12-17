import Link from "next/link";
import { sessionMasqueChiffres } from "@/server/voile";
import { notFound } from "next/navigation";
import { AlarmClock, ArrowLeft, CheckCircle2, Clock, FolderOpen, GraduationCap, History, KeyRound, Mail, Phone, Receipt, Repeat, Send, Trash2, UserRound, Wallet } from "lucide-react";
import { EcrireCourrier } from "@/components/courrier";
import { prisma } from "@/lib/db";
import { etatFacture } from "@/lib/facturation";
import { messageDocumentsEnRetard } from "@/lib/alertes-dossier";
import { liensPourProcedure, libelleLien } from "@/lib/liens";
import { delaiTexte, formatDate, formatJour, nomComplet, xof } from "@/lib/format";
import { ACTIONS_AUDIT, MODES, STATUTS, TON_STATUT, TYPES_PAIEMENT, labelMode, labelRoles, labelRolesCompte, labelTypePaiement, numerosEtapes, typePourAcompte } from "@/lib/labels";
import { DetailAudit, Montant } from "@/components/montant";
import { FriseEtapes } from "@/components/frise";
import { Formulaire, FormAction, BoutonEnvoi } from "@/components/formulaire";
import { Avatar, Badge, Champ, Choix, Progression } from "@/components/ui";
import { Tiroir } from "@/components/tiroir";
import { EtapeCourante } from "@/components/etape-courante";
import { TypeLien } from "@/components/type-lien";
import { ListeDocuments, type DocumentVue } from "@/components/documents";
import { PanneauCandidatures } from "@/components/candidatures";
import { PanneauDevis } from "@/components/panneau-devis";
import { PanneauTraductions } from "@/components/panneau-traductions";
import { ajouterDocuments, attribuerTache, definirClotureEtape, encaisser, modifierLimite, modifierMontantConvenu, reaffecter, relancerResponsable, renvoyerCodeSuivi, reorienter, restaurerDossier, signerContrat, supprimerDossier } from "@/server/actions";
import { relancerPieces, textesCourrier } from "@/server/communication-actions";
import { lireModules } from "@/server/modules";
import { lireDocuments, suiviClientActif } from "@/server/parametres";
import { labelStatutVideo, statutsVideo } from "@/lib/videos";
import { aLeRole, chargeEtape, estProduction, etapesConcernant, intervientSurDossier, intervientSurEtape, limiteAuxClientsAttribues, peutAgirPartieProcedure, peutCandidatures, peutCloturer, peutConsulterDossier, peutDemanderPiece, peutDevis, peutEncaisser, peutLiensDossier, peutManipulerTache, peutModifierMontant, peutPiece, peutPiloter, peutPointsCandidat, peutRestaurer, peutRouvrir, peutSaisirPriseDeVue, peutSigner, peutSupprimerDossier, rolesClotureDeLEtape, rolesDeLEtape, voitEcoles, voitFinance, voitTache, voitToutLeDossier } from "@/server/permissions";
import { marquerRdvVideo, marquerStatutVideo } from "@/server/social-actions";
import { enregistrerEcoleAdmission, enregistrerLien, enregistrerPoints, enregistrerSuiviTcf, enregistrerTarifsDossier, enregistrerVideoLien, supprimerLien } from "@/server/suite-actions";
import { fraisVisaXof, regleActive } from "@/server/regles";
import { requireUser } from "@/server/session";

const ACTIONS = ACTIONS_AUDIT;

const TON_ACTION: Record<string, string> = {
  PAIEMENT: "bg-vert",
  CLOTURE_ETAPE: "bg-desk",
  OUVERTURE: "bg-desk",
  RELANCE: "bg-cap",
  REORIENTATION: "bg-cap",
  BOUCLE: "bg-edu",
  TACHE_FAITE: "bg-ink/25",
  TACHE_REPRISE: "bg-ink/25",
  PIECE_RECUE: "bg-desk/60",
};

type AuditVue = { id: string; userId: string | null; action: string; detail: string | null; creeLe: Date; user: { prenom: string; nom: string } | null };

function epurerHistorique<T extends AuditVue>(audits: T[]) {
  const masques = new Set<string>();
  const derniereFaite = new Map<string, T>();
  for (const audit of [...audits].reverse()) {
    const cle = `${audit.userId}|${audit.detail}`;
    if (audit.action === "TACHE_FAITE") derniereFaite.set(cle, audit);
    if (audit.action !== "TACHE_REPRISE") continue;
    const faite = derniereFaite.get(cle);
    if (faite && audit.creeLe.getTime() - faite.creeLe.getTime() < 5 * 60_000) {
      masques.add(faite.id);
      masques.add(audit.id);
      derniereFaite.delete(cle);
    }
  }
  const groupes: (T & { fois: number })[] = [];
  for (const audit of audits) {
    if (masques.has(audit.id)) continue;
    const precedent = groupes.at(-1);
    if (precedent && precedent.action === audit.action && precedent.detail === audit.detail && precedent.userId === audit.userId) precedent.fois += 1;
    else groupes.push({ ...audit, fois: 1 });
  }
  return groupes;
}

function titreVideoEtape(etape: {
  videoDemandee: boolean;
  videoTitre: string | null;
  etapeModele?: { videoDemandee?: boolean | null; videoTitre?: string | null } | null;
}) {
  const demandee = etape.videoDemandee || Boolean(etape.etapeModele?.videoDemandee);
  if (!demandee) return null;
  return etape.videoTitre || etape.etapeModele?.videoTitre || null;
}

function LigneHistorique({ audits }: { audits: (AuditVue & { fois: number })[] }) {
  return (
    <ol className="relative grid gap-4 border-l-2 border-ink/[0.06] pl-5">
      {audits.map((audit) => (
        <li key={audit.id} className="relative text-sm">
          <span className={`absolute top-1.5 -left-[27px] h-3 w-3 rounded-full border-2 border-white ${TON_ACTION[audit.action] ?? "bg-desk"}`} />
          <p>
            <span className="font-semibold">{ACTIONS[audit.action] ?? audit.action}</span>
            {audit.detail ? <span className="text-ink/60"> · <DetailAudit detail={audit.detail} /></span> : null}
            {audit.fois > 1 ? <span className="ml-1.5 rounded-full bg-ink/[0.06] px-1.5 py-0.5 text-[11px] font-semibold text-ink/50">×{audit.fois}</span> : null}
          </p>
          <p className="text-xs text-ink/45">{audit.user ? nomComplet(audit.user) : "Système"} · {formatDate(audit.creeLe)}</p>
        </li>
      ))}
    </ol>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dossier = await prisma.dossier.findUnique({ where: { id }, select: { reference: true } });
  return { title: dossier?.reference ?? "Dossier" };
}

export default async function DossierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nouveau?: string }>;
}) {
  const user = await requireUser();
  const __masque = await sessionMasqueChiffres();
  const franc = (n: number) => (__masque ? "••••" : xof(n));
  const { id } = await params;
  const { nouveau } = await searchParams;
  const dossier = await prisma.dossier.findUnique({
    where: { id },
    include: {
      client: { include: { partenaire: true } },
      procedure: true,
      etapes: {
        orderBy: { rang: "asc" },
        include: {
          etapeModele: { select: { roles: true, rolesCloture: true, videoDemandee: true, videoTitre: true } },
          taches: { orderBy: { ordre: "asc" } },
          pieces: { orderBy: { ordre: "asc" } },
          issues: { orderBy: { ordre: "asc" } },
        },
      },
      paiements: { include: { facture: { select: { id: true } }, factureReglee: { select: { id: true } } }, orderBy: { creeLe: "desc" } },
      candidatures: { include: { ecole: true }, orderBy: { creeLe: "asc" } },
      devis: { include: { facture: { select: { numero: true } } }, orderBy: { creeLe: "desc" } },
      factures: { where: { paiementId: null }, include: { reglements: { select: { montant: true } } }, orderBy: { creeLe: "desc" } },
      liens: { orderBy: { code: "asc" } },
      traductions: {
        include: { piece: { select: { libelle: true } }, traducteur: { select: { prenom: true, nom: true } } },
        orderBy: { creeLe: "desc" },
      },
    },
  });
  if (!dossier) notFound();
  if (user.role === "PARTENAIRE" && dossier.client.partenaireId !== user.partenaireId) notFound();
  const modules = await lireModules();
  const avecEcoles = modules.ecoles && voitEcoles(user) && (dossier.procedure.ecoles || dossier.candidatures.length > 0);
  const [limiterCommercial, retourAutorise, documentsLibres, lectureEtapesGlobale, fraisVisa, modelesProcedure] = await Promise.all([
    regleActive("commercialSansChoix"),
    regleActive("retourEtape"),
    regleActive("documentsMultiples"),
    regleActive("etapesVisiblesLecture"),
    fraisVisaXof(),
    prisma.etapeModele.findMany({
      where: { procedureId: dossier.procedureId },
      select: { id: true, titre: true, roles: true, rolesCloture: true, choixEcole: true, jalon: true, videoDemandee: true, videoTitre: true },
    }),
  ]);
  const modeleParTitre = new Map(modelesProcedure.map((modele) => [modele.titre, modele]));
  const etapesAvecModele = dossier.etapes.map((etape) => ({
    ...etape,
    etapeModele: etape.etapeModele ?? modeleParTitre.get(etape.titre) ?? null,
  }));
  const clientAttribue = limiteAuxClientsAttribues(user) && dossier.client.responsableId === user.id;
  if (
    user.role !== "PARTENAIRE" &&
    !clientAttribue &&
    !peutConsulterDossier(user, etapesAvecModele, {
      lectureGlobale: lectureEtapesGlobale,
      partenaireId: dossier.client.partenaireId,
    })
  ) {
    notFound();
  }
  // Un rôle retiré du modèle disparaît des droits et de l'affichage : on ne montre que ce qui concerne encore le profil,
  // sauf si la règle « Voir toutes les étapes (lecture seule) » est activée.
  const voitTout = voitToutLeDossier(user);
  const lectureEtapes = voitTout || lectureEtapesGlobale;
  const mesEtapes = etapesConcernant(user, etapesAvecModele);
  const titresConcernes = new Set(mesEtapes.map((etape) => etape.titre));
  const surMesEtapes = mesEtapes.length > 0;
  const surEtapeEcole = peutAgirPartieProcedure(user, etapesAvecModele, (etape) => etape.choixEcole === true);
  const gereCandidatures = avecEcoles && (peutCandidatures(user, limiterCommercial) || surEtapeEcole || voitTout);

  const [audits, utilisateurs, procedures, reportees, origine, ecoles] = await Promise.all([
    prisma.audit.findMany({
      where: { entite: "Dossier", entiteId: dossier.id, action: { not: "PIECE_CONSULTEE" } },
      include: { user: true },
      orderBy: { creeLe: "desc" },
      take: 80,
    }),
    prisma.user.findMany({ where: { actif: true, role: { not: "PARTENAIRE" } }, orderBy: { prenom: "asc" } }),
    prisma.procedure.findMany({ where: { actif: true, NOT: { id: dossier.procedureId } }, orderBy: { nom: "asc" } }),
    prisma.pieceDossier.findMany({ where: { dossierId: dossier.id, reportee: true }, orderBy: { libelle: "asc" } }),
    dossier.dossierOrigineId ? prisma.dossier.findUnique({ where: { id: dossier.dossierOrigineId } }) : null,
    gereCandidatures ? prisma.ecole.findMany({ where: { actif: true }, orderBy: [{ partenaire: "desc" }, { nom: "asc" }] }) : [],
  ]);
  const ecoleRetenue = dossier.candidatures.find((candidature) => candidature.statut === "CHOISIE")?.ecole;

  const maintenant = new Date();
  const courante = etapesAvecModele.find((etape) => etape.statut === "EN_COURS");
  const responsable = utilisateurs.find((item) => item.id === courante?.responsableId);
  const cloturees = etapesAvecModele.filter((etape) => etape.statut === "CLOTUREE").length;
  const pourcentage = Math.round((cloturees / Math.max(etapesAvecModele.length, 1)) * 100);
  const typeRequis = courante ? typePourAcompte(courante.acompte) : null;
  const paiementPresent = typeRequis ? dossier.paiements.some((paiement) => paiement.type === typeRequis) : true;
  const finance = voitFinance(user);
  const lectureSeule = user.role === "PARTENAIRE";
  const intervient = intervientSurDossier(user, etapesAvecModele);
  const surEtapeCourante = Boolean(
    courante &&
      (voitTout ||
        intervientSurEtape(user, courante) ||
        chargeEtape(user, rolesClotureDeLEtape(courante))),
  );
  const surEtapeTcf = mesEtapes.some((etape) => /TCF|WES|Évaluation|Application|Coaching/i.test(etape.titre));
  const liensDemandes = liensPourProcedure(dossier.procedure.code);
  const liensAffiches = dossier.liens.filter((lien) => liensDemandes.some((demande) => demande.code === lien.code));
  const piecesPourAlerte = (voitTout ? etapesAvecModele : mesEtapes).flatMap((etape) => etape.pieces);
  const alerteDocuments = surMesEtapes || voitTout ? messageDocumentsEnRetard(voitTout ? etapesAvecModele : mesEtapes, piecesPourAlerte) : null;
  const convenu = dossier.montantConvenu ?? dossier.procedure.tarifXof;
  const totalPaye = dossier.paiements.reduce((somme, paiement) => somme + paiement.montant, 0);
  const resteAPayer = Math.max(convenu - totalPaye, 0);
  const enRetard = Boolean(courante?.limiteLe && courante.limiteLe < maintenant);
  const peutAgir = courante ? peutPiece(user, courante) : false;
  const peutSignerIci = peutSigner(user) || peutAgirPartieProcedure(user, etapesAvecModele, (etape) => etape.jalon === "CONTRAT");
  const peutPointsIci = peutPointsCandidat(user) || surEtapeTcf || voitTout;
  const peutLiensIci = peutLiensDossier(user) || voitTout;
  const peutDemanderIci =
    peutDemanderPiece(user) ||
    aLeRole(user, "RESPONSABLE_COMMERCIALE", "ASSISTANTE_ADMINISTRATIVE") ||
    surEtapeCourante;
  const numeros = numerosEtapes(etapesAvecModele);
  const historique = epurerHistorique(audits);
  const documentsBruts: DocumentVue[] = [
    ...etapesAvecModele
      .filter((etape) => etape.statut !== "A_VENIR")
      .flatMap((etape) =>
        etape.pieces.map((piece) => ({
          id: piece.id,
          libelle: piece.libelle,
          recue: piece.recue,
          fichier: Boolean(piece.fichierChemin),
          recueLe: piece.recueLe,
          etape: etape.titre,
          categorie: piece.categorie,
          version: piece.version,
          aVerifier: !piece.recue && Boolean(piece.fichierChemin),
        })),
      ),
    ...reportees.map((piece) => ({
      id: piece.id,
      libelle: piece.libelle,
      recue: piece.recue,
      fichier: Boolean(piece.fichierChemin),
      recueLe: piece.recueLe,
      etape: null,
      reportee: true,
    })),
  ];
  const documents = lectureEtapes
    ? documentsBruts
    : documentsBruts.filter((document) => (document.etape ? titresConcernes.has(document.etape) : false));
  const manquantes = documents.filter((document) => !document.recue && !document.fichier).length;
  const aVerifier = documents.filter((document) => document.aVerifier).length;
  const traducteurs = utilisateurs.filter((item) => aLeRole(item, "TRADUCTEUR"));
  const [courrier, suiviOuvert] = await Promise.all([
    lectureSeule ? Promise.resolve(null) : textesCourrier(dossier.client.id),
    suiviClientActif(),
  ]);
  const contexteCourrier = courrier?.contextes.filter((contexte) => contexte.id === dossier.id) ?? [];

  return (
    <section className="grid gap-6">
      <Link href="/dossiers" className="bouton-fantome w-fit -ml-2.5">
        <ArrowLeft size={16} /> Dossiers
      </Link>

      <header className="carte flex flex-wrap items-center justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar prenom={dossier.client.prenom} nom={dossier.client.nom} taille="lg" />
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-ink/45 uppercase">
              {dossier.client.numero ? `N° ${dossier.client.numero} · ` : ""}{dossier.reference} · {dossier.procedure.nom}
            </p>
            <h1 className="truncate text-2xl font-bold tracking-tight">{nomComplet(dossier.client)}</h1>
            {dossier.commentaire ? <p className="mt-2 max-w-2xl whitespace-pre-wrap text-sm text-ink/70">{dossier.commentaire}</p> : null}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <Badge ton={TON_STATUT[dossier.statut]} point>{STATUTS[dossier.statut]}</Badge>
              {dossier.attentePieces ? <Badge ton="cap" point>En attente de pièces</Badge> : null}
              {dossier.contratSigneLe ? <Badge ton="vert" point>Contrat signé</Badge> : null}
              <span className="text-xs text-ink/50">Ouvert le {formatJour(dossier.ouvertLe)}</span>
              {origine ? (
                <Link className="text-xs font-semibold text-desk hover:underline" href={`/dossiers/${origine.id}`}>
                  Suite de {origine.reference}
                </Link>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex w-full max-w-60 flex-col gap-3">
          {dossier.archiveLe && peutRestaurer(user) ? (
            <FormAction action={restaurerDossier} succes="Dossier restauré">
              <input type="hidden" name="dossierId" value={dossier.id} />
              <button className="bouton" type="submit">Restaurer le dossier</button>
            </FormAction>
          ) : null}
          {!dossier.archiveLe && peutSupprimerDossier(user) ? (
            <FormAction action={supprimerDossier} succes="Dossier archivé" confirmer={`Archiver le dossier ${dossier.reference} ? Il quitte la liste. Les pièces et les paiements restent. Le directeur peut le restaurer.`}>
              <input type="hidden" name="dossierId" value={dossier.id} />
              <button className="bouton-danger" type="submit"><Trash2 size={15} /> Archiver le dossier</button>
            </FormAction>
          ) : null}
          <div className="mb-1.5 flex justify-between text-sm">
            <span className="text-ink/55">Avancement</span>
            <span className="font-bold">{pourcentage}%</span>
          </div>
          <Progression valeur={pourcentage} ton={pourcentage === 100 ? "vert" : "desk"} />
          <p className="mt-1.5 text-xs text-ink/45">{cloturees} étape(s) sur {dossier.etapes.length}</p>
        </div>
      </header>

      {dossier.archiveLe ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">Ce dossier est archivé. Les pièces et les paiements sont conservés.</p>
      ) : null}

      {!lectureSeule ? (
        <article className="carte flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Signature du contrat</h2>
            <p className="text-sm text-ink/55">
              {dossier.contratSigneLe
                ? `Signé le ${formatDate(dossier.contratSigneLe)}. La trace est dans l'historique du dossier.`
                : "Les rôles de l'étape contrat (et la direction) peuvent signer. La signature est archivée, elle ne peut pas être effacée."}
            </p>
          </div>
          {dossier.contratSigneLe ? (
            <Badge ton="vert" point>Signé</Badge>
          ) : peutSignerIci ? (
            <FormAction action={signerContrat} succes="Contrat signé" confirmer="Signer ce contrat ? L'action est enregistrée dans l'historique.">
              <input type="hidden" name="dossierId" value={dossier.id} />
              <BoutonEnvoi className="bouton">Signer le contrat</BoutonEnvoi>
            </FormAction>
          ) : (
            <Badge ton="edu">En attente</Badge>
          )}
        </article>
      ) : null}

      <FriseEtapes
        etapes={etapesAvecModele.map((etape) => ({
          id: etape.id,
          numero: numeros.get(etape.id) ?? String(etape.rang),
          titre: etape.titre,
          statut: etape.statut,
          retard: Boolean(etape.statut === "EN_COURS" && etape.limiteLe && etape.limiteLe < maintenant),
          video: titreVideoEtape(etape),
        }))}
      />

      {alerteDocuments ? (
        <p className="rounded-xl border border-cap/30 bg-cap/10 px-4 py-3 text-sm font-medium text-cap">{alerteDocuments} Une relance des pièces peut être envoyée depuis les documents.</p>
      ) : null}

      {dossier.procedure.code === "RP" && (voitTout || surEtapeTcf || peutPointsCandidat(user)) ? (
        <article className="carte flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold">Informations du candidat</h2>
            <p className="text-sm text-ink/55">{dossier.pointsCandidat != null ? `${dossier.pointsCandidat} points` : "Nombre de points non saisi."}</p>
          </div>
          {peutPointsIci ? (
            <Formulaire action={enregistrerPoints} submit="Enregistrer" succes="Points enregistrés" className="flex items-end gap-2">
              <input type="hidden" name="dossierId" value={dossier.id} />
              <Champ label="Points"><input className="champ w-28" name="pointsCandidat" inputMode="numeric" defaultValue={dossier.pointsCandidat ?? ""} required /></Champ>
            </Formulaire>
          ) : null}
        </article>
      ) : null}

      {dossier.procedure.code === "FRANCE_PUBLIC" && (voitTout || surEtapeEcole || gereCandidatures) ? (
        <article className="carte grid gap-3">
          <div>
            <h2 className="font-semibold">École d'admission</h2>
            <p className="text-sm text-ink/55">Indiquez librement l'établissement où le client a été admis (indépendant du catalogue d'écoles privées).</p>
          </div>
          {dossier.ecoleAdmission ? <p className="text-sm font-medium">{dossier.ecoleAdmission}</p> : null}
          {!lectureSeule && (voitTout || surEtapeEcole || gereCandidatures) ? (
            <Formulaire action={enregistrerEcoleAdmission} submit="Enregistrer l'école" succes="École d'admission enregistrée" className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <input type="hidden" name="dossierId" value={dossier.id} />
              <Champ label="Établissement d'admission">
                <input className="champ" name="ecoleAdmission" defaultValue={dossier.ecoleAdmission ?? ""} placeholder="Ex. Université de Lyon 2" />
              </Champ>
            </Formulaire>
          ) : null}
        </article>
      ) : null}

      {(voitTout || peutLiensIci) && liensDemandes.length > 0 ? (
        <article className="carte grid gap-3">
          <div>
            <h2 className="font-semibold">Liens à échéance</h2>
            <p className="text-sm text-ink/55">
              Demandés pour cette procédure : {liensDemandes.map((lien) => lien.description).join(", ")}. Le compte à rebours prévient l'équipe une semaine avant l'échéance.
            </p>
          </div>
          {liensAffiches.map((lien) => {
            const reste = Math.ceil((lien.echeanceLe.getTime() - Date.now()) / 864e5);
            const adresse = lien.url.startsWith("http") ? lien.url : `https://${lien.url}`;
            return (
              <p key={lien.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span>{libelleLien(lien.code, lien.libelle)} · {reste < 0 ? "expiré" : `${reste} jour(s)`} ·</span>
                <a className="min-w-0 max-w-full break-all text-desk hover:underline" href={adresse} target="_blank" rel="noreferrer">{lien.url}</a>
                {peutLiensIci ? (
                  <FormAction action={supprimerLien} succes="Lien supprimé" confirmer="Supprimer ce lien ? Les autres liens du dossier sont conservés.">
                    <input type="hidden" name="lienId" value={lien.id} />
                    <BoutonEnvoi className="bouton-fantome px-2 text-xs text-cap">Supprimer</BoutonEnvoi>
                  </FormAction>
                ) : null}
              </p>
            );
          })}
          {peutLiensIci ? (
            <Formulaire action={enregistrerLien} submit="Ajouter le lien" succes="Lien enregistré" className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="dossierId" value={dossier.id} />
              <TypeLien options={liensDemandes.map((lien) => ({ code: lien.code, libelle: lien.mois ? `${lien.libelle} · ${lien.mois} mois` : lien.libelle }))} />
              <Champ label="Adresse"><textarea className="champ min-h-20 break-all" name="url" placeholder="https://" required rows={3} /></Champ>
              <Champ label="Fin de validité" aide={liensDemandes.some((lien) => lien.mois) ? "Laissée vide, le délai par défaut s'applique (TCF 3 mois, WES 2 mois)." : "Date de fin de validité du lien."}><input className="champ" type="date" name="echeanceLe" /></Champ>
            </Formulaire>
          ) : null}
        </article>
      ) : null}

      {(() => {
        const videos = etapesAvecModele.filter((etape) => titreVideoEtape(etape) || etape.videoLien);
        if (!videos.length) return null;
        const saisie = peutSaisirPriseDeVue(user);
        const rdv = dossier.rdvVideoLe ? dossier.rdvVideoLe.toISOString().slice(0, 16) : "";
        return (
          <article className="carte grid gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold">Prises de vue</h2>
                <p className="text-sm text-ink/55">Le social manager enregistre les prises de vue. Les autres profils consultent seulement.</p>
              </div>
              {saisie ? (
                <Formulaire action={marquerRdvVideo} submit="Enregistrer le rendez-vous" succes="Rendez-vous enregistré" className="grid gap-2">
                  <input type="hidden" name="dossierId" value={dossier.id} />
                  <Champ label="Date et heure">
                    <input className="champ" type="datetime-local" name="rdvVideoLe" defaultValue={rdv} />
                  </Champ>
                </Formulaire>
              ) : (
                <p className="text-sm font-semibold">{rdv ? `Rendez-vous le ${formatDate(dossier.rdvVideoLe!)}` : "Aucun rendez-vous noté"}</p>
              )}
            </div>
            <div className="grid gap-3">
              {videos.map((etape) => (
                <div key={etape.id} className="grid gap-2 rounded-xl border border-ink/10 px-3 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{titreVideoEtape(etape) || "Vidéo enregistrée"}{etape.videoObligatoire ? " · obligatoire" : ""}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink/50">
                      <span>{etape.titre}{etape.statutVideo ? ` · ${labelStatutVideo(etape.statutVideo)}` : ""}{etape.precisionVideo ? ` · ${etape.precisionVideo}` : ""}</span>
                      <Badge ton={etape.videoLimiteLe && etape.videoLimiteLe < new Date() && etape.statutVideo !== "TERMINE" ? "cap" : "gris"}>
                        Délai 48 h{etape.videoLimiteLe ? ` · ${formatJour(etape.videoLimiteLe)}` : ""}
                      </Badge>
                    </div>
                  </div>
                  {etape.videoLien ? (
                    <a href={etape.videoLien} target="_blank" rel="noreferrer" className="text-xs font-semibold text-desk underline break-all">
                      Voir le lien vidéo : {etape.videoLien}
                    </a>
                  ) : (
                    <p className="text-xs text-ink/45">Lien pas encore déposé.</p>
                  )}
                  {saisie ? (
                    <div className="grid gap-2">
                      <Formulaire action={marquerStatutVideo} submit="Enregistrer le statut" succes="Statut vidéo enregistré" className="grid gap-2 sm:grid-cols-2">
                        <input type="hidden" name="etapeId" value={etape.id} />
                        <Champ label="Statut">
                          <select className="champ" name="statutVideo" defaultValue={etape.statutVideo ?? ""}>
                            <option value="">Non renseigné</option>
                            {statutsVideo().map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                          </select>
                        </Champ>
                        <Champ label="Précision si autre">
                          <input className="champ" name="precisionVideo" defaultValue={etape.precisionVideo ?? ""} placeholder="Autre statut" />
                        </Champ>
                      </Formulaire>
                      <Formulaire action={enregistrerVideoLien} submit="Enregistrer le lien" succes="Lien vidéo enregistré" className="grid gap-2">
                        <input type="hidden" name="etapeId" value={etape.id} />
                        <Champ label="Lien de la vidéo (Drive, YouTube, TikTok…)">
                          <input className="champ" type="url" name="videoLien" defaultValue={etape.videoLien ?? ""} placeholder="https://" />
                        </Champ>
                      </Formulaire>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </article>
        );
      })()}

      {dossier.procedure.code === "RP" && (voitTout || surEtapeTcf || aLeRole(user, "COACH_RP", "ASSISTANTE_ADMINISTRATIVE", "INFORMATICIEN_VISA")) ? (
          <article className="carte grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Suivi TCF &amp; Coaching</h2>
              <div className="flex flex-wrap items-center gap-1.5">
                {dossier.tcfPretEtapeSuivante ? <Badge ton="vert" point>Prêt pour l&apos;étape suivante TCF</Badge> : null}
                {dossier.evaluationTcfStatut === "REFUS" ? <Badge ton="cap">Évaluation : Refus</Badge> : dossier.evaluationTcfStatut === "VALIDE" ? <Badge ton="vert">Évaluation : Validé</Badge> : null}
              </div>
            </div>
            {dossier.observationAssistante && (voitTout || surEtapeTcf || aLeRole(user, "ASSISTANTE_ADMINISTRATIVE", "COACH_RP")) ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm">
                <p className="text-xs font-semibold text-amber-900">Relance / observation privée pour l&apos;assistante</p>
                <p className="mt-1 text-ink">{dossier.observationAssistante}</p>
              </div>
            ) : null}
            {!lectureSeule && (voitTout || surEtapeTcf || aLeRole(user, "COACH_RP", "INFORMATICIEN_VISA")) ? (
              <Formulaire action={enregistrerSuiviTcf} submit="Enregistrer le suivi TCF" succes="Suivi TCF mis à jour" reinitialiser={false} className="grid gap-3">
                <input type="hidden" name="dossierId" value={dossier.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Champ label="Évaluation de profil (Coach TCF)">
                    <select className="champ" name="evaluationTcfStatut" defaultValue={dossier.evaluationTcfStatut ?? ""}>
                      <option value="">En attente</option>
                      <option value="VALIDE">Profil validé</option>
                      <option value="REFUS">Refus</option>
                    </select>
                  </Champ>
                  <label className="flex items-center gap-2 self-end rounded-xl bg-paper px-3 py-2.5 text-sm cursor-pointer">
                    <input type="checkbox" name="tcfPretEtapeSuivante" value="oui" defaultChecked={dossier.tcfPretEtapeSuivante} className="size-4 accent-desk" />
                    <span className="font-medium">Client prêt pour l&apos;étape suivante TCF</span>
                  </label>
                </div>
                <Champ label="Relance / observation privée à l'assistante" aide="Visible uniquement par l'assistante (et vous).">
                  <textarea className="champ" name="observationAssistante" rows={2} defaultValue={dossier.observationAssistante ?? ""} placeholder="Message privé ou relance à l'attention de l'assistante…" />
                </Champ>
              </Formulaire>
            ) : null}
          </article>
        ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="grid gap-6 self-start">
          {courante ? (
            <article className={`carte overflow-hidden p-0 ${enRetard ? "ring-2 ring-cap/20" : ""}`}>
              <div className={`flex flex-wrap items-start justify-between gap-3 px-6 py-5 ${enRetard ? "bg-cap/[0.04]" : "bg-edu/[0.08]"}`}>
                <div>
                  <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">
                    {numeros.get(courante.id) === "Contrat" ? "Étape contrat en cours" : `Étape ${numeros.get(courante.id)} en cours`}
                  </p>
                  <h2 className="mt-0.5 text-xl font-bold">{courante.titre}</h2>
                  {titreVideoEtape(courante) ? <p className="mt-1 text-sm font-semibold text-desk">{titreVideoEtape(courante)}</p> : null}
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink/65">
                    <UserRound size={15} />
                    {responsable ? (
                      <>
                        {nomComplet(responsable)}
                        <span className="text-ink/45">· {labelRolesCompte(responsable.role, responsable.autresRoles)}</span>
                      </>
                    ) : (
                      <span className="font-semibold text-cap">Aucun responsable · la direction est alertée</span>
                    )}
                    {courante.delegation ? <Badge ton="desk">Délégation</Badge> : null}
                    <span className="text-ink/35">·</span>
                    <span className="text-ink/50">Étape : {labelRoles(rolesDeLEtape(courante))}</span>
                  </p>
                </div>
                <Badge ton={enRetard ? "cap" : "gris"}>
                  {enRetard ? <AlarmClock size={13} /> : <Clock size={13} />} {delaiTexte(courante.limiteLe)}
                </Badge>
              </div>

              {courante.choixEcole && !ecoleRetenue && !lectureSeule ? (
                <a href="#ecoles" className="flex items-center gap-2 border-b border-mission/15 bg-mission/[0.07] px-6 py-2.5 text-sm font-medium text-[#a35a12] hover:bg-mission/[0.12]">
                  <GraduationCap size={16} /> Pour clôturer cette étape, retenez l'école de l'étudiant dans « Écoles et candidatures ».
                </a>
              ) : null}
              {lectureSeule ? (
                <p className="px-6 py-5 text-sm text-ink/60">L'équipe EduDesk traite cette étape. Vous serez informé par SMS à chaque avancée.</p>
              ) : surEtapeCourante || lectureEtapesGlobale ? (
                <>
                  {!surEtapeCourante && lectureEtapesGlobale ? (
                    <p className="border-b border-ink/10 bg-paper px-6 py-2.5 text-sm text-ink/60">
                      Lecture seule : cette étape est suivie par {labelRoles(rolesDeLEtape(courante)) || "l'équipe"}. Vous pouvez consulter, pas modifier.
                    </p>
                  ) : null}
                  <EtapeCourante
                    etapeId={courante.id}
                    dossierId={dossier.id}
                    taches={courante.taches.filter((tache) => voitTache(user, courante, tache)).map((tache) => ({ id: tache.id, libelle: tache.libelle, obligatoire: tache.obligatoire, faite: tache.faite, peutCocher: peutManipulerTache(user, courante, tache) }))}
                    pieces={courante.pieces.map((piece) => ({ id: piece.id, libelle: piece.libelle, obligatoire: piece.obligatoire, recue: piece.recue, fichier: Boolean(piece.fichierChemin) }))}
                    issues={courante.issues.map((issue) => ({ id: issue.id, libelle: issue.libelle, effet: issue.effet }))}
                    attentePaiement={typeRequis && !paiementPresent ? (courante.acompte === "AUTRE" && courante.acompteLibelle ? courante.acompteLibelle : labelTypePaiement(typeRequis)) : null}
                    ecoleManquante={Boolean(courante.choixEcole && !ecoleRetenue)}
                    peutAgir={surEtapeCourante && peutAgir}
                    peutAgirTaches={surEtapeCourante && peutManipulerTache(user, courante)}
                    peutCloturer={peutCloturer(user, courante)}
                    peutEncaisser={surEtapeCourante && peutEncaisser(user)}
                    peutRevenir={surEtapeCourante && retourAutorise && peutRouvrir(user) && dossier.etapes.some((etape) => etape.rang < courante.rang && etape.statut === "CLOTUREE")}
                    peutAjouter={surEtapeCourante && documentsLibres && peutAgir}
                    finale={!dossier.etapes.some((etape) => etape.rang > courante.rang && etape.statut === "A_VENIR")}
                  />
                </>
              ) : (
                <p className="px-6 py-5 text-sm text-ink/60">
                  Cette étape est suivie par {labelRoles(rolesDeLEtape(courante)) || "l'équipe"}. Elle ne fait pas partie de vos missions : tâches et pièces restent masquées.
                </p>
              )}
            </article>
          ) : (
            <article className="carte">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-ink/5 text-ink/50">
                  {dossier.statut === "RELANCE" ? <Repeat size={20} /> : <CheckCircle2 size={20} />}
                </span>
                <div>
                  <h2 className="text-lg font-bold">{dossier.etapes.every((etape) => etape.statut === "CLOTUREE") ? "Dossier terminé" : STATUTS[dossier.statut]}</h2>
                  <p className="text-sm text-ink/55">{dossier.etapes.every((etape) => etape.statut === "CLOTUREE") ? "Toutes les étapes sont closes. Le dossier ne revient pas en arrière." : "Aucune étape n'est ouverte sur ce dossier."}</p>
                </div>
              </div>
              {dossier.statut === "RELANCE" && !lectureSeule ? (
                <Formulaire action={reorienter} submit="Réorienter vers cette procédure" succes="Nouveau dossier ouvert" className="mt-5 grid gap-3" icone={<Repeat size={16} />}>
                  <input type="hidden" name="dossierId" value={dossier.id} />
                  <Champ label="Nouvelle procédure" aide="Les pièces déjà reçues sont reprises automatiquement.">
                    <select className="champ" name="procedureId" required>
                      {procedures.map((procedure) => (
                        <option key={procedure.id} value={procedure.id}>{procedure.nom}</option>
                      ))}
                    </select>
                  </Champ>
                </Formulaire>
              ) : null}
            </article>
          )}

          {avecEcoles && (voitTout || gereCandidatures || surEtapeEcole) ? (
            <PanneauCandidatures
              dossierId={dossier.id}
              destination={dossier.procedure.destination}
              candidatures={dossier.candidatures}
              ecoles={ecoles}
              peutAgir={gereCandidatures}
            />
          ) : null}

          {!lectureSeule && (lectureEtapes || surMesEtapes) ? (
            <article className="carte" id="documents">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 font-semibold"><FolderOpen size={18} className="text-ink/40" /> Documents du dossier</h2>
                  <p className="mt-0.5 text-xs text-ink/50">
                    {documents.filter((document) => document.fichier).length} fichier(s) · {manquantes} manquant(s)
                    {aVerifier ? <span className="font-semibold text-mission"> · {aVerifier} déposé(s) par le client à vérifier</span> : null}
                    {!voitTout ? <span className="text-ink/40"> · uniquement vos étapes</span> : null}
                  </p>
                </div>
                {manquantes > 0 && peutDemanderIci ? (
                  <Formulaire
                    action={relancerPieces}
                    submit={`Demander les ${manquantes} pièce(s) au client`}
                    succes="Liste des pièces envoyée au client"
                    boutonClassName="bouton-second"
                    icone={<Send size={15} />}
                  >
                    <input type="hidden" name="dossierId" value={dossier.id} />
                  </Formulaire>
                ) : null}
              </div>
              <ListeDocuments documents={documents} vide="Aucun document sur vos étapes pour l'instant." peutJoindre={peutAgir || voitTout} peutSignaler={estProduction(user) || aLeRole(user, "ASSISTANTE_ADMINISTRATIVE") || peutAgir || voitTout} />
              {documentsLibres && etapesAvecModele.some((etape) => etape.statut !== "A_VENIR" && peutPiece(user, etape)) ? (
                <Formulaire action={ajouterDocuments} submit="Ajouter sur cette étape" succes="Documents ajoutés" className="mt-4 grid gap-3 border-t border-ink/10 pt-4">
                  <Champ label="Étape">
                    <select className="champ" name="etapeId" required defaultValue={courante?.id ?? ""}>
                      {etapesAvecModele.filter((etape) => etape.statut !== "A_VENIR" && peutPiece(user, etape)).map((etape) => (
                        <option key={etape.id} value={etape.id}>{etape.titre}{etape.statut === "CLOTUREE" ? " · close" : ""}</option>
                      ))}
                    </select>
                  </Champ>
                  <Champ label="Nature">
                    <select className="champ" name="nature" defaultValue="Dossier">
                      {["Identité", "Cursus", "Financier", "Visa", "Dossier", "Autre"].map((nature) => <option key={nature}>{nature}</option>)}
                    </select>
                  </Champ>
                  <Champ label="Précision si autre"><input className="champ" name="precision" placeholder="Exemple : passeport" /></Champ>
                  <Champ label="Fichiers"><input className="champ" type="file" name="fichiers" multiple required /></Champ>
                </Formulaire>
              ) : null}
            </article>
          ) : null}

          {!lectureSeule && (lectureEtapes || surMesEtapes) && modules.traductions && (dossier.traductions.length > 0 || documents.some((document) => document.fichier)) ? (
            <PanneauTraductions
              traductions={dossier.traductions}
              pieces={documents.filter((document) => document.fichier).map((document) => ({ id: document.id, libelle: document.libelle }))}
              traducteurs={traducteurs}
              peutDemander
            />
          ) : null}

          {!lectureSeule && modules.devis && (peutDevis(user) || dossier.devis.length > 0) ? (
            <PanneauDevis
              dossierId={dossier.id}
              devis={dossier.devis}
              procedure={dossier.procedure}
              emailClient={dossier.client.email}
              peutAgir={peutDevis(user)}
              defauts={await lireDocuments()}
            />
          ) : null}

          <article className="carte">
            <h2 className="mb-4 flex items-center gap-2 font-semibold"><History size={18} className="text-ink/40" /> Historique</h2>
            <LigneHistorique audits={historique.slice(0, 6)} />
            {historique.length > 6 ? (
              <details className="group mt-4">
                <summary className="bouton-fantome w-fit cursor-pointer list-none text-desk">
                  <span className="group-open:hidden">Voir tout l'historique ({historique.length - 6} de plus)</span>
                  <span className="hidden group-open:inline">Masquer l'historique complet</span>
                </summary>
                <div className="mt-4 animate-entree">
                  <LigneHistorique audits={historique.slice(6)} />
                </div>
              </details>
            ) : null}
          </article>
        </div>

        <aside className="grid gap-4 self-start lg:sticky lg:top-24">
          <article className="carte text-sm">
            <h2 className="mb-3 font-semibold">Client</h2>
            <div className="grid gap-2">
              <a href={`tel:${dossier.client.telephone}`} className="flex items-center gap-2 text-ink/75 hover:text-desk">
                <Phone size={15} className="text-ink/40" /> {dossier.client.telephone}
              </a>
              <p className="text-ink/60">{dossier.client.email || "Sans e-mail"}</p>
              <p className="text-ink/60">Partenaire : {dossier.client.partenaire?.nom ?? "aucun"}</p>
            </div>
            {courrier && contexteCourrier.length > 0 ? (
              <EcrireCourrier clientId={dossier.client.id} email={courrier.email} contextes={contexteCourrier} className="mt-4 w-full" />
            ) : null}
            <Link href={`/clients/${dossier.client.id}`} className="bouton-second mt-4 w-full">
              Voir la fiche client
            </Link>
            {!lectureSeule ? (
              <div className="mt-4 border-t border-ink/[0.06] pt-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-ink/45 uppercase">
                  <KeyRound size={13} /> Code de suivi client
                </p>
                {dossier.codeSuivi ? (
                  <>
                    <p className="mt-1.5 font-mono text-lg font-bold tracking-[0.2em]">{dossier.codeSuivi}</p>
                    <p className="text-xs text-ink/50">
                      {suiviOuvert
                        ? "Le client suit son dossier sur la page « /suivi » avec ce code. L'évolution de la procédure lui est envoyée par e-mail."
                        : "Le suivi par lien est désactivé : ce code n'ouvre plus la page. L'évolution de la procédure part par e-mail."}
                    </p>
                    {suiviOuvert ? (
                      <Formulaire
                        action={renvoyerCodeSuivi}
                        submit="Renvoyer par MAIL"
                        succes="Code de suivi renvoyé par e-mail"
                        boutonClassName="bouton-second mt-3 w-full"
                        icone={<Mail size={15} />}
                      >
                        <input type="hidden" name="dossierId" value={dossier.id} />
                      </Formulaire>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-1.5 text-xs text-ink/55">
                    Envoyé automatiquement par MAIL à l'ouverture formelle du dossier, dès la signature du contrat et l'encaissement de l'acompte.
                  </p>
                )}
              </div>
            ) : null}
          </article>

          {finance ? (
            <article className="carte">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><Wallet size={18} className="text-ink/40" /> Paiements</h2>
              <div className="grid gap-1.5 rounded-xl bg-paper p-3.5 text-sm">
                <p className="flex justify-between"><span className="text-ink/60">Convenu</span><span className="font-semibold tabular-nums">{convenu ? franc(convenu) : "Non fixé"}</span></p>
                <p className="flex justify-between"><span className="text-ink/60">Payé</span><span className="font-semibold tabular-nums text-vert"><Montant valeur={totalPaye} /></span></p>
                <p className="flex justify-between border-t border-ink/[0.06] pt-1.5">
                  <span className="text-ink/60">Reste à payer</span>
                  <span className={`font-bold tabular-nums ${resteAPayer > 0 ? "text-cap" : "text-vert"}`}>{franc(resteAPayer)}</span>
                </p>
                {convenu > 0 ? <div className="mt-1"><Progression valeur={(totalPaye / convenu) * 100} ton={resteAPayer ? "desk" : "vert"} /></div> : null}
              </div>
              {courante?.taches.some((tache) => /frais de visa/i.test(tache.libelle)) ? (
                <p className="mt-3 text-xs text-ink/60">Frais de visa, responsable commerciale : <Montant valeur={fraisVisa} />.</p>
              ) : null}
              {typeRequis && !paiementPresent ? (
                <p className="mt-3 rounded-xl bg-edu/15 px-3 py-2 text-xs font-medium">Cette étape attend : {courante?.acompte === "AUTRE" && courante.acompteLibelle ? courante.acompteLibelle : labelTypePaiement(typeRequis)}.</p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {peutEncaisser(user) ? (
                  <Tiroir
                    label="Encaisser"
                    icone={<Wallet size={16} />}
                    titre="Nouvel encaissement"
                    description={`${nomComplet(dossier.client)} · ${dossier.reference}`}
                    ouvertParDefaut={nouveau === "encaissement"}
                  >
                    <Formulaire action={encaisser} submit="Enregistrer l'encaissement" succes="Encaissement enregistré, facture générée" className="grid gap-4">
                      <input type="hidden" name="dossierId" value={dossier.id} />
                      <Champ label="Nature du paiement">
                        <select className="champ" name="type" defaultValue={typeRequis ?? "AUTRE"}>
                          {TYPES_PAIEMENT.map((type) => (
                            <option key={type.value} value={type.value}>{type.label}</option>
                          ))}
                        </select>
                      </Champ>
                      <Champ
                        label="Montant (F CFA)"
                        aide={typeRequis === "ACOMPTE_SCOLARITE" && ecoleRetenue?.fraisXof ? `Frais de scolarité de ${ecoleRetenue.nom} : ${franc(ecoleRetenue.fraisXof)} par an.` : undefined}
                      >
                        <input
                          className="champ text-lg font-semibold"
                          name="montant"
                          inputMode="numeric"
                          placeholder="150 000"
                          defaultValue={(typeRequis === "ACOMPTE_SCOLARITE" && ecoleRetenue?.fraisXof) || resteAPayer || ""}
                          required
                        />
                      </Champ>
                      <Choix label="Moyen de paiement" name="mode" options={MODES} colonnes={4} />
                      <Champ label="Référence du reçu">
                        <input className="champ" name="referenceExterne" placeholder="Facultatif" />
                      </Champ>
                      <Champ label="Date">
                        <input className="champ" type="date" name="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
                      </Champ>
                    </Formulaire>
                  </Tiroir>
                ) : null}
                {peutModifierMontant(user) ? (
                  <>
                    <Tiroir label="Montant convenu" variante="second" titre="Montant convenu" description="Prix total facturé au client pour ce dossier.">
                      <Formulaire action={modifierMontantConvenu} submit="Enregistrer" succes="Montant convenu mis à jour" reinitialiser={false}>
                        <input type="hidden" name="dossierId" value={dossier.id} />
                        <Champ label="Montant (F CFA)" aide={`Tarif de la procédure : ${franc(dossier.procedure.tarifXof)}`}>
                          <input className="champ" name="montantConvenu" inputMode="numeric" defaultValue={convenu || ""} />
                        </Champ>
                      </Formulaire>
                    </Tiroir>
                    <Tiroir label="Détail tarifs" variante="second" titre="Détail des montants du dossier" description="Distinguez les frais de procédure, les honoraires de service et l'acompte.">
                      <Formulaire action={enregistrerTarifsDossier} submit="Enregistrer les montants" succes="Montants mis à jour" reinitialiser={false} className="grid gap-3">
                        <input type="hidden" name="dossierId" value={dossier.id} />
                        <Champ label="1. Frais de procédure (F CFA)">
                          <input className="champ" name="fraisProcedureXof" inputMode="numeric" defaultValue={dossier.fraisProcedureXof ?? ""} placeholder="Ex : 250000" />
                        </Champ>
                        <Champ label="2. Honoraires de service (F CFA)">
                          <input className="champ" name="honorairesXof" inputMode="numeric" defaultValue={dossier.honorairesXof ?? ""} placeholder="Ex : 500000" />
                        </Champ>
                        <Champ label="3. Acompte convenu (F CFA)">
                          <input className="champ" name="acomptePrevuXof" inputMode="numeric" defaultValue={dossier.acomptePrevuXof ?? ""} placeholder="Ex : 150000" />
                        </Champ>
                      </Formulaire>
                    </Tiroir>
                  </>
                ) : null}
              </div>
              {dossier.fraisProcedureXof != null || dossier.honorairesXof != null || dossier.acomptePrevuXof != null ? (
                <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-paper p-3 text-xs">
                  <div>
                    <dt className="text-ink/50">Frais de procédure</dt>
                    <dd className="font-semibold tabular-nums">{dossier.fraisProcedureXof != null ? franc(dossier.fraisProcedureXof) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-ink/50">Honoraires</dt>
                    <dd className="font-semibold tabular-nums">{dossier.honorairesXof != null ? franc(dossier.honorairesXof) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-ink/50">Acompte</dt>
                    <dd className="font-semibold tabular-nums">{dossier.acomptePrevuXof != null ? franc(dossier.acomptePrevuXof) : "—"}</dd>
                  </div>
                </dl>
              ) : null}
              {modules.factures && dossier.factures.length ? (
                <ul className="mt-4 grid gap-2 text-sm">
                  {dossier.factures.map((facture) => {
                    const regle = facture.reglements.reduce((somme, reglement) => somme + reglement.montant, 0);
                    const etat = etatFacture({ montant: facture.montant, regle, annuleeLe: facture.annuleeLe, echeanceLe: facture.echeanceLe });
                    return (
                      <li key={facture.id}>
                        <Link href={`/facturation/factures/${facture.id}`} className="flex items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2.5 hover:bg-desk/[0.06]">
                          <span className="min-w-0">
                            <span className="block font-semibold">{facture.numero}</span>
                            <span className="block truncate text-xs text-ink/50">{franc(facture.montant)}{regle && !facture.annuleeLe ? ` · réglé ${franc(regle)}` : ""}</span>
                          </span>
                          <Badge ton={etat.ton}>{etat.label}</Badge>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <ul className="mt-4 grid gap-2 text-sm">
                {dossier.paiements.map((paiement) => (
                  <li key={paiement.id} className="flex items-center justify-between gap-2 rounded-xl border border-ink/[0.06] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="font-semibold tabular-nums"><Montant valeur={paiement.montant} /></p>
                      <p className="truncate text-xs text-ink/50">{labelTypePaiement(paiement.type)} · {labelMode(paiement.mode)} · {formatJour(paiement.dateEncaissement)}</p>
                    </div>
                    {modules.factures && (paiement.facture || paiement.factureReglee) ? (
                      <Link className="bouton-fantome shrink-0 text-desk" href={`/facturation/factures/${(paiement.facture ?? paiement.factureReglee)!.id}`} title="Voir la facture">
                        <Receipt size={15} />
                      </Link>
                    ) : null}
                  </li>
                ))}
                {dossier.paiements.length === 0 ? <li className="text-center text-xs text-ink/45">Aucun encaissement pour l'instant.</li> : null}
              </ul>
            </article>
          ) : null}

          {courante && !lectureSeule && peutPiloter(user, dossier.procedure.pilotageIds) ? (
            <article className="carte grid gap-4">
              <h2 className="flex items-center gap-2 font-semibold"><AlarmClock size={18} className="text-ink/40" /> Pilotage de l'étape</h2>
              <Formulaire action={modifierLimite} submit="Changer l'échéance" succes="Échéance mise à jour" boutonClassName="bouton-second">
                <input type="hidden" name="etapeId" value={courante.id} />
                <Champ label="Nouvelle échéance">
                  <input className="champ" type="datetime-local" name="limite" />
                </Champ>
              </Formulaire>
              <Formulaire action={reaffecter} submit="Réaffecter / Déléguer" succes="Étape réaffectée, les personnes sont prévenues" boutonClassName="bouton-second">
                  <input type="hidden" name="etapeId" value={courante.id} />
                  <Champ label="Confier / déléguer l'étape à (plusieurs choix possibles)" aide={`Profils de l'étape : ${labelRoles(rolesDeLEtape(courante)) || "aucun"}. Un autre profil sera traité comme délégation.`}>
                    <div className="grid max-h-48 gap-1.5 overflow-y-auto rounded-xl border border-ink/10 p-2.5 text-sm">
                      {([...utilisateurs].sort((a, b) => {
                        const roles = rolesDeLEtape(courante);
                        const score = (item: typeof a) => (chargeEtape(item, roles) ? 0 : 1);
                        return score(a) - score(b) || nomComplet(a).localeCompare(nomComplet(b), "fr");
                      })).map((item) => {
                        const selectionnes = new Set(
                          courante.deleguesIds
                            ? courante.deleguesIds.split(",").filter(Boolean)
                            : courante.responsableId
                              ? [courante.responsableId]
                              : [],
                        );
                        const surRole = chargeEtape(item, rolesDeLEtape(courante));
                        return (
                          <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-paper">
                            <input type="checkbox" name="userId" value={item.id} defaultChecked={selectionnes.has(item.id)} className="h-4 w-4 accent-desk" />
                            <span className="truncate">
                              {nomComplet(item)} · <span className="text-xs text-ink/55">{labelRolesCompte(item.role, item.autresRoles)}</span>
                              {!surRole ? <span className="text-xs text-cap"> · hors rôle</span> : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </Champ>
                </Formulaire>
              {courante.taches.length ? (
                <div className="grid gap-2 border-t border-ink/10 pt-3">
                  <p className="text-sm font-semibold">Attribution des tâches</p>
                  {courante.taches.map((tache) => {
                    const choisis = new Set((tache.assigneIds ?? "").split(",").filter(Boolean));
                    const eligibles = utilisateurs.filter((item) => chargeEtape(item, rolesDeLEtape(courante)) || item.id === courante.responsableId);
                    return (
                      <FormAction key={tache.id} action={attribuerTache} succes="Tâche attribuée" className="grid gap-2">
                        <input type="hidden" name="tacheId" value={tache.id} />
                        <p className="text-sm">{tache.libelle}</p>
                        <div className="grid max-h-32 gap-1 overflow-y-auto text-sm">
                          {eligibles.map((item) => (
                            <label key={item.id} className="flex items-center gap-2">
                              <input type="checkbox" name="assigneId" value={item.id} defaultChecked={choisis.has(item.id)} className="accent-desk" />
                              {nomComplet(item)}
                            </label>
                          ))}
                        </div>
                        <BoutonEnvoi className="bouton-second">Attribuer</BoutonEnvoi>
                      </FormAction>
                    );
                  })}
                </div>
              ) : null}
              <FormAction action={definirClotureEtape} succes="Personnes autorisées à clôturer mises à jour" className="grid gap-2 border-t border-ink/10 pt-3">
                <input type="hidden" name="etapeId" value={courante.id} />
                <Champ label="Personnes autorisées à clôturer" aide="Si personne n'est cochée, les rôles de clôture de la procédure s'appliquent.">
                  <div className="grid max-h-32 gap-1 overflow-y-auto text-sm">
                    {utilisateurs.filter((item) => chargeEtape(item, rolesClotureDeLEtape(courante)) || chargeEtape(item, rolesDeLEtape(courante))).map((item) => (
                      <label key={item.id} className="flex items-center gap-2">
                        <input type="checkbox" name="clotureId" value={item.id} defaultChecked={(courante.clotureIds ?? "").split(",").includes(item.id)} className="accent-desk" />
                        {nomComplet(item)}
                      </label>
                    ))}
                  </div>
                </Champ>
                <BoutonEnvoi className="bouton-second">Enregistrer la clôture</BoutonEnvoi>
              </FormAction>
              <Formulaire action={relancerResponsable} submit="Relancer le responsable" succes="Relance envoyée" boutonClassName="bouton-second" className="grid gap-2 border-t border-ink/10 pt-3">
                <input type="hidden" name="etapeId" value={courante.id} />
                <Champ label="Message de relance (optionnel)">
                  <input className="champ" name="message" placeholder="Ex. Merci de traiter en priorité" />
                </Champ>
                <label className="flex items-center gap-2 text-xs font-medium text-cap">
                  <input type="checkbox" name="urgent" className="h-4 w-4 accent-cap" />
                  Relance urgente (envoie aussi un SMS)
                </label>
              </Formulaire>
            </article>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
