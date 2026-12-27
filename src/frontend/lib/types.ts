/* Shared types. In the full architecture these live in src/shared/ and are
   imported by both tiers (HLD section 11). They are here while the app server
   is a set of route handlers. */

export type UserStatus = "pending_consent" | "onboarding" | "active" | "suspended" | "removed";
export type VerificationState = "unverified" | "submitted" | "verified" | "failed" | "escalated";
export type MemberKind = "newcomer" | "settled";
export type AccountFlag = "broker" | "business" | "demo-local";
export type StaffRole = "moderator" | "super_admin";
/** Two roles, and a role is derived from the account email, never chosen
    in any form (items 23 to 25). */
export type AccountRole = "user" | "moderator";
export type HelperRole = "answer" | "company" | "both";
export type Channel = "app" | "whatsapp" | "email";
export type RequestKind = "fact" | "places" | "company" | "ask_locals" | "housing";
export type RequestStatus =
  | "routing" | "answered" | "awaiting_consent" | "notifying"
  | "no_match" | "not_sure" | "closed";
export type Audience = "anyone" | "women_only" | "custom";
export type Confidence = "high" | "medium" | "low";
export type SourceKind =
  | "checked_content" | "google_places" | "web_search"
  | "ally_records" | "local_answer" | "profile";
export type ContentGroup = "area" | "home" | "essentials" | "everyday" | "leisure" | "transport" | "formalities";
export type PlanStepStatus = "todo" | "done" | "skipped" | "not_relevant";
export type ThreadKind = "locals" | "housing" | "company" | "group";
/** A thread freezes once its outcome is answered, or after 7 days with no
    answer (items 13, 14). Frozen is terminal: it is never reopened. */
export type ThreadState = "open" | "collapsed" | "frozen" | "closed";
export type MessageStatus = "pending" | "sent" | "blocked";
export type CaseKind = "report" | "ai_flag" | "id_check" | "distress" | "misuse" | "underage";
export type CaseState = "open" | "in_review" | "decided";
export type ReportReason =
  | "harassment" | "fake_profile" | "broker_unlabelled"
  | "unsafe_behaviour" | "spam" | "other";
export type FeedbackAction =
  | "accept" | "reject" | "like" | "save" | "went" | "not_for_me" | "wrong";
export type SurveyInstrument = "settled" | "nps" | "helper_nps" | "satisfaction";
export type SurveyPart = "finding" | "routine" | "company" | "belonging";

export interface City { id: string; name: string; country: string; timezone: string; live: boolean; }

export interface Area {
  id: string;
  cityId: string;
  name: string;
  /** Pins are plotted here and nowhere else (PRD 8.3). Never a person's position. */
  centroid: { lat: number; lng: number };
  /** Percentage position on the schematic map surface, for the MEP's map stand-in. */
  plot: { x: number; y: number };
}

/**
 * A well-known public place inside an area, offered so a person can say where
 * they are asking from without giving an address. A landmark is a PLACE, not a
 * position: it is public, it is not where anyone lives, and it is the finest
 * granularity Ally will ever plot (PRD 8.3, R-05).
 */
export interface Landmark {
  id: string;
  areaId: string;
  name: string;
  /** Percentage position on the schematic map surface. */
  plot: { x: number; y: number };
}

/** Gender and age band live apart from the user, and are never serialised into
    any response about another person (PRD R-05, 8.3). */
export interface PrivateAttributes {
  userId: string;
  gender: "woman" | "man" | "other" | "undisclosed";
  /* Null until the person answers the age-group question (or an ID check
     reads it off a document): a default band would be an invented answer
     shown as theirs on the Profile screen (PM bug report, 2026-12). */
  ageBand: "18_24" | "25_34" | "35_44" | "45_plus" | null;
  /* Optional because the seeded rows and the default row predate it. The
     person's own answer in onboarding fills it (PM request 2026-12-03):
     "Single or married?" used to reach only the summary's prose. */
  maritalStatus?: "single" | "married" | "undisclosed";
}

