/* ===========================================================================
   Seed data — Bengaluru

   Stands in for the database and for every fetched source. Two things matter
   about how it is shaped:

   1. Places carry real qualities, ratings and hours, so the ranking and the
      practical-fit rules have something true to work against rather than a
      pre-baked answer list.
   2. One area (Yelahanka) sits beyond 20 km on purpose, and one helper lives
      there, so the distance rule has a case that must be filtered out.

   The eight personas are the PRD 2.2 personas, used as fixtures.
   =========================================================================== */

import type {
  Area, CheckinSettings, City, Connections, ContentItem, EventItem, HelperSettings, Landmark, Learning,
  Message, ModerationCase, Place, PlaceFlag, PrivateAttributes, Profile, Report,
  RhythmMark, RhythmSlot, SurveyResponse, Thread, User,
} from "./types";
import { bearingTo, pointAtDistance, verificationDueAt } from "./rules.ts";
import { CITIES as CITY_REGISTRY } from "./cities.ts";

export const CITY_ID = "city-blr";
const now = () => new Date();
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();

/* Any city (PM scope 2026-12-03): the list is the registry in lib/cities.ts.
   Bengaluru keeps CITY_ID because the continuity areas below belong to it. */
export const cities: City[] = CITY_REGISTRY.map(({ bbox: _bbox, ...c }) => c);

/** plot is a percentage position on the schematic map surface used by S10. */
export const areas: Area[] = [
  { id: "area-hsr",  cityId: CITY_ID, name: "HSR Layout",      centroid: { lat: 12.9116, lng: 77.6474 }, plot: { x: 50, y: 62 } },
  { id: "area-kora", cityId: CITY_ID, name: "Koramangala",     centroid: { lat: 12.9352, lng: 77.6245 }, plot: { x: 38, y: 44 } },
  { id: "area-indi", cityId: CITY_ID, name: "Indiranagar",     centroid: { lat: 12.9719, lng: 77.6412 }, plot: { x: 58, y: 20 } },
  { id: "area-jaya", cityId: CITY_ID, name: "Jayanagar",       centroid: { lat: 12.9308, lng: 77.5838 }, plot: { x: 18, y: 52 } },
  { id: "area-mara", cityId: CITY_ID, name: "Marathahalli",    centroid: { lat: 12.9591, lng: 77.6974 }, plot: { x: 80, y: 30 } },
  { id: "area-whit", cityId: CITY_ID, name: "Whitefield",      centroid: { lat: 12.9698, lng: 77.7500 }, plot: { x: 92, y: 24 } },
  { id: "area-ecity",cityId: CITY_ID, name: "Electronic City", centroid: { lat: 12.8452, lng: 77.6602 }, plot: { x: 62, y: 90 } },
  // Beyond 20 km from HSR Layout. Exists so the distance rule has a real
  // candidate to exclude.
  { id: "area-yela", cityId: CITY_ID, name: "Yelahanka",       centroid: { lat: 13.1007, lng: 77.5963 }, plot: { x: 24, y: 4 } },
];

export const areaById = (id: string) => areas.find((a) => a.id === id);

/* Landmarks, so a person can say where they are asking from without giving an
   address. Each is a public place anyone could name, plotted near its area's
   own position on the schematic map. Never a home, never a workplace. */
