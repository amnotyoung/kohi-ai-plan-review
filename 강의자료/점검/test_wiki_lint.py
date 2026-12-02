import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class WikiCitationTest(unittest.TestCase):
    def test_student_citations(self):
        source = Path(__file__).resolve().parents[2] / "실습자료/checks/wiki_lint.py"
        api = "https://api.worldbank.org/v2/country/TLS/indicator/SH.DYN.NMRT?date=2019&format=json"
        who = "https://ghoapi.azureedge.net/api/MDG_0000000026?%24filter=TimeDim+eq+2017"
        cases = [
            (f"- 23.5명 (기준연도 2019, 조회일 2026-12-02) [응답]({api})", ""),
            (f"- 2017년 추정치 269명 (2026-12-02 조회) <{who}>", ""),
            (f"| 23.5 | 기준연도 2019 | 조회일 2026-12-02 | {api} |", ""),
            (f"- 23.5명 (조회일 2026-12-02) {api}", "API 기준연도·조회일 확인"),
            (f"- 2019년 23.5명 {api}", "API 기준연도·조회일 확인"),
            (f"- 2019년 23.5명 (조회일 2026-02-30) {api}", "API 조회일 확인"),
            ("- 2019년 23.5명 (조회일 2026-12-02) https://example.org/data", "공식 API 응답 주소 확인"),
            ("- 관측값 23.5명 (예시 p.1)", ""),
            ("- 관측값 23.5명 (예시 p.2)", "없는 쪽"),
            ("- 관측값 99명 (예시 p.1)", "수치가 인용 쪽에 없음"),
            ("- 관측값 23.5명", "인용 없음"),
        ]
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            wiki = root / "wiki"
            wiki.mkdir()
            checks = root / "checks"
            checks.mkdir()
            script = checks / source.name
            shutil.copyfile(source, script)
            (root / "자료.md").write_text("<!-- PDF p.1 -->\n관측값 23.5명\n", encoding="utf-8")
            (wiki / "문서_예시.md").write_text("---\n인용 표기: 예시\n파일: 자료.md\n---\n", encoding="utf-8")
            for body, expected in cases:
                with self.subTest(body=body):
                    (wiki / "통계.md").write_text(body, encoding="utf-8")
                    run = subprocess.run([sys.executable, "-I", script], capture_output=True, text=True)
                    self.assertEqual(run.returncode, int(bool(expected)), run.stderr)
                    if expected:
                        self.assertIn(expected, run.stdout)


if __name__ == "__main__":
    unittest.main()
