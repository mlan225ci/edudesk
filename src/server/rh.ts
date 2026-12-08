import { debutJourAbidjan } from "@/lib/format";

export const HEURE_LIMITE = "08:00";
export const HEURE_RETARD = "08:30";
export const HEURE_FERMETURE = "17:00";
export const HEURE_DEPART = HEURE_FERMETURE;
export const SIEGE_LAT = 5.3333375;
export const SIEGE_LNG = -3.9994531;
export const RAYON_SIEGE = 200;
export const JOURS_PAR_MOIS = 2.2;
export const MOIS_POUR_CONGE = 12;

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function heureValide(valeur: string) {
  return valeur === "" || HEURE.test(valeur);
}

export function heureNormalisee(valeur: string) {
  const texte = valeur.trim();
  if (!texte) return "";
  const court = texte.slice(0, 5);
  return HEURE.test(court) ? court : null;
}

export function estEnRetard(arrivee: string | null | undefined, limite = HEURE_LIMITE) {
  return Boolean(arrivee && arrivee > limite);
}

export function heureAbidjan(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Africa/Abidjan",
  }).formatToParts(date);
  const heure = parts.find((partie) => partie.type === "hour")?.value ?? "00";
  const minute = parts.find((partie) => partie.type === "minute")?.value ?? "00";
  return `${heure}:${minute}`;
}

export function departOuvert(heure = heureAbidjan(), fermeture = HEURE_FERMETURE) {
  return heure >= fermeture;
}

export type TonHeure = "vert" | "ambre" | "rouge" | "neutre";

export function tonArrivee(heure: string | null | undefined, ouverture: string, seuilRouge: string): TonHeure {
  if (!heure) return "neutre";
  if (heure <= ouverture) return "vert";
  const seuil = seuilRouge >= ouverture ? seuilRouge : ouverture;
  if (heure <= seuil) return "ambre";
  return "rouge";
}

export function tonDepart(heure: string | null | undefined, fermeture: string): TonHeure {
  if (!heure) return "neutre";
  return heure >= fermeture ? "vert" : "rouge";
}

export function heureCourte(heure: string) {
  const [heures, minutes] = heure.split(":");
  return minutes === "00" ? `${Number(heures)} h` : `${Number(heures)} h ${minutes}`;
}

export function distanceMetres(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rayon = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * rayon * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function lundiDe(date: Date) {
  const jour = debutJourAbidjan(date);
  const delta = jour.getUTCDay() === 0 ? -6 : 1 - jour.getUTCDay();
  return new Date(jour.getTime() + delta * 864e5);
}

export function ajouterJours(date: Date, jours: number) {
  return new Date(date.getTime() + jours * 864e5);
}

export function cleJour(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function jourDepuisCle(cle: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cle)) return null;
  return new Date(`${cle}T00:00:00.000Z`);
}

export function joursOuvrables(lundi: Date) {
  return [0, 1, 2, 3, 4].map((decalage) => ajouterJours(lundi, decalage));
}

export function jourOuvre(date: Date) {
  const jour = date.getUTCDay();
  return jour >= 1 && jour <= 5;
}

export function libelleStatutReunion(statut: string, jour: Date | null, aujourdhui: Date) {
  if (jour && debutJourAbidjan(jour) < aujourdhui && statut === "A_VENIR") return "Tenue";
  if (statut === "CONFIRMEE") return "Confirmée";
  if (statut === "PLANIFIEE") return "Planifiée";
  return "À venir";
}

export function debutMoisDe(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function finMoisDe(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
}

export function moisDeService(embauche: Date, aujourdhui: Date) {
  const debut = debutJourAbidjan(embauche);
  const fin = debutJourAbidjan(aujourdhui);
  let mois = (fin.getUTCFullYear() - debut.getUTCFullYear()) * 12 + (fin.getUTCMonth() - debut.getUTCMonth());
  if (fin.getUTCDate() < debut.getUTCDate()) mois -= 1;
  return Math.max(0, mois);
}

export function congesAcquis(mois: number, joursParMois = JOURS_PAR_MOIS) {
  return Math.round(mois * joursParMois * 10) / 10;
}

export type ReglagesRh = {
  heureLimite: string;
  heureRetard: string;
  heureFermeture: string;
  rayonMetres: number;
  siegeLat: number;
  siegeLng: number;
  joursParMois: number;
  moisPourConge: number;
  plafondPermissions: number;
};

export const REGLAGES_RH: ReglagesRh = {
  heureLimite: HEURE_LIMITE,
  heureRetard: HEURE_RETARD,
  heureFermeture: HEURE_FERMETURE,
  rayonMetres: RAYON_SIEGE,
  siegeLat: SIEGE_LAT,
  siegeLng: SIEGE_LNG,
  joursParMois: JOURS_PAR_MOIS,
  moisPourConge: MOIS_POUR_CONGE,
  plafondPermissions: 10,
};

export async function lireReglagesRh(): Promise<ReglagesRh> {
  const { prisma } = await import("@/lib/db");
  const lignes = await prisma.parametre.findMany({ where: { cle: { startsWith: "rh." } } });
  const valeurs = new Map(lignes.map((ligne) => [ligne.cle, ligne.valeur]));
  const heure = valeurs.get("rh.heureLimite") ?? HEURE_LIMITE;
  const retard = valeurs.get("rh.heureRetard") ?? HEURE_RETARD;
  const fermeture = valeurs.get("rh.heureFermeture") ?? HEURE_FERMETURE;
  const jours = Number(valeurs.get("rh.joursParMois"));
  const mois = Number(valeurs.get("rh.moisPourConge"));
  const plafond = Number(valeurs.get("rh.plafondPermissions"));
  const rayon = Number(valeurs.get("rh.rayonMetres"));
  const lat = Number(valeurs.get("rh.siegeLat"));
  const lng = Number(valeurs.get("rh.siegeLng"));
  return {
    heureLimite: heureValide(heure) && heure ? heure : HEURE_LIMITE,
    heureRetard: heureValide(retard) && retard ? retard : HEURE_RETARD,
    heureFermeture: heureValide(fermeture) && fermeture ? fermeture : HEURE_FERMETURE,
    rayonMetres: Number.isInteger(rayon) && rayon >= 50 && rayon <= 1000 ? rayon : RAYON_SIEGE,
    siegeLat: Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : SIEGE_LAT,
    siegeLng: Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : SIEGE_LNG,
    joursParMois: Number.isFinite(jours) && jours > 0 && jours <= 10 ? jours : JOURS_PAR_MOIS,
    moisPourConge: Number.isInteger(mois) && mois >= 0 && mois <= 36 ? mois : MOIS_POUR_CONGE,
    plafondPermissions: Number.isInteger(plafond) && plafond >= 0 && plafond <= 60 ? plafond : 10,
  };
}

export function lieuHorsSiege(latitude: number, longitude: number, precision: number | null, reglages: ReglagesRh) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return "La position n'a pas été reçue. Autorisez la localisation du navigateur.";
  }
  if (precision != null && precision > 1500) {
    return `La position est trop imprécise (${Math.round(precision)} m). Autorisez la localisation précise, au siège.`;
  }
  const distance = distanceMetres(latitude, longitude, reglages.siegeLat, reglages.siegeLng);
  if (distance > reglages.rayonMetres) {
    return `Vous êtes à environ ${Math.round(distance)} m du siège. L'arrivée se pointe à moins de ${reglages.rayonMetres} m.`;
  }
  return null;
}

export function formatDixieme(valeur: number) {
  return valeur.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function libelleJour(date: Date) {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}

export function libelleMois(date: Date) {
  return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}
