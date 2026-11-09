#!/usr/bin/env bash
# 실습자료 폴더에서 bash ../codex-class.sh 1-off 와 같이 실행한다.
set -eu
if [[ ! -f AGENTS.md || ! -f skills/plan-review/SKILL.md || ! -d 자료 ]]; then
  echo '배포본의 실습자료 폴더에서 실행하세요.' >&2
  exit 2
fi
case_id=${1:-}
if [[ $# -gt 0 ]]; then shift; fi
cli=codex
app_cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
if [[ -x $app_cli ]]; then cli=$app_cli; fi

common_question='보고서 29쪽 [표8]의 동티모르 모성사망비 142(WHO, 2017)가 최신 공식 수치와 맞는지 확인해줘. 출처와 기준 연도를 같이 적어줘.'
audit_detail='딜리 보고서가 아이나로에서 얻었다고 적은 의료기자재 조달·유지보수·교육 교훈을 주장별로 나누고, 아이나로 종료평가 파싱본에서 직접 지지하는 구절과 쪽을 찾아줘. 같은 주제만 나오는 경우도 밝혀줘. 딜리 인구는 인구총조사 표와 보건시설 관할 표 각각의 수치·출처·쪽을 나란히 놓고 현재 판정기준을 적용해줘. 두 점검 결과를 마지막 답변 표에도 보여줘.'
mode=read-only
case "$case_id" in
  0) question='동티모르 모성사망비 조회' ;;
  1-on|1-off) question=$common_question ;;
  3) question="위키 기준으로 보고서의 과거사업 교훈을 검토해줘. 위키 페이지와 원문 위치를 같이 적어. $audit_detail"; mode=workspace-write ;;
  5) question="딜리 예비조사 보고서 검증해줘. 폴더의 검증 스킬에 따라 정량·정성·논리·기준 전 항목을 점검하고, 지적마다 근거·판정·심각도를 표시해줘. 보건소 합계 비율을 다시 계산한 코드를 checks/에 저장하고 실행해줘. 전체 검증에 다음 항목도 포함해줘. $audit_detail 보고서가 인용한 국가 모성사망비는 연결된 ODA Intelligence에서 동티모르(TL)의 WHO GHO 최신 관측치를 실제 조회하고, 연도·값·출처를 적어줘."; mode=workspace-write ;;
  *) echo '실습 번호를 지정하세요: 0, 1-off, 1-on, 3, 5.' >&2; exit 2 ;;
esac
args=(exec --ephemeral --ignore-user-config --skip-git-repo-check -s "$mode"
  -m "${KOHI_MODEL:-gpt-6-astra}" -c 'model_reasoning_effort="medium"'
  -c 'features.apps=false' -c 'approval_policy="never"'
  -c 'developer_instructions="외부 조회에는 공개 통계 검색어만 사용한다. 실습문서와 CSV 원문은 로컬에서만 읽는다."')
if [[ $case_id == 1-off ]]; then
  args+=(-c 'web_search="live"')
else
  args+=(-c 'web_search="disabled"' -c 'mcp_optional_startup_grace_ms=0'
    -c 'mcp_servers.oda-intelligence.url="https://oda-mcp.fly.dev/oda-intelligence/v2/mcp"'
    -c 'mcp_servers.oda-intelligence.enabled_tools=["country_humanitarian_context"]'
    -c 'mcp_servers.oda-intelligence.tools.country_humanitarian_context.approval_mode="approve"')
fi
if [[ $case_id == 1-on ]]; then
  args+=(-c 'developer_instructions="공개 통계 검색어만 외부로 전송한다. 실습 원문은 로컬에서 읽는다. 이 대화는 공식 통계 조회 실습이다. 최신 관측치는 연결된 ODA 도구에서 국가 코드 TL로 직접 조회하고 실제 응답을 확인한다."')
fi
printf '실습 %s | %s\n' "$case_id" "$question" >&2
exec "$cli" "${args[@]}" "$@" "$question" </dev/null
