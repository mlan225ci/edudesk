import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { cleMois, moisDepuisCle, nomComplet } from "@/lib/format";
import { STATUTS, labelCategorie, labelMode, labelSource, labelTypePaiement } from "@/lib/labels";
import { masqueChiffres, voitCompta, voitDepenses, voitFinance, voitPartenaires, voitRapports } from "@/server/permissions";
import { getUser } from "@/server/session";
import { lirePeriode } from "@/server/statistiques";

type Ligne = (string | number | null | undefined)[];

function csv(entetes: string[], lignes: Ligne[]) {
  const cellule = (valeur: string | number | null | undefined) => {
    const texte = valeur == null ? "" : String(valeur);
    return /[;"\n\r]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte;
  };
  return "\uFEFF" + [entetes, ...lignes].map((ligne) => ligne.map(cellule).join(";")).join("\r\n");
}

const jour = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : "");
const jourSage = (date: Date) => {
  const [annee, mois, jourMois] = date.toISOString().slice(0, 10).split("-");
  return `${jourMois}/${mois}/${annee}`;
};

export async function GET(request: Request, context: { params: Promise<{ type: string }> }) {
  const user = await getUser();
  if (!user || user.role === "PARTENAIRE") return new NextResponse("Non autorise", { status: 401 });
  const masquer = masqueChiffres(user);
  const chiffre = (valeur: number | null | undefined) => (masquer ? "••••" : valeur ?? "");
  const { type } = await context.params;
  const parametres = new URL(request.url).searchParams;
  const bornes = parametres.get("periode")
    ? lirePeriode(parametres.get("periode") ?? undefined, parametres.get("cle") ?? undefined)
    : lirePeriode("mois", cleMois(moisDepuisCle(parametres.get("mois") ?? undefined)));
  const periode = { gte: bornes.debut, lt: bornes.fin };
  let contenu: string;

  if (type === "paiements") {
    if (!voitFinance(user) && !masquer) return new NextResponse("Non autorise", { status: 403 });
    const paiements = await prisma.paiement.findMany({
      where: { dateEncaissement: periode },
      include: { client: true, dossier: true, facture: true, factureReglee: true },
      orderBy: { dateEncaissement: "asc" },
    });
    contenu = csv(
      ["Date", "Numéro", "Facture", "Client", "Dossier", "Type", "Moyen", "Précision", "Référence", "Montant XOF"],
      paiements.map((p) => [
        jour(p.dateEncaissement), p.numero, (p.facture ?? p.factureReglee)?.numero, nomComplet(p.client), p.dossier.reference,
        labelTypePaiement(p.type), labelMode(p.mode), p.precision, p.referenceExterne, chiffre(p.montant),
      ]),
    );
  } else if (type === "depenses") {
    if (!voitDepenses(user) && !voitRapports(user) && !masquer) return new NextResponse("Non autorise", { status: 403 });
    const depenses = await prisma.depense.findMany({ where: { date: periode }, include: { partenaire: true }, orderBy: { date: "asc" } });
    contenu = csv(
      ["Date", "Numéro", "Catégorie", "Motif", "Fournisseur", "Partenaire", "Moyen", "Référence", "Montant XOF"],
      depenses.map((d) => [
        jour(d.date), d.numero, labelCategorie(d.categorie), d.libelle, d.fournisseur, d.partenaire?.nom, labelMode(d.mode), d.reference, chiffre(d.montant),
      ]),
    );
  } else if (type === "ecritures") {
    if (!voitCompta(user) && !masquer) return new NextResponse("Non autorise", { status: 403 });
    const ecritures = await prisma.ecriture.findMany({
      where: { date: periode },
      orderBy: [{ date: "asc" }, { journal: "asc" }, { id: "asc" }],
      include: {
        paiement: {
          select: {
            numero: true,
            referenceExterne: true,
            client: { select: { prenom: true, nom: true } },
            facture: { select: { numero: true, echeanceLe: true } },
            factureReglee: { select: { numero: true, echeanceLe: true } },
          },
        },
        depense: { select: { numero: true, reference: true, fournisseur: true } },
      },
    });
    const factureIds = [...new Set(ecritures.flatMap((ecriture) => (ecriture.factureId ? [ecriture.factureId] : [])))];
    const facturesLiees = factureIds.length
      ? await prisma.facture.findMany({ where: { id: { in: factureIds } }, select: { id: true, numero: true, echeanceLe: true } })
      : [];
    const parFacture = new Map(facturesLiees.map((facture) => [facture.id, facture]));
    contenu = csv(
      ["Code journal", "Date d'écriture", "N°pièce", "N°facture", "Référence", "Compte générale", "compte tiers", "Libéllé écriture", "Date déchéance", "Montant debit", "Montant credit"],
      ecritures.map((ecriture) => {
        const facture = (ecriture.factureId ? parFacture.get(ecriture.factureId) : undefined) ?? ecriture.paiement?.facture ?? ecriture.paiement?.factureReglee ?? null;
        return [
          ecriture.journal,
          jourSage(ecriture.date),
          ecriture.paiement?.numero ?? ecriture.depense?.numero ?? "",
          facture?.numero ?? "",
          ecriture.paiement?.referenceExterne ?? ecriture.depense?.reference ?? "",
          ecriture.compte,
          ecriture.paiement ? nomComplet(ecriture.paiement.client) : ecriture.depense?.fournisseur ?? "",
          ecriture.libelle,
          facture?.echeanceLe ? jourSage(facture.echeanceLe) : "",
          ecriture.debit ? chiffre(ecriture.debit) : "",
          ecriture.credit ? chiffre(ecriture.credit) : "",
        ];
      }),
    );
  } else if (type === "dossiers") {
    const dossiers = await prisma.dossier.findMany({
      include: { client: true, procedure: true, paiements: { select: { montant: true } } },
      orderBy: { ouvertLe: "asc" },
    });
    const finance = voitFinance(user) || masquer;
    contenu = csv(
      ["Référence", "Ouvert le", "Client", "Téléphone", "Procédure", "Destination", "Statut", ...(finance ? ["Convenu XOF", "Payé XOF", "Reste XOF"] : [])],
      dossiers.map((d) => {
        const convenu = d.montantConvenu ?? d.procedure.tarifXof;
        const paye = d.paiements.reduce((somme, p) => somme + p.montant, 0);
        return [
          d.reference, jour(d.ouvertLe), nomComplet(d.client), d.client.telephone, d.procedure.nom, d.procedure.destination, STATUTS[d.statut],
          ...(finance ? [chiffre(convenu), chiffre(paye), chiffre(Math.max(convenu - paye, 0))] : []),
        ];
      }),
    );
  } else if (type === "clients") {
    const clients = await prisma.client.findMany({
      where: { archiveLe: null },
      include: { partenaire: true, responsable: { select: { prenom: true, nom: true } }, _count: { select: { dossiers: true } } },
      orderBy: { nom: "asc" },
    });
    contenu = csv(
      ["Nom", "Prénom", "Téléphone", "E-mail", "Pays visé", "Responsable", "Partenaire", "Dossiers", "Créé le"],
      clients.map((c) => [c.nom, c.prenom, c.telephone, c.email, c.paysVise, c.responsable ? `${c.responsable.prenom} ${c.responsable.nom}` : "", c.partenaire?.nom, chiffre(c._count.dossiers), jour(c.creeLe)]),
    );
  } else if (type === "partenaires") {
    if (!voitPartenaires(user) && !masquer) return new NextResponse("Non autorise", { status: 403 });
    const recherche = (parametres.get("q") ?? "").trim().toLocaleLowerCase("fr");
    const statutFiltre = parametres.get("statut") ?? "";
    const partenaires = await prisma.partenaire.findMany({
      orderBy: { nom: "asc" },
      include: { clients: { include: { dossiers: { select: { statut: true, procedure: { select: { commissionXof: true } } } } } } },
    });
    const visibles = partenaires.filter((partenaire) => {
      if (statutFiltre && partenaire.statut !== statutFiltre) return false;
      if (!recherche) return true;
      return [partenaire.nom, partenaire.telephone, partenaire.email, partenaire.convention, partenaire.type].some((valeur) => valeur?.toLocaleLowerCase("fr").includes(recherche));
    });
    contenu = csv(
      ["Nom", "Type", "Téléphone", "E-mail", "Convention", "Statut", "Dossiers", "Commissions XOF"],
      visibles.map((partenaire) => {
        const dossiers = partenaire.clients.flatMap((client) => client.dossiers).filter((dossier) => dossier.statut !== "REORIENTE");
        const commissions = dossiers.reduce((somme, dossier) => somme + dossier.procedure.commissionXof, 0);
        return [partenaire.nom, partenaire.type, partenaire.telephone, partenaire.email, partenaire.convention, partenaire.statut, dossiers.length, chiffre(commissions)];
      }),
    );
  } else if (type === "prospects") {
    const prospects = await prisma.prospect.findMany({ include: { partenaire: true }, orderBy: { creeLe: "asc" } });
    contenu = csv(
      ["Nom", "Prénom", "Téléphone", "E-mail", "Source", "Partenaire", "Relance", "Converti", "Créé le"],
      prospects.map((p) => [p.nom, p.prenom, p.telephone, p.email, labelSource(p.source), p.partenaire?.nom, jour(p.relanceLe), p.converti ? "Oui" : "Non", jour(p.creeLe)]),
    );
  } else {
    return new NextResponse("Export inconnu", { status: 404 });
  }

  return new NextResponse(contenu, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="edudesk-${type}-${bornes.cle}.csv"`,
    },
  });
}
