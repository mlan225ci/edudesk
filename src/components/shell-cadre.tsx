"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function ShellCadre({
  aside,
  barre,
  lecture,
  children,
}: {
  aside: ReactNode;
  barre: ReactNode;
  lecture: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const messagerie = pathname.startsWith("/messages");
  const parametres = pathname.startsWith("/parametres");

  return (
    <div className={`flex bg-paper text-ink ${messagerie ? "h-dvh max-h-dvh overflow-hidden" : "min-h-screen"}`}>
      <aside className={`scroll-menu no-print hidden w-[248px] shrink-0 flex-col overflow-y-auto bg-ink md:flex ${messagerie ? "h-full" : "sticky top-0 h-screen"}`}>
        {aside}
      </aside>
      <div className={`flex min-w-0 flex-1 flex-col ${messagerie ? "h-full min-h-0 overflow-hidden" : ""}`}>
        {barre}
        <main
          className={
            messagerie
              ? "mx-auto grid min-h-0 w-full max-w-[1440px] flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden px-3 py-3 md:px-5"
              : "mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-8 md:py-8"
          }
        >
          {lecture && !messagerie ? (
            <p className="mb-5 rounded-2xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink/70">
              {parametres
                ? "Les montants restent masqués. Les paramètres peuvent être enregistrés."
                : "Consultation seule. Les montants et les indicateurs sont masqués, et aucune modification ni suppression n'est enregistrée."}
            </p>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