export interface HelperSettings {
  userId: string;
  role: HelperRole;
  /** Who the helper is company for, asked only when the role includes
      company, as ONE row with a choice - not three separate rows.
      Optional: absent means "men / women", the existing behaviour. */
  companyFor?: "any" | "men" | "women";
  areas: string[];
  topics: string[];
  languages: string[];
  /** Per weekday, IST. 0 = Sunday. */
  hours: Record<number, [string, string] | undefined>;
  channels: Channel[];
  /** NO DEFAULT. null means the helper set no limit, which is not zero (R-33). */
  weeklyLimit: number | null;
  pausedUntil: string | null;
  stopped: boolean;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  initials: string;
  /** The city the person moved to, set by their own onboarding answer.
   *  null until they name it: nothing may assume a city for them (PM rule
   *  2026-12-09, verbatim: "Remove ALL the seeded Bangalore data from the
   *  Plan screen. Only show data fror the city the user moved to."). */
  cityId: string | null;
  homeAreaId: string | null;
  anchorAreaId: string | null;
  /* THE NAME BESIDE EACH ID, so a dead id can heal from cold.
   *
   * PM report 2026-12-20 ("Chhawla ... was not retained"): an area's id
   * depends on which source answered that fetch - Overpass mints
   * area-osm-<osmId>, the Google fallback area-g-<name-key>. The mirrors
   * fail routinely, the list is rebuilt from the other source, every id
   * in it changes, and a stored one is suddenly a dead reference: the
   * dropdown shows nothing picked and buildPicksAsync's `if (!area)
   * return;` empties the rails.
   *
   * areas.ts heals an id it has SEEN this process. These three fields are
   * what let it heal after a restart, when it has seen nothing. The name
   * is the stable thing about a neighbourhood; the id is not. */
  homeAreaName: string | null;
  anchorAreaName: string | null;
  /** The area Curated for you, Essentials and the next question all search.
      null means fall back to the home area (item 5). */
  searchAreaId: string | null;
  /** The name of searchAreaId - see homeAreaName. */
  searchAreaName: string | null;
  /** The nearest landmark, as the person typed it (item 45). Capped so it
      cannot become an address field, and still never a stored position:
      it is resolved to an AREA once (geocoding.forwardToArea) and the
      point is dropped, exactly as a shared location is. */
  searchLandmark: string | null;
  /** WHICH of the three controls set the search, so the other two can show
      as unset. PM 2026-12-14: "At any time, user do any of the 3 - select
      area from dropdown or enter landmark or select so that browser
      fetches current location", and each one clears the others. The
      resolved area still lives in searchAreaId and still drives curation;
      this only says where it came from, so the dropdown reads "Choose an
      area" when the person chose a landmark or their position instead. */
  searchOrigin: "area" | "landmark" | "position" | null;
  /** Monotonic token of the LAST "where" gesture (dropdown pick, landmark,
      position). Server actions can arrive out of order (a slow geolocation
      resolving after a dropdown pick), so a setter carrying a seq is
      ignored when it is not the newest gesture - the dropdown then cannot
      be reset by a stale action (PM report 2026-12-16, Nuna). */
  searchSeq: number;
  status: UserStatus;
  memberKind: MemberKind;
  staffRole: StaffRole | null;
  arrivedOn: string | null;
  /** PM 2026-12-27: set from the account_deletions row on hydration, so a
     deleted account is still recognisable on a cold lambda. */
  deletedAt?: string | null;
  verificationState: VerificationState;
  verificationDueAt: string;
  accountFlags: AccountFlag[];
  lanterns: number;
  yearsInCity: number;
  languages: Array<{ code: string; level: "basic" | "conversational" | "fluent" }>;
  interests: string[];
  /** updatedAt: the moment of the last save, for the "Updated: {date time}"
      pill beside the Shown/Hidden label on Settings (PM 2026-12-28). */
  publicSummary: { summary: string; visible: boolean; agreedAt: string | null; updatedAt?: string | null };
  /** What the submitted ID says, as typed from the document at upload:
      the name printed on it and the date of birth printed on it. Kept
      until the check decides, then applied or dropped. The exact date of
      birth is NEVER stored on the profile - only the age band is. */
  idDetails?: { name: string; dob: string } | null;
}

