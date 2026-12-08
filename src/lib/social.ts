export const NATURES_SOCIAL = ["EDITORIAL", "VISUEL", "PUBLICATION"] as const;
export const RESEAUX_SOCIAUX = ["Facebook", "Instagram", "LinkedIn", "TikTok"] as const;
export const PRIORITES_SOCIALES = [
  { value: "HAUTE", label: "Haute" },
  { value: "MOYENNE", label: "Moyenne" },
  { value: "NORMALE", label: "Normale" },
] as const;
export const STATUTS_SOCIAUX = [
  { value: "A_TRAITER", label: "À traiter" },
  { value: "EN_COURS", label: "En cours" },
  { value: "TERMINE", label: "Terminé" },
] as const;
export const JOURS_TIKTOK = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi"] as const;
export const HEURES_TIKTOK = Array.from({ length: 22 }, (_, index) => {
  const minutes = 7 * 60 + index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}h${String(minutes % 60).padStart(2, "0")}`;
});

export function labelPriorite(valeur: string) {
  return PRIORITES_SOCIALES.find((item) => item.value === valeur)?.label ?? valeur;
}

export function labelStatutSocial(valeur: string) {
  return STATUTS_SOCIAUX.find((item) => item.value === valeur)?.label ?? valeur;
}

export function lundiUtc(date: Date) {
  const jour = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12));
  const decalage = (jour.getUTCDay() + 6) % 7;
  jour.setUTCDate(jour.getUTCDate() - decalage);
  return jour;
}

export function ajouterJours(date: Date, jours: number) {
  const copie = new Date(date);
  copie.setUTCDate(copie.getUTCDate() + jours);
  return copie;
}
