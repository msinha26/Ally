/* The cities Ally covers (PM scope, 2026-12-03: "any city, not one").

   A city here is a name, a timezone, and a bounding box - nothing more.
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
  /** The Indian state the city sits in, spelled the way a person would.
      The onboarding question cascades on it (PM request 2026-12-03: pick
      the state first, then the city), because a flat city list cannot
      stay honest as the registry grows. */
  state: string;
  timezone: string;
  live: boolean;
  /** Everything a person would call "in <city>" sits inside it. */
  bbox: { south: number; west: number; north: number; east: number };
}

export const CITIES: CityInfo[] = [
  { id: "city-blr", name: "Bengaluru", state: "Karnataka", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 12.72, west: 77.30, north: 13.20, east: 77.88 } },
  { id: "city-mum", name: "Mumbai", state: "Maharashtra", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 18.85, west: 72.70, north: 19.30, east: 73.15 } },
  { id: "city-del", name: "Delhi", state: "Delhi", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 28.30, west: 76.80, north: 29.00, east: 77.45 } },
  { id: "city-pun", name: "Pune", state: "Maharashtra", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 18.30, west: 73.60, north: 18.75, east: 74.10 } },
  { id: "city-hyd", name: "Hyderabad", state: "Telangana", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 17.15, west: 78.15, north: 17.70, east: 78.70 } },
  { id: "city-chn", name: "Chennai", state: "Tamil Nadu", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 12.75, west: 79.90, north: 13.30, east: 80.45 } },
  { id: "city-kol", name: "Kolkata", state: "West Bengal", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 22.40, west: 88.00, north: 22.85, east: 88.55 } },
  { id: "city-ahm", name: "Ahmedabad", state: "Gujarat", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 22.90, west: 72.40, north: 23.25, east: 72.85 } },
  /* The wider registry (PM report 2026-12-03: the destination question
     listed only seven states). A city is a name, a state, a timezone and
     a generous bounding box - data, not code, so the state row, the
     cascade and the Overpass/Google area fetch all pick these up without
     any change elsewhere. A registry city's areas still come from the
     live source; nothing here seeds an area list. */
  { id: "city-nag", name: "Nagpur", state: "Maharashtra", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 21.05, west: 78.95, north: 21.25, east: 79.25 } },
  { id: "city-gur", name: "Gurugram", state: "Haryana", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 28.3, west: 76.85, north: 28.6, east: 77.2 } },
  { id: "city-far", name: "Faridabad", state: "Haryana", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 28.25, west: 77.2, north: 28.5, east: 77.5 } },
  { id: "city-lko", name: "Lucknow", state: "Uttar Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 26.75, west: 80.8, north: 27.05, east: 81.1 } },
  { id: "city-knp", name: "Kanpur", state: "Uttar Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 26.3, west: 80.15, north: 26.65, east: 80.55 } },
  { id: "city-vns", name: "Varanasi", state: "Uttar Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 25.2, west: 82.8, north: 25.4, east: 83.15 } },
  { id: "city-agr", name: "Agra", state: "Uttar Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 27.05, west: 77.85, north: 27.3, east: 78.15 } },
  { id: "city-pry", name: "Prayagraj", state: "Uttar Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 25.35, west: 81.65, north: 25.6, east: 82.0 } },
  { id: "city-noi", name: "Noida", state: "Uttar Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 28.45, west: 77.25, north: 28.65, east: 77.5 } },
  { id: "city-jai", name: "Jaipur", state: "Rajasthan", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 26.75, west: 75.7, north: 27.05, east: 76.05 } },
  { id: "city-jdh", name: "Jodhpur", state: "Rajasthan", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 26.15, west: 72.95, north: 26.4, east: 73.25 } },
  { id: "city-udr", name: "Udaipur", state: "Rajasthan", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 24.5, west: 73.55, north: 24.7, east: 73.85 } },
  { id: "city-koc", name: "Kochi", state: "Kerala", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 9.85, west: 76.2, north: 10.1, east: 76.45 } },
  { id: "city-tvc", name: "Thiruvananthapuram", state: "Kerala", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 8.4, west: 76.85, north: 8.65, east: 77.1 } },
  { id: "city-cjb", name: "Kozhikode", state: "Kerala", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 11.2, west: 75.75, north: 11.35, east: 75.95 } },
  { id: "city-idr", name: "Indore", state: "Madhya Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 22.6, west: 75.8, north: 22.85, east: 76.05 } },
  { id: "city-bho", name: "Bhopal", state: "Madhya Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 23.1, west: 77.3, north: 23.35, east: 77.6 } },
  { id: "city-jbp", name: "Jabalpur", state: "Madhya Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 23.05, west: 79.8, north: 23.3, east: 80.0 } },
  { id: "city-gwl", name: "Gwalior", state: "Madhya Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 26.1, west: 78.1, north: 26.3, east: 78.35 } },
  { id: "city-lud", name: "Ludhiana", state: "Punjab", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 30.8, west: 75.8, north: 30.95, east: 76.05 } },
  { id: "city-asr", name: "Amritsar", state: "Punjab", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 31.5, west: 74.75, north: 31.7, east: 75.0 } },
  { id: "city-chd", name: "Chandigarh", state: "Chandigarh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 30.65, west: 76.6, north: 30.8, east: 76.9 } },
  { id: "city-ddn", name: "Dehradun", state: "Uttarakhand", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 30.2, west: 77.95, north: 30.4, east: 78.2 } },
  { id: "city-shl", name: "Shimla", state: "Himachal Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 31.0, west: 77.05, north: 31.15, east: 77.3 } },
  { id: "city-sxr", name: "Srinagar", state: "Jammu and Kashmir", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 33.95, west: 74.7, north: 34.15, east: 74.95 } },
  { id: "city-jat", name: "Jammu", state: "Jammu and Kashmir", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 32.6, west: 74.75, north: 32.8, east: 75.0 } },
  { id: "city-bbi", name: "Bhubaneswar", state: "Odisha", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 20.2, west: 85.65, north: 20.4, east: 85.9 } },
  { id: "city-pat", name: "Patna", state: "Bihar", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 25.5, west: 84.95, north: 25.7, east: 85.25 } },
  { id: "city-ran", name: "Ranchi", state: "Jharkhand", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 23.2, west: 85.2, north: 23.45, east: 85.5 } },
  { id: "city-jsr", name: "Jamshedpur", state: "Jharkhand", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 22.75, west: 86.1, north: 22.9, east: 86.35 } },
  { id: "city-rpr", name: "Raipur", state: "Chhattisgarh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 21.15, west: 81.45, north: 21.35, east: 81.75 } },
  { id: "city-ghy", name: "Guwahati", state: "Assam", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 26.05, west: 91.55, north: 26.25, east: 91.85 } },
  { id: "city-goi", name: "Panaji", state: "Goa", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 15.4, west: 73.7, north: 15.55, east: 73.95 } },
  { id: "city-vtz", name: "Visakhapatnam", state: "Andhra Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 17.6, west: 83.15, north: 17.8, east: 83.4 } },
  { id: "city-vja", name: "Vijayawada", state: "Andhra Pradesh", country: "IN", timezone: "Asia/Kolkata", live: true,
    bbox: { south: 16.45, west: 80.5, north: 16.6, east: 80.75 } },
];

