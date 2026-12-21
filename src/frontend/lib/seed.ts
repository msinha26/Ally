/* ===========================================================================
   Seed data - Bengaluru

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
/** The point every recorded place distance is measured from. */
/* ------------------------------------------------------------------ users -- */

const base = {
  cityId: CITY_ID,
  accountFlags: [] as User["accountFlags"],
  staffRole: null as User["staffRole"],
  /** Nobody has moved their search area yet, so everyone searches from home. */
  searchAreaId: null as string | null,
  searchAreaName: null as string | null,
  searchLandmark: null as string | null,
  searchOrigin: null as "area" | "landmark" | "position" | null,
  searchSeq: 0,
};

/* The demo credentials. Shown on the login screen, because a build whose
   seeded state cannot be reached is a build nobody can review. Both seeded
   accounts use it; the real system has no such thing. */
export const DEMO_PASSWORD = "ally-demo-password";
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
    homeAreaName: null, anchorAreaName: null,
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
    homeAreaName: null, anchorAreaName: null,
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
    homeAreaName: null, anchorAreaName: null,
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
    homeAreaName: null, anchorAreaName: null,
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
    homeAreaName: null, anchorAreaName: null,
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
    homeAreaName: null, anchorAreaName: null,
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
    homeAreaName: null, anchorAreaName: null,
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

/* PM request 2026-12-03: all newcomer seed data removed - a newcomer
   exists only through a real signup and onboarding. The demo account is a
   SETTLED local, so nothing on any screen pretends a newcomer said it. */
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
   newcomer. The demo account (a settled local) carries a settled profile -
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
   shown HSR's distance under their own area's name - a stated fact that is
   not true (PRD 8.1).

   So a position is derived, once, from the two things the records do hold:
   the recorded distance, and the direction of the place's own neighbourhood.
   Searching from HSR reproduces every recorded distance exactly; searching
   from anywhere else measures from that area's centroid to this point.

   This is the seam where the real system reads a Google Places geometry
   instead, and then this block disappears. */

/* The reference area the test fixture's positions are derived from.
   NOT exported: nothing outside this fixture may depend on it. */
