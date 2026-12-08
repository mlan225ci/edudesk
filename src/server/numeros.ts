import { prisma } from "@/lib/db";

export async function assurerNumerosClients() {
  const sans = await prisma.client.findMany({
    where: { numero: null },
    orderBy: [{ creeLe: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (sans.length === 0) return;
  const max = await prisma.client.aggregate({ _max: { numero: true } });
  let numero = max._max.numero ?? 0;
  for (const client of sans) {
    numero += 1;
    await prisma.client.update({ where: { id: client.id }, data: { numero } });
  }
}

export async function avecNumeroClient<T>(creer: (numero: number) => Promise<T>): Promise<T> {
  for (let essai = 0; essai < 5; essai++) {
    const max = await prisma.client.aggregate({ _max: { numero: true } });
    const numero = (max._max.numero ?? 0) + 1;
    try {
      return await creer(numero);
    } catch (erreur) {
      const code = (erreur as { code?: string; meta?: { target?: string[] } }).code;
      const cible = (erreur as { meta?: { target?: string[] } }).meta?.target;
      if (code === "P2002" && cible?.includes("numero")) continue;
      throw erreur;
    }
  }
  throw new Error("Le numéro de client n'a pas pu être attribué.");
}
