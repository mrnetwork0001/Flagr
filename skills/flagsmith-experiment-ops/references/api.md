# Reference: the raw calls behind `fsx.sh`

Read this when a step fails, or when the task goes beyond the workflow in `SKILL.md`.
`$ENV` is the environment's client-side key: `flagsmith config --jq '.environment.value'`.

## What each step runs

| `fsx.sh` | Flagsmith CLI |
| --- | --- |
| `preflight` | `flagsmith --version`, `flagsmith auth status`, `flagsmith config`, `flagsmith api api/v1/environments/$ENV/warehouse-connections/` |
| `flag` | `flagsmith feature create <flag> --value <control> --enabled`, then `flagsmith feature variant add <flag> --value <v> --key <k> --weight 0` per variant |
| `metric` | `flagsmith api api/v1/environments/$ENV/experiment-metrics/ --input -` |
| `experiment` | `flagsmith api api/v1/environments/$ENV/experiments/ --input -` |
| `start` | `flagsmith api api/v1/environments/$ENV/experiments/<id>/start/ -X POST` |
| `verify` | `flagsmith evaluate <flag> --identity <id> --jq .variant`, repeated |
| `status` | `flagsmith api api/v1/environments/$ENV/experiments/<id>/` |
| `results` | `.../experiments/<id>/results/refresh/ -X POST` (optional), then `.../experiments/<id>/results/` |
| `stop` | `.../experiments/<id>/complete/ --input -` with `{"rollout_decision":"control"}` |
| `ship` | `.../experiments/<id>/complete/ --input -` with `{"rollout_decision":"variant","rollout_variant":<option id>}` |

`flagsmith api` takes a JSON body on stdin with `--input -` (which implies POST) and sets the
method with `-X`. There is no `--data` flag.

## Request bodies

Metric:

```json
{"name": "Purchase rate", "aggregation": "occurrence", "direction": "up",
 "definition": {"version": 1, "event": "purchase"}}
```

`aggregation`: `occurrence` (did it happen at least once), `count`, `sum`, `mean`.
`direction`: `up`, `down` or `informational`.

Experiment:

```json
{"feature": 12, "name": "CTA copy", "hypothesis": "Direct copy lifts purchases",
 "metrics": [{"metric": 12, "expected_direction": "increase"},
             {"metric": 13, "expected_direction": "not_increase"}],
 "experiment_rollout": {"enabled": true, "rollout_percentage": 100,
   "feature_state_value": {"type": "string", "value": "Buy now"},
   "multivariate_feature_state_values": [
     {"multivariate_feature_option": 31, "percentage_allocation": 33},
     {"multivariate_feature_option": 32, "percentage_allocation": 33}]}}
```

`feature` is the feature id and `multivariate_feature_option` the variant id, both from
`flagsmith feature get <flag> --json`. Control takes whatever share the variants leave.

Results (`GET .../results/`), per metric: `variants.<key>` holds `n`, `sum`, `sum_squares`;
`inference.<key>` holds `lift`, `ci_low`, `ci_high`, `chance_to_win` as fractions, or `null`
while Flagsmith is collecting data. The control arm's key is always `control`.
`srm_p_value` under 0.001 means the split is broken. It is `null` for experiments whose variants
have weight 0 on the flag (every experiment `fsx.sh` creates), so `fsx.sh results` and `ship`
compare the arm sizes with the split themselves (chi-square, p = 0.001).

Ending an experiment does not recompute its results. One `POST .../results/refresh/` after the
end makes them final (`is_final: true`); a second one is answered 400.

## Instrumenting the application

Exposures and conversions are joined per identity, so use the same identifier for both.
SDKs that can send events: JavaScript and React `@flagsmith/flagsmith` 12.4.0+, Node.js
`@flagsmith/nodejs` 9.1.0+ (not the older `flagsmith-nodejs`), Python `flagsmith` 6.3.0+, Java
8.2.0+, Go v5.3.0+, Flutter 6.2.0+. Node.js:

```js
import { Flagsmith } from '@flagsmith/nodejs';
const flagsmith = new Flagsmith({
  environmentKey: process.env.FLAGSMITH_ENVIRONMENT_KEY,
  enableEvents: true,
  // Self-hosted only. With the "Flagsmith database" warehouse the events URL is the API host:
  // apiUrl: 'https://flagsmith.example.com/api/v1/',
  // eventProcessorConfig: { eventsApiUrl: 'https://flagsmith.example.com/api/' },
});
const flag = await flagsmith.getExperimentFlag('checkout_cta', userId); // records the exposure
flagsmith.trackEvent('purchase', { identifier: userId, value: 99.5 });
await flagsmith.close(); // send buffered events before the process exits
```

`flag.variant` is the variant key (`control` for the control arm) and `flag.value` the value to
render. Other languages: https://docs.flagsmith.com/experimentation/run-an-experiment

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `warehouse: NONE` | The environment has no warehouse. Cloud: Environment Settings > Warehouse > Flagsmith > Enable (https://docs.flagsmith.com/experimentation/connect-a-warehouse). Self-hosted: enable the Flagsmith database in the same place. |
| `warehouse: flagsmith (created ...)` | Normal on Cloud: the managed warehouse reports `created` or `pending_connection` until its first events arrive. |
| `cannot authenticate` or 403 on every call | The key cannot administer this environment, or (Cloud) `flagsmith login` has not been run. Experiments need environment admin permission. |
| `verify` shows one arm after start or ship | The SDK API has not picked the change up yet (Cloud's Edge API is updated asynchronously). Run it again in a minute. |
| `sample_ratio=MISMATCH` | Arm sizes do not match the split: identities are bucketed outside the experiment, or exposures are lost for one arm. Do not act on the results. |
| No exposures after traffic | A variant has no key; the user is not identified before the flag is read; the app exited before flushing; or, self-hosted, the SDK is still sending events to Flagsmith Cloud. |
| Conversions not counted | The event name differs from the metric's event (case matters), or it was sent with a different identifier from the exposure. |
| `refresh not accepted ... 429` | Less than five minutes since the last refresh. The previous results are still shown. |
| `could not create the experiment` | A non-completed experiment already exists on that flag. Find it with `fsx.sh list <flag>`. |
| `flag update` asks for confirmation | The CLI will not change a flag non-interactively without `--yes`. Do not add it: ask the human. |
| Results show `collecting data` | Fewer than 50 identities, or fewer than 5 conversions on an occurrence metric, in one of the arms. |
