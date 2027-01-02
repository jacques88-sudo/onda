#!/bin/bash
# Opens the clock on a Mac with nobody at it, speaks to it as Onda does, and takes pictures.
cd "$(dirname "$0")/out"
at=http://127.0.0.1:47615
onda="Origin: https://jacques88-sudo.github.io"
failed=0
check() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FAIL $1: $2, not $3"; failed=1; fi; }
code() { curl -s -m 5 -o /dev/null -w '%{http_code}' "$@"; }
shot() { sleep 3; screencapture -x "$1.png"; }

sw_vers
open "Orologio di Onda.app"
for _ in $(seq 20); do [ "$(code -H "$onda" $at/hello)" = 200 ] && break; sleep 1; done
check "answers Onda" "$(code -H "$onda" $at/hello)" 200
check "not another site" "$(code -H 'Origin: https://example.com' $at/hello)" 403
check "not without a site" "$(code $at/hello)" 403
check "not under another name" "$(code -H "$onda" -H 'Host: example.com' $at/hello)" 403
check "lets the browser ask" "$(code -X OPTIONS -H "$onda" $at/news)" 204
address=$(ipconfig getifaddr en0)
check "only from this Mac" "$(code -H "$onda" "http://$address:47615/hello")" 000
shot 1-empty

soon=$(( (10#$(date -v+5M +%H) * 60 + 10#$(date -v+5M +%M)) ))
songs="{\"songs\":[{\"minute\":$soon,\"title\":\"La canzone dell'ora\",\"artist\":\"Artista\",\"words\":\"parole\",\"cover\":\"blue\"},{\"minute\":900,\"title\":\"Altra\",\"artist\":\"Artista\",\"words\":\"parole\",\"cover\":\"blue\"}]}"
check "asks for the cover" "$(curl -s -H "$onda" -d "$songs" $at/news)" '{"lacks":["blue"]}'
python3 - <<'P'
import struct, zlib
def png(name, a, b):
    rows = b"".join(b"\0" + b"".join(bytes(b if (x-200)**2+(y-150)**2 < 11000 else a) for x in range(400)) for y in range(400))
    chunk = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    open(name, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 400, 400, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
png("blue.png", (47, 111, 208), (223, 231, 244))
png("red.png", (216, 87, 42), (241, 194, 122))
P
for c in blue red; do sips -s format jpeg $c.png --out $c.jpg > /dev/null; done
check "keeps the cover" "$(code -H "$onda" --data-binary @blue.jpg $at/cover/blue)" 204
check "not a path" "$(code --path-as-is -H "$onda" --data-binary @blue.jpg $at/cover/../x)" 400
check "not another file" "$(code -H "$onda" -d hello $at/cover/hello)" 400
shot 2-hour
curl -s -H "$onda" -d '{"heard":{"title":"Titolo del brano","artist":"Artista","cover":"red"}}' $at/news; echo
code -H "$onda" --data-binary @red.jpg $at/cover/red; echo
shot 3-music
check "nothing more to ask" "$(curl -s -H "$onda" -d '{"heard":null}' $at/news)" '{"lacks":[]}'
shot 4-after

killall OrologioOnda; sleep 1
defaults write io.github.jacques88sudo.onda.orologio size small
open "Orologio di Onda.app"; sleep 3
shot 5-small
ps -o %cpu,rss,comm -p "$(pgrep OrologioOnda)"
open -a TextEdit; shot 6-under
[ -s 3-music.png ] || { echo "FAIL no pictures"; failed=1; }
exit $failed