export const landmarks: Landmark[] = [
  { id: "lm-hsr-club",   areaId: "area-hsr",   name: "HSR BDA Complex",        plot: { x: 47, y: 59 } },
  { id: "lm-hsr-park",   areaId: "area-hsr",   name: "Agara Lake",             plot: { x: 54, y: 65 } },
  { id: "lm-hsr-27th",   areaId: "area-hsr",   name: "27th Main",              plot: { x: 50, y: 62 } },
  { id: "lm-kora-forum", areaId: "area-kora",  name: "The Forum Mall",         plot: { x: 36, y: 42 } },
  { id: "lm-kora-80ft",  areaId: "area-kora",  name: "80 Feet Road",           plot: { x: 40, y: 46 } },
  { id: "lm-indi-metro", areaId: "area-indi",  name: "Indiranagar Metro",      plot: { x: 58, y: 20 } },
  { id: "lm-indi-100ft", areaId: "area-indi",  name: "100 Feet Road",          plot: { x: 61, y: 23 } },
  { id: "lm-jaya-4th",   areaId: "area-jaya",  name: "Jayanagar 4th Block",    plot: { x: 18, y: 52 } },
  { id: "lm-jaya-lb",    areaId: "area-jaya",  name: "Lalbagh South Gate",     plot: { x: 22, y: 48 } },
  { id: "lm-mara-brook", areaId: "area-mara",  name: "Brookefield Mall",       plot: { x: 80, y: 30 } },
  { id: "lm-mara-outer", areaId: "area-mara",  name: "Outer Ring Road junction", plot: { x: 77, y: 33 } },
  { id: "lm-whit-forum", areaId: "area-whit",  name: "Phoenix Marketcity",     plot: { x: 92, y: 24 } },
  { id: "lm-whit-rail",  areaId: "area-whit",  name: "Whitefield Railway Station", plot: { x: 89, y: 27 } },
  { id: "lm-ecity-gate", areaId: "area-ecity", name: "Electronic City Phase 1 gate", plot: { x: 62, y: 90 } },
  { id: "lm-ecity-flyo", areaId: "area-ecity", name: "Hosur Road flyover",     plot: { x: 59, y: 86 } },
  { id: "lm-yela-air",   areaId: "area-yela",  name: "Yelahanka New Town bus stand", plot: { x: 24, y: 4 } },
  { id: "lm-yela-lake",  areaId: "area-yela",  name: "Yelahanka Lake",         plot: { x: 27, y: 7 } },
];

export const landmarksIn = (areaId: string) => landmarks.filter((l) => l.areaId === areaId);
export const landmarkById = (id: string) => landmarks.find((l) => l.id === id);

/** The point every recorded place distance is measured from. */
export const DISTANCE_REFERENCE_AREA_ID = "area-hsr";

/* ------------------------------------------------------------------ users -- */

const base = {
  cityId: CITY_ID,
  accountFlags: [] as User["accountFlags"],
  staffRole: null as User["staffRole"],
  /** Nobody has moved their search area yet, so everyone searches from home. */
  searchAreaId: null as string | null,
  searchLandmark: null as string | null,
};

/* The demo credentials. Shown on the login screen, because a build whose
   seeded state cannot be reached is a build nobody can review. Both seeded
   accounts use it; the real system has no such thing. */
export const DEMO_PASSWORD = "ally-demo-password";
export const DEMO_PASSWORD_HASH =
  "scrypt:a5343aabf4cc37ddfdfad173b615469c:68070a092c8455fab864e8e91483e75d2727b5a0419f323b106376249a6fcd2144580c06458b57ad33c2e6e7e6d1d4ddfbf819f90b10a98c35b91408827211c2";

