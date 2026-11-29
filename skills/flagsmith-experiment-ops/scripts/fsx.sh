#!/bin/sh
# fsx: compact, guarded helpers for running a Flagsmith experiment with the Flagsmith CLI (v2+).
#
# Every subcommand prints a few short lines instead of a raw API payload, so an agent can run a
# whole experiment without filling its context. Needs only `flagsmith` on PATH: filtering uses the
# CLI's built-in --jq, so jq itself is not required.
#
#   fsx.sh preflight
#   fsx.sh flag <flag> <control_value> <key=value>...
#   fsx.sh metric <name> <event> <occurrence|count|sum|mean> <up|down>
#   fsx.sh experiment <flag> <name> <hypothesis> <key=pct,...> <metric_id:direction,...>
#   fsx.sh start <experiment_id> --approved-by <human>
#   fsx.sh verify <flag> [identities]
#   fsx.sh list [flag]
#   fsx.sh status <experiment_id>
#   fsx.sh results <experiment_id> [--refresh]
#   fsx.sh stop <experiment_id>
#   fsx.sh ship <experiment_id> <variant_key> --approved-by <human> [--min-win 95]
set -eu

die() {
  printf 'fsx: %s\n' "$*" >&2
  exit 1
}

command -v flagsmith >/dev/null 2>&1 ||
  die "the Flagsmith CLI is not installed. Install v2: curl -fsSL https://get.flagsmith.com | sh"

