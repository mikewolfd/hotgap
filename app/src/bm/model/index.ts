import type { ProgramId } from "@hotgap/core";

export * from "./receipt.js";
export * from "./setup.js";
export * from "./url.js";
export * from "./facts.js";
export * from "./storyFacts.js";
export * from "./profileFacts.js";

export type BmParams = Record<string, string | number>;
export interface BmMessage {
  /** Empty for a complete English finding without a matching translation. */
  key: string;
  params?: BmParams;
  fallback: string;
}
export type BmTranslator = (key: string, params?: BmParams) => string;

export function renderMessage(msg: BmMessage, t?: BmTranslator): string {
  return t && msg.key ? t(msg.key, msg.params) : msg.fallback;
}

export function english(fallback: string): BmMessage {
  return { key: "", fallback };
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
