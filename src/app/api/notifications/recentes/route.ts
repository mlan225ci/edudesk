import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getUser } from "@/server/session";

export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ lignes: [] }, { status: 401 });
  const lignes = await prisma.notificationInterne.findMany({
    where: { userId: user.id, lue: false },
    orderBy: { creeLe: "desc" },
    take: 5,
    select: { id: true, titre: true, message: true, lien: true },
  });
  return NextResponse.json({ lignes });
}
