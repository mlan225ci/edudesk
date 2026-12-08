"use client";

export function ImprimerRapport() {
  return (
    <button type="button" className="bouton no-print" onClick={() => window.print()}>
      Enregistrer en PDF
    </button>
  );
}
