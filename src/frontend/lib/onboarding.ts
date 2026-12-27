/* ===========================================================================
   The onboarding question catalogue.

   In its own module rather than inside the page, so the flow logic can be
   tested: which questions apply, in what order, for a given set of answers.
   The page only renders it.

   THE SHAPE OF THIS FLOW

   One rich answer early, then everything it already covered is skipped. "Tell
   us something about yourself" sits at question 3, right after Ally knows who
   you are and whether you are new here, and it tells you what to cover. Each
   later question about your week, your food or how you meet people is asked
   ONLY if that answer did not already cover it, so someone who writes a full
   paragraph answers six questions at once and never sees them.

   DIVERGENCE FROM R-03, recorded deliberately

   R-03 says "every question skippable". Five are mandatory here: name, new or
   settled, where you moved from, when you arrived, and tell us about yourself.
   Ally cannot produce one useful suggestion without them - the day count, the
   30/60/90 clock, the plan, every distance rule and the whole personalisation
   layer depend on them. This is a PM decision taken after R-03 was written.
   The PRD and docs/specs/onboarding-and-profile.md both need updating to
   match. The drop-out risk R-03 guards against is carried by keeping the
   mandatory set to five, putting them first, and making the fifth one the
   question that removes the most work later.
   =========================================================================== */

import { CITY_OPTIONS, UNION_TERRITORIES } from "./cities.ts";
import { BASELINE_STATE_CITIES } from "./stateCitiesBaseline.ts";
import { baselineCitiesForStateLabel } from "./stateCities.ts";

export type QType =
  | "text" | "long" | "choice" | "boolean" | "money" | "tags"
  | "area" | "time" | "multi" | "place"
  /* A state → city cascade (PM request 2026-12-03): the state is picked
     first, then the city from that state's. What is STORED is the city
     name, exactly as before - the state is a way to reach it, not an
     answer in itself. */
  | "state-city";
export type Answers = Record<string, string>;

export interface Question {
  key: string;
  group: "essential" | "you" | "situation" | "private" | "preferences" | "helping";
  prompt: string;
  help?: string;
  type: QType;
  options?: string[];
  optionsFor?: (a: Answers) => string[];
  voice?: boolean;
  /** Cannot be skipped. See the divergence note above. */
  mandatory?: boolean;
  /** Choosing one of these options demands a written detail before Next is
      enabled. A single option (the old shape, moved_reason's "Something
      else") or, for a multi question, any of a list (occupation: any
      working pick shows the exact-work detail). */
  needsDetailWhen?: string | string[];
  detailPrompt?: string;
  detailHelp?: string;
  /** When set, the detail is stored under its own key (occupation's
      exact-work detail is stored as the profession FIELD), so the main
      answer stays plain and the Profile rows keep their own columns.
      Without it the detail is merged into the answer with " - ". */
  detailKey?: string;
  /* `appliesWhen` is DELETED (PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER")): no branch rule decided which question
     shows. Every question is in the flow for everyone; only the AI
     review of an answer (/api/clarify) may name one as already answered
     or irrelevant, and until it does the question keeps its place. */  privateNote?: boolean;
  /** The chips are starting points, and the person's own words go beside
      them: a multi-select question with this flag renders a type-your-own
      box under the chips, and anything typed in joins the selection as it
      is, verbatim - typed answers always win, exactly as the "looking for"
      question always worked. Only for questions where a real answer can
      honestly fall outside the list: cuisines and preferences, languages.
      Never for questions whose options are a contract the app depends on
      (areas, personality types, occupation labels). */
  allowCustom?: boolean;
  /** PM rule 2026-12-08, verbatim: "User MUST not be allowed to select
      mutually exclusive descriptions. e.g student cant be retired."
      On a multi question with this flag the options are ONE-OF, not
      some-of: tapping a chip selects it and deselects every other chip,
      because the options describe one life situation at a time - a
      person cannot be a Student AND Retired, or a Working professional
      AND Currently not working. The stored answer is a single value.
      Only for questions whose options are mutually exclusive by their
      meaning (occupation); never for a question where honest answers
      combine (languages, cuisines, preferences). */
  exclusive?: boolean;
  /** A hard rule on the answer, in the person's words when it fails. The
      page shows the message and keeps Next disabled until it passes. */
  validate?: (value: string) => string | null;
  /** The prompt can depend on an earlier answer - the office question is
      worded for a student, a homemaker's spouse, or whoever fits. */
  promptFor?: (a: Answers) => string;
  /** Another question's key asked ON THIS SCREEN, above this question:
      two prompts, two answers, one card (PM request 2026-12-03: the
      destination city is asked on the move-from screen, never on a
      screen of its own when a move is being described). The paired
      question keeps its own place in the catalogue: when this question
      is not in the flow (the person is settled, or the reading covered
      the move), the paired question is asked on its own screen, so it
      is never lost and never asked twice. */
  asksAlongside?: string;
}

/** A money answer is whole rupees: digits only, no decimals, no symbols.
    ₹ figures with anything else are refused, so what is stored is a number. */
export const MONEY_RE = /^[1-9]\d{0,6}$/;

export const MONEY_ERROR = "Whole rupees only - numbers, no letters, symbols or decimals.";

/** Personality types, as a person would describe themselves, each with an
    example of what it looks like. Multi-select: one label never fits. */
/* PM 2026-12-17: personality types must be EXHAUSTIVE and MUTUALLY
   EXCLUSIVE, with no duplicates. The old list had three overlapping
   "reserved" chips (quiet/thoughtful, slow to warm up, introvert with
   exceptions) describing the same person. Now: ONE 4-point social scale
   (each point excludes the others, together they cover everyone), plus
   one pace dimension (planner vs spontaneous - exclusive) and one role
   (helper). A test pins uniqueness and coverage. */
export const PERSONALITY_TYPES = [
  /* social scale - mutually exclusive, exhaustive */
  "Quiet and reserved - I recharge alone, and small groups suit me",
  "Slow to warm up - I watch first, and join in once I'm comfortable",
  "Easygoing and balanced - I am just as happy alone as with people, whatever the day calls for",
  "Social and outgoing - I make friends anywhere, and crowds give me energy",
  /* pace - mutually exclusive */
  "The planner - I like knowing what's next",
  "The spontaneous one - I decide on the way there",
  /* role */
  "The helper - I like being useful to the people around me",
];

/** Eating preferences, multi-select: what someone eats, what they drink,
    and the kinds of food they reach for. */
export const EATING_PREFERENCES = [
  "Veg only",
  "Eggitarian",
  "Chicken and fish, no red meat",
  "Non-veg, red meat too",
  "Coffee lover",
  "Tea lover",
  "Green tea",
  "Black coffee",
  "North Indian",
  "South Indian",
  "American",
  "Mexican",
  "Thai",
  "Continental",
  "Jain food",
];

/** The separator for a multi-select answer in storage. Never ", " - an
    option may itself contain one. */
export const MULTI_SEP = " | ";

export const joinedMulti = (selected: string[]) => selected.join(MULTI_SEP);

export const IS_NEW_YES = "Yes, I'm new here";
export const IS_NEW_NO = "No, I've been living here a while";

const isNew = (a: Answers) => a.is_new === IS_NEW_YES;

/* ------------------------------------------------- name and place rules --- */

/** Letters only - no digits, no symbols. Spaces between words are fine,
    because names are more than one word; a trailing space is not. */
export const NAME_RE = /^[A-Za-z]+(?:[ ][A-Za-z]+)*$/;

export const NAME_ERROR = "Please enter a valid name - letters only, no numbers or symbols.";

/** Where people move from: the city and state, picked from a list so the
    name of the place is one Ally can actually validate and show. In the
    shipped product this list is served by the Places API; here it is fixed,
    with the same contract: what is stored is a real place, spelled one way. */
/** Someone planning a move: they answer onboarding BEFORE the train ride.
 *  The arrival question's "not arrived yet" option - the one answer that
 *  must never become a counted-from date. */
export const NOT_ARRIVED_YET = "Not arrived yet";

