ALTER TABLE "Procedure" ADD COLUMN IF NOT EXISTS "pilotageIds" TEXT;
ALTER TABLE "EtapeModele" ADD COLUMN IF NOT EXISTS "videoTitre" TEXT;
ALTER TABLE "DossierEtape" ADD COLUMN IF NOT EXISTS "videoTitre" TEXT;
ALTER TABLE "Dossier" ADD COLUMN IF NOT EXISTS "commentaire" TEXT;
ALTER TABLE "LienEcheance" ALTER COLUMN "url" TYPE TEXT;
DROP INDEX IF EXISTS "LienEcheance_dossierId_code_key";
CREATE INDEX IF NOT EXISTS "LienEcheance_dossierId_code_idx" ON "LienEcheance" ("dossierId", code);
