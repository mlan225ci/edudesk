"use client";

import { useState } from "react";
import { Champ } from "@/components/ui";

export function TypeLien({ options }: { options: { code: string; libelle: string }[] }) {
  const [code, setCode] = useState(options[0]?.code ?? "TCF");
  return (
    <>
      <Champ label="Type">
        <select className="champ" name="code" required value={code} onChange={(event) => setCode(event.target.value)}>
          {options.map((lien) => (
            <option key={lien.code} value={lien.code}>{lien.libelle}</option>
          ))}
        </select>
      </Champ>
      {code === "AUTRE" ? (
        <Champ label="Type personnalisé">
          <input className="champ" name="libelle" placeholder="Ex. IELTS" required />
        </Champ>
      ) : null}
    </>
  );
}
