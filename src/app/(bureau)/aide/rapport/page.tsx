import Link from "next/link";
import { FileText } from "lucide-react";
import { labelRoles, labelTypePaiement, typePourAcompte } from "@/lib/labels";
import { requireUser } from "@/server/session";
import { EnTete } from "@/components/ui";
import { PROCEDURES, type ProcedureDef } from "../../../../../prisma/procedures";
import { ImprimerRapport } from "./imprimer";

export const metadata = { title: "Rapport des corrections" };

const CODES = ["IRLANDE", "CANADA", "FRANCE_PUBLIC", "FRANCE_PRIVE", "RP"] as const;

const TEXTES: Record<(typeof CODES)[number], { titre: string; points: string[] }> = {
  IRLANDE: {
    titre: "Études Irlande",
    points: [
      "Le contrat est porté par le commercial et la responsable commerciale. L'acompte d'ouverture reste exigé avant la suite.",
      "La candidature est au responsable production. L'admission est à l'informaticien 2.",
      "La signature du client avant l'envoi FedEx est obligatoire.",
      "L'envoi au Nigéria est clos par le responsable production ou la secrétaire. Le paiement de scolarité est clos par la responsable commerciale.",
      "La décision de visa est à la responsable commerciale. Le départ est à la direction.",
    ],
  },
  CANADA: {
    titre: "Études Canada",
    points: [
      "L'analyse du profil est au responsable production. Le montage du dossier école est à l'informaticien 2 et au traducteur.",
      "Le test et l'admission sont à l'informaticien 2. L'acompte de scolarité reste exigé avant la lettre définitive.",
      "La visite médicale et le dépôt du passeport ne sont plus bloqués par un paiement. Les responsables sont la responsable commerciale et le responsable production.",
      "Le départ est à la direction. Un visa refusé ouvre une relance.",
    ],
  },
  FRANCE_PUBLIC: {
    titre: "Études France public",
    points: [
      "Le coaching et la soumission à Campus France passent avant le paiement des frais.",
      "La procédure de visa passe avant les documents d'école et la garantie.",
      "La réception des documents associe le responsable production, l'informaticien 3 et la secrétaire.",
      "L'analyse, l'amendement et l'entretien suivent les responsables du tableau. L'admission et la procédure de visa sont closes par la secrétaire.",
      "Le départ est à la direction. Une admission ou un visa refusé ouvre une relance.",
    ],
  },
  FRANCE_PRIVE: {
    titre: "Études France privé",
    points: [
      "Les étapes d'école, de coaching et de Campus France sont à l'informaticien 3, avec le coach là où le tableau le prévoit.",
      "L'entretien est à la secrétaire et au coach. Le dossier visa associe le responsable production, l'informaticien 3 et la secrétaire.",
      "La décision de visa est à la responsable commerciale. Le départ est à la direction.",
      "L'acompte de scolarité bloque toujours la lettre d'admission définitive.",
    ],
  },
  RP: {
    titre: "Résidence permanente",
    points: [
      "L'ordre est désormais : évaluation du profil, réception des pièces, puis signature du contrat.",
      "L'évaluation est close par le coach RP. La réception est à l'informaticien 3 et à la secrétaire.",
      "L'acompte d'ouverture reste exigé à la signature, close par la responsable commerciale.",
      "Le bassin, le tirage et le dépôt du passeport ne sont plus bloqués par un paiement. Ils suivent les responsables du tableau.",
      "Sans invitation, le dossier revient au bassin. Le départ est à l'informaticien 3 et à la direction.",
    ],
  },
};

function delai(heures: number | null) {
  if (heures == null) return "Selon traitement";
  if (heures % 24 === 0) {
    const jours = heures / 24;
    return jours === 1 ? "1 jour" : `${jours} jours`;
  }
  return `${heures} h`;
}

