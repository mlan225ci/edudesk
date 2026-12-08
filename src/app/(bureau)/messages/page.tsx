import { redirect } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { prisma } from "@/lib/db";
import { labelRole } from "@/lib/labels";
import { apercuMessage } from "@/lib/messages";
import { ColonneDiscussions, ConversationGroupe } from "@/components/groupe-chat";
import { Conversation, type Contact } from "@/components/messagerie";
import { Vide } from "@/components/ui";
import { listerGroupes, lireFilGroupe } from "@/server/groupes";
import { aLeRole, estLectureSeule } from "@/server/permissions";
import { requireUser } from "@/server/session";
import { nomComplet } from "@/lib/format";
import { diffuser, INCLURE_FLUX, versFlux } from "@/server/temps-reel";

export const metadata = { title: "Messagerie" };

const FIL_INITIAL = 300;
const FIL_MAX = 2000;

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ avec?: string; message?: string; q?: string; groupe?: string; liste?: string }> }) {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") redirect("/dossiers");
  const { avec, message: cibleId, q, groupe: groupeId, liste } = await searchParams;
  const groupes = await listerGroupes(user.id);
  if (!groupeId && !avec && liste !== "1") {
    const general = groupes.find((groupe) => groupe.general);
    if (general) redirect(`/messages?groupe=${general.id}`);
  }
  const filGroupe = groupeId ? await lireFilGroupe(user.id, groupeId) : null;

  const [collegues, recents, nonLus] = await Promise.all([
    prisma.user.findMany({ where: { actif: true, role: { not: "PARTENAIRE" }, NOT: { id: user.id } }, orderBy: { prenom: "asc" } }),
    prisma.message.findMany({
      where: { OR: [{ deId: user.id }, { aId: user.id }] },
      orderBy: { creeLe: "desc" },
      take: 400,
      select: { deId: true, aId: true, texte: true, creeLe: true, fichierNom: true, duree: true, supprimeLe: true },
    }),
    prisma.message.groupBy({ by: ["deId"], where: { aId: user.id, lu: false }, _count: true }),
  ]);
  const dernier = new Map<string, { texte: string; creeLe: Date; moi: boolean }>();
  for (const message of recents) {
    const autre = message.deId === user.id ? message.aId : message.deId;
    if (!dernier.has(autre)) dernier.set(autre, { texte: apercuMessage(message), creeLe: message.creeLe, moi: message.deId === user.id });
  }
  const nonLusPar = new Map(nonLus.map((ligne) => [ligne.deId, ligne._count]));
  const correspondant = collegues.find((collegue) => collegue.id === avec) ?? null;
  const entreNous = correspondant
    ? {
        OR: [
          { deId: user.id, aId: correspondant.id },
          { deId: correspondant.id, aId: user.id },
        ],
      }
    : null;

  let taille = FIL_INITIAL;
  let cible: string | null = null;
  if (entreNous && cibleId) {
    const message = await prisma.message.findFirst({ where: { id: cibleId, ...entreNous }, select: { id: true, creeLe: true } });
    if (message) {
      cible = message.id;
      const plusRecents = await prisma.message.count({ where: { ...entreNous, creeLe: { gt: message.creeLe } } });
      taille = Math.min(FIL_MAX, Math.max(FIL_INITIAL, plusRecents + 30));
    }
  }

  const fil = entreNous
    ? await prisma.message.findMany({
        where: entreNous,
        orderBy: { creeLe: "desc" },
        take: taille,
        include: INCLURE_FLUX,
      })
    : [];
  if (correspondant && nonLusPar.get(correspondant.id)) {
    await prisma.message.updateMany({ where: { deId: correspondant.id, aId: user.id, lu: false }, data: { lu: true } });
    nonLusPar.delete(correspondant.id);
    diffuser(correspondant.id, { type: "lu", par: user.id });
    diffuser(user.id, { type: "compteur", nonLus: await prisma.message.count({ where: { aId: user.id, lu: false } }) });
  }

  const contacts: Contact[] = collegues.map((collegue) => {
    const apercu = dernier.get(collegue.id);
    return {
      id: collegue.id,
      prenom: collegue.prenom,
      nom: collegue.nom,
      role: labelRole(collegue.role),
      nonLus: nonLusPar.get(collegue.id) ?? 0,
      apercu: apercu ? { texte: apercu.texte, moi: apercu.moi, creeLe: apercu.creeLe.toISOString() } : null,
    };
  });
  contacts.sort((a, b) => (b.apercu?.creeLe ?? "").localeCompare(a.apercu?.creeLe ?? "") || a.prenom.localeCompare(b.prenom));

  const conversationOuverte = Boolean(filGroupe || correspondant);

  return (
    <section className="grid h-full min-h-0 min-w-0 grid-cols-1 gap-3 overflow-hidden md:grid-cols-[17.5rem_minmax(0,1fr)]">
      <div className={`${conversationOuverte ? "hidden md:block" : "block"} h-full min-h-0 overflow-hidden`}>
        <ColonneDiscussions
          groupes={groupes}
          contacts={contacts}
          moiId={user.id}
          groupeActif={filGroupe?.id ?? null}
          collegueActif={filGroupe ? null : correspondant?.id ?? null}
        />
      </div>

      <div className={`${conversationOuverte ? "flex" : "hidden md:flex"} h-full min-h-0 min-w-0 flex-col`}>
        {filGroupe ? (
            <ConversationGroupe
              key={filGroupe.id}
              moiId={user.id}
              groupe={filGroupe}
              messages={filGroupe.messages}
              collegues={collegues.map((collegue) => ({ id: collegue.id, nom: nomComplet(collegue) }))}
              peutInviter={!estLectureSeule(user)}
            />
          ) : correspondant ? (
            <Conversation
              key={correspondant.id}
              moiId={user.id}
              historiqueVoit={aLeRole(user, "CEO", "ADMINISTRATEUR", "ADMINISTRATEUR_SYSTEME")}
              correspondant={{
                id: correspondant.id,
                prenom: correspondant.prenom,
                nom: correspondant.nom,
                role: labelRole(correspondant.role),
                vuLe: correspondant.vuLe?.toISOString() ?? null,
              }}
              initiaux={fil.reverse().map((message) => versFlux({ ...message, lu: message.deId === correspondant.id ? true : message.lu }))}
              cible={cible}
              rechercheInitiale={cible ? (q ?? "").slice(0, 100) : ""}
            />
          ) : (
            <Vide icone={MessagesSquare} titre="Choisissez une discussion" texte="Ouvrez un groupe ou un collègue pour écrire." />
          )}
      </div>
    </section>
  );
}
