import { readData } from "./data.js";

export interface ProgramName {
  officialName: string;
  shortName?: string;
  spanishName?: string | null;
  spanishSourceUrl?: string;
  plainName: string;
  plainSpanishName: string;
  statutoryRegister: string;
  sourceUrl: string;
  verifiedOn: string;
}

type Locale = "en" | "es-US";
type Names = Readonly<Record<string, ProgramName>>;
interface NameTable {
  federal: Names;
  states: Record<string, Names>;
}

function table(): NameTable {
  const data = readData<NameTable>("program-names.json");
  if (!data) throw new Error("Missing program-names.json");
  return data;
}

/** All programs, with the six local labels taking precedence. */
export function stateProgramNames(state: string): Names {
  const { federal, states } = table();
  return { ...federal, ...states[state.trim().toUpperCase()] };
}

// Core's existing ProgramId spells these two names in lowercase.
function lookup(state: string, program: string): ProgramName | undefined {
  const { federal, states } = table();
  const id = program === "schoolmeals" ? "schoolMeals" : program === "headstart" ? "headStart" : program;
  if (!Object.hasOwn(federal, id)) return undefined;
  return states[state.trim().toUpperCase()]?.[id] ?? federal[id];
}

/** Keep a recognizable local brand when there is no verified Spanish name. */
export function programRegisterPair(state: string, program: string, locale: Locale = "en"): {
  plain: string; official: string; statutory: string;
} {
  const row = lookup(state, program);
  if (!row) return { plain: program, official: program, statutory: program };
  const plain = locale === "es-US" ? row.plainSpanishName : row.plainName;
  const official = (locale === "es-US" && row.spanishName) || row.shortName || row.officialName || plain;
  return { plain, official, statutory: row.statutoryRegister };
}

export function programDisplayName(state: string, program: string, locale: Locale = "en"): string {
  return programRegisterPair(state, program, locale).official;
}
