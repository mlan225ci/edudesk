/** Liens à échéance : chaque lien n'est demandé que dans les procédures qui le réclament. */
export const LIENS_ECHEANCE = [
  { code: "TCF", libelle: "Lien TCF", description: "TCF (3 mois)", mois: 3, procedures: ["RP"] },
  { code: "WES", libelle: "Lien WES", description: "WES (2 mois)", mois: 2, procedures: ["RP"] },
  { code: "AUTRE", libelle: "Autres", description: "autre lien", mois: 0, procedures: ["RP"] },
  { code: "LOGEMENT", libelle: "Lien logement", description: "logement", mois: 0, procedures: ["FRANCE_PUBLIC", "FRANCE_PRIVE"] },
  { code: "ECOLE", libelle: "Portail de l'école", description: "portail de l'école", mois: 0, procedures: ["FRANCE_PUBLIC", "FRANCE_PRIVE"] },
] as const;

export function liensPourProcedure(codeProcedure: string) {
  return LIENS_ECHEANCE.filter((lien) => (lien.procedures as readonly string[]).includes(codeProcedure));
}

export function lienDemande(codeProcedure: string, code: string) {
  return liensPourProcedure(codeProcedure).find((lien) => lien.code === code) ?? null;
}

/** Accepte les URL longues (Drive, portails) et refuse celles qui feraient planter l'affichage ou l'enregistrement. */
export function normaliserUrlLien(brut: string): { url: string } | { error: string } {
  const url = brut.replace(/\0/g, "").replace(/\s+/g, "").trim();
  if (!url) return { url: "" };
  if (url.length > 8000) return { error: "Ce lien est trop long (8 000 caractères maximum)." };
  if (!/^https?:\/\//i.test(url)) return { error: "Le lien doit commencer par http:// ou https://." };
  return { url };
}

export function libelleLien(code: string, libelle?: string | null) {
  if (libelle?.trim()) return libelle.trim();
  return LIENS_ECHEANCE.find((lien) => lien.code === code)?.libelle ?? code;
}
