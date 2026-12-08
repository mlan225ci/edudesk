import Link from "next/link";
import { CalendarRange, Trash2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour } from "@/lib/format";
import { FormAction, Formulaire } from "@/components/formulaire";
import { Champ, EnTete } from "@/components/ui";
import { ajouterFerie, retirerFerie } from "@/server/rh-actions";
import { peutGererRh } from "@/server/permissions";
import { cleJour, debutMoisDe, finMoisDe, jourDepuisCle, libelleMois } from "@/server/rh";
import { requireUser } from "@/server/session";

export const metadata = { title: "Jours fériés" };

const SEMAINE = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

export default async function CalendrierPage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const user = await requireUser();
  const { mois: demande } = await searchParams;
  const ancre = jourDepuisCle(demande ? `${demande}-01` : "") ?? debutMoisDe(new Date());
  const mois = debutMoisDe(ancre);
  const fin = finMoisDe(mois);
  const [feries, conges] = await Promise.all([
    prisma.ferie.findMany({ where: { jour: { gte: mois, lte: fin } }, orderBy: { jour: "asc" } }),
    prisma.conge.findMany({
      where: { statut: "VALIDE", debut: { lte: fin }, fin: { gte: mois } },
      include: { user: { select: { prenom: true, nom: true } } },
      orderBy: { debut: "asc" },
    }),
  ]);
  const parJour = new Map(feries.map((ferie) => [cleJour(ferie.jour), ferie]));
  const decalage = (mois.getUTCDay() + 6) % 7;
  const cellules = [...Array.from({ length: decalage }, () => null), ...Array.from({ length: fin.getUTCDate() }, (_, index) => index + 1)];
  const precedent = new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth() - 1, 1));
  const suivant = new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth() + 1, 1));
  const gerer = peutGererRh(user);

  return (
    <section className="grid gap-6">
      <EnTete titre="Calendrier · Jours fériés et congés" icone={CalendarRange} description="Visibles par toute l'équipe : jours fériés et congés validés du mois." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold capitalize">{libelleMois(mois)}</h2>
        <div className="flex gap-2">
          <Link className="bouton-second" href={`/calendrier?mois=${cleJour(precedent).slice(0, 7)}`}>Mois précédent</Link>
          <Link className="bouton-second" href={`/calendrier?mois=${cleJour(suivant).slice(0, 7)}`}>Mois suivant</Link>
        </div>
      </div>
      <div className="carte grid grid-cols-7 gap-1 p-3">
        {SEMAINE.map((jour) => <p key={jour} className="px-2 py-1 text-center text-xs font-semibold text-ink/40">{jour}</p>)}
        {cellules.map((jour, index) => {
          if (!jour) return <div key={`vide-${index}`} />;
          const date = new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth(), jour));
          const ferie = parJour.get(cleJour(date));
          const congesDuJour = conges.filter((c) => c.debut <= date && c.fin >= date);
          return (
            <div key={jour} className={`min-h-20 rounded-xl px-2 py-1.5 text-sm ${ferie ? "bg-edu/15 font-semibold text-edu" : congesDuJour.length ? "bg-vert/10 text-ink" : "text-ink/70"}`}>
              <span>{jour}</span>
              {ferie ? <span className="mt-1 block text-[11px] leading-4">{ferie.libelle}</span> : null}
              {congesDuJour.map((c) => (
                <span key={c.id} className="mt-0.5 block truncate rounded bg-vert/20 px-1 text-[10px] font-medium text-vert">
                  Congé · {c.user.prenom} {c.user.nom}
                </span>
              ))}
            </div>
          );
        })}
      </div>
      <div className="grid gap-3">
        {feries.map((ferie) => (
          <article key={ferie.id} className="carte flex items-center justify-between gap-3">
            <p><span className="font-semibold">{formatJour(ferie.jour)}</span> <span className="text-ink/60">· {ferie.libelle}</span></p>
            {gerer ? (
              <FormAction action={retirerFerie} confirmer="Retirer ce jour férié ?">
                <input type="hidden" name="ferieId" value={ferie.id} />
                <button className="bouton-fantome text-cap" type="submit"><Trash2 size={15} /> Retirer</button>
              </FormAction>
            ) : null}
          </article>
        ))}
        {feries.length === 0 ? <p className="text-sm text-ink/50">Aucun jour férié ce mois-ci.</p> : null}
      </div>
      {gerer ? (
        <Formulaire action={ajouterFerie} submit="Marquer le jour" succes="Jour férié enregistré" className="carte grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Champ label="Date"><input className="champ" type="date" name="jour" required defaultValue={cleJour(mois)} /></Champ>
          <Champ label="Nom"><input className="champ" name="libelle" required placeholder="Fête nationale" /></Champ>
        </Formulaire>
      ) : null}
    </section>
  );
}
