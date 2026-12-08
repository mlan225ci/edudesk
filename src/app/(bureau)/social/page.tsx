import Link from "next/link";
import { redirect } from "next/navigation";
import { BarChart3, CalendarRange, Clapperboard, ImagePlus, Megaphone, Plus, Share2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { cleMois, formatJour, labelMois, moisDepuisCle } from "@/lib/format";
import { ajouterJours, HEURES_TIKTOK, JOURS_TIKTOK, labelPriorite, labelStatutSocial, lundiUtc, PRIORITES_SOCIALES, RESEAUX_SOCIAUX, STATUTS_SOCIAUX } from "@/lib/social";
import { BoutonEnvoi, FormAction, Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ, EnTete, Info, Vide } from "@/components/ui";
import { Onglets } from "@/components/onglets";
import { aLeDroit } from "@/server/acces";
import { aLeRole, peutDemanderVisuel, peutEcrireSocial, voitDemandesVisuel, voitPlanSocial } from "@/server/permissions";
import { ajouterPublication, demanderVisuel, enregistrerCreneauTiktok, majPublication, majVisuel, supprimerPublication } from "@/server/social-actions";
import { enregistrerStatsReseau, envoyerAnnonce } from "@/server/suite-actions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Social media" };

const TON_STATUT = { A_TRAITER: "mission", EN_COURS: "edu", TERMINE: "vert" } as const;
const TON_PRIORITE = { HAUTE: "cap", MOYENNE: "mission", NORMALE: "gris" } as const;

