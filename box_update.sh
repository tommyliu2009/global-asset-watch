#!/usr/bin/env bash
# global-asset-watch 每日更新（盒子版，取代 Windows 工作排程）；共用邏輯見 /workspace/moneyflow-sites/update_site.sh
exec /workspace/moneyflow-sites/update_site.sh global-asset-watch https://a.moneyflow.tw/data/journal.json
