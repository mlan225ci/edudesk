import { prisma } from "../src/lib/db";
import { PROCEDURES } from "./procedures";

const ROLES = new Set([
  "IRLANDE|Vidéo d'information et signature du contrat",
  "IRLANDE|Admission",
  "IRLANDE|Paiement de l'acompte de scolarité",
  "IRLANDE|Envoi du dossier au Nigéria",
  "IRLANDE|Visa accepté ou refusé",
  "IRLANDE|Départ et suivi",
  "CANADA|Vidéo d'information et signature du contrat",
  "CANADA|Réception des pièces",
  "CANADA|Analyse et proposition école et formation",
  "CANADA|Test et admission",
  "CANADA|Paiement de l'acompte de scolarité",
  "CANADA|Réception des documents du garant",
  "CANADA|Procédure CAQ ou LAP",
  "CANADA|Dossier visa",
  "CANADA|Rendez-vous biométrie",
  "CANADA|Visite médicale et dépôt du passeport",
  "CANADA|Retrait du visa",
  "CANADA|Départ et suivi",
  "FRANCE_PUBLIC|Réception des documents",
  "FRANCE_PUBLIC|Paiement des frais Campus France",
  "FRANCE_PRIVE|Conseil et orientation",
  "FRANCE_PRIVE|Vidéo d'information et signature du contrat",
  "FRANCE_PRIVE|Réception des pièces",
  "FRANCE_PRIVE|Analyse et proposition",
  "FRANCE_PRIVE|Montage du dossier école et coaching",
  "FRANCE_PRIVE|Admission et paiement de l'acompte",
  "FRANCE_PRIVE|Montage du dossier Campus France",
  "FRANCE_PRIVE|Entretien Campus France",
  "FRANCE_PRIVE|Dossier visa",
  "FRANCE_PRIVE|Suivi et décision de visa",
  "FRANCE_PRIVE|Départ et suivi",
  "RP|Évaluation du profil",
  "RP|Signature du contrat",
  "RP|Coaching TCF et soumission WES",
  "RP|Application",
  "RP|Soumission du bassin",
  "RP|Tirage du bassin",
  "RP|Soumission de la demande de visa",
  "RP|Biométrie",
  "RP|Dépôt de passeport",
]);

const CONTENU = new Set([
  "FRANCE_PUBLIC|Paiement des frais Campus France",
  "FRANCE_PRIVE|Montage du dossier école et coaching",
  "FRANCE_PRIVE|Admission et paiement de l'acompte",
  "FRANCE_PRIVE|Entretien Campus France",
  "FRANCE_PRIVE|Suivi et décision de visa",
  "RP|Évaluation du profil",
  "RP|Coaching TCF et soumission WES",
  "RP|Soumission du bassin",
  "RP|Tirage du bassin",
  "RP|Biométrie",
]);

const ORDRE = new Set(["FRANCE_PUBLIC", "RP"]);

async function empreinte() {
  const lignes = await prisma.dossierEtape.findMany({
    select: { id: true, rang: true, titre: true, roles: true, rolesCloture: true, statut: true },
    orderBy: { id: "asc" },
  });
  return lignes.map((ligne) => `${ligne.id}|${ligne.rang}|${ligne.titre}|${ligne.roles}|${ligne.rolesCloture ?? ""}|${ligne.statut}`).join("\n");
}

