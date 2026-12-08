import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { AlarmClock, ArrowRight, CheckCircle2, ListChecks, PhoneCall, Share2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { cleMois, delaiTexte, labelMois, nomComplet } from "@/lib/format";
import { aLeDroit } from "@/server/acces";
import { aLeRole, chargeEtape, peutCloturer, peutManipulerTache, peutPiece, rolesDeLEtape, voitDemandesVisuel, voitPlanSocial, type SessionUser } from "@/server/permissions";
import { requireUser } from "@/server/session";
import { Avatar, Badge, EnTete, Info, Vide } from "@/components/ui";
import type { Ton } from "@/components/ui";

export const metadata = { title: "Mes missions" };

export default async function MissionsPage() {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") {
    return (
      <section className="grid gap-6">
        <EnTete titre="Espace partenaire" description="Vos clients et l'avancement de leurs dossiers." icone={ListChecks} />
        <Link href="/dossiers" className="bouton w-fit">
          Voir mes clients <ArrowRight size={16} />
        </Link>
        <Link href="/calendrier-tiktok" className="bouton-second w-fit">
          Calendrier TikTok <ArrowRight size={16} />
        </Link>
      </section>
    );
  }

  const fin = new Date();
  fin.setUTCHours(23, 59, 59, 999);
  const voitRappels = await aLeDroit(user, "prospects");
  const [etapes, relances] = await Promise.all([
    prisma.dossierEtape.findMany({
      where: { statut: "EN_COURS", dossier: { archiveLe: null } },
      include: {
        etapeModele: { select: { roles: true, rolesCloture: true } },
        dossier: { include: { client: true, procedure: true } },
        taches: true,
        pieces: true,
      },
    }).then((lignes) =>
      lignes.filter(
        (etape) =>
          etape.responsableId === user.id ||
          Boolean(etape.deleguesIds && etape.deleguesIds.split(",").includes(user.id)) ||
          chargeEtape(user, rolesDeLEtape(etape)),
      ),
    ),
    voitRappels
      ? prisma.prospect.findMany({
          where: {
            converti: false,
            relanceLe: { lte: fin },
            ...(aLeRole(user, "COMMERCIAL") && !aLeRole(user, "CEO", "ADMINISTRATEUR", "RESPONSABLE_COMMERCIALE")
              ? { creeParId: user.id }
              : {}),
          },
          orderBy: { relanceLe: "asc" },
        })
      : Promise.resolve([]),
  ]);
  const maintenant = Date.now();
  const dans24h = maintenant + 24 * 60 * 60 * 1000;
  const parEcheance = (a: { limiteLe: Date | null }, b: { limiteLe: Date | null }) =>
    (a.limiteLe?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.limiteLe?.getTime() ?? Number.MAX_SAFE_INTEGER);
  const missions = etapes.flatMap((etape) => tachesOuvertes(etape, user));
  const enRetard = missions.filter((mission) => mission.limiteLe != null && mission.limiteLe.getTime() < maintenant).sort(parEcheance);
  const aRappeler = missions.filter((mission) => mission.limiteLe != null && mission.limiteLe.getTime() >= maintenant && mission.limiteLe.getTime() <= dans24h).sort(parEcheance);
  const aTraiter = missions.filter((mission) => mission.limiteLe == null || mission.limiteLe.getTime() > dans24h).sort(parEcheance);

  if (missions.length === 0 && relances.length === 0) {
    return (
      <section className="grid gap-8">
        <EnTete
          titre="Mes missions"
          icone={ListChecks}
          description="Vos tâches encore ouvertes, sur les étapes en cours. Une tâche déjà faite n'apparaît plus."
        />
        <MissionSociale user={user} />
        <Vide icone={CheckCircle2} titre="Tout est à jour" texte="Aucune tâche ne vous est confiée pour le moment. Les nouvelles missions apparaîtront ici." />
      </section>
    );
  }

  return (
    <section className="grid gap-8">
      <EnTete
        titre="Mes missions"
        icone={ListChecks}
        description="Vos tâches encore ouvertes, sur les étapes en cours. Une tâche déjà faite n'apparaît plus."
        actions={
          <div className="flex gap-2">
            <Badge ton="mission" point>{missions.length} à faire</Badge>
            {enRetard.length ? <Badge ton="cap" point>{enRetard.length} en retard</Badge> : null}
          </div>
        }
      />

      <MissionSociale user={user} />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Colonne titre="En retard" icone={AlarmClock} ton="cap" compte={enRetard.length} vide="Aucun retard.">
          {enRetard.map((mission) => (
            <CarteTache key={mission.id} mission={mission} maintenant={maintenant} />
          ))}
        </Colonne>
        <Colonne titre="À traiter" icone={ListChecks} ton="mission" compte={aTraiter.length} vide="Rien à traiter pour le moment.">
          {aTraiter.map((mission) => (
            <CarteTache key={mission.id} mission={mission} maintenant={maintenant} />
          ))}
        </Colonne>
        <Colonne titre="À rappeler" icone={PhoneCall} ton="edu" compte={aRappeler.length + relances.length} vide="Aucun rappel dans les 24 heures.">
          {aRappeler.map((mission) => (
            <CarteTache key={mission.id} mission={mission} maintenant={maintenant} />
          ))}
          {voitRappels
            ? relances.map((prospect) => (
                <Link key={prospect.id} href={`/prospects/${prospect.id}`} className="carte carte-lien flex items-center gap-3 py-3.5">
                  <Avatar prenom={prospect.prenom} nom={prospect.nom} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{nomComplet(prospect)}</p>
                    <p className="text-xs text-ink/50">{prospect.telephone}</p>
                  </div>
                </Link>
              ))
            : null}
        </Colonne>
      </div>
    </section>
  );
}

