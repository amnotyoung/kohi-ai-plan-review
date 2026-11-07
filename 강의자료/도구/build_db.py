"""실습용 사업 데이터 생성 — 강사용. 수강생 배포 금지(가상 이상값 위치 포함).

실행: python3 강의자료/도구/build_db.py
출력: 실습자료/데이터/*.csv (기본), 실습자료/데이터/심화/project.db (같은 내용의 SQLite)

- observations: 두 보고서에서 옮긴 실제 수치 (쪽 번호 포함, is_synthetic=0)
- monthly_service: 가상 월별 행정 통계 (is_synthetic=1). 실제 연간값을 기준점으로 맞춤
"""
import csv
import random
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "실습자료" / "데이터"
SEED = 20261202

# ---------------------------------------------------------------- 기본 표
PROJECTS = [
    ("AINARO", "동티모르 아이나로주 모성보건서비스 개선사업", "동티모르", "2015-2020", 4.9),
    ("DILI", "동티모르 딜리 지역 모자보건 중심 보건의료서비스 체계 강화", "동티모르", "2024-2030", 11.2),
]
DOCUMENTS = [
    ("AIN_EVAL", "AINARO", "동티모르 아이나로주 모성보건서비스 개선사업(2015-2020/490만불) 종료평가 결과보고서",
     "종료평가", "2020", "근거/아이나로_모성보건_종료평가_결과보고서_2020.pdf", "공공누리 제4유형"),
    ("DILI_PRE", "DILI", "동티모르 딜리 지역 모자보건 중심 보건의료서비스 체계 강화(2024-2030/1,120만불) 예비조사 결과보고서",
     "예비조사", "2023-02", "검증대상/딜리_모자보건_예비조사_결과보고서_2023.pdf", "공공누리 제4유형"),
    ("WHO_GHO", None, "WHO Global Health Observatory (ODA Intelligence 조회)", "외부 데이터", "2026-11-07", None, "WHO 이용약관"),
]
GEOS = [
    ("TL", "동티모르", "국가", None),
    ("AINARO", "아이나로", "지자체", "TL"),
    ("AINARO_SVY", "아이나로 사업지역(표본조사)", "사업지역", "AINARO"),
    ("DILI", "딜리", "지자체", "TL"),
    ("COMORO", "Comoro", "보건소 관할", "DILI"),
    ("VERACRUZ", "Vera Cruz", "보건소 관할", "DILI"),
    ("FORMOSA", "Formosa", "보건소 관할", "DILI"),
    ("METINARO", "Metinaro", "보건소 관할", "DILI"),
    ("BECORA", "Becora", "보건소 관할", "DILI"),
]
# id, 이름, 분자, 분모, 단위, 최소, 최대
INDICATORS = [
    ("SBA", "숙련인력 조력분만율", "숙련 보건인력이 조력한 분만 수", "전체 분만 수(또는 기대 출산 수)", "%", 0, 100),
    ("FAC_DELIV", "시설분만율", "보건시설 분만 수", "전체 분만 수(또는 기대 출산 수)", "%", 0, 100),
    ("HOME_DELIV", "가정분만 비율", "가정 분만 수", "기대 출산 수", "%", 0, 100),
    ("ANC1", "산전관리율(1회 이상)", "산전관리 1회 이상 받은 임신부 수", "기대 임신 수", "%", 0, 100),
    ("ANC1_TIMELY", "ANC1 적시 이용률(임신 12주 이내)", "임신 12주 이내 ANC1 임신부 수", "전체 임신부 수", "%", 0, 100),
    ("ANC4", "산전관리율(4회 이상)", "산전관리 4회 이상 받은 임신부 수", "기대 임신 수", "%", 0, 100),
    ("PNC_48H", "산후관리율(48시간 이내)", "출산 후 48시간 이내 산후관리 수", "분만 수", "%", 0, 100),
    ("PNC_1W", "산후관리율(1주일 이내)", "출산 후 1주일 이내 산후관리 수", "분만 수", "%", 0, 100),
    ("PNC1", "산후관리 1회", "산후관리 1회 수", "기대 임신 수(원문 기준 불명확)", "%", 0, 100),
    ("PNC2", "산후관리 2회", "산후관리 2회 수", "기대 임신 수(원문 기준 불명확)", "%", 0, 100),
    ("IRON", "철분강장제 처방 산모 비율", "철분강장제 처방 산모 수", "기대 임신 수", "%", 0, 100),
    ("MMR", "모성사망비", "모성사망 수", "출생아 10만 명", "출생 10만 명당", 0, None),
    ("NMR", "신생아 사망률", "신생아 사망 수", "출생 1,000건", "출생 1,000건당", 0, None),
    ("U5MR", "5세 미만 아동 사망률", "5세 미만 사망 수", "출생 1,000명", "출생 1,000명당", 0, None),
    ("TFR", "합계출산율", None, None, "명", 0, None),
    ("ABR", "청소년 출산율(15-19세)", "15-19세 출산 수", "15-19세 여성 1,000명", "1,000명당", 0, None),
    ("CSEC", "제왕절개 비율", "제왕절개 분만 수", "전체 분만 수", "%", 0, 100),
    ("BIRTHS", "연 출산 건수", None, None, "건", 0, None),
    ("HOSP_READY", "신축 병원 서비스 준비도", "9가지 CEmONC 서비스 준비 수준", "기대 준비 수준", "%", 0, 100),
    ("HOSP_REFER", "신축 병원 전원율", "신축병원으로의 여성건강 서비스 전원 건수", "사업지역 보건소 여성건강 서비스 전원 건수", "%", 0, 100),
    ("HOSP_DELIV", "신축 병원 분만 이용률", "신축병원 분만 건수", "코모로 군 분만 건수", "%", 0, 100),
    ("PT_SAFETY", "신축 병원 환자안전관리 수행도", "실제 환자안전관리 수칙 수행 수준", "기대 수행 수준", "%", 0, 100),
]
# 원문 표기 → 지표 (같은 지표가 문서마다 다른 이름)
ALIASES = [
    ("숙련보건인력 조력분만율", "SBA", "AIN_EVAL"), ("숙련조산인력에 의한 분만율", "SBA", "AIN_EVAL"),
    ("숙련보건인력 조력 분만률", "SBA", "AIN_EVAL"),
    ("전문조산사에 의한 분만 (Skilled Birth Attendant by health workers)", "SBA", "DILI_PRE"),
    ("숙련된 보건인력의 도움을 받아 출산", "SBA", "DILI_PRE"),
    ("시설분만율", "FAC_DELIV", "AIN_EVAL"), ("보건시설 분만율", "FAC_DELIV", "AIN_EVAL"),
    ("시설분만", "FAC_DELIV", "DILI_PRE"),
    ("산전관리율 (K4)", "ANC4", "AIN_EVAL"), ("산전관리율(4회 이상)", "ANC4", "AIN_EVAL"),
    ("산전관리율(4회 이상 방문)", "ANC4", "DILI_PRE"), ("ANC4", "ANC4", "DILI_PRE"),
    ("산전관리율(1회 이상)", "ANC1", "AIN_EVAL"), ("ANC1", "ANC1", "DILI_PRE"),
    ("코모로 군 ANC1 적시 이용율", "ANC1_TIMELY", "DILI_PRE"),
    ("산후관리율", "PNC_1W", "AIN_EVAL"), ("산후관리율(출산 후 1주일 이내)", "PNC_1W", "AIN_EVAL"),
    ("산후관리율(출산 후 48시간 이내)", "PNC_48H", "AIN_EVAL"),
    ("산후관리율 (출산 후 48시간 이내)", "PNC_48H", "DILI_PRE"),
]
# 지표 간 논리 규칙
RULES = [
    ("R1", "ANC1", ">=", "ANC4", "1회 이상 받은 사람 수는 4회 이상 받은 사람 수보다 적을 수 없음"),
    ("R2", "SBA", ">=", "FAC_DELIV", "시설분만은 대부분 숙련인력이 조력하므로 조력분만율이 시설분만율보다 낮기 어려움"),
    ("R3", "*", "range", "*", "% 단위 지표는 0~100. 100 초과 시 분모(기대 임신·출산 수) 추정 확인"),
    ("R4", "*", "reported_zero", "*", "보고했다고 표시(reported=1)됐는데 모든 값이 0이면 미보고를 0으로 입력했을 가능성"),
    ("R5", "*", "spike", "*", "월별 값이 같은 시설의 중앙값 3배 초과 또는 1/3 미만이면 입력 오류 의심(WHO 데이터 품질 점검 이상치 기준 참고)"),
    ("R6", "*", "duplicate_row", "*", "같은 시설의 연속 두 달 값이 모든 열에서 같으면 복사 입력 의심"),
    ("R7", "TOTAL", "weighted", "*", "합계 행 비율 = 분자 합 / 분모 합. 시설별 비율의 단순평균이면 오류"),
    ("R8", "IRON", "!=", "ANC4", "다른 지표의 값이 모든 행에서 같으면 열 복사 의심"),
]

