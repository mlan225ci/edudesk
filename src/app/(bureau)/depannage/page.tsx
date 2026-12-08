import { redirect } from "next/navigation";
import { Plus, Wrench } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour } from "@/lib/format";
import { Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ, EnTete, Vide } from "@/components/ui";
import { aLeDroit } from "@/server/acces";
import { estLectureSeule, peutStatutDepannage, voitTousDepannages } from "@/server/permissions";
import { demanderDepannage, majDepannage } from "@/server/social-actions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Dépannage" };

const TYPES = [
  { value: "ACHAT", label: "Achat de matériels de bureau" },
  { value: "DEPANNAGE", label: "Dépannage" },
] as const;

const STATUTS = [
  { value: "A_TRAITER", label: "À traiter" },
  { value: "EN_COURS", label: "En cours de traitement" },
  { value: "TERMINE", label: "Terminé" },
  { value: "AUTRE", label: "Autres raisons" },
] as const;

const TON = { A_TRAITER: "mission", EN_COURS: "edu", TERMINE: "vert", AUTRE: "gris" } as const;

export default async function DepannagePage() {
  const user = await requireUser();
  if (!(await aLeDroit(user, "depannage"))) redirect("/tableau-de-bord");
  const toutes = voitTousDepannages(user);
  const suit = peutStatutDepannage(user);
  const demandes = await prisma.demandeDepannage.findMany({
    where: toutes ? {} : { auteurId: user.id },
    orderBy: { creeLe: "desc" },
  });

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Dépannage"
        icone={Wrench}
        description="Chaque collaborateur peut demander un achat ou un dépannage pour son bureau, puis suivre l'avancement. Les moyens généraux et la direction traitent la demande."
        actions={
          user.role === "PARTENAIRE" || estLectureSeule(user) ? null : (
            <Tiroir label="Nouvelle demande" icone={<Plus size={16} />} titre="Nouvelle demande">
              <Formulaire action={demanderDepannage} submit="Envoyer la demande" succes="Demande envoyée" className="grid gap-4">
                <Champ label="Type d'action">
                  <select className="champ" name="type" required defaultValue="DEPANNAGE">
                    {TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                </Champ>
                <Champ label="Urgence">
                  <select className="champ" name="urgence" defaultValue="NORMALE">
                    <option value="NORMALE">Normale</option>
                    <option value="HAUTE">Haute</option>
                  </select>
                </Champ>
                <Champ label="Précision" aide="Rallonge, chaise, souci informatique, serrure, plomberie…">
                  <textarea className="champ min-h-28" name="detail" required placeholder="Décrivez le besoin" />
                </Champ>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="besoinFonds" value="1" /> Cette demande nécessite un fonds
                </label>
                <Champ label="Montant du fonds, si besoin (F CFA)"><input className="champ" name="montantXof" inputMode="numeric" placeholder="0" /></Champ>
              </Formulaire>
            </Tiroir>
          )
        }
      />

      {toutes && demandes.length > 0 ? (() => {
        const maintenant = new Date();
        const debutMois = new Date(maintenant.getFullYear(), maintenant.getMonth(), 1);
        const duMois = demandes.filter((d) => d.creeLe >= debutMois);
        const terminees = duMois.filter((d) => d.statut === "TERMINE").length;
        const enCours = duMois.filter((d) => d.statut === "EN_COURS").length;
        const aTraiter = duMois.filter((d) => d.statut === "A_TRAITER").length;
        const enRetard = duMois.filter((d) => d.statut !== "TERMINE" && (maintenant.getTime() - d.creeLe.getTime()) > 7 * 86400_000).length;
        const taux = duMois.length ? Math.round((terminees / duMois.length) * 100) : 0;
        const moisLabel = maintenant.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
        return (
          <article className="carte grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Rapport mensuel · Moyens généraux ({moisLabel})</h2>
              <Badge ton={taux >= 80 ? "vert" : "mission"}>{taux}% résolues</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl bg-paper p-3"><dt className="text-xs text-ink/50">Total du mois</dt><dd className="text-xl font-bold tabular-nums">{duMois.length}</dd></div>
              <div className="rounded-xl bg-paper p-3"><dt className="text-xs text-ink/50">Terminées</dt><dd className="text-xl font-bold text-emerald-700 tabular-nums">{terminees}</dd></div>
              <div className="rounded-xl bg-paper p-3"><dt className="text-xs text-ink/50">En cours</dt><dd className="text-xl font-bold text-desk tabular-nums">{enCours}</dd></div>
              <div className="rounded-xl bg-paper p-3"><dt className="text-xs text-ink/50">À traiter</dt><dd className="text-xl font-bold text-amber-700 tabular-nums">{aTraiter}</dd></div>
              <div className="rounded-xl bg-paper p-3"><dt className="text-xs text-ink/50">En retard (&gt; 7 j)</dt><dd className="text-xl font-bold text-rose-700 tabular-nums">{enRetard}</dd></div>
            </dl>
          </article>
        );
      })() : null}

      {demandes.length === 0 ? (
        <Vide icone={Wrench} titre="Aucune demande" texte={toutes ? "Les demandes de l'équipe apparaîtront ici." : "Vous n'avez pas encore de demande en cours."} />
      ) : (
        <div className="grid gap-3">
          {demandes.map((demande) => {
            const echeance = new Date(demande.creeLe.getTime() + 7 * 86400_000);
            const retardJours = demande.statut !== "TERMINE" ? Math.floor((Date.now() - echeance.getTime()) / 86400_000) : 0;
            return (
            <article key={demande.id} className="carte grid gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-ink/45 uppercase">{TYPES.find((type) => type.value === demande.type)?.label}</p>
                  <p className="mt-1 font-medium">{demande.detail}</p>
                  <p className="mt-1 text-xs text-ink/45">
                    {demande.auteurNom} · {formatJour(demande.creeLe)} · {demande.urgence === "HAUTE" ? "Urgence haute" : "Urgence normale"} · Délai 7 j : {formatJour(echeance)}
                    {demande.precision ? ` · ${demande.precision}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {retardJours > 0 ? <Badge ton="cap">En retard (+{retardJours} j)</Badge> : null}
                  <Badge ton={TON[demande.statut as keyof typeof TON] ?? "gris"} point>{STATUTS.find((item) => item.value === demande.statut)?.label ?? demande.statut}</Badge>
                </div>
              </div>
              {suit ? (
                <Formulaire action={majDepannage} submit="Enregistrer le statut" succes="Statut mis à jour" className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={demande.id} />
                  <Champ label="Statut">
                    <select className="champ w-auto" name="statut" defaultValue={demande.statut === "A_TRAITER" ? "EN_COURS" : demande.statut}>
                      {STATUTS.filter((item) => item.value !== "A_TRAITER").map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </Champ>
                  <Champ label="Précision si autres raisons">
                    <input className="champ" name="precision" defaultValue={demande.precision ?? ""} placeholder="La raison" />
                  </Champ>
                </Formulaire>
              ) : null}
            </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
