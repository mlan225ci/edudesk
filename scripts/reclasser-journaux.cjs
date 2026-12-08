const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function texte(valeur) {
  return String(valeur ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function canal(mode, precision) {
  if (mode === "WAVE") return "wave";
  if (mode === "ORANGE_MONEY") return "orange";
  if (mode === "VIREMENT") return "banque";
  if (mode === "ESPECES") return "caisse";
  const lu = texte(precision);
  if (lu.includes("wave")) return "wave";
  if (lu.includes("orange")) return "orange";
  return "mobile";
}

function journalEncaissement(canalReglement) {
  if (canalReglement === "wave") return "MNE WAVE";
  if (canalReglement === "orange") return "MNE ORANGE";
  if (canalReglement === "banque") return "BQ";
  return "CAI";
}

function journalDepense(categorie, canalReglement) {
  if (categorie === "SALAIRES" || categorie === "IMPOTS" || categorie === "CHARGES_SOCIALES") return "OD";
  const journal = journalEncaissement(canalReglement);
  return journal === "CAI" ? "ACH" : journal;
}

async function main() {
  const depenses = await prisma.depense.findMany({
    select: { id: true, categorie: true, mode: true, libelle: true, reference: true, fournisseur: true },
  });
  for (const depense of depenses) {
    const regle = canal(depense.mode, `${depense.libelle} ${depense.reference ?? ""} ${depense.fournisseur ?? ""}`);
    await prisma.ecriture.updateMany({ where: { depenseId: depense.id }, data: { journal: journalDepense(depense.categorie, regle) } });
    if (regle === "wave") await prisma.ecriture.updateMany({ where: { depenseId: depense.id, compte: "558" }, data: { compte: "5581" } });
    if (regle === "orange") await prisma.ecriture.updateMany({ where: { depenseId: depense.id, compte: "558" }, data: { compte: "5582" } });
  }

  const paiements = await prisma.paiement.findMany({ select: { id: true, mode: true, precision: true } });
  for (const paiement of paiements) {
    const regle = canal(paiement.mode, paiement.precision);
    const journal = journalEncaissement(regle);
    if (journal !== "CAI") {
      await prisma.ecriture.updateMany({ where: { paiementId: paiement.id, journal: "CAI" }, data: { journal } });
    }
    if (regle === "wave") await prisma.ecriture.updateMany({ where: { paiementId: paiement.id, compte: "558" }, data: { compte: "5581" } });
    if (regle === "orange") await prisma.ecriture.updateMany({ where: { paiementId: paiement.id, compte: "558" }, data: { compte: "5582" } });
  }

  console.log(`Journaux revus : ${depenses.length} dépenses, ${paiements.length} paiements.`);
}

main()
  .catch((erreur) => {
    console.error(erreur);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
