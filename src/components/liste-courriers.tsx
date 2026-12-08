"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Mail, Paperclip, RotateCcw, Search, X } from "lucide-react";
import { BoutonEnvoi, FormAction } from "@/components/formulaire";
import { Badge, Vide } from "@/components/ui";
import { renvoyerMail } from "@/server/communication-actions";

export type CourrierLigne = {
  id: string;
  destinataire: string;
  nomDestinataire: string | null;
  type: string;
  sujet: string;
  corps: string;
  pieceJointe: string | null;
  statut: string;
  erreur: string | null;
  creeLeIso: string;
  creeLeLabel: string;
  dateJour: string; // YYYY-MM-DD
};

const STATUT: Record<string, { label: string; ton: "gris" | "vert" | "cap" | "edu" }> = {
  EN_ATTENTE: { label: "En attente", ton: "edu" },
  JOURNAL: { label: "Journalisé", ton: "gris" },
  ENVOYE: { label: "Envoyé", ton: "vert" },
  ECHEC: { label: "Échec", ton: "cap" },
};

export function ListeCourriers({
  courriers,
  peutRenvoyer,
  afficherType = false,
}: {
  courriers: CourrierLigne[];
  peutRenvoyer: boolean;
  afficherType?: boolean;
}) {
  const [recherche, setRecherche] = useState("");
  const [du, setDu] = useState("");
  const [au, setAu] = useState("");
  const [statut, setStatut] = useState("");
  const [ouvertId, setOuvertId] = useState<string | null>(null);

  const filtresActifs = Boolean(recherche.trim() || du || au || statut);

  const filtres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return courriers.filter((item) => {
      if (q) {
        const cible = `${item.nomDestinataire ?? ""} ${item.destinataire} ${item.sujet}`.toLowerCase();
        if (!cible.includes(q)) return false;
      }
      if (du && item.dateJour < du) return false;
      if (au && item.dateJour > au) return false;
      if (statut && item.statut !== statut) return false;
      return true;
    });
  }, [courriers, recherche, du, au, statut]);

  function reinitialiser() {
    setRecherche("");
    setDu("");
    setAu("");
    setStatut("");
  }

  if (courriers.length === 0) {
    return (
      <Vide
        icone={Mail}
        titre="Aucun courrier"
        texte="Les e-mails envoyés aux clients apparaissent ici, avec leur objet et leur statut."
      />
    );
  }

  return (
    <div className="grid gap-4">
      <div className="carte flex flex-wrap items-end gap-3 py-3.5">
        <label className="etiquette min-w-[220px] flex-1">
          <span>Recherche</span>
          <div className="relative mt-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink/35" />
            <input
              type="search"
              className="champ pl-9"
              value={recherche}
              onChange={(event) => setRecherche(event.target.value)}
              placeholder="Nom du client, adresse e-mail ou objet…"
            />
          </div>
        </label>

        <label className="etiquette w-40">
          <span>Du</span>
          <input
            type="date"
            className="champ mt-1"
            value={du}
            onChange={(event) => setDu(event.target.value)}
          />
        </label>

        <label className="etiquette w-40">
          <span>Au</span>
          <input
            type="date"
            className="champ mt-1"
            value={au}
            onChange={(event) => setAu(event.target.value)}
          />
        </label>

        <label className="etiquette w-40">
          <span>Statut</span>
          <select className="champ mt-1" value={statut} onChange={(event) => setStatut(event.target.value)}>
            <option value="">Tous</option>
            <option value="ENVOYE">Envoyé</option>
            <option value="JOURNAL">Journalisé</option>
            <option value="EN_ATTENTE">En attente</option>
            <option value="ECHEC">Échec</option>
          </select>
        </label>

        {filtresActifs ? (
          <button type="button" onClick={reinitialiser} className="bouton-second">
            <X size={14} /> Effacer
          </button>
        ) : null}
      </div>

      <p className="text-xs text-ink/50">
        {filtresActifs
          ? `${filtres.length} résultat${filtres.length > 1 ? "s" : ""} sur ${courriers.length} courrier${courriers.length > 1 ? "s" : ""}`
          : `${courriers.length} courrier${courriers.length > 1 ? "s" : ""}`}
      </p>

      {filtres.length === 0 ? (
        <Vide
          icone={Search}
          titre="Aucun résultat"
          texte="Aucun courrier ne correspond à ces critères. Essayez d'élargir la période ou la recherche."
        />
      ) : (
        <div className="carte overflow-hidden p-0">
          <div className="hidden grid-cols-[20px_minmax(180px,1.2fr)_minmax(200px,1.6fr)_110px_135px] items-center gap-3 border-b border-ink/[0.07] bg-paper/70 px-4 py-2.5 text-[11px] font-bold tracking-wider text-ink/45 uppercase md:grid">
            <span />
            <span>Destinataire</span>
            <span>Objet</span>
            <span>Statut</span>
            <span className="text-right">Date</span>
          </div>

          <ul className="divide-y divide-ink/[0.06]">
            {filtres.map((courrier) => {
              const ouvert = ouvertId === courrier.id;
              const infoStatut = STATUT[courrier.statut] ?? { label: courrier.statut, ton: "gris" as const };
              return (
                <li key={courrier.id} className="text-sm">
                  <button
                    type="button"
                    onClick={() => setOuvertId(ouvert ? null : courrier.id)}
                    className={`grid w-full grid-cols-[20px_1fr] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition hover:bg-paper/80 md:grid-cols-[20px_minmax(180px,1.2fr)_minmax(200px,1.6fr)_110px_135px] ${
                      ouvert ? "bg-paper/60" : ""
                    }`}
                  >
                    <span className="text-ink/35">
                      {ouvert ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    </span>

                    <div className="min-w-0">
                      {courrier.nomDestinataire ? (
                        <>
                          <p className="truncate font-semibold text-ink">{courrier.nomDestinataire}</p>
                          <p className="truncate text-xs text-ink/50">{courrier.destinataire}</p>
                        </>
                      ) : (
                        <p className="truncate font-semibold text-ink">{courrier.destinataire}</p>
                      )}
                    </div>

                    <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-1.5 md:col-start-auto">
                      <span className="truncate font-medium text-ink/85">{courrier.sujet}</span>
                      {courrier.pieceJointe ? (
                        <Badge ton="desk">
                          <Paperclip size={11} /> {courrier.pieceJointe.startsWith("facture") ? "Facture" : "Devis"}
                        </Badge>
                      ) : null}
                      {afficherType ? <Badge ton="gris">{courrier.type}</Badge> : null}
                    </div>

                    <div className="col-start-2 flex items-center gap-2 md:col-start-auto">
                      <Badge ton={infoStatut.ton}>{infoStatut.label}</Badge>
                      <span className="text-xs text-ink/45 md:hidden">{courrier.creeLeLabel}</span>
                    </div>

                    <span className="hidden text-right text-xs text-ink/50 tabular-nums md:block">
                      {courrier.creeLeLabel}
                    </span>
                  </button>

                  {ouvert ? (
                    <div className="border-t border-ink/[0.05] bg-paper/50 px-4 py-3.5 md:pl-11">
                      <p className="whitespace-pre-line text-sm text-ink/80">{courrier.corps}</p>
                      {courrier.erreur ? <p className="mt-2 text-xs text-cap">{courrier.erreur}</p> : null}
                      {peutRenvoyer && (courrier.statut === "ECHEC" || courrier.statut === "JOURNAL") ? (
                        <FormAction action={renvoyerMail.bind(null, courrier.id)} succes="Courrier relancé" className="mt-3">
                          <BoutonEnvoi className="bouton-second text-xs">
                            <RotateCcw size={13} /> Renvoyer
                          </BoutonEnvoi>
                        </FormAction>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