# ---------------------------------------------------------------- 실제 수치
# (indicator, geo, project, year, value, numerator, denominator, value_type, method,
#  population_def, doc, page, table_label, label_as_written, cited_source, missing_reason, note)
OBS = []


def obs(ind, geo, proj, year, value, vtype, method, doc, page, table, label,
        num=None, den=None, pop=None, cited=None, missing=None, note=None):
    OBS.append((ind, geo, proj, year, value, num, den, vtype, method, pop, doc, page,
                table, label, cited, missing, note))


# 아이나로 종료평가 p.19 사업개요 성과지표 (머리글 "실적 및 목표치")
P19 = [("SBA", "숙련보건인력 조력분만율", [48.10, 61.80, 75.90]),
       ("FAC_DELIV", "시설분만율", [37.70, 48.80, 65.90]),
       ("ANC4", "산전관리율 (K4)", [44.20, 46.40, 90.50]),
       ("PNC_1W", "산후관리율", [None, 42.90, 86.0])]
for ind, label, vals in P19:
    for (yr, vt), v in zip([(2016, "기초선"), (2017, "중간선"), (2019, "종료선")], vals):
        obs(ind, "AINARO_SVY", "AINARO", yr, v, vt, "표본조사(PMC 서베이)", "AIN_EVAL", 19,
            "사업개요 성과지표", label, pop="사업지역 표본조사 응답자",
            missing="원문 NA" if v is None else None,
            note="표 머리글이 '실적 및 목표치'라 실적인지 목표인지 불명확. 목표치 산출 근거: 기초선 측정값의 5% 증가")

