import { redirect } from "next/navigation";
import type { TypeConge } from "@prisma/client";
import { Briefcase, CalendarCheck, CalendarDays, CalendarPlus, Check, GraduationCap, Palmtree, X } from "lucide-react";
import { prisma } from "@/lib/db";
import { debutJourAbidjan, formatJour, nomComplet } from "@/lib/format";
import { PRECISIONS_DEPLACEMENT, STATUTS_CONGE, labelRolesCompte, labelTypeConge } from "@/lib/labels";
import { BoutonEnvoi, FormAction, Formulaire } from "@/components/formulaire";
import { Kpi, Panneau } from "@/components/graphiques";
import { Onglets } from "@/components/onglets";
import { Tiroir } from "@/components/tiroir";
import { Avatar, Badge, Champ, Choix, EnTete } from "@/components/ui";
import { demanderConge, retirerConge, traiterConge } from "@/server/actions";
import { peutValiderConges } from "@/server/permissions";
import { lireReglagesRh } from "@/server/rh";
import { requireUser } from "@/server/session";

export const metadata = { title: "Congés" };

const VUES = ["conges", "permissions", "formation", "deplacement"] as const;
type Vue = (typeof VUES)[number];

const TYPES: Record<Vue, TypeConge[]> = {
  conges: ["CONGE", "MALADIE"],
  permissions: ["PERMISSION"],
  formation: ["FORMATION"],
  deplacement: ["DEPLACEMENT"],
};

const TEXTES: Record<Vue, { titre: string; description: string; demande: string }> = {
  conges: {
    titre: "Congés",
    description: "Un congé se demande au moins une semaine avant le jour de départ. La maladie reste possible sans ce délai.",
    demande: "Demander un congé",
  },
  permissions: {
    titre: "Permissions",
    description: "Une permission se demande au moins 48 h avant le jour. La limite est de 10 jours.",
    demande: "Demander une permission",
  },
  formation: {
    titre: "Formation",
    description: "Indiquez qu'un employé est en formation. La direction valide, et l'équipe le voit au planning.",
    demande: "Déclarer une formation",
  },
  deplacement: {
    titre: "Déplacement",
    description: "Indiquez un déplacement administratif ou professionnel : la personne effectue des courses pour l'entreprise.",
    demande: "Déclarer un déplacement",
  },
};

function jours(debut: Date, fin: Date) {
  return Math.round((fin.getTime() - debut.getTime()) / 864e5) + 1;
}

function libelleAbsence(type: TypeConge, precision: string | null) {
  if (type === "DEPLACEMENT" && precision) return `Déplacement ${precision.toLowerCase()}`;
  if (type === "FORMATION") return "En formation";
  if (type === "DEPLACEMENT") return "En déplacement";
  return labelTypeConge(type);
}

const TON = { DEMANDE: "edu", VALIDE: "vert", REFUSE: "cap" } as const;

