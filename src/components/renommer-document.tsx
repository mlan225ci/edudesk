"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, X } from "lucide-react";
import { renommerPiece } from "@/server/actions";
import { Formulaire } from "@/components/formulaire";

export function RenommerDocument({ id, libelle }: { id: string; libelle: string }) {
  const [ouvert, setOuvert] = useState(false);
  if (!ouvert) {
    return (
      <button type="button" className="bouton-fantome shrink-0 px-2" title="Renommer le fichier" aria-label={`Renommer ${libelle}`} onClick={() => setOuvert(true)}>
        <Pencil size={14} />
      </button>
    );
  }
  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center px-4" role="dialog" aria-modal="true" aria-label="Renommer le document">
      <button type="button" className="absolute inset-0 bg-ink/40" aria-label="Fermer" onClick={() => setOuvert(false)} />
      <div className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold">Renommer le document</h2>
          <button type="button" className="rounded-lg p-1.5 text-ink/40 hover:bg-ink/5" aria-label="Fermer" onClick={() => setOuvert(false)}>
            <X size={18} />
          </button>
        </div>
        <Formulaire action={renommerPiece} submit="Enregistrer" succes="Document renommé" className="grid gap-3">
          <input type="hidden" name="pieceId" value={id} />
          <input className="champ" name="libelle" defaultValue={libelle} required />
        </Formulaire>
      </div>
    </div>,
    document.body,
  );
}