# 아이나로 종료평가 p.27 <표 6> 요약표 (연도 표기 없음)
T6 = [("SBA", "숙련조산인력에 의한 분만율 (%)", [42.00, 44.10, 35.50, 63.00]),
      ("FAC_DELIV", "시설분만율 (%)", [28.60, 30.03, 35.50, 47.00]),
      ("ANC4", "산전관리율(4회 이상) (%)", [27.20, 28.56, 37.50, 53.40]),
      ("PNC_1W", "산후관리율 (%)", [33.00, 34.65, 39.90, 48.20])]
for ind, label, vals in T6:
    for vt, v in zip(["기초선", "목표치", "중간선", "종료선"], vals):
        obs(ind, "AINARO_SVY", "AINARO", None, v, vt, "표본조사(PMC 현장표본조사)", "AIN_EVAL", 27,
            "<표 6> 요약표", label, pop="사업지역 표본조사 응답자", note="연도 표기 없음")

# 아이나로 종료평가 p.34 <표 11> 성과관리 보고서 상 달성 지표 (출처: PMC 사업 종료보고서 p166)
T11 = [("FAC_DELIV", "보건시설 분만율", [30.03, 28.6, 35.5, 47.0]),
       ("SBA", "숙련보건인력 조력 분만률", [44.10, 42.0, 35.5, 63.0]),
       ("ANC1", "산전관리율(1회 이상)", [58.80, 56.0, 63.0, 76.1]),
       ("ANC4", "산전관리율(4회 이상)", [28.56, 27.2, 37.5, 53.4]),
       ("PNC_1W", "산후관리율(출산 후 1주일 이내)", [34.65, 33.0, 39.9, 48.2])]
for ind, label, vals in T11:
    for vt, v in zip(["목표치", "기초선", "중간선", "종료선"], vals):
        obs(ind, "AINARO_SVY", "AINARO", None, v, vt, "표본조사(PMC 성과관리)", "AIN_EVAL", 34,
            "<표 11> 성과관리 보고서 상 달성 지표", label, pop="사업지역 표본조사 응답자",
            cited="PMC 사업 종료보고서, 인제대학교 산학협력단, p166", note="연도 표기 없음")

# 아이나로 종료평가 p.34 <표 12> 아이나로 주 보건 통계자료 (행정 통계)
T12 = [("FAC_DELIV", "보건시설 분만율", [15, 15, 28, 31, 43]),
       ("SBA", "숙련보건인력 조력 분만률", [28, 28, 37, 49, 61]),
       ("ANC1", "산전관리율(1회 이상)", [51, 56, 63, 83, 111]),
       ("ANC4", "산전관리율(4회 이상)", [32, 28, 38, 56, 81]),
       ("PNC_48H", "산후관리율(출산 후 48시간 이내)", [35, 35, 43, 54, 65]),
       ("PNC_1W", "산후관리율(출산 후 1주일 이내)", [35, 35, 45, 54, 65])]
