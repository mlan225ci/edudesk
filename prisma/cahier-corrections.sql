DO $$ BEGIN
  ALTER TYPE "AcompteExige" ADD VALUE 'AUTRE';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "EtapeModele" ADD COLUMN IF NOT EXISTS "acompteLibelle" TEXT;
ALTER TABLE "EtapeModele" ADD COLUMN IF NOT EXISTS "videoDemandee" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EtapeModele" ADD COLUMN IF NOT EXISTS "videoObligatoire" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EtapeModele" ADD COLUMN IF NOT EXISTS "tachesVisiblesATous" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "acompteLibelle" TEXT;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "videoDemandee" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "videoObligatoire" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "tachesVisiblesATous" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "videoType" TEXT;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "videoTypeLibelle" TEXT;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "clotureIds" TEXT;

ALTER TABLE "TacheDossier" ADD COLUMN IF NOT EXISTS "assigneIds" TEXT;
ALTER TABLE "LienEcheance" ADD COLUMN IF NOT EXISTS "libelle" TEXT;
ALTER TABLE "Logement" ADD COLUMN IF NOT EXISTS "siteWeb" TEXT;

ALTER TABLE "LienEcheance" DROP CONSTRAINT IF EXISTS "LienEcheance_dossierId_code_key";

UPDATE "EtapeModele" e
SET acompte = 'BASSIN',
    roles = CASE WHEN e.roles LIKE '%RESPONSABLE_COMMERCIALE%' THEN e.roles ELSE e.roles || ',RESPONSABLE_COMMERCIALE' END,
    "rolesCloture" = CASE
      WHEN COALESCE(e."rolesCloture", e.roles) LIKE '%RESPONSABLE_COMMERCIALE%' THEN COALESCE(e."rolesCloture", e.roles)
      ELSE COALESCE(e."rolesCloture", e.roles) || ',RESPONSABLE_COMMERCIALE'
    END
FROM "Procedure" p
WHERE e."procedureId" = p.id AND p.code = 'RP' AND e.titre = 'Tirage du bassin' AND e.acompte = 'AUCUN';

UPDATE "DossierEtape" d
SET acompte = 'BASSIN',
    roles = CASE WHEN d.roles LIKE '%RESPONSABLE_COMMERCIALE%' THEN d.roles ELSE d.roles || ',RESPONSABLE_COMMERCIALE' END
FROM "Dossier" dos, "Procedure" p
WHERE d."dossierId" = dos.id AND dos."procedureId" = p.id AND p.code = 'RP' AND d.titre = 'Tirage du bassin' AND d.acompte = 'AUCUN' AND dos."archiveLe" IS NULL;