export const users: User[] = [
  /* --- lives beyond 20 km. Exists to be correctly filtered out. --- */
  {
    ...base,
    id: "u-vikram",
    email: "vikram@example.in",
    displayName: "Vikram N.",
    initials: "VN",
    homeAreaId: "area-yela",
    anchorAreaId: "area-yela",
    status: "active",
    memberKind: "settled",
    arrivedOn: null,
    verificationState: "verified",
    verificationDueAt: daysAgo(800),
    lanterns: 12,
    yearsInCity: 10,
    languages: [{ code: "en", level: "fluent" }, { code: "kn", level: "fluent" }],
    interests: ["everything north Bengaluru"],
    publicSummary: { summary: "Ten years in Yelahanka.", visible: true, agreedAt: daysAgo(500) },
  },

  /* --- Ally staff --- */
  {
    ...base,
    id: "u-mod",
    email: "moderator@ally.example.in",
    displayName: "Devi R.",
    initials: "DR",
    homeAreaId: "area-indi",
    anchorAreaId: null,
    status: "active",
    memberKind: "settled",
    staffRole: "moderator",
    arrivedOn: null,
    verificationState: "verified",
    verificationDueAt: daysAgo(900),
    lanterns: 0,
    yearsInCity: 12,
    languages: [{ code: "en", level: "fluent" }],
    interests: [],
    publicSummary: { summary: "Ally moderator.", visible: false, agreedAt: null },
  },


  /* --- helpers, verified locals --- */
  {
    ...base,
    id: "u-priya",
    email: "priya@example.in",
    displayName: "Priya S.",
    initials: "PS",
    homeAreaId: "area-kora",
    anchorAreaId: "area-kora",
    status: "active",
    memberKind: "settled",
    arrivedOn: null,
    verificationState: "verified",
    verificationDueAt: daysAgo(400),
    lanterns: 18,
    yearsInCity: 4,
    languages: [{ code: "en", level: "fluent" }, { code: "hi", level: "fluent" }],
    interests: ["PGs", "cafés", "safety at night"],
    publicSummary: {
      summary: "Four years in Koramangala. Knows the PGs, the cafés and which lanes are fine after dark.",
      visible: true, agreedAt: daysAgo(300),
    },
  },
  {
    ...base,
    id: "u-rahul",
    email: "rahul@example.in",
    displayName: "Rahul M.",
    initials: "RM",
    homeAreaId: "area-hsr",
    anchorAreaId: "area-hsr",
    status: "active",
    memberKind: "settled",
    arrivedOn: null,
    verificationState: "verified",
    verificationDueAt: daysAgo(500),
    accountFlags: ["broker"],
    lanterns: 5,
    yearsInCity: 6,
    languages: [{ code: "en", level: "fluent" }, { code: "kn", level: "fluent" }],
    interests: ["flats", "PGs"],
    publicSummary: { summary: "Six years in HSR Layout. Helps people find flats and PGs.", visible: true, agreedAt: daysAgo(400) },
  },
  {
    ...base,
    id: "u-sneha",
    email: "sneha@example.in",
    displayName: "Sneha K.",
    initials: "SK",
    homeAreaId: "area-kora",
    anchorAreaId: "area-kora",
    status: "active",
    memberKind: "settled",
    arrivedOn: null,
    verificationState: "unverified",
    verificationDueAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    lanterns: 2,
    yearsInCity: 1,
    languages: [{ code: "en", level: "fluent" }, { code: "ta", level: "fluent" }],
    interests: ["groceries", "gyms"],
    publicSummary: { summary: "A year in Koramangala. Good on groceries and gyms.", visible: true, agreedAt: daysAgo(60) },
  },
  {
    ...base,
    id: "u-fatima",
    email: "fatima@example.in",
    displayName: "Fatima R.",
    initials: "FR",
    homeAreaId: "area-kora",
    anchorAreaId: "area-kora",
    status: "active",
    memberKind: "settled",
    arrivedOn: null,
    verificationState: "verified",
    verificationDueAt: daysAgo(900),
    lanterns: 31,
    yearsInCity: 8,
    languages: [{ code: "en", level: "fluent" }, { code: "ur", level: "fluent" }, { code: "kn", level: "fluent" }],
    interests: ["safety", "schools", "doctors"],
    publicSummary: { summary: "Eight years in Koramangala. Schools, doctors, and what the area is really like.", visible: true, agreedAt: daysAgo(700) },
  },
  {
    ...base,
    id: "u-arjun",
    email: "arjun@example.in",
    displayName: "Arjun T.",
    initials: "AT",
    homeAreaId: "area-indi",
    anchorAreaId: "area-indi",
    status: "active",
    memberKind: "settled",
    arrivedOn: null,
    verificationState: "verified",
    verificationDueAt: daysAgo(600),
    lanterns: 9,
    yearsInCity: 3,
    languages: [{ code: "en", level: "fluent" }, { code: "hi", level: "conversational" }],
    interests: ["getting around", "late-night food", "cafés", "football"],
    publicSummary: { summary: "Three years in Indiranagar. Getting around, and where to eat late.", visible: true, agreedAt: daysAgo(200) },
  },
];

/* PM request 2026-12-03: all newcomer seed data removed — a newcomer
   exists only through a real signup and onboarding. The demo account is a
   SETTLED local, so nothing on any screen pretends a newcomer said it. */
export const CURRENT_USER_ID = "u-priya";

/** Never serialised into any response about another person (R-05, PRD 8.3). */
export const privateAttributes: PrivateAttributes[] = [
  { userId: "u-priya",  gender: "woman", ageBand: "25_34" },
  { userId: "u-rahul",  gender: "man",   ageBand: "35_44" },
  { userId: "u-sneha",  gender: "woman", ageBand: "18_24" },
  { userId: "u-fatima", gender: "woman", ageBand: "35_44" },
  { userId: "u-arjun",  gender: "man",   ageBand: "25_34" },
  { userId: "u-vikram", gender: "man",   ageBand: "35_44" },
  { userId: "u-mod",    gender: "woman", ageBand: "35_44" },
];