const DISTANCE_REFERENCE_AREA_ID = "area-hsr";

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
/** The ONLY input to a safety flag, and only rows where authorVerified. */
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
  /* PM feedback 2026-12-07, verbatim: "come up with a list of settle in
     things to do in a city when you have moved in and show it in the
     sequence of when those items have to be looked into. For example,
     housing becomes the first thing. If housing becomes the first thing,
     then obviously showing movie theater, where the theater for plays are,
     is the secondary thing. Firstly, house. Now, after house, what? ...
     stores nearby, essential stores, grocery stores, medical stores,
     hospital. Then it could be salons, apparel, garment store, everyday
     item store. Or it could also be certain malls. Then it could be
     eateries and cafes and, you know, parks."

     So the array below IS the sequence: housing, then home setup, then
     essential stores and medical, then everyday and personal, then food
     and free time, then getting around, then formalities. planView sorts
     each group by the step's position, which is this array's order.

     And every item that depends on WHERE the person lives (PM, verbatim:
     "if the user has not found the place yet to stay, then in that case,
     asking him to find pharmacy store, MetroCard is not required because
     it depends upon where the user is choosing to live") carries
     appliesWhen: { hasPlace: true }: it appears only once a place is
     found. The one item that never depends on it - choosing the place -
     shows while there is none.

     PM 2026-12-09, verbatim: "Remove seeded data - Bangalore. Always
     inform about the city the user has moved to. Fetch data about the
     city from latest credible sources only considering today's date".
     So these items are SKELETONS, not content: no city's providers,
     helplines, operators or dates live here any more (the Bengaluru
     specifics - BESCOM, Namma Metro, ACT Fibernet, "Getting around
     Bengaluru" - are gone). The words the plan shows for a real person
     are fetched for THEIR city as of TODAY (lib/planContent.ts, kept
     per day in the store); what remains here is the sequence, the
     conditions and city-agnostic wording that is true in any Indian
     city, used as the offline fallback exactly as the deterministic
     composition backs the profile writer. */
  {
    id: "ci-area", cityId: CITY_ID, group: "area", title: "Choose where to live",
    bodyMd: "Pick an area by travel time to your office rather than by distance: in a big city a few kilometres can still take most of an hour at peak. Ask locals what a lane is like after dark before you commit.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: false },
    urgency: 95, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewOverdue,
    hint: "Ideally in your first two weeks",
  },
  {
    id: "ci-wifi", cityId: CITY_ID, group: "home", title: "Get Wi-Fi at home",
    bodyMd: "Book a connection with an internet provider that serves your building. Installation usually needs your address proof and takes two to five days.",
    phoneNumbers: [], officialLinks: [],
    appliesWhen: { hasPlace: true }, urgency: 85, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: "Ideally within your first week",
  },
  {
    id: "ci-power", cityId: CITY_ID, group: "home", title: "Open an electricity account",
    bodyMd: "Electricity for your new home comes from the city's distribution company. If you are renting, the account usually stays in the owner's name and you pay through them. Ask who pays and how before you move in.",
    phoneNumbers: [],
    officialLinks: [],
    appliesWhen: { hasPlace: true }, urgency: 80, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: null,
  },
  {
    id: "ci-gas", cityId: CITY_ID, group: "home", title: "Get a gas connection",
    bodyMd: "A new domestic LPG connection needs address proof and an ID. A piped connection may already exist in newer buildings, so check before you book a cylinder.",
    phoneNumbers: ["1906 (LPG emergency)"],
    officialLinks: [{ label: "Indane", url: "https://cx.indianoil.in" }],
    appliesWhen: { hasPlace: true }, urgency: 70, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-grocery", cityId: CITY_ID, group: "essentials", title: "Find a grocery store nearby",
    bodyMd: "The first errand is a grocery run: find the store you will actually walk to, and the one that stays open late. Most neighbourhoods also have a vegetable vendor on the same street.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 88, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue,
    hint: "Your first few days",
  },
  {
    id: "ci-doctor", cityId: CITY_ID, group: "essentials", title: "Find medical store nearby",
    bodyMd: "Register with a clinic within walking distance before you need one. Most areas have a 24-hour medical store; find yours now rather than at 2 am.",
    phoneNumbers: ["108 (ambulance)"], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 75, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-hospital", cityId: CITY_ID, group: "essentials", title: "Know your nearest hospital",
    bodyMd: "Find the closest hospital with an emergency room before you need it, and check how long it takes at the hour you would actually go. Save the address in your phone.",
    phoneNumbers: ["108 (ambulance)"], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 74, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-household", cityId: CITY_ID, group: "everyday", title: "Find an everyday-items store",
    bodyMd: "Cleaning supplies, utensils, a bucket, a doormat: the everyday things a new place never has. The neighbourhood general store usually carries most of it.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 65, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-salon", cityId: CITY_ID, group: "everyday", title: "Find a salon nearby",
    bodyMd: "Find the salon you will actually go back to: the one close enough to walk to for a haircut without booking ahead.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 60, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-apparel", cityId: CITY_ID, group: "everyday", title: "Find apparel stores or a mall nearby",
    bodyMd: "Garment stores for the everyday kind of shopping, and which mall is on your route when you need the bigger one. Malls also double as an escape from the heat.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 55, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-eateries", cityId: CITY_ID, group: "leisure", title: "Find eateries you like nearby",
    bodyMd: "The quick-bite place, the tiffin option, the delivery apps that reach your street: the food you will actually eat on a Tuesday, not the special-occasion list.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 50, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-parks", cityId: CITY_ID, group: "leisure", title: "Find cafes and parks nearby",
    bodyMd: "A cafe with a table you can sit at, and a park for the mornings you want open air. These are the places that turn a postcode into a neighbourhood.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 45, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  {
    id: "ci-theatre", cityId: CITY_ID, group: "leisure", title: "Find movie theatres and play houses",
    bodyMd: "The cinema on your side of the city, and where the plays are staged. Book apps show both; the theatre itself is the part worth knowing the way to.",
    phoneNumbers: [], officialLinks: [], appliesWhen: { hasPlace: true },
    urgency: 40, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  /* PM feedback 2026-12-07 on fares, verbatim: "rather than telling the
     user that you have to find the rates, that depends upon which area he
     is staying ... it depends upon if he is taking Ola, Uber. Then in that
     case, it will depend upon the peak hour ... Only if certain cabs ...
     go by a meter, then in that case, we can say the meter reading is
     this ... we can just mention in a section pertaining to travel that
     the mode of transport ... which is available ... you have to find the
     latest information. If Ola is used, If Uber is used, if Rapido is
     used, if Namayat is used in that area ... you can say that in case
     those taxis are used ... which go by a meter, then normally this is
     the rate per kilometer ... this should be just an information in the
     settle in. It's not a plan." So: information, never a task. */
  {
    id: "ci-getting-around", cityId: CITY_ID, group: "transport", title: "Getting around the city",
    bodyMd: "App cabs and autos - Ola, Uber and Rapido among them - run in most cities, and some cities have their own. Their fares are set by the app and change with demand: at peak hours you pay more, so the estimate you see on the app before you book is the latest information there is, and there is no fixed rate to look up. Autos and meter taxis run at a rate per kilometre fixed by the state transport authority (a minimum for the first stretch, then per km); ask the driver to run by meter, and the rate card the driver carries names it. This is information, not a to-do: nothing here to tick off.",
    phoneNumbers: [], officialLinks: [], appliesWhen: {},
    urgency: 0, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
    informational: true,
  },
  {
    id: "ci-metro", cityId: CITY_ID, group: "transport", title: "Get a metro card",
    bodyMd: "If the city has a metro, its stations sell a stored-value card at any counter. It is cheaper than tokens and saves queuing at peak.",
    phoneNumbers: [], officialLinks: [],
    appliesWhen: { hasPlace: true }, urgency: 60, ownerName: "Content team", lastCheckedAt: reviewed, reviewDueAt: reviewDue, hint: null,
  },
  /* The SIM step is gone and must never come back (PM feedback 2026-12-07,
     verbatim: "if the user is moving from one state to another, he will
     never need a new SIM. That suggestion should never be given.") A
     number works everywhere in India; a new one is never a settle-in step. */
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
/* The newcomer's settle-in plan, rhythm and survey history are gone with
   the newcomer. A settled local has none of them by default: the plan is
   built when there is one to build, the rhythm when the person taps. */
/* Aarav signed up with email, so that one is live. WhatsApp and the calendar
   are not, which is what makes the Home prompt appear. */
/* The demo account signed up with email, so that one is live. WhatsApp and
   the calendar are not, which is what makes the Home prompt appear. */
/* -------------------------------------------------------------- moderation -- */

/* The seeded report was a newcomer's; gone with her. A report now exists
   only because someone filed one. */
/* PM 2026-12-16: NO seeded chats, threads, messages or requests ANYWHERE.
   A conversation exists only because a person started one (PM rule
   2026-12-03: real customer data, no test data). */
export const TODAY = () => now().toISOString().slice(0, 10);