export const MOVE_FROM_CITIES: { city: string; state: string }[] = [
  { city: "Mumbai", state: "Maharashtra" },
  { city: "Pune", state: "Maharashtra" },
  { city: "Nagpur", state: "Maharashtra" },
  { city: "Nashik", state: "Maharashtra" },
  { city: "Thane", state: "Maharashtra" },
  { city: "Aurangabad", state: "Maharashtra" },
  { city: "Solapur", state: "Maharashtra" },
  { city: "Kolhapur", state: "Maharashtra" },
  { city: "Amravati", state: "Maharashtra" },
  { city: "Navi Mumbai", state: "Maharashtra" },
  { city: "Kalyan Dombivli", state: "Maharashtra" },
  { city: "Sangli", state: "Maharashtra" },
  { city: "Jalgaon", state: "Maharashtra" },
  { city: "Akola", state: "Maharashtra" },
  { city: "Latur", state: "Maharashtra" },
  { city: "Dhule", state: "Maharashtra" },
  { city: "Ahmednagar", state: "Maharashtra" },
  { city: "Chandrapur", state: "Maharashtra" },
  { city: "Parbhani", state: "Maharashtra" },
  { city: "Satara", state: "Maharashtra" },
  { city: "Ichalkaranji", state: "Maharashtra" },
  { city: "Malegaon", state: "Maharashtra" },
  { city: "Delhi", state: "Delhi" },
  { city: "Gurugram", state: "Haryana" },
  { city: "Faridabad", state: "Haryana" },
  { city: "Panipat", state: "Haryana" },
  { city: "Ambala", state: "Haryana" },
  { city: "Rohtak", state: "Haryana" },
  { city: "Hisar", state: "Haryana" },
  { city: "Karnal", state: "Haryana" },
  { city: "Sonipat", state: "Haryana" },
  { city: "Panchkula", state: "Haryana" },
  { city: "Bhiwani", state: "Haryana" },
  { city: "Sirsa", state: "Haryana" },
  { city: "Bahadurgarh", state: "Haryana" },
  { city: "Jind", state: "Haryana" },
  { city: "Kaithal", state: "Haryana" },
  { city: "Rewari", state: "Haryana" },
  { city: "Palwal", state: "Haryana" },
  { city: "Kurukshetra", state: "Haryana" },
  { city: "Noida", state: "Uttar Pradesh" },
  { city: "Greater Noida", state: "Uttar Pradesh" },
  { city: "Lucknow", state: "Uttar Pradesh" },
  { city: "Kanpur", state: "Uttar Pradesh" },
  { city: "Varanasi", state: "Uttar Pradesh" },
  { city: "Agra", state: "Uttar Pradesh" },
  { city: "Meerut", state: "Uttar Pradesh" },
  { city: "Ghaziabad", state: "Uttar Pradesh" },
  { city: "Prayagraj", state: "Uttar Pradesh" },
  { city: "Bareilly", state: "Uttar Pradesh" },
  { city: "Aligarh", state: "Uttar Pradesh" },
  { city: "Moradabad", state: "Uttar Pradesh" },
  { city: "Saharanpur", state: "Uttar Pradesh" },
  { city: "Gorakhpur", state: "Uttar Pradesh" },
  { city: "Firozabad", state: "Uttar Pradesh" },
  { city: "Jhansi", state: "Uttar Pradesh" },
  { city: "Muzaffarnagar", state: "Uttar Pradesh" },
  { city: "Mathura", state: "Uttar Pradesh" },
  { city: "Rampur", state: "Uttar Pradesh" },
  { city: "Shahjahanpur", state: "Uttar Pradesh" },
  { city: "Farrukhabad", state: "Uttar Pradesh" },
  { city: "Hapur", state: "Uttar Pradesh" },
  { city: "Etawah", state: "Uttar Pradesh" },
  { city: "Mirzapur", state: "Uttar Pradesh" },
  { city: "Bulandshahr", state: "Uttar Pradesh" },
  { city: "Sambhal", state: "Uttar Pradesh" },
  { city: "Amroha", state: "Uttar Pradesh" },
  { city: "Raebareli", state: "Uttar Pradesh" },
  { city: "Orai", state: "Uttar Pradesh" },
  { city: "Sitapur", state: "Uttar Pradesh" },
  { city: "Banda", state: "Uttar Pradesh" },
  { city: "Jaunpur", state: "Uttar Pradesh" },
  { city: "Azamgarh", state: "Uttar Pradesh" },
  { city: "Badaun", state: "Uttar Pradesh" },
  { city: "Gonda", state: "Uttar Pradesh" },
  { city: "Unnao", state: "Uttar Pradesh" },
  { city: "Khurja", state: "Uttar Pradesh" },
  { city: "Modinagar", state: "Uttar Pradesh" },
  { city: "Vrindavan", state: "Uttar Pradesh" },
  { city: "Jaipur", state: "Rajasthan" },
  { city: "Udaipur", state: "Rajasthan" },
  { city: "Jodhpur", state: "Rajasthan" },
  { city: "Kota", state: "Rajasthan" },
  { city: "Bikaner", state: "Rajasthan" },
  { city: "Ajmer", state: "Rajasthan" },
  { city: "Bhilwara", state: "Rajasthan" },
  { city: "Alwar", state: "Rajasthan" },
  { city: "Bharatpur", state: "Rajasthan" },
  { city: "Sikar", state: "Rajasthan" },
  { city: "Pali", state: "Rajasthan" },
  { city: "Sri Ganganagar", state: "Rajasthan" },
  { city: "Kishangarh", state: "Rajasthan" },
  { city: "Tonk", state: "Rajasthan" },
  { city: "Beawar", state: "Rajasthan" },
  { city: "Dhaulpur", state: "Rajasthan" },
  { city: "Banswara", state: "Rajasthan" },
  { city: "Churu", state: "Rajasthan" },
  { city: "Jhunjhunu", state: "Rajasthan" },
  { city: "Jaisalmer", state: "Rajasthan" },
  { city: "Barmer", state: "Rajasthan" },
  { city: "Kolkata", state: "West Bengal" },
  { city: "Howrah", state: "West Bengal" },
  { city: "Durgapur", state: "West Bengal" },
  { city: "Asansol", state: "West Bengal" },
  { city: "Siliguri", state: "West Bengal" },
  { city: "Bardhaman", state: "West Bengal" },
  { city: "Malda", state: "West Bengal" },
  { city: "Baharampur", state: "West Bengal" },
  { city: "Habra", state: "West Bengal" },
  { city: "Kharagpur", state: "West Bengal" },
  { city: "Shantipur", state: "West Bengal" },
  { city: "Darjeeling", state: "West Bengal" },
  { city: "Purulia", state: "West Bengal" },
  { city: "Bankura", state: "West Bengal" },
  { city: "Medinipur", state: "West Bengal" },
  { city: "Jalpaiguri", state: "West Bengal" },
  { city: "Ranaghat", state: "West Bengal" },
  { city: "Bolpur", state: "West Bengal" },
  { city: "Cooch Behar", state: "West Bengal" },
  { city: "Nabadwip", state: "West Bengal" },
  { city: "Chennai", state: "Tamil Nadu" },
  { city: "Coimbatore", state: "Tamil Nadu" },
  { city: "Madurai", state: "Tamil Nadu" },
  { city: "Tiruchirappalli", state: "Tamil Nadu" },
  { city: "Salem", state: "Tamil Nadu" },
  { city: "Tirunelveli", state: "Tamil Nadu" },
  { city: "Tiruppur", state: "Tamil Nadu" },
  { city: "Erode", state: "Tamil Nadu" },
  { city: "Vellore", state: "Tamil Nadu" },
  { city: "Thoothukudi", state: "Tamil Nadu" },
  { city: "Dindigul", state: "Tamil Nadu" },
  { city: "Thanjavur", state: "Tamil Nadu" },
  { city: "Ranipet", state: "Tamil Nadu" },
  { city: "Sivakasi", state: "Tamil Nadu" },
  { city: "Karur", state: "Tamil Nadu" },
  { city: "Udhagamandalam", state: "Tamil Nadu" },
  { city: "Hosur", state: "Tamil Nadu" },
  { city: "Nagercoil", state: "Tamil Nadu" },
  { city: "Kanchipuram", state: "Tamil Nadu" },
  { city: "Kumbakonam", state: "Tamil Nadu" },
  { city: "Cuddalore", state: "Tamil Nadu" },
  { city: "Tiruvannamalai", state: "Tamil Nadu" },
  { city: "Pollachi", state: "Tamil Nadu" },
  { city: "Rajapalayam", state: "Tamil Nadu" },
  { city: "Ambattur", state: "Tamil Nadu" },
  { city: "Avadi", state: "Tamil Nadu" },
  { city: "Pudukkottai", state: "Tamil Nadu" },
  { city: "Neyveli", state: "Tamil Nadu" },
  { city: "Nagapattinam", state: "Tamil Nadu" },
  { city: "Hyderabad", state: "Telangana" },
  { city: "Secunderabad", state: "Telangana" },
  { city: "Warangal", state: "Telangana" },
  { city: "Nizamabad", state: "Telangana" },
  { city: "Karimnagar", state: "Telangana" },
  { city: "Ramagundam", state: "Telangana" },
  { city: "Khammam", state: "Telangana" },
  { city: "Mahbubnagar", state: "Telangana" },
  { city: "Nalgonda", state: "Telangana" },
  { city: "Adilabad", state: "Telangana" },
  { city: "Suryapet", state: "Telangana" },
  { city: "Miryalaguda", state: "Telangana" },
  { city: "Tandur", state: "Telangana" },
  { city: "Siddipet", state: "Telangana" },
  { city: "Mancherial", state: "Telangana" },
  { city: "Jagtial", state: "Telangana" },
  { city: "Kamareddy", state: "Telangana" },
  { city: "Visakhapatnam", state: "Andhra Pradesh" },
  { city: "Vijayawada", state: "Andhra Pradesh" },
  { city: "Guntur", state: "Andhra Pradesh" },
  { city: "Nellore", state: "Andhra Pradesh" },
  { city: "Kurnool", state: "Andhra Pradesh" },
  { city: "Kadapa", state: "Andhra Pradesh" },
  { city: "Rajahmundry", state: "Andhra Pradesh" },
  { city: "Kakinada", state: "Andhra Pradesh" },
  { city: "Tirupati", state: "Andhra Pradesh" },
  { city: "Anantapur", state: "Andhra Pradesh" },
  { city: "Eluru", state: "Andhra Pradesh" },
  { city: "Ongole", state: "Andhra Pradesh" },
  { city: "Nandyal", state: "Andhra Pradesh" },
  { city: "Machilipatnam", state: "Andhra Pradesh" },
  { city: "Chittoor", state: "Andhra Pradesh" },
  { city: "Hindupur", state: "Andhra Pradesh" },
  { city: "Proddatur", state: "Andhra Pradesh" },
  { city: "Tenali", state: "Andhra Pradesh" },
  { city: "Srikakulam", state: "Andhra Pradesh" },
  { city: "Vizianagaram", state: "Andhra Pradesh" },
  { city: "Amaravati", state: "Andhra Pradesh" },
  { city: "Kochi", state: "Kerala" },
  { city: "Thiruvananthapuram", state: "Kerala" },
  { city: "Kozhikode", state: "Kerala" },
  { city: "Kollam", state: "Kerala" },
  { city: "Thrissur", state: "Kerala" },
  { city: "Alappuzha", state: "Kerala" },
  { city: "Palakkad", state: "Kerala" },
  { city: "Kannur", state: "Kerala" },
  { city: "Kottayam", state: "Kerala" },
  { city: "Malappuram", state: "Kerala" },
  { city: "Thiruvalla", state: "Kerala" },
  { city: "Kasaragod", state: "Kerala" },
  { city: "Aluva", state: "Kerala" },
  { city: "Changanassery", state: "Kerala" },
  { city: "Pathanamthitta", state: "Kerala" },
  { city: "Tirur", state: "Kerala" },
  { city: "Ponnani", state: "Kerala" },
  { city: "Manjeri", state: "Kerala" },
  { city: "Perinthalmanna", state: "Kerala" },
  { city: "Kayamkulam", state: "Kerala" },
  { city: "Nedumangad", state: "Kerala" },
  { city: "Bengaluru", state: "Karnataka" },
  { city: "Mangaluru", state: "Karnataka" },
  { city: "Mysuru", state: "Karnataka" },
  { city: "Hubballi", state: "Karnataka" },
  { city: "Belagavi", state: "Karnataka" },
  { city: "Kalaburagi", state: "Karnataka" },
  { city: "Davangere", state: "Karnataka" },
  { city: "Ballari", state: "Karnataka" },
  { city: "Vijayapura", state: "Karnataka" },
  { city: "Shivamogga", state: "Karnataka" },
  { city: "Tumakuru", state: "Karnataka" },
  { city: "Raichur", state: "Karnataka" },
  { city: "Bidar", state: "Karnataka" },
  { city: "Hosapete", state: "Karnataka" },
  { city: "Hassan", state: "Karnataka" },
  { city: "Gadag", state: "Karnataka" },
  { city: "Udupi", state: "Karnataka" },
  { city: "Chitradurga", state: "Karnataka" },
  { city: "Kolar", state: "Karnataka" },
  { city: "Mandya", state: "Karnataka" },
  { city: "Dharwad", state: "Karnataka" },
  { city: "Chikkamagaluru", state: "Karnataka" },
  { city: "Ramanagara", state: "Karnataka" },
  { city: "Yadgir", state: "Karnataka" },
  { city: "Haveri", state: "Karnataka" },
  { city: "Bagalkot", state: "Karnataka" },
  { city: "Robertsonpet", state: "Karnataka" },
  { city: "Ahmedabad", state: "Gujarat" },
  { city: "Surat", state: "Gujarat" },
  { city: "Vadodara", state: "Gujarat" },
  { city: "Rajkot", state: "Gujarat" },
  { city: "Bhavnagar", state: "Gujarat" },
  { city: "Jamnagar", state: "Gujarat" },
  { city: "Junagadh", state: "Gujarat" },
  { city: "Gandhinagar", state: "Gujarat" },
  { city: "Anand", state: "Gujarat" },
  { city: "Navsari", state: "Gujarat" },
  { city: "Morbi", state: "Gujarat" },
  { city: "Nadiad", state: "Gujarat" },
  { city: "Surendranagar", state: "Gujarat" },
  { city: "Bharuch", state: "Gujarat" },
  { city: "Mehsana", state: "Gujarat" },
  { city: "Bhuj", state: "Gujarat" },
  { city: "Porbandar", state: "Gujarat" },
  { city: "Palanpur", state: "Gujarat" },
  { city: "Valsad", state: "Gujarat" },
  { city: "Veraval", state: "Gujarat" },
  { city: "Godhra", state: "Gujarat" },
  { city: "Patan", state: "Gujarat" },
  { city: "Botad", state: "Gujarat" },
  { city: "Amreli", state: "Gujarat" },
  { city: "Deesa", state: "Gujarat" },
  { city: "Indore", state: "Madhya Pradesh" },
  { city: "Bhopal", state: "Madhya Pradesh" },
  { city: "Jabalpur", state: "Madhya Pradesh" },
  { city: "Gwalior", state: "Madhya Pradesh" },
  { city: "Ujjain", state: "Madhya Pradesh" },
  { city: "Sagar", state: "Madhya Pradesh" },
  { city: "Dewas", state: "Madhya Pradesh" },
  { city: "Ratlam", state: "Madhya Pradesh" },
  { city: "Satna", state: "Madhya Pradesh" },
  { city: "Rewa", state: "Madhya Pradesh" },
  { city: "Katni", state: "Madhya Pradesh" },
  { city: "Singrauli", state: "Madhya Pradesh" },
  { city: "Burhanpur", state: "Madhya Pradesh" },
  { city: "Khandwa", state: "Madhya Pradesh" },
  { city: "Morena", state: "Madhya Pradesh" },
  { city: "Chhindwara", state: "Madhya Pradesh" },
  { city: "Bhind", state: "Madhya Pradesh" },
  { city: "Vidisha", state: "Madhya Pradesh" },
  { city: "Shivpuri", state: "Madhya Pradesh" },
  { city: "Mandsaur", state: "Madhya Pradesh" },
  { city: "Neemuch", state: "Madhya Pradesh" },
  { city: "Chhatarpur", state: "Madhya Pradesh" },
  { city: "Damoh", state: "Madhya Pradesh" },
  { city: "Guna", state: "Madhya Pradesh" },
  { city: "Itarsi", state: "Madhya Pradesh" },
  { city: "Sehore", state: "Madhya Pradesh" },
  { city: "Khargone", state: "Madhya Pradesh" },
  { city: "Seoni", state: "Madhya Pradesh" },
  { city: "Betul", state: "Madhya Pradesh" },
  { city: "Patna", state: "Bihar" },
  { city: "Gaya", state: "Bihar" },
  { city: "Bhagalpur", state: "Bihar" },
  { city: "Muzaffarpur", state: "Bihar" },
  { city: "Darbhanga", state: "Bihar" },
  { city: "Purnia", state: "Bihar" },
  { city: "Chhapra", state: "Bihar" },
  { city: "Siwan", state: "Bihar" },
  { city: "Bihar Sharif", state: "Bihar" },
  { city: "Arrah", state: "Bihar" },
  { city: "Begusarai", state: "Bihar" },
  { city: "Katihar", state: "Bihar" },
  { city: "Danapur", state: "Bihar" },
  { city: "Sasaram", state: "Bihar" },
  { city: "Hajipur", state: "Bihar" },
  { city: "Dehri", state: "Bihar" },
  { city: "Jamalpur", state: "Bihar" },
  { city: "Motihari", state: "Bihar" },
  { city: "Munger", state: "Bihar" },
  { city: "Kishanganj", state: "Bihar" },
  { city: "Lakhisarai", state: "Bihar" },
  { city: "Ranchi", state: "Jharkhand" },
  { city: "Jamshedpur", state: "Jharkhand" },
  { city: "Dhanbad", state: "Jharkhand" },
  { city: "Bokaro Steel City", state: "Jharkhand" },
  { city: "Deoghar", state: "Jharkhand" },
  { city: "Hazaribagh", state: "Jharkhand" },
  { city: "Giridih", state: "Jharkhand" },
  { city: "Ramgarh", state: "Jharkhand" },
  { city: "Dumka", state: "Jharkhand" },
  { city: "Phusro", state: "Jharkhand" },
  { city: "Chaibasa", state: "Jharkhand" },
  { city: "Medininagar", state: "Jharkhand" },
  { city: "Bhubaneswar", state: "Odisha" },
  { city: "Cuttack", state: "Odisha" },
  { city: "Rourkela", state: "Odisha" },
  { city: "Berhampur", state: "Odisha" },
  { city: "Sambalpur", state: "Odisha" },
  { city: "Puri", state: "Odisha" },
  { city: "Balasore", state: "Odisha" },
  { city: "Baripada", state: "Odisha" },
  { city: "Bhadrak", state: "Odisha" },
  { city: "Jeypore", state: "Odisha" },
  { city: "Jharsuguda", state: "Odisha" },
  { city: "Angul", state: "Odisha" },
  { city: "Dhenkanal", state: "Odisha" },
  { city: "Guwahati", state: "Assam" },
  { city: "Silchar", state: "Assam" },
  { city: "Dibrugarh", state: "Assam" },
  { city: "Jorhat", state: "Assam" },
  { city: "Nagaon", state: "Assam" },
  { city: "Tinsukia", state: "Assam" },
  { city: "Tezpur", state: "Assam" },
  { city: "Bongaigaon", state: "Assam" },
  { city: "Dhubri", state: "Assam" },
  { city: "Diphu", state: "Assam" },
  { city: "Shillong", state: "Meghalaya" },
  { city: "Tura", state: "Meghalaya" },
  { city: "Jowai", state: "Meghalaya" },
  { city: "Dehradun", state: "Uttarakhand" },
  { city: "Haridwar", state: "Uttarakhand" },
  { city: "Rishikesh", state: "Uttarakhand" },
  { city: "Haldwani", state: "Uttarakhand" },
  { city: "Rudrapur", state: "Uttarakhand" },
  { city: "Roorkee", state: "Uttarakhand" },
  { city: "Mussoorie", state: "Uttarakhand" },
  { city: "Kotdwar", state: "Uttarakhand" },
  { city: "Chandigarh", state: "Chandigarh" },
  { city: "Ludhiana", state: "Punjab" },
  { city: "Amritsar", state: "Punjab" },
  { city: "Jalandhar", state: "Punjab" },
  { city: "Patiala", state: "Punjab" },
  { city: "Bathinda", state: "Punjab" },
  { city: "Mohali", state: "Punjab" },
  { city: "Hoshiarpur", state: "Punjab" },
  { city: "Batala", state: "Punjab" },
  { city: "Pathankot", state: "Punjab" },
  { city: "Moga", state: "Punjab" },
  { city: "Abohar", state: "Punjab" },
  { city: "Malerkotla", state: "Punjab" },
  { city: "Khanna", state: "Punjab" },
  { city: "Phagwara", state: "Punjab" },
  { city: "Muktsar", state: "Punjab" },
  { city: "Barnala", state: "Punjab" },
  { city: "Rajpura", state: "Punjab" },
  { city: "Firozpur", state: "Punjab" },
  { city: "Kapurthala", state: "Punjab" },
  { city: "Jammu", state: "Jammu and Kashmir" },
  { city: "Srinagar", state: "Jammu and Kashmir" },
  { city: "Anantnag", state: "Jammu and Kashmir" },
  { city: "Baramulla", state: "Jammu and Kashmir" },
  { city: "Udhampur", state: "Jammu and Kashmir" },
  { city: "Kathua", state: "Jammu and Kashmir" },
  { city: "Sopore", state: "Jammu and Kashmir" },
  { city: "Pulwama", state: "Jammu and Kashmir" },
  { city: "Shimla", state: "Himachal Pradesh" },
  { city: "Dharamshala", state: "Himachal Pradesh" },
  { city: "Solan", state: "Himachal Pradesh" },
  { city: "Mandi", state: "Himachal Pradesh" },
  { city: "Kullu", state: "Himachal Pradesh" },
  { city: "Chamba", state: "Himachal Pradesh" },
  { city: "Raipur", state: "Chhattisgarh" },
  { city: "Bhilai", state: "Chhattisgarh" },
  { city: "Bilaspur", state: "Chhattisgarh" },
  { city: "Korba", state: "Chhattisgarh" },
  { city: "Durg", state: "Chhattisgarh" },
  { city: "Rajnandgaon", state: "Chhattisgarh" },
  { city: "Jagdalpur", state: "Chhattisgarh" },
  { city: "Raigarh", state: "Chhattisgarh" },
  { city: "Ambikapur", state: "Chhattisgarh" },
  { city: "Dhamtari", state: "Chhattisgarh" },
  { city: "Panaji", state: "Goa" },
  { city: "Margao", state: "Goa" },
  { city: "Vasco da Gama", state: "Goa" },
  { city: "Mapusa", state: "Goa" },
  { city: "Ponda", state: "Goa" },
  { city: "Agartala", state: "Tripura" },
  { city: "Imphal", state: "Manipur" },
  { city: "Dimapur", state: "Nagaland" },
  { city: "Kohima", state: "Nagaland" },
  { city: "Aizawl", state: "Mizoram" },
  { city: "Itanagar", state: "Arunachal Pradesh" },
  { city: "Gangtok", state: "Sikkim" },
  { city: "Puducherry", state: "Puducherry" },
  { city: "Leh", state: "Ladakh" },
  { city: "Port Blair", state: "Andaman and Nicobar Islands" },
  { city: "Silvassa", state: "Dadra and Nagar Haveli and Daman and Diu" },
  { city: "Daman", state: "Dadra and Nagar Haveli and Daman and Diu" },
];
/** "Pune, Maharashtra" - the one stored shape for a place of origin. */
export const cityState = (c: { city: string; state: string }) => `${c.city}, ${c.state}`;

