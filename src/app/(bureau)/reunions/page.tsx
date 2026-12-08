import { redirect } from "next/navigation";
import { Megaphone } from "lucide-react";
import { prisma } from "@/lib/db";
import { EnTete } from "@/components/ui";
import { Reunions } from "@/app/(bureau)/rh/vues";
import { peutGererRh } from "@/server/permissions";
import { requireUser } from "@/server/session";

export const metadata = { title: "Réunions" };

export default async function ReunionsPage() {
  const user = await requireUser();
  if (user.role === "PARTENAIRE") redirect("/dossiers");
  const reunions = await prisma.reunion.findMany({ orderBy: { creeLe: "desc" }, take: 40 });
  return (
    <section className="grid gap-6">
      <EnTete titre="Réunions et activités" icone={Megaphone} description="Les informations inscrites par l'administrateur et le directeur, visibles par toute l'équipe." />
      <Reunions reunions={reunions} peutEcrire={peutGererRh(user)} />
    </section>
  );
}
