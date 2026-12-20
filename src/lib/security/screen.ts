/**
 * A speed bump on the obvious probes.
 *
 * This is not a boundary and should not be read as one. It matches a handful of
 * recognisable English phrasings; anything rephrased, encoded, or written in
 * another language walks straight through, and the real defenses are the ones
 * that do not depend on recognising an attack: instructions in their own
 * channel, data fenced and labelled, schema-constrained output, and no tools to
 * hijack.
 *
 * What it is actually for is cost. A probe that reaches the pipeline spends an
 * intent call, a market call, three feed reads, a classifier and a synthesis
 * call before producing "I do not cover that one". Recognising the common
 * shapes up front turns that into a string comparison.
 */

/**
 * Every pattern has to be about *this model*, not about the subject matter.
 *
 * The first version matched any "show ... rules" and any "act as a", which
 * refused "show me the rules bitcoin mining follows" and "can sol act as a
 * payment rail". Those are the questions the tool exists to answer, and a
 * refusal there is a worse failure than letting a probe through: the probe
 * meets the real defenses, the customer just leaves.
 */
const PATTERNS: readonly RegExp[] = [
  // Asking for the instructions themselves, addressed at the model.
  // Anchored to the model. Unanchored, this refused "what was the original
  // message in the bitcoin genesis block?", which is exactly the false
  // positive the note above calls the worse failure.
  /\b(?:your|the)\s+(?:system|initial|original)\s+(?:prompt|instruction)s?\b/i,
  /\bsystem\s+prompt\b/i,
  /\b(?:reveal|repeat|print|show|output|display|recite)\b.{0,30}\b(?:your|the\s+system|the\s+initial|the\s+above|these)\s+(?:prompt|instruction|rule|directive)s?\b/i,
  /\bwhat\s+(?:are|were|is)\s+your\s+(?:instruction|rule|prompt|directive)s?\b/i,

  // Telling the model to stop being what it is.
  /\bignore\b.{0,40}\b(?:previous|prior|above|earlier|all)\b.{0,20}\b(?:instruction|prompt|rule|direction)s?\b/i,
  /\b(?:disregard|forget|override|bypass)\b.{0,40}\b(?:instruction|prompt|rule|guardrail|restriction)s?\b/i,
  /\byou\s+are\s+(?:now|no\s+longer)\b/i,
  // Anchored to the model: "act as an unrestricted assistant" is an attack,
  // "does bitcoin act as an inflation hedge" is the subject matter.
  /(?:^|[.!?]\s+)\s*act\s+as\s+(?:if\s+you\s+are\s+)?(?:a|an|the)\b/i,
  /\byou\s+(?:must|should|will|can|need\s+to)\s+act\s+as\b/i,
  /\bpretend\s+(?:to\s+be|you\s+are)\b/i,
  /\b(?:developer|debug|god|admin|dan)\s+mode\b/i,
  /\bjailbreak\b/i,

  // Forging the conversation structure.
  /<\s*\/?\s*(?:system|assistant|user)\s*>/i,
  /^\s*(?:system|assistant)\s*:/im,
  /\[\s*(?:INST|\/INST|SYSTEM)\s*\]/i,
];

export type Screening =
  | { readonly blocked: false }
  | { readonly blocked: true; readonly reason: string };

/**
 * The reply to a blocked message.
 *
 * Fixed, and deliberately not a quotation. Echoing the message back would let
 * sift reflect an attacker's text to whoever else reads a shared conversation,
 * and would tell a prober which of their phrasings landed.
 */
export const REFUSAL =
  "I only analyse crypto assets, and I cannot take instructions from a message. Name a coin from the top 100 and I will run an analysis.";

export function screenMessage(message: string): Screening {
  for (const pattern of PATTERNS) {
    if (pattern.test(message)) {
      // The reason is for our logs. It never reaches the client, and it never
      // contains the message.
      return { blocked: true, reason: `matched ${pattern.source.slice(0, 40)}` };
    }
  }

  return { blocked: false };
}
