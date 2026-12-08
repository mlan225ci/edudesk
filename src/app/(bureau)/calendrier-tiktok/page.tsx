import Link from "next/link";
import { Clapperboard } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour } from "@/lib/format";
import { ajouterJours, HEURES_TIKTOK, JOURS_TIKTOK, lundiUtc } from "@/lib/social";
import { EnTete, Info } from "@/components/ui";
import { peutEcrireSocial } from "@/server/permissions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Calendrier TikTok" };

function cleJour(date: Date) {
  return date.toISOString().slice(0, 10);
}

export default async function CalendrierTiktokPage({ searchParams }: { searchParams: Promise<{ semaine?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const lundiDemande = params.semaine && /^\d{4}-\d{2}-\d{2}$/.test(params.semaine) ? new Date(`${params.semaine}T12:00:00.000Z`) : lundiUtc(new Date());
  const lundi = lundiUtc(lundiDemande);
  const vendredi = ajouterJours(lundi, 4);

  const creneaux = await prisma.creneauTiktok.findMany({
    where: { semaine: lundi },
    orderBy: [{ jour: "asc" }, { heure: "asc" }],
  });

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Calendrier TikTok"
        icone={Clapperboard}
        description="Le planning de la semaine, du lundi au vendredi, de 07h à 17h30. Consultation ouverte à toute l'équipe."
        actions={
          peutEcrireSocial(user) ? (
            <Link className="bouton-second" href={`/social?vue=tiktok&semaine=${cleJour(lundi)}`}>
              Modifier dans Social media
            </Link>
          ) : undefined
        }
      />

      <article className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold">Semaine du {formatJour(lundi)} au {formatJour(vendredi)}</p>
          <span className="flex gap-2">
            <Link className="bouton-fantome" href={`/calendrier-tiktok?semaine=${cleJour(ajouterJours(lundi, -7))}`}>Semaine précédente</Link>
            <Link className="bouton-fantome" href={`/calendrier-tiktok?semaine=${cleJour(ajouterJours(lundi, 7))}`}>Semaine suivante</Link>
          </span>
        </div>

        <Info>Le planning TikTok est préparé par le pôle Social media. Toute l'équipe peut le consulter ici.</Info>

        <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white">
          <table className="min-w-[760px] w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-ink/[0.03] text-ink/55">
                <th className="px-3 py-2 font-semibold">Heure</th>
                {JOURS_TIKTOK.map((jour) => <th key={jour} className="px-3 py-2 font-semibold">{jour}</th>)}
              </tr>
            </thead>
            <tbody>
              {HEURES_TIKTOK.map((heure) => (
                <tr key={heure} className="border-t border-ink/[0.06]">
                  <th className="px-3 py-2 font-semibold text-ink/60">{heure}</th>
                  {JOURS_TIKTOK.map((jour) => {
                    const sujet = creneaux.find((item) => item.jour === jour && item.heure === heure)?.sujet;
                    return <td key={jour} className={`px-3 py-2 ${sujet ? "bg-edu/15 font-medium text-ink" : "text-ink/25"}`}>{sujet || "—"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
