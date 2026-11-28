import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { BayesianExperimentEngine } from '../src/bayesian/bayesianEngine.js';
import { ChangeRequestGovernanceGate } from '../src/governance/changeRequestGate.js';
import { PersonaCohortSimulator } from '../src/simulator/cohortSimulator.js';

const client = new FlagsmithEngineClient();
const bayesian = new BayesianExperimentEngine();
const governance = new ChangeRequestGovernanceGate(client, bayesian);
const simulator = new PersonaCohortSimulator(client);

const countArg = Number(process.argv[2] || 240);
const sim = simulator.runCohortBatch(countArg);
const cycle = governance.evaluateAutopilotCycle();

console.log(`[Flagr Cohort Simulator] Processed ${sim.sessionsProcessed} visitor identities`);
console.log(`  Exposures Recorded : ${sim.exposuresRecorded}`);
console.log(`  trackEvent() Calls : ${sim.eventsTracked}`);
console.log(`  Drafted Change Reqs: ${cycle.newlyCreatedCRs.length}`);

for (const rep of cycle.reports) {
  const primary = rep.metric_reports[rep.primary_metric_id] || [];
  console.log(`\n=== ${rep.feature_name} (${rep.title}) ===`);
  console.log(`  SRM Chi-Square: ${rep.srm_chi_square} (p=${rep.srm_p_value}, mismatch=${rep.srm_detected})`);
  for (const arm of primary) {
    console.log(
      `  - ${arm.variant_key.padEnd(28)} | weight=${String(arm.allocated_weight_pct).padStart(3)}% | exp=${String(arm.exposures).padStart(3)} | rate=${String(arm.observed_rate_or_mean).padStart(5)}% | winProb=${String(arm.chance_to_beat_control_pct).padStart(5)}% | lift=${arm.expected_lift_pct >= 0 ? '+' : ''}${arm.expected_lift_pct}%`
    );
  }
}
