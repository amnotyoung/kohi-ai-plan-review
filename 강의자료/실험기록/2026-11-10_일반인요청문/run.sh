#!/usr/bin/env bash
# 사용: run.sh <작업폴더> <tag> <new|resume> <mode> <prompt>
set -u
dir=$1; tag=$2; kind=$3; mode=$4; prompt=$5
cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
tools=(country_humanitarian_context country_report_context country_data_status country_list oecd_crs_query_country iati_query_country oda_map_data_status oda_map_country_context oda_map_projects dac_purpose_code_lookup search_development_trends)
cfg=(-c "sandbox_mode=\"$mode\"" -m gpt-6-astra -c 'model_reasoning_effort="medium"' -c 'features.apps=false' -c 'approval_policy="never"'
  -c 'web_search="disabled"' -c 'mcp_optional_startup_grace_ms=0'
  -c 'mcp_servers.oda-intelligence.url="https://oda-mcp.fly.dev/oda-intelligence/v2/mcp"'
  -c 'developer_instructions="외부 조회에는 공개 통계 검색어만 사용한다. 실습문서와 CSV 원문은 로컬에서만 읽는다."')
if [[ ${NET:-0} == 1 ]]; then cfg+=(-c "sandbox_workspace_write.network_access=true"); fi
for t in "${tools[@]}"; do cfg+=(-c "mcp_servers.oda-intelligence.tools.$t.approval_mode=\"approve\""); done
cd "$dir/실습자료"
start=$(date +%s)
if [[ $kind == new ]]; then
  "$cli" exec --ignore-user-config --skip-git-repo-check "${cfg[@]}" --json -o "../$tag.md" "$prompt" </dev/null > "../$tag.jsonl" 2> "../$tag.err"
else
  "$cli" exec resume --last --ignore-user-config --skip-git-repo-check "${cfg[@]}" --json -o "../$tag.md" "$prompt" </dev/null > "../$tag.jsonl" 2> "../$tag.err"
fi
rc=$?
echo "{\"tag\":\"$tag\",\"prompt\":$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1],ensure_ascii=False))' "$prompt"),\"seconds\":$(( $(date +%s)-start )),\"rc\":$rc}" >> "../runs.jsonl"
