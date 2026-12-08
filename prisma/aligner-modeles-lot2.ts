import { prisma } from "../src/lib/db";
import { PROCEDURES } from "./procedures";

const CIBLES = new Set([
  "IRLANDE|Vidéo d'information et signature du contrat",
  "IRLANDE|Réception des pièces",
  "IRLANDE|Admission",
  "IRLANDE|Paiement de l'acompte de scolarité",
  "IRLANDE|Envoi du dossier au Nigéria",
  "IRLANDE|Visa",
  "IRLANDE|Visa accepté ou refusé",
  "IRLANDE|Départ et suivi",
  "CANADA|Vidéo d'information et signature du contrat",
  "CANADA|Test et admission",
  "CANADA|Visite médicale et dépôt du passeport",
  "FRANCE_PUBLIC|Réception des documents",
  "RP|Signature du contrat",
  "RP|Évaluation du profil",
  "RP|Réception des pièces",
  "RP|Coaching TCF et soumission WES",
  "RP|Application",
  "RP|Soumission du bassin",
  "RP|Tirage du bassin",
  "RP|Biométrie",
  "RP|Dépôt de passeport",
  "RP|Départ",
]);

async function main() {
  for (const def of PROCEDURES) {
    const procedure = await prisma.procedure.findUnique({ where: { code: def.code }, select: { id: true } });
    if (!procedure) {
      console.log(`${def.code} : absente`);
      continue;
    }
    for (const etape of def.etapes) {
      const cle = `${def.code}|${etape.titre}`;
      if (!CIBLES.has(cle)) continue;
      const modele = await prisma.etapeModele.findFirst({
        where: { procedureId: procedure.id, titre: etape.titre },
        select: { id: true },
      });
      if (!modele) {
        console.log(`${cle} : modèle introuvable`);
        continue;
      }
      await prisma.$transaction(async (tx) => {
        await tx.etapeModele.update({
          where: { id: modele.id },
          data: {
            roles: etape.roles.join(","),
            rolesCloture: etape.rolesCloture?.join(",") || null,
            acompte: etape.acompte ?? "AUCUN",
          },
        });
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
      });
      console.log(`${cle} : modèle à jour`);
    }
  }
  console.log("Dossiers ouverts laissés tels quels.");
}

main()
  .catch((erreur) => {
    console.error(erreur);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