async function main() {
  const avant = await empreinte();

  for (const def of PROCEDURES) {
    if (!ORDRE.has(def.code) && !def.etapes.some((etape) => ROLES.has(`${def.code}|${etape.titre}`) || CONTENU.has(`${def.code}|${etape.titre}`))) continue;
    const procedure = await prisma.procedure.findUnique({ where: { code: def.code }, select: { id: true } });
    if (!procedure) throw new Error(`${def.code} : procédure absente`);
    if (def.code === "FRANCE_PUBLIC") {
      const coaching = await prisma.etapeModele.findFirst({ where: { procedureId: procedure.id, titre: "Coaching" }, select: { id: true } });
      const montage = await prisma.etapeModele.findFirst({
        where: { procedureId: procedure.id, titre: "Montage du dossier + coaching" },
        select: { id: true },
      });
      if (coaching && montage) throw new Error("FRANCE_PUBLIC : Coaching et Montage existent tous les deux");
      if (coaching) {
        await prisma.etapeModele.update({ where: { id: coaching.id }, data: { titre: "Montage du dossier + coaching" } });
        console.log("FRANCE_PUBLIC : Coaching renommée");
      }
    }
    for (const etape of def.etapes) {
      const cle = `${def.code}|${etape.titre}`;
      if (!ROLES.has(cle) && !CONTENU.has(cle)) continue;
      const modele = await prisma.etapeModele.findFirst({ where: { procedureId: procedure.id, titre: etape.titre }, select: { id: true } });
      if (!modele) throw new Error(`${cle} : modèle introuvable`);
      await prisma.$transaction(async (tx) => {
        if (ROLES.has(cle)) {
          await tx.etapeModele.update({
            where: { id: modele.id },
            data: {
              roles: etape.roles.join(","),
              rolesCloture: etape.rolesCloture?.join(",") || null,
              acompte: etape.acompte ?? "AUCUN",
            },
          });
        }
        if (CONTENU.has(cle)) {
          await tx.tacheModele.deleteMany({ where: { etapeModeleId: modele.id } });
          if (etape.taches.length > 0) {
            await tx.tacheModele.createMany({
              data: etape.taches.map((tache, index) => ({
                etapeModeleId: modele.id,
                ordre: index + 1,
                libelle: tache.libelle,
                obligatoire: tache.obligatoire,
              })),
            });
          }
          await tx.pieceModele.deleteMany({ where: { etapeModeleId: modele.id } });
          if ((etape.pieces ?? []).length > 0) {
            await tx.pieceModele.createMany({
              data: (etape.pieces ?? []).map((piece, index) => ({
                etapeModeleId: modele.id,
                ordre: index + 1,
                libelle: piece.libelle,
                obligatoire: piece.obligatoire,
              })),
            });
          }
        }
      });
      console.log(`${cle} : modèle à jour`);
    }

    if (!ORDRE.has(def.code)) continue;
    const modeles = await prisma.etapeModele.findMany({ where: { procedureId: procedure.id }, select: { id: true, titre: true } });
    if (modeles.length !== def.etapes.length) throw new Error(`${def.code} : ${modeles.length} étapes en base, ${def.etapes.length} attendues`);
    const parTitre = new Map(modeles.map((item) => [item.titre, item.id]));
    for (const etape of def.etapes) {
      if (!parTitre.has(etape.titre)) throw new Error(`${def.code} : « ${etape.titre} » absente du modèle`);
    }
    await prisma.$transaction(async (tx) => {
      for (const [index, etape] of def.etapes.entries()) {
        await tx.etapeModele.update({ where: { id: parTitre.get(etape.titre)! }, data: { rang: 1000 + index } });
      }
      for (const [index, etape] of def.etapes.entries()) {
        await tx.etapeModele.update({ where: { id: parTitre.get(etape.titre)! }, data: { rang: index + 1 } });
      }
    });
    const ordre = await prisma.etapeModele.findMany({
      where: { procedureId: procedure.id },
      orderBy: { rang: "asc" },
      select: { rang: true, titre: true, roles: true, rolesCloture: true },
    });
    console.log(`${def.code} : ordre`);
    for (const etape of ordre) console.log(`  ${etape.rang}. ${etape.titre} [${etape.roles}] cloture=${etape.rolesCloture ?? "-"}`);
  }

  const apres = await empreinte();
  if (avant !== apres) throw new Error("Des étapes de dossiers ont changé.");
  console.log("Dossiers ouverts laissés tels quels.");
}

main()
  .catch((erreur) => {
    console.error(erreur);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