/** A way in. The role is derived from the email (rules.roleForEmail) and is
    deliberately NOT a field here: there is nothing for a form to set (item 24). */
export interface Account {
  id: string;
  /** Lowercased and unique. */
  email: string;
  /** scrypt, salted per account. null for an account created through Google. */
  passwordHash: string | null;
  via: "email" | "google";
  confirmedAt: string | null;
  userId: string;
  createdAt: string;
}

export interface Session { token: string; accountId: string; createdAt: string; }

export interface ConfirmToken {
  token: string;
  accountId: string;
  expiresAt: string;
  /** Single use. A second click on the same link is refused. */
  usedAt: string | null;
}

/** The stubbed mail transport, rendered at /dev/mail. Nothing leaves the machine. */
export interface OutboxMessage {
  id: string;
  to: string;
  subject: string;
  body: string;
  link: string | null;
  sentAt: string;
}

/**
 * The Google Calendar grant, per person (rhythm-and-calendar.md 3.3). The
 * refresh token is stored ENCRYPTED (lib/google-calendar.ts, AES-256-GCM
 * under GOOGLE_TOKEN_ENCRYPTION_KEY) - the plaintext never enters this store,
 * never appears in a cookie or a response, and revoking the connection
 * deletes the row outright.
 */
export interface CalendarGrant {
  userId: string;
  /** AES-256-GCM ciphertext, format set by encryptRefreshToken. */
  encryptedRefreshToken: string;
  grantedAt: string;
  /** Which permission this row is.
   *
   *  "write" is the original: one event per slot, reading nothing.
   *  "busy" is the freebusy read added on 2026-12-07 so the rhythm screen
   *  can see a clash. They are SEPARATE ROWS on purpose - granting one
   *  must never imply the other (PRD 8.7), and revoking one must not take
   *  the other with it. Absent means "write", so rows written before this
   *  existed keep their meaning. */
  kind?: "write" | "busy";
}

/** A block of time the person is not free, cached from Google's freebusy
    endpoint. START AND END ONLY: there is no title field, because the
    freebusy scope cannot return one. */
export interface BusyBlock {
  userId: string;
  start: string;
  end: string;
  fetchedAt: string;
}

export interface Profile {
  userId: string;
  summaryPrivate: string;
  /** When "How Ally sees you" was last saved, for the "Updated:" pill
      beside the "Private to you" label (PM 2026-12-28). */
  summaryUpdatedAt?: string | null;
  personality: { initiative: "low" | "medium" | "high"; socialEnergy: "introvert" | "ambivert" | "extrovert"; pace: "slow" | "steady" | "fast" };
  budgetDefaultMinor: number | null;
  currency: string;
  /* One value per chip on the moved_reason screen (PM report 2026-12-10).
     It was four for six chips, so a staycation and a homemaker had no code,
     the clarifier could return none, and the screen preselected nothing. */
  movedReason: "job" | "transfer" | "study" | "staycation" | "homemaker" | "other" | null;
  stayLength: "short" | "long" | "unsure" | null;
  movedWith: "alone" | "family" | "family_later" | null;
  fromAbroad: boolean;
  hasPlace: boolean;
  openToPeople: boolean;
  food: { vegetarian: boolean | null; drinks: string };
  /** A hard filter on suggestions, never a ranking penalty (R-13). */
  absoluteNos: string[];
  confirmedAt: string | null;
  /* "Summary at a glance" (profile tab). Each is asked once, in onboarding or
     the first check-in, and shown back verbatim. Undefined means not asked or
     not answered: the screen says "not set yet", never a guess. The current
     city and the move date are NOT here - they derive from the User (cityId,
     arrivedOn), which is where they were already recorded. */
  profession?: string;
  movedFrom?: string;
  nativePlace?: string;
  goals?: string;
  weekends?: string;
  passion?: string;
  /** The eating preferences picked in onboarding, stored as the person
      chose them ("Veg only | South Indian"), shown on the Profile tab. */
  eatingPreferences?: string;
}

