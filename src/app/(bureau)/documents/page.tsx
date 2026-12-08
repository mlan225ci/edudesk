import Link from "next/link";
import { redirect } from "next/navigation";
import { Download, Eye, FileSearch, FileText, Search } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatJour, nomComplet } from "@/lib/format";
import { Filtres } from "@/components/filtres";
import { Badge, EnTete, Vide } from "@/components/ui";
import { intervientSurEtape, limiteAuxClientsAttribues, masqueChiffres, voitFinance, voitTousLesDossiers } from "@/server/permissions";
import { regleActive } from "@/server/regles";
import { requireUser } from "@/server/session";

export const metadata = { title: "Documents" };

const NATURES = [
  ["", "Tous les fichiers"],
  ["pieces", "Pièces jointes"],
  ["traductions", "Traductions"],
  ["versions", "Anciennes versions"],
  ["devis", "Devis"],
  ["factures", "Factures"],
] as const;

type Nature = (typeof NATURES)[number][0];

type Fichier = {
  id: string;
  nom: string;
  nature: Exclude<Nature, "">;
  detail: string;
  date: Date | null;
  consulter: string;
  telecharger: string;
  dossierId: string;
  client: string;
  reference: string;
  destination: string;
};

function avecTelechargement(href: string) {
  return href.includes("?") ? `${href}&telecharger=1` : `${href}?telecharger=1`;
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; nature?: string; destination?: string; dossier?: string }>;
}) {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") redirect("/dossiers");
  const filtres = await searchParams;
  const nature = NATURES.some((item) => item[0] === filtres.nature) ? (filtres.nature as Nature) : "";
  const recherche = filtres.q?.trim().toLocaleLowerCase("fr") ?? "";
  const destination = filtres.destination?.trim() ?? "";
  const dossierChoisi = filtres.dossier?.trim() ?? "";
  const voitFactures = voitFinance(user) || masqueChiffres(user);

  const dossiers = await prisma.dossier.findMany({
    where: { archiveLe: null },
    select: {
      id: true,
      reference: true,
      client: { select: { prenom: true, nom: true, responsableId: true } },
      procedure: { select: { destination: true } },
      etapes: {
        select: {
          titre: true,
          roles: true,
          responsableId: true,
          deleguesIds: true,
          delegation: true,
          etapeModele: { select: { roles: true, rolesCloture: true } },
        },
      },
      devis: { select: { id: true, numero: true, objet: true, creeLe: true } },
      factures: { where: { annuleeLe: null }, select: { id: true, numero: true, libelle: true, creeLe: true, rectificatif: true } },
      pieces: {
        select: {
          id: true,
          libelle: true,
          fichierNom: true,
          fichierChemin: true,
          categorie: true,
          deposeLe: true,
          etape: { select: { titre: true, statut: true } },
          versions: { select: { id: true, version: true, fichierNom: true, deposeLe: true } },
          traductions: {
            where: { fichierChemin: { not: null } },
            select: { id: true, langueCible: true, certifiee: true, termineLe: true, creeLe: true, fichierNom: true },
          },
        },
      },
    },
    orderBy: { ouvertLe: "desc" },
  });

  const lectureEtapesGlobale = await regleActive("etapesVisiblesLecture");
  const tous = voitTousLesDossiers(user) || lectureEtapesGlobale;
  const seulementLesSiens = limiteAuxClientsAttribues(user) && !lectureEtapesGlobale;
  const visibles = dossiers.filter((dossier) => {
    if (tous) return true;
    if (seulementLesSiens) return dossier.client.responsableId === user.id;
    return dossier.etapes.some((etape) => intervientSurEtape(user, etape));
  });
  const destinations = [...new Set(visibles.map((dossier) => dossier.procedure.destination))].sort((a, b) => a.localeCompare(b, "fr"));
  const selection = dossierChoisi ? visibles.filter((dossier) => dossier.id === dossierChoisi) : visibles;

  const fichiers: Fichier[] = selection.flatMap((dossier) => {
    const base = {
      dossierId: dossier.id,
      client: nomComplet(dossier.client),
      reference: dossier.reference,
      destination: dossier.procedure.destination,
    };
    const titresConcernes =
      tous || seulementLesSiens || lectureEtapesGlobale
        ? null
        : new Set(dossier.etapes.filter((etape) => intervientSurEtape(user, etape)).map((etape) => etape.titre));
    const pieceSurMesEtapes = (piece: (typeof dossier.pieces)[number]) =>
      !titresConcernes || (piece.etape?.titre ? titresConcernes.has(piece.etape.titre) : false);
    const pieces: Fichier[] = dossier.pieces
      .filter((piece) => piece.fichierChemin && piece.etape?.statut !== "A_VENIR" && pieceSurMesEtapes(piece))
      .map((piece) => ({
        ...base,
        id: `piece-${piece.id}`,
        nom: piece.fichierNom || piece.libelle,
        nature: "pieces",
        detail: [piece.libelle, piece.categorie, piece.etape?.titre].filter(Boolean).join(" · "),
        date: piece.deposeLe,
        consulter: `/api/pieces/${piece.id}`,
        telecharger: avecTelechargement(`/api/pieces/${piece.id}`),
      }));
    const versions: Fichier[] = dossier.pieces
      .filter((piece) => piece.etape?.statut !== "A_VENIR" && pieceSurMesEtapes(piece))
      .flatMap((piece) =>
        piece.versions.map((version) => ({
          ...base,
          id: `version-${version.id}`,
          nom: version.fichierNom,
          nature: "versions" as const,
          detail: `${piece.libelle} · version ${version.version}`,
          date: version.deposeLe,
          consulter: `/api/pieces/${piece.id}?archive=${version.id}`,
          telecharger: avecTelechargement(`/api/pieces/${piece.id}?archive=${version.id}`),
        })),
      );
    const traductions: Fichier[] = dossier.pieces.filter(pieceSurMesEtapes).flatMap((piece) =>
      piece.traductions.map((traduction) => ({
        ...base,
        id: `traduction-${traduction.id}`,
        nom: traduction.fichierNom || `${piece.libelle} (${traduction.langueCible})`,
        nature: "traductions" as const,
        detail: `${piece.libelle} · ${traduction.certifiee ? "traduction certifiée" : traduction.langueCible}`,
        date: traduction.termineLe ?? traduction.creeLe,
        consulter: `/api/traductions/${traduction.id}`,
        telecharger: avecTelechargement(`/api/traductions/${traduction.id}`),
      })),
    );
    const devis: Fichier[] = dossier.devis.map((item) => ({
      ...base,
      id: `devis-${item.id}`,
      nom: `${item.numero}.pdf`,
      nature: "devis",
      detail: item.objet,
      date: item.creeLe,
      consulter: `/api/pdf/devis/${item.id}`,
      telecharger: avecTelechargement(`/api/pdf/devis/${item.id}`),
    }));
    const factures: Fichier[] = voitFactures
      ? dossier.factures.map((item) => ({
          ...base,
          id: `facture-${item.id}`,
          nom: `${item.numero}.pdf`,
          nature: "factures" as const,
          detail: item.rectificatif ? `${item.libelle} · rectificatif` : item.libelle,
          date: item.creeLe,
          consulter: `/api/pdf/facture/${item.id}`,
          telecharger: avecTelechargement(`/api/pdf/facture/${item.id}`),
        }))
      : [];
    return [...pieces, ...versions, ...traductions, ...devis, ...factures];
  });

  const affiches = fichiers
    .filter((fichier) => {
      if (nature && fichier.nature !== nature) return false;
      if (destination && fichier.destination !== destination) return false;
      if (!recherche) return true;
      const texte = `${fichier.nom} ${fichier.detail} ${fichier.client} ${fichier.reference} ${fichier.destination}`.toLocaleLowerCase("fr");
      return texte.includes(recherche);
    })
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));

  const libelleNature: Record<Exclude<Nature, "">, string> = {
    pieces: "Pièce jointe",
    traductions: "Traduction",
    versions: "Ancienne version",
    devis: "Devis",
    factures: "Facture",
  };

  return (
    <section className="grid gap-6">
      <EnTete
        titre="Documents"
        icone={FileText}
        description="Les fichiers réellement joints : scans des dossiers, traductions, anciennes versions, devis et factures. Choisissez un dossier pour ne voir que ses documents."
      />

      <Filtres action="/documents" className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search size={16} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-ink/35" />
          <input className="champ pl-10" name="q" placeholder="Fichier, client, référence" defaultValue={filtres.q ?? ""} />
        </div>
        <select className="champ w-auto min-w-64" name="dossier" defaultValue={visibles.some((dossier) => dossier.id === dossierChoisi) ? dossierChoisi : ""} aria-label="Dossier">
          <option value="">Tous les dossiers</option>
          {[...visibles].sort((a, b) => nomComplet(a.client).localeCompare(nomComplet(b.client), "fr")).map((dossier) => (
            <option key={dossier.id} value={dossier.id}>
              {nomComplet(dossier.client)} · {dossier.reference}
            </option>
          ))}
        </select>
        <select className="champ w-auto" name="nature" defaultValue={nature} aria-label="Type de fichier">
          {NATURES.filter((item) => item[0] !== "factures" || voitFactures).map(([valeur, label]) => (
            <option key={label} value={valeur}>{label}</option>
          ))}
        </select>
        <select className="champ w-auto" name="destination" defaultValue={destination} aria-label="Destination">
          <option value="">Toutes les destinations</option>
          {destinations.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </Filtres>

      <div className="grid gap-3">
          <p className="text-sm text-ink/55">{affiches.length} fichier{affiches.length > 1 ? "s" : ""} · {new Set(affiches.map((fichier) => fichier.dossierId)).size} dossier{new Set(affiches.map((fichier) => fichier.dossierId)).size > 1 ? "s" : ""}</p>
          {affiches.length === 0 ? (
            <Vide icone={FileSearch} titre="Aucun fichier à consulter" texte="Aucun scan, aucune traduction, aucun devis n'est joint pour cette sélection." action={<Link href="/documents" className="bouton-second">Tout afficher</Link>} />
          ) : (
            <ul className="grid gap-2">
              {affiches.map((fichier) => (
                <li key={fichier.id} className="carte flex items-center gap-3 py-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-desk/10 text-desk">
                    <FileText size={18} />
                  </span>
                  <a href={fichier.consulter} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold hover:text-desk">{fichier.nom}</p>
                    <p className="truncate text-xs text-ink/50">
                      {fichier.client} · {fichier.reference} · {fichier.destination}
                      {fichier.date ? ` · ${formatJour(fichier.date)}` : ""}
                    </p>
                    <p className="truncate text-xs text-ink/45">{fichier.detail}</p>
                  </a>
                  <Badge ton="gris">{libelleNature[fichier.nature]}</Badge>
                  <a href={fichier.consulter} target="_blank" rel="noreferrer" className="bouton-fantome shrink-0 px-2" aria-label={`Consulter ${fichier.nom}`}>
                    <Eye size={16} />
                  </a>
                  <a href={fichier.telecharger} className="bouton-fantome shrink-0 px-2" aria-label={`Télécharger ${fichier.nom}`}>
                    <Download size={16} />
                  </a>
                  <Link href={`/dossiers/${fichier.dossierId}#documents`} className="bouton-second hidden shrink-0 sm:inline-flex">Dossier</Link>
                </li>
              ))}
            </ul>
          )}
      </div>
    </section>
  );
}
