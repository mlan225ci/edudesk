import type { AcompteExige, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

type ModeleRoles = { id?: string; roles: string; rolesCloture: string | null };
type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Charge une étape de dossier en y rattachant le modèle de procédure actuel.
 * Les rôles du modèle font foi : dès qu'on ajoute un rôle sur l'étape en paramètres,
 * il s'applique immédiatement, même si la copie du dossier était ancienne.
 */
export async function chargerEtapePourAcces(etapeId: string) {
  const etape = await prisma.dossierEtape.findUnique({
    where: { id: etapeId },
    include: {
      etapeModele: { select: { id: true, roles: true, rolesCloture: true } },
      dossier: { select: { procedureId: true } },
    },
  });
  if (!etape) return null;

  let modele: ModeleRoles | null = etape.etapeModele;
  if (!modele) {
    modele = await prisma.etapeModele.findFirst({
      where: { procedureId: etape.dossier.procedureId, titre: etape.titre },
      select: { id: true, roles: true, rolesCloture: true },
    });
  }

  if (modele) {
    const rolesCloture = modele.rolesCloture?.trim() ? modele.rolesCloture : modele.roles;
    // Toujours aligner la copie dossier sur le modèle (ajout ET retrait de rôles).
    if (etape.roles !== modele.roles || etape.etapeModeleId !== modele.id || etape.rolesCloture !== rolesCloture) {
      await prisma.dossierEtape.update({
        where: { id: etape.id },
        data: {
          etapeModeleId: modele.id,
          roles: modele.roles,
          rolesCloture,
        },
      });
    }
    return {
      ...etape,
      etapeModeleId: modele.id ?? etape.etapeModeleId,
      roles: modele.roles,
      rolesCloture,
      etapeModele: { roles: modele.roles, rolesCloture },
    };
  }

  return { ...etape, etapeModele: null };
}

/** Propage les rôles / paramètres d'une étape modèle vers tous les dossiers non archivés de la procédure. */
export async function propagerEtapeModeleAuxDossiers(input: {
  etapeModeleId: string;
  procedureId: string;
  titres: string[];
  roles: string;
  rolesCloture: string | null;
  delaiHeures: number | null;
  acompte: AcompteExige;
  acompteLibelle?: string | null;
  jalon: string | null;
  choixEcole: boolean;
  videoDemandee?: boolean;
  videoObligatoire?: boolean;
  videoTitre?: string | null;
  tachesVisiblesATous?: boolean;
  titre?: string;
  tx?: Db;
}) {
  const db: Db = input.tx ?? prisma;
  const res = await db.dossierEtape.updateMany({
    where: {
      dossier: { procedureId: input.procedureId, archiveLe: null },
      OR: [{ etapeModeleId: input.etapeModeleId }, { titre: { in: input.titres } }],
    },
    data: {
      roles: input.roles,
      rolesCloture: input.rolesCloture,
      delaiHeures: input.delaiHeures,
      acompte: input.acompte,
      ...(input.acompteLibelle !== undefined ? { acompteLibelle: input.acompteLibelle } : {}),
      jalon: input.jalon,
      choixEcole: input.choixEcole,
      ...(input.videoDemandee !== undefined ? { videoDemandee: input.videoDemandee, videoObligatoire: input.videoObligatoire ?? false, videoTitre: input.videoTitre ?? null } : {}),
      ...(input.tachesVisiblesATous !== undefined ? { tachesVisiblesATous: input.tachesVisiblesATous } : {}),
      etapeModeleId: input.etapeModeleId,
      ...(input.titre ? { titre: input.titre } : {}),
    },
  });
  // Réassigne les responsables ouverts qui ne correspondent plus aux rôles (hors délégation).
  await realignerResponsablesOuverts(db, {
    procedureId: input.procedureId,
    etapeModeleId: input.etapeModeleId,
    titres: input.titres,
    roles: input.roles,
  });
  return res;
}

async function realignerResponsablesOuverts(
  db: Db,
  filtre: { procedureId: string; etapeModeleId: string; titres: string[]; roles: string },
) {
  const { realignerResponsableEtape } = await import("./engine");
  const ouvertes = await db.dossierEtape.findMany({
    where: {
      statut: "EN_COURS",
      delegation: false,
      dossier: { procedureId: filtre.procedureId, archiveLe: null },
      OR: [{ etapeModeleId: filtre.etapeModeleId }, { titre: { in: filtre.titres } }],
    },
    select: {
      id: true,
      roles: true,
      responsableId: true,
      deleguesIds: true,
      delegation: true,
      dossierId: true,
    },
  });
  for (const etape of ouvertes) {
    await realignerResponsableEtape(db as Parameters<typeof realignerResponsableEtape>[0], {
      ...etape,
      roles: filtre.roles || etape.roles,
    });
  }
}

/** Aligne toutes les étapes des dossiers ouverts sur les modèles de toutes les procédures. */
export async function synchroniserRolesToutesProcedures() {
  const procedures = await prisma.procedure.findMany({
    include: { etapes: { orderBy: { rang: "asc" } } },
  });
  let total = 0;
  for (const procedure of procedures) {
    for (const modele of procedure.etapes) {
      // Ne jamais écraser une clôture dédiée configurée sur le modèle.
      const rolesCloture = modele.rolesCloture ?? modele.roles;
      const res = await propagerEtapeModeleAuxDossiers({
        etapeModeleId: modele.id,
        procedureId: procedure.id,
        titres: [modele.titre],
        roles: modele.roles,
        rolesCloture,
        delaiHeures: modele.delaiHeures,
        acompte: modele.acompte,
        jalon: modele.jalon,
        choixEcole: modele.choixEcole,
      });
      total += res.count;
    }
  }
  return total;
}

/** Corrige les responsables ouverts qui ne correspondent plus au rôle de leur étape. */
export async function synchroniserResponsablesOuverts() {
  const { realignerResponsableEtape } = await import("./engine");
  const ouvertes = await prisma.dossierEtape.findMany({
    where: { statut: "EN_COURS", delegation: false, dossier: { archiveLe: null } },
    select: {
      id: true,
      roles: true,
      responsableId: true,
      deleguesIds: true,
      delegation: true,
      dossierId: true,
      etapeModele: { select: { roles: true } },
    },
  });
  let corriges = 0;
  for (const etape of ouvertes) {
    const roles = etape.etapeModele?.roles || etape.roles;
    const avant = etape.responsableId;
    const apres = await realignerResponsableEtape(prisma, { ...etape, roles });
    if ((apres?.id ?? null) !== avant) corriges += 1;
  }
  return corriges;
}
