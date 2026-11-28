/**
 * `npm run simulate:cohort [count]` sends simulated visitors through every running Flagsmith
 * experiment, asks Flagsmith to recompute its results, and prints Flagr's live read next to
 * Flagsmith's own numbers for each experiment's primary metric.
 */
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { FlagsmithGateway } from '../src/flagsmith/flagsmithClient.js';
import { ChangeRequestGovernanceGate } from '../src/governance/changeRequestGate.js';
import { PersonaCohortSimulator } from '../src/simulator/cohortSimulator.js';

const gateway = await FlagsmithGateway.connect();
// No approvals happen in this script, so the token is a throwaway nobody can present.
const governance = new ChangeRequestGovernanceGate(gateway, new BayesianExperimentEngine(), crypto.randomUUID());
const simulator = new PersonaCohortSimulator(gateway);

const count = Number(process.argv[2] || 240);
const started = performance.now();
const sim = await simulator.runCohortBatch(count);
console.log(
  `Sent ${sim.sessionsProcessed} simulated visitors through Flagsmith in ${Math.round(performance.now() - started)} ms: ` +
    `${sim.exposuresRecorded} exposures, ${sim.eventsTracked} conversion events.`
);

for (const exp of gateway.getExperiments()) {
  if (!exp.flagsmith_experiment_id) continue;
  const refresh = await gateway.fetchOfficialResults(exp.feature_name, { requestRecompute: true });
  const report = governance.buildReports().find((r) => r.feature_name === exp.feature_name)!;
  const live = report.metric_reports[report.primary_metric_id] || [];
  const official = refresh.results?.metrics[report.primary_metric_id] || [];

  console.log(`\n=== ${exp.feature_name} (Flagsmith experiment ${exp.flagsmith_experiment_id}, ${exp.status}) ===`);
  console.log(`  ${exp.flagsmith_dashboard_url}`);
  if (refresh.throttled_for_seconds !== null) {
    console.log(
      `  Flagsmith refreshed these results less than five minutes ago; next refresh in ${refresh.throttled_for_seconds}s. Showing its last figures (as of ${refresh.results?.as_of ?? 'never'}).`
    );
  } else {
    console.log(`  Flagsmith results as of ${refresh.results?.as_of ?? 'never'}`);
  }
  console.log(`  Sample ratio check (Flagr, against the rollout split): p=${report.srm_p_value}, mismatch=${report.srm_detected}`);
  console.log('  arm                          | exposures (live / Flagsmith) | chance to beat control (live / Flagsmith) | lift (live / Flagsmith)');
  for (const arm of live) {
    const off = official.find((o) => o.variant_key === arm.variant_key);
    const isControl = arm.variant_key === exp.control_variant_key;
    const fmt = (v: number | null | undefined, unit = '%') => (v === null || v === undefined ? 'n/a' : `${v}${unit}`);
    console.log(
      `  ${arm.variant_key.padEnd(28)} | ${String(arm.exposures).padStart(4)} / ${String(off?.n ?? 'n/a').padEnd(4)}                  | ` +
        (isControl
          ? 'control'.padEnd(41)
          : `${fmt(arm.chance_to_beat_control_pct)} / ${fmt(off?.chance_to_win_pct)}`.padEnd(41)) +
        ' | ' +
        (isControl ? '' : `${fmt(arm.expected_lift_pct)} / ${fmt(off?.lift_pct)}`)
    );
  }
}

await gateway.close();