export interface Learning {
  id: string;
  userId: string;
  statement: string;
  source: "feedback" | "review" | "checkin" | "rhythm";
  removedByUser: boolean;
  /** When the line was written. Carried on like/dislike learnings so the
   *  profile can show the date and time of the LATEST answer (PM
   *  2026-12-16). */
  at?: string | null;
  /** For like/dislike learnings: the item's latest status. One row per
   *  item, not one per press - a re-like or re-dislike replaces the row. */
  itemStatus?: "like" | "dislike" | null;
  placeId?: string | null;
}

/** One row per source actually fetched for one request. Nothing may be cited
    that is not here (PRD 13.2). */
export interface SourceFetch {
  id: string;
  requestId: string;
  sourceRef: string;
  kind: SourceKind;
  name: string;
  url: string | null;
  asOfDate: string;
}

export interface Place {
  googlePlaceId: string;
  name: string;
  areaId: string;
  categories: string[];
  /** Metres from the HSR Layout reference point used by the seed. */
  distanceM: number;
  travelTimeS: number;
  rating: number | null;
  reviewCount: number | null;
  reviewSummary: string | null;
  priceMinor: number | null;
  /** 0 = Sunday. [open, close] in 24h local time, or null when closed. */
  hours: Record<number, [string, string] | null>;
  /** What this place is actually like, used to build a reason. */
  qualities: string[];
}

export interface PlaceFlag {
  googlePlaceId: string;
  userId: string;
  verdict: "safe" | "caution" | "not_great" | "closed";
  atHour: number | null;
  /** Snapshotted at write time, in both directions (PRD 8.1). */
  authorVerified: boolean;
}

export interface EventItem {
  id: string;
  title: string;
  startsAt: string;
  areaId: string;
  bookingUrl: string;
  distanceM: number;
}

export interface ChatbotMessage {
  id: string;
  role: "user" | "ally";
  text: string;
  sources?: Array<{ name: string; url: string }>;
  /** The request this exchange created, so the thread is visible in /chats. */
  requestId?: string | null;
  at: string;
  /** The person's locked thumbs vote on Ally's response (PM 2026-12-16). */
  vote?: "like" | "dislike" | null;
  /** PM 2026-12-27: why Ally suggested something, when asked - personalised
     reason first. */
  whySuggested?: string[] | null;
}

export interface ChatbotSession {
  /** One id per chat session (PM 2026-12-17: one chat-list entry per
   *  session, not one per question). */
  id: string;
  open: boolean;
  messages: ChatbotMessage[];
  /** Set when the person crossed the chat out: the session is terminated,
   *  its messages are cleared from the home view (they stay in the database
   *  and in the chat list), and reopening starts a NEW session. */
  ended?: boolean;
}

/** A question drafted on /chats/new, waiting for the person to agree to
 *  Ally's AI summary before the map of notified locals is shown. */
export interface ChatDraft {
  id: string;
  question: string;
  summary: string;
  prefs: { gender: string | null; tags: string[]; areaId: string | null };
  createdAt: string;
}

export interface Source {
  name: string;
  date: string;
  confidence: Confidence;
  confidenceReason: string;
  /** Why this was recommended at all, in the person's own terms - the
   *  model's sentence when it gave one. Separate from the confidence
   *  reason: PM 2026-12-14 asked for both, on their own lines, because
   *  they answer different questions. */
  whyRecommended?: string | null;
  openUrl: string;
  /** The rating and the count are the FACTS and travel together. The
      summary is Google's own prose about the reviews and is often absent -
      it only writes one where there is enough review text - so it is
      optional, and its absence must not take the rating with it
      (PM 2026-12-07). */
  googleAttribution?: { rating: number; reviewCount: number; summary?: string; reviewsUrl: string };
}

export interface SafetyFlagView {
  kind: "safe" | "caution";
  percent: number;
  /** Required beside percent, so a percentage from four people is visibly that. */
  count: number;
}

/** A pick cannot exist without a distance, a reason and a source (PRD 8.1).
    The required fields are the enforcement. */
