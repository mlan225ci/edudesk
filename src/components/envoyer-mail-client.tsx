"use client";

import { useMemo, useState } from "react";
import { Mail, Search, X } from "lucide-react";
import { Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Champ } from "@/components/ui";
import { nomComplet } from "@/lib/format";
import { envoyerCourrier, textesCourrier } from "@/server/communication-actions";

type ClientChoix = { id: string; prenom: string; nom: string; email: string | null };
type Modele = { code: string; libelle: string; sujet: string; corps: string };
type Contexte = { id: string; libelle: string; modeles: Modele[] };

function Bascule({
  label,
  valeur,
  onChange,
  options,
}: {
  label: string;
  valeur: string;
  onChange: (valeur: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <fieldset className="etiquette">
      <legend className="mb-1.5">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="cursor-pointer rounded-xl border border-ink/10 bg-white px-2 py-2.5 text-center text-xs font-semibold text-ink/70 transition hover:border-desk/30 has-checked:border-desk has-checked:bg-desk/[0.06] has-checked:text-desk"
          >
            <input type="radio" className="sr-only" checked={valeur === option.value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function EnvoyerMailClient({ clients, modeles }: { clients: ClientChoix[]; modeles: Modele[] }) {
  const [destinataire, setDestinataire] = useState<"client" | "adresse">("client");
  const [clientIds, setClientIds] = useState<string[]>([]);
  const [rechercheClient, setRechercheClient] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<"modele" | "libre">("modele");
  const [code, setCode] = useState("");
  const [dossierId, setDossierId] = useState("");
  const [contextes, setContextes] = useState<Contexte[] | null>(null);
  const [chargement, setChargement] = useState(false);

  const clientParId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const selectionnes = useMemo(
    () => clientIds.map((id) => clientParId.get(id)).filter((c): c is ClientChoix => Boolean(c)),
    [clientIds, clientParId],
  );
  const clientsFiltres = useMemo(() => {
    const q = rechercheClient.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((item) => {
      const texte = `${nomComplet(item)} ${item.email ?? ""}`.toLowerCase();
      return texte.includes(q);
    });
  }, [clients, rechercheClient]);

  const unSeulClient = destinataire === "client" && clientIds.length === 1;
  const contexte = unSeulClient ? contextes?.find((item) => item.id === dossierId) ?? contextes?.[0] : undefined;
  const catalogue = unSeulClient && contexte ? contexte.modeles : modeles;
  const choisi = catalogue.find((item) => item.code === code);

  function reinitialiser() {
    setDestinataire("client");
    setClientIds([]);
    setRechercheClient("");
    setEmail("");
    setMessage("modele");
    setCode("");
    setDossierId("");
    setContextes(null);
  }

  async function chargerContexteUnique(id: string) {
    setContextes(null);
    setDossierId("");
    setChargement(true);
    try {
      const courrier = await textesCourrier(id);
      if (!courrier) return;
      setContextes(courrier.contextes);
      setDossierId(courrier.contextes[0]?.id ?? "");
    } finally {
      setChargement(false);
    }
  }

  function basculerClient(id: string) {
    const suivant = clientIds.includes(id) ? clientIds.filter((item) => item !== id) : [...clientIds, id];
    setClientIds(suivant);
    if (suivant.length === 1) {
      void chargerContexteUnique(suivant[0]);
    } else {
      setContextes(null);
      setDossierId("");
    }
  }

  const nbDestinataires =
    destinataire === "client"
      ? clientIds.length
      : email
          .split(/[,;\n\s]+/)
          .map((s) => s.trim())
          .filter(Boolean).length;

  const labelEnvoi = nbDestinataires > 1 ? `Envoyer à ${nbDestinataires} destinataires` : "Envoyer l'e-mail";
  const pret = message === "libre" || Boolean(choisi);

  return (
    <Tiroir
      label="Envoyer un e-mail"
      icone={<Mail size={15} />}
      titre="E-mail de notification"
      description="Un ou plusieurs clients, ou des adresses e-mail. Un message préparé ou un texte libre."
      variante="second"
      largeur="lg"
    >
      <Formulaire
        action={envoyerCourrier}
        submit={labelEnvoi}
        succes={nbDestinataires > 1 ? `${nbDestinataires} e-mails envoyés` : "E-mail envoyé"}
        icone={<Mail size={15} />}
        autoriser
        onSucces={reinitialiser}
        className="grid gap-4"
      >
        <Bascule
          label="Destinataires"
          valeur={destinataire}
          onChange={(valeur) => {
            setDestinataire(valeur as "client" | "adresse");
            setCode("");
          }}
          options={[
            { value: "client", label: "Des clients" },
            { value: "adresse", label: "Des adresses e-mail" },
          ]}
        />

        {destinataire === "client" ? (
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="etiquette">
                Clients ({selectionnes.length} sélectionné{selectionnes.length > 1 ? "s" : ""})
              </span>
              {selectionnes.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setClientIds([]);
                    setContextes(null);
                    setDossierId("");
                  }}
                  className="text-xs font-medium text-desk hover:underline"
                >
                  Tout effacer
                </button>
              ) : null}
            </div>

            {selectionnes.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 rounded-xl bg-paper p-2">
                {selectionnes.map((item) => (
                  <span
                    key={item.id}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-ink shadow-xs ring-1 ring-ink/10"
                  >
                    {nomComplet(item)}
                    <button
                      type="button"
                      onClick={() => basculerClient(item.id)}
                      className="rounded-full p-0.5 text-ink/45 hover:bg-ink/10 hover:text-ink"
                      aria-label={`Retirer ${nomComplet(item)}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink/35" />
              <input
                type="search"
                className="champ pl-9"
                value={rechercheClient}
                onChange={(event) => setRechercheClient(event.target.value)}
                placeholder="Rechercher un client par nom ou e-mail…"
              />
            </div>

            <div className="max-h-52 divide-y divide-ink/[0.05] overflow-y-auto rounded-xl border border-ink/10 bg-white">
              {clientsFiltres.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-ink/50">Aucun client ne correspond à cette recherche.</p>
              ) : (
                clientsFiltres.map((item) => {
                  const coche = clientIds.includes(item.id);
                  const aMail = Boolean(item.email?.trim());
                  return (
                    <label
                      key={item.id}
                      className={`flex items-center gap-2.5 px-3 py-2 text-sm transition ${
                        aMail ? "cursor-pointer hover:bg-paper" : "cursor-not-allowed opacity-50"
                      } ${coche ? "bg-desk/[0.05]" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={coche}
                        disabled={!aMail}
                        onChange={() => basculerClient(item.id)}
                        className="h-4 w-4 rounded border-ink/25 accent-desk"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium text-ink">{nomComplet(item)}</span>
                        <span className="ml-1.5 text-xs text-ink/50">{aMail ? item.email : "sans e-mail"}</span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            {selectionnes.length > 1 ? (
              <p className="text-xs text-ink/55">
                Envoi individuel à {selectionnes.length} clients (chaque destinataire reçoit son propre e-mail, max 50).
              </p>
            ) : null}
          </div>
        ) : (
          <Champ label="Adresses e-mail" aide="Une adresse, ou plusieurs séparées par une virgule ou un retour à la ligne.">
            <textarea
              className="champ min-h-20"
              name="email"
              required
              rows={2}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nom@exemple.com, autre@exemple.com"
              autoComplete="off"
            />
          </Champ>
        )}

        {chargement ? <p className="text-sm text-ink/55">Préparation des messages…</p> : null}

        <Bascule
          label="Message"
          valeur={message}
          onChange={(valeur) => setMessage(valeur as "modele" | "libre")}
          options={[
            { value: "modele", label: "Message prédéfini" },
            { value: "libre", label: "Écrit à partir de zéro" },
          ]}
        />

        {message === "modele" ? (
          <>
            {unSeulClient && contextes && contextes.length > 1 ? (
              <Champ label="Dossier" aide="Le message reprend la référence, la destination et l'étape de ce dossier.">
                <select
                  className="champ"
                  value={contexte?.id ?? ""}
                  onChange={(event) => {
                    setDossierId(event.target.value);
                    const suivant = contextes.find((item) => item.id === event.target.value);
                    if (code && !suivant?.modeles.some((item) => item.code === code)) setCode("");
                  }}
                >
                  {contextes.map((item) => (
                    <option key={item.id || "aucun"} value={item.id}>{item.libelle}</option>
                  ))}
                </select>
              </Champ>
            ) : null}
            <Champ
              label="Message prédéfini"
              aide={
                unSeulClient
                  ? "Le modèle remplit l'objet et le message ci-dessous."
                  : "Avec plusieurs destinataires ou des adresses libres, les informations de dossier restent génériques."
              }
            >
              <select className="champ" value={code} onChange={(event) => setCode(event.target.value)} required={pret || message === "modele"}>
                <option value="">Choisir un message</option>
                {catalogue.map((item) => (
                  <option key={item.code} value={item.code}>{item.libelle}</option>
                ))}
              </select>
            </Champ>
            {choisi ? (
              <>
                <Champ label="Objet" aide="Vous pouvez adapter l'objet pour cet envoi. Le modèle lui-même ne change pas.">
                  <input key={`${contexte?.id ?? ""}:${code}:sujet`} className="champ" name="sujet" required maxLength={200} defaultValue={choisi.sujet} />
                </Champ>
                <Champ label="Message" aide="Modifiez librement le texte pour cet envoi uniquement.">
                  <textarea key={`${contexte?.id ?? ""}:${code}:corps`} className="champ min-h-64" name="corps" required maxLength={8000} rows={12} defaultValue={choisi.corps} />
                </Champ>
              </>
            ) : null}
            <input type="hidden" name="modele" value={code} />
          </>
        ) : (
          <>
            <Champ label="Objet">
              <input className="champ" name="sujet" required maxLength={200} placeholder="Objet de l'e-mail" />
            </Champ>
            <Champ label="Message">
              <textarea className="champ min-h-48" name="corps" required maxLength={8000} rows={10} placeholder="Bonjour," />
            </Champ>
            <input type="hidden" name="modele" value="" />
          </>
        )}

        {destinataire === "client" ? (
          <>
            {clientIds.map((id) => (
              <input key={id} type="hidden" name="clientIds" value={id} />
            ))}
            {unSeulClient ? <input type="hidden" name="dossierId" value={contexte?.id ?? ""} /> : null}
          </>
        ) : null}
      </Formulaire>
    </Tiroir>
  );
}
