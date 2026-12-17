"use client";

import { useState } from "react";
import { Champ } from "@/components/ui";

export function DemandeVideo({
  demandee,
  obligatoire,
  titre,
}: {
  demandee: boolean;
  obligatoire: boolean;
  titre: string;
}) {
  const [actif, setActif] = useState(demandee);
  return (
    <>
      <label className="flex items-start gap-2.5 rounded-xl bg-paper p-3.5 text-sm">
        <input type="checkbox" name="videoDemandee" checked={actif} onChange={(event) => setActif(event.target.checked)} className="mt-0.5 h-4 w-4 accent-desk" />
        <span>
          <span className="font-semibold">Demander une vidéo à cette étape</span>
          <span className="block text-xs text-ink/55">Le titre saisi ici s'affiche sous le nom de l'étape dans chaque dossier de la procédure.</span>
        </span>
      </label>
      {actif ? (
        <>
          <Champ label="Titre de la vidéo">
            <input className="champ" name="videoTitre" defaultValue={titre} required placeholder="Ex. Vidéo 2 - Retour d'expérience" />
          </Champ>
          <label className="flex items-start gap-2.5 rounded-xl bg-paper p-3.5 text-sm">
            <input type="checkbox" name="videoObligatoire" defaultChecked={obligatoire} className="mt-0.5 h-4 w-4 accent-desk" />
            <span>
              <span className="font-semibold">Vidéo obligatoire pour clôturer</span>
              <span className="block text-xs text-ink/55">Sans lien vidéo enregistré par le social manager, l'étape ne peut pas être close.</span>
            </span>
          </label>
        </>
      ) : null}
    </>
  );
}