function Colonne({
  titre,
  icone: Icone,
  ton,
  compte,
  vide,
  children,
}: {
  titre: string;
  icone: LucideIcon;
  ton: Ton;
  compte: number;
  vide: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col rounded-2xl bg-ink/[0.03] p-3">
      <header className="mb-3 flex items-center justify-between gap-2 px-1">
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <Icone size={16} className={ton === "cap" ? "text-cap" : ton === "edu" ? "text-edu" : "text-mission"} />
          {titre}
        </h2>
        <Badge ton={compte ? ton : "gris"}>{compte}</Badge>
      </header>
      <div className="grid gap-3">
        {children}
        {compte === 0 ? <p className="px-2 py-8 text-center text-sm text-ink/40">{vide}</p> : null}
      </div>
    </section>
  );
}

type Mission = {
  id: string;
  libelle: string;
  etape: string;
  limiteLe: Date | null;
  delegation: boolean;
  dossierId: string;
  reference: string;
  destination: string;
  client: { prenom: string; nom: string };
};

function tachesOuvertes(
  etape: {
    id: string;
    titre: string;
    limiteLe: Date | null;
    delegation: boolean;
    responsableId: string | null;
    deleguesIds?: string | null;
    roles: string;
    etapeModele?: { roles?: string | null; rolesCloture?: string | null } | null;
    taches: { id: string; libelle: string; faite: boolean; obligatoire: boolean }[];
    pieces: { id: string; libelle: string; recue: boolean; obligatoire: boolean }[];
    dossier: { id: string; reference: string; client: { prenom: string; nom: string }; procedure: { destination: string } };
  },
  user: SessionUser,
): Mission[] {
  const base = {
    etape: etape.titre,
    limiteLe: etape.limiteLe,
    delegation: etape.delegation,
    dossierId: etape.dossier.id,
    reference: etape.dossier.reference,
    destination: etape.dossier.procedure.destination,
    client: etape.dossier.client,
  };
  const peutTaches = peutManipulerTache(user, etape);
  const ouvertes = [
    ...(peutTaches
      ? etape.taches.filter((tache) => !tache.faite).map((tache) => ({ ...base, id: tache.id, libelle: tache.libelle }))
      : []),
    ...(peutPiece(user, etape)
      ? etape.pieces.filter((piece) => piece.obligatoire && !piece.recue).map((piece) => ({ ...base, id: piece.id, libelle: piece.libelle }))
      : []),
  ];
  if (ouvertes.length > 0) return ouvertes;
  if (peutCloturer(user, etape)) {
    return [{ ...base, id: `cloture-${etape.id}`, libelle: "Clôturer l'étape" }];
  }
  return [];
}

