import { Clock, LogOut } from "lucide-react";
import { prisma } from "@/lib/db";
import { debutJourAbidjan, formatJour } from "@/lib/format";
import { Formulaire } from "@/components/formulaire";
import { HeureTeintee } from "@/components/heures-pointage";
import { PointerArrivee } from "@/components/pointer-arrivee";
import { Champ } from "@/components/ui";
import { pointerMaJournee } from "@/server/rh-actions";
import { departOuvert, heureAbidjan, heureCourte, jourOuvre, lireReglagesRh, tonArrivee, tonDepart } from "@/server/rh";
import { requireUser } from "@/server/session";

export async function PointageAccueil() {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") return null;
  const aujourdhui = debutJourAbidjan();
  const [pointage, ferie, reglages] = await Promise.all([
    prisma.pointage.findUnique({ where: { userId_jour: { userId: user.id, jour: aujourdhui } } }),
    prisma.ferie.findUnique({ where: { jour: aujourdhui } }),
    lireReglagesRh(),
  ]);
  const ferme = !jourOuvre(aujourdhui) || Boolean(ferie);
  const heure = heureAbidjan();
  const apresFermeture = departOuvert(heure, reglages.heureFermeture);
  const arrivee = pointage?.arrivee ?? null;
  const depart = pointage?.depart ?? null;
  const fermeture = heureCourte(reglages.heureFermeture);

  return (
    <article className="carte flex flex-wrap items-center gap-4">
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-desk text-white shadow-sm shadow-desk/25">
        <Clock size={26} />
      </span>
      <div className="min-w-[12rem] flex-1">
        <h2 className="font-semibold">Pointage du jour</h2>
        <p className="text-sm text-ink/55">
          {formatJour(aujourdhui)} · {heure}
          {ferme || !arrivee || depart ? "" : apresFermeture ? "" : ` · un départ avant ${fermeture} demande un motif`}
        </p>
      </div>
      {ferme ? (
        <p className="rounded-xl bg-edu/15 px-4 py-2.5 text-sm font-medium">{ferie ? `Jour férié : ${ferie.libelle}` : "Pas de pointage le week-end"}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Bloc label="Arrivée" valeur={arrivee} ton={tonArrivee(arrivee, reglages.heureLimite, reglages.heureRetard)} />
          {arrivee ? <Bloc label="Départ" valeur={depart} ton={tonDepart(depart, reglages.heureFermeture)} titre={pointage?.motif ?? undefined} /> : null}
          {!arrivee ? <PointerArrivee /> : null}
          {arrivee && !depart ? (
            <Formulaire
              action={pointerMaJournee}
              submit="Pointer mon départ"
              succes="Départ enregistré"
              className="grid gap-2"
              icone={<LogOut size={16} />}
            >
              <input type="hidden" name="geste" value="depart" />
              {apresFermeture ? null : (
                <Champ label={`Motif du départ avant ${fermeture}`}>
                  <input className="champ" name="motif" required minLength={3} placeholder={`Pourquoi partez-vous avant ${fermeture} ?`} />
                </Champ>
              )}
            </Formulaire>
          ) : null}
        </div>
      )}
    </article>
  );
}

function Bloc({ label, valeur, ton, titre }: { label: string; valeur: string | null; ton: ReturnType<typeof tonArrivee>; titre?: string }) {
  return (
    <div className="min-w-24 rounded-xl bg-paper px-4 py-2">
      <p className="text-[11px] font-semibold tracking-wide text-ink/45 uppercase">{label}</p>
      <p className="mt-1 text-2xl">
        <HeureTeintee valeur={valeur} ton={ton} titre={titre} />
      </p>
    </div>
  );
}
