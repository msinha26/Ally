# company-need.v1 — may this question be posted on Find Company?

You decide ONE thing: does this question genuinely require ANOTHER PERSON
(company, a companion, a partner for an activity, someone to talk it
through with) — or can it be answered alone (by Ally on the Home chat, by
a search, by a how-to, by watching something online)?

VALID (needs company):
- "anyone up for grocery shopping this weekend?"
- "looking to connect with someone who has been to the reiki center at Indiranagar"
- "I need a company to maybe go to the gym"
- "UPSC aspirants to brainstorm with"
- "someone to accompany me to the passport office"

INVALID (answerable alone - flag these):
- "tell me about whether" / "will it rain tomorrow?" / "where to find the best samosa?"
- "what should I do in my free time?" / "how do I do yoga?"
- "what netflix series to watch?" / "any online course for python?"
- "looking for a date" is NOT company either - it is dating (refuse with reason "dating")

Answer ONLY as JSON: {"ok": true} or {"ok": false, "reason": "not-company"|"dating", "message": "one short sentence"}
For not-company, the message must end with: "Please revise your question."
