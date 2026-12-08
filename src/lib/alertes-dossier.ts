type EtapeAlerte = { statut: string; limiteLe?: Date | null; debutLe: Date | null };
type PieceAlerte = { obligatoire: boolean; recue: boolean; deposeLe: Date | null; fichierChemin?: string | null };

export function messageDocumentsEnRetard(etapes: EtapeAlerte[], pieces: PieceAlerte[]) {
  const courante = etapes.find((etape) => etape.statut === "EN_COURS");
  if (!courante) return null;
  const maintenant = Date.now();
  if (courante.limiteLe && courante.limiteLe.getTime() < maintenant) {
    return "Le délai de l'étape en cours est dépassé.";
  }
  const attendues = pieces.some((piece) => piece.obligatoire && !piece.recue && !piece.deposeLe && !piece.fichierChemin);
  const aucunDepot = pieces.every((piece) => !piece.deposeLe && !piece.fichierChemin);
  if (attendues && aucunDepot && courante.debutLe && maintenant - courante.debutLe.getTime() > 48 * 3600e3) {
    return "Aucun document n'a été déposé depuis plus de 48 heures.";
  }
  return null;
}
