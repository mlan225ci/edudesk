"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { StatutDossier } from "@prisma/client";
import { Avatar, Badge } from "@/components/ui";
import { MenuClient } from "@/components/menu-client";
import { STATUTS, TON_STATUT } from "@/lib/labels";
import { attribuerClient } from "@/server/actions";

export type ClientLigne = {
  id: string;
  numero: number | null;
  prenom: string;
  nom: string;
  nomComplet: string;
  creeLeTexte: string;
  telephone: string;
  responsableId: string | null;
  responsableNom: string | null;
  partenaireNom: string | null;
  dernierStatut: StatutDossier | null;
  nbDossiers: number;
};

const PAS = 30;

export function ListeClientsLazy({
  clients,
  responsables,
  attribution,
  archivesVisibles,
  peutMenu,
  suppression,
  suppressionLegere,
  archivage,
}: {
  clients: ClientLigne[];
  responsables: { id: string; nom: string }[];
  attribution: boolean;
  archivesVisibles: boolean;
  peutMenu: boolean;
  suppression: boolean;
  suppressionLegere: boolean;
  archivage: boolean;
}) {
  const [visibles, setVisibles] = useState(PAS);
  const sentinelle = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibles(PAS);
  }, [clients]);

  useEffect(() => {
    const el = sentinelle.current;
    if (!el || visibles >= clients.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibles((n) => Math.min(clients.length, n + PAS));
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibles, clients.length]);

  const affiches = clients.slice(0, visibles);
  const reste = clients.length - affiches.length;

  return (
    <div className="grid gap-3">
      <div className="carte overflow-x-auto p-0">
        <table className="tableau min-w-[860px]">
          <thead>
            <tr>
              <th className="!pl-5">N°</th>
              <th>Client</th>
              <th>Téléphone</th>
              <th>Responsable</th>
              <th>Partenaire</th>
              <th>Dernier dossier</th>
              <th className="text-right">Dossiers</th>
              <th className="w-12 !pr-3" />
            </tr>
          </thead>
          <tbody>
            {affiches.map((client) => (
              <tr key={client.id} className="group relative">
                <td className="!pl-5 font-semibold tabular-nums">{client.numero ?? "—"}</td>
                <td>
                  <Link href={`/clients/${client.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                    <Avatar prenom={client.prenom} nom={client.nom} taille="sm" />
                    <span>
                      <span className="block font-semibold group-hover:text-desk">{client.nomComplet}</span>
                      <span className="block text-xs text-ink/45">Depuis le {client.creeLeTexte}</span>
                    </span>
                  </Link>
                </td>
                <td className="tabular-nums text-ink/70">{client.telephone}</td>
                <td className="relative z-10">
                  {attribution && !archivesVisibles ? (
                    <form action={attribuerClient} className="flex items-center gap-1.5">
                      <input type="hidden" name="clientId" value={client.id} />
                      <select className="champ w-44 py-1.5" name="responsableId" defaultValue={client.responsableId ?? ""}>
                        <option value="">Aucun</option>
                        {responsables.map((personne) => (
                          <option key={personne.id} value={personne.id}>{personne.nom}</option>
                        ))}
                      </select>
                      <button className="bouton-second px-3 py-1.5">OK</button>
                    </form>
                  ) : (
                    <span className="text-ink/70">{client.responsableNom ?? "—"}</span>
                  )}
                </td>
                <td className="text-ink/70">{client.partenaireNom ?? "—"}</td>
                <td>
                  {client.dernierStatut ? (
                    <Badge ton={TON_STATUT[client.dernierStatut]} point>{STATUTS[client.dernierStatut]}</Badge>
                  ) : (
                    <span className="text-ink/40">Aucun</span>
                  )}
                </td>
                <td className="text-right font-semibold">{client.nbDossiers}</td>
                <td className="relative z-20 !pr-3 text-right">
                  {peutMenu ? (
                    <MenuClient
                      clientId={client.id}
                      nom={client.nomComplet}
                      archive={archivesVisibles}
                      suppression={suppression}
                      suppressionLegere={suppressionLegere}
                      peutArchiver={archivage}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div ref={sentinelle} className="flex items-center justify-between gap-3 px-1 text-xs text-ink/55">
        <span>
          {affiches.length} client{affiches.length > 1 ? "s" : ""} affiché{affiches.length > 1 ? "s" : ""} sur {clients.length}
        </span>
        {reste > 0 ? (
          <button type="button" onClick={() => setVisibles((n) => Math.min(clients.length, n + PAS))} className="bouton-second py-1.5 text-xs">
            Afficher plus ({reste} restant{reste > 1 ? "s" : ""})
          </button>
        ) : null}
      </div>
    </div>
  );
}
