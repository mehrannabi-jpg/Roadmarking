import unittest

from backend.main import calculate_effective_length, calculate_marking_ratio


class MarkingRatioTests(unittest.TestCase):
    def test_three_filled_five_empty_is_three_eighths(self):
        self.assertAlmostEqual(calculate_marking_ratio(3, 5), 3 / 8)

    def test_effective_length_uses_filled_to_total_ratio(self):
        self.assertAlmostEqual(calculate_effective_length(800, 3, 5), 300)

    def test_all_filled_keeps_full_length(self):
        self.assertAlmostEqual(calculate_effective_length(125, 1, 0), 125)

    def test_zero_parts_returns_zero_ratio(self):
        self.assertEqual(calculate_marking_ratio(0, 0), 0)


if __name__ == "__main__":
    unittest.main()
