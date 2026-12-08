import { redirect } from "next/navigation";
import { sessionMasqueChiffres } from "@/server/voile";
import { Montant } from "@/components/montant";
import type { CategorieDepense } from "@prisma/client";
import { Download, Hash, Plus, Receipt, TrendingDown } from "lucide-react";
import { prisma } from "@/lib/db";
import { cleMois, debutMois, formatJour, labelMois, moisDepuisCle, nomComplet, variation, xof } from "@/lib/format";
import { CATEGORIES_DEPENSE, MODES, labelCategorie, labelMode } from "@/lib/labels";
import { BoutonEnvoi, FormAction, Formulaire } from "@/components/formulaire";
import { BarresHorizontales, Kpi, Panneau } from "@/components/graphiques";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ, Choix, EnTete, Info, Vide } from "@/components/ui";
import { annulerDepense, corrigerMontantDepense, creerDepense, payerDepense } from "@/server/actions";
import { DemandesFonds } from "@/app/(bureau)/depenses/fonds";
import { aLeDroit } from "@/server/acces";
import { estLectureSeule, peutAnnulerDepense, voitDepenses, voitFonds } from "@/server/permissions";
import { requireUser } from "@/server/session";
import { Filtres } from "@/components/filtres";

export const metadata = { title: "Dépenses" };