export interface Pick {
  id: string;
  rank: number;
  name: string;
  placeId: string | null;
  eventId: string | null;
  distanceM: number;
  travelTimeS: number | null;
  /** How the travel time was measured: the Routes API answers per mode, and
      the card shows the one worth naming. Null when no mode answered. */
  travelMode: "walk" | "twoWheeler" | "car" | null;
  reason: string;
  source: Source;
  safetyFlag: SafetyFlagView | null;
  unbacked: boolean;
  saved: boolean;
  categories: string[];
  /** Why this is in the list at all: one line per signal that lifted it.
      Personalisation that cannot be seen is a popularity list (PRD 4.7).
      PM rule 2026-12-07: this is ONLY the taste signals. The "what this
      place is" line is NOT baked here - it is computed when the card is
      rendered (store.pickWhyItFits), so the card and the detail page can
      never disagree about what a place is. */
  whyItFits: string[];
  /** The API's own review summary, carried so the rendered line can be
      computed live. The single source of truth for the card's description
      is format.ts usefulFor over `categories`, exactly as the detail
      page does. */
  reviewSummary: string | null;
  /** True when the travel time came from straight-line distance rather than
      the Routes API, so the Source popover can say it is an estimate. */
  travelTimeEstimated: boolean;
  /** For an event pick: when it happens. A FACT, so it is substituted here in
      code and never written into `reason` - the checker refuses digits in a
      writer-produced reason (PRD 13.2). */
  startsAt: string | null;
}

export interface AllyRequest {
  id: string;
  userId: string;
  kind: RequestKind;
  questionText: string;
  areaId: string | null;
  /** PM 2026-12-24: "Where should Ally look?" is multi-select, max 5 areas.
      areaId stays the primary; areaIds carries all of them. */
  areaIds?: string[];
  radiusKm: number;
  /** PM 2026-12-16: a HOUSING ask from an area row notifies only locals OF
      that exact area (Ashok Nagar), not a radius - unlike an ask from a
      pick, which is 10 km around the place. */
  areaOnly?: boolean;
  budgetMinor: number | null;
  audience: Audience;
  audienceText: string | null;
  includeBrokers: boolean;
  /** AI's one-line summary of what the person is looking for - what the
   *  locals' email leads with. Null for Ally's own curation requests. */
  summary?: string | null;
  /** Companion-flow preferences chosen on /chats/new: gender, interest
   *  hashtags, and an optional location. At least one must be set. */
  prefs?: { gender: string | null; tags: string[]; areaId: string | null } | null;
  /** PM 2026-12-17: home-chatbot requests carry their session id, so the
   *  chat list shows ONE entry per session, updated as it continues. */
  sessionId?: string | null;
  status: RequestStatus;
  routerLabel: RequestKind | null;
  needsLocalJudgement: boolean;
  answer: Array<{
    text: string;
    source: Source;
    /** Every citation the answer rests on (PM 2026-12-16: city answers
     *  display the credible sources they were built from, not one). */
    sources?: Array<{ name: string; url: string }>;
  }> | null;
  picks: Pick[];
  createdAt: string;
  /** WHAT TO FETCH, stated outright rather than guessed from the wording.
   *  Home's rails set this (rules.ESSENTIAL_CATEGORIES /
   *  NON_ESSENTIAL_CATEGORIES); a typed question leaves it unset and the
   *  kinds are read from the words, as before. */
  categories?: string[];
  /** Whether to search for events as well. Also stated rather than
   *  guessed: it used to be a keyword test on questionText, so Home's
   *  own rails - whose wording nobody chose with that regex in mind -
   *  never fetched an event at all (PM 2026-12-14). */
  wantsEvents?: boolean;
  /** Whether the person's own taste may ADD kinds to `categories`. True
   *  for "You might like to explore these", false for the essentials -
   *  a hospital is a hospital whatever anyone likes. */
  widenByTaste?: boolean;
  /** Kinds that must get their OWN Places call.
   *
   *  A single searchNearby with many types returns the most PROMINENT
   *  places across all of them, so a niche kind - a vet, a dance hall,
   *  an art studio - never outranks a supermarket or a teaching
   *  hospital and is simply absent from the candidates. Measured live
   *  2026-12-14. These are fetched separately so they are judged on
   *  their own merits; only kinds NOT already in the rail's own list
   *  belong here, or the same prominence contest happens again. */
  nicheCategories?: string[];
  /** Places another rail has already shown.
   *
   *  PM 2026-12-14: "Same recommendation eg park name cant be part of
   *  Essentials, You might like to explore these and events. It can be
   *  part of only 1 of these 3." Category lists alone cannot hold that
   *  line - a park reaches Essentials as a basic need and the explore
   *  rail through somebody's own taste - so the rails exclude by PLACE,
   *  which is the thing the person actually sees twice. */
  excludePlaceIds?: string[];
}

