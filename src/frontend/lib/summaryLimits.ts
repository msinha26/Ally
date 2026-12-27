/* Client-safe summary length limits - NO node imports here, so "use client"
   components (Settings' "How others see you", Profile's "How Ally sees
   you") can import these without dragging store.ts -> persist.ts ->
   supabase.ts (node:crypto) into the browser bundle, which broke the
   Netlify webpack build on 2026-12-27.

   PM 2026-12-27: the public summary may be longer than the old 300-char cap
   - the AI-written summary is a few sentences and ran past it, so the FIRST
   Save silently truncated what was on screen (and a box already at
   maxLength refuses any keystroke). 1000 fits the longest generated summary
   with room to edit; the DB column is plain text, so no schema limit. */
export const PUBLIC_SUMMARY_MAX = 1000;
export const PRIVATE_SUMMARY_MAX = 4000;
