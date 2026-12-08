import Link from "next/link";
import { redirect } from "next/navigation";
import { Mail, Settings } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDate, nomComplet } from "@/lib/format";
import { EnvoyerMailClient } from "@/components/envoyer-mail-client";
import { ListeCourriers, type CourrierLigne } from "@/components/liste-courriers";
import { EnTete, Info } from "@/components/ui";
import { estLectureSeule, limiteAuxClientsAttribues, voitDirection } from "@/server/permissions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Courriers" };

export default async function CourriersPage() {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") redirect("/dossiers");
  const direction = voitDirection(user);
  const lecture = estLectureSeule(user);
  const seulementLesSiens = limiteAuxClientsAttribues(user);

  const clients = await prisma.client.findMany({
    where: {
      archiveLe: null,
      ...(seulementLesSiens ? { responsableId: user.id } : {}),
    },
    select: { id: true, prenom: true, nom: true, email: true, dossiers: { select: { id: true } } },
    orderBy: [{ nom: "asc" }, { prenom: "asc" }],
  });
  const modelesBruts = await prisma.modeleSms.findMany({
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

  const dossiersIds = clients.flatMap((client) => client.dossiers.map((dossier) => dossier.id));
  const adresses = clients.map((client) => client.email?.trim()).filter((email): email is string => Boolean(email));
  const nomParDossier = new Map<string, string>();
  const nomParEmail = new Map<string, string>();
  for (const client of clients) {
    const nom = nomComplet(client);
    if (client.email?.trim()) nomParEmail.set(client.email.trim().toLowerCase(), nom);
    for (const d of client.dossiers) nomParDossier.set(d.id, nom);
  }
  const courriersBruts = await prisma.notificationMail.findMany({
    where: seulementLesSiens
      ? { OR: [{ dossierId: { in: dossiersIds } }, { destinataire: { in: adresses.length ? adresses : ["__aucun__"] } }] }
      : {},
    orderBy: { creeLe: "desc" },
    take: 300,
  });
  const courriers: CourrierLigne[] = courriersBruts.map((c) => ({
    id: c.id,
    destinataire: c.destinataire,
    nomDestinataire:
      (c.dossierId ? nomParDossier.get(c.dossierId) : null) ??
      nomParEmail.get(c.destinataire.trim().toLowerCase()) ??
      null,
    type: c.type,
    sujet: c.sujet,
    corps: c.corps,
    pieceJointe: c.pieceJointe,
    statut: c.statut,
    erreur: c.erreur,
    creeLeIso: c.creeLe.toISOString(),
    creeLeLabel: formatDate(c.creeLe),
    dateJour: c.creeLe.toISOString().slice(0, 10),
  }));

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Courriers"
        icone={Mail}
        description="Les e-mails adressés aux clients et aux partenaires : modèles de message, envoi et journal. La messagerie interne et les alertes sont ailleurs."
        actions={
          <div className="flex flex-wrap gap-2">
            {lecture ? null : <EnvoyerMailClient clients={clients} modeles={modeles} />}
            {direction ? (
              <Link href="/parametres/email" className="bouton-second">
                <Settings size={16} /> Modèles et serveur
              </Link>
            ) : null}
          </div>
        }
      />
      <Info>Sans serveur d&apos;envoi branché (Paramètres › E-mail), le courrier est conservé dans ce journal sans partir.</Info>
      <ListeCourriers courriers={courriers} peutRenvoyer={direction} />
    </section>
  );
}
