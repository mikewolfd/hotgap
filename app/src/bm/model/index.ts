import type { ProgramId } from "@hotgap/core";

export * from "./receipt.js";
export * from "./setup.js";
export * from "./url.js";
export * from "./facts.js";
export * from "./storyFacts.js";
export * from "./profileFacts.js";

export type BmParams = Record<string, string | number>;
export interface BmMessage {
  key: string;
  params?: BmParams;
  fallback: string;
  /** Keep data and adjoining sentences when translating a label in a longer finding. */
  context?: { before: string; after: string };
}
export type BmTranslator = (key: string, params?: BmParams) => string;

export function renderMessage(msg: BmMessage, t?: BmTranslator): string {
  if (!t) return msg.fallback;
  const text = t(msg.key, msg.params);
  return msg.context ? msg.context.before + text + msg.context.after : text;
}

export function withContext(message: BmMessage, before: string, after = ""): BmMessage {
  return {
    ...message, fallback: before + message.fallback + after,
    context: { before: before + (message.context?.before ?? ""), after: (message.context?.after ?? "") + after },
  };
}

const dollars = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export const money = (n: number) => (n < 0 ? "−$" : "$") + dollars.format(Math.abs(n));

export function lastIndexMatching<T>(items: readonly T[], predicate: (item: T, index: number) => boolean): number {
  for (let i = items.length - 1; i >= 0; i--) if (predicate(items[i], i)) return i;
  return -1;
}

export type CivicProgramKey = ProgramId | "ssdi" | "stateCredits";

export function civicProgramKey(id: CivicProgramKey | "schoolMeals" | "headStart"): CivicProgramKey {
  return id === "schoolMeals" ? "schoolmeals" : id === "headStart" ? "headstart" : id;
}