export const MOVE_FROM_OPTIONS = MOVE_FROM_CITIES.map(cityState);

/** The states in that list, in the list's order, never twice - the first
    dropdown of a place question. */
/* PM report 2026-12-13 (the move-from screen with Manipur chosen and
   exactly one city under it, below the words "Every city and town in
   Manipur is listed"): the dropdown was reading the hand-written
   MOVE_FROM_CITIES array - 417 cities for the whole country, ONE for
   Manipur, one for Delhi, one for Mizoram - while the LGD baseline
   generated for precisely this job sat beside it unused, with 5,129
   cities and 32 of them in Manipur.

   Both are merged now, the registry's own spelling winning a collision so
   a checked city keeps its curated bounding box and content. The states
   list is merged the same way: a state is offered if either source has
   it, and the registry's spelling is preferred for the label. */
const stateKey = (s: string) => s.toLowerCase().replace(/^the\s+/, "").replace(/\s+/g, " ").trim();

export const MOVE_FROM_STATES = (() => {
  const out = [...new Set(MOVE_FROM_CITIES.map((c) => c.state))];
  const seen = new Set(out.map(stateKey));
  for (const name of Object.keys(BASELINE_STATE_CITIES)) {
    if (seen.has(stateKey(name))) continue;
    seen.add(stateKey(name));
    /* The baseline spells one of these "The Dadra And ...". A label is
       for reading, so the leading article goes. */
    out.push(name.replace(/^The\s+/, ""));
  }
  return out.sort((a, b) => a.localeCompare(b));
})();

/* PM 2026-12-14, on the "Where did you move from?" screen: "the dropdown
   must indicate state and uniion terrority just the way it displayed in
   the dropdown in settle-in screen". The settle-in control groups the
   two kinds under <optgroup>s; this one listed all 36 flat under "Select
   a state", so Chandigarh - a union territory - was offered as a state,
   which is the same defect reported there two days earlier.

   The split is by MEMBERSHIP, not a second hand-written list: this list
   is merged from the registry and the LGD baseline, and whichever
   spelling won a collision, stateKey() matches it. Anything that is not
   a known union territory stays a state, so no entry can be dropped by
   a spelling this never anticipated. */
const UT_KEYS = new Set(UNION_TERRITORIES.map(stateKey));

export const MOVE_FROM_UNION_TERRITORIES: string[] =
  MOVE_FROM_STATES.filter((s) => UT_KEYS.has(stateKey(s)));

export const MOVE_FROM_STATES_ONLY: string[] =
  MOVE_FROM_STATES.filter((s) => !UT_KEYS.has(stateKey(s)));

/** The cities of one state, for the second dropdown: the checked registry
 *  and the bundled LGD baseline together, deduplicated, A to Z. */
export const citiesInState = (state: string): string[] => {
  const registry = MOVE_FROM_CITIES.filter((c) => c.state === state).map((c) => c.city);
  const seen = new Set(registry.map((c) => c.toLowerCase()));
  /* The LGD names a municipality "Phek Town" where the registry already
     has "Phek". Offering both reads as two places and makes the person
     choose between spellings of their own home town, so the bare name
     wins and the " Town" duplicate is dropped. A name whose base is NOT
     in the list stays exactly as the LGD spells it - "Chumukedima Town"
     is how that one is written, and inventing a shorter form would be
     Ally renaming a real place. */
  /* PM 2026-12-26: read the baseline THROUGH the per-state overrides, so the
     Delhi dropdown shows the overridden city list (the tourism ministry's
     eight cities), not the raw LGD administrative entries. */
  const baseline = baselineCitiesForStateLabel(state).map((c) => c.name).filter(Boolean);
  const bare = new Set(
    [...registry, ...baseline].map((n) => n.toLowerCase()).filter((n) => !n.endsWith(" town")),
  );
  const extra = baseline.filter((n) => {
    const low = n.toLowerCase();
    if (seen.has(low)) return false;
    if (low.endsWith(" town") && bare.has(low.slice(0, -5))) return false;
    seen.add(low);
    return true;
  });
  return [...registry, ...extra].sort((a, b) => a.localeCompare(b));
};

/* PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at 5.49.19 PM"):
   "Remove duplicate state entries". The move-from screen asks the state
   ONCE (for the destination city, the pair control above); the source
   question is ONE typed "City, State" box now, so its error says the
   shape it wants instead of describing dropdowns that are not there. */

/** A place of origin is honest when the STATE is real (picked from the
    list, never typed into being) and the city is either from the list
    or the person's own typed words. No fixed list can hold every Indian
    town - "Chhapra, Bihar" was refused on 2026-12-03 because only the
    big cities were listed - so the city half accepts what the person
    says; the state half never does. */
export const isRealPlace = (v: string): boolean => {
  const t = v.trim();
  const i = t.lastIndexOf(", ");
  if (i === -1) return false;
  const city = t.slice(0, i).trim();
  const state = t.slice(i + 2).trim();
  return (
    MOVE_FROM_STATES.includes(state) &&
    /^[A-Za-z]+(?:[ -][A-Za-z]+)*$/.test(city) &&
    city.length > 1
  );
};

/** The city half of a "City, State" answer, trimmed. */
export const cityOfPlace = (v: string | undefined): string =>
  (v ?? "").split(",")[0]?.trim() ?? "";

/** PM 2026-12-24: "a user can't move from Lucknow to settle in Lucknow" -
 *  the move-from city must differ from the settle-in city. Compared on the
 *  city name alone, case-insensitively; an empty side never clashes. */
export const samePlaceCity = (a: string | undefined, b: string | undefined): boolean => {
  const x = cityOfPlace(a).toLowerCase();
  const y = cityOfPlace(b).toLowerCase();
  return x !== "" && x === y;
};

/* ------------------------------------- the topic chips on question three --- */

/** What "tell us something about yourself" wants covered, as tappable
    prompts instead of a paragraph of subtext nobody reads. Each chip drops
    a starter into the answer box; whatever it covers, Ally won't ask again.
    The list matches what the Profile tab shows back AND the whole-person
    question set: weekdays, weekends, free time, food, drink, how you meet
    people, what you want from the city - and who you are: languages,
    single or married, what you do, your work, your passions, why you moved,
    what you'd never want suggested, how to address you, meeting people
    through Ally, where you're from, and who's coming with you. The
    chips are what the AI review is told to read for; whatever the answer
    covers, the review - not a keyword rule - keeps the question from
    being asked twice (PM rule 2026-12-04). */
/* A chip can ask for one topic or, after the 2026-12-03 merge request
    ("PLS KEEP THEM UNIQUE. REMOVE DUPLICATION"), several: `also` names the
    extra topics its answer covers, so one sentence answers every question
    that used to have its own near-identical chip. */
export const ABOUT_YOU_CHIPS: {
  key: string; label: string; seed: string; also?: string[];
  /** When set, the chip appears only for answers this returns true for.
   *  A chip that asks about the present is dishonest for someone still
   *  planning the move, so it can hide itself. */
  onlyWhen?: (a: Answers) => boolean;
}[] = [
  { key: "weekdays", label: "My weekdays", seed: "On weekdays I normally " },
  { key: "weekends", label: "Weekends", seed: "On weekends I like to " },
  { key: "free_time", label: "A free evening", seed: "A free evening for me is " },
  /* PM request 2026-12-03: "Food: I'm" -> "Food: I love" - the starter
     opens better ("Food: I love Thai food" reads like a person). */
  { key: "food_veg", label: "Food", seed: "When it comes to food, I love " },
  /* PM request 2026-12-03: the starter gained its person back
     ("Coffee or tea: I am a..."), the shape the answer wants. */
  { key: "food_drink", seed: "To drink, I'm more of a ", label: "Coffee or tea" },
  { key: "meeting_people", label: "Meeting people", seed: "Personality wise, I am " },
  { key: "hopes", label: "What I want here", seed: "What I'm hoping for from {app} is " },
  /* Who you are: the whole-person set (2026-12-03). Say it here and the
     AI review may pin the stored value and keep the question from being
     asked again; no deterministic read exists (PM rule 2026-12-04). */
  { key: "languages", label: "Languages I speak", seed: "I speak (languages) " },
  /* The bracket names the vocabulary, so a person typing freely reaches
     for a word the screen can actually store (PM 2026-12-21). */
  { key: "marital_status", label: "Relationship status",
    seed: "I'm (single, in a relationship, engaged or married) " },
  /* One chip, not two (PM request 2026-12-03): "What I do" and "My work"
     looked the same to the person answering, because they are the same
     question to them. The chip takes "What I do: I work as a product
     manager" - one sentence covers the category AND the exact work -
     and "What I do: I am a homemaker" or "I am not working right now"
     covers the category alone. */
  { key: "occupation", also: ["profession"], label: "What I do", seed: "For work, I (professional, student, homemaker) " },
  /* PM request 2026-12-03: "Hobby is not prompted in the textbox" - the
     chip says hobbies but the starter only asked about passion. The
     starter now opens both halves of the label, and the passion read
     pins the clause that follows it. */
  { key: "passion", label: "Passion and hobbies", seed: "In my free time I'm into " },
  { key: "moved_reason", label: "Why I moved", seed: "I moved or will move to {city} because " },
  /* PM report 2026-12-04: "Why is this question prompted? User already
     specified in a previous question that the user is moving because her
     husband shifted due to work." The same sentence answers WHO is
     coming, so the topic gets a chip and the AI review can read who is
     coming from it. The starter names no person on its own. */
  { key: "moved_with", label: "Who's coming with me", seed: "Coming with me (the people accompanying me) are ", onlyWhen: isNew },
  { key: "absolute_nos", label: "What I dislike", seed: "What I really don't like is " },
  /* PM request 2026-12-03: the chip says "Gender" plainly now - the
     label names the thing, the question below still does the polite
     work ("How should we address you?"). */
  /* The gender starter is GONE from Tell Me About Yourself (PM
     2026-12-13: "Remove gender question from 'tell me about yourself'").
     The question itself remains on its own screen, where it carries the
     notice saying what it is for and that it reaches no one - which is
     exactly the context an open-ended "I'd describe myself as ..." in a
     paragraph about your weekends could never give it. */
  { key: "open_to_meet", label: "Open to meeting", seed: "I'd be happy to meet (new people for company, like shopping or advice) " },
  /* PM 2026-12-20: the "I'm originally from (my native place) ..." starter
     is GONE from this round - the native place is a wired question now,
     asked just after "Where did you move from?" and before this screen.
     Asking it in both places made a person answer it twice, and the free
     text had to be matched back to a state and a city that the question's
     own two dropdowns get right first time.

     The starter below SURVIVES it, and reads the same: what they like
     about home is theirs to say in their own words, and nothing
     preselects from it. */
  /* PM 2026-12-13: "Add another sentence starter after '3. I'm originally
     from (my native place) ...' --> 4. What do you like most about your
     native place and {city you moved from}".
     Phrased as a starter rather than a question, like every other line on
     that screen - the person finishes the sentence aloud, and the answer
     lands already in first person. It has no wired question of its own:
     nothing preselects from it, and the words simply enrich the Tell Me
     About Yourself text the profile writer reads. */
  /* PM 2026-12-21: "What I like most about {native city} and {city I
     MOVED from or will MOVE from}".

     The second half has now been each of the three. It was generic ("my
     native place") while the native place was still answered on the line
     above and so unknown here; 2026-12-20 named it and swapped the other
     half to the SETTLE-IN city. That was wrong for the commonest case on
     this screen: most people filling it in have not arrived yet - the
     round before it asks whether they have even moved - so it invited
     them to say what they like about a city they have not lived in.
     Home against the place they are leaving is a comparison they can
     actually make. */
  { key: "native_place_likes", label: "What I miss about home",
    seed: "What I like most about {nativePlace} and {movedFrom} is " },
  /* One chip, not two (PM request 2026-12-03): "My place" and "Where I'm
     staying" looked the same. One sentence answers both questions it
     feeds: "About my place: I live in a PG in Koramangala" says
     whether they have a place AND where it is.

     REPHRASED and GATED (PM request 2026-12-03): "I'm staying in"
     sounded like a hotel; "I live in" is what a person says. And the
     chip appears ONLY for someone already in the destination city -
     "I live in" is a question about the present, and someone still
     planning the move has no present there to describe. */
  {
    key: "housing", also: ["where_you_live"], label: "My place",
    seed: "Right now I live in (an area in {city}) ",
    onlyWhen: (a) => !!a.arrived_on && a.arrived_on !== NOT_ARRIVED_YET,
  },
  /* Where the day happens - a different thing from where they live, and a
     question of its own if the chips don't say it. Worded for ANYONE
     (PM request 2026-12-03: "why only college/office? can't anyone be
     not working?"): a homemaker, someone between jobs or retired all
     have a day that happens somewhere, and the office/college wording
     assumed none of them could. */
];

/* Every starter a chip has EVER dropped, including the renamed ones (the
    old text still lives in answers given before a rename). The clause
    readers in clarify.ts cut their captures at these, because chip
    answers are chained in one box, often without punctuation, and a
    capture that runs on bleeds into the next chip's words (2026-12-03:
    a native place was stored as "Patna About a place: I have moved to
    Mum" - 80 characters of two answers). */
export const ABOUT_YOU_SEEDS: string[] = [
  ...ABOUT_YOU_CHIPS.map((c) => c.seed),
  /* The starters renamed since 2026-12-03, oldest text still stored. */
  "About a place: ", "I'm staying in ", "About my place: I'm staying in ",
  "My day is usually in ",
  "My office or college is in ",
  "Food: I'm ", "Coffee or tea: ", "Work-wise, ", "What I do: I'm a ",
  "I'm passionate about ",
];

/* ------------------------------- what Ally suggests for "looking for" ----- */

/** What are you looking for from Ally? HIGH-LEVEL THEMES, not a list of
    places (PM request 2026-12-03). The old chips enumerated a tiny slice
    of the world (a quiet cafe, a gym, good food) - a person who needed
    wifi, a medical store or a grocery run fit none of them, and no
    derived list can ever be complete. Themes cover the ground: setup,
    nearby places, what's happening, company. The specific ask always
    belongs to the person's own words (typed below) or the ask screen. */
