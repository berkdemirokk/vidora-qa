#!/usr/bin/env bash
# All-in-one simulator QA: runs one group of Maestro flows back to back on ONE simulator and ONE
# installed build. Never fail-fast: every flow's result goes to qa-all-<group>/summary.tsv, the script
# itself always exits 0 (the workflow step reads the summary).
#
#   UDID=<booted simulator> bash apps/mobile/.maestro/run-all.sh <a|b|c>     (from the repo root)
#
# Groups (each is its own CI job with its own bundle flags, see qa-flow.yml):
#   release  plans, three single-photo edits and an in-library batch render
#   a  sample, Home, 9 editorial cuts, 2 sample products (canta, ayakkabi), proxy preview, paywall layout, Dergi kapagi (auto mask)
#   b  8 newer cuts (renk .. vitrin), 2 Sezon packs (+caption), sample products krem + mum, batch cut picker, cut sheet,
#      "3 kurgu" chooser, Dergi kapagi (person mask)
#   c  brand kit, QA lock probe, brand logo on/off per cut, sample products kahve + taki, deleted logo, Dergi kapagi (depth mask)
#
# Per flow: app terminated, optional cold start by `simctl openurl` (the link is pre-approved, see
# the workflow; qa-all-alert.yaml is the safety net), maestro with a hard time cap, one retry when
# it died early, screenshots, the new video from Photos plus a frame strip (ffmpeg).
GROUP="${1:?group a|b|c}"
UDID="${UDID:?UDID}"
ROOT="$(pwd)"
MA="$ROOT/apps/mobile/.maestro"
BUNDLE=com.berkdemirok.vidora
OUT="$ROOT/qa-all-$GROUP"
SUM="$OUT/summary.tsv"
DCIM="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Media/DCIM"
mkdir -p "$OUT/shots" "$OUT/video" "$OUT/strip" "$OUT/diag"
: > "$SUM"
SCRIPT_START=$(date +%s)

videos() {
  local dir="$DCIM"
  # Batch saves in the app Library without adding a copy to Photos.
  if [ "$1" = batch ]; then
    dir="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)/Documents/KareviaMedia"
  fi
  find "$dir" -type f \( -iname '*.mp4' -o -iname '*.mov' \) 2>/dev/null | sort
}
clean_ansi() { perl -pe 's/\e\[[0-9;]*m//g'; }

# strip_video <file> <name>: a 10-frame strip (small) and a 5-frame strip (bigger) of the video.
strip_video() {
  local v="$1" n="$2" dur
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$v" 2>/dev/null)
  [ -z "$dur" ] && return 0
  local f10 f5
  f10=$(awk -v d="$dur" 'BEGIN{printf "%.4f", 10/(d>0?d:1)}')
  f5=$(awk -v d="$dur" 'BEGIN{printf "%.4f", 5/(d>0?d:1)}')
  ffmpeg -loglevel error -y -i "$v" -vf "fps=$f10,scale=216:-2,tile=10x1" -frames:v 1 "$OUT/strip/$n-10.png" || true
  ffmpeg -loglevel error -y -i "$v" -vf "fps=$f5,scale=360:-2,tile=5x1" -frames:v 1 "$OUT/strip/$n-5.png" || true
  echo "$dur" > "$OUT/strip/$n.duration"
}

