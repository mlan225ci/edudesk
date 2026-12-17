import { redirect } from "next/navigation";
import { HousePlus, Building2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { xof } from "@/lib/format";
import { Formulaire, FormAction, BoutonEnvoi } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ, EnTete, Vide } from "@/components/ui";
import { peutGererLogements, voitLogements, aLeRole, estLectureSeule } from "@/server/permissions";
import { enregistrerLogement, retirerLogement } from "@/server/suite-actions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Logements" };

function texteAvecLiens(texte: string) {
  const morceaux = texte.split(/(https?:\/\/[^\s]+)/g);
  return morceaux.map((morceau, index) =>
    /^https?:\/\//.test(morceau) ? (
      <a key={index} className="text-desk hover:underline" href={morceau} target="_blank" rel="noreferrer">{morceau}</a>
    ) : (
      <span key={index}>{morceau}</span>
    ),
  );
}

export default async function LogementsPage() {
  const user = await requireUser();
  if (!voitLogements(user)) redirect("/tableau-de-bord");
  const logements = await prisma.logement.findMany({ where: { actif: true }, orderBy: { nom: "asc" } });
  const ecrit = peutGererLogements(user);
  const retire = !estLectureSeule(user) && aLeRole(user, "CEO", "ADMINISTRATEUR");

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Logements"
        icone={Building2}
        description="Référentiel des logements, sur le même principe que les écoles : nom, ville, contact et loyer."
        actions={ecrit ? (
          <Tiroir label="Ajouter un logement" icone={<HousePlus size={16} />} titre="Nouveau logement">
            <Formulaire action={enregistrerLogement} submit="Enregistrer" succes="Logement enregistré" className="grid gap-4">
              <Champ label="Nom"><input className="champ" name="nom" required /></Champ>
              <Champ label="Ville"><input className="champ" name="ville" /></Champ>
              <Champ label="Type"><input className="champ" name="type" placeholder="Studio, colocation…" /></Champ>
              <Champ label="Loyer (F CFA)"><input className="champ" name="loyerXof" inputMode="numeric" /></Champ>
              <Champ label="Contact"><input className="champ" name="contactNom" /></Champ>
              <Champ label="Téléphone"><input className="champ" name="telephone" /></Champ>
              <Champ label="Lien du site"><input className="champ" name="siteWeb" placeholder="https://" /></Champ>
              <Champ label="Notes"><textarea className="champ" name="notes" /></Champ>
            </Formulaire>
          </Tiroir>
        ) : null}
      />
      {logements.length === 0 ? <Vide icone={Building2} titre="Aucun logement" texte="Ajoutez les logements proposés aux candidats." /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {logements.map((logement) => (
            <article key={logement.id} className="carte grid gap-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{logement.nom}</h2>
                  <p className="text-sm text-ink/55">{[logement.ville, logement.type, logement.contactNom, logement.telephone].filter(Boolean).join(" · ") || "Sans précision"}</p>
                </div>
                {logement.loyerXof ? <Badge ton="edu">{xof(logement.loyerXof)}</Badge> : null}
              </div>
              {logement.siteWeb ? (
                <a className="truncate text-sm text-desk hover:underline" href={logement.siteWeb.startsWith("http") ? logement.siteWeb : `https://${logement.siteWeb}`} target="_blank" rel="noreferrer">
                  {logement.siteWeb}
                </a>
              ) : null}
              {logement.notes ? <p className="text-sm text-ink/70 whitespace-pre-wrap">{texteAvecLiens(logement.notes)}</p> : null}
              {retire ? (
                <FormAction action={retirerLogement} succes="Logement retiré" confirmer={`Retirer « ${logement.nom} » du référentiel ?`}>
                  <input type="hidden" name="id" value={logement.id} />
                  <BoutonEnvoi className="bouton-fantome text-xs text-cap">Retirer</BoutonEnvoi>
                </FormAction>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