/* WHAT ALLY ACTUALLY DOES, one chip per thing.
 *
 * PM 2026-12-21, verbatim: "Ally does not help in getting job or singing
 * a song etc. Ally can only help with tasks / actions needed to settle in
 * the city", and then the whole of what that means:
 *
 *   - information about the city (the Home chatbot)
 *   - publicly available housing links
 *   - a platform to connect with locals for help
 *   - information about places nearby, so your needs are met:
 *       essentials (grocery, hospitals, schools), non-essentials (malls,
 *       cafes), and events nearby
 *   - help setting up a routine in the new city
 *
 * The report came from a live profile: the person's stored answer read
 * "Help me set up - house, wifi, the basics | Help me find company for
 * errands | Help me get a job | help me sing a song". Ally does not find
 * anybody a job and does not teach anybody to sing, and the first chip
 * promised to set up their wifi, which it also does not do. A chip is a
 * PROMISE on the screen where Ally asks what someone needs, so every one
 * of these now names something Ally can really do.
 *
 * The verbs are deliberate. Ally POINTS AT, SHOWS, TELLS and CONNECTS -
 * it does not get, fix, arrange or secure. Everything it offers is
 * information about a place, a person or the city, or a routine built
 * out of those. */
/* Each one fits a row on a phone (45 characters, pinned in
   tests/unit/onboarding.test.ts); the examples ride in the help line
   under the question rather than inside the chips. */
export const LOOKING_FOR_THEMES: string[] = [
  "Answer my questions about this city",
  "Point me to places to live",
  "Show me the essentials nearby",
  "Show me places to explore",
  "Tell me what's happening nearby",
  "Connect me with locals who can help",
  "Help me build a routine here",
];

/** Languages offered. Profile stores these, so the options match what the
    Profile tab shows back. */
export const LANGUAGES = [
  "English", "Hindi", "Kannada", "Tamil", "Telugu", "Malayalam",
  "Marathi", "Bengali", "Gujarati", "Punjabi", "Urdu", "Odia",
];

export const ABOUT_YOU_HELP =
  /* PM 2026-12-25: ONE static instruction for the whole round, whether the
     person types or speaks (the old two-variant logic is gone). Verbatim
     wording approved by the PM; newlines are rendered (the help line uses
     white-space: pre-line). */
  `Answer Ally's questions, one at a time. The more accurate and detailed your answers, the better Ally's recommendations. Anything you cover here, Ally won't ask again.

To type: Enter your answer, wait about 10 seconds, and the next question appears.

To speak:
1. Press Speak and answer only the question on screen.
2. Press Stop listening when done.
3. Wait about 10 seconds for the next question, then repeat.

Your spoken words appear in the box, so you can review and edit them before pressing Next.`;

/** anchor_goes_out's neutral wording, for a person whose occupation chip
 *  says neither student nor professional. optionsFor narrows it to a
 *  campus or an office when the chip does say. */
const AWAY_OR_HOME: string[] = [
  "I go out to an office or campus",
  "Some days out, some at home",
  "I work or study from home",

  /* PM 2026-12-20: "frelancer may r may not work from office". A
     freelancer's day may happen at a co-working desk, at clients'
     places, in cafes, or at home - and "no fixed place" is a fourth
     answer, not a kind of working from home. There is still no single
     address to name, so it gates the same way. */
  "No fixed place I travel to",
  /* PM 2026-12-21: the person had written "I am looking to find a job
     here" and "Looking for full time work currently", and was asked
     "Where does your work usually happen in Bengaluru?" - there is no
     answer to that yet. Coming to a city to LOOK for work is the
     commonest reason of all to move, and every option before this one
     assumed the job already existed. Last, because it is the one that
     says there is nothing to describe. */
  "I don't have one here yet",
];

/** The answers that mean THERE IS NO SINGLE PLACE to name - working or
 *  studying from home, or (a freelancer's case) no fixed base at all.
 *  Held across every wording optionsFor offers, because whichever set
 *  the screen showed, these are the answers after which no address is
 *  asked for and no commute is measured. */
const NO_FIXED_PLACE: ReadonlySet<string> = new Set([
  "I work or study from home", "I study from home", "I work from home",
  "No fixed place I travel to", "No fixed place - cafes, clients' places",
  /* Nothing to travel to BECAUSE IT DOES NOT EXIST YET - someone who
     moved to look for work, or has not joined anywhere (PM 2026-12-21).
     It gates exactly as working from home does: there is no address to
     ask for and no commute to measure. */
  "I don't have one here yet", "I haven't joined one here yet",
]);

/** Did the person answer anchor_goes_out with an answer that names no
 *  single place to travel to? */
