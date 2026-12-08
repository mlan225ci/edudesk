import { redirect } from "next/navigation";
import { sessionMasqueChiffres } from "@/server/voile";
import { Montant } from "@/components/montant";
import { BookOpenCheck, CheckCircle2, Download, Landmark, Scale, Search, Smartphone, TriangleAlert, Wallet } from "lucide-react";
import { prisma } from "@/lib/db";
import { cleMois, debutJourAbidjan, debutMois, formatDate, formatJour, nomComplet, xof } from "@/lib/format";
import { COMPTES, JOURNAUX, libelleReglement } from "@/lib/labels";
import { BoutonEnvoi, FormAction, Formulaire } from "@/components/formulaire";
import { Filtres } from "@/components/filtres";
import { Kpi } from "@/components/graphiques";
import { Badge, Champ, EnTete, Vide } from "@/components/ui";
import { Onglets } from "@/components/onglets";
import { corrigerMontantPaiement, rapprocher } from "@/server/actions";
import { aLeDroit } from "@/server/acces";
import { requireUser } from "@/server/session";

export const metadata = { title: "Comptabilité" };

const ICONES_TRESORERIE = { "571": Wallet, "521": Landmark, "558": Smartphone, "5581": Smartphone, "5582": Smartphone } as const;
const COMPTES_AFFICHES = ["571", "521", "5581", "5582"] as const;

function bornesPeriode(periode: string) {
  const maintenant = new Date();
  if (periode === "jour") return { gte: debutJourAbidjan(), lt: undefined as Date | undefined, moisExport: cleMois(debutMois(0)) };
  if (periode === "mois_prec") {
    const debut = debutMois(-1);
    const fin = debutMois(0);
    return { gte: debut, lt: fin, moisExport: cleMois(debut) };
  }
  if (periode === "annee") {
    const debut = new Date(Date.UTC(maintenant.getUTCFullYear(), 0, 1));
    return { gte: debut, lt: undefined as Date | undefined, moisExport: cleMois(debutMois(0)) };
  }
  if (periode === "tout") return { gte: undefined as Date | undefined, lt: undefined as Date | undefined, moisExport: cleMois(debutMois(0)) };
  const debut = debutMois(0);
  return { gte: debut, lt: undefined as Date | undefined, moisExport: cleMois(debut) };
}

