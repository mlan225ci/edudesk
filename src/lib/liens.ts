/** Liens à échéance : chaque lien n'est demandé que dans les procédures qui le réclament. */
export const LIENS_ECHEANCE = [
  { code: "TCF", libelle: "Lien TCF", description: "TCF (3 mois)", mois: 3, procedures: ["RP"] },
  { code: "WES", libelle: "Lien WES", description: "WES (2 mois)", mois: 2, procedures: ["RP"] },
  { code: "LOGEMENT", libelle: "Lien logement", description: "logement", mois: 0, procedures: ["FRANCE_PUBLIC", "FRANCE_PRIVE"] },
  { code: "ECOLE", libelle: "Portail de l'école", description: "portail de l'école", mois: 0, procedures: ["FRANCE_PUBLIC", "FRANCE_PRIVE"] },
] as const;

export function liensPourProcedure(codeProcedure: string) {
  return LIENS_ECHEANCE.filter((lien) => (lien.procedures as readonly string[]).includes(codeProcedure));
}

export function lienDemande(codeProcedure: string, code: string) {
  return liensPourProcedure(codeProcedure).find((lien) => lien.code === code) ?? null;
}

export function libelleLien(code: string) {
  return LIENS_ECHEANCE.find((lien) => lien.code === code)?.libelle ?? code;
}
