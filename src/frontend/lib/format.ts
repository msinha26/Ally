/* Pure formatting helpers. In their own module, not in a "use client" file,
   so Server Components can call them too. */

export function formatDistance(m: number): string {
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`;
}

export function formatTravel(seconds: number | null | undefined): string {
  if (!seconds) return "";
  return `${Math.round(seconds / 60)} min away`;
}

export function formatRupees(minor: number | null): string {
  return minor === null ? "not set" : `₹${(minor / 100).toFixed(0)}`;
}

const LANG: Record<string, string> = {
  en: "English", hi: "Hindi", kn: "Kannada", ta: "Tamil",
  ur: "Urdu", te: "Telugu", ml: "Malayalam",
};

export function languageLine(languages: Array<{ code: string; level: string }>): string {
  return languages.map((l) => `${LANG[l.code] ?? l.code} (${l.level})`).join(", ");
}
