#!/usr/bin/env bash
# Upgrade the installed Covro build from this fork's GitHub releases.
#   ./update.sh --check   only report installed/latest
#   ./update.sh           install the newest release and restart the service
set -euo pipefail

REPO="IKUNHEIHIE/covro"
REGISTRY="https://raw.githubusercontent.com/${REPO}/main/registry"
ROOT="${COVRO_ROOT:-/www/node-global/lib/node_modules/@covro/covro}"
SERVICE_PATTERN="dev.covro."
PATH="/www/server/nodejs/v26.15.0/bin:/www/node-global/bin:${PATH}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/0}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=/run/user/0/bus}"

die() { echo "错误：$*" >&2; exit 1; }

current="$(node -p "require('${ROOT}/package.json').version")"
latest_json="$(curl -fsSL --max-time 20 "${REGISTRY}/tags/latest")" || die "无法读取发布元数据"
latest="$(printf '%s' "$latest_json" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).version')"

newer="$(node -e '
const [a,b]=process.argv.slice(1);
const parse=(v)=>{const [core,pre]=v.split("+")[0].split("-");const n=core.split(".").map(Number);return {n,pre:pre?pre.split("."):[]};};
const A=parse(a),B=parse(b);
for(let i=0;i<3;i++){if(A.n[i]!==B.n[i]){console.log(A.n[i]>B.n[i]?1:0);process.exit(0);}}
if(!A.pre.length&&B.pre.length){console.log(1);process.exit(0);}
if(A.pre.length&&!B.pre.length){console.log(0);process.exit(0);}
for(let i=0;i<Math.max(A.pre.length,B.pre.length);i++){
  const x=A.pre[i],y=B.pre[i];
  if(x===undefined){console.log(0);process.exit(0);}
  if(y===undefined){console.log(1);process.exit(0);}
  const nx=Number(x),ny=Number(y);
  if(!Number.isNaN(nx)&&!Number.isNaN(ny)){if(nx!==ny){console.log(nx>ny?1:0);process.exit(0);}}
  else if(x!==y){console.log(x>y?1:0);process.exit(0);}
}
console.log(0);' "$latest" "$current")"

echo "已安装：$current"
echo "最新版：$latest"
if [ "${1:-}" = "--check" ]; then
  [ "$newer" = "1" ] && echo "可升级" || echo "已是最新"
  exit 0
fi
[ "$newer" = "1" ] || { echo "无需升级"; exit 0; }

url="https://github.com/${REPO}/releases/download/v${latest}/covro-${latest}.tgz"
echo "正在下载 $url"
npm install -g "$url" >/dev/null 2>&1 || die "安装失败，服务保持原状"

unit="$(systemctl --user list-units --type=service --no-legend "$SERVICE_PATTERN*" | awk 'NR==1{print $1}')"
if [ -n "$unit" ]; then
  systemctl --user restart "$unit"
fi
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:8787/api/health >/dev/null 2>&1; then
    echo "升级完成：$(node -p "require('${ROOT}/package.json').version")"
    exit 0
  fi
  sleep 2
done
die "服务未在 60 秒内恢复，请检查 covro logs"