# Values that are spliced into a --jq program or a URL must be plain identifiers.
ident() {
  case "$1" in
    '' | -* | *[!A-Za-z0-9_.-]*) die "\"$1\" must contain only letters, digits, _ . - and must not start with -" ;;
  esac
}
number() {
  case "$1" in
    '' | *[!0-9.]*) die "\"$1\" must be a number" ;;
  esac
}
# JSON string body for a shell value.
jstr() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n\t' '  '
}
base() {
  # "// empty": without it an unbound directory prints the text "null" and every call goes to
  # /environments/null/.
  env_key=$(flagsmith config --jq '.environment.value // empty' 2>/dev/null) || env_key=''
  [ -n "$env_key" ] || die "no environment is bound to this directory. Run: flagsmith init"
  printf 'api/v1/environments/%s' "$env_key"
}
# Runs a CLI command quietly; on failure shows what the CLI said and stops.
quiet() {
  out=$("$@" 2>&1) || die "$out"
}
approved_by() {
  who=''
  while [ $# -gt 0 ]; do
    if [ "$1" = '--approved-by' ] && [ $# -ge 2 ]; then who=$2; fi
    shift
  done
  [ -n "$who" ] || die "this changes what users are served. Ask a human, then pass --approved-by <their name>."
  printf '%s' "$who"
}

# Expected arm shares of an experiment as a JSON object, control included: {"control":34,"a":33,"b":33}
shares() {
  flagsmith api "$api/experiments/$1/" --jq '. as $e |
    [.experiment_rollout.multivariate_feature_state_values[]? | . as $mv |
      {key: (($e.feature.multivariate_options[] | select(.id == $mv.multivariate_feature_option) | .key) // "?"),
       value: $mv.percentage_allocation}] as $v |
    ($v + [{key: "control", value: (100 - ($v | map(.value) | add // 0))}]) | from_entries | tojson'
}
# jq: chi-square of observed arm sizes ($o, entries of {key, value: {n}}) against expected shares
# ($s). Flagsmith reports no sample ratio p-value for experiments whose variants have weight 0 on
# the flag, so the check is made here. Critical values are for p = 0.001. A completed experiment
# no longer carries its split, so there is nothing to compare against.
SRM_JQ='def srm($o; $s): ($o | map(.value.n) | add // 0) as $n |
    if ($s | length) < 2 then {state: "unknown", n: $n}
    elif $n < 50 then {state: "small", n: $n}
    else ([$o[] | (($s[.key] // 0) * $n / 100) as $e | if $e > 0 then ((.value.n - $e) * (.value.n - $e) / $e) else 0 end] | add) as $x |
      ([10.83, 13.82, 16.27, 18.47, 20.52][($o | length) - 2] // 22.46) as $crit |
      {state: (if $x > $crit then "mismatch" else "ok" end), chi2: ($x * 100 | round / 100), n: $n}
    end;'

cmd=${1:-help}
[ $# -gt 0 ] && shift
case "$cmd" in help | -h | --help | preflight) ;; *) api=$(base) ;; esac

case "$cmd" in
  preflight)
    version=$(flagsmith --version)
    major=$(printf '%s' "$version" | sed -E 's/.*v([0-9]+)\..*/\1/')
    [ "$major" -ge 2 ] 2>/dev/null || die "CLI v2 or later is required (found: $version)"
    printf 'cli: %s\n' "$version"
    auth=$(flagsmith auth status --jq '"auth: \(.kind) credential at \(.apiUrl)"' 2>&1) ||
      die "cannot authenticate: $(printf '%s' "$auth" | head -1). Cloud: ask the user to run \`flagsmith login\`, or export FLAGSMITH_API_KEY with a Master API key. Self-hosted: source the env file that holds the host-scoped key."
    printf '%s\n' "$auth"
    api=$(base)
    flagsmith config --jq '"project: \(.project.name // "?") (#\(.project.value))  environment: \(.environment.name // "?") (\(.environment.value))"'
    # exclude_event_stats: the status alone, without making Flagsmith query the warehouse.
    wh=$(flagsmith api "$api/warehouse-connections/?exclude_event_stats=true" \
      --jq 'if length == 0 then "none" else "\(.[0].warehouse_type // "unknown") \(.[0].status) \(.[0].status_detail // "")" end') ||
      die "could not read the warehouse connection (the key needs environment admin permission)"
    set -- $wh
    case "${2:-none}" in
      none) die "warehouse: NONE. Experiments need one. Cloud: Environment Settings > Warehouse > Flagsmith > Enable. Self-hosted: connect the Flagsmith database (references/api.md)." ;;
      errored) shift 2; die "warehouse: $wh. Fix the connection before running an experiment." ;;
      connected) printf 'warehouse: %s (connected)\n' "$1" ;;
      # A managed warehouse on Cloud stays "created" or "pending_connection" until its first events.
      *) printf 'warehouse: %s (%s: waiting for its first events, fine to proceed)\n' "$1" "$2" ;;
    esac
    ;;

  flag)
    [ $# -ge 3 ] || die "usage: fsx.sh flag <flag> <control_value> <key=value>..."
    flag=$1
    control=$2
    shift 2
    ident "$flag"
    if flagsmith feature get "$flag" --jq '.id' >/dev/null 2>&1; then
      printf 'flag %s already exists\n' "$flag"
    else
      # --enabled: an experiment only splits traffic on an enabled flag.
      quiet flagsmith feature create "$flag" --value "$control" --enabled
      printf 'created flag %s\n' "$flag"
    fi
    for pair in "$@"; do
      key=${pair%%=*}
      value=${pair#*=}
      ident "$key"
      [ "$key" != control ] || die "\"control\" is reserved for the flag's own value; pick another key"
      have=$(flagsmith feature get "$flag" --jq '[.variants[]?.key // ""] | join(" ")')
      case " $have " in
        *" $key "*)
          # Re-running must not hide a difference: an existing variant keeps its old value.
          old=$(flagsmith feature get "$flag" --jq ".variants[] | select(.key == \"$key\") | .value")
          [ "$old" = "$value" ] ||
            die "variant \"$key\" already exists on $flag with a different value ($old). Use another key, or change it: flagsmith feature variant update $flag $key --value ..."
          ;;
        # Weight 0 on the flag: the experiment rollout carries the split. The key is not optional:
        # a variant without one records no exposures.
        *) quiet flagsmith feature variant add "$flag" --value "$value" --key "$key" --weight 0 ;;
      esac
    done
    flagsmith feature get "$flag" \
      --jq '"flag \(.name) #\(.id) enabled=\(.enabled) variants: \([.variants[] | "\(.key)#\(.id)"] | join(" "))"'
    ;;

  metric)
    [ $# -eq 4 ] || die "usage: fsx.sh metric <name> <event> <occurrence|count|sum|mean> <up|down>"
    name=$1
    event=$2
    agg=$3
    direction=$4
    ident "$event"
    case "$agg" in occurrence | count | sum | mean) ;; *) die "aggregation must be occurrence, count, sum or mean" ;; esac
    case "$direction" in up | down) ;; *) die "direction must be up or down" ;; esac
    id=$(flagsmith api "$api/experiment-metrics/?page_size=999" \
      --jq "(if type == \"array\" then . else .results end) | map(select(.definition.event == \"$event\" and .aggregation == \"$agg\")) | (.[0].id // \"\")")
    if [ -n "$id" ]; then
      printf 'metric m%s already measures %s of %s\n' "$id" "$agg" "$event"
    else
      # The event name is case-sensitive and must match what the application sends.
      id=$(printf '{"name":"%s","aggregation":"%s","direction":"%s","definition":{"version":1,"event":"%s"}}' \
        "$(jstr "$name")" "$agg" "$direction" "$event" |
        flagsmith api "$api/experiment-metrics/" --input - --jq '.id') || die "could not create the metric"
      printf 'created metric m%s: %s of %s (%s is better)\n' "$id" "$agg" "$event" "$direction"
    fi
    ;;

  experiment)
    [ $# -eq 5 ] || die "usage: fsx.sh experiment <flag> <name> <hypothesis> <key=pct,...> <metric_id:direction,...>"
    flag=$1
    name=$2
    hypothesis=$3
    split=$4
    metrics=$5
    ident "$flag"
    feature_id=$(flagsmith feature get "$flag" --jq '.id') || die "flag $flag not found; run: fsx.sh flag ..."
    # The control arm serves what this environment serves now (not the project default the flag was
    # created with). An empty value stays empty instead of becoming the text "null".
    control_json=$(flagsmith flag get "$flag" --jq '.value | if . == null then "" else tostring end | tojson')
    options=$(flagsmith feature get "$flag" --jq '[.variants[] | "\(.key)=\(.id)"] | join(" ")')

    mv=''
    total=0
    old_ifs=$IFS
    IFS=,
    for pair in $split; do
      key=${pair%%=*}
      pct=${pair#*=}
      number "$pct"
      option_id=''
      IFS=' '
      for option in $options; do
        [ "${option%%=*}" = "$key" ] && option_id=${option#*=}
      done
      IFS=,
      [ -n "$option_id" ] || die "variant \"$key\" is not on flag $flag (have: $options)"
      mv="$mv${mv:+,}{\"multivariate_feature_option\":$option_id,\"percentage_allocation\":$pct}"
      total=$((total + ${pct%%.*}))
    done
    [ "$total" -le 100 ] || die "variant shares add up to $total%; control gets what is left, so they must not exceed 100"

    ms=''
    for pair in $metrics; do
      metric_id=${pair%%:*}
      expected=${pair#*:}
      metric_id=${metric_id#m}
      number "$metric_id"
      case "$expected" in
        increase | decrease | not_increase | not_decrease) ;;
        *) die "direction for metric $metric_id must be increase, decrease, not_increase or not_decrease" ;;
      esac
      ms="$ms${ms:+,}{\"metric\":$metric_id,\"expected_direction\":\"$expected\"}"
    done
    IFS=$old_ifs

    id=$(printf '{"feature":%s,"name":"%s","hypothesis":"%s","metrics":[%s],"experiment_rollout":{"enabled":true,"rollout_percentage":100,"feature_state_value":{"type":"string","value":%s},"multivariate_feature_state_values":[%s]}}' \
      "$feature_id" "$(jstr "$name")" "$(jstr "$hypothesis")" "$ms" "$control_json" "$mv" |
      flagsmith api "$api/experiments/" --input - --jq '.id') ||
      die "could not create the experiment (is one already active on $flag? check: fsx.sh list $flag)"
    printf 'created experiment %s on %s: control %s%%, %s. NOT started.\n' "$id" "$flag" "$((100 - total))" "$split"
    printf 'starting locks the flag and begins splitting traffic: fsx.sh start %s --approved-by <human>\n' "$id"
    ;;

  start)
    [ $# -ge 1 ] || die "usage: fsx.sh start <experiment_id> --approved-by <human>"
    id=$1
    number "$id"
    who=$(approved_by "$@")
    flagsmith api "$api/experiments/$id/start/" -X POST \
      --jq "\"experiment \(.id) is \(.status) on \(.feature.name) (started by $(jstr "$who"))\"" ||
      die "could not start experiment $id"
    ;;

  verify)
    [ $# -ge 1 ] || die "usage: fsx.sh verify <flag> [identities]"
    flag=$1
    n=${2:-30}
    ident "$flag"
    number "$n"
    # Transient evaluations: nothing is persisted and no exposure is recorded. The environment is
    # the bound one, even if FLAGSMITH_ENVIRONMENT_KEY points somewhere else.
    sample() {
      i=0
      seen=''
      while [ "$i" -lt "$n" ]; do
        seen="$seen$(FLAGSMITH_ENVIRONMENT_KEY= flagsmith evaluate "$flag" --identity "fsx-verify-$i" --jq '.variant // "no-variant"')
"
        i=$((i + 1))
      done
      printf '%s' "$seen" | sort | uniq -c | awk '{printf "%s%s=%s", (NR > 1 ? " " : ""), $2, $1}'
    }
    split=$(sample)
    printf 'split over %s identities: %s\n' "$n" "$split"
    case "$split" in
      *' '*) ;;
      *)
        # One arm is right when nothing is running on the flag (before a start, after a stop or ship).
        running=$(flagsmith api "$api/experiments/?page_size=100" \
          --jq "[.results[] | select(.feature.name == \"$flag\" and .status == \"running\")] | length" 2>/dev/null) || running=0
        if [ "$running" -gt 0 ] 2>/dev/null; then
          printf 'only one arm is served although an experiment is running. The SDK API can lag after a start (on Flagsmith Cloud the Edge API updates asynchronously): run this again in a minute.\n'
        else
          printf 'one arm, as expected: no experiment is running on this flag.\n'
        fi
        ;;
    esac
    ;;

  list)
    filter=${1:-}
    [ -z "$filter" ] || ident "$filter"
    flagsmith api "$api/experiments/?page_size=100" \
      --jq ".results | map(select(\"$filter\" == \"\" or .feature.name == \"$filter\")) |
        if length == 0 then \"no experiments\" else (.[] | \"\(.id) \(.status) \(.feature.name) \(.name)\") end"
    ;;

  status)
    [ $# -eq 1 ] || die "usage: fsx.sh status <experiment_id>"
    number "$1"
    flagsmith api "$api/experiments/$1/" --jq '. as $e |
      "experiment \(.id) \(.status) on \(.feature.name); started \(.started_at // "never"); ended \(.ended_at // "no")" +
      (if .rollout_decision then "; decision \(.rollout_decision)" else "" end),
      "split: " + ([.experiment_rollout.multivariate_feature_state_values[]? | . as $mv |
        (($e.feature.multivariate_options[] | select(.id == $mv.multivariate_feature_option) | .key) // "?") + "=\($mv.percentage_allocation)%"] | join(" ")) + " (control gets the rest)",
      "metrics: " + ([.metrics[] | "m\(.metric)=\(.metric_name) [\(.aggregation), \(.expected_direction)]"] | join("; "))'
    ;;

  results)
    [ $# -ge 1 ] || die "usage: fsx.sh results <experiment_id> [--refresh]"
    id=$1
    number "$id"
    if [ "${2:-}" = '--refresh' ]; then
      # Flagsmith recomputes on request, at most once every five minutes, in the background.
      before=$(flagsmith api "$api/experiments/$id/results/" --jq '.results.as_of // "none"' 2>/dev/null) || before=none
      if out=$(flagsmith api "$api/experiments/$id/results/refresh/" -X POST 2>&1); then
        tries=0
        while [ "$tries" -lt 20 ]; do
          sleep 3
          now=$(flagsmith api "$api/experiments/$id/results/" --jq '.results.as_of // "none"' 2>/dev/null) || now=$before
          [ "$now" = "$before" ] || break
          tries=$((tries + 1))
        done
        [ "$now" != "$before" ] ||
          printf 'the recompute has not finished after 60 s; these are the previous figures. Run: fsx.sh results %s\n' "$id"
      else
        printf 'refresh not accepted: %s\n' "$(printf '%s' "$out" | head -1 | cut -c1-140)"
      fi
    fi
    expected=$(shares "$id") || die "experiment $id not found"
    flagsmith api "$api/experiments/$id/results/" --jq "$SRM_JQ"' .results as $r |
      if $r == null or $r.payload == null then "no results yet. Send traffic, then: fsx.sh results <id> --refresh"
      else
        (srm($r.payload.metrics[0].variants | to_entries; '"$expected"')) as $x |
        "as_of \($r.as_of) final=\($r.is_final) sample_ratio=" +
          (if $x.state == "unknown" then "not checked (a completed experiment no longer carries its split)"
           elif $x.state == "small" then "too few identities to check (\($x.n))"
           elif $x.state == "mismatch" then "MISMATCH chi2=\($x.chi2): arm sizes do not match the split, do not trust these results"
           else "ok (chi2 \($x.chi2))" end),
        ($r.payload.metrics[] | "m\(.metric_id): " +
          ([.variants | to_entries[] | "\(.key) n=\(.value.n) mean=\(if .value.n > 0 then (.value.sum / .value.n * 1000 | round / 1000) else 0 end)"] | join(", ")) +
          " => " +
          ([.inference | to_entries[] | .key + " " +
            (if .value then "lift \(.value.lift * 1000 | round / 10)% [\(.value.ci_low * 1000 | round / 10), \(.value.ci_high * 1000 | round / 10)] win \(.value.chance_to_win * 1000 | round / 10)%" else "collecting data" end)] | join("; ")))
      end'
    ;;

  stop)
    [ $# -eq 1 ] || die "usage: fsx.sh stop <experiment_id>"
    number "$1"
    # Back to control is the safe direction, so this needs no approval. Report it straight away.
    printf '{"rollout_decision":"control"}' |
      flagsmith api "$api/experiments/$1/complete/" --input - \
        --jq '"experiment \(.id) \(.status): everyone is served control on \(.feature.name)."' ||
      die "could not stop experiment $1"
    # Ending an experiment does not recompute its results; one last refresh makes them final.
    if flagsmith api "$api/experiments/$1/results/refresh/" -X POST >/dev/null 2>&1; then
      printf 'final results requested: fsx.sh results %s\n' "$1"
    else
      printf 'final results not requested yet (Flagsmith allows one refresh per five minutes). Later: fsx.sh results %s --refresh\n' "$1"
    fi
    ;;

  ship)
    [ $# -ge 2 ] || die "usage: fsx.sh ship <experiment_id> <variant_key> --approved-by <human> [--min-win 95]"
    id=$1
    variant=$2
    number "$id"
    ident "$variant"
    who=$(approved_by "$@")
    min=95
    while [ $# -gt 0 ]; do
      if [ "$1" = '--min-win' ] && [ $# -ge 2 ]; then min=$2; fi
      shift
    done
    number "$min"

    lookup=$(flagsmith api "$api/experiments/$id/" \
      --jq "\"\(.status) \(.metrics[0].metric) \((.feature.multivariate_options[] | select(.key == \"$variant\") | .id) // \"none\")\"") ||
      die "experiment $id not found"
    set -- $lookup
    [ "$1" = running ] || die "experiment $id is $1, not running"
    [ "$3" != none ] || die "variant \"$variant\" is not on this experiment's flag"
    primary=$2
    option_id=$3

    # Second key: Flagsmith's own results must agree, on its primary (first) metric, and the arm
    # sizes must match the split.
    expected=$(shares "$id")
    verdict=$(flagsmith api "$api/experiments/$id/results/" --jq "$SRM_JQ .results as \$r |
      if \$r == null or \$r.payload == null then \"NO_RESULTS\"
      elif (\$r.payload.srm_p_value // 1) < 0.001 then \"SRM p=\(\$r.payload.srm_p_value)\"
      elif (srm(\$r.payload.metrics[] | select(.metric_id == $primary) | .variants | to_entries; $expected) | .state) == \"mismatch\" then \"SRM arm sizes do not match the split\"
      else ((\$r.payload.metrics[] | select(.metric_id == $primary) | .inference[\"$variant\"]) // null) as \$i |
        if \$i == null then \"COLLECTING\"
        elif (\$i.chance_to_win * 100) >= $min then \"OK \(\$i.chance_to_win * 1000 | round / 10)\"
        else \"LOW \(\$i.chance_to_win * 1000 | round / 10)\" end
      end")
    case "$verdict" in
      OK*) ;;
      NO_RESULTS) die "not shipped: Flagsmith has no results yet. Run: fsx.sh results $id --refresh" ;;
      COLLECTING) die "not shipped: Flagsmith is still collecting data for $variant (50 identities and 5 conversions per arm)" ;;
      SRM*) die "not shipped: sample ratio mismatch (${verdict#SRM }); the results cannot be trusted" ;;
      LOW*) die "not shipped: Flagsmith gives $variant a ${verdict#LOW }% chance to beat control, below ${min}%" ;;
      *) die "not shipped: could not read Flagsmith's results ($verdict)" ;;
    esac

    printf '{"rollout_decision":"variant","rollout_variant":%s}' "$option_id" |
      flagsmith api "$api/experiments/$id/complete/" --input - \
        --jq "\"experiment \(.id) \(.status): $variant is served to 100% on \(.feature.name). Flagsmith win ${verdict#OK }%. Approved by $(jstr "$who").\"" ||
      die "could not complete experiment $id"
    # Ending an experiment does not recompute its results; one last refresh makes them final.
    if flagsmith api "$api/experiments/$id/results/refresh/" -X POST >/dev/null 2>&1; then
      printf 'final results requested: fsx.sh results %s\n' "$id"
    else
      printf 'final results not requested yet (Flagsmith allows one refresh per five minutes). Later: fsx.sh results %s --refresh\n' "$id"
    fi
    ;;

  help | -h | --help)
    sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'
    ;;

  *)
    die "unknown command \"$cmd\". Run: fsx.sh help"
    ;;
esac
