import type { TonHeure } from "@/server/rh";

const CLASSE: Record<TonHeure, string> = {
  vert: "inline-flex min-w-14 justify-center rounded-md bg-vert/15 px-1.5 py-0.5 font-bold text-vert",
  ambre: "inline-flex min-w-14 justify-center rounded-md bg-mission/25 px-1.5 py-0.5 font-bold text-[#8a4b08]",
  rouge: "inline-flex min-w-14 justify-center rounded-md bg-cap/15 px-1.5 py-0.5 font-bold text-cap",
  neutre: "text-ink/35",
};

export function HeureTeintee({ valeur, ton, titre }: { valeur: string | null; ton: TonHeure; titre?: string }) {
  return (
    <span className={CLASSE[ton]} title={titre}>
      {valeur || "—"}
    </span>
  );
}

export function LegendePointage({ ouverture, retard, fermeture }: { ouverture: string; retard: string; fermeture: string }) {
  return (
    <p className="mb-3 flex flex-wrap items-center gap-2 text-xs">
      <HeureTeintee valeur={`Avant ${ouverture}`} ton="vert" />
      <HeureTeintee valeur={`Après ${ouverture}`} ton="ambre" />
      <HeureTeintee valeur={`Après ${retard}`} ton="rouge" />
      <span className="text-ink/30">Départ</span>
      <HeureTeintee valeur={`Dès ${fermeture}`} ton="vert" />
      <HeureTeintee valeur={`Avant ${fermeture}`} ton="rouge" />
    </p>
  );
}