export function noFixedPlace(a: Answers): boolean {
  return NO_FIXED_PLACE.has((a.anchor_goes_out ?? "").trim());
}

  export const QUESTIONS: Question[] = [
  /* --- 1. who you are. Mandatory. --- */
  {
    key: "name", group: "essential", mandatory: true,
    prompt: "What is your name?",
    type: "text",
    validate: (v) => (NAME_RE.test(v.trim()) ? null : NAME_ERROR),
  },

  /* The destination city. Any city (PM scope 2026-12-03) - this is the
     question the whole app reads: the areas registry, the map, the prose
     and the company search all take the city from here, never from a
     constant. Someone planning a move answers it before they land.
     PM rule 2026-12-04, verbatim: "PLS ASK destination state and city
     and only show areas on the selected destination city. DO NOT ASSUME
     DESTINATION CITY TO BE BENGALURU". So the destination is ASKED, on
     its OWN screen, second in the flow (never silently riding another
     question's card), for every person - a newcomer and a settled local
     alike - and the areas question later shows only THIS city's areas.
     Nothing anywhere may fall back to Bengaluru as a default answer. */
  /* PM 2026-12-13: gender and age group are asked BEFORE Tell Me About
     Yourself, with the name, the city and the move - the seven questions
     that open onboarding. They used to sit in the middle of the
     preference run.

     Both were already selections, which is what the instruction asked
     for; what changed is only where they are. Nothing about how they are
     STORED changes: they stay private attributes, never shown to anyone,
     moderators included (constitution 3), and each keeps the notice that
     says so - which is why they belong on screens of their own rather
     than as a line inside the free-text answer (the gender starter was
     removed from it the same day). */
  {
    key: "gender", group: "private",
    /* PM request 2026-12-03: the prompt says "Gender" plainly, like its
       chip; the help line does the polite work of saying what it is for. */
    /* PM sequence 2026-12-04, list item "Gender - What is your
       gender?": the screen asks the question in full now. */
    prompt: "What is your gender?", type: "choice",
    options: ["Woman", "Man", "Other", "Prefer not to say"],
    /* The help line is REMOVED (PM 2026-12-14). It read "Ally keeps this
       for matching only. It reaches your summaries only if your own words
       say it." privateNote stays true, so the screen still carries the
       private-question treatment the other private question has; what
       goes is only this sentence. */
    privateNote: true,
  },
  {
    key: "age_band", group: "private",
    prompt: "Which age group do you fall in?", type: "choice",
    options: ["18 to 24", "25 to 34", "35 to 44", "45 or over"],
    help: "Private, never shown to anyone.",
    privateNote: true,
  },
  {
    key: "city", group: "essential", mandatory: true,
    prompt: "Which city are you setting up in?",
    help: "Ally curates for this city - its areas, its places, its people. If you haven't moved yet, pick where you're headed. Pick your state first, then your city.",
    /* A cascade, not a flat list (PM request 2026-12-03): there can be
       many cities, so the state is chosen first and only that state's
       cities are offered. `options` stays for validation and tests -
       what is stored is still a registry city name. */
    type: "state-city",
    options: CITY_OPTIONS,
  },

  {
    key: "moved_from", group: "essential", mandatory: true,
    prompt: "Where did you move from?",
    /* PM rule 2026-12-04, verbatim: "PLS ASK destination state and city
       and only show areas on the selected destination city. DO NOT
       ASSUME DESTINATION CITY TO BE BENGALURU". The destination city no
       longer rides this screen (asksAlongside removed): it is asked on
       its OWN screen before this one, so this card is the move story
       alone.
       PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at 5.49.19
       PM"): "Remove duplicate state entries". The source is ONE typed
       "City, State" box, so the help says the shape, never a state
       dropdown of its own. Any city passes (the person's own words); the
       state must be real, exactly as isRealPlace always required. */
    /* "state" alone named only half of what the control offers (PM
        2026-12-14) - eight of its 36 entries are union territories. */
    help: "Your city and state or union territory before this one. For example: Patna, Bihar.",
    type: "place",
    validate: (v) => (isRealPlace(v) ? null : ""),  /* PM 2026-12-23: the typed-shape error message is no longer displayed; isRealPlace is still enforced server-side (actions.ts) */
  },

  {
    /* The one Profile row onboarding never asked (the 2026-12-03 request):
       home, before here. A Profile FIELD, so it is picked, not typed - a
       state dropdown, then a city dropdown from the same validated list
       "Where did you move from?" uses. What is stored is one shape:
       "Lucknow, Uttar Pradesh".

       PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER"): the moved_from guard that hid this from a newcomer is gone.
       The AI review may still name it as already answered; no rule
       does. */
    /* PM 2026-12-20: ASKED BEFORE Tell Me About Yourself, directly after
       "Where did you move from?", and its sentence starter is gone from
       that round. The two place questions now sit together - where they
       moved FROM and where they are originally from - which is also the
       pair most easily confused for one another when they are screens
       apart. */
    key: "native_place", group: "you",
    prompt: "What is your native place?",
    help: "The city and state you're originally from - pick the state first, then the city.",
    type: "place",
    validate: (v) => (isRealPlace(v) ? null : ""),  /* PM 2026-12-23: error message display removed; isRealPlace enforced server-side (actions.ts) */
  },

  /* --- 2. new or settled. Mandatory. PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER"): the answer no longer
         decides which questions show - it still words some prompts and
         option lists (promptFor / optionsFor), which is content, not
         flow. --- */
  {
    key: "is_new", group: "essential", mandatory: true,
    prompt: "Are you new to the city?",
    /* PM sequence 2026-12-04, verbatim: "Are you new to the {city name
       that user provided earlier}?" - the city was named one screen
       ago, so the question says it back. The base prompt is the
       fallback for a city somehow still unset. */
    promptFor: (a) => (a.city ? `Are you new to ${a.city}?` : "Are you new to the city?"),
    help: "It helps Ally devise a plan suited to your need.",
    type: "choice", options: [IS_NEW_YES, IS_NEW_NO],
  },

  {
    key: "arrived_on", group: "essential", mandatory: true,
    prompt: "When did you arrive?",
    help: "Ally counts your first 90 days from here.",
    type: "choice",
    // Asked of everyone, but "this week" is a strange option for someone who
    // has lived here for years.
    optionsFor: (a) =>
      isNew(a)
        ? [NOT_ARRIVED_YET, "This week", "Earlier this month", "One to three months ago", "More than three months ago"]
        : ["Within the last year", "One to three years ago", "Three to five years ago", "More than five years ago"],
  },


  /* --- 3. the rich answer. Mandatory. PM rule 2026-12-04 ("REMOVE
         DETERMINISTIC LAYER DURING ONBOARDING. NO DETERMINISTIC RULES
         SHOULD BE FLLOWED IN ANALYSING CUSTOMER INPUT. NO DETERMINISTIC
         RULE SHOYLD BE FOLLOWED IN SUGGESTING NEXT OR LATER QUESTIONS"):
         nothing a keyword rule reads out of this answer skips a question
         any more. The AI review of the answer (/api/clarify) is the only
         thing that may name a later question as already answered, and the
         wired questions keep their place until it does. --- */
  {
    key: "about_you", group: "you", mandatory: true,
    prompt: "Tell us something about yourself",
    help: ABOUT_YOU_HELP,
    type: "long", voice: true,
  },


  /* --- where you are. PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER"): shown to everyone; the AI review of an
         answer may name it as already answered ("I've found a flat in
         Koramangala" said it in one sentence), and until it does the
         question keeps its place. --- */
  {
    key: "has_place", group: "essential",
    /* PM 2026-12-13: "Mandatorily ask question to user -->>> Have you
       found a long term place to stay in {settle_in_city_name} yet? ---
       after 'Tell me about yourself'".

       It already sat directly after Tell Me About Yourself; what it
       lacked was the city's name and the mandatory flag. Naming the city
       matters here more than on most screens: someone who has a flat in
       the city they LEFT reads the unnamed version as being about that
       one, and answers Yes.

       Mandatory because the whole housing half of Ally hangs off it -
       the areas question, the stay-near-the-office question and the
       housing panel all branch on this answer, and a person who skips it
       silently loses all three. */
    prompt: "Have you found a long term place to stay yet?",
    promptFor: (a) => (a.city?.trim()
      ? `Have you found a long term place to stay in ${a.city.trim()} yet?`
      : "Have you found a long term place to stay yet?"),
    mandatory: true,
    type: "choice",
    options: ["Yes", "Not yet", "Staying somewhere temporary"],
  },

  /* PM 2026-12-20, verbatim: "this question should not be prompted if
     user is doing home school OR IF USER IS PROFESSIONAL / WORKING
     PERSON BUT WORKS FROM HOME ONLY".

     The report: "For work, I (professional, student, homemaker)
     ...student. I am doing home schooling" - and the next screen was
     "Since you are a student, what is your college/university name and
     address in Mahe?", marked Mandatory. There is no college. The
     question could not be answered, could not be skipped, and the help
     line under it promised to keep "the areas near it" in mind.

     The occupation chips cannot carry this: the six are exclusive and
     none of them says WHERE the day happens. "I am doing home
     schooling" said it, but a deterministic read of free text is
     exactly what PM rule 2026-12-04 forbids, and the AI review's skip
     list cannot reach anchor_address either - it is mandatory, and
     validSkips refuses mandatory questions by design (clarify.ts).

     So the fact becomes STRUCTURED: one closed-set question, asked only
     of the people whose own campus or office was about to be asked for,
     and the answer gates the address question and the 10 km question
     after it. It is the same shape as has_place gating home_area.

     The PM's own 2026-12-14 taxonomy already said "remote work for a
     while -> nothing"; this is that rule, reaching the two occupation
     chips that were overriding it. */
  {
    key: "anchor_goes_out", group: "situation",
    prompt: "Do you go out to an office or campus, or work from home?",
    /* MANDATORY, because the question it gates is mandatory.
       PM 2026-12-21: he was asked for an office address he does not have,
       a second time. An OPTIONAL gate in front of a MANDATORY question is
       not a gate at all - walk past it without answering and
       anchor_address reads the silence as "nothing said about working
       from home" and demands an address there is no way to give. Ally
       must know whether a place exists before it can require its
       address. One tap, and it is the tap that can save the screen
       after it. */
    mandatory: true,
    type: "choice",
    options: AWAY_OR_HOME,
    promptFor: (a) => {
      const does = (a.occupation ?? "").split(MULTI_SEP).map((x) => x.trim());
      const where = a.city ? ` in ${a.city}` : "";
      /* Student wins, the same order anchor_address's own promptFor
         uses: a student who moved for a spouse's job is still a student. */
      /* PM 2026-12-27, the acting student: she wrote "I am moving here to
         learn theater acting from Barry John" and was asked "Do you go to
         a college or university in Anand, or do you study from home?".
         The reading was fair - she IS going to study - but a drama school
         is neither a college nor a university, and the two answers on
         offer were an institution she does not attend and a home she does
         not study at. Same defect as the office-or-home pair: the branch
         named an INSTITUTION when all the gate needs is WHERE. */
      if (does.includes("Student"))
        return `Where does your studying usually happen${where}?`;
      /* PM 2026-12-20: "frelancer may r may not work from office" - so the
         question may not presume one.

         PM 2026-12-27: and neither may it for anyone else. A DANCER who
         performs on stage was asked "Do you go to an office in North
         Delhi, or do you work from home?" - she has places she travels to,
         studios and venues, and not one of them is an office or her home,
         so no answer on the screen was true. The binary was never what the
         gate needed: it only needs to know whether ONE fixed place exists
         to ask the address of. The neutral wording written for the
         freelancer is the right question for every working person -
         nurses, teachers across sites, field staff, performers. Student
         keeps its own, because a campus really is the thing being asked
         about. */
      return `Where does your work usually happen${where}?`;
    },
    optionsFor: (a) => {
      const does = (a.occupation ?? "").split(MULTI_SEP).map((x) => x.trim());
      /* "or institute" so a drama school, a coaching centre or a studio is
         covered, and "No fixed place" because a person learning from a
         teacher rather than at an institution travels to no single one. */
      if (does.includes("Student"))
        return ["I go to a campus or institute",
                "Some days there, some at home",
                "I study from home",
                "No fixed place I travel to",
                "I haven't joined one here yet"];
      /* "No fixed place" is its own answer: a person moving between
         clients, cafes, studios or venues is not working from home, and
         saying so should not require pretending otherwise. Written for
         the freelancer (PM 2026-12-20), now shown to every working
         person (PM 2026-12-27, the dancer) - because the office-or-home
         pair had no true answer for her. */
      return ["I work from an office or co-working space",
              "Some days out, some at home",
              "I work from home",
              "No fixed place - cafes, clients' places",
              "I don't have one here yet"];
    },
    help: "Your answer anchors Ally's suggestions - wherever your day actually happens. If there is no one place, or you don't have one here yet, Ally builds the suggestions around home instead, and does not ask for an address.",
  },

  {
    /* PM rule 2026-12-04 ("This question must allow user to select area
       within the city selected in the previous question. Show list of
       areas in a dropdown for user to select."), superseded in its
       single-pick half by PM rule 2026-12-09, verbatim: "WHAT AREAS ARE
       YOU PLANNING TO SAY AT SHOULD BE A MULTISELECT OPTION ALLOWING
       USER TO SELECT MAX 5 AREAS": the onboarding page renders this as
       a MULTIselect of the selected city's live areas (not chips), up
       to five areas, with "Not sure yet" as a real option. The areas
       themselves come from /api/areas at runtime. */
    key: "home_area", group: "essential",
    /* PM 2026-12-13: "Mandatorily ask question to user -->>> What areas
       in {settle_in_city_name} are you planning to stay at?? --- after
       'Have you found a long term place to stay in ..' ONLY IF USER SAYS
       THAT HE HAS NOT FOUND A LONG TERM PLACE TO STAY YET."

       The gate was already there (applicableFor: has_place !== "Yes", so
       it shows for "Not yet" and for "Staying somewhere temporary" -
       temporary is not long term). What it lacked was the city's name
       and the mandatory flag.

       Mandatory only in the sense that matters: the question is not in
       the flow at all for someone who HAS a place, so this cannot
       trap them. For everyone else it is the answer every housing
       suggestion is measured from, and skipping it leaves Ally with
       nowhere to look. */
    prompt: "What areas are you planning to stay at?",
    mandatory: true,
    help: "Pick up to 5 areas from the list - it holds this city's own areas. Not sure yet is a real answer: Ally works from where your day happens instead.",
    /* PM rule 2026-12-03 ("I am entering real customer data. There is no
       test data."): these options are FILLED AT RUNTIME with the active
       city's live areas (the onboarding page fetches /api/areas). The
       static list here was Bengaluru's, shown in every city. "Not sure
       yet" is appended by the page. A name that is not the city's real
       area never becomes a pin: applyOnboardingAnswers resolves it
       against the runtime list by name.
       PM rule 2026-12-04, verbatim: "only show areas on the selected
       destination city. DO NOT ASSUME DESTINATION CITY TO BE BENGALURU":
       the areas are the SELECTED destination city's - the answer to the
       city question asked earlier in this flow - and nothing may fill
       them from a default. The city question is mandatory and comes
       before this one, so the areas are always the person's own pick. */
    type: "multi", options: [],
    /* The city is NAMED (PM 2026-12-13). Someone who kept a flat in the
       city they left reads the unnamed question as being about that one.
       The has_place === "Yes" wording stays for the rare path that still
       reaches it (the answer can change after the question was passed). */
    promptFor: (a) => {
      const inCity = a.city?.trim() ? ` in ${a.city.trim()}` : "";
      return a.has_place === "Yes"
        ? `Which area${inCity} are you staying in?`
        : `What areas${inCity} are you planning to stay at?`;
    },
  },

  /* anchor_nearer MOVED 2026-12-09: it now sits directly after
     anchor_address, the question whose answer it names. See its
     comment at its new home below. */


  /* --- what you want right now. Mandatory: it is the first thing Ally
         shows on Home, so an empty answer there is a broken promise. The
         chips are derived from what the person just told Ally; their own
         words or voice always win over a chip. --- */
  {
    key: "anchor_address", group: "situation",
    /* PM 2026-12-08, verbatim: "Value for Office or value for college
       needs to be captured. If the user mentioned that she / he is moving
       for her work or his work or huband's or wife's work - ask the
       office name / office address in following onboarding question.
       Similarly if someone as moved for study, ask the college name /
       address in the following onboarding questions."

       This key was retired 2026-12-04 as the day-place question ("This
       question makes no sense. Pls remove") because it asked EVERYONE
       where their day happens. It is back, scoped to exactly the branch
       the PM names: the question right after moved_reason, applicable
       only when the move is for a job (the person's own or a spouse's)
       or for studies - the applicableFor filter holds that line, and it
       never reaches a homemaker, a traveller or a "Something else".

       The moved_reason answer arrives in two honest forms: the chip
       sentence from a tap, or the clarifier's code from the AI review.
       Both are a closed set the app itself defines - matching against
       it is a structured branch on a stored answer, the same shape as
       the home_area branch, and no free text is ever read to decide.

       The answer itself is the person's own words: the office or
       college name or address, verbatim. The store also tries to find
       one of the city's areas inside the text to set the anchor pin; a
       name it cannot find is kept exactly as said and pins nothing. */
    /* promptFor covers the three branches; the base prompt exists for the
       catalogue integrity check and is never shown (the question is not
       applicable until a move reason names work or studies). */
    prompt: "Where is your office or college?",
    mandatory: true,
    promptFor: (a) => {
      const r = a.moved_reason ?? "";
      /* PM 2026-12-13, two instructions of the same shape:
         "IF USER IS STUDENT -> MANDATORILY ASK 'Since you are a student,
         what is your college/university name and address?'" and
         "IF USER IS WORKING PROFESSIONAL -> MANDATORILY ASK 'Since you
         are a professional, what is your office name and address?'"

         WHAT THEY DO comes before WHY THEY MOVED, because it is the more
         direct fact: a student who moved for a spouse's job is still a
         student, and asking them for their husband's office when they
         need to be near a campus would be the wrong question. The
         moved_reason wordings below still catch everyone whose
         occupation does not say. */
      /* Matched against the CHIPS the occupation question actually
         offers, not by searching the text: occupation is a closed
         six-option multi-select, and a loose /student/ would also fire
         on a typed detail like "student counsellor". A person may pick
         more than one, and STUDENT WINS - they need to be near a
         campus whatever else they also do. */
      const does = (a.occupation ?? "").split(MULTI_SEP).map((x) => x.trim());
      if (does.includes("Student"))
        /* PM 2026-12-20: name the settle-in city here too - the same shape
           the professional branch took on 2026-12-18. Someone who has just
           moved may well have studied somewhere else; saying the city makes
           it plain which campus is being asked about. */
        return `Since you are a student, what is your college/university name and address in ${a.city ?? "your new city"}?`;
      /* AND THEN WHY THEY MOVED, WHENEVER THEY MOVED FOR SOMEONE ELSE.
         PM report 2026-12-20: a working professional said his wife got a
         job and he moved to Gurugram for it, and was asked "Since you are
         a professional, what is your office name and address in
         Gurugram?" The occupation check used to sit HERE, above every
         moved_reason branch, so it answered first and the spouse branch
         was never reached.

         The old ordering's reasoning holds for a STUDENT and only for a
         student - "a student who moved for a spouse's job is still a
         student, and asking them for their husband's office when they
         need to be near a campus would be the wrong question" - which is
         why that branch stays above this one. It does not hold for a
         professional who moved for somebody else: this question exists to
         decide WHERE THEY SHOULD LIVE (see `help` below), and what
         anchors that household is the wife's workplace. He may have no
         office here at all; her job is why they came.

         So the three "somebody else moved" branches - treatment, a named
         person, a spouse - run first, and the person's own occupation
         decides only when the move was their own. */
      /* PM 2026-12-09, verbatim: "Since the user mentioned in
         "tell me about yourself" that she moved because her husband had
         to move for work, ask in the question - What is your husband's
         office name and address? If the user had mentione earlier that
         she moved because of HER work, ask -"What is your office name
         and address?", If the user mentioned in "tell me about
         yourself" that she moved because she got admission in a
         college in the city, ask - "what is your college ame and
         adress"?"
         The three wordings are the PM's own, one per branch of the
         stored moved_reason answer. The Tell Me About Yourself free
         text is never read to decide (PM rule 2026-12-04): the AI
         review maps it to moved_reason's closed set, and the branch
         matches the structured answer - the same shape as the
         home_area branch. */
      /* PM 2026-12-13: "Since your spouse is a professional, what is
         your spouse's office name and address?" - which also stops the
         screen assuming a husband. The 2026-12-09 wording said
         "husband" because the report that prompted it was from a woman
         whose husband had moved; it was never meant as the general case. */
      /* WHOEVER MOVED, named from what they said. PM 2026-12-14: a
         person who moved because their PARENTS moved for work is
         neither a professional nor a student nor a homemaker, and
         "Would you prefer staying near your office or college?" is the
         wrong question for them - "we have to read the Tell Me About
         Yourself to frame the question here". moved_for_who carries
         their own word for the person: parents, father, fiance, uncle.
         It is read BEFORE the spouse chip, because it is the more
         specific fact and the chip only ever covered a spouse. */
      /* TREATMENT FIRST: it is the most specific reason, and the place
         is a hospital rather than an office (PM 2026-12-14). It may be
         someone else's treatment, so the person is named when known. */
      const forWho = a.moved_for_who?.trim();
      if (r === "medical" || r === "I moved for medical treatment, mine or someone else's")
        return forWho
          ? `Since you moved for ${possessiveOther(forWho)} treatment, what is the hospital or clinic name and address?`
          : "Since you moved for treatment, what is the hospital or clinic name and address?";
      const who = forWho;
      if (who)
        return `Since you moved for ${possessiveOther(who)} work, what is `
          + `${possessiveOther(who)} office name and address in ${a.city ?? "your new city"}?`;
      if (r === "I moved because someone close to me moved for work" || r === "close_other")
        return "Whose move brought you here, and what is their office name "
          + `and address in ${a.city ?? "your new city"}?`;
      if (r === "I moved for my spouse's job" || r === "transfer")
        return "Since your spouse is a professional, what is your spouse's "
          + `office name and address in ${a.city ?? "your new city"}?`;
      /* THEIR OWN move, so their own occupation is the more direct fact
         and decides the wording (PM 2026-12-18 for the city in it). */
      if (does.includes("Working professional") || does.includes("Freelancer"))
        return `Since you are a professional, what is your office name and address in ${a.city ?? "your new city"}?`;
      if (r === "I moved for my studies" || r === "study")
        return `What is your college name and address in ${a.city ?? "your new city"}?`;
      if (r === "I moved for a job" || r === "job")
        return `What is your office name and address in ${a.city ?? "your new city"}?`;
      /* moved_reason unanswered or not one of the three: the question is
         not applicable, so this wording is never shown. It exists only
         so promptFor is total, like every other promptFor. */
      return "Where is your office or college? Its name or address";
    },
    help: "Ally keeps the areas near it in mind when suggesting where to live and what's nearby.",
    type: "long",
  },
  {
    key: "anchor_nearer", group: "situation",
    /* PM 2026-12-09, verbatim: "THEN THE NEXT QUESTION ON THE NEXT SCREEN
       WILL BE - "WOULD YOU PREFER STAYING NEAR THE {OFFICE
       NAME/COLLEGE NAME}. If yes, would a max distance of 10 km be
       fine to commute?"

       The question moved HERE, directly after anchor_address (it used
       to sit right after home_area): the name or address the person
       just typed is what the question names, on the very next screen.

       promptFor does the naming. The anchor_address answer is the
       person's own words, so the prompt says them back exactly as
       given; when there is no anchor name to name (the move reason was
       not work or studies, or the answer is empty) the question falls
       back to its own generic wording, and it is still applicable only
       to someone who has not found a long term place (PM 2026-12-08,
       unchanged).

       The 10 kilometre preference rides in the options, so a yes
       stores the radius WITH the intent, and "No" stores no
       constraint. The SAME key the voice round asks (voiceRound.ts
       ANCHOR_QUESTIONS): one answer, whichever way it was given. */
    prompt: "Would you prefer staying near your office or college? If yes, would a max distance of 10 km be fine to commute?",
    promptFor: (a) => {
      /* The NAME and PIN only, never the whole address (PM 2026-12-10) -
         anchorShortName picks the part, and drops "the", which reads
         oddly in front of a company name. */
      const name = anchorShortName(a.anchor_address ?? "");
      if (name)
        return `Would you prefer staying near ${name}? If yes, would a max distance of 10 km be fine to commute?`;
      /* NO ADDRESS YET, so the question names whatever Ally does know.
         PM 2026-12-14: asking a UPSC aspirant who moved with their
         parents about "your office or college" names two things they do
         not have. Whoever actually moved is named instead. */
      const r = a.moved_reason ?? "";
      if (r === "medical" || r === "I moved for medical treatment, mine or someone else's")
        return "Would you prefer staying near the hospital? "
          + "If yes, would a max distance of 10 km be fine to travel?";
      const who = a.moved_for_who?.trim();
      if (who)
        return `Would you prefer staying near where ${otherMoverWorks(who)}? `
          + "If yes, would a max distance of 10 km be fine to commute?";
      const does = (a.occupation ?? "").split(MULTI_SEP).map((x) => x.trim());
      if (does.includes("Student"))
        return "Would you prefer staying near your college? If yes, would a max distance of 10 km be fine to commute?";
      if (does.includes("Working professional") || does.includes("Freelancer"))
        return "Would you prefer staying near your office? If yes, would a max distance of 10 km be fine to commute?";
      return "Would you prefer staying near your office or college? If yes, would a max distance of 10 km be fine to commute?";
    },
    help: "Ally prefers a 10 kilometre radius - roughly 45 minutes in peak traffic - and keeps those areas in mind when suggesting where to live.",
    type: "choice",
    options: ["Yes, within 10 kilometres", "Yes, but further is fine too", "No, anywhere is fine"],
  },
  {
    key: "looking_for", group: "essential", mandatory: true,
    prompt: "What are you looking for from Ally?",
    /* The help line carries the examples the chips are too short to hold,
       and says plainly what each one means: essentials is grocery,
       chemist, hospital, school; exploring is cafes, malls and parks.
       "or type it below" went on 2026-12-21 with the text box - the way
       to say something else is the Other chip now. */
    help: "Pick what you want from Ally - the essentials are grocery, chemist, hospital and school; "
      + "exploring is cafes, malls and parks. Nothing here? Tap Other and tell Ally in your own words. "
      + "This is what Ally shows you first, the moment you're done here.",
    type: "multi", allowCustom: true,
    /* One per thing Ally actually does, one row each (PM 2026-12-21).
       The specific asks arrive on the ask screen. */
    optionsFor: () => LOOKING_FOR_THEMES,
  },


  /* --- their move, in the order a person tells it: what brought them,
         how long they're here, who came with them - and only then where
         their day happens. --- */
  {
    key: "moved_reason", group: "situation",
    prompt: "Which of these best describes you?", type: "choice",
    /* PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at 5.59.01
       PM"), verbatim: "User had already sprcified tha she is moving
       because her husband moved" - and this screen still asked, with no
       chip that fit a spouse's move. Two things changed. (1) The chip:
       "I moved for my spouse's job" is on the list, so a person moving
       with a transferred spouse is never forced into "Something else".
       (2) The re-ask: no deterministic rule reads the free text (PM rule
       2026-12-04), so the recognition lives in the AI review - clarifier
       v9 names moved_reason (and moved_with) in skip_questions when the
       person already SAID why they are moving. Without MISTRAL_API_KEY
       nothing is skipped and this is asked, as every rule before agreed. */
    /* PM 2026-12-14: "User had specified that she moved because her
       boyfriend found a job. That user input MUST BE SAVED." It could
       not be. The only someone-else chip said SPOUSE, so a boyfriend's
       job - or a parent's, or an uncle's - mapped to nothing, nothing
       was pinned, and the screen asked a question she had already
       answered. The chip below covers all of them; moved_for_who
       carries WHO, in her own words. */
    /* PM 2026-12-14 set the whole taxonomy, and what each one makes
       Ally ask for:

         own job, or a transfer to a new place with the same office
                                      -> their own office
         someone close moved for work -> THAT person's office
         studies, or exam prep        -> their own college
         remote work for a while      -> nothing
         freelancing or between jobs  -> nothing
         medical treatment, theirs or
           someone else's             -> the hospital
         they just wanted to live here-> nothing

       The first chip now says "or my office moved me here", because a
       transfer within the same employer is the same question; the last
       two are new, and nothing before them could carry a person who
       moved for treatment or who is between jobs. */
    /* PM 2026-12-21: "User was again asked this question ---> Since you
       are a professional, what is your office name and address in
       Bengaluru? Mandatory ... though he said he is looking for a job."

       He had written "I am looking to find a job here" and "Looking for
       full time work currently", and the closest chip was "I moved for a
       job, or my office moved me here" - which says the job already
       exists. Stored as `job`, it put him on the branch that asks for an
       office, and that question is mandatory. Moving to a city TO LOOK
       for work is one of the commonest reasons there is to move in
       India, and it had no chip at all: "freelancing or between jobs"
       is a different thing, and is about now rather than about why. */
    options: ["I moved for a job, or my office moved me here",
              "I moved to look for work or start something of my own", "I moved for my spouse's job", "I moved because someone close to me moved for work", "I moved for my studies", "I'm here on a staycation or travelling", "I'm freelancing or between jobs right now", "I moved for medical treatment, mine or someone else's", "I'm a homemaker, not working right now", "Something else"],
    needsDetailWhen: "Something else",
    detailPrompt: "Tell us what describes you",
  },

  {
    key: "stay_length", group: "situation",
    prompt: "Is your stay in the city long term or short term?",
    help: "A short stay changes the plan: no house hunt, and Ally concentrates on what's near where you're staying.",
    type: "choice", options: ["Long term", "Short term, under four months", "Not sure yet"],
  },

  {
    key: "moved_with", group: "situation",
    prompt: "Did you move alone or with company?",
    /* Worded for someone still packing: "Did you move..." is a strange
       question to a person whose flight is next week (PM report
       2026-12-03: "if user has not arrived, how can user move in with
       friends?"). arrived_on comes before this in the flow, so the
       person's own answer picks the tense. */
    promptFor: (a) =>
      a.arrived_on === NOT_ARRIVED_YET
        ? "Who are you planning to move to the city with?"
        : "Did you move alone or with company?",
    type: "choice",
    options: ["On my own", "With family", "With friends", "Family joining later"],
    /* PM report 2026-12-04 ("Why is this question prompted? User already
       specified in a previous question that the user is moving because
       her husband shifted due to work"): the rich answer can say who is
       coming, so the AI review of the rich answer may name this question
       as already answered; no keyword rule does. */
  },


  /* --- private. Shown once, and never to anyone else. --- */
  {
    key: "marital_status", group: "you",
    /* PM 2026-12-21: "User said 'I am engaged'. Yet, the question asked
       to the user was -> Single or married? ... We can add more options
       such as committed and engaged too."

       Three chips, and his answer was none of them. The AI review had to
       round "I am engaged" to the nearest one and stored Single, with
       the word itself kept only in marital_note - so the screen came
       back asking him something he had answered, and his profile said he
       was single. It is the same report as 2026-12-14 ("User said she is
       single but committed. BUT summary says you are single"), which was
       answered with the free-text note; the note was a patch over a
       vocabulary that was too small, and this is the vocabulary.

       marital_note STAYS: a chip can be exact without being the whole
       story ("married, long distance"). It is no longer the only place
       a common status can live. */
    prompt: "What's your relationship status?", type: "choice",
    options: ["Single", "In a relationship", "Engaged", "Married", "Prefer not to say"],
    /* PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at 6.03.45
       PM"), verbatim: "Whether I am single or married was already
       secified in a previous question" - the person had said she is
       moving with her husband and kids, and this screen was asked
       anyway. No deterministic rule reads the free text (PM rule
       2026-12-04): the recognition lives in the AI review - clarifier
       v11 names marital_status in skip_questions (and pins "Married")
       when the person's own words name their husband or wife. Without
       MISTRAL_API_KEY nothing is skipped and this is asked, as every
       rule before agreed. */
  },


  /* --- more of who they are, matching what Profile and Settings store:
         languages, marital status, occupation, the work itself, passion.
         EACH is skipped if the rich answer covered it - the chips on
         question 3 ask for these by name, and the deterministic read
         (clarify.ts) pins the stored value out of the text. --- */
  {
    key: "languages", group: "you",
    prompt: "Which languages do you speak? Pick all that fit.",
    type: "multi", options: LANGUAGES,
    allowCustom: true,
    help: "Pick from the list and type anything else you speak - Ally keeps your words.",
  },

  /* RETIRED question "profession" ("And what exactly do you do?"):
     PM report 2026-12-04, verbatim: 'Why is "what exactly do you do shown" when user said in previoys screen she is a house wife' (screenshots "Screenshot 2026-12-04 at 6.07.21 PM.png", "Screenshot 2026-12-04 at 6.07.27 PM.png"). The exact-work prompt is not a question of its own any more: it is this question's OWN detail (the needsDetailWhen mechanism the PM has kept all along, like moved_reason's "Something else"), so a person who picks only Homemaker (or Student, Retired, Currently not working) is never asked "And what exactly do you do?" A homemaker-only pick never sees the prompt; the
     Working professional pick does. The profession FIELD stays (the
     Profile row, the AI review's pinning, behaviour and profileText read
     it), it is asked for by the "What I do" chip's `also` list, and it is
     filled by this screen's detail - it is no longer a question with a
     screen of its own. */

  {
    key: "occupation", group: "you",
    /* PM rule 2026-12-08, verbatim: "User MUST not be allowed to select
       mutually exclusive descriptions. e.g student cant be retired."
       Screenshot: all six chips lit at once - Student, Working
       professional, Homemaker, Freelancer, Currently not working,
       Retired - which is a person who is a studying working retired
       homemaker freelancer with no work. The prompt said "Pick all that
       fit" and the chips obliged. These six describe ONE situation at a
       time, so the question is exclusive: one chip only, and the prompt
       says so. */
    prompt: "Which of these describes you best?",
    type: "multi",
    exclusive: true,
    options: ["Student", "Working professional", "Homemaker", "Freelancer", "Currently not working", "Retired"],
    /* The exact-work detail rides THIS screen, shown only when a working
       pick is in the selection. PM report 2026-12-04, verbatim: 'Why is "what exactly do you do shown" when user said in previoys screen she is a house wife' (screenshots "Screenshot 2026-12-04 at 6.07.21 PM.png", "Screenshot 2026-12-04 at 6.07.27 PM.png"). The exact-work prompt is not a question of its own any more: it is this question's OWN detail (the needsDetailWhen mechanism the PM has kept all along, like moved_reason's "Something else"), so a person who picks only Homemaker (or Student, Retired, Currently not working) is never asked "And what exactly do you do?" */
    needsDetailWhen: ["Working professional", "Freelancer"],
    detailPrompt: "And what exactly do you do?",
    detailHelp: "For example: I work as a product manager.",
    detailKey: "profession",
    /* PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER"): the answered-field branch rule is gone too. The AI review
       that pinned the field may also name this question as already
       answered; no rule does. */
  },

  {
    key: "passion", group: "you",
    prompt: "What are you passionate about? What do you do for fun?",
    help: "Hobbies, side projects, the thing you lose track of time doing.",
    type: "long", voice: true,
  },

  {
    key: "food_veg", group: "you",
    prompt: "Tell us about your eating preferences - pick all that fit.",
    type: "multi", options: EATING_PREFERENCES,
    allowCustom: true,
    help: "Anything you eat that isn't here, type it in below - Ally keeps your words.",
  },

  {
    /* PM 2026-12-07: "This question tea or coffee how do you take it, is
       incorrect if user specified neither tea nor coffee in the earlier
       tell me about yourself question." She had said vegetable juice, and
       the screen came back headed "Coffee or tea, and how do you take
       it?" with "vegetable juice" sitting in the box under it - the
       question arguing with the answer it was showing.

       Reworded rather than made conditional. A conditional would have to
       read her words and guess whether they name a hot drink, which is
       both a deterministic read of free text (PM rule 2026-12-04) and
       fragile - "kahwa", "sulaimani", "cold brew" would each need
       knowing. A question that fits every answer cannot contradict one.
       The two common cases keep their nudge in the help line, which
       already named them and already said "or none of it". */
    key: "food_drink", group: "you",
    prompt: "What do you usually drink, and how do you take it?", type: "text",
    help: "For example: filter coffee, chai, green tea, fresh juice, or none of it.",
  },


  /* PM rule 2026-12-04 ("This question makes no sense. Pls remove", on the
     "Where does your day usually happen?" screen): the day-place question
     is RETIRED from the onboarding flow. The ANCHOR survives as a field:
     the Profile's edit screen sets it, and nothing asks for it here (the
     deterministic anchorIn read that pinned a volunteered day-place is
     gone with the rest of the layer - PM rule 2026-12-04). */

  /* --- about you. Nothing a keyword rule reads from question 3 skips
         any of these (PM rule 2026-12-04); only the AI review of the
         rich answer may name one as already answered. --- */
  {
    key: "weekdays", group: "you",
    prompt: "What does your typical weekday look like?", type: "long", voice: true,
  },

  {
    key: "weekends", group: "you",
    prompt: "How do you like to spend a weekend?", type: "long", voice: true,
    /* PM report 2026-12-04 (screenshot "Screenshot 2026-12-04 at 6.01.21
       PM"), verbatim: "On weekend I like to " was already specified in a
       previous question" - and this screen was asked anyway. No
       deterministic rule reads the free text (PM rule 2026-12-04): the
       recognition lives in the AI review - clarifier v10 names
       weekends (alone, never as a set with weekdays/free_time) in
       skip_questions when the person already SAID how they spend their
       weekends. Without MISTRAL_API_KEY nothing is skipped and this is
       asked, as every rule before agreed. */
  },

  {
    key: "free_time", group: "you",
    prompt: "What would you do with a free evening?", type: "long", voice: true,
  },

  {
    key: "hopes", group: "you",
    prompt: "What will make your stay comfortable, pleasant and memorable?", type: "long", voice: true,
  },

  {
    key: "meeting_people", group: "you",
    prompt: "Which of these sound like you? Pick as many as fit.",
    help: "There's no wrong mix. Ally uses this to decide whether to introduce you or wait for you to ask.",
    // Personality types with an example each, multi-select: one label never
    // fits a whole person.
    type: "multi", options: PERSONALITY_TYPES,
  },


  /* --- what never to suggest. A hard filter on every later suggestion. --- */
  {
    key: "absolute_nos", group: "you",
    prompt: "Anything you dislike and would never want Ally to suggest?",
    help: "For example: never a mall, never a crowded bar, never a big ticketed event, never anything that needs booking weeks ahead. Ally will never put these in front of you.",
    type: "tags",
  },


  /* --- preferences --- */
  {
    key: "spend_max", group: "preferences",
    prompt: "What is the most you'd spend at a time on food, coffee or a meal out?",
    help: "For example: ₹150 for a coffee, ₹400 for a meal, ₹1,500 for a nice dinner. A default, not a limit.",
    type: "money",
    validate: (v) => (MONEY_RE.test(v.trim().replace(/[,\s]/g, "")) ? null : MONEY_ERROR),
  },

  {
    key: "open_to_meet", group: "preferences",
    prompt: "Are you open to finding company for everyday things - shopping, a coffee, an event?",
    help: "Ally only ever introduces people who said yes, and only based on your preference here. This is not a dating app. Your preference is private.",
    type: "choice",
    /* Gender preference ONLY (2026-12-03). Occupation, student status and
       the like are deliberately absent: matching reads those from the
       profile, so this question never re-asks what the profile already
       owns. "Open to both" is the default yes for anyone with no gender
       preference. */
    options: ["Yes, preferably women", "Yes, preferably men", "Yes, open to both", "Not right now"],
  },

  {
    key: "checkin_ok", group: "preferences",
    /* PM rule 2026-12-09, verbatim: "Whatsapp has been removed from the
       app. hence Whatsapp must not be mentioned in the question": the
       word WhatsApp is gone from the question text and its options, in
       the same shape as the Connections row removal (PM 2026-12-08).
       The backend integration is untouched (PM rule 2026-12-08, kept). */
    prompt: "Will you be OK if we check with you via email to get your feedback on our suggestions, to remind you of a scheduled plan, or to know how you are doing in general?",
    help: "Say no and everything stays in the app. You can change this any time on Settings.",
    type: "choice",
    options: ["Yes, that's fine", "Only on email", "No, in the app only"],
  },

  /* --- helping. PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER"): the settled-only branch rule is gone; a newcomer
         sees it too, and the help line already lets them answer for
         later. The AI review may skip it for someone it reads as newly
         arrived; no rule does. --- */
  {
    key: "helper_role", group: "helping",
    prompt: "Would you be open to being reached by newcomers?",
    /* PM instruction 2026-12-07, verbatim: "THIS QUESTION MUST BE
       REPHRASED FOR NEW USERS TO SAY 'ARE YOU OPEN TO HELPING NEW
       PEOPLE ONE YOU SETTLE IN THE CITY AND ARE COMFORTABLE?' NOT
       APPEAR."
       The 2026-12-04 complaint ("WHY SHOULD THIS QUESTION APPEAR FOR A
       USER WHO HERSELF IS A NEWCOMER?") was read by clarifier v15 as
       "do not ask a newcomer this", and the AI review skipped it. The
       real objection was the WORDING: being "reached by newcomers"
       reads as absurd to someone who arrived last week. Asked as a
       thing for LATER, it is a fair question for a newcomer - and a
       newcomer is exactly who becomes a local a year from now, so
       removing it loses the people Ally most needs. v20 retires the
       skip; this rewords instead. */
    promptFor: (a) =>
      a.is_new === IS_NEW_YES
        ? "Once you've settled in and feel comfortable, would you be open to helping people who are new here?"
        : "Would you be open to being reached by newcomers?",
    help: "You can answer for later, once you feel settled. Saying no means you're never surfaced to anyone.",
    type: "choice",
    options: ["Answer questions about my area", "Be company for someone", "Both", "Neither"],
  },

];