function cleJour(date: Date) {
  return date.toISOString().slice(0, 10);
}

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ vue?: string; mois?: string; semaine?: string }> }) {
  const user = await requireUser();
  if (!(await aLeDroit(user, "social")) || !voitPlanSocial(user)) redirect("/tableau-de-bord");
  const params = await searchParams;
  const plan = voitPlanSocial(user);
  const demandes = voitDemandesVisuel(user);
  const ecrit = peutEcrireSocial(user);
  const demandeVisuel = peutDemanderVisuel(user);
  const vues = [
    ...(plan ? ["editorial", "visuels", "publications", "statistiques"] : []),
    ...(demandes ? ["demandes"] : []),
    "tiktok",
  ];
  const vue = vues.includes(params.vue ?? "") ? params.vue! : vues[0];
  const mois = /^\d{4}-\d{2}$/.test(params.mois ?? "") ? moisDepuisCle(params.mois) : moisDepuisCle(cleMois(new Date()));
  const cle = cleMois(mois);
  const lundiDemande = params.semaine && /^\d{4}-\d{2}-\d{2}$/.test(params.semaine) ? new Date(`${params.semaine}T12:00:00.000Z`) : lundiUtc(new Date());
  const lundi = lundiUtc(lundiDemande);
  const vendredi = ajouterJours(lundi, 4);

  const [publications, creneaux, visuels, stats, envois] = await Promise.all([
    plan ? prisma.publicationSociale.findMany({ where: { mois: cle }, orderBy: [{ priorite: "asc" }, { creeLe: "desc" }] }) : Promise.resolve([]),
    prisma.creneauTiktok.findMany({ where: { semaine: lundi }, orderBy: [{ jour: "asc" }, { heure: "asc" }] }),
    demandes
      ? prisma.demandeVisuel.findMany({
          where: plan || aLeRole(user, "RESPONSABLE_COMMERCIALE") ? {} : { auteurId: user.id },
          orderBy: { creeLe: "desc" },
        })
      : Promise.resolve([]),
    plan ? prisma.statReseau.findMany({ where: { mois: cle }, orderBy: { reseau: "asc" } }) : Promise.resolve([]),
    plan ? prisma.envoiGroupe.findMany({ orderBy: { creeLe: "desc" }, take: 8 }) : Promise.resolve([]),
  ]);

  const editorial = publications.filter((item) => item.nature === "EDITORIAL");
  const visuelsSemaine = publications.filter((item) => item.nature === "VISUEL");
  const posts = publications.filter((item) => item.nature === "PUBLICATION");
  const alerteMois = plan && editorial.length === 0;
  const precedent = cleMois(new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth() - 1, 1)));
  const suivant = cleMois(new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth() + 1, 1)));

  return (
    <section className="grid gap-6">
      <EnTete
        titre={vue === "tiktok" ? "Calendrier TikTok" : "Social media"}
        icone={vue === "tiktok" ? Clapperboard : Share2}
        description={
          vue === "tiktok"
            ? "Le planning de la semaine, du lundi au vendredi, de 07h à 17h30. Visible par toute l'équipe."
            : "Le calendrier éditorial, les visuels, les publications et le planning TikTok sont réservés au Social manager, à la direction et au responsable commercial."
        }
      />

      <Onglets
        actif={
          vue === "demandes" ? "/social?vue=demandes"
          : vue === "tiktok" ? `/social?vue=tiktok&semaine=${cleJour(lundi)}`
          : `/social?vue=${vue}&mois=${cle}`
        }
        onglets={[
          ...(plan
            ? [
                { href: `/social?vue=editorial&mois=${cle}`, label: "Calendrier" },
                { href: `/social?vue=visuels&mois=${cle}`, label: "Visuels" },
                { href: `/social?vue=publications&mois=${cle}`, label: "Publications" },
                { href: `/social?vue=statistiques&mois=${cle}`, label: "Rapport" },
              ]
            : []),
          ...(demandes ? [{ href: "/social?vue=demandes", label: "Demandes de visuels", nombre: visuels.filter((item) => item.statut !== "TERMINE").length }] : []),
          { href: `/social?vue=tiktok&semaine=${cleJour(lundi)}`, label: "TikTok" },
        ]}
      />

      {alerteMois && vue !== "tiktok" ? (
        <Info>Alerte : le calendrier éditorial de {labelMois(mois, true)} n'est pas encore préparé.</Info>
      ) : null}

      {vue === "editorial" ? (
        <BlocMois
          cle={cle}
          precedent={precedent}
          suivant={suivant}
          vue="editorial"
          titre={`Calendrier éditorial · ${labelMois(mois, true)}`}
          ecrit={ecrit}
          nature="EDITORIAL"
          mois={cle}
          lignes={editorial}
          vide="Aucun sujet n'est prévu pour ce mois."
        />
      ) : null}

      {vue === "visuels" ? (
        <BlocMois
          cle={cle}
          precedent={precedent}
          suivant={suivant}
          vue="visuels"
          titre="Création des visuels hebdomadaires"
          ecrit={ecrit}
          nature="VISUEL"
          mois={cle}
          lignes={visuelsSemaine}
          vide="Aucun visuel n'est planifié ce mois-ci."
          avecDate
        />
      ) : null}

      {vue === "publications" ? (
        <BlocMois
          cle={cle}
          precedent={precedent}
          suivant={suivant}
          vue="publications"
          titre="Publications Facebook, Instagram, LinkedIn et TikTok"
          ecrit={ecrit}
          nature="PUBLICATION"
          mois={cle}
          lignes={posts}
          vide="Aucune publication n'est programmée ce mois-ci."
          avecReseau
          avecDate
        />
      ) : null}

      {vue === "statistiques" ? (
        <article className="carte grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-bold"><BarChart3 size={18} /> Rapport mensuel · {labelMois(mois, true)}</h2>
            <span className="flex gap-2 text-sm">
              <Link className="bouton-fantome" href={`/social?vue=statistiques&mois=${precedent}`}>Mois précédent</Link>
              <Link className="bouton-fantome" href={`/social?vue=statistiques&mois=${suivant}`}>Mois suivant</Link>
            </span>
          </div>
          <p className="text-sm text-ink/55">Saisie manuelle des chiffres du mois, pour le rapport des réseaux.</p>
          {ecrit ? (
            <Formulaire action={enregistrerStatsReseau} submit="Enregistrer les chiffres" succes="Chiffres enregistrés" className="grid gap-3 sm:grid-cols-4">
              <input type="hidden" name="mois" value={cle} />
              <Champ label="Réseau">
                <select className="champ" name="reseau" required>
                  {RESEAUX_SOCIAUX.map((reseau) => <option key={reseau}>{reseau}</option>)}
                </select>
              </Champ>
              <Champ label="Abonnés"><input className="champ" name="abonnes" inputMode="numeric" defaultValue="0" /></Champ>
              <Champ label="Portée"><input className="champ" name="portee" inputMode="numeric" defaultValue="0" /></Champ>
              <Champ label="Interactions"><input className="champ" name="interactions" inputMode="numeric" defaultValue="0" /></Champ>
            </Formulaire>
          ) : null}
          <div className="grid gap-3 md:grid-cols-2">
            {RESEAUX_SOCIAUX.map((reseau) => {
              const ligne = stats.find((item) => item.reseau === reseau);
              return (
                <div key={reseau} className="rounded-xl border border-ink/10 px-3 py-3 text-sm">
                  <p className="font-semibold">{reseau}</p>
                  <p className="text-ink/60">{ligne ? `${ligne.abonnes} abonnés · portée ${ligne.portee} · ${ligne.interactions} interactions` : "Pas encore saisi"}</p>
                </div>
              );
            })}
          </div>
          {ecrit ? (
            <Formulaire action={envoyerAnnonce} submit="Envoyer l'annonce" succes="Annonce mise en file" className="grid gap-3 border-t border-ink/10 pt-4">
              <h3 className="font-semibold">Annonce SMS</h3>
              <p className="text-sm text-ink/55">Clients ou prospects qui acceptent encore les annonces. Le mot STOP est ajouté s'il manque. L'envoi respecte les heures ouvrables.</p>
              <Champ label="Destinataires">
                <select className="champ" name="segment" required>
                  <option value="clients">Clients actifs</option>
                  <option value="prospects">Prospects non convertis</option>
                </select>
              </Champ>
              <Champ label="Message"><textarea className="champ min-h-24" name="texte" required placeholder="Session en direct ce soir sur TikTok…" /></Champ>
            </Formulaire>
          ) : null}
          {envois.length ? (
            <ul className="grid gap-1 text-xs text-ink/55">
              {envois.map((envoi) => <li key={envoi.id}>{envoi.auteurNom} · {envoi.segment} · {envoi.nombre} numéro(s) · {formatJour(envoi.creeLe)}</li>)}
            </ul>
          ) : null}
        </article>
      ) : null}

      {vue === "demandes" ? (
        <article className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold">Demandes de visuels</h2>
            {demandeVisuel ? (
              <Tiroir label="Nouvelle demande" icone={<Plus size={16} />} titre="Demander un visuel">
                <Formulaire action={demanderVisuel} submit="Envoyer la demande" succes="Demande envoyée" className="grid gap-4">
                  <Champ label="Format"><input className="champ" name="format" placeholder="Story, carré, bannière…" required /></Champ>
                  <Champ label="Objectif du visuel"><textarea className="champ min-h-24" name="objectif" required placeholder="Ce que le visuel doit faire comprendre" /></Champ>
                  <Champ label="Détails"><textarea className="champ min-h-20" name="detail" placeholder="Textes, couleurs, pièces à montrer…" /></Champ>
                  <Champ label="À terminer le"><input className="champ" type="date" name="echeanceLe" required /></Champ>
                </Formulaire>
              </Tiroir>
            ) : null}
          </div>
          {visuels.length === 0 ? (
            <Vide icone={ImagePlus} titre="Aucune demande" texte="La direction et le service commercial peuvent demander un visuel." />
          ) : (
            <div className="grid gap-3">
              {visuels.map((demande) => (
                <article key={demande.id} className="carte grid gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{demande.format}</p>
                      <p className="text-sm text-ink/70">{demande.objectif}</p>
                      {demande.detail ? <p className="mt-1 text-sm text-ink/55">{demande.detail}</p> : null}
                      <p className="mt-1 text-xs text-ink/45">{demande.auteurNom} · à terminer le {formatJour(demande.echeanceLe)}</p>
                    </div>
                    <Badge ton={TON_STATUT[demande.statut as keyof typeof TON_STATUT] ?? "gris"} point>{labelStatutSocial(demande.statut)}</Badge>
                  </div>
                  {ecrit ? (
                    <FormAction action={majVisuel} succes="Statut mis à jour" className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={demande.id} />
                      <select className="champ w-auto py-2 text-xs" name="statut" defaultValue={demande.statut}>
                        {STATUTS_SOCIAUX.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                      </select>
                      <BoutonEnvoi className="bouton-second px-3 py-2 text-xs">Mettre à jour</BoutonEnvoi>
                    </FormAction>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </article>
      ) : null}

      {vue === "tiktok" ? (
        <article className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold">Semaine du {formatJour(lundi)} au {formatJour(vendredi)}</p>
            <span className="flex gap-2">
              <Link className="bouton-fantome" href={`/social?vue=tiktok&semaine=${cleJour(ajouterJours(lundi, -7))}`}>Semaine précédente</Link>
              <Link className="bouton-fantome" href={`/social?vue=tiktok&semaine=${cleJour(ajouterJours(lundi, 7))}`}>Semaine suivante</Link>
            </span>
          </div>
          {ecrit ? (
            <Formulaire action={enregistrerCreneauTiktok} submit="Enregistrer le créneau" succes="Calendrier mis à jour" className="carte grid gap-3 md:grid-cols-3">
              <input type="hidden" name="semaine" value={cleJour(lundi)} />
              <Champ label="Jour">
                <select className="champ" name="jour" required defaultValue="Lundi">
                  {JOURS_TIKTOK.map((jour) => <option key={jour}>{jour}</option>)}
                </select>
              </Champ>
              <Champ label="Heure">
                <select className="champ" name="heure" required defaultValue="07h00">
                  {HEURES_TIKTOK.map((heure) => <option key={heure}>{heure}</option>)}
                </select>
              </Champ>
              <Champ label="Sujet"><input className="champ" name="sujet" placeholder="Laisser vide pour effacer" /></Champ>
            </Formulaire>
          ) : (
            <Info>Le social media prépare ce calendrier. Toute l'équipe peut le consulter.</Info>
          )}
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
      ) : null}
    </section>
  );
}

function BlocMois({
  cle,
  precedent,
  suivant,
  vue,
  titre,
  ecrit,
  nature,
  mois,
  lignes,
  vide,
  avecReseau = false,
  avecDate = false,
}: {
  cle: string;
  precedent: string;
  suivant: string;
  vue: string;
  titre: string;
  ecrit: boolean;
  nature: "EDITORIAL" | "VISUEL" | "PUBLICATION";
  mois: string;
  lignes: { id: string; titre: string; detail: string | null; reseau: string | null; priorite: string; statut: string; echeanceLe: Date | null; auteurNom: string }[];
  vide: string;
  avecReseau?: boolean;
  avecDate?: boolean;
}) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-bold"><CalendarRange size={18} /> {titre}</h2>
        <span className="flex flex-wrap gap-2">
          <Link className="bouton-fantome" href={`/social?vue=${vue}&mois=${precedent}`}>Mois précédent</Link>
          <Link className="bouton-fantome" href={`/social?vue=${vue}&mois=${suivant}`}>Mois suivant</Link>
          {ecrit ? (
            <Tiroir label="Ajouter" icone={<Plus size={16} />} titre={titre}>
              <Formulaire action={ajouterPublication} submit="Ajouter" succes="Ajouté au planning" className="grid gap-4">
                <input type="hidden" name="nature" value={nature} />
                <input type="hidden" name="mois" value={mois} />
                {avecReseau ? (
                  <Champ label="Réseau">
                    <select className="champ" name="reseau" required defaultValue="Facebook">
                      {RESEAUX_SOCIAUX.map((reseau) => <option key={reseau}>{reseau}</option>)}
                    </select>
                  </Champ>
                ) : null}
                <Champ label="Titre"><input className="champ" name="titre" required /></Champ>
                <Champ label="Détail"><textarea className="champ min-h-20" name="detail" /></Champ>
                {avecDate ? <Champ label="Date"><input className="champ" type="date" name="echeanceLe" /></Champ> : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Champ label="Priorité">
                    <select className="champ" name="priorite" defaultValue="NORMALE">
                      {PRIORITES_SOCIALES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </Champ>
                  <Champ label="Statut">
                    <select className="champ" name="statut" defaultValue="A_TRAITER">
                      {STATUTS_SOCIAUX.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </Champ>
                </div>
              </Formulaire>
            </Tiroir>
          ) : null}
        </span>
      </div>
      {lignes.length === 0 ? (
        <Vide icone={nature === "EDITORIAL" ? Megaphone : ImagePlus} titre="Rien pour ce mois" texte={vide} />
      ) : (
        <div className="grid gap-3">
          {lignes.map((ligne) => (
            <article key={ligne.id} className="carte grid gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{ligne.reseau ? `${ligne.reseau} · ` : ""}{ligne.titre}</p>
                  {ligne.detail ? <p className="text-sm text-ink/65">{ligne.detail}</p> : null}
                  <p className="mt-1 text-xs text-ink/45">{ligne.auteurNom}{ligne.echeanceLe ? ` · ${formatJour(ligne.echeanceLe)}` : ""}</p>
                </div>
                <span className="flex gap-2">
                  <Badge ton={TON_PRIORITE[ligne.priorite as keyof typeof TON_PRIORITE] ?? "gris"}>{labelPriorite(ligne.priorite)}</Badge>
                  <Badge ton={TON_STATUT[ligne.statut as keyof typeof TON_STATUT] ?? "gris"} point>{labelStatutSocial(ligne.statut)}</Badge>
                </span>
              </div>
              {ecrit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <FormAction action={majPublication} succes="Planning mis à jour" className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={ligne.id} />
                    <select className="champ w-auto py-2 text-xs" name="priorite" defaultValue={ligne.priorite}>
                      {PRIORITES_SOCIALES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                    <select className="champ w-auto py-2 text-xs" name="statut" defaultValue={ligne.statut}>
                      {STATUTS_SOCIAUX.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                    <BoutonEnvoi className="bouton-second px-3 py-2 text-xs">Mettre à jour</BoutonEnvoi>
                  </FormAction>
                  <FormAction action={supprimerPublication} succes="Retiré du planning" confirmer="Retirer cet élément du planning ?" className="ml-auto">
                    <input type="hidden" name="id" value={ligne.id} />
                    <BoutonEnvoi className="bouton-fantome px-3 py-2 text-xs text-cap">Supprimer</BoutonEnvoi>
                  </FormAction>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
