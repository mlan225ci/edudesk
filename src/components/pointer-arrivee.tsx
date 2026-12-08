"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import { useReveil } from "@/components/formulaire";
import { useToast } from "@/components/toasts";
import { pointerMaJournee } from "@/server/rh-actions";

const OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 };

function messagePosition(erreur: GeolocationPositionError) {
  if (erreur.code === erreur.PERMISSION_DENIED) {
    return "Le navigateur a bloqué la localisation. Cliquez l'icône à gauche de l'adresse, puis Autoriser.";
  }
  if (erreur.code === erreur.TIMEOUT) return "La position met trop de temps. Réessayez en autorisant la localisation précise.";
  return "La position n'a pas été trouvée. Réessayez près d'une fenêtre.";
}

function lirePosition(): Promise<{ latitude: string; longitude: string; precision: string } | { error: string }> {
  if (!navigator.geolocation) return Promise.resolve({ error: "Ce navigateur ne fournit pas la position." });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: String(position.coords.latitude),
          longitude: String(position.coords.longitude),
          precision: String(position.coords.accuracy),
        }),
      (erreur) => resolve({ error: messagePosition(erreur) }),
      OPTIONS,
    );
  });
}

export function PointerArrivee() {
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const toast = useToast();
  const reveiller = useReveil();
  const router = useRouter();

  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(() => {}, () => {}, OPTIONS);
  }, []);

  async function pointer() {
    setErreur(null);
    setEnCours(true);
    const lieu = await lirePosition();
    if ("error" in lieu) {
      setEnCours(false);
      setErreur(lieu.error);
      return;
    }
    const data = new FormData();
    data.set("geste", "arrivee");
    data.set("latitude", lieu.latitude);
    data.set("longitude", lieu.longitude);
    data.set("precision", lieu.precision);
    const resultat = await pointerMaJournee(null, data);
    setEnCours(false);
    if (resultat?.error) {
      setErreur(resultat.error);
      return;
    }
    toast("Arrivée enregistrée");
    reveiller();
    router.refresh();
  }

  return (
    <div className="grid gap-2">
      <button type="button" className="bouton" onClick={pointer} disabled={enCours}>
        {enCours ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
        {enCours ? "Localisation…" : "Pointer mon arrivée"}
      </button>
      <p className="max-w-56 text-xs text-ink/45">Uniquement à proximité du siège.</p>
      {erreur ? <p className="max-w-64 text-sm font-semibold text-cap">{erreur}</p> : null}
    </div>
  );
}

export function CorrigerHeures({
  arrivee,
  depart,
  motif,
  fermeture,
}: {
  arrivee: string;
  depart: string;
  motif: string;
  fermeture: string;
}) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const toast = useToast();
  const reveiller = useReveil();
  const router = useRouter();

  async function envoyer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErreur(null);
    const form = new FormData(event.currentTarget);
    const nouvelle = String(form.get("arrivee") ?? "").slice(0, 5);
    if (nouvelle && nouvelle !== arrivee) {
      setEnCours(true);
      const lieu = await lirePosition();
      if ("error" in lieu) {
        setEnCours(false);
        setErreur(lieu.error);
        return;
      }
      form.set("latitude", lieu.latitude);
      form.set("longitude", lieu.longitude);
      form.set("precision", lieu.precision);
    }
    setEnCours(true);
    const resultat = await pointerMaJournee(null, form);
    setEnCours(false);
    if (resultat?.error) {
      setErreur(resultat.error);
      return;
    }
    toast("Heures corrigées");
    reveiller();
    router.refresh();
  }

  return (
    <form onSubmit={envoyer} className="grid gap-3 border-t border-ink/10 pt-4 sm:grid-cols-2">
      <input type="hidden" name="geste" value="corriger" />
      <label className="grid gap-1.5 text-sm font-medium text-ink/80">
        Arrivée
        <input className="champ" type="time" name="arrivee" defaultValue={arrivee} />
      </label>
      <label className="grid gap-1.5 text-sm font-medium text-ink/80">
        Départ
        <input className="champ" type="time" name="depart" defaultValue={depart} />
      </label>
      <label className="grid gap-1.5 text-sm font-medium text-ink/80 sm:col-span-2">
        Motif si le départ est avant {fermeture}
        <input className="champ" name="motif" defaultValue={motif} placeholder="Obligatoire pour un départ anticipé" />
      </label>
      {erreur ? <p className="text-sm font-semibold text-cap sm:col-span-2">{erreur}</p> : null}
      <button className="bouton sm:col-span-2 sm:w-fit" disabled={enCours}>
        {enCours ? <Loader2 size={16} className="animate-spin" /> : null}
        {enCours ? "Enregistrement…" : "Corriger mes heures"}
      </button>
    </form>
  );
}