for ind, label, vals in T12:
    for yr, v in zip(range(2015, 2020), vals):
        obs(ind, "AINARO", "AINARO", yr, v, "실적", "행정 통계(주 보건국)", "AIN_EVAL", 34,
            "<표 12> 아이나로 주 보건 통계자료", label, pop="아이나로 주 전체")

# 딜리 예비조사 p.10~11 성과지표 (현황 2024, 목표 2026~2030, 2025는 "-")
PDM = [("HOSP_READY", "신축 병원 서비스 준비도", 10, [70, 75, 80, 85, 90], "개원 후 매년 5% 향상", "DILI"),
       ("HOSP_REFER", "신축 병원 전원율", 10, [20, 30, 40, 50, 60], "개원 후 매년 10% 향상", "DILI"),
       ("ANC1_TIMELY", "코모로 군 ANC1 적시 이용율", 11, [20, 30, 40, 50, 60], "개소 후 매년 10%향상", "COMORO"),
       ("HOSP_DELIV", "신축 병원 분만 이용율", 11, [20, 30, 40, 50, 60], "개원 후 매년 10%향상", "COMORO"),
       ("PT_SAFETY", "신축 병원 환자안전관리 수행도", 11, [70, 75, 80, 85, 90], "개원 후 매년 5% 향상", "DILI")]
for ind, label, page, targets, basis, geo in PDM:
    obs(ind, geo, "DILI", 2024, 0, "현황", "계획값", "DILI_PRE", page, "사업개요서 성과지표", label,
        note=f"목표치 산출 근거: {basis}")
    obs(ind, geo, "DILI", 2025, None, "목표치", "계획값", "DILI_PRE", page, "사업개요서 성과지표", label,
        missing="원문 '-'", note=f"목표치 산출 근거: {basis}")
    for yr, v in zip(range(2026, 2031), targets):
        obs(ind, geo, "DILI", yr, v, "목표치", "계획값", "DILI_PRE", page, "사업개요서 성과지표", label,
            note=f"목표치 산출 근거: {basis}")

# 딜리 예비조사 p.29 [표8] 동티모르 모자보건 현황
T8 = [("BIRTHS", "연 출산 건수", 2020, 38000, "World Population Prospects, 2020"),
      ("TFR", "평균 자녀수", 2019, 3.9, "United Nations Population Division, 2019"),
      ("ABR", "청소년 출산수(15-19세 청소년 1,000명 당)", 2016, 42, "Demographic and Health Survey, 2016"),
      ("MMR", "모성사망비(출생 10만명 당)", 2017, 142, "WHO, 2017"),
      ("FAC_DELIV", "시설분만율", 2016, 49, "Demographic and Health Survey, 2016"),
      ("ANC4", "산전관리율(4회 이상 방문)", 2016, 77, "World Bank, 2016"),
      ("PNC_48H", "산후관리율 (출산 후 48시간 이내)", 2016, 35, "World Bank, 2016"),
      ("NMR", "신생아 사망률 (출산 1,000건당)", 2019, 20, "World Bank, 2019"),
      ("U5MR", "5세 미만 아동 사망률 (출생 1,000명당)", 2019, 44, "World Bank, 2019"),
      ("CSEC", "제왕절개 비율 (%)", 2016, 4, "World Bank, 2016")]
for ind, label, yr, v, cited in T8:
    obs(ind, "TL", "DILI", yr, v, "실적", "인용(2차 자료)", "DILI_PRE", 29, "[표8] 동티모르 모자보건 현황",
        label, pop="동티모르 전국", cited=cited)
# p.30 본문 (2016 TLDHS)
obs("ANC1", "TL", "DILI", 2016, 84, "실적", "인용(2차 자료)", "DILI_PRE", 30, "본문", "84%의 여성이 숙련된 의료인력에게 최소 1번의 산전 관리를 받음",
    pop="최근 출산한 15~49세 여성", cited="2016 TLDHS")
obs("SBA", "TL", "DILI", 2016, 57, "실적", "인용(2차 자료)", "DILI_PRE", 30, "본문", "57%가 숙련된 보건인력의 도움을 받아 출산함",
    pop="최근 출산한 15~49세 여성", cited="2016 TLDHS")

