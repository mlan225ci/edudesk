import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { peutProgrammerFormation } from "@/server/permissions";
import { getUser } from "@/server/session";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user || user.role === "PARTENAIRE") return new NextResponse("Non autorise", { status: 401 });
  const { id } = await context.params;
  const support = await prisma.supportFormation.findUnique({
    where: { id },
    include: { session: { include: { participants: true } } },
  });
  if (!support) return new NextResponse("Introuvable", { status: 404 });
  const autorise = peutProgrammerFormation(user) || support.session.participants.some((ligne) => ligne.userId === user.id);
  if (!autorise) return new NextResponse("Non autorise", { status: 403 });
  let contenu: Buffer;
  try {
    contenu = await readFile(path.join(process.cwd(), "storage", "formations", path.basename(support.chemin)));
  } catch {
    return new NextResponse("Fichier absent", { status: 404 });
  }
  const nom = support.nom.replace(/["\\]/g, "");
  return new NextResponse(new Uint8Array(contenu), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${nom}"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
