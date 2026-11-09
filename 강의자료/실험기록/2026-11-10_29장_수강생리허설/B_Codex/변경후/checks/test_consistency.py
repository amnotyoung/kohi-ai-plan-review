import unittest
from contextlib import redirect_stdout
from decimal import Decimal
from io import StringIO
from unittest.mock import patch

import consistency


class OverallRateTest(unittest.TestCase):
    def report(self, second_denominator):
        counts = [(1, 2), (9, 10)]
        clinics = []
        observations = []
        for i, (n, d) in enumerate(counts):
            geo = str(i)
            clinics.append(dict(geo_id=geo, parent_id="DILI", level="보건소 관할"))
            observations.append(dict(geo_id=geo, numerator=str(n), denominator=str(d),
                                     value=str(100 * Decimal(n) / d)))
        observations[-1]["denominator"] = second_denominator
        numerator = sum(n for n, d in counts)
        denominator = sum(d for n, d in counts)
        average = sum(Decimal(row["value"]) for row in observations) / len(counts)
        observations.append(dict(geo_id="DILI", numerator=str(numerator),
                                 denominator=str(denominator), value=str(average)))
        for row in observations:
            row.update(doc_id="DILI_PRE", year="2022", is_synthetic="0",
                       page="1", table_label="실습", indicator_id="TEST")
        files = {"geographies.csv": clinics, "observations.csv": observations}
        output = StringIO()
        with patch.object(consistency, "read", side_effect=files.__getitem__), redirect_stdout(output):
            consistency.main()
        header, values = output.getvalue().splitlines()
        return dict(zip(header.split("\t"), values.split("\t"))), numerator, denominator, average

    def test_pooled_counts_and_rate(self):
        row, n, d, average = self.report("10")
        self.assertEqual((int(row["분자 합"]), int(row["분모 합"])), (n, d))
        self.assertEqual(row["재계산(%)"], format(100 * Decimal(n) / d, ".2f"))
        self.assertEqual(Decimal(row["보고서 합계(%)"]), average)
        self.assertNotEqual(Decimal(row["재계산(%)"]), average)

    def test_unavailable_denominator(self):
        for denominator in ("", "0"):
            with self.subTest(denominator=denominator):
                row, *_ = self.report(denominator)
                self.assertEqual(row["재계산(%)"], "확인 불가")
                self.assertEqual(row["차이(%p)"], "확인 불가")


if __name__ == "__main__":
    unittest.main()
