import Link from "next/link";
import type { Role, TypeConge } from "@prisma/client";
import { Trash2 } from "lucide-react";
import { debutJourAbidjan, formatJour, nomComplet } from "@/lib/format";
import { labelRolesCompte, labelTypeConge } from "@/lib/labels";
import { FormAction, Formulaire } from "@/components/formulaire";
import { HeureTeintee, LegendePointage } from "@/components/heures-pointage";
import { Champ, Badge } from "@/components/ui";
import { UploadContratPdf } from "@/components/upload-contrat-pdf";
import {
  ajouterObservation,
  ajouterPoste,
  ajouterReunion,
  ajouterSanction,
  enregistrerPoste,
  retirerPoste,
  retirerReunion,
  retirerSanction,
  supprimerPointage,
} from "@/server/rh-actions";
import {
  HEURE_LIMITE,
  JOURS_PAR_MOIS,
  MOIS_POUR_CONGE,
  REGLAGES_RH,
  type ReglagesRh,
  ajouterJours,
  cleJour,
  congesAcquis,
  debutMoisDe,
  finMoisDe,
  estEnRetard,
  formatDixieme,
  heureCourte,
  tonArrivee,
  tonDepart,
  jourOuvre,
  joursOuvrables,
  libelleJour,
  libelleMois,
  libelleStatutReunion,
  moisDeService,
} from "@/server/rh";

export type Collaborateur = {
  id: string;
  prenom: string;
  nom: string;
  role: Role;
  autresRoles: Role[];
  poste: { id: string; libelle: string; embaucheLe: Date | null; contratFinLe: Date | null; contratPdfNom?: string | null; userId: string | null } | null;
};

type PointageLigne = { id?: string; userId: string; jour: Date; arrivee: string | null; pauseDebut?: string | null; pauseFin?: string | null; depart: string | null; motif?: string | null };

function HeuresJour({ ligne, reglages }: { ligne?: PointageLigne; reglages: ReglagesRh }) {
  return (
    <span className="inline-flex flex-col items-center gap-0.5">
      <span className="inline-flex items-center gap-1">
        <HeureTeintee valeur={ligne?.arrivee ?? null} ton={tonArrivee(ligne?.arrivee, reglages.heureLimite, reglages.heureRetard)} />
        <span className="text-ink/25">·</span>
        <HeureTeintee valeur={ligne?.depart ?? null} ton={tonDepart(ligne?.depart, reglages.heureFermeture)} titre={ligne?.motif ?? undefined} />
      </span>
      {ligne?.pauseDebut ? (
        <span className="text-[10px] text-ink/50">Pause {ligne.pauseDebut}{ligne.pauseFin ? `–${ligne.pauseFin}` : "…"}</span>
      ) : null}
      {ligne?.motif ? <span className="max-w-28 truncate text-[10px] font-medium text-cap" title={ligne.motif}>{ligne.motif}</span> : null}
    </span>
  );
}

function clePointage(userId: string, jour: Date) {
  return `${userId}:${cleJour(jour)}`;
}

function joursConges(debut: Date, fin: Date) {
  return Math.round((debutJour(fin).getTime() - debutJour(debut).getTime()) / 864e5) + 1;
}

