import Link from "next/link";
import { Archive, Search, UserPlus, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour, nomComplet } from "@/lib/format";
import { STATUTS, TON_STATUT } from "@/lib/labels";
import { attribuerClient, creerClient } from "@/server/actions";
import { aLeRole, filtreParRoles, peutArchiverClient, peutAttribuerClient, peutCreerClient, voitArchives } from "@/server/permissions";
import { suppressionAutorisee } from "@/server/regles";
import { assurerNumerosClients } from "@/server/numeros";
import { requireUser } from "@/server/session";
import { ChampsClient } from "@/components/champs-client";
import { Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { MenuClient } from "@/components/menu-client";
import { ListeClientsLazy } from "@/components/liste-clients-lazy";
import { Avatar, Badge, EnTete, Vide } from "@/components/ui";
import { Filtres } from "@/components/filtres";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; nouveau?: string; responsable?: string; archives?: string }> }) {
  const user = await requireUser();
  const { q, nouveau, responsable, archives } = await searchParams;
  const creation = peutCreerClient(user);
  const attribution = peutAttribuerClient(user);
  const archivage = peutArchiverClient(user);
  const voirArchives = voitArchives(user);
  const suppression = await suppressionAutorisee(user);
  const suppressionLegere = !suppression && !aLeRole(user, "COMMERCIAL") && aLeRole(user, "ASSISTANTE_ADMINISTRATIVE");
  const suppressionRc = !suppression && aLeRole(user, "RESPONSABLE_COMMERCIALE");
  const archivesVisibles = voirArchives && archives === "1";
  await assurerNumerosClients();
  const [clients, partenaires, procedures, responsables] = await Promise.all([
    prisma.client.findMany({
      where: {
        archiveLe: archivesVisibles ? { not: null } : null,
        ...(user.role === "PARTENAIRE" ? { partenaireId: user.partenaireId ?? "__aucun__" } : {}),
        ...(responsable === "aucun" ? { responsableId: null } : {}),
        ...(responsable && responsable !== "aucun" ? { responsableId: responsable } : {}),
        ...(q
          ? {
              OR: [
                { nom: { contains: q, mode: "insensitive" } },
                { prenom: { contains: q, mode: "insensitive" } },
                { telephone: { contains: q } },
                { email: { contains: q, mode: "insensitive" } },
                { paysVise: { contains: q, mode: "insensitive" } },
                { dossiers: { some: { reference: { contains: q, mode: "insensitive" } } } },
                { dossiers: { some: { procedure: { nom: { contains: q, mode: "insensitive" } } } } },
                { dossiers: { some: { procedure: { destination: { contains: q, mode: "insensitive" } } } } },
              ],
            }
          : {}),
      },
      include: {
        partenaire: true,
        responsable: { select: { id: true, prenom: true, nom: true } },
        dossiers: { select: { statut: true, ouvertLe: true }, orderBy: { ouvertLe: "desc" }, take: 1 },
        _count: { select: { dossiers: true } },
      },
      orderBy: archivesVisibles ? { archiveLe: "desc" } : { creeLe: "asc" },
    }),
    creation ? prisma.partenaire.findMany({ select: { id: true, nom: true }, orderBy: { nom: "asc" } }) : [],
    creation ? prisma.procedure.findMany({ where: { actif: true }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }) : [],
    attribution
      ? prisma.user.findMany({
          where: { actif: true, ...filtreParRoles(["COMMERCIAL", "RESPONSABLE_COMMERCIALE"]) },
          select: { id: true, prenom: true, nom: true, role: true },
          orderBy: [{ role: "asc" }, { prenom: "asc" }],
        })
      : [],
  ]);

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Clients"
        icone={Users}
        description={archivesVisibles ? "Fiches retirées de la liste. Les dossiers et les paiements sont conservés." : "Tous les clients de l'entreprise, visibles par l'ensemble des utilisateurs."}
        actions={
          <div className="flex flex-wrap gap-2">
          {voirArchives ? (
            <Link href={archivesVisibles ? "/clients" : "/clients?archives=1"} className="bouton-second">
              <Archive size={16} /> {archivesVisibles ? "Clients actifs" : "Archives"}
            </Link>
          ) : null}
          {creation && !archivesVisibles ? (
            <Tiroir
              label="Nouveau client"
              icone={<UserPlus size={16} />}
              titre="Nouveau client"
              description="Renseignez l'essentiel, le dossier s'ouvre automatiquement."
              ouvertParDefaut={nouveau === "1"}
            >
              <Formulaire action={creerClient} submit="Créer le client" succes="Client créé" className="grid gap-4">
                <ChampsClient partenaires={partenaires} procedures={procedures} />
              </Formulaire>
            </Tiroir>
          ) : null}
          </div>
        }
      />

      <Filtres className="flex flex-wrap items-center gap-3" action="/clients">
        {archivesVisibles ? <input type="hidden" name="archives" value="1" /> : null}
        <span className="relative min-w-64 flex-1">
          <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink/35" />
          <input className="champ pl-10" name="q" placeholder="Nom, téléphone, dossier, pays ou procédure…" defaultValue={q ?? ""} />
        </span>
        {attribution && !archivesVisibles ? (
          <select className="champ w-auto" name="responsable" defaultValue={responsable ?? ""}>
            <option value="">Tous les responsables</option>
            <option value="aucun">Sans responsable</option>
            {responsables.map((personne) => (
              <option key={personne.id} value={personne.id}>{nomComplet(personne)}</option>
            ))}
          </select>
        ) : null}
      </Filtres>

      {clients.length === 0 ? (
        <Vide
          icone={Users}
          titre={q ? "Aucun client trouvé" : archivesVisibles ? "Aucune archive" : "Aucun client pour l'instant"}
          texte={q ? "Vérifiez l'orthographe ou cherchez par numéro de téléphone." : archivesVisibles ? "Les clients archivés apparaîtront ici." : "Créez votre premier client pour démarrer un dossier."}
        />
      ) : (
        <ListeClientsLazy
          clients={clients.map((client) => ({
            id: client.id,
            numero: client.numero,
            prenom: client.prenom,
            nom: client.nom,
            nomComplet: nomComplet(client),
            creeLeTexte: formatJour(client.creeLe),
            telephone: client.telephone,
            responsableId: client.responsableId,
            responsableNom: client.responsable ? nomComplet(client.responsable) : null,
            partenaireNom: client.partenaire?.nom ?? null,
            dernierStatut: client.dossiers[0]?.statut ?? null,
            nbDossiers: client._count.dossiers,
          }))}
          responsables={responsables.map((personne) => ({ id: personne.id, nom: nomComplet(personne) }))}
          attribution={attribution}
          archivesVisibles={archivesVisibles}
          peutMenu={archivage || suppression || suppressionRc || suppressionLegere}
          suppression={suppression || suppressionRc || suppressionLegere}
          suppressionLegere={suppressionLegere}
          archivage={archivage}
        />
      )}
    </section>
  );
}
