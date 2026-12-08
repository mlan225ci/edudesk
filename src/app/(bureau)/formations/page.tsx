import { redirect } from "next/navigation";
import { GraduationCap, Plus } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour, nomComplet } from "@/lib/format";
import { Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ, EnTete, Vide } from "@/components/ui";
import { peutProgrammerFormation } from "@/server/permissions";
import { ajouterSupportFormation, enregistrerObservationFormation, programmerFormation } from "@/server/suite-actions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Formations" };

export default async function FormationsPage() {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") redirect("/tableau-de-bord");
  const aujourdhui = new Date();
  const [sessions, equipe] = await Promise.all([
    prisma.sessionFormation.findMany({
      include: { participants: { include: { user: { select: { id: true, prenom: true, nom: true } } } }, supports: true },
      orderBy: { jour: "asc" },
    }),
    prisma.user.findMany({ where: { actif: true, role: { not: "PARTENAIRE" } }, orderBy: { prenom: "asc" }, select: { id: true, prenom: true, nom: true } }),
  ]);
  const miennes = sessions.filter((session) => session.participants.some((ligne) => ligne.userId === user.id));
  const aVenir = sessions.filter((session) => session.jour >= new Date(aujourdhui.getTime() - 864e5));
  const debutSemaine = new Date(aujourdhui);
  debutSemaine.setHours(0, 0, 0, 0);
  debutSemaine.setDate(debutSemaine.getDate() - ((debutSemaine.getDay() + 6) % 7));
  const finSemaine = new Date(debutSemaine);
  finSemaine.setDate(finSemaine.getDate() + 7);
  const deLaSemaine = sessions.filter((s) => s.jour >= debutSemaine && s.jour < finSemaine);
  const programme = peutProgrammerFormation(user);

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Formations"
        icone={GraduationCap}
        description="Sessions à venir et formations suivies, avec leurs supports."
        actions={programme ? (
          <Tiroir label="Programmer" icone={<Plus size={16} />} titre="Formation à venir">
            <Formulaire action={programmerFormation} submit="Programmer et prévenir" succes="Formation programmée" className="grid gap-4">
              <Champ label="Thème"><input className="champ" name="theme" required /></Champ>
              <Champ label="Lien de la formation (URL)" aide="Ex. lien YouTube, Drive, Notion, Google Meet…"><input className="champ" name="lien" type="url" placeholder="https://" /></Champ>
              <Champ label="Formateur (optionnel)"><input className="champ" name="formateur" placeholder="Formation en ligne" /></Champ>
              <Champ label="Date (optionnelle)"><input className="champ" type="date" name="jour" /></Champ>
              <Champ label="Détail"><textarea className="champ" name="detail" /></Champ>
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Participants</legend>
                {equipe.map((personne) => (
                  <label key={personne.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="participants" value={personne.id} /> {nomComplet(personne)}
                  </label>
                ))}
              </fieldset>
            </Formulaire>
          </Tiroir>
        ) : null}
      />

      <article className="carte grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">Calendrier de la semaine ({formatJour(debutSemaine)} – {formatJour(new Date(finSemaine.getTime() - 864e5))})</h2>
          <Badge ton="edu">{deLaSemaine.length} séance{deLaSemaine.length > 1 ? "s" : ""}</Badge>
        </div>
        {deLaSemaine.length === 0 ? (
          <p className="text-sm text-ink/55">Aucune séance programmée cette semaine.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {deLaSemaine.map((s) => (
              <div key={`sem-${s.id}`} className="rounded-xl bg-paper p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{s.theme}</span>
                  <Badge ton={s.categorie === "COACHING" ? "mission" : "gris"}>{s.categorie === "COACHING" ? "Coaching" : "Formation"}</Badge>
                </div>
                <p className="mt-1 text-xs text-ink/55">{formatJour(s.jour)} · {s.formateur}</p>
                {s.participants.length > 0 ? <p className="mt-1 text-xs text-ink/50">{s.participants.map((p) => nomComplet(p.user)).join(", ")}</p> : null}
              </div>
            ))}
          </div>
        )}
      </article>

      <article className="grid gap-3">
        <h2 className="font-bold">À venir</h2>
        {aVenir.length === 0 ? <Vide icone={GraduationCap} titre="Aucune session" texte="Les formations programmées apparaîtront ici." /> : aVenir.map((session) => (
          <Session key={session.id} session={session} peutJoindre={programme || session.participants.some((ligne) => ligne.userId === user.id)} aujourdhui={aujourdhui} />
        ))}
      </article>

      <article className="grid gap-3">
        <h2 className="font-bold">Mes formations</h2>
        {miennes.length === 0 ? <p className="text-sm text-ink/55">Vous n'êtes inscrit à aucune formation.</p> : miennes.map((session) => (
          <Session key={`moi-${session.id}`} session={session} peutJoindre aujourdhui={aujourdhui} />
        ))}
      </article>
    </section>
  );
}

function Session({
  session,
  peutJoindre,
  aujourdhui,
}: {
  session: {
    id: string;
    theme: string;
    formateur: string;
    jour: Date;
    detail: string | null;
    categorie: string;
    observations: string | null;
    participants: { user: { prenom: string; nom: string } }[];
    supports: { id: string; nom: string }[];
  };
  peutJoindre: boolean;
  aujourdhui: Date;
}) {
  const jour = session.jour.toISOString().slice(0, 10) === aujourdhui.toISOString().slice(0, 10);
  return (
    <article className="carte grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">{session.theme}</h3>
          <p className="text-sm text-ink/55">{formatJour(session.jour)} · {session.formateur}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge ton={session.categorie === "COACHING" ? "mission" : "gris"}>{session.categorie === "COACHING" ? "Coaching" : "Formation"}</Badge>
          {jour ? <Badge ton="edu">En formation</Badge> : null}
        </div>
      </div>
      {session.detail ? <p className="text-sm">{session.detail}</p> : null}
      {session.observations ? (
        <div className="rounded-xl bg-paper px-3 py-2 text-sm">
          <p className="text-xs font-semibold text-ink/55 uppercase">Observations après séance</p>
          <p className="mt-1">{session.observations}</p>
        </div>
      ) : null}
      <p className="text-xs text-ink/50">{session.participants.map((ligne) => nomComplet(ligne.user)).join(", ")}</p>
      <ul className="grid gap-1 text-sm">
        {session.supports.map((support) => (
          <li key={support.id}><a className="text-desk" href={`/api/formations/${support.id}`}>{support.nom}</a></li>
        ))}
      </ul>
      {peutJoindre ? (
        <div className="grid gap-3 pt-1">
          <Formulaire action={enregistrerObservationFormation} submit="Enregistrer l'observation" succes="Observation enregistrée" className="grid gap-2 sm:grid-cols-[auto_1fr_auto] sm:items-end">
            <input type="hidden" name="sessionId" value={session.id} />
            <Champ label="Type">
              <select className="champ" name="categorie" defaultValue={session.categorie}>
                <option value="FORMATION">Formation</option>
                <option value="COACHING">Coaching</option>
              </select>
            </Champ>
            <Champ label="Observations après séance">
              <input className="champ" name="observations" defaultValue={session.observations ?? ""} placeholder="Compte rendu, progrès, points à revoir…" />
            </Champ>
          </Formulaire>
          <Formulaire action={ajouterSupportFormation} submit="Ajouter le support" succes="Support ajouté" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="sessionId" value={session.id} />
            <Champ label="Support pédagogique"><input className="champ" type="file" name="fichier" required /></Champ>
          </Formulaire>
        </div>
      ) : null}
    </article>
  );
}
