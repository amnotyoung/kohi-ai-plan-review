# AI 사업계획서 검증 및 실무 감수 (KOHI)

한국보건복지인재원(KOHI) **제2기 국제보건복지분야 AI활용 실무교육** 강의 및 실습 저장소입니다.  
동티모르 딜리 모자보건 사업 예비조사 결과보고서(2023)를 사례로, 공식 통계 API·LLM Wiki·사업 데이터·검증 스킬을 결합해 AI와 함께 사업계획서를 검증하고 사람이 감수하는 실무 흐름을 다룹니다.

- **일시**: 2026. 12. 2.(수) 15:00~16:50
- **강사**: 김우영 (KOICA 인공지능전환·정보화팀)

---

## 웹 바로가기 (GitHub Pages)

[수강생용 최신 실습 ZIP 다운로드](https://raw.githubusercontent.com/amnotyoung/kohi-ai-plan-review/main/강의자료/배포용/KOHI_사업계획서검증_실습키트.zip) · 압축을 새 폴더에 풀고 AI 앱에서는 `실습자료/`를 엽니다.

- **LLM Wiki 지식그래프**: https://amnotyoung.github.io/kohi-ai-plan-review/
  - 별도 앱(Obsidian) 설치 없이 브라우저에서 163개 위키 문서와 연결 그래프(전체 / 로컬 1·2단계), 백링크를 탐색할 수 있습니다.
  - 상단의 **내 wiki 폴더 열기**로 로컬 `실습자료/wiki/`(또는 다른 프로젝트의 LLM Wiki 폴더)를 열면, AI가 갱신한 신규(`NEW`)·수정(`MOD`) 노드를 외부 전송 없이 브라우저에서 즉시 확인할 수 있습니다.
- **강의 슬라이드 (39장)**: https://amnotyoung.github.io/kohi-ai-plan-review/slides/
  - 강사 발표자 노트가 제외된 수강생 열람용 슬라이드입니다(시연 영상 `V1~V9`, SQLite 실습, 요청문 복사 버튼 포함).

---

## 저장소 구성

| 경로 | 설명 |
|---|---|
| `실습자료/` | 수강생이 AI 앱에서 여는 실습 폴더 (`AGENTS.md`, `자료/`, `wiki/`, `데이터/`, `skills/plan-review/`, `checks/`) |
| `실습_요청문.md` | 실습 0~5 요청문과 웹 지식그래프 탐색·갱신 체험 안내 |
| `강의자료/슬라이드/` | 강사 발표 원본(`index.html`, `slides.css`, `assets/`, `media/`) 및 제출용 HTML·PDF·PowerPoint(`제출용/`) |
| `강의자료/발표구성안_AI사업계획서검증.md` | 장별 구성·근거 해설 |
| `강의자료/런북_2026-12-02.md` | 당일 시간표, 체크포인트, 장애 대응 런북 |
| `강의자료/도구/` | 슬라이드·실습키트·위키 사이트 빌드 스크립트 및 게이트웨이 제어 스크립트 |
| `강의자료/배포용/` | 수강생 배포용 `KOHI_사업계획서검증_실습키트.zip` |
| `docs/` | GitHub Pages 배포용 LLM Wiki 지식그래프 웹 앱 (`docs/slides/`는 빌드 시 자동 생성) |
| `.github/workflows/pages.yml` | `실습자료/wiki/**`, `강의자료/슬라이드/**`, `docs/**` 푸시 시 GitHub Pages 자동 빌드·배포 |

---

## 주요 명령어

```bash
# 1. 제출용 단일 HTML 생성 (강사 노트 제외, 영상·SQL 내장)
python3 강의자료/도구/build_single_html.py

# 2. 수강생 배포 ZIP 생성
python3 강의자료/도구/build_practice_kit.py

# 3. GitHub Pages용 위키 데이터(docs/wiki-data.js) 및 웹 슬라이드(docs/slides/) 빌드
python3 강의자료/도구/build_wiki_site.py

# 4. 위키 링크·인용 쪽수 점검
(cd 실습자료 && python3 -I checks/wiki_lint.py)

# 5. ODA Intelligence 공개 게이트웨이 수업 모드
zsh 강의자료/도구/gateway_class_mode.sh on   # off | status
```

---

제출용 PDF는 단일 HTML을 Chrome에서 배경 그래픽 포함·머리글/바닥글 제외로 인쇄해 갱신합니다. PDF와 같은 화면을 쓰는 PowerPoint는 `python3 강의자료/도구/build_submission_pptx.py`로 만듭니다(Poppler, python-pptx, pypdf 필요). 장별 본문은 PowerPoint 메모에 있고 영상·SQL 실습은 HTML에서 실행합니다.

## 연계 도구

- **ODA Intelligence 플러그인**: https://github.com/amnotyoung/oda-intelligence-plugin (WHO GHO · World Bank · OECD DAC/CRS · 한국 ODA 사업 지도 · KOICA 규정 조회)
- **kordoc 파서**: https://github.com/chrisryugj/kordoc (HWP · HWPX · PDF · DOCX 표 구조 보존 Markdown 변환)

---

## 라이선스

| 구분 | 적용 범위 | 라이선스 |
|---|---|---|
| **코드·도구·웹 뷰어** | `docs/`, `강의자료/도구/`, `실습자료/checks/`, `.github/workflows/` | [MIT License](LICENSE) |
| **강의자료·문서·스킬** | 강의 슬라이드, 발표구성안, `실습_요청문.md`, `실습자료/skills/`, `실습자료/wiki/` | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ko) |
| **제3자 원문 및 서드파티** | `실습자료/자료/`(KOICA 공공누리 제4유형, WHO CC BY-NC-SA 3.0 IGO 등), `Pretendard`(OFL), `sql.js`(MIT) | 각 원출처 이용 조건 ([출처.md](실습자료/자료/출처.md)) |

자세한 범위와 예외 사항은 [LICENSE-CONTENT.md](LICENSE-CONTENT.md)를 참조하세요.