/** The onboarding question's options, in registry order. */
export const CITY_OPTIONS = CITIES.map((c) => c.name);

export const cityById = (id: string) =>
  CITIES.find((c) => c.id === id) ?? [...liveMap().values()].find((c) => c.id === id);

/** The two-letter code of an Indian state or UT, for compact display next
 *  to a city or area ("Koramangla, KN"). Unknown names fall back to the
 *  first two letters uppercased, never to a guess at a different state. */
const STATE_CODES: Record<string, string> = {
  "Andhra Pradesh": "AP", "Arunachal Pradesh": "AR", "Assam": "AS", "Bihar": "BR",
  "Chhattisgarh": "CG", "Goa": "GA", "Gujarat": "GJ", "Haryana": "HR", "Himachal Pradesh": "HP",
  "Jharkhand": "JH", "Karnataka": "KN", "Kerala": "KL", "Madhya Pradesh": "MP", "Maharashtra": "MH",
  "Manipur": "MN", "Meghalaya": "ML", "Mizoram": "MZ", "Nagaland": "NL", "Odisha": "OD",
  "Punjab": "PB", "Rajasthan": "RJ", "Sikkim": "SK", "Tamil Nadu": "TN", "Telangana": "TG",
  "Tripura": "TR", "Uttar Pradesh": "UP", "Uttarakhand": "UK", "West Bengal": "WB",
  "Andaman and Nicobar Islands": "AN", "Chandigarh": "CH",
  "Dadra and Nagar Haveli and Daman and Diu": "DH", "Delhi": "DL", "Jammu and Kashmir": "JK",
  "Ladakh": "LA", "Lakshadweep": "LD", "Puducherry": "PY",
};
export const stateCode = (state: string | null | undefined): string | null => {
  const s = (state ?? "").trim();
  if (!s) return null;
  const hit = STATE_CODES[s] ?? STATE_CODES[Object.keys(STATE_CODES).find((k) => k.toLowerCase() === s.toLowerCase()) ?? ""];
  return hit ?? (s.length >= 2 ? s.slice(0, 2).toUpperCase() : null);
};