function CarteTache({ mission, maintenant }: { mission: Mission; maintenant: number }) {
  const retard = mission.limiteLe != null && mission.limiteLe.getTime() < maintenant;
  const rappel = mission.limiteLe != null && !retard && mission.limiteLe.getTime() <= maintenant + 24 * 60 * 60 * 1000;
  return (
    <Link
      href={`/dossiers/${mission.dossierId}`}
      className={`carte carte-lien group relative block overflow-hidden border-l-4 ${retard ? "border-l-cap" : rappel ? "border-l-edu" : mission.delegation ? "border-l-deleg" : "border-l-mission"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar prenom={mission.client.prenom} nom={mission.client.nom} />
          <div className="min-w-0">
            <p className="truncate font-semibold">{nomComplet(mission.client)}</p>
            <p className="truncate text-xs text-ink/50">{mission.reference} · {mission.destination}</p>
          </div>
        </div>
        <Badge ton={retard ? "cap" : "gris"}>{delaiTexte(mission.limiteLe)}</Badge>
      </div>
      <p className="mt-4 text-[15px] font-semibold">{mission.libelle}</p>
      <p className="mt-1 text-xs text-ink/50">{mission.etape}</p>
      <div className="mt-3 flex items-center justify-between text-xs">
        {mission.delegation ? (
          <span className="inline-flex items-center gap-1 font-semibold text-deleg"><Share2 size={13} /> Délégation</span>
        ) : (
          <span />
        )}
        <span className="inline-flex items-center gap-1 font-semibold text-desk opacity-0 transition group-hover:opacity-100">
          Traiter <ArrowRight size={14} />
        </span>
      </div>
    </Link>
  );
}

async function MissionSociale({ user }: { user: SessionUser }) {
  const plan = voitPlanSocial(user);
  const mois = cleMois(new Date());
  const manquant = plan ? (await prisma.publicationSociale.count({ where: { nature: "EDITORIAL", mois } })) === 0 : false;
  return (
    <article className="carte grid gap-3">
      <h2 className="flex items-center gap-2 font-bold"><Share2 size={18} /> {plan ? "Mission social media" : "Calendrier TikTok"}</h2>
      {plan ? <p className="text-sm text-ink/60">Calendrier du mois, visuels de la semaine, publications et rapport. Le calendrier TikTok reste visible par toute l'équipe.</p> : null}
      {manquant ? <Info>Alerte : le calendrier éditorial de {labelMois(new Date(), true)} n'est pas encore préparé.</Info> : null}
      <div className="flex flex-wrap gap-2">
        {plan ? <Link className="bouton-second" href={`/social?vue=editorial&mois=${mois}`}>Calendrier</Link> : null}
        {plan ? <Link className="bouton-second" href={`/social?vue=visuels&mois=${mois}`}>Visuels</Link> : null}
        {plan ? <Link className="bouton-second" href={`/social?vue=publications&mois=${mois}`}>Publications</Link> : null}
        {plan ? <Link className="bouton-second" href={`/social?vue=statistiques&mois=${mois}`}>Rapport du mois</Link> : null}
        {voitDemandesVisuel(user) ? <Link className="bouton-second" href="/social?vue=demandes">Demandes de visuels</Link> : null}
        <Link className="bouton-second" href="/calendrier-tiktok">Calendrier TikTok</Link>
      </div>
    </article>
  );
}