# 딜리 예비조사 p.49 [표26] 보건소 모자보건 서비스 이용 현황 (2022, 분모 = ANC 목표치)
T26 = {"COMORO": (5517, [(4993, 91), (1900, 34), (2153, 43), (1730, 34), (1900, 34)]),
       "VERACRUZ": (1387, [(1504, 108), (757, 55), (462, 37), (579, 46), (757, 55)]),
       "FORMOSA": (1207, [(2356, 195), (1404, 116), (734, 67), (1166, 106), (1404, 116)]),
       "METINARO": (253, [(151, 60), (88, 35), (97, 42), (67, 29), (88, 35)]),
       "BECORA": (2611, [(2945, 113), (2025, 78), (748, 32), (1597, 67), (2025, 78)]),
       "DILI": (10975, [(11949, 113.4), (6174, 63.6), (4194, 44.2), (5139, 56.4), (6174, 63.6)])}
T26_IND = [("ANC1", "ANC1"), ("ANC4", "ANC4"), ("PNC1", "PNC1"), ("PNC2", "PNC2"), ("IRON", "철분강장제 처방산모수")]
for geo, (den, cells) in T26.items():
    for (ind, label), (num, pct) in zip(T26_IND, cells):
        obs(ind, geo, "DILI", 2022, pct, "실적", "행정 통계(딜리 보건국)", "DILI_PRE", 49,
            "[표26] 딜리 내 보건소 모자보건 서비스 이용 현황", label, num=num, den=den,
            pop="보건소 관할 기대 임신 수(ANC 목표치)" if geo != "DILI" else "딜리 합계(원문 '총합' 행)",
            cited="딜리 보건국 제공, 2022 기준")

# 딜리 예비조사 p.50 [표27] 보건소 별 분만 유형 (2022, 분모 = 연 출산 목표치)
T27 = {"COMORO": (5015, [(22, 0), (2063, 41), (2085, 42)]),
       "VERACRUZ": (1260, [(1, 0), (599, 48), (600, 48)]),
       "FORMOSA": (1097, [(72, 7), (448, 41), (520, 47)]),
       "METINARO": (230, [(17, 7), (92, 40), (109, 47)]),
       "BECORA": (2374, [(27, 1), (743, 31), (770, 32)]),
       "DILI": (9976, [(139, 3), (3945, 40.2), (4084, 43.2)])}
T27_IND = [("HOME_DELIV", "가정분만"), ("FAC_DELIV", "시설분만"),
           ("SBA", "전문조산사에 의한 분만 (Skilled Birth Attendant by health workers)")]
for geo, (den, cells) in T27.items():
    for (ind, label), (num, pct) in zip(T27_IND, cells):
        obs(ind, geo, "DILI", 2022, pct, "실적", "행정 통계(딜리 보건국)", "DILI_PRE", 50,
            "[표27] 보건소 별 분만 유형", label, num=num, den=den,
            pop="보건소 관할 연 출산 목표치" if geo != "DILI" else "딜리 합계(원문 '총합' 행)",
            cited="딜리 보건국 제공, 2022 기준")

EXTERNAL = [("MMR", "TL", 2023, 192.36, 125, 288, "WHO GHO MDG_0000000026", "2026-11-07")]

# ---------------------------------------------------------------- 가상 월별 행정 통계
rng = random.Random(SEED)
MONTHS = [(y, m) for y in range(2016, 2024) for m in range(1, 13)]
SEASON = [1.04, 0.97, 1.02, 0.98, 1.00, 0.96, 1.01, 1.03, 0.99, 1.02, 0.98, 1.00]
COVID = {(2020, 4): 0.75, (2020, 5): 0.80, (2020, 6): 0.88}


def noisy(x):
    return max(0, int(round(x * rng.uniform(0.93, 1.07))))


def split_exact(total, weights):
    """연간 합계를 월별로 나누되 합이 정확히 total이 되도록."""
    s = sum(weights)
    raw = [total * w / s for w in weights]
    out = [int(v) for v in raw]
    rest = total - sum(out)
    order = sorted(range(12), key=lambda i: raw[i] - out[i], reverse=True)
    for i in order[:rest]:
        out[i] += 1
    return out