/* PM request 2026-12-03: the newcomer persona's profile is gone with the
   newcomer. The demo account (a settled local) carries a settled profile —
   sparse on purpose: only what a settled person would have said. */
export const profiles: Profile[] = [
  {
    userId: "u-priya",
    summaryPrivate:
      "You've been living in Bengaluru a while, around Koramangala. You help with PGs, cafés and safety at night, and you're happy to keep doing it.",
    personality: { initiative: "medium", socialEnergy: "ambivert", pace: "steady" },
    budgetDefaultMinor: 30000,
    currency: "INR",
    movedReason: null,
    stayLength: null,
    movedWith: null,
    fromAbroad: false,
    hasPlace: true,
    openToPeople: true,
    food: { vegetarian: null, drinks: "" },
    absoluteNos: ["malls"],
    confirmedAt: daysAgo(400),
  },
];

/* The newcomer's learned lines are gone with the newcomer. */
export const learnings: Learning[] = [];

export const helperSettings: HelperSettings[] = [
  {
    userId: "u-priya", role: "both", areas: ["area-kora", "area-hsr"],
    topics: ["PGs", "cafés", "safety at night", "housing"],
    languages: ["en", "hi"], hours: { 0: ["09:00", "22:00"], 1: ["18:00", "22:00"], 2: ["18:00", "22:00"], 3: ["18:00", "22:00"], 4: ["18:00", "22:00"], 5: ["18:00", "23:00"], 6: ["09:00", "23:00"] },
    channels: ["app", "whatsapp"], weeklyLimit: 7, pausedUntil: null, stopped: false,
  },
  {
    userId: "u-rahul", role: "answer", areas: ["area-hsr", "area-kora"],
    topics: ["flats", "PGs", "housing"],
    languages: ["en", "kn"], hours: {}, channels: ["app", "email"], weeklyLimit: null, pausedUntil: null, stopped: false,
  },
  {
    userId: "u-sneha", role: "both", areas: ["area-kora"],
    topics: ["groceries", "gyms"],
    languages: ["en", "ta"], hours: {}, channels: ["app"], weeklyLimit: 3, pausedUntil: null, stopped: false,
  },
  {
    userId: "u-fatima", role: "answer", areas: ["area-kora", "area-indi"],
    topics: ["safety at night", "schools", "doctors", "safety"],
    languages: ["en", "ur", "kn"], hours: {}, channels: ["app", "whatsapp"], weeklyLimit: 10, pausedUntil: null, stopped: false,
  },
  {
    userId: "u-arjun", role: "both", areas: ["area-indi", "area-kora"],
    topics: ["getting around", "late-night food", "cafés", "football"],
    languages: ["en", "hi"], hours: {}, channels: ["app"], weeklyLimit: null, pausedUntil: null, stopped: false,
  },
  {
    userId: "u-vikram", role: "both", areas: ["area-yela"],
    topics: ["everything"],
    languages: ["en", "kn"], hours: {}, channels: ["app"], weeklyLimit: null, pausedUntil: null, stopped: false,
  },
];

/* ----------------------------------------------------------------- places -- */

const H = (open: string, close: string) => [open, close] as [string, string];
const allWeek = (open: string, close: string) =>
  ({ 0: H(open, close), 1: H(open, close), 2: H(open, close), 3: H(open, close), 4: H(open, close), 5: H(open, close), 6: H(open, close) });

