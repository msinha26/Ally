/* The cities Ally covers (PM scope, 2026-12-03: "any city, not one").

   A city here is a name, a timezone, and a bounding box — nothing more.
   Everything else about a city is DERIVED at run time: its areas arrive
   from OpenStreetMap inside the bbox (lib/areas.ts), and its content
   (checked places, settle-in steps) is Ally's own curation, added city by
   city as it is checked. The registry is data, not code: a new city is a
   new row, never a new branch in a screen.

   The bounding boxes are generous on purpose: a person who says "I'm
   moving to Pune" and lands in Hinjewadi is in Pune, and an OSM node a
   little past the municipal line is still a place someone would call
   "in the city". What matters is which CITY a position belongs to, and
   the box must never cut a suburb in half. */

export interface CityInfo {
  id: string;
  name: string;
  country: string;
  timezone: string;
  live: boolean;
  /** Everything a person would call "in <city>" sits inside it. */
  bbox: { south: number; west: number; north: number; east: number };
}

export const CITIES: CityInfo[] = [
  { id: "city-blr", name: "Bengaluru", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 12.72, west: 77.30, north: 13.20, east: 77.88 } },
  { id: "city-mum", name: "Mumbai", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 18.85, west: 72.70, north: 19.30, east: 73.15 } },
  { id: "city-del", name: "Delhi", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 28.30, west: 76.80, north: 29.00, east: 77.45 } },
  { id: "city-pun", name: "Pune", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 18.30, west: 73.60, north: 18.75, east: 74.10 } },
  { id: "city-hyd", name: "Hyderabad", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 17.15, west: 78.15, north: 17.70, east: 78.70 } },
  { id: "city-chn", name: "Chennai", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 12.75, west: 79.90, north: 13.30, east: 80.45 } },
  { id: "city-kol", name: "Kolkata", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 22.40, west: 88.00, north: 22.85, east: 88.55 } },
  { id: "city-ahm", name: "Ahmedabad", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 22.90, west: 72.40, north: 23.25, east: 72.85 } },
];

/** The onboarding question's options, in registry order. */
export const CITY_OPTIONS = CITIES.map((c) => c.name);

export const cityById = (id: string) => CITIES.find((c) => c.id === id);

/** Case- and space-tolerant, exactly like an area name is matched. */
export const cityByName = (name: string) =>
  CITIES.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
