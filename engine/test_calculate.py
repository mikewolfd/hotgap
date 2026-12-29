"""Run from the repository root with the pinned PolicyEngine interpreter."""
import unittest
from unittest.mock import patch

import engine.calculate as engine


def situation():
    members = {"members": ["you"]}
    return {
        "people": {"you": {"age": {"2026": 30}}},
        "families": {"f": members},
        "marital_units": {"m": members},
        "tax_units": {"t": members},
        "spm_units": {"s": {**members, "ut_ccap": {"2026-07": 250, "2026-12": 400},
                            "child_care_subsidies": {"2026": None}}},
        "households": {"h": {**members, "state_name": {"2026": "UT"}}},
    }


class CalculateOptionsTest(unittest.TestCase):
    def test_default_is_one_simulation_without_monthly_work(self):
        for options in (None, {}, {"childcare_steady_state_month": None}):
            with self.subTest(options=options), patch.object(
                engine, "Simulation", wraps=engine.Simulation
            ) as simulation, patch.object(engine, "_annualize_childcare") as annualize:
                result = engine.calculate(situation(), options=options)
                self.assertEqual(result["spm_units"]["s"]["child_care_subsidies"]["2026"], 650)
                simulation.assert_called_once()
                annualize.assert_not_called()

    def test_only_an_explicit_month_replaces_the_annual_sum(self):
        for month, expected in [("2026-07", 3000), ("2026-12", 4800)]:
            with self.subTest(month=month):
                result = engine.calculate(situation(), options={"childcare_steady_state_month": month})
                self.assertEqual(result["spm_units"]["s"]["child_care_subsidies"]["2026"], expected)

    def test_bad_month_rejected_before_simulation(self):
        with patch.object(engine, "Simulation") as simulation:
            for month in ("2026", "2026-1", "2026-00", "2026-13", "2026-12-01", 7, False):
                with self.subTest(month=month), self.assertRaisesRegex(engine.CalculateError, "YYYY-MM"):
                    engine.calculate(situation(), options={"childcare_steady_state_month": month})
            with self.assertRaises(engine.CalculateError):
                engine.calculate(situation(), options=[])
            simulation.assert_not_called()