export interface RequestNotification {
  requestId: string;
  helperId: string;
  rank: number;
  matchReason: Record<string, unknown>;
  notifiedAt: string;
  repliedAt: string | null;
  declinedAt: string | null;
}

export interface Thread {
  id: string;
  requestId: string | null;
  kind: ThreadKind;
  state: ThreadState;
  participantIds: string[];
  startedAt: string;
  lastUsedAt: string | null;
  /** "Did this help you?" - the sole gate on Lanterns (R-19). */
  outcome: { helped: boolean; answeredAt: string } | null;
}

export interface Message {
  id: string;
  threadId: string;
  senderId: string;
  body: string;
  status: MessageStatus;
  blockReason: string | null;
  createdAt: string;
}

export interface ContentItem {
  id: string;
  cityId: string;
  group: ContentGroup;
  title: string;
  bodyMd: string;
  phoneNumbers: string[];
  officialLinks: Array<{ label: string; url: string }>;
  appliesWhen: Partial<Pick_<Profile, "fromAbroad" | "hasPlace">> & { movedWith?: Profile["movedWith"]; stayLengthNot?: Profile["stayLength"] };
  urgency: number;
  ownerName: string;
  lastCheckedAt: string;
  reviewDueAt: string;
  hint: string | null;
  /** Information, not a to-do (PM feedback 2026-12-07 on fares): shown on the
   *  settle-in screen as something to read, never counted in progress and
   *  never offered a Done or Skip. */
  informational?: boolean;
}

/** One settle-in item fetched for the person's OWN city (PM rule
 *  2026-12-09: no seeded city data any more - the plan's text is fetched
 *  for the city the person moved to, as of today's date, from credible
 *  sources only). The sanitizer builds these from the model's reply:
 *  unknown keys and off-shape strings are dropped, never repaired. */
export interface CityPlanItem {
  title: string;
  body: string;
  phoneNumbers: string[];
  officialLinks: Array<{ label: string; url: string }>;
}

/** One day's fetched content for one person in their city. A fetch for a
 *  new day replaces the person's older row for that city, so the plan
 *  always shows what was checked TODAY, never a stale seed. */
export interface CityPlanContentRecord {
  userId: string;
  cityId: string;
  asOf: string;
  items: Record<string, CityPlanItem>;
}

/** Local alias so the name Pick is free for the product concept. */
type Pick_<T, K extends keyof T> = { [P in K]: T[P] };

export interface PlanStep {
  id: string;
  userId: string;
  contentItemId: string;
  group: ContentGroup;
  position: number;
  status: PlanStepStatus;
  reorderNote: string | null;
  /** A step the person added (PM feedback 2026-12-07): their own item, in
   *  their own place in the sequence. Empty for Ally's checked-content steps. */
  customTitle?: string | null;
  /** Fractional positions let a custom step sit exactly before the item the
   *  person chose without renumbering anything. */
  createdAt?: string;
  /** The person deleted this to do (PM 2026-12-09, verbatim: "Show a small
   *  'x' clicking which user can delete the suggested to do item."). Soft:
   *  the row stays (so provisioning never re-seeds a deleted plan), and the
   *  plan view simply stops showing it. */
  removedAt?: string | null;
  /** The date the person wants this done by, YYYY-MM-DD, or null.
   *
   *  PM 2026-12-07: "user can also specify any time duration. Say for
   *  example, find a house. User can use a calendar next to it and say,
   *  okay, I want to specify that by this date I should be done."
   *
   *  THEIRS, not Ally's. Ally never sets one, never nags about one and
   *  never calls a passed date "overdue" - it is a note to self, and the
   *  plan's own copy already says timings are suggestions, not
   *  deadlines. */
  targetDate?: string | null;
  /** When the person slid the row to done, or null while it is not done.
   *  Set by the store on every status change, never by Ally. */
  completedAt?: string | null;
  /** A title the person gave the step themselves (rename). Overrides the
   *  checked-content title in the plan view; empty means the content
   *  title stands. */
  renamedTitle?: string | null;
}

