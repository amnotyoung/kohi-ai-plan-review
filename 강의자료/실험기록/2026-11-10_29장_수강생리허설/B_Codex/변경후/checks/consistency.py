"""딜리 2022년 지표별 합계 비율을 5개 보건소 실적으로 재계산한다."""
import csv
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "데이터"


def read(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def number(row, field):
    raw = (row.get(field) or "").strip()
    return Decimal(raw) if raw else None


def complete_sum(values):
    return None if None in values else sum(values)


def recalculate(rows):
    numerator = complete_sum([number(row, "numerator") for row in rows])
    denominators = [number(row, "denominator") for row in rows]
    denominator = complete_sum(denominators)
    rate = None
    if numerator is not None and denominator and 0 not in denominators:
        rate = 100 * numerator / denominator
    return numerator, denominator, rate


def display(value, spec=""):
    return "확인 불가" if value is None else format(value, spec)


def main():
    clinics = {r["geo_id"] for r in read("geographies.csv")
               if r["parent_id"] == "DILI" and r["level"] == "보건소 관할"}
    groups = defaultdict(dict)
    for row in read("observations.csv"):
        if (row["doc_id"], row["year"], row["is_synthetic"]) != ("DILI_PRE", "2022", "0"):
            continue
        key = row["page"], row["table_label"], row["indicator_id"]
        geo = row["geo_id"]
        if geo in groups[key]:
            raise ValueError(f"중복 행: {key}, {geo}")
        groups[key][geo] = row

    print("PDF쪽\t지표\t분자 합\t분모 합\t보고서 합계(%)\t재계산(%)\t차이(%p)\t단순평균(%)")
    for (page, table, indicator), group in groups.items():
        if set(group) != clinics | {"DILI"}:
            raise ValueError(f"{table} {indicator}: 보건소 또는 총합 행 확인 필요")
        total = group["DILI"]
        rows = [group[c] for c in clinics]
        numerator, denominator, rate = recalculate(rows)
        for field, calculated in (("numerator", numerator), ("denominator", denominator)):
            original = number(total, field)
            if rate is not None and original is not None and calculated != original:
                raise ValueError(f"{table} {indicator}: 총합 건수 불일치 ({field})")

        reported = number(total, "value")
        difference = rate - reported if rate is not None and reported is not None else None
        value_sum = complete_sum([number(row, "value") for row in rows])
        average = value_sum / len(rows) if value_sum is not None and rows else None
        print(page, indicator, display(numerator), display(denominator), display(reported),
              display(rate, ".2f"), display(difference, "+.2f"), display(average), sep="\t")


if __name__ == "__main__":
    main()
