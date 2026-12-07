#!/usr/bin/env python3
"""Generate lib/stateCitiesBaseline.ts from the LGD administrative files.

WHY (PM report 2026-12-07, screenshot of the dropdown stuck on "Loading
Goa's cities…"): "We can create list of all cities of all states and store
it and fetch city from there rather than loading cities in real time from
API."

The hand-written baseline covered 10 of the 35 states the app offers, and
Goa was not one of them, so Goa fell through to the live chain and spun.
Two attempts to fill it from the network failed: Wikidata resolves "Goa"
to Q28018111 rather than Q1171 (the state) and its transitive query times
out for big states; Overpass rate-limits per IP.

SOURCE: India's Local Government Directory, as parquet - the official
administrative hierarchy, with census codes. urban_local_bodies is every
municipal corporation, municipality, nagar panchayat and cantonment in the
country: 5,050 rows against the 43 cities the registry knew.

NO COORDINATES. None of the seven LGD files carries a latitude or a
longitude, so every row here ships with null. That is deliberate and it is
cheap: the DROPDOWN only needs names, and a position is only needed for
the ONE city the person actually picks, which lib/stateCities.ts geocodes
on demand. Shipping 5,050 names costs nothing and makes the dropdown
instant; geocoding 5,050 cities up front would have cost 5,050 billed
requests to answer a question nobody asked.

WHAT THIS IS NOT: a list of every place a person might move to. ULBs are
municipalities. Calangute, the town the PM was testing with, is a census
town and is NOT here - the live sources still matter for those.

RUN:  python3 src/frontend/scripts/build-state-cities-from-lgd.py <dir-of-parquet>
      (needs pyarrow; the files are not committed - they are a one-off
      import, and this script records exactly how they were read)
"""
import glob
import json
import os
import re
import sys
from datetime import date

import pyarrow.parquet as pq

# Administrative tags in parentheses that say nothing about WHERE a place is.
# A parenthetical that is NOT one of these is kept: "(Pratapgarh)" and
# "(Alwar)" are DISAMBIGUATORS between same-named towns in different
# districts, and dropping them would collapse two real places into one.
ADMIN_PAREN = {
    "gba", "np", "np.", "m corp", "m corp.", "mb", "m cl", "m cl.", "ct",
    "cb", "tp", "mc", "ua", "oG", "og", "m", "p",
}

PREFIXES = [
    "Municipal Committee ", "Municipal Corporation ", "City Corporation ",
    "Municipal Council ", "Nagar Panchayat ", "Town Panchayat ",
    "Nagar Palika ", "Cantonment Board ",
]
SUFFIXES = [
    " Municipal Corporation", " City Corporation", " Municipal Council",
    " Municipal Committee", " Nagar Panchayat", " Town Panchayat",
    " Nagar Palika", " Cantonment Board", " Municipality", " Corporation",
    " Council",
]


def normalise(raw: str) -> str:
    """The name a person would actually type, from the administrative one."""
    n = " ".join(raw.split())
    # Drop only the administrative parentheticals.
    def paren(m):
        return "" if m.group(1).strip().lower() in ADMIN_PAREN else m.group(0)
    n = re.sub(r"\(([^)]*)\)", paren, n)
    n = " ".join(n.split())
    for _ in range(2):            # "Greater Chennai Corporation" needs two passes
        for p in PREFIXES:
            if n.lower().startswith(p.lower()):
                n = n[len(p):]
        for s in SUFFIXES:
            if n.lower().endswith(s.lower()):
                n = n[: -len(s)]
        n = " ".join(n.split()).strip(" -,")
    # "Greater Chennai" and "Greater Mumbai" are the municipal names for
    # Chennai and Mumbai. Collapsed so they dedupe against the registry's
    # own entry in mergeStateCities instead of sitting beside it as a
    # second, odder-looking choice. "Greater Noida" is NOT collapsed - it
    # is a different city from Noida, so only the metros listed here move.
    GREATER = {"greater chennai": "Chennai", "greater mumbai": "Mumbai",
               "greater hyderabad": "Hyderabad", "greater visakhapatnam": "Visakhapatnam",
               "greater warangal": "Warangal", "greater bengaluru": "Bengaluru"}
    n = GREATER.get(n.lower(), n)
    # The LGD carries a handful of rows shouted in caps ("AMDABAD") among
    # title-cased neighbours. In a dropdown that reads as a mistake, so a
    # word that is ALL CAPS and longer than three letters is title-cased.
    # Three or fewer is left alone, because those are real initialisms.
    n = " ".join(
        w.title() if w.isupper() and len(w) > 3 and w.isalpha() else w
        for w in n.split()
    )
    return n


