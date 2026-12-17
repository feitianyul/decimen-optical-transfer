#!/bin/sh
# 把 release/ 下的接收端页面拷进 assets。接收端 HTML 是自包含的（wasm 以 data: URL 内联），
# 所以只要这一个文件，不需要额外的 .wasm。
set -eu
here=$(cd "$(dirname "$0")" && pwd)
src="$here/../release/optical-transfer-receiver.html"
dst="$here/app/src/main/assets/receiver.html"
mkdir -p "$(dirname "$dst")"
cp "$src" "$dst"
wc -c < "$dst" | tr -d ' \n'
echo " bytes -> $dst"