export const places: Place[] = [
  {
    googlePlaceId: "gp-reading-cafe", name: "Third Wave, 27th Main", areaId: "area-hsr",
    categories: ["cafe", "coffee"], distanceM: 1200, travelTimeS: 420,
    rating: 4.5, reviewCount: 2140, reviewSummary: "Quiet in the mornings, long tables, strong filter coffee.",
    priceMinor: 28000, hours: allWeek("08:00", "23:00"),
    qualities: ["quiet", "long tables", "space to work", "good coffee"],
  },
  {
    googlePlaceId: "gp-book-cafe", name: "Bookworm Café, 17th Cross", areaId: "area-kora",
    categories: ["cafe", "bookshop"], distanceM: 2400, travelTimeS: 660,
    rating: 4.3, reviewCount: 870, reviewSummary: "Books to borrow, slow and calm, small menu.",
    priceMinor: 25000, hours: allWeek("10:00", "21:00"),
    qualities: ["quiet", "books to borrow", "calm"],
  },
  {
    googlePlaceId: "gp-garden-cafe", name: "Garden Café, Sector 6", areaId: "area-hsr",
    categories: ["cafe", "outdoor"], distanceM: 3100, travelTimeS: 780,
    rating: 4.1, reviewCount: 412, reviewSummary: "Outdoor seats, green, can get loud at weekends.",
    priceMinor: 32000, hours: allWeek("09:00", "22:30"),
    qualities: ["outdoor seats", "green", "lively"],
  },
  {
    googlePlaceId: "gp-cubbon", name: "Cubbon Park", areaId: "area-indi",
    categories: ["park", "walk"], distanceM: 4800, travelTimeS: 1500,
    rating: 4.7, reviewCount: 48210, reviewSummary: "Big, shaded, best early. Closed to traffic on Sundays.",
    priceMinor: 0, hours: allWeek("05:00", "20:00"),
    qualities: ["green", "calm", "good for a morning walk"],
  },
  {
    googlePlaceId: "gp-gym-hsr", name: "Cult Fit, HSR Sector 2", areaId: "area-hsr",
    categories: ["gym", "fitness"], distanceM: 900, travelTimeS: 300,
    rating: 4.2, reviewCount: 1340, reviewSummary: "Busy 7-9 pm, quiet early mornings. Clean.",
    priceMinor: 0, hours: allWeek("05:30", "22:00"),
    qualities: ["quiet early", "clean", "close by"],
  },
  {
    googlePlaceId: "gp-library", name: "Just Books, HSR Layout", areaId: "area-hsr",
    categories: ["library", "bookshop"], distanceM: 1600, travelTimeS: 480,
    rating: 4.4, reviewCount: 320, reviewSummary: "Small lending library, quiet, membership by month.",
    priceMinor: 0, hours: allWeek("10:00", "20:00"),
    qualities: ["quiet", "books to borrow"],
  },
  {
    googlePlaceId: "gp-grocery", name: "More Supermarket, 24th Main", areaId: "area-hsr",
    categories: ["grocery", "supermarket", "essentials"], distanceM: 600, travelTimeS: 240,
    rating: 4.0, reviewCount: 980, reviewSummary: "Everyday groceries, open late, short queues before noon.",
    priceMinor: null, hours: allWeek("07:00", "23:00"),
    qualities: ["close by", "open late", "lively"],
  },
  {
    googlePlaceId: "gp-pharmacy", name: "Apollo Pharmacy, 27th Main", areaId: "area-hsr",
    categories: ["pharmacy", "essentials"], distanceM: 500, travelTimeS: 200,
    rating: 4.1, reviewCount: 410, reviewSummary: "Open 24 hours, stocks most prescriptions.",
    priceMinor: null, hours: allWeek("00:00", "23:59"),
    qualities: ["open 24 hours", "close by"],
  },
  {
    googlePlaceId: "gp-metro", name: "Silk Board Bus Interchange", areaId: "area-hsr",
    categories: ["transport", "essentials"], distanceM: 2100, travelTimeS: 600,
    rating: 3.6, reviewCount: 2210, reviewSummary: "Main interchange for the south-east. Crowded at peak.",
    priceMinor: null, hours: allWeek("05:00", "23:30"),
    qualities: ["main interchange"],
  },
  {
    googlePlaceId: "gp-salon", name: "Bodycraft, HSR Sector 1", areaId: "area-hsr",
    categories: ["salon", "essentials"], distanceM: 1400, travelTimeS: 420,
    rating: 4.3, reviewCount: 760, reviewSummary: "Appointments needed at weekends.",
    priceMinor: 45000, hours: allWeek("10:00", "20:00"),
    qualities: ["appointments"],
  },
  {
    googlePlaceId: "gp-mall", name: "Forum Mall, Koramangala", areaId: "area-kora",
    categories: ["mall", "shopping"], distanceM: 3400, travelTimeS: 900,
    rating: 4.3, reviewCount: 61200, reviewSummary: "Large mall, busy at weekends.",
    priceMinor: 50000, hours: allWeek("10:00", "22:00"),
    // Present on purpose: the demo account's absolute-no list contains
    // "malls", so this must never appear in its picks. It is the fixture
    // for that rule.
    qualities: ["shops", "food court", "busy", "lively"],
  },
  {
    googlePlaceId: "gp-latenight", name: "Empire, Koramangala", areaId: "area-kora",
    categories: ["restaurant", "late night"], distanceM: 3000, travelTimeS: 840,
    rating: 4.0, reviewCount: 18400, reviewSummary: "Open very late, busy, quick service.",
    priceMinor: 35000, hours: allWeek("11:00", "02:00"),
    qualities: ["open late", "quick"],
  },
];