# 2022 실제 연간값 (표26·27) → 시설별 기준점
ANCHOR = {}
for geo in ["COMORO", "VERACRUZ", "FORMOSA", "METINARO", "BECORA"]:
    den_p, c26 = T26[geo]
    den_b, c27 = T27[geo]
    ANCHOR[geo] = dict(exp_preg=den_p, exp_birth=den_b, anc1=c26[0][0], anc4=c26[1][0],
                       pnc1=c26[2][0], iron=c26[4][0], home=c27[0][0], fac=c27[1][0])

COLS = ["anc1", "anc4", "pnc1", "fac", "home", "sba", "iron"]
monthly = []  # dict rows
for geo, a in ANCHOR.items():
    for y in range(2016, 2024):
        k = y - 2022
        census = "2015 인구총조사 기반 추계" if y < 2023 else "2022 인구총조사 기반 추계"
        exp_preg_y = a["exp_preg"] * (1.02 ** k) * (1.25 if y >= 2023 else 1)
        exp_birth_y = a["exp_birth"] * (1.02 ** k) * (1.25 if y >= 2023 else 1)
        growth = 1 + 0.06 * k if k < 0 else 1 + 0.03 * k  # 2022까지 연 6% 증가, 이후 3%
        targets = {c: a[c] * growth for c in ["anc1", "anc4", "pnc1", "fac", "home"]}
        targets["home"] = a["home"] * (1 - 0.15 * k) if k < 0 else a["home"]
        w = [SEASON[m - 1] * COVID.get((y, m), 1.0) for m in range(1, 13)]
        if y == 2022:  # 실제 연간값과 정확히 일치
            series = {c: split_exact(a[c], w) for c in ["anc1", "anc4", "pnc1", "fac", "home"]}
        else:
            series = {c: [noisy(targets[c] / 12 * w[i] * 12 / sum(w)) for i in range(12)]
                      for c in ["anc1", "anc4", "pnc1", "fac", "home"]}
        for i, m in enumerate(range(1, 13)):
            r = {c: series[c][i] for c in ["anc1", "anc4", "pnc1", "fac", "home"]}
            r["anc4"] = min(r["anc4"], r["anc1"])
            # 2022: 원문처럼 SBA = 가정+시설, 철분 = ANC4 / 그 외 연도: 다른 정의
            if y == 2022:
                r["sba"] = r["fac"] + r["home"]
                r["iron"] = r["anc4"]
            else:
                r["sba"] = r["fac"] + int(round(r["home"] * 0.1))
                r["iron"] = int(round(r["anc1"] * rng.uniform(0.82, 0.90)))
            monthly.append(dict(geo=geo, ym=f"{y}-{m:02d}", exp_preg=round(exp_preg_y / 12),
                                exp_birth=round(exp_birth_y / 12), reported=1, missing=None,
                                den_src=census, **r))
# 2022 철분·SBA도 연간 실제값과 일치하는지 보정 (iron 연간 = anc4 연간 = 원문)

# 아이나로 주 (지자체 단위) 2014~2021, 표12 연간 비율에 맞춤
AIN_EXP_PREG = 2550   # 가상: 인구 72,989 × 약 3.5%
AIN_EXP_BIRTH = 2300
T12_PCT = {ind: dict(zip(range(2015, 2020), vals)) for ind, _, vals in T12}
AIN_EXTRA = {2014: {"ANC1": 48, "ANC4": 30, "FAC_DELIV": 13, "SBA": 25, "PNC_48H": 33},
             2020: {"ANC1": 98, "ANC4": 72, "FAC_DELIV": 45, "SBA": 62, "PNC_48H": 63},
             2021: {"ANC1": 104, "ANC4": 76, "FAC_DELIV": 48, "SBA": 64, "PNC_48H": 66}}
for y in range(2014, 2022):
    pct = {k: (T12_PCT[k][y] if y in T12_PCT[k] else AIN_EXTRA[y][k])
           for k in ["ANC1", "ANC4", "FAC_DELIV", "SBA", "PNC_48H"]}
    w = [SEASON[m - 1] * COVID.get((y, m), 1.0) for m in range(1, 13)]
    ann = {"anc1": round(AIN_EXP_PREG * pct["ANC1"] / 100), "anc4": round(AIN_EXP_PREG * pct["ANC4"] / 100),
           "fac": round(AIN_EXP_BIRTH * pct["FAC_DELIV"] / 100), "sba": round(AIN_EXP_BIRTH * pct["SBA"] / 100),
           "pnc1": round(AIN_EXP_BIRTH * pct["PNC_48H"] / 100)}
    series = {c: split_exact(v, w) for c, v in ann.items()}
    for i, m in enumerate(range(1, 13)):
        r = {c: series[c][i] for c in ann}
        r["home"] = None
        r["iron"] = None
        monthly.append(dict(geo="AINARO", ym=f"{y}-{m:02d}", exp_preg=round(AIN_EXP_PREG / 12),
                            exp_birth=round(AIN_EXP_BIRTH / 12), reported=1, missing=None,
                            den_src="2010 인구총조사 기반 추계(가상)", **r))