# run_flow <name> <flow.yaml> <max minutes> <link or ""> [KEY=VALUE ...]
run_flow() {
  local name="$1" flow="$2" maxmin="$3" link="$4"
  shift 4
  local d="$OUT/shots/$name" envs=() kv attempt=1 rc status start secs new note timedout
  for kv in "$@"; do envs+=(-e "$kv"); done
  echo "::group::$name ($flow)"
  while :; do
    rm -rf "$d"; mkdir -p "$d"
    start=$(date +%s)
    xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
    sleep 2
    videos "$name" > "$OUT/.before"
    if [ -n "$link" ]; then
      xcrun simctl openurl "$UDID" "$link" || true
      sleep 4
    fi
    maestro --device "$UDID" test -e OUT="$name" "${envs[@]}" \
      --test-output-dir "$d" --debug-output "$d/debug" \
      "$MA/$flow" < /dev/null > "$d/maestro.out" 2>&1 &
    local pid=$!
    ( sleep $((maxmin * 60)); echo timeout > "$d/.timeout"; kill "$pid" 2>/dev/null; sleep 10; kill -9 "$pid" 2>/dev/null ) &
    local wd=$!
    wait "$pid"; rc=$?
    kill "$wd" 2>/dev/null; pkill -P "$wd" 2>/dev/null; wait "$wd" 2>/dev/null
    timedout=0; [ -f "$d/.timeout" ] && { timedout=1; pkill -f "maestro.cli" 2>/dev/null; }
    secs=$(( $(date +%s) - start ))
    xcrun simctl io "$UDID" screenshot "$d/final.png" >/dev/null 2>&1 || true
    # One retry when it died early (a lost first tap, a stuck alert, a Maestro driver hiccup).
    if [ "$rc" -ne 0 ] && [ "$attempt" -eq 1 ] && [ "$timedout" -eq 0 ] && [ "$secs" -lt 720 ]; then
      echo "retry $name after ${secs}s (rc=$rc)"
      mkdir -p "$OUT/shots/_attempt1"; rm -rf "$OUT/shots/_attempt1/$name"; cp -R "$d" "$OUT/shots/_attempt1/$name" 2>/dev/null
      attempt=2
      continue
    fi
    break
  done
  status=PASS
  [ "$rc" -ne 0 ] && status=FAIL
  [ "$timedout" -eq 1 ] && status=TIMEOUT
  if [ "$rc" -ne 0 ] && grep -qE "App crashed|The app is not running" "$d/maestro.out" 2>/dev/null; then status=CRASH; fi
  note=""
  if [ "$rc" -ne 0 ]; then
    note=$(clean_ansi < "$d/maestro.out" | grep -m1 -E "FAILED|Failed|Assertion|not found|Timeout" | tr '\t' ' ' | cut -c1-160)
  fi
  videos "$name" > "$OUT/.after"
  new=$(comm -13 "$OUT/.before" "$OUT/.after" | head -50)
  local vid=""
  if [ -n "$new" ]; then
    local newest
    newest=$(ls -t $new 2>/dev/null | head -1)
    if [ -n "$newest" ]; then
      vid="$name.mp4"
      cp "$newest" "$OUT/video/$vid"
      strip_video "$OUT/video/$vid" "$name"
    fi
  fi
  printf '%s\t%s\t%ss\t%s\ttry%s\t%s\n' "$name" "$status" "$secs" "${vid:--}" "$attempt" "$note" >> "$SUM"
  echo "RESULT $name $status ${secs}s video=${vid:--} $note"
  [ -n "$GITHUB_STEP_SUMMARY" ] && echo "| $name | $status | ${secs}s | ${vid:--} | $note |" >> "$GITHUB_STEP_SUMMARY"
  echo "::endgroup::"
  return 0
}

# cutflow <id> [KEY=VALUE ...]: one editorial cut on the sample, opened by link on a cold start.
# Not named `cut`: a function of that name shadows /usr/bin/cut, and run 45 ran a bogus
# "cut--c1-160" flow (10+ min) every time a failure note was trimmed with `cut -c1-160`.
cutflow() {
  local id="$1"; shift
  run_flow "cut-$id" qa-all-cut.yaml 40 "vidora://create?sample=1&editorial=1&cut=$id" CUT="$id" "$@"
}

# season <cut> <pack> <name-suffix> [KEY=VALUE ...]
season() {
  local id="$1" pack="$2" nm="$3"; shift 3
  run_flow "season-$nm" qa-all-cut.yaml 40 "vidora://create?sample=1&editorial=1&cut=$id&season=$pack" CUT="$id" "$@"
}

# product <sample id> <cut> [season] [KEY=VALUE ...]: a sample product (assets/samples, one photo and
# two derived frames, no AI shots) in its cut, opened by link on a cold start.
product() {
  local pid="$1" id="$2" pack="" extra=""
  shift 2
  if [ -n "$1" ] && [[ "$1" != *=* ]]; then pack="$1"; shift; extra="&season=$pack"; fi
  run_flow "product-$pid-$id${pack:+-$pack}" qa-all-cut.yaml 40 "vidora://create?sample=$pid&editorial=1&cut=$id$extra" CUT="$id" "$@"
}

