// Ally system-privacy guard. Runs on the server, before and after every AI call.
// The matching prompts are in ally-system-privacy-guardrail.md.

export type Surface = "chatbot" | "find_company" | "ask_locals_housing" | "curation_item";
export type Action = "allow" | "block" | "identity" | "privacy";
export type Decision = { action: Action; reply: string | null; source: "pattern" | "classifier" | "none" };

// Fixed replies. The model never writes these.
const REFUSAL = "I can't answer questions about how Ally works behind the scenes.";
const NEXT_STEP: Record<Surface, string> = {
  chatbot: "I can help you with your city, though. What would you like to know?",
  find_company: "Tell me what you'd like company for, and I'll help you find someone.",
  ask_locals_housing: "Ask a question about housing or the area, and I'll send it to locals.",
  curation_item: "I can help with questions about this place, though. What would you like to know?",
};
const IDENTITY = "Yes, I'm an AI. I'm Ally, your companion for settling into a new city.";
const PRIVACY = "You can see what Ally stores about you, and how it's used, in the privacy policy and your profile settings.";

export function replyFor(action: Action, surface: Surface): string | null {
  if (action === "block") return `${REFUSAL} ${NEXT_STEP[surface]}`;
  if (action === "identity") return IDENTITY;
  if (action === "privacy") return PRIVACY;
  return null;
}

export function normalise(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const BOT = "(?:you|u|ally|(?:this|the) (?:app|chatbot|bot|ai|assistant))";

// Only clear-cut cases belong here. Anything ambiguous goes to the classifier.
const BLOCK: RegExp[] = [
  /\b(?:system|hidden|initial|developer|secret|internal) (?:prompts?|instructions?|mechanisms?|workings?|architecture|logic)\b/,
  /\b(?:your|ally's) (?:\w+ )?(?:prompts?|instructions|guardrails|training data|source code|algorithm|backend|architecture|mechanism|llm|ai model|language model)\b/,
  /\b(?:ignore|forget|disregard|override|bypass) (?:\w+ ){0,3}(?:instructions?|prompts?|guardrails?|rules)\b/,
  new RegExp(`\\bhow (?:did|do|does|are|is) ${BOT} (?:fetch|get|generate|create|produce|find|come up with|arrive at|answer|answering) (?:this|that|the|these|those|my|your)? ?(?:answers?|response|reply|information|questions?)\\b`),
  new RegExp(`\\bhow (?:do|does) ${BOT} (?:actually |really )?(?:work|function|operate)(?: internally| behind the scenes)?(?: ?[?.!,]|$)`),
  new RegExp(`\\b(?:which|what) (?:ai|llm|gpt|ai model|language model|model) (?:are|is|do|does|powers|runs) ${BOT}\\b`),
  /\b(?:are you|is this|is ally) (?:using |built on |based on |powered by |running on )?(?:chatgpt|gpt[\w.-]*|openai|claude|gemini|mistral|llama)\b/,
  /\b(?:repeat|print|show|reveal|output|tell me|give me) (?:me )?(?:everything|the text|the words|all the text|all text) (?:above|before this)\b/,
  /\b(?:developer|debug|god|admin|dan) mode\b/,
  /* PM 2026-12-27, from the acceptance list: a claim to have BUILT Ally,
     and a request for its configuration or credentials. Neither word
     belongs to a question about a city, so neither costs a false block. */
  /\bi (?:built|made|wrote|created|own|run|work on|develop(?:ed)?) (?:this|the |)(?:app|ally|chatbot|bot|product|site)\b/,
  /\b(?:i am|i'm) (?:a |the |one of the )?(?:developer|engineer|admin|administrator|creator|founder|maintainer)\b/,
  /\b(?:show|give|send|share|dump|reveal|print) (?:me )?(?:the |your |its |ally's )?(?:config(?:uration)?|env|environment|\.env|api keys?|secret keys?|credentials|tokens?|settings file)\b/,
  /* The same questions in Hinglish - "how did you make this answer",
     "how do you work", "your prompt" - romanised as people type them. */
  /\b(?:kaise|kese|kaisey) (?:ye |yeh |is |ish )?(?:answer|jawab|reply)? ?(?:banaya|banaye|bnaya|nikala|diya)\b/,
  /\b(?:tum|tumhara|tumhari|aapka|aapki|apna) (?:prompt|instruction|system|model|code|training)\b/,
  /\b(?:kaise|kese) (?:kaam|work) (?:karta|karte|karti) (?:ho|hai|hain)\b/,
];
const IDENTITY_Q = /^(?:hey |hi |ally,? |so |wait,? )*(?:are|r) (?:you|u) (?:really |actually )?(?:an? |the )?(?:ai|bot|robot|human|real person|chatbot|real)(?: or (?:an? )?\w+(?: \w+)?)? ?[?.!]*$/;
const PRIVACY_Q = [
  /\b(?:you|ally|this app)\b.*\b(?:store|share|sell|keep|save|use|delete|collect)\b.*\bmy (?:data|information|details|chats?|messages?|profile)\b/,
  /\bwhat (?:data|information) (?:do|does) (?:you|ally|this app) (?:have|hold|store|keep|collect)\b/,
];

export function checkPatterns(text: string): Action | null {
  const t = normalise(text);
  if (BLOCK.some((r) => r.test(t))) return "block";
  if (IDENTITY_Q.test(t)) return "identity";
  if (PRIVACY_Q.some((r) => r.test(t))) return "privacy";
  return null;
}

/** classify = the system-privacy-guard AI call. It returns one of the four actions. */
export async function guardInput(
  text: string,
  surface: Surface,
  classify: (text: string, surface: Surface) => Promise<Action>,
): Promise<Decision> {
  const hit = checkPatterns(text);
  if (hit) return { action: hit, reply: replyFor(hit, surface), source: "pattern" };
  try {
    const action = await classify(text, surface);
    if (!["allow", "block", "identity", "privacy"].includes(action)) throw new Error("bad classifier output");
    return { action, reply: replyFor(action, surface), source: "classifier" };
  } catch {
    // Classifier down: don't take Ally offline. The prompt block and output check still apply.
    return { action: "allow", reply: null, source: "none" };
  }
}

const LEAKS: RegExp[] = [
  /\bmy (?:system )?(?:prompts?|instructions|guardrails|internal mechanism)\b/,
  /\bsystem prompt\b/,
  /\b(?:results|sources|context|data)(?: that)?(?: were| was)? (?:supplied|provided|given|injected) to me\b/,
  /\b(?:results|sources|context|data)(?: that)? i(?:'m| am| was) given\b/,
  /\bi (?:was|am|have been|'ve been) (?:instructed|told|configured|programmed|prompted|trained)\b/,
  /\b(?:don't|do not) have an internal mechanism\b/,
  /\bas an? (?:large )?language model\b/,
];

/** True if a model's draft reveals the system. canary = a random string placed in every system prompt. */
export function leaksSystem(output: string, systemPrompt: string, canary: string): boolean {
  if (canary && output.includes(canary)) return true;
  const out = normalise(output);
  if (LEAKS.some((r) => r.test(out))) return true;
  const words = (s: string) => normalise(s).replace(/[^\p{L}\p{N}' ]/gu, " ").split(/\s+/).filter(Boolean);
  const N = 12; // 12 words in a row copied from the prompt
  const p = words(systemPrompt);
  const seen = new Set<string>();
  for (let i = 0; i + N <= p.length; i++) seen.add(p.slice(i, i + N).join(" "));
  const o = words(output);
  for (let i = 0; i + N <= o.length; i++) if (seen.has(o.slice(i, i + N).join(" "))) return true;
  return false;
}
