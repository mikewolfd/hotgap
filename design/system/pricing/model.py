"""PolicyEngine as a family already getting child care help would meet it. One JSON request a line in, one answer a line out.

This is the project's own engine (engine/calculate.py) with two things changed:

  * Already enrolled. PolicyEngine's default is a family applying for the first time. Most states let one that already
    gets help keep it at higher pay, and the model has a switch for that, named differently in each state.
  * One month's rules. The model adds up twelve months, and some limits change during the year, so a year's total can
    show one big loss as two half-size ones. Every month is given December's amount.

Run with --new to leave both alone. That is how the live site prices a family, so it should give back the live site's figures.
"""

import copy
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from engine import calculate as engine  # noqa: E402

YEAR = "2026"
MONTHS = [f"{YEAR}-{month:02d}" for month in range(1, 13)]
VARIABLES = engine.BASELINE_SYSTEM.variables

# What each state's model calls a family that already gets the help. A state not listed has one limit for everyone.
ENROLLED = {
    "AL": ["al_ccsp_enrolled"], "AZ": ["az_ccap_enrolled"], "DC": ["dc_ccsp_enrolled"], "DE": ["de_poc_enrolled"],
    "CO": ["co_ccap_is_in_re_determination_process"], "FL": ["fl_sr_enrolled"], "GA": ["ga_caps_enrolled"],
    "IA": ["ia_cca_enrolled"], "ID": ["id_iccp_enrolled"], "IL": ["il_ccap_enrolled"], "IN": ["is_in_ccdf_enrolled"],
    "MA": ["ma_ccfa_enrolled"], "MD": ["md_ccs_enrolled"], "MI": ["mi_ccap_enrolled"], "MN": ["mn_ccap_enrolled"],
    "MO": ["mo_ccs_enrolled"], "MT": ["mt_ccap_enrolled"], "ND": ["is_nd_ccap_enrolled"],
    "NE": ["ne_child_care_subsidy_enrolled", "ne_child_care_subsidy_at_redetermination"], "NJ": ["nj_ccap_enrolled"],
    "NM": ["nm_ccap_enrolled"], "NV": ["nv_ccdp_enrolled"], "OH": ["oh_ccap_enrolled"], "PA": ["pa_ccw_enrolled"],
    "RI": ["ri_ccap_enrolled"], "SD": ["is_sd_cca_enrolled"], "TN": ["tn_ccap_enrolled"], "VA": ["va_ccsp_enrolled"],
    "WA": ["is_wccc_enrolled"], "WI": ["is_wi_shares_enrolled"], "WY": ["wy_ccap_enrolled"],
}  # fmt: skip
NOT_ENROLLED = {"CO": ["co_ccap_is_in_entry_process"]}

build = engine.Simulation


def already_enrolled(tax_benefit_system, situation):
    """The simulation `calculate` would build, for a family that has the help, with December's child care help all year."""
    units = situation["spm_units"].values()
    if not any("child_care_subsidies" in unit for unit in units):
        return build(tax_benefit_system=tax_benefit_system, situation=situation)

    [state] = {next(home[name][YEAR] for name in ("state_code", "state_name") if name in home) for home in situation["households"].values()}
    situation = copy.deepcopy(situation)
    for person in situation["people"].values():
        if "childcare_hours_per_day" in person:
            person["is_enrolled_in_ccdf"] = {YEAR: True}
    for names, value in ((ENROLLED, True), (NOT_ENROLLED, False)):
        for name in names.get(state, []):
            of_people = VARIABLES[name].entity.is_person
            for member in situation["people" if of_people else "spm_units"].values():
                if not of_people or "childcare_hours_per_day" in member:
                    member[name] = {month: value for month in MONTHS}

    parts = VARIABLES[f"{state.lower()}_child_care_subsidies"].adds
    year = build(tax_benefit_system=tax_benefit_system, situation=situation)
    december = {part: year.calculate(part, MONTHS[-1]) for part in parts}
    steady = build(tax_benefit_system=tax_benefit_system, situation=situation)
    for part, amount in december.items():
        for month in MONTHS:
            steady.set_input(part, month, amount)
    return steady


if "--new" not in sys.argv:
    engine.Simulation = already_enrolled

print(json.dumps({"model": engine.MODEL, "version": engine.MODEL_VERSION}), flush=True)
for line in sys.stdin:
    request = json.loads(line)
    try:
        answer = {"status": "ok", "message": None, "result": engine.calculate(request["household"], request.get("policy"))}
    except engine.CalculateError as error:
        answer = {"status": "error", "message": error.message, "result": None, "errors": error.errors}
    print(json.dumps(answer), flush=True)
