import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { peutGererRh, peutVoirRh } from "@/server/permissions";
import { getUser } from "@/server/session";

export const runtime = "nodejs";

const REPERTOIRE = path.join(process.cwd(), "storage", "contrats");
const TAILLE_MAX = 15 * 1024 * 1024;

export async function GET(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const user = await getUser();
  if (!user) return new NextResponse("Non autorisé", { status: 401 });
  const { userId } = await context.params;
  if (user.id !== userId && !peutVoirRh(user)) return new NextResponse("Accès refusé", { status: 403 });

  const poste = await prisma.poste.findUnique({
    where: { userId },
    select: { contratPdfNom: true, contratPdfChemin: true },
  });
  if (!poste?.contratPdfChemin) return new NextResponse("Aucun contrat PDF", { status: 404 });

  try {
    const contenu = await readFile(path.join(REPERTOIRE, path.basename(poste.contratPdfChemin)));
    const nom = (poste.contratPdfNom ?? "contrat.pdf").replace(/["\\]/g, "");
    return new NextResponse(new Uint8Array(contenu), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(contenu.length),
        "Content-Disposition": `inline; filename="${nom.normalize("NFD").replace(/[^\x20-\x7e]/g, "")}"; filename*=UTF-8''${encodeURIComponent(nom)}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("Fichier introuvable sur le serveur", { status: 404 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ userId: string }> }) {
  const user = await getUser();
  if (!user || !peutGererRh(user)) return NextResponse.json({ error: "Accès réservé aux RH." }, { status: 403 });
  const { userId } = await context.params;

  const collaborateur = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!collaborateur) return NextResponse.json({ error: "Collaborateur introuvable." }, { status: 404 });

  const formData = await request.formData();
  const fichier = formData.get("contrat");
  if (!(fichier instanceof File) || fichier.size === 0) {
    return NextResponse.json({ error: "Sélectionnez un fichier PDF." }, { status: 400 });
  }
  if (fichier.size > TAILLE_MAX) {
    return NextResponse.json({ error: "Le PDF dépasse 15 Mo." }, { status: 400 });
  }
  const nomOriginal = fichier.name || "contrat.pdf";
  if (!nomOriginal.toLowerCase().endsWith(".pdf") && fichier.type !== "application/pdf") {
    return NextResponse.json({ error: "Seuls les fichiers PDF sont acceptés." }, { status: 400 });
  }

  await mkdir(REPERTOIRE, { recursive: true });
  const nomStocke = `contrat-${userId}-${Date.now()}.pdf`;
  const buffer = Buffer.from(await fichier.arrayBuffer());
  await writeFile(path.join(REPERTOIRE, nomStocke), buffer);

  await prisma.poste.upsert({
    where: { userId },
    create: { userId, libelle: collaborateur.role, contratPdfNom: nomOriginal, contratPdfChemin: nomStocke },
    update: { contratPdfNom: nomOriginal, contratPdfChemin: nomStocke },
  });

  return NextResponse.json({ ok: true, nom: nomOriginal });
}
