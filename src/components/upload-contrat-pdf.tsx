"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FileText, Loader2, Upload } from "lucide-react";
import { useToast } from "@/components/toasts";

export function UploadContratPdf({
  userId,
  contratNom,
  peutEcrire,
}: {
  userId: string;
  contratNom: string | null | undefined;
  peutEcrire: boolean;
}) {
  const [enCours, setEnCours] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const router = useRouter();

  async function televerser(fichier: File) {
    setEnCours(true);
    const data = new FormData();
    data.set("contrat", fichier);
    try {
      const res = await fetch(`/api/rh/contrat/${userId}`, { method: "POST", body: data });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        toast(json?.error ?? "Téléversement impossible.", "erreur");
      } else {
        toast("Contrat PDF enregistré");
        router.refresh();
      }
    } catch {
      toast("Erreur réseau lors du téléversement.", "erreur");
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {contratNom ? (
        <a
          href={`/api/rh/contrat/${userId}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-lg bg-desk/10 px-2.5 py-1 font-medium text-desk hover:bg-desk/15"
        >
          <FileText size={13} /> {contratNom}
        </a>
      ) : (
        <span className="text-ink/45">Aucun contrat PDF</span>
      )}
      {peutEcrire ? (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              if (f) void televerser(f);
              e.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            disabled={enCours}
            onClick={() => inputRef.current?.click()}
            className="bouton-fantome h-7 px-2 text-xs"
          >
            {enCours ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            {contratNom ? "Remplacer PDF" : "Ajouter contrat PDF"}
          </button>
        </>
      ) : null}
    </div>
  );
}