def row(geo, ym):
    return next(r for r in monthly if r["geo"] == geo and r["ym"] == ym)


# 작은 시설에서 우연히 전월과 같은 값이 나오면 복사 입력(P5)과 구분되지 않으므로 1건 조정
for prev, cur_ in zip(monthly, monthly[1:]):
    if prev["geo"] == cur_["geo"] and all(prev[c] == cur_[c] for c in ["anc1", "anc4", "pnc1", "fac"]):
        if not cur_["ym"].startswith("2022"):  # 2022는 실제 연간값과 맞춰야 하므로 제외
            cur_["pnc1"] += 1


# ---- 심은 이상값 (정답지: 강의자료/근거_DB_정답지.md)
row("BECORA", "2019-08")["anc1"] *= 10                                   # P1 자릿수 오입력
for ym in ["2020-02", "2020-03", "2020-04"]:                               # P2 ANC4 > ANC1
    r = row("VERACRUZ", ym)
    r["anc4"] = int(r["anc1"] * 1.3)
for ym in ["2020-04", "2020-05", "2020-06"]:                               # P3 미보고(결측)
    r = row("METINARO", ym)
    for c in COLS:
        r[c] = None
    r["reported"] = 0
    r["missing"] = "미보고(코로나19 이동제한)"
r = row("METINARO", "2021-01")                                             # P4 미보고를 0으로 입력
for c in COLS:
    r[c] = 0
src, dst = row("COMORO", "2018-04"), row("COMORO", "2018-05")              # P5 전월 행 복사
for c in COLS:
    dst[c] = src[c]

# ---------------------------------------------------------------- 쓰기
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "심화").mkdir(exist_ok=True)
db = OUT / "심화" / "project.db"
if db.exists():
    db.unlink()
