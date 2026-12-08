import Link from "next/link";
import { AlarmClock, CalendarClock, ChevronLeft, ChevronRight, Megaphone, Timer, Umbrella, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { debutJourAbidjan, formatJour, nomComplet, variation } from "@/lib/format";
import { labelRole } from "@/lib/labels";
import { Anneau, Kpi, Panneau } from "@/components/graphiques";
import { HeureTeintee, LegendePointage } from "@/components/heures-pointage";
import { Avatar } from "@/components/ui";
import { peutGererRh } from "@/server/permissions";
import {
  lireReglagesRh,
  ajouterJours,
  cleJour,
  congesAcquis,
  debutMoisDe,
  estEnRetard,
  finMoisDe,
  heureCourte,
  tonArrivee,
  tonDepart,
  formatDixieme,
  jourDepuisCle,
  jourOuvre,
  joursOuvrables,
  libelleJour,
  libelleMois,
  libelleStatutReunion,
  lundiDe,
  moisDeService,
} from "@/server/rh";
import { requireUser } from "@/server/session";

const TONS = ["desk", "edu", "vert", "mission", "cap", "ink"] as const;

function nombreJours(debut: Date, fin: Date) {
  return Math.round((fin.getTime() - debut.getTime()) / 864e5) + 1;
}

function titreSemaine(lundi: Date) {
  const vendredi = ajouterJours(lundi, 4);
  const memeMois = lundi.getUTCMonth() === vendredi.getUTCMonth();
  const fin = memeMois
    ? `${vendredi.getUTCDate()} ${libelleMois(vendredi)}`
    : `${vendredi.getUTCDate()} ${new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" }).format(vendredi)}`;
  return `Semaine du ${lundi.getUTCDate()} au ${fin}`;
}

/**
 * Bloc « Ressources humaines » de l'accueil : indicateurs RH, alertes, présences de la semaine et réunions.
 * Affiché sous les indicateurs métier pour les profils RH (direction, administration, assistante).
 */
export async function BlocRh({ semaine }: { semaine?: string }) {
  const user = await requireUser();
  const reglages = await lireReglagesRh();
  const aujourdhui = debutJourAbidjan();
  const lundi = lundiDe(jourDepuisCle(semaine ?? "") ?? aujourdhui);
  const semaineOuvree = joursOuvrables(lundi);
  const mois = debutMoisDe(aujourdhui);
  const finMois = finMoisDe(aujourdhui);
  const moisVue = debutMoisDe(lundi);
  const finMoisVue = finMoisDe(lundi);
  const debutCharge = new Date(Math.min(ajouterJours(lundi, -7).getTime(), mois.getTime(), moisVue.getTime()));
  const finCharge = new Date(Math.max(ajouterJours(lundi, 4).getTime(), finMois.getTime(), finMoisVue.getTime()));
  const dans30 = ajouterJours(aujourdhui, 30);

  const [equipe, pointages, feries, conges, demandes, reunions] = await Promise.all([
    prisma.user.findMany({
      where: { actif: true, role: { not: "PARTENAIRE" } },
      orderBy: [{ role: "asc" }, { prenom: "asc" }],
      include: { poste: true },
    }),
    prisma.pointage.findMany({ where: { jour: { gte: debutCharge, lte: finCharge } } }),
    prisma.ferie.findMany({ where: { jour: { gte: debutCharge, lte: finCharge } }, select: { jour: true } }),
    prisma.conge.findMany({ where: { statut: "VALIDE", type: "CONGE" }, select: { userId: true, debut: true, fin: true } }),
    prisma.conge.groupBy({ by: ["type"], where: { statut: "DEMANDE" }, _count: true }),
    prisma.reunion.findMany({ where: { jour: { gte: aujourdhui } }, orderBy: [{ jour: "asc" }, { heureDebut: "asc" }], take: 4 }),
  ]);

  const fetes = new Set(feries.map((ferie) => cleJour(ferie.jour)));
  const parCle = new Map(pointages.map((ligne) => [`${ligne.userId}:${cleJour(ligne.jour)}`, ligne]));
  const retard = (userId: string, jour: Date) => !fetes.has(cleJour(jour)) && estEnRetard(parCle.get(`${userId}:${cleJour(jour)}`)?.arrivee, reglages.heureLimite);
  const retardsEntre = (debut: Date, fin: Date) =>
    equipe.reduce((somme, personne) => {
      let curseur = debut;
      let compte = 0;
      while (curseur <= fin) {
        if (jourOuvre(curseur) && retard(personne.id, curseur)) compte += 1;
        curseur = ajouterJours(curseur, 1);
      }
      return somme + compte;
    }, 0);

  const retardsSemaine = retardsEntre(lundi, ajouterJours(lundi, 4));
  const retardsSemainePrecedente = retardsEntre(ajouterJours(lundi, -7), ajouterJours(lundi, -3));
  const retardsMois = retardsEntre(moisVue, finMoisVue);
  const presents = equipe.filter((personne) => parCle.get(`${personne.id}:${cleJour(aujourdhui)}`)?.arrivee).length;
  const tauxPresence = equipe.length ? Math.round((presents / equipe.length) * 1000) / 10 : 0;
  const embauchesMois = equipe.filter((personne) => personne.poste?.embaucheLe && personne.poste.embaucheLe >= mois && personne.poste.embaucheLe <= finMois).length;
  const echeances = equipe.filter((personne) => personne.poste?.contratFinLe && personne.poste.contratFinLe >= aujourdhui && personne.poste.contratFinLe <= dans30);

  const pris = new Map<string, number>();
  for (const conge of conges) pris.set(conge.userId, (pris.get(conge.userId) ?? 0) + nombreJours(conge.debut, conge.fin));
  const soldeConges = equipe.reduce((somme, personne) => {
    const embauche = personne.poste?.embaucheLe;
    if (!embauche) return somme;
    const moisService = moisDeService(embauche, aujourdhui);
    if (moisService < reglages.moisPourConge) return somme;
    return somme + congesAcquis(moisService, reglages.joursParMois) - (pris.get(personne.id) ?? 0);
  }, 0);
  const demandesParType = (type: string) => demandes.find((ligne) => ligne.type === type)?._count ?? 0;
  const congesAttente = demandesParType("CONGE") + demandesParType("MALADIE");
  const permissionsAttente = demandesParType("PERMISSION");
  const formationsAttente = demandesParType("FORMATION");
  const deplacementsAttente = demandesParType("DEPLACEMENT");
  const totalAttente = congesAttente + permissionsAttente + formationsAttente + deplacementsAttente;
  const detailAttente = [
    congesAttente ? `${congesAttente} congé${congesAttente > 1 ? "s" : ""}` : "",
    permissionsAttente ? `${permissionsAttente} permission${permissionsAttente > 1 ? "s" : ""}` : "",
    formationsAttente ? `${formationsAttente} formation${formationsAttente > 1 ? "s" : ""}` : "",
    deplacementsAttente ? `${deplacementsAttente} déplacement${deplacementsAttente > 1 ? "s" : ""}` : "",
  ].filter(Boolean).join(" · ");
  const hrefAttente = totalAttente === congesAttente
    ? "/conges?vue=conges"
    : totalAttente === permissionsAttente
      ? "/conges?vue=permissions"
      : totalAttente === formationsAttente
        ? "/conges?vue=formation"
        : totalAttente === deplacementsAttente
          ? "/conges?vue=deplacement"
          : "/conges";

  const parService = new Map<string, number>();
  for (const personne of equipe) {
    const service = personne.poste?.libelle || labelRole(personne.role);
    parService.set(service, (parService.get(service) ?? 0) + 1);
  }
  const services = [...parService.entries()].sort((a, b) => b[1] - a[1]);
  const gerer = peutGererRh(user);

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 entree-cascade">
        <Kpi titre="Employés" valeur={equipe.length} icone={Users} ton="desk" detail={embauchesMois ? `+${embauchesMois} ce mois` : "Comptes actifs"} href="/rh?onglet=postes" />
        <Kpi titre="Présences" valeur={presents} icone={CalendarClock} ton="vert" detail={`${tauxPresence.toLocaleString("fr-FR")} % aujourd'hui`} />
        <Kpi titre="Retards" valeur={retardsSemaine} icone={Timer} ton="cap" evolution={variation(retardsSemaine, retardsSemainePrecedente)} inverse detail="cette semaine" href="/rh?onglet=retards" />
        <Kpi titre="Congés (solde total)" valeur={`${formatDixieme(soldeConges)} j`} icone={Umbrella} ton="edu" detail="disponible, après 12 mois" href="/conges?vue=conges" />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panneau titre="Alertes et échéances" icone={AlarmClock}>
          <ul className="grid gap-2 text-sm">
            <li className="rounded-xl bg-mission/10 px-3 py-2.5">
              <p className="font-semibold">{echeances.length ? `${echeances.length} contrat${echeances.length > 1 ? "s arrivent" : " arrive"} à expiration` : "Aucun contrat n'arrive à expiration"}</p>
              <p className="text-xs text-ink/55">Sous 30 jours</p>
            </li>
            <li className="rounded-xl bg-desk/10 px-3 py-2.5">
              {totalAttente ? (
                <Link href={hrefAttente} className="font-semibold text-desk">{totalAttente} demande{totalAttente > 1 ? "s" : ""} d'absence en attente</Link>
              ) : (
                <p className="font-semibold">Aucune demande d'absence en attente</p>
              )}
              <p className="text-xs text-ink/55">{detailAttente || "Congés, permissions, formations et déplacements"}</p>
            </li>
            <li className="rounded-xl bg-edu/15 px-3 py-2.5">
              <Link href="/rh?onglet=retards" className="font-semibold">{retardsSemaine} retard{retardsSemaine > 1 ? "s" : ""} enregistré{retardsSemaine > 1 ? "s" : ""} cette semaine</Link>
              <p className="text-xs text-ink/55">{retardsMois} sur le mois · après {heureCourte(reglages.heureLimite)}</p>
            </li>
          </ul>
        </Panneau>

        <Panneau titre="Répartition des effectifs" action={<span className="text-xs text-ink/45">Par poste</span>}>
          <Anneau
            centre={String(equipe.length)}
            sousTitre="Employés"
            segments={services.map(([label, valeur], index) => ({ label, valeur, ton: TONS[index % TONS.length] }))}
          />
        </Panneau>

        <Panneau
          titre="Réunions à venir"
          icone={Megaphone}
          action={{ href: "/reunions", label: gerer ? "Gérer" : "Voir tout" }}
        >
          <ul className="grid gap-2">
            {reunions.map((reunion) => (
              <li key={reunion.id} className="rounded-xl border border-ink/[0.06] px-3 py-2.5">
                <p className="font-semibold">{reunion.titre}</p>
                <p className="mt-0.5 text-xs text-ink/50">
                  {reunion.jour ? formatJour(reunion.jour) : "Date non indiquée"}
                  {reunion.heureDebut ? ` · ${reunion.heureDebut}${reunion.heureFin ? ` – ${reunion.heureFin}` : ""}` : ""}
                </p>
                <p className="mt-1 text-xs font-semibold text-desk">{libelleStatutReunion(reunion.statut, reunion.jour, aujourdhui)}</p>
              </li>
            ))}
            {reunions.length === 0 ? <li className="py-4 text-center text-sm text-ink/45">Aucune réunion à venir.</li> : null}
          </ul>
        </Panneau>
      </div>

      <Panneau
        titre={`Suivi des présences – ${titreSemaine(lundi)}`}
        action={
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-2xl border border-ink/10 bg-white p-1">
              <Link href={`/tableau-de-bord?semaine=${cleJour(ajouterJours(lundi, -7))}`} className="bouton-fantome px-2" aria-label="Semaine précédente"><ChevronLeft size={16} /></Link>
              <Link href={`/tableau-de-bord?semaine=${cleJour(ajouterJours(lundi, 7))}`} className="bouton-fantome px-2" aria-label="Semaine suivante"><ChevronRight size={16} /></Link>
            </div>
            <Link href="/rh?onglet=pointage" className="text-xs font-semibold text-desk hover:underline">Voir la synthèse →</Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-ink/55">Arrivées et départs pointés par chaque collaborateur depuis son tableau de bord. Un départ avant {heureCourte(reglages.heureFermeture)} affiche son motif.</p>
        <LegendePointage ouverture={heureCourte(reglages.heureLimite)} retard={heureCourte(reglages.heureRetard)} fermeture={heureCourte(reglages.heureFermeture)} />
        <div className="-mx-2 overflow-x-auto px-2 pb-1">
          <table className="tableau min-w-[860px]">
            <thead>
              <tr>
                <th>Employé</th>
                <th>Poste</th>
                {semaineOuvree.map((jour) => (
                  <th key={cleJour(jour)} className="text-center">
                    {libelleJour(jour)}
                    <span className="mt-0.5 block text-[10px] font-medium text-ink/40">Arrivée · Départ</span>
                  </th>
                ))}
                <th className="text-center">Sem.</th>
                <th className="text-center">Mois</th>
              </tr>
            </thead>
            <tbody>
              {equipe.map((personne) => {
                const semainePersonne = semaineOuvree.filter((jour) => retard(personne.id, jour)).length;
                let moisPersonne = 0;
                for (let curseur = moisVue; curseur <= finMoisVue; curseur = ajouterJours(curseur, 1)) {
                  if (jourOuvre(curseur) && retard(personne.id, curseur)) moisPersonne += 1;
                }
                return (
                  <tr key={personne.id}>
                    <td>
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <Avatar prenom={personne.prenom} nom={personne.nom} taille="sm" />
                        <Link href={`/rh?onglet=retards&personne=${personne.id}&mois=${cleJour(moisVue).slice(0, 7)}`} className="font-medium hover:underline">{nomComplet(personne)}</Link>
                      </span>
                    </td>
                    <td><span className="whitespace-nowrap rounded-full bg-desk/10 px-2 py-0.5 text-xs font-semibold text-desk">{personne.poste?.libelle ?? labelRole(personne.role)}</span></td>
                    {semaineOuvree.map((jour) => {
                      const ligne = parCle.get(`${personne.id}:${cleJour(jour)}`);
                      const ferie = fetes.has(cleJour(jour));
                      return (
                        <td key={cleJour(jour)} className="text-center text-xs tabular-nums">
                          {ferie ? <span className="text-edu">Férié</span> : (
                            <span className="inline-flex flex-col items-center gap-0.5">
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <HeureTeintee valeur={ligne?.arrivee ?? null} ton={tonArrivee(ligne?.arrivee, reglages.heureLimite, reglages.heureRetard)} />
                                <span className="text-ink/25">·</span>
                                <HeureTeintee valeur={ligne?.depart ?? null} ton={tonDepart(ligne?.depart, reglages.heureFermeture)} titre={ligne?.motif ?? undefined} />
                              </span>
                              {ligne?.motif ? <span className="max-w-28 truncate text-[10px] font-medium text-cap" title={ligne.motif}>{ligne.motif}</span> : null}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="text-center"><span className={`inline-grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-bold ${semainePersonne ? "bg-cap/15 text-cap" : "bg-vert/15 text-vert"}`}>{semainePersonne}</span></td>
                    <td className="text-center"><span className={`inline-grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-bold ${moisPersonne ? "bg-mission/20 text-[#a35a12]" : "bg-vert/15 text-vert"}`}>{moisPersonne}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panneau>
    </div>
  );
}