/* The state → city cascade the onboarding question walks (PM request
   2026-12-03): the states the registry actually covers, in registry
   order, deduplicated - the list is data, so a new city's state appears
   the moment the city does. */
export const STATES_COVERED: string[] = [...new Set(CITIES.map((c) => c.state))];

/* PM rule 2026-12-04 ("When a state is selected, all the cities in the
   state must be displayed"): the state dropdown offers every Indian state
   and union territory, because the city list under it is fetched LIVE
   (lib/stateCities.ts) and no longer depends on a city being in the
   registry first. The registry's own states stay deduplicated above for
   anything that asks "where has Ally checked content yet". */
/* India has 28 states and 8 union territories. Chandigarh, Delhi,
   Puducherry, Ladakh, Lakshadweep, Jammu and Kashmir, Andaman and Nicobar
   Islands and Dadra and Nagar Haveli and Daman and Diu are UNION
   TERRITORIES, not states (PM report 2026-12-14: "Chandigarh isnt a
   state. yet it is sownn in state dropdown").

   They stay on the list - people live in them and move to them, and
   dropping Chandigarh would leave a person in Chandigarh unable to say
   where they are. What was wrong is that a control labelled "State"
   offered them without distinction. They are named separately now, so
   the screen can group them and label itself honestly. */
export const STATES_ONLY: string[] = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab",
  "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

