"""Verify what the TypeScript translator actually sends against PolicyEngine.

Run from the repository root with python -m unittest contract.test_variables.
"""
import json
from pathlib import Path
import subprocess
import unittest

from engine.calculate import BASELINE_SYSTEM as system, MODEL_VERSION, CORE_VERSION


class VariableTest(unittest.TestCase):
    def test_translated_state_programs(self):
        pinned = dict(
            line.strip().split("==", 1)
            for line in (Path(__file__).resolve().parents[1] / "engine" / "requirements.txt")
            .read_text()
            .splitlines()
            if "==" in line and not line.lstrip().startswith("#")
        )
        self.assertEqual(
            (MODEL_VERSION, CORE_VERSION),
            (pinned["policyengine-us"], pinned["policyengine-core"]),
        )
        script = """
          import { STATE_CODES, answersFor, archetypeById, ccdfContinuingSupport,
            buildPEPayload, statePremiumAssistanceFor } from './core/src/index.ts';
          console.log(JSON.stringify(STATE_CODES.map(state => {
            const answers = {...answersFor(state, archetypeById('single-2')), ccdfEnrolled: true};
            const {household} = buildPEPayload(answers, {statePremiumAssistance: true});
            return {state, household, ccdf: ccdfContinuingSupport(state),
              premium: statePremiumAssistanceFor(state)?.variables ?? []};
          })));
        """
        states = json.loads(subprocess.check_output(
            ["node", "--import", "tsx", "--input-type=module", "-e", script],
            cwd=Path(__file__).resolve().parents[1],
        ))
        self.assertEqual(sum(s["ccdf"]["status"] == "dual_threshold" for s in states), 36)
        self.assertEqual(sum(len(s["premium"]) for s in states), 11)
        months = {f"2026-{n:02d}" for n in range(1, 13)}
        for row in states:
            for name in row["ccdf"]["variables"] + row["premium"]:
                with self.subTest(state=row["state"], variable=name):
                    var = system.variables[name]
                    members = row["household"][var.entity.plural]
                    sent = [e[name] for e in members.values() if name in e]
                    self.assertTrue(sent, f"Missing {name} on {var.entity.plural}")
                    self.assertIn(var.definition_period, ("year", "month"))
                    for values in sent:
                        self.assertEqual(set(values), months if var.definition_period == "month" else {"2026"})
                        if name in row["ccdf"]["variables"]:
                            self.assertIs(var.value_type, bool)
                            self.assertTrue(all(isinstance(x, bool) for x in values.values()))
                        else:
                            self.assertEqual(var.entity.plural, "tax_units")
                            self.assertEqual(values, {"2026": None})

    def test_premium_take_up_flags(self):
        for name in (
            "effective_takes_up_aca",
            "takes_up_ca_premium_subsidy_if_eligible",
            "takes_up_co_premium_assistance_if_eligible",
            "takes_up_nm_premium_assistance_if_eligible",
            "takes_up_nm_puente_health_if_eligible",
        ):
            with self.subTest(name=name):
                var = system.variables[name]
                self.assertEqual(var.entity.plural, "tax_units")
                self.assertEqual(var.definition_period, "year")
                self.assertIs(var.value_type, bool)

    def test_steady_state_payment_sources_are_monthly(self):
        for name in system.parameters("2026-12").gov.hhs.ccdf.child_care_subsidy_programs:
            with self.subTest(name=name):
                var = system.variables[name]
                sources = [name] if var.definition_period == "month" else var.adds
                self.assertTrue(sources)
                for source in sources:
                    self.assertEqual(system.variables[source].definition_period, "month")
                    self.assertEqual(system.variables[source].entity.plural, "spm_units")
