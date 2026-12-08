import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionMasqueChiffres } from "@/server/voile";
import { Montant } from "@/components/montant";
import { Building2, Coins, Download, FolderOpen, Handshake, Pencil, Plus, School, Search, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { xof } from "@/lib/format";
import { MODES, estAgenceOuEcole } from "@/lib/labels";
import { Formulaire } from "@/components/formulaire";
import { Kpi } from "@/components/graphiques";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ, Choix, EnTete, Vide } from "@/components/ui";
import { creerPartenaire, modifierPartenaire, verserCommission } from "@/server/actions";
import { aLeDroit } from "@/server/acces";
import { voitDepenses } from "@/server/permissions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Partenaires" };

const STATUTS = ["Actif", "Suspendu", "En attente"] as const;
const TON = { Actif: "vert", Suspendu: "cap", "En attente": "mission" } as const;

type Fiche = {
  partenaire: {
    id: string;
    nom: string;
    type: string;
    telephone: string;
    email: string | null;
    convention: string | null;
    statut: string;
  };
  dossiers: number;
  due: number;
  versee: number;
  solde: number;
};

function correspond(fiche: Fiche, q: string) {
  if (!q) return true;
  const cible = q.toLocaleLowerCase("fr");
  const { partenaire } = fiche;
  return [partenaire.nom, partenaire.telephone, partenaire.email, partenaire.convention, partenaire.type].some((valeur) => valeur?.toLocaleLowerCase("fr").includes(cible));
}

export default async function PartenairesPage({ searchParams }: { searchParams: Promise<{ nouveau?: string; q?: string; statut?: string }> }) {
  const user = await requireUser();
  const __masque = await sessionMasqueChiffres();
  const franc = (n: number) => (__masque ? "••••" : xof(n));
  if (!(await aLeDroit(user, "partenaires"))) redirect("/tableau-de-bord");
  const { nouveau, q = "", statut = "" } = await searchParams;
  const peutVerser = voitDepenses(user);
  const partenaires = await prisma.partenaire.findMany({
    orderBy: { nom: "asc" },
    include: {
      clients: { include: { dossiers: { include: { procedure: true } } } },
      depenses: { where: { categorie: "COMMISSION" }, select: { montant: true } },
    },
  });
  const fiches: Fiche[] = partenaires.map((partenaire) => {
    const dossiers = partenaire.clients.flatMap((client) => client.dossiers).filter((dossier) => dossier.statut !== "REORIENTE");
    const due = dossiers.reduce((somme, dossier) => somme + dossier.procedure.commissionXof, 0);
    const versee = partenaire.depenses.reduce((somme, depense) => somme + depense.montant, 0);
    return { partenaire, dossiers: dossiers.length, due, versee, solde: due - versee };
  });
  const visibles = fiches.filter((fiche) => correspond(fiche, q.trim()) && (!statut || fiche.partenaire.statut === statut));
  const apporteurs = visibles.filter((fiche) => !estAgenceOuEcole(fiche.partenaire.type));
  const agences = visibles.filter((fiche) => estAgenceOuEcole(fiche.partenaire.type));
  const commissions = fiches.reduce((somme, fiche) => somme + fiche.due, 0);
  const dossiers = fiches.reduce((somme, fiche) => somme + fiche.dossiers, 0);
  const conventions = fiches.filter((fiche) => fiche.partenaire.convention && fiche.partenaire.statut === "Actif").length;

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Partenaires"
        icone={Handshake}
        description="Gestion des apporteurs d'affaires, des agences de relais et des établissements scolaires."
        actions={
          <div className="flex flex-wrap gap-2">
            <Tiroir label="Ajouter un apporteur" icone={<Plus size={16} />} titre="Apporteur d'affaires" ouvertParDefaut={nouveau === "apporteur"}>
              <FormulairePartenaire typeFixe="Apporteur d'affaires" />
            </Tiroir>
            <Tiroir label="Ajouter une agence" variante="second" icone={<Building2 size={16} />} titre="Agence de relais" ouvertParDefaut={nouveau === "agence"}>
              <FormulairePartenaire typeFixe="Agence de relais" />
            </Tiroir>
            <Tiroir label="Ajouter une école" variante="second" icone={<School size={16} />} titre="École" ouvertParDefaut={nouveau === "ecole"}>
              <FormulairePartenaire typeFixe="École" />
            </Tiroir>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi titre="Apporteurs d'affaires" valeur={fiches.filter((fiche) => !estAgenceOuEcole(fiche.partenaire.type)).length} icone={Users} ton="desk" />
        <Kpi titre="Dossiers transmis" valeur={dossiers} icone={FolderOpen} ton="vert" />
        <Kpi titre="Commissions générées" valeur={commissions} format="xof" icone={Coins} ton="mission" />
        <Kpi titre="Agences / Écoles" valeur={fiches.filter((fiche) => estAgenceOuEcole(fiche.partenaire.type)).length} icone={Building2} ton="desk" />
        <Kpi titre="Conventions actives" valeur={conventions} icone={Handshake} ton="vert" />
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/partenaires">
        <label className="relative min-w-64 flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink/35" />
          <input className="champ pl-9" name="q" defaultValue={q} placeholder="Rechercher un nom, un téléphone, une convention…" />
        </label>
        <select className="champ w-auto" name="statut" defaultValue={statut} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {STATUTS.map((valeur) => <option key={valeur}>{valeur}</option>)}
        </select>
        <button className="bouton-second" type="submit">Filtrer</button>
        <Link href={`/api/export/partenaires?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(statut ? { statut } : {}) })}`} className="bouton-second"><Download size={15} /> Exporter</Link>
      </form>

      <Tableau id="apporteurs" titre="Apporteurs d'affaires" icone={<Users size={18} />} lignes={apporteurs} peutVerser={peutVerser} franc={franc} />
      <Tableau id="agences" titre="Agences de relais et écoles" icone={<Building2 size={18} />} lignes={agences} peutVerser={peutVerser} franc={franc} />
    </section>
  );
}

