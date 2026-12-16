"use client";

/* The locals map, on the Maps JavaScript API.
   external-integrations.md section 4 — the ONE browser-side Google call.

   WHAT THIS COMPONENT IS GIVEN: MapPin objects, and nothing else. An area
   centroid, an area name, whether that person replied. It is not given, and
   cannot render, anybody's actual position — see lib/map.ts (PRD 8.3, R-05).

   The key is public by necessity. The control is the restrictions on it:
   HTTP referrer limited to this app's origin, and API access limited to Maps
   JavaScript. An unrestricted key is a billing incident waiting to happen.

   If the script fails to load — offline, blocked, referrer refused — the
   caller's schematic renders instead. A map provider's bad day must not blank
   the screen (PRD 10.6). */

import { useEffect, useRef, useState } from "react";
import type { MapPin } from "@/lib/map";
import { MAP_DEFAULT_ZOOM } from "@/lib/map";

const SCRIPT_ID = "ally-google-maps-js";

/** Loads the API once per page, however many maps ask for it. */
function loadMapsScript(key: string): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  const w = window as unknown as { google?: { maps?: unknown }; __allyMapsPromise?: Promise<void> };
  if (w.google?.maps) return Promise.resolve();
  if (w.__allyMapsPromise) return w.__allyMapsPromise;

  w.__allyMapsPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("maps script failed")));
      return;
    }
    const s = document.createElement("script");
    s.id = SCRIPT_ID;
    /* Maps JavaScript only. No places, no geocoding: those are server-side,
       on a different, IP-restricted key. */
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly`;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("maps script failed"));
    document.head.appendChild(s);
  });
  return w.__allyMapsPromise;
}

export function GoogleAreaMap({
  apiKey, pins, centre, selectedId, onSelect, onUnavailable, radiusKm,
}: {
  apiKey: string;
  pins: MapPin[];
  centre: { lat: number; lng: number };
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** Called when the API cannot load, so the caller can fall back. */
  onUnavailable?: () => void;
  /** Draw a circle of this many km around `centre`.
   *
   *  PM 2026-12-07: "we can show on the map the circumference ... we can
   *  mention that this is the radius from your pinned location on the map,
   *  and the moment he drags it, he keeps increasing, we can show the
   *  circumference map." The circle is around the pinned AREA's centroid,
   *  which is what `centre` already is - never a person's own position
   *  (constitution rule 4). Omitted means no circle. */
  radiusKm?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<unknown>(null);
  const markersRef = useRef<unknown[]>([]);
  const circleRef = useRef<unknown>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    loadMapsScript(apiKey)
      .then(() => {
        if (cancelled || !hostRef.current) return;
        const g = (window as unknown as { google: { maps: Record<string, never> } }).google;

        if (!mapRef.current) {
          mapRef.current = new (g.maps as unknown as { Map: new (el: Element, o: unknown) => unknown }).Map(
            hostRef.current,
            {
              center: centre,
              zoom: MAP_DEFAULT_ZOOM,
              mapTypeControl: false,
              streetViewControl: false,
              fullscreenControl: false,
              clickableIcons: false,
            },
          );
        }

        /* The radius circle, drawn BEFORE the pins so a pin is never
           hidden under it. One Circle object, moved and resized as the
           slider moves, rather than one per drag. */
        if (radiusKm && radiusKm > 0) {
          const C = (g.maps as unknown as {
            Circle: new (o: unknown) => {
              setMap: (v: unknown) => void; setRadius: (m: number) => void;
              setCenter: (c: unknown) => void;
            };
          }).Circle;
          if (!circleRef.current) {
            circleRef.current = new C({
              /* PM 2026-12-09, verbatim: "use the design language of
                 perfect.com in Ally." The old deep-pink radius stroke
                 followed the retired pink accent; in the monochrome
                 chrome the circle is drawn in Ally's own ink, the same
                 black the rest of the chrome draws with. */
              strokeColor: "#121a2b", strokeOpacity: 0.85, strokeWeight: 2,
              fillColor: "#121a2b", fillOpacity: 0.08,
              clickable: false,
            });
          }
          const circle = circleRef.current as {
            setMap: (v: unknown) => void; setRadius: (m: number) => void;
            setCenter: (c: unknown) => void;
          };
          circle.setCenter(centre);
          circle.setRadius(radiusKm * 1000);
          circle.setMap(mapRef.current);
        } else if (circleRef.current) {
          (circleRef.current as { setMap: (v: null) => void }).setMap(null);
        }

        /* Redraw the pins. Several people in one area share a position, which
           is the intended behaviour, not a bug to spread out. */
        for (const m of markersRef.current) {
          (m as { setMap: (v: null) => void }).setMap(null);
        }
        /* The pin shape (PM request 2026-12-03): a classic teardrop marker —
           a circle with a white dot in it and a point at the bottom. The
           PERSON'S pin is dark blue; the LOCALS' pins are red. Selection is
           size, not colour: the selected pin is drawn larger, so a red pin
           never has to change hue to be "the one you're looking at". The
           icon is an inline SVG, so the two colours and the white dot are
           one image, not three stacked markers. */
        const gMaps = g.maps as unknown as {
          Marker: new (o: unknown) => unknown;
          Size: new (w: number, h: number) => unknown;
          Point: new (x: number, y: number) => unknown;
        };
        /* Literal hex, and it has to be: these are serialised into an
           SVG data: URI for a Google Maps marker, which is rendered
           outside the document. A CSS custom property has no cascade to
           resolve against there, so var(--x) would paint nothing. The one
           place in the app where a token is the wrong answer. */
        const PIN_BLUE = "#1b3b6f";
        const PIN_RED = "#d0312d";
        const teardrop = (fill: string, width: number) => {
          const height = Math.round((width * 42) / 30);
          const svg =
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 30 42">` +
            `<path d="M15 41.5 C 13 36 3 24.5 3 15 A 12 12 0 1 1 27 15 C 27 24.5 17 36 15 41.5 Z" ` +
            `fill="${fill}" stroke="#ffffff" stroke-width="1.6"/>` +
            `<circle cx="15" cy="15" r="4.6" fill="#ffffff"/></svg>`;
          return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new gMaps.Size(width, height),
            /* The point of the pin sits ON the area centroid, never the
               middle of the image floating above it. */
            anchor: new gMaps.Point(15, 41.5),
          };
        };

        markersRef.current = pins.map((pin) => {
          const marker = new gMaps.Marker({
            position: pin.areaCentroid,
            map: mapRef.current,
            /* Hover shows name + area (PM 2026-12-16: hovering a pin tells
               the person who that local is). The pin still carries only the
               area centroid; the name is the public profile name. */
            title: pin.you
              ? `You, in ${pin.areaName}`
              : `${pin.label ? `${pin.label} — ` : ""}${pin.areaName}${pin.replied ? " · replied" : ""}${pin.chatting ? " · chat started" : ""}`,
            icon: teardrop(pin.you ? PIN_BLUE : PIN_RED, pin.id === selectedId ? 40 : 28),
          });
          if (onSelect && !pin.you) {
            (marker as { addListener: (e: string, f: () => void) => void }).addListener(
              "click",
              () => onSelect(pin.id),
            );
          }
          return marker;
        });

        /* Keep the selected person in view. Pins can be kilometres apart at
           the default city-wide zoom, and an enlarged pin that stays near the
           map's edge reads as "the pin never moved". Panning costs nothing
           and makes the selection unambiguous. Callers that pass no
           selectedId (the your-pin map) are unaffected. */
        const selectedPin = pins.find((pin) => pin.id === selectedId);
        if (selectedPin) {
          (mapRef.current as { panTo: (c: { lat: number; lng: number }) => void }).panTo(
            selectedPin.areaCentroid,
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        onUnavailable?.();
      });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, pins, centre.lat, centre.lng, selectedId, radiusKm]);

  if (failed) return null;

  return (
    <div
      ref={hostRef}
      className="map"
      role="img"
      aria-label={
        pins.length === 1 && pins[0].you
          ? `A map of ${pins[0].areaName}, showing where you are asking from`
          : `A map showing ${pins.length} ${pins.length === 1 ? "neighbourhood" : "neighbourhoods"}`
      }
    />
  );
}
