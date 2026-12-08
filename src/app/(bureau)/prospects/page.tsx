import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { Megaphone, PhoneCall, Search, UserPlus } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour, nomComplet } from "@/lib/format";
import { SOURCES, labelSource, ETAPES_PIPELINE } from "@/lib/labels";
import { Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Avatar, Badge, Champ, Choix, EnTete, Vide } from "@/components/ui";
import { Onglets } from "@/components/onglets";
import { KanbanProspects } from "@/components/kanban-prospects";
import { aLeDroit } from "@/server/acces";
import { creerProspect } from "@/server/actions";
import { relancerProspectsEnMasse } from "@/server/communication-actions";
import { requireUser } from "@/server/session";
import { Filtres } from "@/components/filtres";

export const metadata = { title: "Prospects" };

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ filtre?: string; q?: string; nouveau?: string; vue?: string }> }) {
  const user = await requireUser();
  if (!(await aLeDroit(user, "prospects"))) redirect("/missions");
  const { filtre = "actifs", q, nouveau, vue } = await searchParams;
  const finJour = new Date();
  finJour.setUTCHours(23, 59, 59, 999);
  const ilYA7Jours = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const seulementSoi = user.role === "COMMERCIAL" ? { creeParId: user.id } : {};

  const filtres: Record<string, Prisma.ProspectWhereInput> = {
    actifs: { converti: false, ...seulementSoi },
    relance: { converti: false, relanceLe: { lte: finJour }, ...seulementSoi },
    inactifs: { converti: false, activiteLe: { lt: ilYA7Jours }, ...seulementSoi },
    convertis: { converti: true, ...seulementSoi },
    tous: { ...seulementSoi },
  };
  const where: Prisma.ProspectWhereInput = { ...(filtres[filtre] ?? filtres.actifs) };
  if (q) {
    where.OR = [
      { nom: { contains: q, mode: "insensitive" } },
      { prenom: { contains: q, mode: "insensitive" } },
      { telephone: { contains: q } },
    ];
  }

  const [prospects, partenaires, procedures, compteurs] = await Promise.all([
    prisma.prospect.findMany({ where, orderBy: filtre === "relance" ? { relanceLe: "asc" } : { creeLe: "asc" }, include: { partenaire: true } }),
    prisma.partenaire.findMany({ orderBy: { nom: "asc" } }),
    prisma.procedure.findMany({ where: { actif: true }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
    Promise.all(["actifs", "relance", "inactifs", "convertis", "tous"].map((cle) => prisma.prospect.count({ where: filtres[cle] }))),
  ]);
  const [nActifs, nRelance, nInactifs, nConvertis, nTous] = compteurs;
  const pipeline = vue !== "liste" && filtre === "actifs" && !q;
  const taux = nTous ? Math.round((nConvertis / nTous) * 100) : 0;

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Prospects"
        icone={Megaphone}
        description={`Les contacts à transformer en clients. Taux de conversion : ${taux}%.`}
        actions={
          <div className="flex flex-wrap gap-2">
          <Tiroir label="Nouveau prospect" icone={<UserPlus size={16} />} titre="Nouveau prospect" description="Notez le contact, programmez une relance." ouvertParDefaut={nouveau === "1"}>
            <Formulaire action={creerProspect} submit="Enregistrer le prospect" succes="Prospect enregistré" className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Champ label="Prénom"><input className="champ" name="prenom" required autoFocus /></Champ>
                <Champ label="Nom"><input className="champ" name="nom" required /></Champ>
              </div>
              <Champ label="Téléphone"><input className="champ" name="telephone" defaultValue="+225" required /></Champ>
              <Champ label="E-mail"><input className="champ" name="email" type="email" placeholder="Facultatif" /></Champ>
              <Choix label="Comment nous a-t-il connus ?" name="source" options={SOURCES} colonnes={2} />
              <Champ label="Procédure visée">
                <select className="champ" name="procedureId" defaultValue="" required>
                  <option value="" disabled>Choisir…</option>
                  {procedures.map((procedure) => (
                    <option key={procedure.id} value={procedure.id}>{procedure.nom}</option>
                  ))}
                </select>
              </Champ>
              <Champ label="Partenaire" aide="Obligatoire si le contact vient d'un partenaire.">
                <select className="champ" name="partenaireId" defaultValue="">
                  <option value="">Aucun</option>
                  {partenaires.map((partenaire) => (
                    <option key={partenaire.id} value={partenaire.id}>{partenaire.nom}</option>
                  ))}
                </select>
              </Champ>
              <Champ label="Date de relance"><input className="champ" type="date" name="relanceLe" /></Champ>
              <Champ label="Notes"><textarea className="champ" name="notes" rows={3} placeholder="Projet, budget, disponibilité…" /></Champ>
            </Formulaire>
          </Tiroir>
          <Tiroir label="Relance groupée" variante="second" icone={<Megaphone size={16} />} titre="Relancer plusieurs prospects" description="Sélectionnez 10 à 20 prospects. Chaque prospect reçoit son propre message individuel (jamais en copie).">
            <Formulaire action={relancerProspectsEnMasse} submit="Envoyer les relances individuelles" succes="Relances envoyées individuellement" className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Champ label="Canal">
                  <select className="champ" name="canal" defaultValue="EMAIL">
                    <option value="EMAIL">E-mail individuel</option>
                    <option value="SMS">SMS individuel</option>
                  </select>
                </Champ>
                <Champ label="Objet (e-mail)">
                  <input className="champ" name="sujet" defaultValue="Suivi de votre projet d'études · EduDesk" />
                </Champ>
              </div>
              <Champ label="Message" aide="Astuce : utilisez {{prenom}} pour personnaliser chaque envoi.">
                <textarea className="champ" name="message" rows={4} required placeholder="Bonjour {{prenom}}, nous revenons vers vous au sujet de votre projet d'études…" />
              </Champ>
              <div className="grid gap-1.5">
                <p className="text-xs font-medium text-ink/60">Prospects à relancer ({Math.min(prospects.length, 25)} affichés)</p>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-line/70 divide-y divide-line/50">
                  {prospects.slice(0, 25).map((p) => (
                    <label key={p.id} className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-paper cursor-pointer">
                      <input type="checkbox" name="prospectId" value={p.id} className="size-4 accent-desk" />
                      <span className="font-medium text-ink">{nomComplet(p)}</span>
                      <span className="ml-auto text-ink/45 truncate">{p.email || p.telephone || "—"}</span>
                    </label>
                  ))}
                </div>
              </div>
            </Formulaire>
          </Tiroir>
          </div>
        }
      />

      <Onglets
        actif={filtre === "actifs" && vue === "liste" ? "/prospects?filtre=actifs&vue=liste" : filtre === "tous" ? "/prospects?filtre=tous&vue=liste" : `/prospects?filtre=${filtre}`}
        onglets={[
          { href: "/prospects?filtre=actifs", label: "Pipeline", nombre: nActifs },
          { href: "/prospects?filtre=actifs&vue=liste", label: "Liste", nombre: nActifs },
          { href: "/prospects?filtre=relance", label: "À relancer", nombre: nRelance },
          { href: "/prospects?filtre=inactifs", label: "Sans action 7 jours", nombre: nInactifs },
          { href: "/prospects?filtre=convertis", label: "Convertis", nombre: nConvertis },
          { href: "/prospects?filtre=tous&vue=liste", label: "Tous", nombre: nTous },
        ]}
      />

      <Filtres className="relative max-w-md" action="/prospects">
        <input type="hidden" name="filtre" value={filtre} />
        <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink/35" />
        <input className="champ pl-10" name="q" placeholder="Nom ou téléphone…" defaultValue={q ?? ""} />
      </Filtres>

      {pipeline ? (
        <KanbanProspects
          cartes={prospects.map((prospect) => ({
            id: prospect.id,
            nom: `${prospect.prenom} ${prospect.nom}`,
            telephone: prospect.telephone,
            source: labelSource(prospect.source),
            etape: ETAPES_PIPELINE.some((etape) => etape.value === prospect.etape) ? prospect.etape : "CONTACT",
          }))}
        />
      ) : prospects.length === 0 ? (
        <Vide
          icone={filtre === "relance" ? PhoneCall : Megaphone}
          titre={filtre === "relance" ? "Aucune relance prévue aujourd'hui" : "Aucun prospect ici"}
          texte="Ajoutez un prospect avec le bouton « Nouveau prospect »."
        />
      ) : (
        <div className="carte overflow-x-auto p-0">
          <table className="tableau min-w-[700px]">
            <thead>
              <tr>
                <th className="!pl-5">Contact</th>
                <th>Téléphone</th>
                <th>Source</th>
                <th>Relance</th>
                <th className="!pr-5">État</th>
              </tr>
            </thead>
            <tbody>
              {prospects.map((prospect) => {
                const enRetard = !prospect.converti && prospect.relanceLe && prospect.relanceLe <= finJour;
                return (
                  <tr key={prospect.id} className="group relative">
                    <td className="!pl-5">
                      <Link href={`/prospects/${prospect.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                        <Avatar prenom={prospect.prenom} nom={prospect.nom} taille="sm" />
                        <span>
                          <span className="block font-semibold group-hover:text-desk">{nomComplet(prospect)}</span>
                          <span className="block text-xs text-ink/45">Saisi le {formatJour(prospect.creeLe)}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="tabular-nums text-ink/70">{prospect.telephone}</td>
                    <td className="text-ink/70">
                      {labelSource(prospect.source)}
                      {prospect.partenaire ? <span className="block text-xs text-ink/45">{prospect.partenaire.nom}</span> : null}
                    </td>
                    <td className={enRetard ? "font-semibold text-cap" : "text-ink/60"}>{prospect.relanceLe ? formatJour(prospect.relanceLe) : "—"}</td>
                    <td className="!pr-5">
                      {prospect.converti ? <Badge ton="vert" point>Client</Badge> : enRetard ? <Badge ton="cap" point>À rappeler</Badge> : <Badge ton="edu" point>En cours</Badge>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