/* PM 2026-12-24: the ANSWER GATE lives in the page, not in these flags - every
   question SHOWN is mandatory there (Next stays disabled until the current
   question is answered; canPassEmpty is gone). The flags below still mark
   the originally-mandatory questions, because the review's mustAsk logic
   reads them: a review-filled MANDATORY question is shown once with its
   pinned value, while any other answered question is simply stepped over. */

/** The questions that apply, in order. PM rule 2026-12-04 ("REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN DECIDING WHICH QUESTION TO SHOW TO THE USER"): NOTHING about the answers
    decides which question shows - every question applies to everyone.
    Only the AI review's skip list (screenFlow's second argument) removes
    a question, and nothing else ever does. */
/* What the AI pinned, shown back as the chip the person would have
   tapped.
 *
 * PM 2026-12-08: "I am a home maker and I moved due to spouse's work
 * must have been pre selected since user already provided these
 * responses in 'tell me about yourself'", and the same for "Who are you
 * planning to move to the city with?"
 *
 * A chip is selected by an exact string match against the stored answer,
 * and two questions can never satisfy it:
 *
 *   moved_reason stores a CODE - one per chip, "job" | "transfer" |
 *   "study" | "staycation" | "homemaker" | "other"
 *   - because the clarifier's schema is a code union and the chips
 *   are whole sentences. "transfer" matches no chip, ever.
 *
 *   moved_with stores the person's OWN WORDS ("my husband and two
 *   kids"), which match no chip either.
 *
 * When the question is skipped none of this shows. When it is not -
 * the model varies, and the review call can fail - the person is asked
 * something they have already answered, with nothing selected, which is
 * exactly what they reported.
 *
 * The code mapping below is CLOSED and documented: one code per chip,
 * written once here rather than guessed at the screen. Free text
 * is NOT mapped - guessing that "my husband and two kids" means "With
 * family" is a deterministic read of their words (PM rule 2026-12-04),
 * and the screen shows their own words as their own chip instead. */