function FigureModele({ procedure }: { procedure: ProcedureDef }) {
  return (
    <figure className="bloc overflow-hidden rounded-2xl border border-ink/10 bg-white">
      <figcaption className="border-b border-ink/10 bg-paper px-4 py-3">
        <p className="text-[11px] font-semibold tracking-wide text-ink/45 uppercase">Capture du modèle · Paramètres, Procédures</p>
        <p className="font-semibold">{procedure.nom}</p>
      </figcaption>
      <ol>
        {procedure.etapes.map((etape, index) => {
          const paiement = typePourAcompte(etape.acompte ?? "AUCUN");
          return (
            <li key={etape.titre} className="grid grid-cols-[2.25rem_1fr] gap-3 border-t border-ink/10 px-4 py-3 first:border-t-0">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-desk text-sm font-bold text-white">{index + 1}</span>
              <div className="min-w-0">
                <p className="font-semibold">{etape.titre}</p>
                <p className="mt-0.5 text-xs leading-5 text-ink/60">
                  {labelRoles(etape.roles.join(","))}
                  {" · "}
                  {delai(etape.delaiHeures)}
                  {etape.rolesCloture ? ` · Clôture : ${labelRoles(etape.rolesCloture.join(","))}` : ""}
                </p>
                {paiement ? <p className="mt-0.5 text-xs font-semibold text-ink/70">{labelTypePaiement(paiement)} exigé avant la clôture</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

export default async function PageRapport() {
  await requireUser();
  const parcours = CODES.map((code) => {
    const procedure = PROCEDURES.find((item) => item.code === code);
    if (!procedure) throw new Error(code);
    return { procedure, texte: TEXTES[code] };
  });

  return (
    <article className="rapport space-y-8">
      <style>{`
        @media print {
          @page { margin: 12mm 12mm 14mm; }
          header, aside { display: none !important; }
          main { max-width: none !important; padding: 0 !important; }
          .rapport { color: #1c1917; }
          .bloc { break-inside: avoid; }
          a { text-decoration: none; color: inherit; }
        }
      `}</style>
      <EnTete
        icone={FileText}
        surTitre="Document temporaire"
        titre="Rapport des corrections"
        description="Mise en phase des procédures avec le cahier des charges. 26 novembre 2026."
        actions={<ImprimerRapport />}
      />

      <section className="bloc space-y-3 text-sm leading-6 text-ink/80">
        <p>
          Ce rapport décrit les corrections enregistrées sur les modèles de procédures d'EduDesk. Il couvre les cinq parcours du cahier des charges : Irlande, Canada, France public, France privé et résidence permanente.
        </p>
        <p>
          Les modèles servent à l'ouverture des nouveaux dossiers. Un dossier déjà ouvert conserve les étapes qu'il avait au moment de sa création. Aucun paiement, aucune pièce et aucune étape en cours n'ont été réécrits.
        </p>
        <p>
          Dans l'application, le responsable production correspond à l'informaticien des étapes visa et production, l'informaticien 2 aux étapes école, et l'informaticien 3 aux étapes France et résidence permanente. La secrétaire est l'assistante administrative.
        </p>
      </section>

      <section className="bloc grid gap-4 md:grid-cols-2">
        <figure className="overflow-hidden rounded-2xl border border-ink/10 bg-white">
          <img src="/aide/dossiers.png" alt="Liste des dossiers, avec la destination, l'étape en cours et le retard" className="w-full bg-white" />
          <figcaption className="border-t border-ink/10 px-4 py-3 text-sm leading-6 text-ink/70">
            Liste des dossiers. L'étape affichée est celle du dossier, pas le modèle venant d'être corrigé.
          </figcaption>
        </figure>
        <figure className="overflow-hidden rounded-2xl border border-ink/10 bg-white">
          <img src="/aide/dossier.png" alt="Fiche d'un dossier, avec la frise des étapes et l'étape en cours" className="w-full bg-white" />
          <figcaption className="border-t border-ink/10 px-4 py-3 text-sm leading-6 text-ink/70">
            Fiche d'un dossier. Les nouveaux dossiers recopient le modèle. Les dossiers ouverts gardent leur frise.
          </figcaption>
        </figure>
      </section>

      {parcours.map(({ procedure, texte }) => (
        <section key={procedure.code} className="space-y-4">
          <div className="bloc max-w-3xl">
            <h2 className="text-lg font-bold">{texte.titre}</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-ink/75">
              {texte.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
          <FigureModele procedure={procedure} />
        </section>
      ))}

      <section className="bloc space-y-2 rounded-2xl border border-ink/10 bg-white p-5 text-sm leading-6 text-ink/75">
        <h2 className="text-lg font-bold text-ink">Ce qui reste en dehors de ce rapport</h2>
        <p>Le visa visiteur n'est pas l'un des cinq parcours du cahier des charges. Son modèle n'a pas été modifié.</p>
        <p>La vidéo d'information et la signature du contrat restent une étape à part, comme la ligne prévue dans chaque tableau du cahier.</p>
        <p className="no-print">
          <Link href="/aide" className="font-semibold text-desk hover:underline">
            Retour à l'aide
          </Link>
        </p>
      </section>
    </article>
  );
}
