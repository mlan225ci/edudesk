import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const LIBELLE = "Point formation en anglais";

async function main() {
  const etapes = await prisma.etapeModele.findMany({
    where: { titre: "Test et admission", procedure: { code: "CANADA" } },
    include: { taches: true },
  });
  for (const etape of etapes) {
    if (etape.taches.some((tache) => tache.libelle === LIBELLE)) {
      console.log("déjà présente", etape.id);
      continue;
    }
    const ordre = etape.taches.reduce((max, tache) => Math.max(max, tache.ordre), 0) + 1;
    await prisma.tacheModele.create({
      data: { etapeModeleId: etape.id, ordre, libelle: LIBELLE, obligatoire: false },
    });
    console.log("tâche ajoutée au modèle", etape.id);
  }
  console.log("Dossiers ouverts laissés tels quels.");
}

main()
  .catch((erreur) => {
    console.error(erreur);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