export interface RhythmSlot {
  id: string;
  userId: string;
  /** When the slot was added. The only honest basis for "how long has this
      rhythm stood" - arrival is not one. */
  createdAt: string;
  placeId: string | null;
  title: string;
  weekday: number;
  startTime: string;
  endTime: string;
  companionUserId: string | null;
  companionConsentAt: string | null;
  calendarEventId: string | null;
  calendarConsentAt: string | null;
  active: boolean;
}

/**
 * What happened on one occurrence of one rhythm slot, as the PERSON recorded
 * it. Ally never asks per slot (R-25): there is no notification behind this,
 * only a control on the Rhythm screen for someone who wants to keep score.
 *
 * Absence is absence. An unmarked day is "not marked", never "missed" -
 * Ally does not know, and saying otherwise would be stating a fact it has no
 * source for (PRD 8.1).
 */
export interface RhythmMark {
  slotId: string;
  /** Local date, YYYY-MM-DD. */
  date: string;
  outcome: "done" | "missed";
}

export interface SurveyResponse {
  id: string;
  userId: string;
  instrument: SurveyInstrument;
  part: SurveyPart | null;
  dayIndex: 30 | 60 | 90 | null;
  score: number;
  note: string | null;
}

export interface Report {
  id: string;
  reporterId: string;
  subjectId: string;
  threadId: string | null;
  reason: ReportReason;
  details: string | null;
  /** Gates ALL moderator thread access (PRD 9.4). */
  conversationShared: boolean;
  createdAt: string;
  status: "received" | "under_review" | "decided";
  outcome: string | null;
  /** Screenshot proof attached to the report (PM 2026-12-16: the popup takes
   *  up to 2 images, each at most 5 MB). Metadata is stored; the bytes are
   *  validated at the action and held by the storage layer. */
  attachments?: Array<{ name: string; size: number; type: string }>;
}

export interface ModerationCase {
  id: string;
  kind: CaseKind;
  subjectId: string;
  reportId: string | null;
  urgency: number;
  triageReason: string;
  slaDueAt: string;
  state: CaseState;
  createdAt: string;
}

/** How Ally is allowed to reach someone, and what it may write to.
    Each is its own grant: connecting one never implies another (PRD 8.7). */
export interface Connections {
  userId: string;
  /** Check-ins and reminders. Needs a number, which no other member ever sees. */
  whatsapp: { connected: boolean; numberHint: string | null; connectedAt: string | null };
  /** Check-ins, verification and sign-in. */
  email: { connected: boolean; address: string | null; connectedAt: string | null };
  /** Rhythm slots only. Ally writes one event per slot and reads nothing.
      Requested here or from a slot, never at sign-in. */
  googleCalendar: { connected: boolean; connectedAt: string | null };
}

export type ConnectionKey = "whatsapp" | "email" | "googleCalendar";

export interface CheckinSettings {
  userId: string;
  dailyEnabled: boolean;
  weeklyEnabled: boolean;
  preferredTime: string | null;
  /** Which days check-in emails wait for: weekday numbers as strings
   *  ("0"=Sunday … "6"=Saturday), possibly SEVERAL at once (PM 2026-12-27:
   *  the day dropdown is multi-select - "notify me on Monday and Friday").
   *  null/empty means any day. The day-30/60/90 check-in goes out on the
   *  first preferred day ON OR AFTER the checkpoint. */
  preferredDay: string[] | null;
  learnedTime: string | null;
  channels: Channel[];
  pausedUntil: string | null;
}

/** Returned in place of any result, never alongside one (PRD 8.3). */
export interface SupportResourcesResult {
  kind: "support_resources";
  helplines: Array<{ name: string; number: string }>;
  message: string;
}

export interface ApiError {
  error: { code: string; message: string; details?: Record<string, unknown> };
}