export const UNION_TERRITORIES: string[] = [
  "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
  "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

export const ALL_STATES: string[] = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
  "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand",
  "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab",
  "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
  "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

/* PM rule 2026-12-04: a city the person picked from the state's LIVE list
   that the registry never held still has to behave like a city - its
   areas are fetched inside a bounding box, the map centres on it, travel
   is measured from it. The live registry holds those cities at RUN TIME,
   derived from the live source's own position for the city. It is never
   written back into CITIES: a live city is a runtime fact with an honest
   id (city-live-<slug>), not curated data, and the next process start
   rebuilds it from the person's own onboarding answer. */
const liveG = globalThis as unknown as { __allyLiveCities?: Map<string, CityInfo> };
const liveMap = () => (liveG.__allyLiveCities ??= new Map());

/** Case- and space-tolerant, the same way an area name is matched. */
const cityNameKey = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

/** The key a live city is REMEMBERED under.
 *
 *  Name AND state. PM report 2026-12-21: there is a Basar in Arunachal
 *  Pradesh and a Basar in Telangana. Keyed on the name alone, the first
 *  one registered won permanently - registerLiveCity returns an existing
 *  entry untouched by design - so somebody in the Telangana one was
 *  pinned a thousand kilometres north for the life of the process, their
 *  own landmark fell outside the city box, and all three Home rails came
 *  back empty. Two cities that share a name are two cities. */
const liveKey = (name: string, state: string) =>
  `${cityNameKey(name)}|${cityNameKey(state ?? "")}`;

/** Register (or find) a live city at its real position. The box is generous
    on purpose - the same rule as a registry city's: everything a person
    would call "in <city>" sits inside it, and the area fetch needs a box
    that never cuts a suburb in half. Idempotent: the same name returns the
    same city, so ids stay joinable. */
export function registerLiveCity(input: {
  name: string; state: string; lat: number; lng: number;
}): CityInfo {
  const key = liveKey(input.name, input.state);
  const existing = liveMap().get(key);
  if (existing) return existing;
  /* THE ID STAYS WHAT IT WAS for the first city of a name. It is stored
     on users.cityId and inside every home-rail request id, so changing
     its shape for everybody would orphan the people who already have
     one. A SECOND city of the same name - the Telangana Basar arriving
     after the Arunachal one - takes the state in its id, because that
     is the only one that needs telling apart. */
  const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const plain = `city-live-${slug(input.name)}`;
  const taken = [...liveMap().values()].some((c) => c.id === plain)
    || CITIES.some((c) => c.id === plain);
  const info: CityInfo = {
    id: taken ? `${plain}-${slug(input.state)}` : plain,
    name: input.name.trim(),
    country: "IN",
    state: input.state,
    timezone: "Asia/Kolkata",
    live: true,
    bbox: {
      south: input.lat - 0.25, west: input.lng - 0.25,
      north: input.lat + 0.25, east: input.lng + 0.25,
    },
  };
  liveMap().set(key, info);
  return info;
}

/** The same city, at a BETTER position.
 *
 *  PM 2026-12-14: "fix why no areas could be found" for Peren, Nagaland.
 *  The bundled baseline puts Peren at 25.55, 93.08 - sixty-six
 *  kilometres from the town, which is at 25.538, 93.733. The area search
 *  ran on a box around the wrong place and found nothing, and because
 *  the baseline HAD a coordinate the city was never geocoded to check.
 *
 *  registerLiveCity returns an existing entry untouched, by design: a
 *  city already placed should not be moved by every later caller. So
 *  correcting one is its own, named act - used when a city registered
 *  from the baseline turns out to have no areas at all, which is the
 *  symptom of a bad datum. */
export function relocateLiveCity(input: {
  name: string; state: string; lat: number; lng: number;
}): CityInfo {
  /* The same key registerLiveCity uses - name AND state - or relocating
     the Telangana Basar would move the Arunachal one. */
  const key = liveKey(input.name, input.state);
  const existing = liveMap().get(key);
  if (!existing) return registerLiveCity(input);
  existing.bbox = {
    south: input.lat - 0.25, west: input.lng - 0.25,
    north: input.lat + 0.25, east: input.lng + 0.25,
  };
  return existing;
}

/** Pinned by tests/unit/state-cities.test.ts. Not for app code. */
export function resetLiveCitiesForTests(): void {
  liveG.__allyLiveCities = undefined;
}

/** The registry's cities inside one state, in registry order. */
export const registryCitiesInState = (state: string): string[] =>
  CITIES.filter((c) => c.state === state).map((c) => c.name);

/** The state a stored city answer belongs to, for hydrating the cascade. */
export const stateOfCity = (name: string): string | null => cityByName(name)?.state ?? null;

/** Case- and space-tolerant, exactly like an area name is matched - and
 *  tolerant of the "City, State" form the app stores.
 *
 *  PM 2026-12-07: "is the area dropdown now getting populated correctly
 *  with all the areas in the city?" It was not. A person in
 *  Visakhapatnam was served 305 Bengaluru areas.
 *
 *  Onboarding writes the city answer as "Visakhapatnam, Andhra Pradesh" -
 *  the city picker builds it that way, so the state is never ambiguous.
 *  This function only ever matched a BARE name, so that string resolved
 *  to nothing, applyOnboardingAnswers ignored it ("an unknown city name
 *  is ignored, never coerced"), and the person kept the default city.
 *
 *  So NO ONE'S city was ever set from onboarding. It looked correct for
 *  Bengaluru only because Bengaluru is the default - the one city whose
 *  users could not see the bug.
 *
 *  The state, when given, must MATCH: there is a Hyderabad in Telangana
 *  and the registry must not hand back the wrong one because the city
 *  halves are spelled alike. */
export const cityByName = (name: string) => {
  const raw = (name ?? "").trim();
  if (!raw) return undefined;

  const comma = raw.indexOf(",");
  const cityPart = comma < 0 ? raw : raw.slice(0, comma);
  const statePart = comma < 0 ? "" : raw.slice(comma + 1).trim();

  const key = cityNameKey(cityPart);
  if (!key) return undefined;

  /* The live map is keyed by name AND state now, so a bare name has to
     be looked up across its values. A named state picks the right one of
     two cities that share a name; without one the first registered
     answers, as it always did. */
  const live = [...liveMap().values()].filter((c) => cityNameKey(c.name) === key);
  const found =
    CITIES.find((c) => cityNameKey(c.name) === key)
    ?? (statePart
      ? live.find((c) => cityNameKey(c.state ?? "") === cityNameKey(statePart))
      : undefined)
    ?? live[0];
  if (!found) return undefined;
  /* A state was named and it is not this city's: not a match. */
  if (statePart && cityNameKey(found.state ?? "") !== cityNameKey(statePart)) {
    return undefined;
  }
  return found;
};
