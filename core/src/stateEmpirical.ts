import { readData } from "./data.js";

export type EvidenceStatus = "known" | "partial" | "not_yet";

interface Provenance {
  vintage: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  verifiedOn?: string;
  note?: string;
}

/** Uncollected evidence has a null value and null source fields. Rates use 0 to 100. */
export interface EmpiricalDatum<T> extends Provenance {
  status: EvidenceStatus;
  value: T | null;
}

export interface ReachSummaryCell extends Provenance {
  status: "known" | "partial" | "suppressed";
  vintage: "2024-1yr" | "2020-2024-5yr" | null;
  /** Weighted households and unweighted sample size, respectively. */
  households: number | null;
  n: number | null;
  /** Annual earnings in dollars. The margin applies to earnings, never to the count. */
  medianEarnings: number | null;
  medianMoe90: number | null;
  /** Null if suppressed or if replicate variance at the median was zero. */
  medianBounds90: [number, number] | null;
  /** True when any interior percentile has zero replicate variance. */
  seZero: boolean | null;
}

export type SnapRate = EmpiricalDatum<number> & { confidenceInterval90: [number, number] };
export type CcdfModelStatus = "entry_only_model_gap" | "dual_threshold" | "single_limit";

export interface StateEmpiricalRecord {
  state: string;
  eitcParticipation: EmpiricalDatum<number>;
  snapTakeUp: SnapRate;
  ccdfTakeUp: EmpiricalDatum<number> & { childrenServed?: number; incomeEligibleChildren?: number };
  /** Children on a waiting list or affected by an enrollment freeze. */
  ccdfWaitlist: EmpiricalDatum<number>;
  ccdfWaitlistCost: EmpiricalDatum<number>;
  basicNeedsBudget: EmpiricalDatum<number>;
  /** Describes the model's income test, independent of observed participation. */
  ccdfModelStatus: CcdfModelStatus;
  ccdfModelEvidence: Provenance & { status: EvidenceStatus };
  reach: {
    cells: Record<string, ReachSummaryCell>;
    suppressedCells: string[];
    totalWorkingAgeHouseholds: EmpiricalDatum<number>;
    single2Below200Fpl: EmpiricalDatum<number> & {
      derivedFrom: "reach.json";
      threshold: EmpiricalDatum<number>;
      /** Percentile bracket from individual earnings margins. */
      sensitivityRange: [number, number] | null;
    };
  };
}

export interface StateEmpiricalFile {
  national: {
    eitcParticipation: EmpiricalDatum<number>;
    eitcReportedCps: EmpiricalDatum<number>;
    snapTakeUp: SnapRate;
  };
  reachMethod: {
    basis: string;
    cellDefinition: string;
    households: string;
    suppression: string;
    uncertainty: string;
    single2Below200Fpl: string;
  };
  states: Record<string, StateEmpiricalRecord>;
}

/** A runtime without disk access can supply the file via provideData. */
export function loadStateEmpirical(): StateEmpiricalFile | null {
  return readData<StateEmpiricalFile>("state-empirical.json");
}

export function stateEmpiricalFor(state: string): StateEmpiricalRecord | null {
  const code = state.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? loadStateEmpirical()?.states[code] ?? null : null;
}

const badges = { known: "We know", partial: "Partly", not_yet: "Not yet" } as const;

export function evidenceBadge(status: EvidenceStatus): "We know" | "Partly" | "Not yet" {
  return badges[status];
}
