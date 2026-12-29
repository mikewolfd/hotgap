import { readData } from "./data.js";

export interface ReportingRule {
  scope: "state_verified" | "federal_floor";
  /** Null means there is no single verified day count for this rule. */
  windowDays: number | null;
  windowStarts: "change" | "month_end" | null;
  triggerSummary: string;
  stateNote: string;
  timingNote?: string;
  citation: string;
  relatedProvisions?: string;
  sourceUrl: string;
  additionalSources?: string[];
  verifiedOn: string;
  verbatimQuestion: string;
}

interface ReportingTable {
  federal: Record<string, ReportingRule>;
  /** Only verified overrides. An empty object inherits every federal rule. */
  states: Record<string, Record<string, ReportingRule>>;
}

export function reportingRuleFor(state: string, program: string): ReportingRule {
  const data = readData<ReportingTable>("reporting-rules.json");
  if (!data) throw new Error("Missing reporting-rules.json");
  const id = program === "schoolmeals" ? "schoolMeals" : program === "headstart" ? "headStart" : program;
  if (!Object.hasOwn(data.federal, id)) throw new RangeError("Unknown program: " + program);
  return data.states[state.trim().toUpperCase()]?.[id] ?? data.federal[id];
}