/* ---------------------------------------------------------- place position --

   Each place's records hold ONE distance: metres from the HSR Layout
   reference point. That is enough to answer "how far is this from HSR" and
   nothing else, so a person searching from another area would otherwise be
   shown HSR's distance under their own area's name — a stated fact that is
   not true (PRD 8.1).

   So a position is derived, once, from the two things the records do hold:
   the recorded distance, and the direction of the place's own neighbourhood.
   Searching from HSR reproduces every recorded distance exactly; searching
   from anywhere else measures from that area's centroid to this point.

   This is the seam where the real system reads a Google Places geometry
   instead, and then this block disappears. */

const REFERENCE_CENTROID = areaById(DISTANCE_REFERENCE_AREA_ID)!.centroid;

/** A stable bearing for a place that sits in the reference area itself, so
    its derived position is deterministic rather than random. */
function bearingWithinReferenceArea(googlePlaceId: string): number {
  let h = 0;
  for (const ch of googlePlaceId) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export const placePosition: Record<string, { lat: number; lng: number }> = Object.fromEntries(
  places.map((pl) => {
    const own = areaById(pl.areaId)?.centroid;
    const bearing =
      own && pl.areaId !== DISTANCE_REFERENCE_AREA_ID
        ? bearingTo(REFERENCE_CENTROID, own)
        : bearingWithinReferenceArea(pl.googlePlaceId);
    return [pl.googlePlaceId, pointAtDistance(REFERENCE_CENTROID, bearing, pl.distanceM)];
  }),
);


/** Which area a place sits in. Ally's own record, not Google's. */
export const placeAreaId = (id: string) => places.find((p) => p.googlePlaceId === id)?.areaId ?? null;

export const placeById = (id: string) => places.find((p) => p.googlePlaceId === id);

/** The ONLY input to a safety flag, and only rows where authorVerified. */
export const placeFlags: PlaceFlag[] = [
  { googlePlaceId: "gp-reading-cafe", userId: "u-priya",  verdict: "safe", atHour: 21, authorVerified: true },
  { googlePlaceId: "gp-reading-cafe", userId: "u-fatima", verdict: "safe", atHour: 22, authorVerified: true },
  { googlePlaceId: "gp-reading-cafe", userId: "u-arjun",  verdict: "safe", atHour: 20, authorVerified: true },
  /* Meera's flag went with Meera (PM 2026-12-03). Rahul keeps the verified
     sample at four, which is the minimum the safety-flag rule counts. */
  { googlePlaceId: "gp-reading-cafe", userId: "u-rahul",  verdict: "safe", atHour: 19, authorVerified: true },
  // Unverified author: present, and deliberately not counted.
  { googlePlaceId: "gp-reading-cafe", userId: "u-sneha",  verdict: "caution", atHour: 23, authorVerified: false },

  { googlePlaceId: "gp-cubbon", userId: "u-priya",  verdict: "safe",    atHour: 7,  authorVerified: true },
  { googlePlaceId: "gp-cubbon", userId: "u-arjun",  verdict: "safe",    atHour: 8,  authorVerified: true },
  { googlePlaceId: "gp-cubbon", userId: "u-fatima", verdict: "caution", atHour: 21, authorVerified: true },

  { googlePlaceId: "gp-latenight", userId: "u-fatima", verdict: "caution", atHour: 1, authorVerified: true },
  { googlePlaceId: "gp-latenight", userId: "u-priya",  verdict: "safe",    atHour: 22, authorVerified: true },

  // Only two verified flags: under the minimum sample, so no flag renders.
  { googlePlaceId: "gp-garden-cafe", userId: "u-priya", verdict: "safe", atHour: 18, authorVerified: true },
  { googlePlaceId: "gp-garden-cafe", userId: "u-arjun", verdict: "safe", atHour: 19, authorVerified: true },
];

export const events: EventItem[] = [
  {
    id: "ev-bookclub", title: "Book club: short stories", areaId: "area-hsr",
    startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    bookingUrl: "https://example.in/events/bookclub", distanceM: 2900,
  },
  {
    id: "ev-walk", title: "Sunday heritage walk, Basavanagudi", areaId: "area-jaya",
    startsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    bookingUrl: "https://example.in/events/heritage-walk", distanceM: 7600,
  },
];

/* --------------------------------------------------------- checked content -- */

const reviewed = daysAgo(20).slice(0, 10);
const reviewDue = new Date(Date.now() + 70 * 86_400_000).toISOString().slice(0, 10);
const reviewOverdue = daysAgo(10).slice(0, 10);

export const contentItems: ContentItem[] = [
  {
    id: "ci-area", cityId: CITY_ID, group: "area", title: "Choose where to live",
    bodyMd: "Pick an area by travel time to your office rather than by distance. Bengaluru traffic makes 8 km feel like 40 minutes at peak. Ask locals what a lane is like after dark before you commit.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: false },
    urgency: 95, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: "Ideally in your first two weeks",
  },
  {
    id: "ci-wifi", cityId: CITY_ID, group: "home", title: "Get Wi-Fi at home",
    bodyMd: "Book a connection with an internet provider that serves your building. Installation usually needs your address proof and takes two to five days.",
    phoneNumbers: ["1800 102 5252 (ACT)", "198 (Airtel)"],
    officialLinks: [{ label: "ACT Fibernet", url: "https://www.actcorp.in" }, { label: "Airtel Broadband", url: "https://www.airtel.in/broadband" }],
    appliesWhen: {}, urgency: 85, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: "Ideally within your first week",
  },
  {
    id: "ci-power", cityId: CITY_ID, group: "home", title: "Open an electricity account",
    bodyMd: "BESCOM supplies electricity in Bengaluru. If you are renting, the account usually stays in the owner's name and you pay through them. Ask who pays and how before you move in.",
    phoneNumbers: ["1912 (BESCOM helpline)"],
    officialLinks: [{ label: "BESCOM", url: "https://bescom.karnataka.gov.in" }],
    appliesWhen: {}, urgency: 80, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-gas", cityId: CITY_ID, group: "home", title: "Get a gas connection",
    bodyMd: "A new domestic LPG connection needs address proof and an ID. A piped connection may already exist in newer buildings, so check before you book a cylinder.",
    phoneNumbers: ["1906 (LPG emergency)"],
    officialLinks: [{ label: "Indane", url: "https://cx.indianoil.in" }],
    appliesWhen: {}, urgency: 70, ownerName: "Content team", lastCheckedAt: reviewOverdue, reviewDueAt: reviewOverdue,
    hint: null,
  },
  {
    id: "ci-sim", cityId: CITY_ID, group: "essentials", title: "Get a local SIM",
    bodyMd: "Take your ID and a passport photo to any operator store. A prepaid SIM is usually active within a few hours. You will need a local address for the verification call.",
    phoneNumbers: [], officialLinks: [], appliesWhen: {},
    urgency: 90, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: "Ideally in your first few days",
  },
  {
    id: "ci-doctor", cityId: CITY_ID, group: "essentials", title: "Find a doctor and pharmacy nearby",
    bodyMd: "Register with a clinic within walking distance before you need one. Most areas have a 24-hour pharmacy; find yours now rather than at 2 am.",
    phoneNumbers: ["108 (ambulance)"], officialLinks: [], appliesWhen: {},
    urgency: 75, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-metro", cityId: CITY_ID, group: "transport", title: "Get a metro card",
    bodyMd: "Namma Metro sells a stored-value card at any station counter. It is cheaper than tokens and saves queuing at peak.",
    phoneNumbers: [], officialLinks: [{ label: "BMRCL", url: "https://english.bmrc.co.in" }],
    appliesWhen: {}, urgency: 60, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-autos", cityId: CITY_ID, group: "transport", title: "Learn the usual auto fares",
    bodyMd: "Autos should run by meter: a minimum for the first 2 km, then per kilometre after that. Many will quote a flat price instead. Knowing the usual fare for your regular trips is the fastest way to stop overpaying.",
    phoneNumbers: [], officialLinks: [], appliesWhen: {},
    urgency: 55, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-frro", cityId: CITY_ID, group: "formalities", title: "Register with the FRRO",
    bodyMd: "If you hold a visa valid for more than 180 days you must register with the Foreigners Regional Registration Office, usually within 14 days of arrival. Book the appointment online before you go.",
    phoneNumbers: [], officialLinks: [{ label: "e-FRRO", url: "https://indianfrro.gov.in/eservices" }],
    appliesWhen: { fromAbroad: true }, urgency: 99, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: "Within 14 days of arriving",
  },
];

/* ------------------------------------------------------- threads and chat -- */

/* The seeded conversations were the newcomer's; they are gone with him.
   A conversation now exists only because a person started one. */
export const threads: Thread[] = [];

export const messages: Message[] = [];

/* The newcomer's settle-in plan, rhythm and survey history are gone with
   the newcomer. A settled local has none of them by default: the plan is
   built when there is one to build, the rhythm when the person taps. */
export const planSteps: { contentItemId: string; status: "done" | "todo" }[] = [];

export const rhythmSlots: RhythmSlot[] = [];

export const rhythmMarks: RhythmMark[] = [];

export const surveyResponses: SurveyResponse[] = [
];

/* Aarav signed up with email, so that one is live. WhatsApp and the calendar
   are not, which is what makes the Home prompt appear. */
/* The demo account signed up with email, so that one is live. WhatsApp and
   the calendar are not, which is what makes the Home prompt appear. */
export const connections: Connections[] = [
  {
    userId: "u-priya",
    whatsapp: { connected: false, numberHint: null, connectedAt: null },
    email: { connected: true, address: "priya@example.in", connectedAt: daysAgo(400) },
    googleCalendar: { connected: false, connectedAt: null },
  },
];

export const checkinSettings: CheckinSettings[] = [
  {
    userId: "u-priya", dailyEnabled: true, weeklyEnabled: true,
    // Must agree with `connections` above: WhatsApp is not connected yet, so
    // it cannot be a live check-in channel.
    preferredTime: "20:30", learnedTime: null, channels: ["email"], pausedUntil: null,
  },
];

/* -------------------------------------------------------------- moderation -- */

/* The seeded report was a newcomer's; gone with her. A report now exists
   only because someone filed one. */
export const reports: Report[] = [];

export const moderationCases: ModerationCase[] = [
  {
    id: "seed-case-2", kind: "id_check", subjectId: "u-sneha", reportId: null,
    urgency: 25, triageReason: "ID submitted, awaiting review.",
    slaDueAt: new Date(Date.now() + 4 * 3_600_000).toISOString(), state: "open", createdAt: hoursAgo(2),
  },
  {
    id: "seed-case-3", kind: "ai_flag", subjectId: "u-vikram", reportId: null,
    urgency: 75, triageReason: "Chat content check blocked two messages in one conversation.",
    slaDueAt: new Date(Date.now() + 30 * 60_000).toISOString(), state: "open", createdAt: hoursAgo(5.5),
  },
];

/** Two previous requests, so Home has a history and a latest question. */
export const seedRequests = [
  {
    id: "r-seed-safety", kind: "ask_locals" as const, questionText: "Is 4th Street safe at night?",
    areaId: "area-kora", status: "notifying" as const, createdAt: hoursAgo(27),
  },
  {
    id: "r-seed-housing", kind: "housing" as const, questionText: "A 1 BHK near my office, furnished",
    areaId: "area-hsr", status: "notifying" as const, createdAt: daysAgo(6),
  },
  {
    id: "r-seed-sim", kind: "fact" as const, questionText: "Where can I get a SIM card?",
    areaId: "area-hsr", status: "answered" as const, createdAt: daysAgo(9),
  },
];

export const seedNotifications = [
  { requestId: "r-seed-safety", helperIds: ["u-fatima", "u-sneha", "u-arjun"] },
  { requestId: "r-seed-housing", helperIds: ["u-rahul"] },
];

export const TODAY = () => now().toISOString().slice(0, 10);
