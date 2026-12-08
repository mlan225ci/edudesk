import Link from "next/link";
import { Bell, BellOff, ChevronRight, MessageSquareText, Settings } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDate, nomComplet } from "@/lib/format";
import { Badge, EnTete, Info, Vide } from "@/components/ui";
import { Onglets } from "@/components/onglets";
import { RafraichirCompteur } from "@/components/rafraichir-compteur";
import { EnvoyerMailClient } from "@/components/envoyer-mail-client";
import { ListeCourriers, type CourrierLigne } from "@/components/liste-courriers";
import { limiteAuxClientsAttribues, voitDirection } from "@/server/permissions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Notifications" };

const STATUT: Record<string, { label: string; ton: "gris" | "vert" | "cap" | "edu" }> = {
  EN_ATTENTE: { label: "En attente", ton: "edu" },
  JOURNAL: { label: "Journalisé", ton: "gris" },
  ENVOYE: { label: "Envoyé", ton: "vert" },
  ECHEC: { label: "Échec", ton: "cap" },
};

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const user = await requireUser();
  const direction = voitDirection(user);
  const { vue = "moi" } = await searchParams;

  const internes = await prisma.notificationInterne.findMany({ where: { userId: user.id }, orderBy: { creeLe: "desc" }, take: 50 });
  const aLire = internes.filter((note) => !note.lue).length;
  if (aLire > 0) {
    await prisma.notificationInterne.updateMany({ where: { userId: user.id, lue: false }, data: { lue: true } });
  }

  const dossiersPartenaire =
    user.role === "PARTENAIRE"
      ? await prisma.dossier.findMany({ where: { client: { partenaireId: user.partenaireId ?? "__aucun__" } }, select: { id: true } })
      : [];
  const voitJournaux = direction;
  const sms =
    vue === "sms" && (user.role === "PARTENAIRE" || voitJournaux)
      ? await prisma.notificationSms.findMany({
          where: user.role === "PARTENAIRE" ? { type: "PARTENAIRE", dossierId: { in: dossiersPartenaire.map((dossier) => dossier.id) } } : {},
          orderBy: { creeLe: "desc" },
          take: 80,
        })
      : [];
  const mailsBruts =
    vue === "mail" && voitJournaux
      ? await prisma.notificationMail.findMany({ orderBy: { creeLe: "desc" }, take: 300 })
      : [];
  const clients =
    user.role === "PARTENAIRE"
      ? []
      : await prisma.client.findMany({
          where: {
            archiveLe: null,
            ...(limiteAuxClientsAttribues(user) ? { responsableId: user.id } : {}),
          },
          select: { id: true, prenom: true, nom: true, email: true },
          orderBy: [{ nom: "asc" }, { prenom: "asc" }],
        });
  const nomParEmail = new Map<string, string>();
  for (const client of clients) {
    if (client.email?.trim()) nomParEmail.set(client.email.trim().toLowerCase(), nomComplet(client));
  }
  const mails: CourrierLigne[] = mailsBruts.map((m) => ({
    id: m.id,
    destinataire: m.destinataire,
    nomDestinataire: nomParEmail.get(m.destinataire.trim().toLowerCase()) ?? null,
    type: m.type,
    sujet: m.sujet,
    corps: m.corps,
    pieceJointe: m.pieceJointe,
    statut: m.statut,
    erreur: m.erreur,
    creeLeIso: m.creeLe.toISOString(),
    creeLeLabel: formatDate(m.creeLe),
    dateJour: m.creeLe.toISOString().slice(0, 10),
  }));
  const modelesBruts =
    user.role === "PARTENAIRE"
      ? []
      : await prisma.modeleSms.findMany({
          where: { code: { startsWith: "client_" } },
          orderBy: { libelle: "asc" },
          select: { code: true, libelle: true, sujet: true, corps: true, corpsMail: true },
        });
  const modeles = modelesBruts.map((modele) => {
    const court = modele.libelle.replace(/^Client,\s*/i, "");
    return {
      code: modele.code,
      libelle: court.charAt(0).toLocaleUpperCase("fr") + court.slice(1),
      sujet: modele.sujet || "Votre dossier",
      corps: modele.corpsMail || modele.corps,
    };
  });

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Notifications"
        icone={Bell}
        description={
          user.role === "PARTENAIRE"
            ? "Ce qui vous concerne et l'historique des SMS envoyés."
            : "Ce qui vous concerne, l'historique des envois, et un e-mail de notification à un client."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {user.role !== "PARTENAIRE" ? <EnvoyerMailClient clients={clients} modeles={modeles} /> : null}
            {direction ? (
              <Link href="/parametres/sms" className="bouton-second">
                <Settings size={16} /> Modèles et opérateur SMS
              </Link>
            ) : null}
          </div>
        }
      />

      <Onglets
        actif={`/notifications?vue=${vue}`}
        onglets={[
          { href: "/notifications?vue=moi", label: "Pour moi", nombre: aLire || undefined },
          ...(user.role === "PARTENAIRE" || voitJournaux ? [{ href: "/notifications?vue=sms", label: "Journal SMS" }] : []),
          ...(voitJournaux ? [{ href: "/notifications?vue=mail", label: "Journal e-mails" }] : []),
        ]}
      />

      {aLire > 0 ? <RafraichirCompteur /> : null}

      {vue === "moi" ? (
        internes.length === 0 ? (
          <Vide icone={BellOff} titre="Aucune notification" texte="Vous serez prévenu ici lorsqu'une mission vous est confiée ou qu'une demande vous concerne." />
        ) : (
          <div className="carte divide-y divide-ink/[0.05] p-0">
            {internes.map((note) => {
              const contenu = (
                <>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${note.lue ? "bg-transparent" : "bg-cap"}`} />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${note.lue ? "font-medium" : "font-bold"}`}>{note.titre}</p>
                    <p className="text-sm text-ink/60">{note.message}</p>
                    <p className="mt-0.5 text-xs text-ink/40">{formatDate(note.creeLe)}</p>
                  </div>
                  {note.lien ? <ChevronRight size={16} className="mt-1 text-ink/25 group-hover:text-desk" /> : null}
                </>
              );
              return note.lien ? (
                <Link key={note.id} href={note.lien} className={`group flex gap-3 px-5 py-4 transition hover:bg-paper ${note.lue ? "" : "bg-desk/[0.03]"}`}>
                  {contenu}
                </Link>
              ) : (
                <div key={note.id} className={`flex gap-3 px-5 py-4 ${note.lue ? "" : "bg-desk/[0.03]"}`}>{contenu}</div>
              );
            })}
          </div>
        )
      ) : null}

      {vue === "sms" ? (
        <>
          <Info>Sans opérateur SMS branché (Paramètres › SMS), les messages sont conservés ici sans être envoyés.</Info>
          {sms.length === 0 ? (
            <Vide icone={MessageSquareText} titre="Aucun SMS" />
          ) : (
            <div className="grid gap-2 entree-cascade">
              {sms.map((message) => (
                <article key={message.id} className="carte py-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 font-semibold">
                      <MessageSquareText size={15} className="text-ink/35" /> {message.telephone}
                      <Badge ton="gris">{message.type}</Badge>
                    </p>
                    <p className="flex items-center gap-2 text-xs text-ink/50">
                      <Badge ton={STATUT[message.statut]?.ton ?? "gris"}>{STATUT[message.statut]?.label ?? message.statut}</Badge>
                      {message.segments} SMS · {formatDate(message.creeLe)}
                    </p>
                  </div>
                  <p className="mt-2 rounded-xl bg-paper px-3.5 py-2.5 text-ink/80">{message.texte}</p>
                  {message.erreur ? <p className="mt-1 text-xs text-cap">{message.erreur}</p> : null}
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {vue === "mail" && user.role !== "PARTENAIRE" ? (
        <>
          <Info>Sans serveur d&apos;envoi branché (Paramètres › E-mail), les e-mails sont conservés ici sans être envoyés.</Info>
          <ListeCourriers courriers={mails} peutRenvoyer={direction} afficherType />
        </>
      ) : null}
    </section>
  );
}