export default async function DepensesPage({ searchParams }: { searchParams: Promise<{ mois?: string; categorie?: string; nouveau?: string; vue?: string }> }) {
  const user = await requireUser();
  const __masque = await sessionMasqueChiffres();
  const franc = (n: number) => (__masque ? "••••" : xof(n));
  const droitDepenses = await aLeDroit(user, "depenses");
  const fonds = voitFonds(user);
  const journal = voitDepenses(user) || (droitDepenses && estLectureSeule(user));
  const params = await searchParams;
  if (params.vue === "fonds") {
    if (!fonds) redirect(journal ? "/depenses" : "/tableau-de-bord");
    return (
      <section className="grid gap-6">
        <EnTete titre="Demandes de fonds" icone={TrendingDown} description="Demandez un fonds pour une réparation ou un achat. La direction ou la comptabilité le valide avant toute dépense." />
        <DemandesFonds user={user} />
      </section>
    );
  }
  if (!journal && fonds) {
    return (
      <section className="grid gap-6">
        <EnTete titre="Demandes de fonds" icone={TrendingDown} description="Demandez un fonds pour une réparation ou un achat. La direction ou la comptabilité le valide avant toute dépense." />
        <DemandesFonds user={user} />
      </section>
    );
  }
  if (!journal) redirect("/tableau-de-bord");
  const debut = moisDepuisCle(params.mois);
  const fin = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + 1, 1));
  const categorie = CATEGORIES_DEPENSE.some((item) => item.value === params.categorie) ? (params.categorie as CategorieDepense) : undefined;
  const precedent = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() - 1, 1));

  const [depenses, partenaires, auteurs, totalPrecedent] = await Promise.all([
    prisma.depense.findMany({
      where: { date: { gte: debut, lt: fin }, ...(categorie ? { categorie } : {}) },
      include: { partenaire: true },
      orderBy: [{ date: "desc" }, { creeLe: "desc" }],
    }),
    prisma.partenaire.findMany({ orderBy: { nom: "asc" } }),
    prisma.user.findMany({ select: { id: true, prenom: true, nom: true } }),
    prisma.depense.aggregate({ where: { date: { gte: precedent, lt: debut } }, _sum: { montant: true } }),
  ]);
  const total = depenses.filter((depense) => !depense.aPayer).reduce((somme, depense) => somme + depense.montant, 0);
  const parCategorie = new Map<string, number>();
  for (const depense of depenses) {
    parCategorie.set(labelCategorie(depense.categorie), (parCategorie.get(labelCategorie(depense.categorie)) ?? 0) + depense.montant);
  }
  const auteur = new Map(auteurs.map((item) => [item.id, nomComplet(item)]));
  const choixMois = Array.from({ length: 12 }, (_, index) => debutMois(-index));
  const annulable = peutAnnulerDepense(user);
  const totalPrec = totalPrecedent._sum.montant ?? 0;
  const plusGros = [...parCategorie.entries()].sort((a, b) => b[1] - a[1])[0];

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Dépenses"
        icone={TrendingDown}
        surTitre={labelMois(debut, true)}
        description="Une dépense réglée crée son écriture. Une demande de fonds validée reste à payer, sans écriture, jusqu'au choix du moyen de paiement. Les salaires, les impôts et les charges passent au journal OD."
        actions={
          <>
            {fonds ? <a className="bouton-second" href="/depenses?vue=fonds">Demandes de fonds</a> : null}
            <a className="bouton-second" href={`/api/export/depenses?mois=${cleMois(debut)}`}>
              <Download size={15} /> Export
            </a>
            <Tiroir label="Nouvelle dépense" icone={<Plus size={16} />} titre="Nouvelle dépense" description="Loyer, salaires, transport, frais…" ouvertParDefaut={params.nouveau === "1"}>
              <Formulaire action={creerDepense} submit="Enregistrer la dépense" succes="Dépense enregistrée" className="grid gap-4">
                <Champ label="Catégorie">
                  <select className="champ" name="categorie" required defaultValue="">
                    <option value="" disabled>Choisir…</option>
                    {CATEGORIES_DEPENSE.map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </Champ>
                <Champ label="Motif" aide="Si la catégorie est Autre, décrivez la nature."><input className="champ" name="libelle" placeholder="Ex. Loyer d'octobre" required /></Champ>
                <Champ label="Montant (F CFA)"><input className="champ text-lg font-semibold" name="montant" inputMode="numeric" placeholder="0" required /></Champ>
                <Choix label="Payé par" name="mode" options={MODES} colonnes={4} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Champ label="Bénéficiaire"><input className="champ" name="fournisseur" placeholder="Fournisseur…" /></Champ>
                  <Champ label="N° de pièce"><input className="champ" name="reference" placeholder="Reçu, facture…" /></Champ>
                </div>
                <Champ label="Partenaire concerné" aide="Pour une commission versée à un partenaire.">
                  <select className="champ" name="partenaireId" defaultValue="">
                    <option value="">Aucun</option>
                    {partenaires.map((partenaire) => (
                      <option key={partenaire.id} value={partenaire.id}>{partenaire.nom}</option>
                    ))}
                  </select>
                </Champ>
                <Champ label="Date"><input className="champ" type="date" name="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></Champ>
              </Formulaire>
            </Tiroir>
          </>
        }
      />

      <Filtres className="flex flex-wrap gap-2" action="/depenses">
        <select className="champ w-auto capitalize" name="mois" defaultValue={cleMois(debut)}>
          {choixMois.map((item) => (
            <option key={cleMois(item)} value={cleMois(item)}>{labelMois(item, true)}</option>
          ))}
        </select>
        <select className="champ w-auto" name="categorie" defaultValue={categorie ?? ""}>
          <option value="">Toutes les catégories</option>
          {CATEGORIES_DEPENSE.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
      </Filtres>

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi titre="Total du mois" valeur={total} format="xof" ton="mission" icone={TrendingDown} evolution={variation(total, totalPrec)} inverse detail={`vs ${franc(totalPrec)} le mois précédent`} />
        <Kpi titre="Pièces saisies" valeur={depenses.length} icone={Hash} />
        <Kpi titre="Premier poste" valeur={plusGros ? plusGros[0] : "—"} detail={plusGros ? franc(plusGros[1]) : undefined} icone={Receipt} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {depenses.length === 0 ? (
          <Vide icone={Receipt} titre="Aucune dépense sur cette période" texte="Utilisez « Nouvelle dépense » pour enregistrer une sortie d'argent." />
        ) : (
          <div className="carte overflow-x-auto p-0 self-start">
            <table className="tableau min-w-[640px]">
              <thead>
                <tr>
                  <th className="!pl-5">Date</th>
                  <th>Motif</th>
                  <th>Catégorie</th>
                  <th>Moyen</th>
                  <th className="text-right">Montant</th>
                  {annulable ? <th className="!pr-5" /> : null}
                </tr>
              </thead>
              <tbody>
                {depenses.map((depense) => (
                  <tr key={depense.id}>
                    <td className="!pl-5 whitespace-nowrap text-ink/60">{formatJour(depense.date)}</td>
                    <td>
                      <p className="font-medium">{depense.libelle}</p>
                      <p className="text-xs text-ink/45">
                        {[depense.numero, depense.fournisseur, depense.partenaire?.nom, depense.reference, auteur.get(depense.saisiParId)].filter(Boolean).join(" · ")}
                      </p>
                    </td>
                    <td><Badge ton="gris">{labelCategorie(depense.categorie)}</Badge></td>
                    <td className="text-ink/60">{depense.aPayer ? <Badge ton="mission">À payer</Badge> : labelMode(depense.mode)}</td>
                    <td className="text-right font-semibold tabular-nums"><Montant valeur={depense.montant} /></td>
                    {annulable ? (
                      <td className="!pr-5 text-right">
                        <div className="flex justify-end gap-1">
                          {depense.aPayer ? (
                            <Tiroir label="Régler" titre={`Régler ${depense.numero}`} description="L'écriture n'est passée qu'avec le moyen de paiement choisi.">
                              <Formulaire action={payerDepense} submit="Passer l'écriture" succes="Dépense réglée" className="grid gap-4">
                                <input type="hidden" name="depenseId" value={depense.id} />
                                <Champ label="Moyen de paiement">
                                  <select className="champ" name="mode" required defaultValue="ESPECES">
                                    {MODES.filter((mode) => mode.value !== "MOBILE_MONEY").map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
                                  </select>
                                </Champ>
                                <Champ label="Date"><input className="champ" type="date" name="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></Champ>
                              </Formulaire>
                            </Tiroir>
                          ) : (
                          <Tiroir label="Corriger" variante="second" titre={`Corriger ${depense.numero}`} description="Le montant d'origine reste au journal. Une écriture d'annulation, puis la bonne écriture, sont ajoutées.">
                            <Formulaire action={corrigerMontantDepense} submit="Enregistrer la contre-passation" succes="Contre-passation enregistrée" reinitialiser={false} className="grid gap-4">
                              <input type="hidden" name="depenseId" value={depense.id} />
                              <Champ label="Nouveau montant (F CFA)" aide={`Montant actuel : ${franc(depense.montant)}`}>
                                <input className="champ" name="montant" inputMode="numeric" defaultValue={depense.montant} required />
                              </Champ>
                              <Champ label="Motif" aide="Obligatoire. Il apparaît sur les écritures.">
                                <input className="champ" name="motif" required minLength={3} placeholder="Erreur de saisie, montant réel…" />
                              </Champ>
                            </Formulaire>
                          </Tiroir>
                          )}
                          <FormAction action={annulerDepense} succes="Dépense annulée" confirmer={`Annuler la dépense « ${depense.libelle} » ? L'écriture comptable sera supprimée.`}>
                            <input type="hidden" name="depenseId" value={depense.id} />
                            <BoutonEnvoi className="bouton-fantome text-xs text-cap">Annuler</BoutonEnvoi>
                          </FormAction>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="grid gap-4 self-start">
          <Panneau titre="Répartition">
            <BarresHorizontales
              ton="edu"
              format="xof"
              vide="Rien à afficher"
              donnees={[...parCategorie.entries()].sort((a, b) => b[1] - a[1]).map(([label, valeur]) => ({ label, valeur }))}
            />
          </Panneau>
          <Info>Les encaissements clients se saisissent dans la Caisse ; ici, uniquement les sorties d'argent.</Info>
        </div>
      </div>
    </section>
  );
}
