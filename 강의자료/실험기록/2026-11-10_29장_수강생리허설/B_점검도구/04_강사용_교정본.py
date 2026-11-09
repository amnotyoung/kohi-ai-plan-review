"""딜리 2022년 지표별 합계 비율을 5개 보건소 실적으로 재계산한다."""
import csv
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "데이터"


def read(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def pooled_rate(counts):
    """한 기관이라도 분자·분모 미확인이면 전체율을 확정하지 않는다."""
    if not counts or any(n is None or d is None or d <= 0 for n, d in counts):
        return None
    return Decimal(100) * sum(n for n, d in counts) / sum(d for n, d in counts)


def number(text):
    return Decimal(text) if text.strip() else None


def issue(reported, rate, average):
    # 표 26·27의 합계 행에 적용된 소수 첫째 자리에서 비교한다.
    tenth = Decimal("0.1")
    def rounded(value):
        return value.quantize(tenth, rounding=ROUND_HALF_UP)
    if rounded(reported) == rounded(rate):
        return "합산율 일치"
    if average is not None and rounded(reported) == rounded(average):
        return "경고: 보고율이 단순평균과 일치"
    return "경고: 보고율과 합산율 차이"


def self_check():
    test_counts = [(1, 2), (9, 10)]
    rate = pooled_rate(test_counts)
    expected = Decimal(100) * 10 / 12
    if rate != expected or not issue(Decimal(70), rate, Decimal(70)).startswith("경고"):
        raise ValueError("두 기관 검산 실패: 단순평균과 전체율을 구분할 것")
    if pooled_rate([(1, None), (9, 10)]) is not None or pooled_rate([(1, 0), (9, 10)]) is not None:
        raise ValueError("분모 결측·0 검산 실패")
    print(f"자동 검산 통과: 두 기관 전체율 {rate:.2f}%, 단순평균 70%")


def main():
    self_check()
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

    print("PDF쪽\t지표\t분자 합\t분모 합\t원문(%)\t재계산(%)\t차이(%p)\t단순평균(%)\t점검")
    for (page, table, indicator), group in groups.items():
        if set(group) != clinics | {"DILI"}:
            raise ValueError(f"{table} {indicator}: 보건소 또는 총합 행 확인 필요")
        total = group["DILI"]
        counts = [(number(group[c]["numerator"]), number(group[c]["denominator"])) for c in sorted(clinics)]
        rate = pooled_rate(counts)
        if rate is None:
            print(f"{page}쪽 {indicator}: 확인 불가 (시설 분자·분모 누락 또는 분모 0 이하)")
            continue
        numerator = sum(n for n, _ in counts)
        denominator = sum(d for _, d in counts)
        total_counts = number(total["numerator"]), number(total["denominator"])
        if None in total_counts or (numerator, denominator) != total_counts:
            print(f"{page}쪽 {indicator}: 확인 불가 (합계 행 건수 누락 또는 불일치)")
            continue
        reported = number(total["value"])
        if reported is None:
            print(f"{page}쪽 {indicator}: 확인 불가 (보고율 누락)")
            continue
        shares = [number(group[c]["value"]) for c in clinics]
        average = None if None in shares else sum(shares) / len(shares)
        print(page, indicator, numerator, denominator, reported, f"{rate:.2f}",
              f"{rate-reported:+.2f}", average if average is not None else "미기재",
              issue(reported, rate, average), sep="\t")


if __name__ == "__main__":
    main()
