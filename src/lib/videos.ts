const STATUTS_VIDEO = [
  { value: "A_PLANIFIER", label: "À planifier" },
  { value: "RDV_FIXE", label: "RDV fixé" },
  { value: "RDV_NON_RESPECTE", label: "RDV non respecté" },
  { value: "TERMINE", label: "Terminé" },
  { value: "AUTRE", label: "Autre" },
] as const;

export type CodeVideo = "1" | "2" | "3";

export function labelStatutVideo(valeur: string | null | undefined) {
  return STATUTS_VIDEO.find((item) => item.value === valeur)?.label ?? "";
}

export function statutsVideo() {
  return STATUTS_VIDEO;
}

function net(valeur: string) {
  return valeur.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Repère les trois vidéos du process à partir du titre et des tâches, sans modifier l'étape enregistrée. */
export function videoDeLEtape(titre: string, taches: string[] = []): { code: CodeVideo; libelle: string } | null {
  const titreNet = net(titre);
  const tout = net(`${titre} ${taches.join(" ")}`);
  if ((/signature/.test(titreNet) && /contrat/.test(titreNet)) || /video d.information/.test(titreNet)) {
    return { code: "1", libelle: "Vidéo 1 · Signature de contrat" };
  }
  // Tâche dédiée « Vidéo d'information » (exacte) : évite de confondre avec « Point vidéo d'information ».
  if (taches.some((tache) => /^video d.information$/.test(net(tache.trim())))) {
    return { code: "1", libelle: "Vidéo 1 · Information" };
  }
  if (/retour d.experience/.test(tout)) {
    return { code: "2", libelle: "Vidéo 2 · Retour d'expérience" };
  }
  if (/visa accepte ou refuse|decision de visa|retrait du visa/.test(titreNet)) {
    return { code: "3", libelle: "Vidéo 3 · Résultat (obtention visa)" };
  }
  return null;
}
