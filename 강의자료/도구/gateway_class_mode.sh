#!/bin/zsh
# ODA Intelligence 게이트웨이(oda-mcp) 수업 모드 켜기·끄기
# 이미지는 그대로 두고 머신 설정(한도·자동 정지)만 바꾼다.
# 주의: oda-mcp를 `fly deploy`로 다시 배포하면 fly.toml 값(평상시)으로 돌아가므로 수업 전에 다시 켤 것
# 사용: zsh gateway_class_mode.sh on | off | status
set -e
APP=oda-mcp
M=$(fly machine list -a $APP --json | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")

case "$1" in
  on)  # 수업: 강의실 30명이 공인 IP 하나를 나눠 써도 되도록
    fly machine update $M -a $APP --yes --autostop=off \
      -e MCP_RATE_LIMIT_PER_MINUTE=600 -e MCP_RATE_LIMIT_PER_HOUR=6000 \
      -e MCP_GLOBAL_RATE_LIMIT_PER_MINUTE=1200 -e MCP_MAX_CONCURRENT_REQUESTS=32 ;;
  off) # 평상시: fly.toml 값
    fly machine update $M -a $APP --yes --autostop=stop \
      -e MCP_RATE_LIMIT_PER_MINUTE=60 -e MCP_RATE_LIMIT_PER_HOUR=300 \
      -e MCP_GLOBAL_RATE_LIMIT_PER_MINUTE=600 -e MCP_MAX_CONCURRENT_REQUESTS=8 ;;
  status) ;;
  *) echo "사용: zsh $0 on | off | status"; exit 1 ;;
esac
fly machine status $M -a $APP -d | grep -E '"MCP_(RATE|GLOBAL|MAX_CONC)|"autostop"'