def main(src_dir: str) -> None:
    def one(pattern):
        hits = glob.glob(os.path.join(src_dir, pattern))
        if not hits:
            sys.exit(f"missing: {pattern} in {src_dir}")
        return pq.read_table(hits[0]).to_pydict()

    states = one("states.*.parquet")
    ulb = one("urban_local_bodies.*.parquet")

    # state_code -> canonical state name, from the authoritative file.
    state_name = dict(zip(states["state_code"], states["state_name"]))

    by_state: dict[str, list[str]] = {}
    dropped = 0
    for raw, scode in zip(ulb["local_body_name"], ulb["state_code"]):
        st = state_name.get(scode)
        if not st or not raw:
            dropped += 1
            continue
        name = normalise(raw)
        if len(name) < 2:
            dropped += 1
            continue
        by_state.setdefault(st, []).append(name)

    # Keep every coordinate the hand-written baseline already had. Those 10
    # states shipped real positions, and a city with a position registers
    # OFFLINE - no Google call, no key needed. Dropping them to import the
    # other 25 states would have been a straight regression, so they are
    # merged back in by name.
    known: dict[tuple[str, str], tuple[float, float]] = {}
    prev_names: dict[str, list[str]] = {}
    prev_path = os.path.join(os.path.dirname(__file__), "..", "lib", "stateCitiesBaseline.ts")
    try:
        prev = open(prev_path).read()
        blob = prev[prev.index("= {") + 2 : prev.rindex("};") + 1]
        # TWO formats have to parse here, and missing either one silently
        # DROPS data rather than failing: the first run read a hand-written
        # TS file (unquoted keys, trailing commas) that json cannot take;
        # every run after that reads this script's own JSON output, where a
        # coordinate may be null. A regex written for `["Name", 12.3, 45.6]`
        # matched nothing in the JSON-with-nulls form, and a re-run quietly
        # lost 659 positions and 108 cities - Calangute among them - while
        # reporting success. Try JSON first, fall back to the regex.
        rows_by_state = {}
        try:
            rows_by_state = json.loads(blob)
        except json.JSONDecodeError:
            cur = None
            for m in re.finditer(
                r'^\s{2}"?([A-Za-z][A-Za-z .&\-]*?)"?:\s*\[|\["([^"]+)",\s*(-?[\d.]+),\s*(-?[\d.]+)\]',
                blob, re.M,
            ):
                if m.group(1):
                    cur = m.group(1).strip()
                    rows_by_state.setdefault(cur, [])
                elif cur:
                    rows_by_state[cur].append([m.group(2), float(m.group(3)), float(m.group(4))])
        for st, rows in rows_by_state.items():
            prev_names.setdefault(st, [])
            for row in rows:
                if not row:
                    continue
                prev_names[st].append(row[0])
                if len(row) == 3 and isinstance(row[1], (int, float)) and isinstance(row[2], (int, float)):
                    known[(st.lower(), row[0].lower())] = (row[1], row[2])
    except Exception as e:                       # first run, or a reformat
        print(f"  (no previous baseline to carry forward: {type(e).__name__})")

    # UNION, not replace. The hand-written baseline held places the LGD does
    # not: Calangute is a census town, not an urban local body, and so are
    # Vasco da Gama and Porvorim. Importing 5,021 municipalities while
    # silently dropping those would have been a trade, not an improvement -
    # and Calangute is the exact town the PM was testing with.
    kept_from_prev = 0
    for st, names in prev_names.items():
        match = next((k for k in by_state if k.lower().replace("the ", "") == st.lower().replace("the ", "")), st)
        have = {n.lower() for n in by_state.get(match, [])}
        for n in names:
            if n.lower() not in have:
                by_state.setdefault(match, []).append(n)
                known.setdefault((match.lower(), n.lower()), known.get((st.lower(), n.lower()), (None, None)))
                kept_from_prev += 1

    out: dict[str, list] = {}
    total = 0
    for st, names in by_state.items():
        seen, keep = set(), []
        for n in sorted(names, key=str.lower):
            k = n.lower()
            if k in seen:
                continue
            seen.add(k)
            at = known.get((st.lower(), k))
            keep.append([n, at[0], at[1]] if at else [n, None, None])
        out[st] = keep
        total += len(keep)

    header = f'''/* GENERATED by scripts/build-state-cities-from-lgd.py — do not edit by hand.
 *
 * Every state's cities, bundled — the last resort that is ALWAYS there.
 *
 * PM report 2026-12-07 (the dropdown stuck on "Loading Goa's cities…"):
 * "We can create list of all cities of all states and store it and fetch city
 * from there rather than loading cities in real time from API."
 *
 * Source: India's Local Government Directory (urban_local_bodies), the
 * official administrative hierarchy — {len(ulb["local_body_name"]):,} municipal corporations,
 * municipalities, nagar panchayats and cantonments, against the 43 cities the
 * registry knew. Names are normalised to what a person would type: "Greater
 * Chennai Corporation" becomes "Chennai". A parenthetical that disambiguates
 * two same-named towns — "(Pratapgarh)" — is KEPT; an administrative tag —
 * "(Gba)", "(M Corp.)" — is dropped.
 *
 * COORDINATES ARE NULL, deliberately. No LGD file carries a position, and the
 * dropdown does not need one: a position is needed only for the ONE city the
 * person picks, which lib/stateCities.ts geocodes on demand. Shipping these
 * names costs nothing; geocoding all of them up front would have cost one
 * billed request each to answer a question nobody asked.
 *
 * NOT every place a person might move to: these are MUNICIPALITIES. Calangute
 * is a census town and is not here, so the live sources still matter.
 *
 * {len(out)} states, {total:,} cities. Imported {date.today().isoformat()}.
 */

import type {{ RawStateCity }} from "./stateCities.ts";

type BaselineRow = readonly [string, number | null, number | null];

export const BASELINE_STATE_CITIES: Readonly<Record<string, readonly BaselineRow[]>> = '''

    footer = '''

/** The state's bundled cities, in the live source's own shape.
 *
 *  `lat` and `lng` are null: the LGD files carry no position, and the
 *  dropdown does not need one. lib/stateCities.ts geocodes the single city
 *  the person actually picks. A live source that answers still wins, and
 *  its rows DO carry a position. */
/** The LGD spells some states differently from the app: "The Dadra And
 *  Nagar Haveli And Daman And Diu" against "Dadra and Nagar Haveli and
 *  Daman and Diu". A leading "the" and the casing are the whole
 *  difference, and an exact match left that union territory with an EMPTY
 *  dropdown - the very failure this import exists to end. Normalised on
 *  both sides so a spelling difference can never cost a state its cities. */
function stateKey(s: string): string {
  return s.toLowerCase().replace(/^the\\s+/, "").replace(/\\s+/g, " ").trim();
}

export function baselineStateCities(state: string): RawStateCity[] {
  const key = stateKey(state);
  const forExact = Object.entries(BASELINE_STATE_CITIES).find(
    ([name]) => stateKey(name) === key,
  );
  return (forExact?.[1] ?? []).map(([name, lat, lng]) => ({
    name, lat, lng, population: null,
  }));
}
'''

    dest = os.path.join(os.path.dirname(__file__), "..", "lib", "stateCitiesBaseline.ts")
    body = json.dumps(out, indent=2, ensure_ascii=False)
    with open(dest, "w") as fh:
        fh.write(header + body + ";\n" + footer)

    withpos = sum(1 for rows in out.values() for r in rows if r[1] is not None)
    print(f"{len(out)} states, {total:,} cities -> lib/stateCitiesBaseline.ts  ({dropped} rows dropped)")
    print(f"  {withpos} kept a position from the previous baseline (they register offline)")
    print(f"  {kept_from_prev} cities kept that the LGD has no municipality for (Calangute and the like)")
    for st in ("Goa", "Karnataka", "Maharashtra"):
        print(f"  {st}: {len(out.get(st, []))}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Downloads"))
