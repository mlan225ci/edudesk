import Link from "next/link";
import { Boxes, Clock, KeyRound, ListChecks, LogOut, Mail, Palmtree, Phone, UserRound } from "lucide-react";
import { prisma } from "@/lib/db";
import { debutJourAbidjan, formatJour, nomComplet } from "@/lib/format";
import { labelEtat, labelRole } from "@/lib/labels";
import { rolesEffectifs } from "@/server/permissions";
import { ConfigRaccourcis } from "@/components/config-raccourcis";
import { Formulaire } from "@/components/formulaire";
import { HeureTeintee } from "@/components/heures-pointage";
import { CorrigerHeures, PointerArrivee } from "@/components/pointer-arrivee";
import { Kpi, Panneau } from "@/components/graphiques";
import { Avatar, Badge, Champ } from "@/components/ui";
import { changerMotDePasse } from "@/server/actions";
import { pointerMaJournee } from "@/server/rh-actions";
import { departOuvert, heureAbidjan, heureCourte, jourOuvre, lireReglagesRh, tonArrivee, tonDepart } from "@/server/rh";
import { enregistrerCanaux } from "@/server/suite-actions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Mon profil" };

export default async function ProfilPage() {
  const session = await requireUser();
  const aujourdhui = debutJourAbidjan();
  const [user, missions, conges, pointage, ferie, reglages] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: session.id }, include: { superieur: true, materiels: true, partenaire: true } }),
    prisma.dossierEtape.count({ where: { statut: "EN_COURS", responsableId: session.id } }),
    prisma.conge.count({ where: { userId: session.id, statut: "VALIDE", fin: { gte: new Date() } } }),
    prisma.pointage.findUnique({ where: { userId_jour: { userId: session.id, jour: aujourdhui } } }),
    prisma.ferie.findUnique({ where: { jour: aujourdhui } }),
    lireReglagesRh(),
  ]);
  const jourFerme = !jourOuvre(aujourdhui) || Boolean(ferie);
  const heure = heureAbidjan();
  const apresFermeture = departOuvert(heure, reglages.heureFermeture);
  const fermeture = heureCourte(reglages.heureFermeture);

  return (
    <section className="mx-auto grid w-full max-w-4xl gap-6">
      <header className="carte relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-r from-ink via-desk to-desk/70" />
        <div className="relative flex flex-wrap items-end gap-4 pt-12">
          <div className="rounded-full ring-4 ring-white">
            <Avatar prenom={user.prenom} nom={user.nom} taille="lg" />
          </div>
          <div className="pb-1">
            <h1 className="text-2xl font-bold tracking-tight">{nomComplet(user)}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {rolesEffectifs(user).map((role) => (
                <Badge key={role} ton="desk">{labelRole(role)}</Badge>
              ))}
              {user.partenaire ? <Badge ton="edu">{user.partenaire.nom}</Badge> : null}
              <span className="text-xs text-ink/50">Membre depuis le {formatJour(user.creeLe)}</span>
            </div>
          </div>
        </div>
        <div className="relative mt-5 grid gap-2 border-t border-ink/[0.06] pt-4 text-sm sm:grid-cols-3">
          <p className="flex items-center gap-2"><Mail size={15} className="text-ink/35" /> {user.email}</p>
          <p className="flex items-center gap-2"><Phone size={15} className="text-ink/35" /> {user.telephone}</p>
          <p className="flex items-center gap-2"><UserRound size={15} className="text-ink/35" /> {user.superieur ? `Rattaché à ${nomComplet(user.superieur)}` : "Aucun supérieur"}</p>
        </div>
      </header>

      {user.role !== "PARTENAIRE" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Kpi titre="Missions en cours" valeur={missions} icone={ListChecks} href="/missions" />
          <Kpi titre="Absences validées à venir" valeur={conges} icone={Palmtree} href="/conges" />
          <Kpi titre="Matériel confié" valeur={user.materiels.length} icone={Boxes} />
        </div>
      ) : null}

      {user.role !== "PARTENAIRE" ? (
        <Panneau titre="Mon pointage" icone={Clock}>
          <p className="text-sm text-ink/60">Aujourd'hui, {formatJour(aujourdhui)}, il est {heure}. L'arrivée n'est acceptée qu'à proximité du siège. Un départ avant {fermeture} est en rouge et demande un motif.</p>
          {jourFerme ? (
            <p className="mt-4 rounded-xl bg-edu/15 px-4 py-3 text-sm">{ferie ? `Jour férié : ${ferie.libelle}.` : "Pas de pointage le week-end."}</p>
          ) : (
            <div className="mt-4 grid gap-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-paper px-4 py-3">
                  <p className="text-xs font-semibold tracking-wide text-ink/45 uppercase">Arrivée</p>
                  <p className="mt-1 text-2xl"><HeureTeintee valeur={pointage?.arrivee ?? null} ton={tonArrivee(pointage?.arrivee, reglages.heureLimite, reglages.heureRetard)} /></p>
                  {pointage?.arrivee ? null : <div className="mt-3"><PointerArrivee /></div>}
                </div>
                <div className="rounded-xl bg-paper px-4 py-3">
                  <p className="text-xs font-semibold tracking-wide text-ink/45 uppercase">Pause</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    {pointage?.pauseDebut ? `${pointage.pauseDebut}${pointage.pauseFin ? ` – ${pointage.pauseFin}` : " (en cours)"}` : <span className="text-ink/35">—</span>}
                  </p>
                  {pointage?.arrivee && !pointage.depart && !pointage.pauseDebut ? (
                    <Formulaire action={pointerMaJournee} submit="Début de pause" succes="Début de pause enregistré" boutonClassName="bouton-second" className="mt-3">
                      <input type="hidden" name="geste" value="pause_debut" />
                    </Formulaire>
                  ) : null}
                  {pointage?.arrivee && !pointage.depart && pointage.pauseDebut && !pointage.pauseFin ? (
                    <Formulaire action={pointerMaJournee} submit="Fin de pause" succes="Fin de pause enregistrée" boutonClassName="bouton-second" className="mt-3">
                      <input type="hidden" name="geste" value="pause_fin" />
                    </Formulaire>
                  ) : null}
                </div>
                <div className="rounded-xl bg-paper px-4 py-3">
                  <p className="text-xs font-semibold tracking-wide text-ink/45 uppercase">Départ / Sortie</p>
                  <p className="mt-1 text-2xl"><HeureTeintee valeur={pointage?.depart ?? null} ton={tonDepart(pointage?.depart, reglages.heureFermeture)} titre={pointage?.motif ?? undefined} /></p>
                  {pointage?.arrivee && !pointage.depart ? (
                    <Formulaire action={pointerMaJournee} submit="Pointer mon départ" succes="Départ enregistré" className="mt-3 grid gap-2" icone={<LogOut size={16} />}>
                      <input type="hidden" name="geste" value="depart" />
                      {apresFermeture ? null : (
                        <Champ label={`Motif avant ${fermeture}`}><input className="champ" name="motif" required minLength={3} placeholder="Motif du départ anticipé" /></Champ>
                      )}
                    </Formulaire>
                  ) : null}
                </div>
              </div>
              <CorrigerHeures arrivee={pointage?.arrivee ?? ""} depart={pointage?.depart ?? ""} motif={pointage?.motif ?? ""} fermeture={fermeture} />
            </div>
          )}
        </Panneau>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Panneau titre="Changer mon mot de passe" icone={KeyRound}>
          <Formulaire action={changerMotDePasse} submit="Mettre à jour" succes="Mot de passe modifié" className="grid gap-4">
            <Champ label="Mot de passe actuel"><input className="champ" type="password" name="actuel" autoComplete="current-password" required /></Champ>
            <Champ label="Nouveau mot de passe" aide="8 caractères minimum."><input className="champ" type="password" name="nouveau" autoComplete="new-password" minLength={8} required /></Champ>
            <Champ label="Confirmation"><input className="champ" type="password" name="confirmation" autoComplete="new-password" minLength={8} required /></Champ>
          </Formulaire>
        </Panneau>

        {user.role !== "PARTENAIRE" ? (
          <Panneau titre="Matériel qui m'est confié" icone={Boxes} className="self-start">
            {user.materiels.length === 0 ? (
              <p className="py-4 text-center text-sm text-ink/50">Aucun matériel à votre nom.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {user.materiels.map((materiel) => (
                  <li key={materiel.id} className="flex items-center justify-between rounded-xl bg-paper px-3.5 py-2.5">
                    <span>
                      <span className="font-medium">{materiel.designation}</span>
                      <span className="text-xs text-ink/45"> · {materiel.categorie}</span>
                    </span>
                    <Badge ton={materiel.etat === "PANNE" ? "cap" : materiel.etat === "BON" ? "vert" : "gris"}>{labelEtat(materiel.etat)}</Badge>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/conges?nouveau=1" className="bouton-second mt-4 w-full">
              <Palmtree size={15} /> Demander une absence
            </Link>
          </Panneau>
        ) : null}

        <Panneau titre="Mes alertes" icone={Mail} className="self-start">
          <Formulaire action={enregistrerCanaux} submit="Enregistrer mes canaux" succes="Préférences enregistrées" className="grid gap-3">
            <p className="text-sm text-ink/55">Les alertes obligatoires (nouvelle mission, retard, encaissement attendu) restent envoyées.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notifPopup" value="1" defaultChecked={user.notifPopup} /> Fenêtre dans l'application</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notifEmail" value="1" defaultChecked={user.notifEmail} /> E-mail</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notifSms" value="1" defaultChecked={user.notifSms} /> SMS</label>
          </Formulaire>
        </Panneau>
        <ConfigRaccourcis />
      </div>
    </section>
  );
}
