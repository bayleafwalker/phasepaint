import unittest

from evolution import validate


class Results(unittest.TestCase):
    def test_require_executed_checks(self):
        for suite, success, failures in (
            (
                "node",
                "ℹ tests 3\nℹ pass 3",
                ["ℹ tests 0\nℹ pass 0", "ℹ tests 3\nℹ pass 2\nℹ skipped 1"],
            ),
            (
                "python",
                "Ran 3 tests in 0s\nOK",
                ["Ran 0 tests in 0s\nOK", "Ran 3 tests in 0s\nOK (skipped=1)"],
            ),
        ):
            self.assertEqual(validate(success, suite), 3)
            for report in ["", "unknown", *failures]:
                with self.assertRaises(ValueError):
                    validate(report, suite)
        with self.assertRaises(ValueError):
            validate(" ", None)