export default async function ComptabilitePage({
  searchParams,
}: {
  searchParams: Promise<{ periode?: string; vue?: string; journal?: string; q?: string }>;
}) {
  const user = await requireUser();
  const __masque = await sessionMasqueChiffres();
  const franc = (n: number) => (__masque ? "••••" : xof(n));
  if (!(await aLeDroit(user, "comptabilite"))) redirect("/missions");

  const { periode = "mois", vue = "ecritures", journal = "", q = "" } = await searchParams;
  const { gte, lt, moisExport } = bornesPeriode(periode);
  const filtreDate = gte || lt ? { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) } : undefined;
  const recherche = q.trim();

  const whereEcritures = {
    ...(filtreDate ? { date: filtreDate } : {}),
    ...(journal ? { journal } : {}),
    ...(recherche
      ? {
          OR: [
            { libelle: { contains: recherche, mode: "insensitive" as const } },
            { compte: { contains: recherche, mode: "insensitive" as const } },
            { journal: { contains: recherche, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [ecritures, reglements, aRapprocher, aCorriger, tresorerie, balanceBrute, parJournalBrut] = await Promise.all([
    prisma.ecriture.findMany({ where: whereEcritures, orderBy: [{ date: "desc" }, { id: "asc" }], take: 500 }),
    prisma.paiement.aggregate({ where: filtreDate ? { dateEncaissement: filtreDate } : {}, _sum: { montant: true } }),
    prisma.paiement.findMany({ where: { statut: "ENCAISSE" }, orderBy: { creeLe: "desc" }, take: 30, include: { client: true } }),
    prisma.paiement.findMany({ where: filtreDate ? { dateEncaissement: filtreDate } : {}, orderBy: { dateEncaissement: "desc" }, take: 40, include: { client: true } }),
    prisma.ecriture.groupBy({ by: ["compte"], where: { compte: { in: ["571", "521", "558", "5581", "5582"] } }, _sum: { debit: true, credit: true } }),
    prisma.ecriture.groupBy({ by: ["compte"], where: filtreDate ? { date: filtreDate } : {}, _sum: { debit: true, credit: true }, orderBy: { compte: "asc" } }),
    prisma.ecriture.groupBy({ by: ["journal"], where: filtreDate ? { date: filtreDate } : {}, _sum: { debit: true, credit: true }, _count: true, orderBy: { journal: "asc" } }),
  ]);

  const produit = balanceBrute.find((b) => b.compte === "706")?._sum.credit ?? 0;
  const totalReglements = reglements._sum.montant ?? 0;
  const totalDebit = ecritures.reduce((somme, ecriture) => somme + ecriture.debit, 0);
  const totalCredit = ecritures.reduce((somme, ecriture) => somme + ecriture.credit, 0);
  const totalBalanceDebit = balanceBrute.reduce((s, b) => s + (b._sum.debit ?? 0), 0);
  const totalBalanceCredit = balanceBrute.reduce((s, b) => s + (b._sum.credit ?? 0), 0);
  const equilibre = totalBalanceDebit === totalBalanceCredit && produit === totalReglements;

  const soldeDe = (compte: string) => {
    const ligne = tresorerie.find((item) => item.compte === compte);
    return (ligne?._sum.debit ?? 0) - (ligne?._sum.credit ?? 0);
  };
  const soldes = [...COMPTES_AFFICHES, ...(soldeDe("558") !== 0 ? ["558" as const] : [])].map((compte) => ({ compte, solde: soldeDe(compte) }));

  const lien = (p: string, v = vue) => `/comptabilite?periode=${p}&vue=${v}${journal ? `&journal=${encodeURIComponent(journal)}` : ""}${recherche ? `&q=${encodeURIComponent(recherche)}` : ""}`;

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Comptabilité"
        icone={BookOpenCheck}
        description="Ventes en VTE, caisse en CAI, banque en BQ, achats en ACH, opérations diverses en OD, Wave et Orange Money en MNE WAVE / MNE ORANGE."
        actions={
          <a className="bouton-second" href={`/api/export/ecritures?mois=${moisExport}`}>
            <Download size={15} /> Écritures comptables CSV (séparateur : point-virgule)
          </a>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        {soldes.map(({ compte, solde }) => (
          <Kpi key={compte} titre={COMPTES[compte] ?? compte} valeur={solde} format="xof" icone={ICONES_TRESORERIE[compte]} detail={`Compte ${compte}`} ton={solde < 0 ? "cap" : "desk"} />
        ))}
        <Kpi titre="Trésorerie totale" valeur={soldes.reduce((somme, ligne) => somme + ligne.solde, 0)} format="xof" ton="vert" icone={Scale} />
      </div>

      <div className={`flex flex-wrap items-center gap-3 rounded-2xl px-5 py-4 text-sm ${equilibre ? "bg-vert/[0.07]" : "bg-cap/[0.07]"}`}>
        {equilibre ? <CheckCircle2 className="text-vert" size={20} /> : <TriangleAlert className="text-cap" size={20} />}
        <p>
          <span className="font-semibold">{equilibre ? "Contrôle équilibré" : "Écart détecté"}</span>
          <span className="text-ink/60">
            {" "}· règlements encaissés <Montant valeur={totalReglements} /> · produits (706) <Montant valeur={produit} /> · débit <Montant valeur={totalBalanceDebit} /> / crédit <Montant valeur={totalBalanceCredit} />
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Onglets
          actif={lien(periode, vue)}
          onglets={[
            { href: lien("jour"), label: "Jour" },
            { href: lien("mois"), label: "Mois en cours" },
            { href: lien("mois_prec"), label: "Mois précédent" },
            { href: lien("annee"), label: "Année" },
            { href: lien("tout"), label: "Tout" },
          ]}
        />
        <Onglets
          actif={lien(periode, vue)}
          onglets={[
            { href: lien(periode, "ecritures"), label: "Journal des écritures" },
            { href: lien(periode, "balance"), label: "Balance générale" },
            { href: lien(periode, "journaux"), label: "Synthèse par journal" },
          ]}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid gap-3 self-start">
          <h2 className="text-sm font-semibold text-ink/75">Écritures comptables CSV, séparateur : point-virgule</h2>

          {vue === "ecritures" ? (
            <>
              <Filtres className="flex flex-wrap items-center gap-2" action="/comptabilite">
                <input type="hidden" name="periode" value={periode} />
                <input type="hidden" name="vue" value="ecritures" />
                <span className="relative min-w-52 flex-1">
                  <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink/35" />
                  <input className="champ pl-9" name="q" placeholder="Filtrer par libellé ou compte…" defaultValue={recherche} />
                </span>
                <select className="champ w-auto" name="journal" defaultValue={journal}>
                  <option value="">Tous les journaux</option>
                  {Object.entries(JOURNAUX).map(([code, lib]) => (
                    <option key={code} value={code}>{code} · {lib}</option>
                  ))}
                </select>
              </Filtres>

              {ecritures.length === 0 ? (
                <Vide icone={BookOpenCheck} titre="Aucune écriture sur la période" texte="Elles apparaîtront dès le prochain encaissement ou la prochaine dépense." />
              ) : (
                <div className="carte overflow-x-auto p-0">
                  <table className="tableau min-w-[640px]">
                    <thead>
                      <tr>
                        <th className="!pl-5">Date</th>
                        <th>Journal</th>
                        <th>Compte</th>
                        <th>Libellé</th>
                        <th className="text-right">Débit</th>
                        <th className="!pr-5 text-right">Crédit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ecritures.map((ecriture) => (
                        <tr key={ecriture.id}>
                          <td className="!pl-5 whitespace-nowrap text-ink/55">{formatJour(ecriture.date)}</td>
                          <td>
                            <span title={JOURNAUX[ecriture.journal] ?? ecriture.journal}>
                              <Badge ton={ecriture.journal === "ACH" || ecriture.journal === "OD" ? "mission" : ecriture.journal === "AN" ? "gris" : "desk"}>{ecriture.journal}</Badge>
                            </span>
                          </td>
                          <td className="font-mono text-xs" title={COMPTES[ecriture.compte]}>{ecriture.compte}</td>
                          <td className="max-w-72 truncate" title={ecriture.libelle}>{ecriture.libelle}</td>
                          <td className="text-right tabular-nums">{ecriture.debit ? franc(ecriture.debit) : ""}</td>
                          <td className="!pr-5 text-right tabular-nums">{ecriture.credit ? franc(ecriture.credit) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-ink/10 bg-paper/60 font-semibold">
                        <td colSpan={4} className="!pl-5">Total affiché ({ecritures.length} écritures)</td>
                        <td className="text-right tabular-nums">{franc(totalDebit)}</td>
                        <td className="!pr-5 text-right tabular-nums">{franc(totalCredit)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </>
          ) : vue === "balance" ? (
            <div className="carte overflow-x-auto p-0">
              <table className="tableau min-w-[640px]">
                <thead>
                  <tr>
                    <th className="!pl-5">Compte</th>
                    <th>Intitulé</th>
                    <th className="text-right">Total Débit</th>
                    <th className="text-right">Total Crédit</th>
                    <th className="text-right">Solde débiteur</th>
                    <th className="!pr-5 text-right">Solde créditeur</th>
                  </tr>
                </thead>
                <tbody>
                  {balanceBrute.map((ligne) => {
                    const d = ligne._sum.debit ?? 0;
                    const c = ligne._sum.credit ?? 0;
                    const diff = d - c;
                    return (
                      <tr key={ligne.compte}>
                        <td className="!pl-5 font-mono text-xs font-semibold">{ligne.compte}</td>
                        <td>{COMPTES[ligne.compte] ?? "Compte général"}</td>
                        <td className="text-right tabular-nums">{franc(d)}</td>
                        <td className="text-right tabular-nums">{franc(c)}</td>
                        <td className="text-right tabular-nums font-medium">{diff > 0 ? franc(diff) : "—"}</td>
                        <td className="!pr-5 text-right tabular-nums font-medium">{diff < 0 ? franc(-diff) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-ink/10 bg-paper/60 font-semibold">
                    <td colSpan={2} className="!pl-5">Total Balance</td>
                    <td className="text-right tabular-nums">{franc(totalBalanceDebit)}</td>
                    <td className="text-right tabular-nums">{franc(totalBalanceCredit)}</td>
                    <td colSpan={2} className="!pr-5 text-right">
                      {totalBalanceDebit === totalBalanceCredit ? <Badge ton="vert">Équilibrée</Badge> : <Badge ton="cap">Écart</Badge>}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="carte overflow-x-auto p-0">
              <table className="tableau min-w-[560px]">
                <thead>
                  <tr>
                    <th className="!pl-5">Journal</th>
                    <th>Intitulé</th>
                    <th className="text-right">Écritures</th>
                    <th className="text-right">Débit</th>
                    <th className="!pr-5 text-right">Crédit</th>
                  </tr>
                </thead>
                <tbody>
                  {parJournalBrut.map((ligne) => (
                    <tr key={ligne.journal}>
                      <td className="!pl-5"><Badge ton="desk">{ligne.journal}</Badge></td>
                      <td>{JOURNAUX[ligne.journal] ?? ligne.journal}</td>
                      <td className="text-right tabular-nums">{ligne._count}</td>
                      <td className="text-right tabular-nums">{franc(ligne._sum.debit ?? 0)}</td>
                      <td className="!pr-5 text-right tabular-nums">{franc(ligne._sum.credit ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <article className="carte self-start">
          <h2 className="font-semibold">Paiements à rapprocher</h2>
          <p className="mt-0.5 text-xs text-ink/50">Cochez quand le paiement apparaît sur le relevé de la banque, de Wave ou d'Orange Money.</p>
          <div className="mt-4 grid gap-2">
            {aRapprocher.map((paiement) => (
              <FormAction key={paiement.id} action={rapprocher} succes="Paiement rapproché" className="flex items-center justify-between gap-3 rounded-xl border border-ink/[0.06] px-3 py-2.5 text-sm">
                <input type="hidden" name="paiementId" value={paiement.id} />
                <div className="min-w-0">
                  <p className="font-semibold tabular-nums"><Montant valeur={paiement.montant} /> <span className="font-normal text-ink/50">· {libelleReglement(paiement.mode, paiement.precision)}</span></p>
                  <p className="truncate text-xs text-ink/50">{nomComplet(paiement.client)} · {formatDate(paiement.dateEncaissement)}</p>
                </div>
                <BoutonEnvoi className="bouton-second shrink-0 px-3 py-1.5 text-xs" titre="Marquer rapproché">
                  <CheckCircle2 size={14} /> OK
                </BoutonEnvoi>
              </FormAction>
            ))}
            {aRapprocher.length === 0 ? <p className="py-6 text-center text-sm text-ink/50">Tout est rapproché.</p> : null}
          </div>
        </article>
      </div>

      <article className="carte overflow-x-auto p-0">
        <h2 className="px-5 pt-4 font-semibold">Corriger un montant</h2>
        <p className="px-5 pb-3 text-xs text-ink/50">Rectifie le paiement et ses écritures, sans recréer l'opération ni renvoyer le message au client.</p>
        {aCorriger.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-ink/50">Aucun encaissement sur la période.</p>
        ) : (
          <table className="tableau min-w-[720px]">
            <thead>
              <tr>
                <th className="!pl-5">Date</th>
                <th>Pièce</th>
                <th>Client</th>
                <th>Règlement</th>
                <th className="!pr-5 text-right">Montant</th>
              </tr>
            </thead>
            <tbody>
              {aCorriger.map((paiement) => (
                <tr key={paiement.id}>
                  <td className="!pl-5 whitespace-nowrap text-ink/55">{formatJour(paiement.dateEncaissement)}</td>
                  <td className="font-mono text-xs">{paiement.numero}</td>
                  <td>{nomComplet(paiement.client)}</td>
                  <td className="text-ink/60">{libelleReglement(paiement.mode, paiement.precision)}</td>
                  <td className="!pr-5">
                    <Formulaire action={corrigerMontantPaiement} submit="Corriger" succes="Contre-passation enregistrée" reinitialiser={false} className="flex items-end justify-end gap-2">
                      <input type="hidden" name="paiementId" value={paiement.id} />
                      <Champ label="Nouveau montant">
                        <input className="champ w-32 text-right" name="montant" inputMode="numeric" defaultValue={paiement.montant} aria-label={`Montant de ${paiement.numero}`} />
                      </Champ>
                      <Champ label="Motif">
                        <input className="champ w-44" name="motif" required minLength={3} placeholder="Motif obligatoire" aria-label={`Motif de ${paiement.numero}`} />
                      </Champ>
                    </Formulaire>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </article>
    </section>
  );
}