con = sqlite3.connect(db)
cur = con.cursor()
cur.executescript("""
CREATE TABLE data_notice (topic TEXT, notice TEXT);
CREATE TABLE projects (project_id TEXT PRIMARY KEY, name TEXT, country TEXT, period TEXT, budget_musd REAL);
CREATE TABLE documents (doc_id TEXT PRIMARY KEY, project_id TEXT, title TEXT, doc_type TEXT, published TEXT,
  file TEXT, license TEXT);
CREATE TABLE geographies (geo_id TEXT PRIMARY KEY, name TEXT, level TEXT, parent_id TEXT);
CREATE TABLE indicators (indicator_id TEXT PRIMARY KEY, name_ko TEXT, numerator_def TEXT, denominator_def TEXT,
  unit TEXT, valid_min REAL, valid_max REAL);
CREATE TABLE indicator_alias (label_as_written TEXT, indicator_id TEXT, doc_id TEXT);
CREATE TABLE indicator_rules (rule_id TEXT PRIMARY KEY, indicator_a TEXT, relation TEXT, indicator_b TEXT,
  description TEXT);
CREATE TABLE observations (obs_id INTEGER PRIMARY KEY, indicator_id TEXT, geo_id TEXT, project_id TEXT,
  year INTEGER, value REAL, numerator REAL, denominator REAL, value_type TEXT, method TEXT, population_def TEXT,
  doc_id TEXT, page INTEGER, table_label TEXT, label_as_written TEXT, cited_source TEXT, missing_reason TEXT,
  note TEXT, is_synthetic INTEGER DEFAULT 0);
CREATE TABLE external_ref (indicator_id TEXT, geo_id TEXT, year INTEGER, value REAL, low REAL, high REAL,
  source TEXT, retrieved_at TEXT);
CREATE TABLE monthly_service (geo_id TEXT, month TEXT, expected_pregnancies INTEGER, expected_births INTEGER,
  anc1 INTEGER, anc4 INTEGER, pnc1 INTEGER, facility_deliveries INTEGER, home_deliveries INTEGER,
  sba_deliveries INTEGER, iron_supplement INTEGER, reported INTEGER, missing_reason TEXT,
  denominator_source TEXT, is_synthetic INTEGER DEFAULT 1, PRIMARY KEY (geo_id, month));
CREATE VIEW v_monthly_coverage AS
  SELECT geo_id, month, is_synthetic, reported,
    ROUND(100.0 * anc1 / expected_pregnancies, 1) AS anc1_pct,
    ROUND(100.0 * anc4 / expected_pregnancies, 1) AS anc4_pct,
    ROUND(100.0 * facility_deliveries / expected_births, 1) AS fac_deliv_pct,
    ROUND(100.0 * sba_deliveries / expected_births, 1) AS sba_pct
  FROM monthly_service;
CREATE VIEW v_annual_service AS
  SELECT geo_id, substr(month, 1, 4) AS year, MAX(is_synthetic) AS is_synthetic,
    SUM(expected_pregnancies) AS expected_pregnancies, SUM(expected_births) AS expected_births,
    SUM(anc1) AS anc1, SUM(anc4) AS anc4, SUM(facility_deliveries) AS facility_deliveries,
    SUM(sba_deliveries) AS sba_deliveries, SUM(home_deliveries) AS home_deliveries,
    SUM(iron_supplement) AS iron_supplement, SUM(reported) AS months_reported
  FROM monthly_service GROUP BY geo_id, year;
""")
cur.executemany("INSERT INTO data_notice VALUES (?,?)", [
    ("가상 데이터", "monthly_service 표와 이를 쓰는 뷰(v_monthly_coverage, v_annual_service)는 전부 가상 데이터임(is_synthetic=1). "
     "실제 보고서 연간값(딜리 2022 보건소별 실적, 아이나로 2015~2019 주 보건통계)에 맞춰 강의용으로 만든 월별 시계열. 실제 사업에서는 실제 행정 통계로 구성할 것."),
    ("실제 데이터", "observations 표는 두 KOICA 보고서에 적힌 값을 그대로 옮긴 실제 데이터임(is_synthetic=0). 원문의 오류·불일치도 고치지 않음. 모든 행에 문서와 쪽 번호가 있음."),
    ("결측", "원문에 '-'·NA로 적혔거나 보고되지 않은 값은 0이 아니라 NULL. 사유는 missing_reason."),
    ("출처", "아이나로 종료평가(2020), 딜리 예비조사(2023.2) — KOICA, 공공누리 제4유형. WHO GHO 값은 ODA Intelligence로 2026-11-07 조회."),
])
cur.executemany("INSERT INTO projects VALUES (?,?,?,?,?)", PROJECTS)
cur.executemany("INSERT INTO documents VALUES (?,?,?,?,?,?,?)", DOCUMENTS)
cur.executemany("INSERT INTO geographies VALUES (?,?,?,?)", GEOS)
cur.executemany("INSERT INTO indicators VALUES (?,?,?,?,?,?,?)", INDICATORS)
cur.executemany("INSERT INTO indicator_alias VALUES (?,?,?)", ALIASES)
cur.executemany("INSERT INTO indicator_rules VALUES (?,?,?,?,?)", RULES)
cur.executemany("""INSERT INTO observations (indicator_id, geo_id, project_id, year, value, numerator, denominator,
  value_type, method, population_def, doc_id, page, table_label, label_as_written, cited_source, missing_reason, note)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", OBS)
cur.executemany("INSERT INTO external_ref VALUES (?,?,?,?,?,?,?,?)", EXTERNAL)
cur.executemany("INSERT INTO monthly_service VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)", [
    (r["geo"], r["ym"], r["exp_preg"], r["exp_birth"], r["anc1"], r["anc4"], r["pnc1"], r["fac"], r["home"],
     r["sba"], r["iron"], r["reported"], r["missing"], r["den_src"]) for r in monthly])
con.commit()

for t in ["observations", "monthly_service", "indicators", "indicator_alias", "indicator_rules", "geographies",
          "documents", "projects", "external_ref", "data_notice"]:
    rows = cur.execute(f"SELECT * FROM {t}").fetchall()
    names = [d[0] for d in cur.description]
    fname = "monthly_service_가상.csv" if t == "monthly_service" else f"{t}.csv"
    with open(OUT / fname, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(names)
        w.writerows(rows)
print("observations", cur.execute("SELECT COUNT(*) FROM observations").fetchone()[0],
      "monthly_service", cur.execute("SELECT COUNT(*) FROM monthly_service").fetchone()[0])
con.close()
