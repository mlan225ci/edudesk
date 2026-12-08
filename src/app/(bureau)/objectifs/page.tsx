import { redirect } from "next/navigation";
import { Target } from "lucide-react";
import { prisma } from "@/lib/db";
import { cleMois, debutMois, labelMois, moisDepuisCle, nomComplet, xof } from "@/lib/format";
import { Formulaire } from "@/components/formulaire";
import { Champ, EnTete } from "@/components/ui";
import { filtreParRoles, peutFixerObjectifs, voitObjectifs } from "@/server/permissions";
import { enregistrerObjectif } from "@/server/suite-actions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Objectifs commerciaux" };

export default async function ObjectifsPage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const user = await requireUser();
  if (!voitObjectifs(user)) redirect("/tableau-de-bord");
  const params = await searchParams;
  const moisDate = /^\d{4}-\d{2}$/.test(params.mois ?? "") ? moisDepuisCle(params.mois) : debutMois(0);
  const mois = cleMois(moisDate);
  const fin = new Date(Date.UTC(moisDate.getUTCFullYear(), moisDate.getUTCMonth() + 1, 1));
  const commercial = user.role === "COMMERCIAL" && !peutFixerObjectifs(user);
  const equipe = await prisma.user.findMany({
    where: { actif: true, ...(commercial ? { id: user.id } : filtreParRoles(["COMMERCIAL", "RESPONSABLE_COMMERCIALE"])) },
    orderBy: { prenom: "asc" },
    select: { id: true, prenom: true, nom: true },
  });
  const ids = equipe.map((personne) => personne.id);
  const [objectifs, prospects, convertis, dossiers, encaisse] = await Promise.all([
    prisma.objectifCommercial.findMany({ where: { mois, userId: { in: ["", ...ids] } } }),
    prisma.prospect.groupBy({ by: ["creeParId"], where: { creeLe: { gte: moisDate, lt: fin }, creeParId: { in: ids } }, _count: true }),
    prisma.client.groupBy({ by: ["responsableId"], where: { convertiLe: { gte: moisDate, lt: fin }, responsableId: { in: ids } }, _count: true }),
    prisma.dossier.groupBy({ by: ["clientId"], where: { ouvertLe: { gte: moisDate, lt: fin }, client: { responsableId: { in: ids } } }, _count: true }),
    prisma.paiement.groupBy({ by: ["clientId"], where: { dateEncaissement: { gte: moisDate, lt: fin }, client: { responsableId: { in: ids } } }, _sum: { montant: true } }),
  ]);
  const clients = await prisma.client.findMany({ where: { id: { in: [...dossiers.map((ligne) => ligne.clientId), ...encaisse.map((ligne) => ligne.clientId)] } }, select: { id: true, responsableId: true } });
  const responsableDe = new Map(clients.map((client) => [client.id, client.responsableId]));
  const compte = (lignes: { creeParId?: string; responsableId?: string | null; _count: number }[], cle: "creeParId" | "responsableId") =>
    new Map(lignes.map((ligne) => [String(ligne[cle] ?? ""), ligne._count]));
  const nProspects = compte(prospects, "creeParId");
  const nConvertis = new Map(convertis.map((ligne) => [ligne.responsableId ?? "", ligne._count]));
  const nDossiers = new Map<string, number>();
  for (const ligne of dossiers) {
    const id = responsableDe.get(ligne.clientId);
    if (id) nDossiers.set(id, (nDossiers.get(id) ?? 0) + ligne._count);
  }
  const ca = new Map<string, number>();
  for (const ligne of encaisse) {
    const id = responsableDe.get(ligne.clientId);
    if (id) ca.set(id, (ca.get(id) ?? 0) + (ligne._sum.montant ?? 0));
  }
  const cible = (userId: string) => objectifs.find((item) => item.userId === userId);

  return (
    <section className="grid gap-6">
      <EnTete titre="Objectifs commerciaux" icone={Target} surTitre={labelMois(moisDate, true)} description="Prospects, conversions, chiffre d'affaires encaissé et dossiers ouverts." />
      <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink/50">
              <th className="px-4 py-3">Commercial</th>
              <th>Prospects</th>
              <th>Conversions</th>
              <th>Dossiers</th>
              <th>Encaissé</th>
            </tr>
          </thead>
          <tbody>
            {equipe.map((personne) => {
              const but = cible(personne.id);
              const faits = nProspects.get(personne.id) ?? 0;
              const conversions = nConvertis.get(personne.id) ?? 0;
              const taux = faits ? Math.round((conversions / faits) * 100) : 0;
              return (
                <tr key={personne.id} className="border-t border-ink/10">
                  <td className="px-4 py-3 font-medium">{nomComplet(personne)}</td>
                  <td>{faits}{but ? ` / ${but.prospects}` : ""}</td>
                  <td>{conversions}{but ? ` / ${but.conversions}` : ""} · {taux} %</td>
                  <td>{nDossiers.get(personne.id) ?? 0}{but ? ` / ${but.dossiers}` : ""}</td>
                  <td>{xof(ca.get(personne.id) ?? 0)}{but ? ` / ${xof(but.caXof)}` : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {peutFixerObjectifs(user) ? (
        <Formulaire action={enregistrerObjectif} submit="Enregistrer l'objectif" succes="Objectif enregistré" className="carte grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="mois" value={mois} />
          <Champ label="Personne">
            <select className="champ" name="userId">
              <option value="">Équipe</option>
              {equipe.map((personne) => <option key={personne.id} value={personne.id}>{nomComplet(personne)}</option>)}
            </select>
          </Champ>
          <Champ label="Prospects"><input className="champ" name="prospects" inputMode="numeric" defaultValue={cible("")?.prospects ?? 0} /></Champ>
          <Champ label="Conversions"><input className="champ" name="conversions" inputMode="numeric" defaultValue={cible("")?.conversions ?? 0} /></Champ>
          <Champ label="Dossiers"><input className="champ" name="dossiers" inputMode="numeric" defaultValue={cible("")?.dossiers ?? 0} /></Champ>
          <Champ label="Chiffre d'affaires (F)"><input className="champ" name="caXof" inputMode="numeric" defaultValue={cible("")?.caXof ?? 0} /></Champ>
        </Formulaire>
      ) : null}
    </section>
  );
}
