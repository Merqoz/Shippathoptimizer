#!/bin/bash
# Asks OpenStreetMap (Overpass) for harbours and marinas with a name, all over the world. One question at a time, so that a busy server can say no to one and yes to the next.
#   harbours.sh <file.txt.gz>        columns: type|id|lat|lon|name|name:en|leisure|seamark:type|harbour|landuse|industrial|harbour category
mkdir -p work/q; agent="SailRoutePlanner/1.2 (https://github.com/$GITHUB_REPOSITORY)"; said=""
ask() {
  printf '%s' "[out:csv(::type,::id,::lat,::lon,name,\"name:en\",leisure,\"seamark:type\",harbour,landuse,industrial,\"seamark:harbour:category\";false;\"|\")][timeout:400][maxsize:800000000];nwr$2[\"name\"];out center;" > work/q/$1.q
  for round in 1 2 3; do for server in https://overpass-api.de https://overpass.private.coffee https://maps.mail.ru/osm/tools/overpass; do
    code=$(curl -sS --max-time 460 -A "$agent" --data-urlencode "data@work/q/$1.q" "$server/api/interpreter" -o work/q/$1.txt -w '%{http_code}' 2> work/q/$1.err); n=$(grep -cE '^(node|way|relation)\|' work/q/$1.txt 2> /dev/null)
    if [ "$code" = 200 ] && [ "${n:-0}" -gt "$3" ]; then said="$said%0A$1: $n from $server"; return 0; fi
    said="$said%0A$1: no answer from $server (code $code, ${n:-0} lines) $(head -c 200 work/q/$1.err | tr '\n' ' ')"; sleep 15
  done; done; rm -f work/q/$1.txt; return 1
}
ask marina '["leisure"="marina"]' 5000
ask harbour '["seamark:type"="harbour"]' 1000
ask harbour2 '["harbour"]' 1000
ask landuse '["landuse"="harbour"]' 50
ask port '["industrial"="port"]' 300
ask small '["seamark:type"="small_craft_facility"]' 50
grep -hE '^(node|way|relation)\|' work/q/*.txt | sort -u | gzip -9 > "$1"; echo "::notice title=Harbours::$(zcat "$1" | wc -l) in all$said"
[ "$(zcat "$1" | wc -l)" -gt 3000 ]
