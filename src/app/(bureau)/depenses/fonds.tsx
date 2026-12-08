import { prisma } from "@/lib/db";
import { formatJour } from "@/lib/format";
import { Formulaire } from "@/components/formulaire";
import { Tiroir } from "@/components/tiroir";
import { Badge, Champ } from "@/components/ui";
import { Montant } from "@/components/montant";
import { peutDemanderFonds, peutValiderFonds, type SessionUser } from "@/server/permissions";
import { deciderFonds, demanderFonds } from "@/server/social-actions";
import { Plus } from "lucide-react";

const TON = { EN_ATTENTE: "mission", VALIDEE: "vert", REFUSEE: "cap" } as const;
const LIBELLE = { EN_ATTENTE: "En attente", VALIDEE: "Validée", REFUSEE: "Refusée" } as const;

export async function DemandesFonds({ user }: { user: SessionUser }) {
  const demandes = await prisma.demandeFonds.findMany({
    where: peutValiderFonds(user) || user.role === "ADMINISTRATEUR_SYSTEME" ? {} : { auteurId: user.id },
    orderBy: { creeLe: "desc" },
  });
  const demande = peutDemanderFonds(user);
  const valide = peutValiderFonds(user);

  return (
    <article className="carte grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold">Demandes de fonds</h2>
          <p className="text-sm text-ink/55">Le social media et les moyens généraux demandent un fonds. Une validation crée une dépense à payer, sans écriture. La comptabilité choisit le moyen de paiement pour passer l'écriture.</p>
        </div>
        {demande ? (
          <Tiroir label="Demander un fonds" icone={<Plus size={16} />} titre="Demande de fonds">
            <Formulaire action={demanderFonds} submit="Envoyer à la direction" succes="Demande envoyée" className="grid gap-4">
              <Champ label="Motif"><textarea className="champ min-h-24" name="motif" required placeholder="Réparation, achat de matériel…" /></Champ>
              <Champ label="Montant (F CFA)"><input className="champ" name="montantXof" inputMode="numeric" required placeholder="0" /></Champ>
            </Formulaire>
          </Tiroir>
        ) : null}
      </div>
      {demandes.length === 0 ? <p className="text-sm text-ink/50">Aucune demande de fonds.</p> : (
        <div className="grid gap-3">
          {demandes.map((item) => (
            <div key={item.id} className="grid gap-2 rounded-xl border border-ink/10 px-3 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold"><Montant valeur={item.montantXof} /> · {item.motif}</p>
                  <p className="text-xs text-ink/45">{item.auteurNom} · {formatJour(item.creeLe)}{item.decideParNom ? ` · ${LIBELLE[item.statut as keyof typeof LIBELLE]} par ${item.decideParNom}` : ""}{item.motifDecision ? ` · ${item.motifDecision}` : ""}</p>
                </div>
                <Badge ton={TON[item.statut as keyof typeof TON] ?? "gris"} point>{LIBELLE[item.statut as keyof typeof LIBELLE] ?? item.statut}</Badge>
              </div>
              {valide && item.statut === "EN_ATTENTE" ? (
                <Formulaire action={deciderFonds} submit="Valider" succes="Décision enregistrée" className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={item.id} />
                  <Champ label="Décision">
                    <select className="champ w-auto" name="statut" defaultValue="VALIDEE">
                      <option value="VALIDEE">Validée</option>
                      <option value="REFUSEE">Refusée</option>
                    </select>
                  </Champ>
                  <Champ label="Note"><input className="champ" name="motifDecision" placeholder="Facultatif" /></Champ>
                </Formulaire>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