export default async function CongesPage({ searchParams }: { searchParams: Promise<{ nouveau?: string; vue?: string }> }) {
  const user = await requireUser();
  const LIMITE_PERMISSIONS = (await lireReglagesRh()).plafondPermissions;
  if (user.role === "PARTENAIRE") redirect("/dossiers");
  const { nouveau, vue: demandee } = await searchParams;
  const vue: Vue = VUES.includes(demandee as Vue) ? (demandee as Vue) : "conges";
  const types = TYPES[vue];
  const valideur = peutValiderConges(user);
  const aujourdhui = debutJourAbidjan();
  const debutAnnee = new Date(Date.UTC(aujourdhui.getUTCFullYear(), 0, 1));

  const [miens, enAttente, aVenir, permissionsValidees] = await Promise.all([
    prisma.conge.findMany({ where: { userId: user.id, type: { in: types } }, orderBy: { debut: "desc" }, take: 20 }),
    valideur ? prisma.conge.findMany({ where: { statut: "DEMANDE", type: { in: types } }, include: { user: true }, orderBy: { debut: "asc" } }) : [],
    prisma.conge.findMany({
      where: { statut: "VALIDE", fin: { gte: aujourdhui }, type: { in: types } },
      include: { user: true },
      orderBy: { debut: "asc" },
      take: 20,
    }),
    vue === "permissions"
      ? prisma.conge.findMany({
          where: { type: "PERMISSION", statut: "VALIDE", debut: { gte: debutAnnee } },
          include: { user: { select: { id: true, prenom: true, nom: true, actif: true } } },
        })
      : Promise.resolve([]),
  ]);
  const prisCetteAnnee = miens
    .filter((conge) => conge.statut === "VALIDE" && conge.type === "CONGE" && conge.debut >= debutAnnee)
    .reduce((somme, conge) => somme + jours(conge.debut, conge.fin), 0);
  const mesPermissions = permissionsValidees
    .filter((conge) => conge.userId === user.id)
    .reduce((somme, conge) => somme + jours(conge.debut, conge.fin), 0);
  const parPersonne = new Map<string, { prenom: string; nom: string; jours: number }>();
  for (const conge of permissionsValidees) {
    if (!conge.user.actif) continue;
    const ligne = parPersonne.get(conge.userId) ?? { prenom: conge.user.prenom, nom: conge.user.nom, jours: 0 };
    ligne.jours += jours(conge.debut, conge.fin);
    parPersonne.set(conge.userId, ligne);
  }
  const enCours = aVenir.filter((conge) => conge.debut <= new Date()).length;
  const texte = TEXTES[vue];
  const icone = vue === "formation" ? GraduationCap : vue === "deplacement" ? Briefcase : Palmtree;

  return (
    <section className="grid gap-6">
      <EnTete
        titre={texte.titre}
        icone={icone}
        description={texte.description}
        actions={
          <Tiroir label={texte.demande} icone={<CalendarPlus size={16} />} titre={texte.demande} description="La direction est prévenue et valide." ouvertParDefaut={nouveau === "1"}>
            <Formulaire action={demanderConge} submit="Envoyer la demande" succes="Demande envoyée à la direction" className="grid gap-4">
              {vue === "conges" ? (
                <Choix label="Type" name="type" options={[{ value: "CONGE", label: "Congé" }, { value: "MALADIE", label: "Maladie" }]} />
              ) : (
                <input type="hidden" name="type" value={types[0]} />
              )}
              {vue === "deplacement" ? <Choix label="Nature" name="precision" options={PRECISIONS_DEPLACEMENT} /> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Champ label="Du"><input className="champ" type="date" name="debut" required /></Champ>
                <Champ label="Au (inclus)"><input className="champ" type="date" name="fin" required /></Champ>
              </div>
              <Champ label="Motif"><textarea className="champ" name="motif" rows={3} placeholder="Facultatif" /></Champ>
              {vue === "permissions" && mesPermissions >= LIMITE_PERMISSIONS ? (
                <p className="rounded-xl border border-cap/30 bg-cap/10 px-3.5 py-2.5 text-sm text-cap">Retenue sur salaire pour toute demande au-delà de {LIMITE_PERMISSIONS} jours de permission.</p>
              ) : null}
            </Formulaire>
          </Tiroir>
        }
      />

      <Onglets
        actif={`/conges?vue=${vue}`}
        onglets={[
          { href: "/conges?vue=conges", label: "Congés" },
          { href: "/conges?vue=permissions", label: "Permissions" },
          { href: "/conges?vue=formation", label: "Formation" },
          { href: "/conges?vue=deplacement", label: "Déplacement" },
        ]}
      />

      {vue === "permissions" ? (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Kpi titre="Mes permissions obtenues" valeur={`${mesPermissions} / ${LIMITE_PERMISSIONS}`} icone={CalendarCheck} detail={`jours en ${aujourdhui.getUTCFullYear()}`} ton={mesPermissions > LIMITE_PERMISSIONS ? "cap" : "vert"} />
            <Kpi titre="En permission aujourd'hui" valeur={enCours} icone={CalendarDays} ton="mission" />
            {valideur ? <Kpi titre="Demandes à traiter" valeur={enAttente.length} icone={CalendarDays} ton={enAttente.length ? "edu" : "vert"} /> : null}
          </div>
          {mesPermissions > LIMITE_PERMISSIONS ? (
            <p className="rounded-xl border border-cap/30 bg-cap/10 px-3.5 py-2.5 text-sm text-cap">Retenue sur salaire pour toute demande au-delà de {LIMITE_PERMISSIONS} jours de permission.</p>
          ) : null}
          {valideur ? (
            <Panneau titre="Jours de permission obtenus cette année">
              <ul className="grid gap-2 text-sm">
                {[...parPersonne.entries()].sort((a, b) => b[1].jours - a[1].jours).map(([id, ligne]) => (
                  <li key={id} className="flex items-center justify-between gap-3 rounded-xl bg-paper px-3.5 py-2.5">
                    <span className="font-medium">{nomComplet(ligne)}</span>
                    <span className={ligne.jours > LIMITE_PERMISSIONS ? "font-semibold text-cap" : "text-ink/70"}>
                      {ligne.jours} / {LIMITE_PERMISSIONS} j
                      {ligne.jours > LIMITE_PERMISSIONS ? " · retenue sur salaire" : ""}
                    </span>
                  </li>
                ))}
                {parPersonne.size === 0 ? <li className="py-3 text-center text-ink/50">Aucune permission validée cette année.</li> : null}
              </ul>
            </Panneau>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {vue === "conges" ? <Kpi titre="Mes jours de congé pris" valeur={prisCetteAnnee} icone={CalendarCheck} detail={`en ${aujourdhui.getUTCFullYear()}`} /> : null}
          <Kpi titre={vue === "formation" ? "En formation aujourd'hui" : vue === "deplacement" ? "En déplacement aujourd'hui" : "Absents aujourd'hui"} valeur={enCours} icone={icone} ton="mission" />
          {valideur ? <Kpi titre="Demandes à traiter" valeur={enAttente.length} icone={CalendarDays} ton={enAttente.length ? "edu" : "vert"} /> : null}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid gap-6 self-start">
          {valideur ? (
            <Panneau titre="Demandes à valider" action={enAttente.length ? <Badge ton="edu">{enAttente.length}</Badge> : null}>
              <div className="grid gap-2">
                {enAttente.map((conge) => {
                  const deja = parPersonne.get(conge.userId)?.jours ?? 0;
                  const depassement = conge.type === "PERMISSION" && deja + jours(conge.debut, conge.fin) > LIMITE_PERMISSIONS;
                  return (
                    <div key={conge.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-ink/[0.06] p-3 text-sm">
                      <Avatar prenom={conge.user.prenom} nom={conge.user.nom} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{nomComplet(conge.user)} <span className="font-normal text-ink/45">· {labelRolesCompte(conge.user.role, conge.user.autresRoles)}</span></p>
                        <p className="text-xs text-ink/60">
                          {libelleAbsence(conge.type, conge.precision)} · {formatJour(conge.debut)} → {formatJour(conge.fin)} · <span className="font-semibold">{jours(conge.debut, conge.fin)} j</span>
                        </p>
                        {conge.motif ? <p className="mt-0.5 text-xs text-ink/50 italic">« {conge.motif} »</p> : null}
                        {depassement ? <p className="mt-1 text-xs font-semibold text-cap">Retenue sur salaire pour toute demande au-delà de {LIMITE_PERMISSIONS} jours de permission.</p> : null}
                      </div>
                      <FormAction action={traiterConge} succes="Décision enregistrée" className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="congeId" value={conge.id} />
                        <input className="champ w-56 py-1.5 text-xs" name="observation" placeholder="Observation / motif (optionnel)" />
                        <button type="submit" name="decision" value="VALIDE" className="bouton px-3 py-2" title="Valider">
                          <Check size={16} /> Valider
                        </button>
                        <button type="submit" name="decision" value="REFUSE" className="bouton-second px-3 py-2 text-cap" title="Refuser">
                          <X size={16} /> Refuser
                        </button>
                      </FormAction>
                    </div>
                  );
                })}
                {enAttente.length === 0 ? <p className="py-4 text-center text-sm text-ink/50">Aucune demande en attente.</p> : null}
              </div>
            </Panneau>
          ) : null}

          <Panneau titre="Mes demandes">
            <ul className="grid gap-2 text-sm">
              {miens.map((conge) => (
                <li key={conge.id} className="flex items-center justify-between gap-2 rounded-xl bg-paper px-3.5 py-2.5">
                  <span>
                    <span className="font-medium">{libelleAbsence(conge.type, conge.precision)}</span>
                    <span className="text-ink/55"> · {formatJour(conge.debut)} → {formatJour(conge.fin)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge ton={TON[conge.statut]} point>{STATUTS_CONGE[conge.statut]}</Badge>
                    {conge.statut === "DEMANDE" ? (
                      <FormAction action={retirerConge} succes="Demande retirée" confirmer="Retirer cette demande ?">
                        <input type="hidden" name="congeId" value={conge.id} />
                        <BoutonEnvoi className="bouton-fantome px-2 py-1 text-xs text-cap">Retirer</BoutonEnvoi>
                      </FormAction>
                    ) : null}
                  </span>
                </li>
              ))}
              {miens.length === 0 ? <li className="py-4 text-center text-ink/50">Aucune demande dans ce volet.</li> : null}
            </ul>
          </Panneau>
        </div>

        <Panneau titre={vue === "formation" ? "En formation" : vue === "deplacement" ? "En déplacement" : vue === "permissions" ? "Permissions à venir" : "Planning des absences"} icone={CalendarDays} className="self-start">
          <ul className="grid gap-2 text-sm">
            {aVenir.map((conge) => {
              const courant = conge.debut <= new Date();
              const etat = conge.type === "FORMATION" ? "En formation" : conge.type === "DEPLACEMENT" ? "En déplacement" : conge.type === "PERMISSION" ? "En permission" : "Absent";
              return (
                <li key={conge.id} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${courant ? "bg-mission/[0.08]" : ""}`}>
                  <Avatar prenom={conge.user.prenom} nom={conge.user.nom} taille="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{nomComplet(conge.user)}</p>
                    <p className="text-xs text-ink/50">{libelleAbsence(conge.type, conge.precision)}</p>
                  </div>
                  <span className={`text-right text-xs ${courant ? "font-semibold text-[#a35a12]" : "text-ink/60"}`}>
                    {courant ? `${etat} jusqu'au ${formatJour(conge.fin)}` : `${formatJour(conge.debut)} → ${formatJour(conge.fin)}`}
                  </span>
                </li>
              );
            })}
            {aVenir.length === 0 ? <li className="py-4 text-center text-ink/50">Rien de prévu pour le moment.</li> : null}
          </ul>
        </Panneau>
      </div>
    </section>
  );
}