const MOVED_REASON_CHIP: Record<string, string> = {
  job: "I moved for a job, or my office moved me here",
  job_search: "I moved to look for work or start something of my own",
  freelance: "I'm freelancing or between jobs right now",
  medical: "I moved for medical treatment, mine or someone else's",
  transfer: "I moved for my spouse's job",
  /* Without this the new chip pins a code that lights nothing, so the
     screen came back blank on an answer she had given (the round-trip
     test caught it). */
  close_other: "I moved because someone close to me moved for work",
  study: "I moved for my studies",
  staycation: "I'm here on a staycation or travelling",
  homemaker: "I'm a homemaker, not working right now",
  other: "Something else",
};

/** The option a stored answer should light up, or the answer itself when
    it is the person's own words and belongs on screen as it is. */
/** Which of anchor_goes_out's five answers a wording means, so the same
 *  answer can be recognised across every set optionsFor offers. */
function goesOutClass(v: string): string {
  const t = v.trim();
  if (/^some days/i.test(t)) return "mixed";
  if (/^no fixed place/i.test(t)) return "nofixed";
  if (/(haven't joined|don't have) one here yet/i.test(t)) return "none";
  if (/from home$/i.test(t)) return "home";
  return "out";
}

export function storedAsOption(key: string, stored: string, answers?: Answers): string {
  if (key === "moved_reason") return MOVED_REASON_CHIP[stored] ?? stored;
  /* PM 2026-12-27, from two reports of one screen.
     (1) The dancer's screen showed FIVE chips, two saying the same thing -
         "I work from home" and "I work or study from home", the second
         selected.
     (2) "those two pins to its right vanished the moment I clicked the
         selected one."
     One cause. chipsOf publishes the NEUTRAL wording to the AI review's
     schema while the screen shows wording tailored to the person, and
     nothing translated between them - so the review could only answer in
     words the screen never offers. OnboardingFlow renders an off-list
     answer as an EXTRA chip so it is at least visible, and that chip
     exists only while it is the chosen one: tap a real option and it
     disappears, taking the row's layout with it.
     Translating here means there is no off-list answer to begin with, so
     no extra chip is ever added and none can vanish. */
  if (key === "anchor_goes_out" && answers) {
    const shown = questionByKey(key)?.optionsFor?.(answers) ?? [];
    if (shown.length === 0 || shown.includes(stored)) return stored;
    const want = goesOutClass(stored);
    /* The same answer in this screen's words; failing that, any answer
       that gates the SAME WAY - a student is offered no "no fixed place",
       and "I study from home" asks for no address either. */
    return shown.find((o) => goesOutClass(o) === want)
      ?? shown.find((o) => NO_FIXED_PLACE.has(o) === NO_FIXED_PLACE.has(stored))
      ?? stored;
  }
  return stored;
}

export function applicableFor(a: Answers): Question[] {
  /* PM sequence 2026-12-04, verbatim: home_area is asked "only of user
     says earlier that he has not found a long term place to stay". This
     one branch is the PM's own explicit instruction on her ordered list,
     quoted here - not a heuristic; every other question applies to
     everyone, and only the AI review's skip list ever removes one. */
  /* PM 2026-12-08, verbatim: "If the user mentioned that she / he is
     moving for her work or his work or huband's or wife's work - ask the
     office name / office address in following onboarding question.
     Similarly if someone as moved for study, ask the college name /
     address in the following onboarding questions." The second explicit
     branch of the same shape: the office-or-college question applies only
     when the moved_reason answer names work (own or a spouse's) or
     studies. The stored answer is matched against a CLOSED set of the
     six forms that answer can hold - three chips and their three codes -
     never against free text (PM rule 2026-12-04). */
  const WORK_OR_STUDY = new Set([
    "I moved for a job", "I moved for a job, or my office moved me here", "job",
    /* Treatment is a place their days are built around too, and the one
       they most need to be near (PM 2026-12-14). */
    "I moved for medical treatment, mine or someone else's", "medical",
    "I moved for my spouse's job", "transfer",
    /* Someone close who is not a spouse - a boyfriend, a parent, an
       uncle (PM 2026-12-14). Their workplace anchors the day exactly as
       a spouse's does. */
    "I moved because someone close to me moved for work", "close_other",
    "I moved for my studies", "study",
  ]);
  /** Would the office-or-college question be asking about a place of
   *  THEIR OWN - their campus, their office - rather than the workplace
   *  of whoever else moved? It mirrors anchor_address's own promptFor,
   *  branch for branch and in the same order, because it decides whether
   *  "do you go out, or work from home?" is even a question about them.
   *  (PM 2026-12-20: a home-schooled student has no campus; someone
   *  whose wife's office anchors the household still needs her address,
   *  whether or not HE leaves the house.) */
  /** THEY CAME HERE TO LOOK FOR WORK, so there is no workplace at all -
   *  no address to give, and no commute to measure.
   *
   *  PM 2026-12-21, the third report of this question: "I moved or will
   *  move to Bengaluru because ...I am looking to find a job or start
   *  something of my own" -> "Since you are a professional, what is your
   *  office name and address in Bengaluru? Mandatory."
   *
   *  The fix earlier the same day made it WORSE. It taught asksOwnPlace
   *  about job_search, which removed the gate question - and
   *  anchor_address then fell through asksOwnPlace's early return to
   *  `hasOwnAnchor`, which is true for anybody whose occupation chip
   *  says Freelancer or Working professional. So the address was still
   *  demanded, and the one answer that could have removed it ("I don't
   *  have one here yet", on the gate) was no longer on the screen.
   *
   *  All three anchor questions read THIS, first, so they cannot drift
   *  apart again. A student still has a campus, so Student wins here
   *  exactly as it does everywhere else in this chain. */
  /** The code, and both chip wordings it has had - the shorter one is
   *  stored on answers given before it was widened to cover starting
   *  something of their own (PM 2026-12-21). */
  const LOOKING_FOR_WORK = new Set([
    "job_search",
    "I moved to look for work or start something of my own",
    "I moved to look for work",
  ]);
  const cameToLookForWork = (ans: Answers) => {
    if (!LOOKING_FOR_WORK.has(ans.moved_reason ?? "")) return false;
    return !(ans.occupation ?? "").split(MULTI_SEP).map((x) => x.trim()).includes("Student");
  };
  const asksOwnPlace = (ans: Answers) => {
    const does = (ans.occupation ?? "").split(MULTI_SEP).map((x) => x.trim());
    if (does.includes("Student")) return true;   /* student wins, as the prompt does */
    const r = ans.moved_reason ?? "";
    if (r === "medical" || r === "I moved for medical treatment, mine or someone else's") return false;
    if (ans.moved_for_who?.trim()) return false;
    if (r === "I moved because someone close to me moved for work" || r === "close_other") return false;
    if (r === "I moved for my spouse's job" || r === "transfer") return false;
    return does.includes("Working professional") || does.includes("Freelancer")
      || r === "I moved for my studies" || r === "study"
      || r === "I moved for a job" || r === "job";
  };
  /** A place of their OWN that anchors the day: study, or work. */
  const hasOwnAnchor = (ans: Answers) => {
    const does = (ans.occupation ?? "").split(MULTI_SEP).map((x) => x.trim());
    return does.includes("Student") || does.includes("Working professional")
      || does.includes("Freelancer");
  };
  return QUESTIONS.filter((q) => {
    if (q.key === "home_area") return a.has_place !== "Yes";
    /* PM 2026-12-08, verbatim: "If the user has not found a place yet
       to stay long term, ask the user whether they intend to stay
       closer to office or college (preferred within 10 km radius)?"
       The same branch as home_area: only a person still without a long
       term place is asked where they would rather live. */
    /* PM 2026-12-20: asked only of the people whose OWN campus or office
       was about to be asked for, and only while an address is still worth
       having - someone who already has a long term place is asked none of
       these three. */
    if (q.key === "anchor_goes_out")
      return a.has_place !== "Yes" && !cameToLookForWork(a) && asksOwnPlace(a);
    if (q.key === "anchor_nearer") {
      if (a.has_place === "Yes") return false;
      if (cameToLookForWork(a)) return false;
      /* NOTHING TO BE NEAR, because they do not go out to it (PM
         2026-12-20). An address they typed anyway still counts - the
         question is then about a real place. */
      if (asksOwnPlace(a) && noFixedPlace(a) && !a.anchor_address?.trim()) return false;
      /* THERE HAS TO BE SOMETHING TO BE NEAR. PM 2026-12-14: a UPSC
         aspirant who moved because their parents did was asked whether
         they wanted to live within 10 km of "your office or college" -
         they have neither, and the question "becomes wrong to be
         asked". It is asked when Ally knows of a place that anchors
         their day: an address they gave, their own study or work, or
         the move of someone they named. */
      return !!a.anchor_address?.trim()
        || !!a.moved_for_who?.trim()
        || hasOwnAnchor(a)
        || WORK_OR_STUDY.has(a.moved_reason ?? "");
    }
    /* PM 2026-12-13: asked of a student or a working professional, and
       "ONLY IF USER SAYS IN EARLIER QUESTION THAT HE/SHE HAS NOT FOUND A
       PLACE TO STAY YET". The has_place gate now covers every path to
       this question, not just the two new ones: the address exists to
       measure a commute from, and someone who already has a place has
       nothing left to measure. It is the same gate home_area and
       anchor_nearer already use. */
    if (q.key === "anchor_address") {
      if (a.has_place === "Yes") return false;
      /* Read BEFORE hasOwnAnchor, which is the line that kept asking
         (PM 2026-12-21, third report). An occupation chip says what
         somebody does; it does not say they have a workplace here. */
      if (cameToLookForWork(a)) return false;
      /* THE HOME-SCHOOLED STUDENT AND THE REMOTE WORKER (PM 2026-12-20).
         There is no college address and no office address to give, so a
         MANDATORY question asking for one cannot be answered at all. */
      if (asksOwnPlace(a) && noFixedPlace(a)) return false;
      /* ...or the move was somebody else's, and they named them (PM
         2026-12-14: parents, a father, a fiance, an uncle - none of
         which any chip covered). */
      return hasOwnAnchor(a)
        || !!a.moved_for_who?.trim()
        || WORK_OR_STUDY.has(a.moved_reason ?? "");
    }
    return true;
  });
}

/** The screens the person actually walks (PM request 2026-12-03): the
    applicable questions minus the AI review's skips, minus any question
    another question asks on its own screen (moved_from asks the
    destination city). A paired question returns to its own screen the
    moment its host leaves the flow - a settled local, or a move the
    review skipped - so it is never lost and never asked twice. */
/** The five list questions (clarify.ts owns the canonical export; this
    module cannot import it back - clarify imports this one). A list
    answer pins but never skips: the screen returns with the chips
    showing so more can be added. */
const LIST_QUESTION_KEYS: readonly string[] = [
  "food_veg", "food_drink", "looking_for", "languages", "meeting_people", "absolute_nos",
];

/**
 * The mandatory questions the AI review just ANSWERED on the person's
 * behalf - so the flow can ask them anyway.
 *
 * PM 2026-12-21, from two onboarding runs side by side: one was asked
 * "Have you found a long term place to stay in Bomdila yet?" and the
 * other went straight past it to the areas question. The review had
 * filled has_place from the free text in the second run.
 *
 * There are two ways the review can remove a question, and only one was
 * guarded. Naming it in skip_questions is refused for a mandatory
 * question (validSkips, clarify.ts). ANSWERING it was not refused at
 * all - and the flow steps over any question that has an answer, so a
 * mandatory question vanished through the second door.
 *
 * The pinned value is NOT thrown away: it pre-fills the chips, so the
 * person confirms with one tap, or corrects it. "Mandatorily ask" (PM
 * 2026-12-13) means the question is put to the person; it does not mean
 * Ally forgets what they already said.
 */
export function pinnedMandatory(
  extracted: Partial<Answers>,
  before: Answers,
): string[] {
  return Object.keys(extracted)
    .filter((k) => {
      const q = QUESTIONS.find((x) => x.key === k);
      if (!q?.mandatory) return false;
      /* Only what the REVIEW filled: a value the person typed themselves
         is already their answer. */
      const was = (before as Record<string, string | undefined>)[k];
      return was === undefined || was.trim() === "";
    })
    .filter((k) => {
      const v = (extracted as Record<string, string | undefined>)[k];
      return typeof v === "string" && v.trim() !== "";
    });
}

