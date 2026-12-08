import { redirect } from "next/navigation";
import { Clock } from "lucide-react";
import { prisma } from "@/lib/db";
import { debutJourAbidjan } from "@/lib/format";
import { labelRolesCompte } from "@/lib/labels";
import { Onglets } from "@/components/onglets";
import { Champ, EnTete } from "@/components/ui";
import { Formulaire } from "@/components/formulaire";
import { estLectureSeule, peutEcrireObservation, peutGererRh, peutVoirRh } from "@/server/permissions";
import { ajouterJours, cleJour, debutMoisDe, finMoisDe, jourDepuisCle, lireReglagesRh, lundiDe } from "@/server/rh";
import { enregistrerReglagesRh } from "@/server/suite-actions";
import { requireUser } from "@/server/session";
import { CongesAcquis, FichePresence, Observations, Pointage, Postes, Retards, Reunions, Sanctions, compteJoursPris, type Collaborateur } from "./vues";

export const metadata = { title: "Ressources humaines" };

const ONGLET = ["pointage", "postes", "retards", "conges", "sanctions", "reunions", "observations"] as const;
type Onglet = (typeof ONGLET)[number];

export default async function RhPage({ searchParams }: { searchParams: Promise<{ onglet?: string; semaine?: string; personne?: string; mois?: string }> }) {
  const user = await requireUser();
  const voir = peutVoirRh(user);
  const ecrire = peutEcrireObservation(user);
  if (!voir && !ecrire) redirect("/reunions");
  const lireObservations = !estLectureSeule(user) && peutGererRh(user);
  const gerer = peutGererRh(user);
  const reglages = await lireReglagesRh();
  const params = await searchParams;
  const demandes: Onglet[] = voir
    ? lireObservations
      ? [...ONGLET]
      : ONGLET.filter((onglet) => onglet !== "observations")
    : ["observations"];
  const onglet: Onglet = demandes.includes(params.onglet as Onglet) ? (params.onglet as Onglet) : demandes[0];
  const aujourdhui = debutJourAbidjan();
  const lundi = lundiDe(jourDepuisCle(params.semaine ?? "") ?? aujourdhui);
  const mois = debutMoisDe(lundi);
  const finSemaine = ajouterJours(lundi, 4);
  const finMois = finMoisDe(lundi);
  const fin = finMois.getTime() > finSemaine.getTime() ? finMois : finSemaine;
  const debutCharge = new Date(Math.min(mois.getTime(), aujourdhui.getTime()));
  const finCharge = new Date(Math.max(fin.getTime(), aujourdhui.getTime()));

  const [bruts, vacants, pointages, feries, conges, sanctions, reunions, observations] = await Promise.all([
    prisma.user.findMany({
      where: { actif: true, role: { not: "PARTENAIRE" } },
      orderBy: [{ role: "asc" }, { prenom: "asc" }],
      include: { poste: true },
    }),
    prisma.poste.findMany({ where: { userId: null }, orderBy: { libelle: "asc" } }),
    prisma.pointage.findMany({ where: { jour: { gte: debutCharge, lte: finCharge } } }),
    prisma.ferie.findMany({ where: { jour: { gte: debutCharge, lte: finCharge } }, select: { jour: true } }),
    onglet === "conges" ? prisma.conge.findMany({ where: { statut: "VALIDE", type: "CONGE" }, select: { userId: true, debut: true, fin: true } }) : Promise.resolve([]),
    onglet === "sanctions"
      ? prisma.sanction.findMany({ orderBy: { jour: "desc" }, include: { user: { select: { prenom: true, nom: true } } } })
      : Promise.resolve([]),
    onglet === "reunions" ? prisma.reunion.findMany({ orderBy: { creeLe: "desc" }, take: 40 }) : Promise.resolve([]),
    onglet === "observations" && lireObservations ? prisma.observationRh.findMany({ orderBy: { creeLe: "desc" }, take: 40 }) : Promise.resolve([]),
  ]);

  const sansPoste = bruts.filter((personne) => !personne.poste);
  if (sansPoste.length) {
    await prisma.poste.createMany({
      data: sansPoste.map((personne) => ({ userId: personne.id, libelle: labelRolesCompte(personne.role, personne.autresRoles) })),
    });
  }
  const equipe: Collaborateur[] = sansPoste.length
    ? await prisma.user.findMany({
        where: { actif: true, role: { not: "PARTENAIRE" } },
        orderBy: [{ role: "asc" }, { prenom: "asc" }],
        include: { poste: true },
      })
    : bruts;

  const joursFeries = new Set(feries.map((ferie) => cleJour(ferie.jour)));
  const moisDemande = /^\d{4}-\d{2}$/.test(params.mois ?? "") ? jourDepuisCle(`${params.mois}-01`) : null;
  const moisFiche = debutMoisDe(moisDemande ?? lundi);
  const finFiche = finMoisDe(moisFiche);
  const personneChoisie = equipe.find((personne) => personne.id === params.personne) ?? null;
  const suiviPersonne = personneChoisie && (onglet === "retards" || onglet === "pointage");
  const [pointagesPersonne, absencesPersonne, feriesPersonne] = suiviPersonne
    ? await Promise.all([
        prisma.pointage.findMany({ where: { userId: personneChoisie.id, jour: { gte: moisFiche, lte: finFiche } } }),
        prisma.conge.findMany({
          where: { userId: personneChoisie.id, statut: { in: ["VALIDE", "DEMANDE"] }, debut: { lte: finFiche }, fin: { gte: moisFiche } },
          orderBy: { debut: "asc" },
        }),
        prisma.ferie.findMany({ where: { jour: { gte: moisFiche, lte: finFiche } }, select: { jour: true, libelle: true } }),
      ])
    : [[], [], []];
  const onglets = [
    { id: "pointage", label: "Pointage" },
    { id: "postes", label: "Postes et congés" },
    { id: "retards", label: "Retards" },
    { id: "conges", label: "Congé disponible" },
    { id: "sanctions", label: "Sanctions" },
    { id: "reunions", label: "Réunions" },
    { id: "observations", label: "Observations" },
  ].filter((item) => demandes.includes(item.id as Onglet));

  const sessionsDuJour = await prisma.sessionFormation.findMany({
    where: { jour: { gte: aujourdhui, lt: ajouterJours(aujourdhui, 1) } },
    include: { participants: { include: { user: { select: { prenom: true, nom: true } } } } },
  });
  const enFormation = [...new Set(sessionsDuJour.flatMap((session) => session.participants.map((ligne) => `${ligne.user.prenom} ${ligne.user.nom}`)))];

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Gestion des ressources humaines"
        icone={Clock}
        description="Pointage, retards, postes, contrats et congés de l'équipe."
      />
      {enFormation.length ? <p className="rounded-xl border border-edu/30 bg-edu/10 px-4 py-3 text-sm">En formation aujourd'hui : {enFormation.join(", ")}.</p> : null}
      <Onglets actif={`/rh?onglet=${onglet}`} onglets={onglets.map((item) => ({ href: `/rh?onglet=${item.id}`, label: item.label }))} />
      {gerer ? (
        <Formulaire action={enregistrerReglagesRh} submit="Enregistrer les paramètres" succes="Paramètres RH enregistrés" className="carte grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Champ label="Ouverture" aide="Vert jusqu'à cette heure."><input className="champ" type="time" name="heureLimite" defaultValue={reglages.heureLimite} required /></Champ>
          <Champ label="Retard marqué après" aide="Rouge au-delà. Orange entre les deux."><input className="champ" type="time" name="heureRetard" defaultValue={reglages.heureRetard} required /></Champ>
          <Champ label="Fermeture" aide="Départ vert à partir de cette heure. Avant, motif obligatoire."><input className="champ" type="time" name="heureFermeture" defaultValue={reglages.heureFermeture} required /></Champ>
          <Champ label="Rayon du siège (m)" aide="L'arrivée n'est acceptée que dans ce rayon."><input className="champ" name="rayonMetres" inputMode="numeric" defaultValue={reglages.rayonMetres} required /></Champ>
          <Champ label="Latitude du siège"><input className="champ" name="siegeLat" defaultValue={reglages.siegeLat} required /></Champ>
          <Champ label="Longitude du siège" aide="EduDesk, d'après le lien Maps fourni."><input className="champ" name="siegeLng" defaultValue={reglages.siegeLng} required /></Champ>
          <Champ label="Jours de congé / mois"><input className="champ" name="joursParMois" defaultValue={reglages.joursParMois} required /></Champ>
          <Champ label="Mois avant congé"><input className="champ" name="moisPourConge" defaultValue={reglages.moisPourConge} required /></Champ>
          <Champ label="Permissions / an"><input className="champ" name="plafondPermissions" defaultValue={reglages.plafondPermissions} required /></Champ>
        </Formulaire>
      ) : null}
      {onglet === "pointage" || onglet === "retards" ? (
        <FichePresence
          equipe={equipe}
          personne={personneChoisie}
          mois={moisFiche}
          onglet={onglet}
          aujourdhui={aujourdhui}
          feries={feriesPersonne}
          pointages={pointagesPersonne}
          absences={absencesPersonne}
          reglages={reglages}
        />
      ) : null}
      {onglet === "pointage" ? <Pointage equipe={equipe} lundi={lundi} feries={joursFeries} pointages={pointages} reglages={reglages} /> : null}
      {onglet === "postes" ? <Postes equipe={equipe} vacants={vacants} peutEcrire={gerer} aujourdhui={aujourdhui} reglages={reglages} /> : null}
      {onglet === "retards" ? <Retards equipe={equipe} lundi={lundi} feries={joursFeries} pointages={pointages} reglages={reglages} /> : null}
      {onglet === "conges" ? <CongesAcquis equipe={equipe} pris={compteJoursPris(conges)} aujourdhui={aujourdhui} reglages={reglages} /> : null}
      {onglet === "sanctions" ? <Sanctions sanctions={sanctions} equipe={equipe} peutEcrire={gerer} /> : null}
      {onglet === "reunions" ? <Reunions reunions={reunions} peutEcrire={gerer} /> : null}
      {onglet === "observations" ? <Observations observations={observations} equipe={equipe} peutEcrire={ecrire && !estLectureSeule(user)} peutLire={lireObservations} /> : null}
    </section>
  );
}
