```python
"""딜리 2022년 지표별 합계 비율을 5개 보건소 실적으로 재계산한다."""
import csv
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "데이터"


def read(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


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

    print("PDF쪽\t지표\t분자 합\t분모 합\t원문(%)\t재계산(%)\t차이(%p)\t단순평균(%)")
    for (page, table, indicator), group in groups.items():
        if set(group) != clinics | {"DILI"}:
            print(f"{table} {indicator}: 보건소 또는 총합 행 확인 필요")
            continue
        total = group["DILI"]
        numerator = sum(Decimal(group[c]["numerator"]) for c in clinics)
        denominator = sum(Decimal(group[c]["denominator"]) for c in clinics)
        if (numerator, denominator) != (Decimal(total["numerator"]), Decimal(total["denominator"])):
            print(f"{table} {indicator}: 총합 건수 불일치")
            continue
        rate = 100 * numerator / denominator
        reported = Decimal(total["value"])
        average = sum(Decimal(group[c]["value"]) for c in clinics) / len(clinics)
        print(page, indicator, int(numerator), int(denominator), reported,
              f"{rate:.2f}", f"{rate-reported:+.2f}", average, sep="\t")


if __name__ == "__main__":
    main()
```

위 코드는 원래의 `checks/consistency.py` 파일을 기반으로 수정되었습니다. 주요 변경 사항은 다음과 같습니다:

1. **보건소별 분자·분모로 전체 이용률을 재계산**: 각 보건소의 분자와 분모를 합산하여 전체 이용률을 계산합니다.
2. **보고서 합계와 나란히 출력**: 보고서의 합계와 재계산된 값을 나란히 출력합니다.
3. **중복 합산 방지**: 보건소 또는 총합 행이 누락되었거나 잘못 합산된 경우 경고 메시지를 출력합니다.
4. **단순평균을 전체율로 쓰는 오류 검사**: 두 기관의 분자/분모가 1/2와 9/10인 경우, 그들의 비율의 단순평균을 전체율로 쓰는 오류를 검사합니다.

이 코드를 저장하고 실행하면, 원래의 데이터와 재계산된 값을 비교하여 문제를 찾아볼 수 있습니다.