export function screenFlow(a: Answers, skip: Record<string, boolean> = {}): Question[] {
  const inFlow = applicableFor(a).filter((x) => !skip[x.key]);
  const pairedAway = new Set(
    inFlow.filter((x) => x.asksAlongside).map((x) => x.asksAlongside!)
  );
  /* PM 2026-12-18: a question whose answer is ALREADY STORED is never asked
     again. The AI review pins fields and names skips as two outputs of one
     call and they can drift apart - native_place pinned but not named, and
     "What is your native place?" came back anyway. This is not a read of
     the person's free text (PM rule 2026-12-04): it is a property of the
     stored answer, like the mandatory check. The five LIST questions are
     exempt - a partial list answer pins but the screen returns with the
     chips showing, so more can be added. about_you is exempt too: it is the
     first screen and its blob is not an answer to a wired question.
     MANDATORY questions are exempt as well - the destination city is
     mandatory and always shown, with the stored answer hydrating the
     cascade; the city always comes from the person's own pick, never a
     default. */
  const answered = new Set(
    Object.keys(a).filter((k) => {
      if (k === "about_you" || LIST_QUESTION_KEYS.includes(k)) return false;
      if (questionByKey(k)?.mandatory) return false;
      const v = (a as Record<string, unknown>)[k];
      return typeof v === "string" && v.trim() !== "";
    })
  );
  return inFlow.filter((x) => !pairedAway.has(x.key) && !answered.has(x.key));
}

export function questionByKey(key: string): Question | undefined {
  return QUESTIONS.find((q) => q.key === key);
}

export const MANDATORY_KEYS = QUESTIONS.filter((q) => q.mandatory).map((q) => q.key);

export const GROUP_LABEL: Record<Question["group"], string> = {
  essential: "The basics",
  you: "About you",
  situation: "Your move",
  private: "Private",
  preferences: "How Ally reaches you",
  helping: "Helping others",
};

/* The canned SAMPLE_SPEECH stand-in that used to live here is DELETED
   (PM instruction 2026-12-08: "SPEECH_TO_TEXT is added in .env.local to
   allow user to speak out his details during onboarding rather than
   type answers in 'tell me about yourself'. It will capture his speech
   to text and save in DB after analysis. Deepgram Nova-3 is used for
   this."). The mic is real now: MediaRecorder captures the speech and
   /api/stt sends it to Deepgram Nova-3, so a transcript the person
   never spoke is gone - an invented answer stored as the person's own
   words is exactly what the no-deterministic-layer rule (PM 2026-12-04)
   forbids. The real transcript lands in the answer box, editable
   before it is saved, and the /api/clarify review reads it like any
   typed answer. */

/** The chips a question actually offers, read from this catalogue.
 *
 *  The clarify schema and sanitizeExtracted both build their closed sets
 *  from THIS, rather than from a hand-copied list. Twice in 2026-12 a
 *  hand-copied list drifted from the screen - moved_reason lost
 *  "staycation" and "homemaker", gender lost "Other" - and each time the
 *  person had already answered, the model had no allowed value that fitted,
 *  and the screen came up blank. Reading the chips from the one place that
 *  defines them makes that drift impossible rather than merely tested for.
 */
export function chipsOf(key: string): string[] {
  return questionByKey(key)?.options ?? [];
}

/** The office or college as a QUESTION should name it: the place's name and
 *  its PIN code, nothing else.
 *
 *  PM 2026-12-10, verbatim: "You don't need to write the full address
 *  because it looks very clumsy. You just have to write the company or the
 *  office name and slash and dash the pin code in the question so that it
 *  looks cleaner." The whole anchor_address answer used to be pasted into
 *  the prompt, so the screen asked "Would you prefer staying near the
 *  Excellogics Tech Solutions Pvt Ltd STPI Kohima Centre, Directorate of
 *  IT& C Building, Thizama, Road, Kohima, Nagaland 797001?".
 *
 *  The answer is the person's own words and is NOT rewritten - this only
 *  chooses which part of it the question says back. The name is the first
 *  line, or what precedes the first comma; the PIN is the six-digit number
 *  an Indian address ends with. Either may be absent, and then only the
 *  other is used.
 */
/* A singular word that happens to end in "s". Without this, "my boss"
   would be read as a plural: the question would say "where your boss
   work", and the possessive would come out "your boss' office". */
const SINGULAR_S = new Set(["boss", "niece", "fiancee", "fiance"]);

/** "my parents" -> "your parents'", "my father" -> "your father's".
 *
 *  PM 2026-12-14: the question that follows a move has to name WHOSE
 *  move it was - "it could be father, it could be boyfriend, it could be
 *  parents, it could be mother, whoever moved" - and it is read back in
 *  the second person, from the person's own word for them. Their word is
 *  kept: a fiance stays a fiance, never "partner". */
export function possessiveOther(who: string): string {
  const w = who.trim().replace(/^my\s+/i, "").replace(/[.!?]+$/, "").trim();
  if (!w) return "their";
  const lower = w.toLowerCase();
  const theirs = `your ${lower}`;
  return /s$/.test(lower) && !SINGULAR_S.has(lower) ? `${theirs}'` : `${theirs}'s`;
}

/** The same person, not possessive: "your parents". */
export function otherMover(who: string): string {
  const w = who.trim().replace(/^my\s+/i, "").replace(/[.!?]+$/, "").trim();
  return w ? `your ${w.toLowerCase()}` : "them";
}

/** "your parents work", "your fiance works" - the subject and its verb
 *  agreeing, which they did not when the verb was hard-coded. */
export function otherMoverWorks(who: string): string {
  const w = who.trim().replace(/^my\s+/i, "").replace(/[.!?]+$/, "").trim().toLowerCase();
  const plural = /s$/.test(w) && !SINGULAR_S.has(w);
  return `${otherMover(who)} ${plural ? "work" : "works"}`;
}

export function anchorShortName(address: string): string {
  const text = address.trim();
  if (!text) return "";
  const pin = /\b(\d{6})\b/.exec(text)?.[1] ?? "";
  const firstLine = text.split("\n").map((l) => l.trim()).find((l) => l !== "") ?? "";
  let name = (firstLine.split(",")[0] ?? "").trim();
  /* A first line that is only the PIN, or nothing but punctuation, names
     nothing - fall back to the PIN alone rather than printing a fragment. */
  if (name === pin || !/[A-Za-z]/.test(name)) name = "";
  if (name.length > 60) name = `${name.slice(0, 57).trimEnd()}...`;
  if (name && pin) return `${name} - ${pin}`;
  return name || pin;
}


/** A place answer in the ONE shape the place screens can show: "City, State".
 *
 *  PM report 2026-12-10, on the native-place screen coming up empty for an
 *  answer already given: that screen is two dropdowns, and they hydrate by
 *  parsing "City, State" out of the stored value. native_place was pinned
 *  as FREE TEXT, so the review could store "Kollam in Kerala" or "I'm from
 *  Kollam" - true to her words, and unparseable, so neither dropdown had
 *  anything to select and the question was asked again.
 *
 *  This is a closed-set match against the app's own state and city lists,
 *  the same discipline as the moved_reason codes - never a reading of free
 *  text. A state the list does not have, or a city that is not in that
 *  state, is NOT guessed at: the state alone is kept when only the state
 *  can be identified (the first dropdown then fills and the second waits),
 *  and nothing at all is kept when neither can be. Returns "" for that
 *  case, so the caller drops it.
 */
export function placeAnswer(said: string): string {
  const text = (said ?? "").trim();
  if (!text) return "";
  const hay = text.toLowerCase();
  /* The longest matching state wins, so "West Bengal" is not read as the
     "Bengal" inside it, and neither is a city's name mistaken for a state. */
  const state = [...MOVE_FROM_STATES]
    .sort((a, b) => b.length - a.length)
    .find((st) => hay.includes(st.toLowerCase())) ?? "";
  if (state) {
    const city = [...citiesInState(state)]
      .sort((a, b) => b.length - a.length)
      .find((c) => hay.includes(c.toLowerCase())) ?? "";
    if (city) return `${city}, ${state}`;
    /* A TOWN THE LIST DOES NOT CARRY IS STILL AN ANSWER.
       PM report 2026-12-20: "What is your native place?" was asked of
       somebody who had already given it in Tell Me About Yourself. They
       had named the town AND the state - "Meghpar, Gujarat" - and only
       "Gujarat" was kept, because Meghpar is not in the curated city
       list. The sanitiser was stricter than its own screen: that screen
       offers a type-your-own-city box exactly so an unlisted town passes
       (PM 2026-12-03, "all the cities are not listed"), and isRealPlace
       asks for a real state with the person's own words as the city.

       ONLY FROM A COMMA. "Meghpar, Gujarat" names its town; "I grew up in
       West Bengal" does not, and a looser rule read "up" as a town. The
       comma is the one separator that means "this is the place, that is
       its state" - anything else is prose, and guessing at prose is what
       rule 1 forbids. No comma, no town, and the state alone stands.

       This reads the MODEL's extracted native_place field, not her
       sentence - the same discipline as the moved_reason codes. */
    const before = text.slice(0, hay.indexOf(state.toLowerCase()));
    const segment = before.includes(",") ? before.slice(0, before.lastIndexOf(",")) : "";
    const word = segment
      .replace(/[^\p{L}\p{M}\s'-]+/gu, " ")
      .trim()
      .split(/\s+/)
      .pop() ?? "";
    /* Not a town: the words a sentence ends on before naming a state. */
    const NOT_A_TOWN = ["here", "there", "home", "place", "native", "village",
                        "town", "city", "india", "from", "in", "near", "the", "a"];
    const town = NOT_A_TOWN.includes(word.toLowerCase()) ? "" : word.slice(0, 60);
    return town.length >= 3 ? `${town}, ${state}` : state;
  }
  /* No state named. A city can still identify one, when it belongs to
     exactly one state - two states with a town of the same name is a
     genuine ambiguity, and guessing between them is what rule 1 forbids. */
  const hits = MOVE_FROM_CITIES.filter((c) => hay.includes(c.city.toLowerCase()));
  const states = new Set(hits.map((c) => c.state));
  if (hits.length > 0 && states.size === 1) {
    const longest = hits.sort((a, b) => b.city.length - a.city.length)[0];
    return `${longest.city}, ${longest.state}`;
  }
  return "";
}


/** The order the starters are offered in, PM 2026-12-13.
 *
 *  Their own sequence, and it tells a story rather than listing fields:
 *  the move first, then who they are, then their days, then their tastes,
 *  then what they want from Ally. A chip row that reads top to bottom is
 *  the difference between "here are eighteen boxes" and "here is what
 *  Ally would like to know".
 *
 *  A key missing from this list still appears, at the end - a new chip
 *  must never vanish from the screen because nobody added it here. */
export const ABOUT_YOU_ORDER = [
  /* native_place left this round on 2026-12-20 - it is asked before the
     round now. native_place_likes stays: it is about HOME, not about
     which place home is. */
  "moved_reason", "moved_with", "native_place_likes",
  "occupation", "languages",
  "marital_status", "housing", "weekdays", "weekends", "free_time",
  "food_veg", "food_drink", "passion", "absolute_nos", "meeting_people",
  "open_to_meet", "hopes",
];

/**
 * HOW MANY OF THE GUIDED SENTENCES HAVE BEEN ANSWERED.
 *
 * PM report 2026-12-21, with the screenshot: the caption read "sentence
 * 16 of 16", every sentence had an answer under it, and the milestone
 * still said 1/16 with Next greyed out - when the answers had been
 * SPOKEN.
 *
 * Two tests had drifted apart. The ten-second sequence asks "is there
 * anything after the starter?" (`!written.endsWith(seed)`), which a
 * spoken answer satisfies - so the sentences kept coming, all sixteen of
 * them. The counter asked a narrower question: is there anything after
 * the three dots ON THE STARTER'S OWN LINE. A typed answer is, because
 * the caret sits there. A SPOKEN one is not: the transcript is appended
 * as a row of its own, deliberately (PM 2026-12-10, "if the user adds or
 * speaks anything new using the mic again, those texts will be added
 * below"). So every spoken answer counted as nothing.
 *
 * One function now, used by both, and it reads the answer the way a
 * person reads it: a sentence is answered when there are words after its
 * dots OR on the rows beneath it, before the next numbered sentence
 * begins.
 */
export function guidedAnsweredCount(text: string): number {
  const lines = (text ?? "").split("\n");
  /* A guided starter is typed as "N. <seed>..." on a line of its own. */
  const isStarter = (l: string) => /^\s*\d+\.\s/.test(l);
  let answered = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (!isStarter(line)) continue;
    const dots = line.indexOf("...");
    let said = dots >= 0 ? line.slice(dots + 3) : "";
    /* Everything below it, up to the next sentence, belongs to it. */
    for (let j = i + 1; j < lines.length && !isStarter(lines[j]!); j += 1) said += lines[j]!;
    if (said.trim() !== "") answered += 1;
  }
  return answered;
}

/** The starters in the order they are offered. */
export const aboutYouChipsInOrder = (): typeof ABOUT_YOU_CHIPS =>
  [...ABOUT_YOU_CHIPS].sort((a, b) => {
    const ia = ABOUT_YOU_ORDER.indexOf(a.key);
    const ib = ABOUT_YOU_ORDER.indexOf(b.key);
    return (ia === -1 ? ABOUT_YOU_ORDER.length : ia) - (ib === -1 ? ABOUT_YOU_ORDER.length : ib);
  });

/** A starter with its live values filled in.
 *
 *  PM 2026-12-13 wrote the city and the app name into the starters
 *  themselves ("I moved or will move {CITY NAME} because", "What I'm
 *  hoping for {app name} is"). They are resolved HERE rather than written
 *  into the string, so the sentence says the person's own city instead of
 *  a placeholder - and when no city is known yet it reads as plain
 *  English rather than leaving a brace on screen. */
export function aboutYouSeed(seed: string, answers: Answers): string {
  /* {movedFrom} is the city they came FROM, which is asked before this
     screen, so it is known by the time the starter is typed.
 
     {nativePlace} is THEIRS, and is known now too. It used not to be -
     the native place was answered on the line above, inside this same
     box, so that half of the sentence had to stay generic ("my native
     place"). It became a wired question asked BEFORE this round on
     2026-12-20, so the city can be named. Both are stored "City, State"
     and both are read down to the city: a person says "Kollam", not
     "Kollam, Kerala". A native place given as a state alone keeps the
     state, which still reads. */
  const cityOf = (v: string | undefined) => (v ?? "").split(",")[0]?.trim();
  const from = cityOf(answers.moved_from);
  const native = cityOf(answers.native_place);
  return seed
    .replace(/\{nativePlace\}/g, native || "my native place")
    .replace(/\{city\}/g, answers.city?.trim() || "the city")
    .replace(/\{movedFrom\}/g, from || "where I moved from")
    .replace(/\{app\}/g, "Ally");
}


/** The questions Tell Me About Yourself did NOT answer.
 *
 *  PM 2026-12-13: "LIST DOWN THE QUESTIONS HERE WHICH ARE NOT ANSWERED BY
 *  USER IN 'TELL ME ABOUT YOURSELF'. E.G. --> HAVE YOU MOVED IN ETC."
 *
 *  The profile screen shows what Ally understood; this is its other half -
 *  what it still does not know. A person reading their profile cannot tell
 *  the difference between a thing Ally got wrong and a thing it was never
 *  told, and the second is the easier of the two to put right.
 *
 *  Only questions that APPLY to them, so someone who is not moving for work
 *  is never shown the office question as a gap. The prompt is the screen's
 *  own wording, so what is listed is exactly what they will be asked.
 */
export function unansweredQuestions(a: Answers): { key: string; prompt: string }[] {
  return applicableFor(a)
    .filter((q) => {
      if (q.key === "about_you") return false;      // the source, not a gap
      const v = a[q.key];
      return v === undefined || String(v).trim() === "";
    })
    .map((q) => ({ key: q.key, prompt: (q.promptFor?.(a) ?? q.prompt ?? "").trim() }))
    .filter((q) => q.prompt !== "");
}