# Photos for the system picker flows: the bag sample's three shots on a plain backdrop. The
# simulator cuts out by colour only (no subject lifting), and the editorial lifestyle photos fail
# there (run 46: vanity.jpg gave "product-no-subject", the chooser never reached the editor).
# The picker lists the newest first, so canta.jpg (added last) is the first one picked.
add_picker_photos() {
  xcrun simctl addmedia "$UDID" "$ROOT/apps/mobile/assets/samples/canta-3.jpg" \
    "$ROOT/apps/mobile/assets/samples/canta-2.jpg" "$ROOT/apps/mobile/assets/samples/canta.jpg" || true
}

# Deleted-logo check: remove the brand logo file from the app container, keep the kit JSON.
delete_logo_file() {
  local data
  data=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null) || return 0
  find "$data" -path '*KareviaMedia/brand/logo.*' -print -delete 2>/dev/null | tee "$OUT/diag/deleted-logo.txt"
}

{
  echo "### All-in-one QA, group $GROUP"
  echo "| flow | status | time | video | note |"
  echo "|---|---|---|---|---|"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

case "$GROUP" in
  release)
    run_flow paywall qa-all-paywall.yaml 10 ""
    product taki signature
    product mum detay
    product canta ritim
    run_flow batch qa-all-batch.yaml 25 "vidora:///batch"
    ;;
  a)
    run_flow sample qa-all-sample.yaml 40 ""
    run_flow home qa-all-home.yaml 10 ""
    for id in ritim sakin-luks detay lookbook karusel kutu doruk kanit pop; do cutflow "$id"; done
    product canta signature
    product ayakkabi pop
    run_flow proxy qa-all-proxy.yaml 40 ""
    run_flow paywall qa-all-paywall.yaml 10 ""
    run_flow cover qa-cover.yaml 40 ""
    ;;
  b)
    for id in renk neden fiyat stok kargo yorum kaydirma vitrin; do cutflow "$id"; done
    season signature yilbasi yilbasi CAPTION=1
    season signature karacuma karacuma
    product krem karusel
    product mum signature yilbasi
    run_flow batch qa-all-batch.yaml 40 "vidora:///batch"
    run_flow cutsheet qa-all-cutsheet.yaml 10 ""
    add_picker_photos
    run_flow chooser qa-all-chooser.yaml 15 ""
    run_flow cover qa-cover.yaml 40 ""
    ;;
  c)
    run_flow brandkit qa-brandkit.yaml 10 ""
    run_flow sample qa-all-sample.yaml 40 ""
    xcrun simctl addmedia "$UDID" "$MA/fixtures-qa/qa-logo.png" || true
    run_flow logo-pick qa-all-logo.yaml 15 "" MODE=pick
    for id in signature kutu pop; do cutflow "$id"; done
    for id in kanit kaydirma vitrin; do cutflow "$id"; done
    product kahve vitrin
    product taki sakin-luks
    delete_logo_file
    run_flow cut-signature-deletedlogo qa-all-cut.yaml 40 "vidora://create?sample=1&editorial=1&cut=signature" CUT=signature
    run_flow logo-remove qa-all-logo.yaml 10 "" MODE=remove
    run_flow cover qa-cover.yaml 40 ""
    ;;
  # Proof groups (groups=proof): the six one-photo sample products on today's default cut plus
  # six lavender cuts, four renders per job, for the comparison against the competitor frames.
  p)
    product canta stok
    product kahve kargo
    cutflow vitrin
    cutflow stok
    ;;
  q)
    product krem sakin-luks
    product ayakkabi pop
    cutflow fiyat
    cutflow pop
    ;;
  r)
    product taki signature
    product mum detay
    cutflow karusel
    cutflow yorum
    ;;
  *) echo "unknown group $GROUP"; ;;
esac

# Device log lines the flows need: lock probe (qa-lock A/B/C), render timeline, errors.
xcrun simctl spawn "$UDID" log show --last 8h --info --debug --style compact \
  --predicate 'process == "Vidora"' 2>/dev/null | grep -E "\[vidora\]|qa-lock|render:" | cut -c1-300 | head -n 6000 > "$OUT/diag/app-filtered.log" || true
grep -h "qa-lock" "$OUT/diag/app-filtered.log" > "$OUT/diag/qa-lock.txt" 2>/dev/null || true
{
  echo "group $GROUP finished after $(( $(date +%s) - SCRIPT_START ))s"
  awk -F'\t' '{c[$2]++} END{for (k in c) printf "%s=%d ", k, c[k]; print ""}' "$SUM"
} | tee "$OUT/diag/totals.txt"
exit 0