function debutJour(date: Date) {
  return new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export function acquisDuMois(embauche: Date, aujourdhui: Date, joursParMois = JOURS_PAR_MOIS) {
  const avant = ajouterJours(debutMoisDe(aujourdhui), -1);
  return congesAcquis(moisDeService(embauche, aujourdhui) - moisDeService(embauche, avant), joursParMois);
}

export function Pointage({
  equipe,
  lundi,
  feries,
  pointages,
  reglages = REGLAGES_RH,
}: {
  equipe: Collaborateur[];
  lundi: Date;
  feries: Set<string>;
  pointages: PointageLigne[];
  reglages?: ReglagesRh;
}) {
  const jours = joursOuvrables(lundi);
  const parCle = new Map(pointages.map((ligne) => [clePointage(ligne.userId, ligne.jour), ligne]));
  const mois = debutMoisDe(lundi);
  const finMois = ajouterJours(new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth() + 1, 1)), -1);
  const precedent = cleJour(ajouterJours(lundi, -7));
  const suivant = cleJour(ajouterJours(lundi, 7));

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink/60">
          Semaine du {formatJour(lundi)}. Chaque collaborateur pointe depuis son tableau de bord. Vert jusqu'à {heureCourte(reglages.heureLimite)}, orange ensuite, rouge après {heureCourte(reglages.heureRetard)}. Départ vert dès {heureCourte(reglages.heureFermeture)}.
        </p>
        <div className="flex gap-2">
          <Link className="bouton-second" href={`/rh?onglet=pointage&semaine=${precedent}`}>Semaine précédente</Link>
          <Link className="bouton-second" href={`/rh?onglet=pointage&semaine=${suivant}`}>Semaine suivante</Link>
        </div>
      </div>
        <LegendePointage ouverture={heureCourte(reglages.heureLimite)} retard={heureCourte(reglages.heureRetard)} fermeture={heureCourte(reglages.heureFermeture)} />
        <div className="carte overflow-x-auto p-0">
          <table className="tableau min-w-[980px]">
            <thead>
              <tr>
                <th className="!pl-5" rowSpan={2}>Poste</th>
                {jours.map((jour) => (
                  <th key={cleJour(jour)} colSpan={2} className="text-center">
                    {libelleJour(jour)}
                    {feries.has(cleJour(jour)) ? <span className="mt-0.5 block text-[11px] font-medium text-edu">Férié</span> : null}
                  </th>
                ))}
                <th className="text-right" rowSpan={2}>Retards semaine</th>
                <th className="!pr-5 text-right" rowSpan={2}>Retards {libelleMois(mois)}</th>
              </tr>
              <tr>
                {jours.map((jour) => (
                  <th key={`${cleJour(jour)}-heures`} colSpan={2} className="text-center text-[11px] font-medium text-ink/45">
                    Arrivée · Départ
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {equipe.map((personne) => {
                const semaine = jours.filter((jour) => !feries.has(cleJour(jour)) && estEnRetard(parCle.get(clePointage(personne.id, jour))?.arrivee, reglages.heureLimite)).length;
                const moisRetards = pointages.filter((ligne) => ligne.userId === personne.id && ligne.jour >= mois && ligne.jour <= finMois && jourOuvre(ligne.jour) && !feries.has(cleJour(ligne.jour)) && estEnRetard(ligne.arrivee, reglages.heureLimite)).length;
                return (
                  <tr key={personne.id}>
                    <td className="!pl-5">
                      <Link href={`/rh?onglet=pointage&personne=${personne.id}&mois=${cleJour(mois).slice(0, 7)}`} className="block font-semibold text-desk hover:underline">{personne.poste?.libelle ?? labelRolesCompte(personne.role, personne.autresRoles)}</Link>
                      <Link href={`/rh?onglet=pointage&personne=${personne.id}&mois=${cleJour(mois).slice(0, 7)}`} className="block text-xs text-ink/45 hover:underline">{nomComplet(personne)}</Link>
                    </td>
                    {jours.map((jour) => {
                      const ligne = parCle.get(clePointage(personne.id, jour));
                      const ferme = feries.has(cleJour(jour));
                      const cle = `${personne.id}:${cleJour(jour)}`;
                      return (
                        <td key={cle} colSpan={2}>
                          <div className="flex justify-center text-sm tabular-nums">
                            {ferme ? <span className="text-edu">Férié</span> : <HeuresJour ligne={ligne} reglages={reglages} />}
                          </div>
                        </td>
                      );
                    })}
                    <td className={`text-right font-semibold ${semaine ? "text-cap" : "text-ink/50"}`}>{semaine}</td>
                    <td className={`!pr-5 text-right font-semibold ${moisRetards ? "text-cap" : "text-ink/50"}`}>{moisRetards}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
    </div>
  );
}

export function Postes({
  equipe,
  vacants,
  peutEcrire,
  aujourdhui,
  reglages = REGLAGES_RH,
}: {
  equipe: Collaborateur[];
  vacants: { id: string; libelle: string; embaucheLe: Date | null; contratFinLe: Date | null }[];
  peutEcrire: boolean;
  aujourdhui: Date;
  reglages?: ReglagesRh;
}) {
  const lignes = [
    ...equipe.map((personne) => ({
      id: personne.poste?.id ?? personne.id,
      userId: personne.id,
      libelle: personne.poste?.libelle ?? labelRolesCompte(personne.role, personne.autresRoles),
      nom: nomComplet(personne),
      embaucheLe: personne.poste?.embaucheLe ?? null,
      contratFinLe: personne.poste?.contratFinLe ?? null,
      contratPdfNom: personne.poste?.contratPdfNom ?? null,
      occupe: true,
      editable: Boolean(personne.poste),
    })),
    ...vacants.map((poste) => ({ ...poste, userId: null as string | null, contratPdfNom: null as string | null, nom: "Poste à pourvoir", occupe: false, editable: true })),
  ];

  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink/60">
        Chaque poste affiche, à la fin du mois de service, {formatDixieme(reglages.joursParMois)} jours de congé, et le total acquis à côté. Le congé se prend après {reglages.moisPourConge} mois.
      </p>
      <div className="carte overflow-x-auto p-0">
        <table className="tableau min-w-[960px]">
          <thead>
            <tr>
              <th className="!pl-5">Poste</th>
              <th>Personne</th>
              <th>Embauche</th>
              <th>Fin de contrat</th>
              <th>Contrat PDF</th>
              <th className="text-right">Ce mois</th>
              <th className="!pr-5 text-right">Total acquis</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((ligne) => {
              const mois = ligne.embaucheLe ? moisDeService(ligne.embaucheLe, aujourdhui) : 0;
              const proche = ligne.contratFinLe && ligne.contratFinLe.getTime() - aujourdhui.getTime() < 31 * 864e5;
              const congeDispo = ligne.occupe && ligne.embaucheLe && mois >= reglages.moisPourConge;
              return (
                <tr key={ligne.id}>
                  <td className="!pl-5 font-semibold">{ligne.libelle}</td>
                  <td className="text-ink/70">
                    <span className="flex flex-wrap items-center gap-2">
                      {ligne.nom}
                      {congeDispo ? <Badge ton="vert">Congé disponible</Badge> : null}
                    </span>
                  </td>
                  <td>{ligne.embaucheLe ? formatJour(ligne.embaucheLe) : <span className="text-ink/40">À renseigner</span>}</td>
                  <td className={proche ? "font-semibold text-cap" : ""}>{ligne.contratFinLe ? formatJour(ligne.contratFinLe) : "—"}</td>
                  <td>
                    {ligne.userId ? (
                      <UploadContratPdf userId={ligne.userId} contratNom={ligne.contratPdfNom} peutEcrire={peutEcrire} />
                    ) : (
                      <span className="text-xs text-ink/40">—</span>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{ligne.embaucheLe ? formatDixieme(acquisDuMois(ligne.embaucheLe, aujourdhui, reglages.joursParMois)) : "—"}</td>
                  <td className="!pr-5 text-right font-semibold tabular-nums">{ligne.embaucheLe ? formatDixieme(congesAcquis(mois, reglages.joursParMois)) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {peutEcrire ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {lignes.filter((ligne) => ligne.editable).map((ligne) => (
            <FormAction key={ligne.id} action={enregistrerPoste} succes="Poste mis à jour" className="carte grid gap-3">
              <input type="hidden" name="posteId" value={ligne.id} />
              <p className="font-semibold">{ligne.libelle}</p>
              <Champ label="Intitulé"><input className="champ" name="libelle" defaultValue={ligne.libelle} required /></Champ>
              <div className="grid gap-3 sm:grid-cols-2">
                <Champ label="Embauche"><input className="champ" type="date" name="embaucheLe" defaultValue={ligne.embaucheLe ? cleJour(ligne.embaucheLe) : ""} /></Champ>
                <Champ label="Fin de contrat"><input className="champ" type="date" name="contratFinLe" defaultValue={ligne.contratFinLe ? cleJour(ligne.contratFinLe) : ""} /></Champ>
              </div>
              <button className="bouton w-fit" type="submit">Enregistrer</button>
            </FormAction>
          ))}
          {lignes.filter((ligne) => ligne.editable && !ligne.occupe).map((ligne) => (
            <FormAction key={`retirer-${ligne.id}`} action={retirerPoste} confirmer={`Retirer le poste ${ligne.libelle} ?`} className="carte flex items-center justify-between gap-3">
              <input type="hidden" name="posteId" value={ligne.id} />
              <p className="text-sm text-ink/70">{ligne.libelle} est à pourvoir.</p>
              <button className="bouton-danger" type="submit"><Trash2 size={15} /> Retirer</button>
            </FormAction>
          ))}
          <Formulaire action={ajouterPoste} submit="Ajouter le poste" succes="Poste ajouté" className="carte grid gap-3">
            <p className="font-semibold">Nouveau poste</p>
            <Champ label="Intitulé"><input className="champ" name="libelle" required placeholder="Ex. Assistant commercial" /></Champ>
            <Champ label="Collaborateur" aide="Laissez vide pour un poste à pourvoir. Une personne déjà listée se modifie sur sa ligne.">
              <select className="champ" name="userId" defaultValue="">
                <option value="">Aucun</option>
                {equipe.filter((personne) => !personne.poste).map((personne) => (
                  <option key={personne.id} value={personne.id}>{nomComplet(personne)}</option>
                ))}
              </select>
            </Champ>
            <div className="grid gap-3 sm:grid-cols-2">
              <Champ label="Embauche"><input className="champ" type="date" name="embaucheLe" /></Champ>
              <Champ label="Fin de contrat"><input className="champ" type="date" name="contratFinLe" /></Champ>
            </div>
          </Formulaire>
        </div>
      ) : null}
    </div>
  );
}

function enMinutes(heure: string) {
  const [heures, minutes] = heure.split(":");
  return Number(heures) * 60 + Number(minutes);
}

function texteDuree(total: number) {
  if (total <= 0) return "0 min";
  const heures = Math.floor(total / 60);
  const minutes = total % 60;
  if (!heures) return `${minutes} min`;
  if (!minutes) return `${heures} h`;
  return `${heures} h ${String(minutes).padStart(2, "0")}`;
}

type AbsenceLigne = { id: string; type: TypeConge; debut: Date; fin: Date; motif: string | null; precision: string | null; statut: string };

export function FichePresence({
  equipe,
  personne,
  mois,
  onglet,
  aujourdhui,
  feries,
  pointages,
  absences,
  reglages = REGLAGES_RH,
}: {
  equipe: Collaborateur[];
  personne: Collaborateur | null;
  mois: Date;
  onglet: string;
  aujourdhui: Date;
  feries: { jour: Date; libelle: string }[];
  pointages: PointageLigne[];
  absences: AbsenceLigne[];
  reglages?: ReglagesRh;
}) {
  const cleMois = cleJour(mois).slice(0, 7);
  const fetes = new Map(feries.map((ferie) => [cleJour(ferie.jour), ferie.libelle]));
  const parJour = new Map(pointages.map((ligne) => [cleJour(ligne.jour), ligne]));
  const fin = finMoisDe(mois);
  const journee = Math.max(enMinutes(reglages.heureFermeture) - enMinutes(reglages.heureLimite), 0);
  let retards = 0;
  let marques = 0;
  let minutesRetard = 0;
  let departsAnticipes = 0;
  let minutesAnticipe = 0;
  let joursAbsents = 0;
  let joursJustifies = 0;
  const lignes: { jour: Date; situation: string; ligne?: PointageLigne; absence?: AbsenceLigne; fete?: string }[] = [];
  for (let curseur = mois; curseur <= fin; curseur = ajouterJours(curseur, 1)) {
    if (!jourOuvre(curseur)) continue;
    const cle = cleJour(curseur);
    const fete = fetes.get(cle);
    const ligne = parJour.get(cle);
    const absence = absences.find((item) => item.statut === "VALIDE" && cleJour(debutJour(item.debut)) <= cle && cle <= cleJour(debutJour(item.fin)));
    const futur = curseur > aujourdhui;
    if (fete) lignes.push({ jour: curseur, situation: "Férié", fete });
    else if (absence) {
      joursJustifies += 1;
      lignes.push({ jour: curseur, situation: labelTypeConge(absence.type), ligne, absence });
    } else if (futur) lignes.push({ jour: curseur, situation: "À venir", ligne });
    else if (!ligne?.arrivee) {
      if (cle === cleJour(aujourdhui)) lignes.push({ jour: curseur, situation: "Pas encore pointé" });
      else {
        joursAbsents += 1;
        lignes.push({ jour: curseur, situation: "Non pointé" });
      }
    } else {
      if (estEnRetard(ligne.arrivee, reglages.heureLimite)) {
        retards += 1;
        minutesRetard += enMinutes(ligne.arrivee) - enMinutes(reglages.heureLimite);
        if (ligne.arrivee > reglages.heureRetard) marques += 1;
      }
      if (ligne.depart && ligne.depart < reglages.heureFermeture) {
        departsAnticipes += 1;
        minutesAnticipe += enMinutes(reglages.heureFermeture) - enMinutes(ligne.depart);
      }
      lignes.push({ jour: curseur, situation: estEnRetard(ligne.arrivee, reglages.heureLimite) ? "Retard" : "À l'heure", ligne });
    }
  }
  const heuresAbsence = joursAbsents * journee + minutesRetard + minutesAnticipe;

  return (
    <div className="grid gap-4">
      <form action="/rh" className="carte flex flex-wrap items-end gap-3">
        <input type="hidden" name="onglet" value={onglet} />
        <Champ label="Collaborateur">
          <select className="champ min-w-56" name="personne" defaultValue={personne?.id ?? ""}>
            <option value="">Choisir un collaborateur</option>
            {equipe.map((item) => (
              <option key={item.id} value={item.id}>{nomComplet(item)}</option>
            ))}
          </select>
        </Champ>
        <Champ label="Mois"><input className="champ" type="month" name="mois" defaultValue={cleMois} /></Champ>
        <button className="bouton">Afficher</button>
      </form>
      {personne ? (
        <div className="grid gap-4">
          <div>
            <h2 className="text-lg font-bold">{nomComplet(personne)}</h2>
            <p className="text-sm text-ink/55">{personne.poste?.libelle ?? labelRolesCompte(personne.role, personne.autresRoles)} · {libelleMois(mois)}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Indicateur titre="Retards" valeur={String(retards)} detail={`${marques} après ${heureCourte(reglages.heureRetard)} · ${texteDuree(minutesRetard)}`} />
            <Indicateur titre="Heures d'absence" valeur={texteDuree(heuresAbsence)} detail={`${joursAbsents} jour${joursAbsents > 1 ? "s" : ""} non pointé${joursAbsents > 1 ? "s" : ""} · ${texteDuree(minutesAnticipe)} de départ anticipé`} />
            <Indicateur titre="Départs avant la fermeture" valeur={String(departsAnticipes)} detail={`Avant ${heureCourte(reglages.heureFermeture)}`} />
            <Indicateur titre="Absences validées" valeur={`${joursJustifies} j`} detail="Congé, permission, maladie, formation, déplacement" />
          </div>
          {absences.length ? (
            <ul className="grid gap-2">
              {absences.map((absence) => (
                <li key={absence.id} className="rounded-xl bg-paper px-4 py-2.5 text-sm">
                  <span className="font-semibold">{labelTypeConge(absence.type)}</span>
                  <span className="text-ink/55"> · {formatJour(absence.debut)} – {formatJour(absence.fin)}</span>
                  {absence.precision ? <span className="text-ink/55"> · {absence.precision}</span> : null}
                  {absence.motif ? <span className="text-ink/55"> · {absence.motif}</span> : null}
                  {absence.statut === "DEMANDE" ? <span className="ml-2 badge bg-mission/15 text-[#a35a12]">En attente</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="carte overflow-x-auto p-0">
            <table className="tableau min-w-[720px]">
              <thead>
                <tr>
                  <th className="!pl-5">Jour</th>
                  <th>Arrivée</th>
                  <th>Départ</th>
                  <th>Situation</th>
                  <th>Motif</th>
                  <th className="!pr-5" />
                </tr>
              </thead>
              <tbody>
                {lignes.map((item) => (
                  <tr key={cleJour(item.jour)}>
                    <td className="!pl-5">{libelleJour(item.jour)}</td>
                    <td><HeureTeintee valeur={item.ligne?.arrivee ?? null} ton={tonArrivee(item.ligne?.arrivee, reglages.heureLimite, reglages.heureRetard)} /></td>
                    <td><HeureTeintee valeur={item.ligne?.depart ?? null} ton={tonDepart(item.ligne?.depart, reglages.heureFermeture)} /></td>
                    <td className={item.situation === "Non pointé" || item.situation === "Retard" ? "font-semibold text-cap" : item.situation === "À l'heure" ? "font-semibold text-vert" : "text-ink/70"}>
                      {item.fete ? `Férié · ${item.fete}` : item.situation}
                    </td>
                    <td className="text-ink/60">{item.ligne?.motif || item.absence?.motif || "—"}</td>
                    <td className="!pr-5">
                      {item.ligne?.id ? (
                        <FormAction action={supprimerPointage} succes="Ligne supprimée" confirmer={`Supprimer le pointage du ${libelleJour(item.jour)} ? Les autres jours ne sont pas touchés.`}>
                          <input type="hidden" name="pointageId" value={item.ligne.id} />
                          <button type="submit" className="bouton-fantome px-2 text-cap" title="Supprimer cette ligne"><Trash2 size={14} /></button>
                        </FormAction>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <p className="text-sm text-ink/55">Choisissez un collaborateur pour voir ses heures d'arrivée, ses retards et ses absences.</p>
      )}
    </div>
  );
}

function Indicateur({ titre, valeur, detail }: { titre: string; valeur: string; detail: string }) {
  return (
    <div className="carte">
      <p className="text-[13px] font-medium text-ink/55">{titre}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight">{valeur}</p>
      <p className="mt-1 text-xs text-ink/50">{detail}</p>
    </div>
  );
}

export function Retards({
  equipe,
  lundi,
  feries,
  pointages,
  reglages = REGLAGES_RH,
}: {
  equipe: Collaborateur[];
  lundi: Date;
  feries: Set<string>;
  pointages: PointageLigne[];
  reglages?: ReglagesRh;
}) {
  const jours = joursOuvrables(lundi);
  const mois = debutMoisDe(lundi);
  const finMois = ajouterJours(new Date(Date.UTC(mois.getUTCFullYear(), mois.getUTCMonth() + 1, 1)), -1);
  const aujourdhui = cleJour(debutJourAbidjan());
  return (
    <div className="carte overflow-x-auto p-0">
      <table className="tableau min-w-[640px]">
        <thead>
          <tr>
            <th className="!pl-5">Poste</th>
            <th>Aujourd'hui</th>
            <th className="text-right">Semaine</th>
            <th className="!pr-5 text-right">{libelleMois(mois)}</th>
          </tr>
        </thead>
        <tbody>
          {equipe.map((personne) => {
            const aujourd = pointages.find((ligne) => ligne.userId === personne.id && cleJour(ligne.jour) === aujourdhui);
            const semaine = jours.filter((jour) => !feries.has(cleJour(jour)) && estEnRetard(pointages.find((ligne) => ligne.userId === personne.id && cleJour(ligne.jour) === cleJour(jour))?.arrivee, reglages.heureLimite)).length;
            const moisRetards = pointages.filter((ligne) => ligne.userId === personne.id && ligne.jour >= mois && ligne.jour <= finMois && jourOuvre(ligne.jour) && !feries.has(cleJour(ligne.jour)) && estEnRetard(ligne.arrivee, reglages.heureLimite)).length;
            const fete = feries.has(aujourdhui);
            return (
              <tr key={personne.id}>
                <td className="!pl-5">
                  <Link href={`/rh?onglet=retards&personne=${personne.id}&mois=${cleJour(mois).slice(0, 7)}`} className="block font-semibold text-desk hover:underline">{personne.poste?.libelle ?? labelRolesCompte(personne.role, personne.autresRoles)}</Link>
                  <Link href={`/rh?onglet=retards&personne=${personne.id}&mois=${cleJour(mois).slice(0, 7)}`} className="block text-xs text-ink/45 hover:underline">{nomComplet(personne)}</Link>
                </td>
                <td>{fete ? <span className="text-edu">Férié</span> : aujourd?.arrivee ? <HeuresJour ligne={aujourd} reglages={reglages} /> : <span className="text-ink/45">Non pointé</span>}</td>
                <td className={`text-right font-semibold ${semaine ? "text-cap" : ""}`}>{semaine}</td>
                <td className={`!pr-5 text-right font-semibold ${moisRetards ? "text-cap" : ""}`}>{moisRetards}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CongesAcquis({
  equipe,
  pris,
  aujourdhui,
  reglages = REGLAGES_RH,
}: {
  equipe: Collaborateur[];
  pris: Map<string, number>;
  aujourdhui: Date;
  reglages?: ReglagesRh;
}) {
  const eligibles = equipe.filter((personne) => personne.poste?.embaucheLe && moisDeService(personne.poste.embaucheLe, aujourdhui) >= reglages.moisPourConge);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink/60">
        Congé disponible : les personnes qui ont {reglages.moisPourConge} mois de service pleins. Le disponible est le total acquis, moins les congés déjà validés.
      </p>
      {eligibles.length === 0 ? (
        <p className="carte text-sm text-ink/60">Personne n'a pas encore l'ancienneté requise. Renseignez la date d'embauche sur chaque poste : le décompte des {formatDixieme(reglages.joursParMois)} jours par mois commence à cette date.</p>
      ) : (
        <div className="carte overflow-x-auto p-0">
          <table className="tableau min-w-[720px]">
            <thead>
              <tr>
                <th className="!pl-5">Personne</th>
                <th>Poste</th>
                <th className="text-right">Mois</th>
                <th className="text-right">Acquis</th>
                <th className="text-right">Pris</th>
                <th className="!pr-5 text-right">Disponible</th>
              </tr>
            </thead>
            <tbody>
              {eligibles.map((personne) => {
                const mois = moisDeService(personne.poste!.embaucheLe!, aujourdhui);
                const acquis = congesAcquis(mois, reglages.joursParMois);
                const prisJours = pris.get(personne.id) ?? 0;
                return (
                  <tr key={personne.id}>
                    <td className="!pl-5 font-semibold">
                      <span className="flex flex-wrap items-center gap-2">
                        {nomComplet(personne)}
                        <Badge ton="vert">Congé disponible</Badge>
                      </span>
                    </td>
                    <td>{personne.poste?.libelle}</td>
                    <td className="text-right tabular-nums">{mois}</td>
                    <td className="text-right tabular-nums">{formatDixieme(acquis)}</td>
                    <td className="text-right tabular-nums">{prisJours}</td>
                    <td className="!pr-5 text-right font-semibold tabular-nums">{formatDixieme(acquis - prisJours)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Link href="/conges" className="bouton-second w-fit">Ouvrir les demandes de congé</Link>
    </div>
  );
}

export function compteJoursPris(conges: { userId: string; debut: Date; fin: Date }[]) {
  const pris = new Map<string, number>();
  for (const conge of conges) pris.set(conge.userId, (pris.get(conge.userId) ?? 0) + joursConges(conge.debut, conge.fin));
  return pris;
}

export function Sanctions({
  sanctions,
  equipe,
  peutEcrire,
}: {
  sanctions: { id: string; motif: string; jour: Date; auteurNom: string; user: { prenom: string; nom: string } }[];
  equipe: Collaborateur[];
  peutEcrire: boolean;
}) {
  return (
    <div className="grid gap-4">
      {peutEcrire ? (
        <Formulaire action={ajouterSanction} submit="Enregistrer la sanction" succes="Sanction enregistrée" className="carte grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Champ label="Personne">
              <select className="champ" name="userId" required defaultValue="">
                <option value="" disabled>Choisir</option>
                {equipe.map((personne) => <option key={personne.id} value={personne.id}>{nomComplet(personne)}</option>)}
              </select>
            </Champ>
            <Champ label="Date"><input className="champ" type="date" name="jour" required /></Champ>
          </div>
          <Champ label="Motif"><textarea className="champ" name="motif" rows={3} required /></Champ>
        </Formulaire>
      ) : null}
      <div className="grid gap-2">
        {sanctions.map((sanction) => (
          <article key={sanction.id} className="carte flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold">{nomComplet(sanction.user)} <span className="font-normal text-ink/45">· {formatJour(sanction.jour)}</span></p>
              <p className="mt-1 whitespace-pre-line text-sm text-ink/75">{sanction.motif}</p>
              <p className="mt-1 text-xs text-ink/40">Inscrite par {sanction.auteurNom}</p>
            </div>
            {peutEcrire ? (
              <FormAction action={retirerSanction} confirmer="Retirer cette sanction ?">
                <input type="hidden" name="sanctionId" value={sanction.id} />
                <button className="bouton-fantome text-cap" type="submit"><Trash2 size={15} /> Retirer</button>
              </FormAction>
            ) : null}
          </article>
        ))}
        {sanctions.length === 0 ? <p className="text-sm text-ink/50">Aucune sanction enregistrée.</p> : null}
      </div>
    </div>
  );
}

export function Reunions({
  reunions,
  peutEcrire,
}: {
  reunions: { id: string; titre: string; texte: string; jour: Date | null; heureDebut: string | null; heureFin: string | null; lien?: string | null; statut: string; auteurNom: string; creeLe: Date }[];
  peutEcrire: boolean;
}) {
  const aujourdhui = debutJourAbidjan();
  const triees = [...reunions].sort((a, b) => {
    const dateA = a.jour ? debutJourAbidjan(a.jour).getTime() : Number.MAX_SAFE_INTEGER;
    const dateB = b.jour ? debutJourAbidjan(b.jour).getTime() : Number.MAX_SAFE_INTEGER;
    const aVenir = a.jour != null && dateA >= aujourdhui.getTime();
    const bVenir = b.jour != null && dateB >= aujourdhui.getTime();
    if (aVenir !== bVenir) return aVenir ? -1 : 1;
    if (aVenir && dateA !== dateB) return dateA - dateB;
    if (!aVenir && dateA !== dateB) return dateB - dateA;
    return (a.heureDebut ?? "").localeCompare(b.heureDebut ?? "");
  });
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink/60">L'administrateur et le directeur inscrivent les réunions et les activités. Toute l'équipe les lit. Une réunion dont la date est passée n'est plus affichée comme « à venir ».</p>
      {peutEcrire ? (
        <Formulaire action={ajouterReunion} submit="Publier" succes="Réunion publiée" className="carte grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Champ label="Titre"><input className="champ" name="titre" required /></Champ>
            <Champ label="Date"><input className="champ" type="date" name="jour" required /></Champ>
            <Champ label="Début"><input className="champ" type="time" name="heureDebut" /></Champ>
            <Champ label="Fin"><input className="champ" type="time" name="heureFin" /></Champ>
          </div>
          <Champ label="Lien de la réunion (visioconférence, optionnel)"><input className="champ" name="lien" type="url" placeholder="https://meet.google.com/..." /></Champ>
          <Champ label="Statut">
            <select className="champ" name="statut" defaultValue="A_VENIR">
              <option value="A_VENIR">À venir</option>
              <option value="PLANIFIEE">Planifiée</option>
              <option value="CONFIRMEE">Confirmée</option>
            </select>
          </Champ>
          <Champ label="Détail" aide="Ordre du jour si la réunion est à venir, compte rendu si elle a déjà eu lieu."><textarea className="champ" name="texte" rows={4} required /></Champ>
        </Formulaire>
      ) : null}
      <div className="grid gap-3">
        {triees.map((reunion) => (
          <article key={reunion.id} className="carte grid gap-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-semibold">{reunion.titre}</h2>
              {peutEcrire ? (
                <FormAction action={retirerReunion} confirmer="Retirer cette réunion ?">
                  <input type="hidden" name="reunionId" value={reunion.id} />
                  <button className="bouton-fantome text-cap" type="submit"><Trash2 size={15} /></button>
                </FormAction>
              ) : null}
            </div>
            <p className="text-xs text-ink/45">
              {reunion.jour ? formatJour(reunion.jour) : "Date non indiquée"}
              {reunion.heureDebut ? ` · ${reunion.heureDebut}${reunion.heureFin ? ` – ${reunion.heureFin}` : ""}` : ""}
              {" · "}{libelleStatutReunion(reunion.statut, reunion.jour, aujourdhui)}
              {reunion.lien ? (
                <>
                  {" · "}
                  <a href={reunion.lien} target="_blank" rel="noreferrer" className="font-semibold text-desk underline">
                    Rejoindre la réunion
                  </a>
                </>
              ) : null}
              {" · "}{reunion.auteurNom}
            </p>
            <p className="whitespace-pre-line text-sm text-ink/75">{reunion.texte}</p>
          </article>
        ))}
        {reunions.length === 0 ? <p className="text-sm text-ink/50">Aucune réunion pour le moment.</p> : null}
      </div>
    </div>
  );
}

export function Observations({
  observations,
  equipe,
  peutEcrire,
  peutLire,
}: {
  observations: { id: string; texte: string; cibleNom: string; auteurNom: string; creeLe: Date }[];
  equipe: Collaborateur[];
  peutEcrire: boolean;
  peutLire: boolean;
}) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink/60">Ces observations sont lisibles uniquement par le directeur et l'administrateur.</p>
      {peutEcrire ? (
        <Formulaire action={ajouterObservation} submit="Enregistrer l'observation" succes="Observation enregistrée" className="carte grid gap-3">
          <Champ label="Concerne">
            <select className="champ" name="cibleId" defaultValue="">
              <option value="">Toute l'équipe</option>
              {equipe.map((personne) => <option key={personne.id} value={personne.id}>{nomComplet(personne)} · {personne.poste?.libelle ?? labelRolesCompte(personne.role, personne.autresRoles)}</option>)}
            </select>
          </Champ>
          <Champ label="Observation"><textarea className="champ" name="texte" rows={4} required /></Champ>
        </Formulaire>
      ) : null}
      {peutLire ? (
        <div className="grid gap-3">
          {observations.map((observation) => (
            <article key={observation.id} className="carte grid gap-1">
              <p className="font-semibold">{observation.cibleNom}</p>
              <p className="text-xs text-ink/45">{formatJour(observation.creeLe)} · {observation.auteurNom}</p>
              <p className="whitespace-pre-line text-sm text-ink/75">{observation.texte}</p>
            </article>
          ))}
          {observations.length === 0 ? <p className="text-sm text-ink/50">Aucune observation.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