function FormulairePartenaire({ typeFixe }: { typeFixe: string }) {
  return (
    <Formulaire action={creerPartenaire} submit="Enregistrer" succes="Fiche créée" className="grid gap-4">
      <input type="hidden" name="type" value={typeFixe} />
      <Champ label="Nom"><input className="champ" name="nom" required autoFocus /></Champ>
      <Champ label="Téléphone"><input className="champ" name="telephone" defaultValue="+225" required /></Champ>
      <Champ label="E-mail"><input className="champ" name="email" type="email" placeholder="Facultatif" /></Champ>
      <Champ label="N° de convention"><input className="champ" name="convention" placeholder="CONV-001/2026" /></Champ>
      <Champ label="Statut">
        <select className="champ" name="statut" defaultValue="Actif">
          {STATUTS.map((valeur) => <option key={valeur}>{valeur}</option>)}
        </select>
      </Champ>
    </Formulaire>
  );
}

function Tableau({
  id,
  titre,
  icone,
  lignes,
  peutVerser,
  franc,
}: {
  id: string;
  titre: string;
  icone: React.ReactNode;
  lignes: Fiche[];
  peutVerser: boolean;
  franc: (n: number) => string;
}) {
  return (
    <section id={id} className="carte overflow-x-auto p-0">
      <div className="flex items-center gap-2 px-5 pt-4 pb-3">
        <span className="text-desk">{icone}</span>
        <h2 className="font-semibold">{titre}</h2>
      </div>
      {lignes.length === 0 ? (
        <div className="px-5 pb-5"><Vide icone={Handshake} titre="Aucune fiche" texte="Ajoutez un partenaire ou élargissez la recherche." /></div>
      ) : (
        <table className="tableau min-w-[860px]">
          <thead>
            <tr>
              <th className="!pl-5">#</th>
              <th>Partenaire</th>
              <th>Type</th>
              <th>Contact</th>
              <th className="text-right">Dossiers</th>
              <th className="text-right">Commissions</th>
              <th>Convention</th>
              <th>Statut</th>
              <th className="!pr-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((fiche, index) => {
              const { partenaire } = fiche;
              const ton = TON[partenaire.statut as keyof typeof TON] ?? "gris";
              return (
                <tr key={partenaire.id}>
                  <td className="!pl-5 tabular-nums text-ink/45">{String(index + 1).padStart(2, "0")}</td>
                  <td className="font-semibold">{partenaire.nom}</td>
                  <td><Badge ton={/école|ecole/i.test(partenaire.type) ? "edu" : estAgenceOuEcole(partenaire.type) ? "desk" : "gris"}>{partenaire.type}</Badge></td>
                  <td className="text-sm text-ink/70">
                    <span className="block">{partenaire.telephone}</span>
                    {partenaire.email ? <span className="block text-xs text-ink/45">{partenaire.email}</span> : null}
                  </td>
                  <td className="text-right font-semibold">{fiche.dossiers}</td>
                  <td className="text-right font-semibold"><Montant valeur={fiche.due} /></td>
                  <td>{partenaire.convention ?? "—"}</td>
                  <td><Badge ton={ton}>{partenaire.statut}</Badge></td>
                  <td className="!pr-5">
                    <div className="flex justify-end gap-1">
                      <Tiroir label="Modifier" variante="second" icone={<Pencil size={15} />} titre={`Modifier ${partenaire.nom}`}>
                        <Formulaire action={modifierPartenaire} submit="Enregistrer" succes="Fiche mise à jour" reinitialiser={false} className="grid gap-4">
                          <input type="hidden" name="partenaireId" value={partenaire.id} />
                          <Champ label="Nom"><input className="champ" name="nom" defaultValue={partenaire.nom} required /></Champ>
                          <Champ label="Type">
                            <select className="champ" name="type" defaultValue={partenaire.type}>
                              <option>Apporteur d'affaires</option>
                              <option>Agence de relais</option>
                              <option>École</option>
                              {!["Apporteur d'affaires", "Agence de relais", "École"].includes(partenaire.type) ? <option>{partenaire.type}</option> : null}
                            </select>
                          </Champ>
                          <Champ label="Téléphone"><input className="champ" name="telephone" defaultValue={partenaire.telephone} required /></Champ>
                          <Champ label="E-mail"><input className="champ" name="email" type="email" defaultValue={partenaire.email ?? ""} /></Champ>
                          <Champ label="N° de convention"><input className="champ" name="convention" defaultValue={partenaire.convention ?? ""} /></Champ>
                          <Champ label="Statut">
                            <select className="champ" name="statut" defaultValue={partenaire.statut}>
                              {STATUTS.map((valeur) => <option key={valeur}>{valeur}</option>)}
                              {!STATUTS.includes(partenaire.statut as (typeof STATUTS)[number]) ? <option>{partenaire.statut}</option> : null}
                            </select>
                          </Champ>
                        </Formulaire>
                      </Tiroir>
                      {peutVerser && fiche.solde > 0 ? (
                        <Tiroir label="Verser" variante="second" icone={<Coins size={15} />} titre="Verser une commission" description={partenaire.nom}>
                          <Formulaire action={verserCommission} submit="Enregistrer le versement" succes="Commission versée" className="grid gap-4">
                            <input type="hidden" name="partenaireId" value={partenaire.id} />
                            <Champ label="Montant (F CFA)" aide={`Reste dû : ${franc(fiche.solde)}`}>
                              <input className="champ" name="montant" inputMode="numeric" defaultValue={fiche.solde} />
                            </Champ>
                            <Choix label="Payé par" name="mode" options={MODES} colonnes={4} />
                            <Champ label="Référence"><input className="champ" name="reference" /></Champ>
                            <Champ label="Date"><input className="champ" type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} /></Champ>
                          </Formulaire>
                        </Tiroir>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
