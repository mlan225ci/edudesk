"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { SectionNavigation } from "@/server/permissions";
import { Icone } from "@/components/icones";

function estActif(pathname: string, recherche: URLSearchParams, href: string) {
  const url = new URL(href, "http://edudesk.local");
  if (url.hash) return false;
  const archives = recherche.get("archives") === "1";
  const lienArchives = url.searchParams.get("archives") === "1";
  const pageArchives = pathname === "/clients" && archives;
  if (lienArchives) return pageArchives;
  if (url.pathname === "/clients" && pageArchives) return false;
  if (url.pathname !== pathname && !pathname.startsWith(`${url.pathname}/`)) return false;
  const cles = [...url.searchParams.keys()];
  if (cles.length === 0 && url.pathname === "/facturation" && (recherche.get("vue") === "factures" || pathname.startsWith("/facturation/factures"))) return false;
  if (cles.length === 0 && url.pathname === "/depenses" && recherche.get("vue") === "fonds") return false;
  if (cles.length === 0 && url.pathname === "/social" && recherche.get("vue") === "tiktok") return false;
  if (cles.length === 0) return true;
  return cles.every((cle) => recherche.get(cle) === url.searchParams.get(cle));
}

export function Navigation({ sections, auClic }: { sections: SectionNavigation[]; auClic?: () => void }) {
  return (
    <Suspense fallback={<Menu sections={sections} auClic={auClic} recherche={new URLSearchParams()} />}>
      <MenuActif sections={sections} auClic={auClic} />
    </Suspense>
  );
}

function MenuActif({ sections, auClic }: { sections: SectionNavigation[]; auClic?: () => void }) {
  const pathname = usePathname();
  const recherche = useSearchParams();
  return <Menu sections={sections} auClic={auClic} pathname={pathname} recherche={recherche} />;
}

function Menu({
  sections,
  auClic,
  pathname,
  recherche,
}: {
  sections: SectionNavigation[];
  auClic?: () => void;
  pathname?: string;
  recherche: URLSearchParams;
}) {
  const chemin = pathname ?? "";
  function rendu(lien: { href: string; label: string; icone: string; enfants?: { href: string; label: string; icone: string }[] }, sous = false) {
    const actif = estActif(chemin, recherche, lien.href);
    const enfantActif = lien.enfants?.some((enfant) => estActif(chemin, recherche, enfant.href)) ?? false;
    const ouvert = actif || enfantActif;
    return (
      <div key={lien.href + lien.label}>
        <Link
          href={lien.href}
          onClick={auClic}
          className={`group relative flex items-center gap-3 rounded-xl py-2 text-[13.5px] font-medium transition duration-150 ${
            sous ? "pr-3 pl-8" : "px-3"
          } ${actif ? "bg-white/[0.09] text-white" : "text-white/65 hover:bg-white/[0.05] hover:text-white"}`}
        >
          {actif ? <span className="absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-edu" /> : null}
          {sous ? <span className="h-1.5 w-1.5 rounded-full bg-white/35" /> : <Icone nom={lien.icone} size={18} className={actif ? "text-edu" : "text-white/45 transition group-hover:text-white/80"} />}
          {lien.label}
        </Link>
        {ouvert && lien.enfants?.length ? <div className="grid gap-0.5">{lien.enfants.map((enfant) => rendu(enfant, true))}</div> : null}
      </div>
    );
  }
  return (
    <nav className="grid gap-4">
      {sections.map((section) => (
        <div key={section.titre || "menu"} className="grid gap-0.5">
          {section.titre ? (
            <p className="mb-1.5 px-3 text-[10.5px] font-bold tracking-[0.14em] text-white/40 uppercase">{section.titre}</p>
          ) : null}
          {section.liens.map((lien) => rendu(lien))}
        </div>
      ))}
    </nav>
  );
}
