import { FlagsmithEngineClient } from './flagsmithClient.js';
import { CLIExecutionResult } from './types.js';

export class FlagsmithCLIRunner {
  constructor(private readonly client: FlagsmithEngineClient) {}

  /**
   * Executes a Flagsmith CLI v2 command string against the active Flagsmith Engine
   * (e.g., `flagsmith evaluate exp_checkout_architecture --identity usr_enterprise_42 --trait plan_tier=enterprise`).
   */
  public executeCommand(rawCommand: string): CLIExecutionResult {
    const started = performance.now();
    const tokens = this.tokenize(rawCommand.trim());
    const finish = (exitCode: number, stdout: string, stderr = ''): CLIExecutionResult => ({
      command: rawCommand.trim(),
      exit_code: exitCode,
      stdout,
      stderr,
      duration_ms: Number((performance.now() - started).toFixed(2)),
      executed_at: new Date().toISOString(),
    });

    if (tokens.length === 0) {
      return finish(1, '', 'Empty command. Try: flagsmith flag list');
    }

    const bin = tokens[0];
    if (bin !== 'flagsmith') {
      return finish(127, '', `Unknown command "${bin}". Only "flagsmith" CLI v2 commands are allowed.`);
    }

    const sub = tokens[1] || '--help';

    try {
      // 1. flagsmith flag <list|enable|disable>
      if (sub === 'flag' || sub === 'flags') {
        const action = tokens[2] || 'list';
        if (action === 'list') {
          const isJson = tokens.includes('--json');
          const envDoc = this.client.getEnvironmentDocument();
          const summary = envDoc.feature_states.map((fsItem) => ({
            id: fsItem.feature.id,
            name: fsItem.feature.name,
            type: fsItem.feature.type,
            enabled: fsItem.enabled,
            default_value: fsItem.feature_state_value,
            variants: fsItem.multivariate_feature_state_values.map(
              (v) => `${v.key}:${v.default_percentage_allocation}%`
            ),
          }));

          if (isJson) {
            return finish(0, JSON.stringify(summary, null, 2));
          }

          const lines = [
            `ENVIRONMENT: ${envDoc.name} (${envDoc.api_key})`,
            `-----------------------------------------------------------------------------------------`,
            `ID    FEATURE NAME                     TYPE          STATE     ALLOCATION SPLIT`,
            `-----------------------------------------------------------------------------------------`,
            ...summary.map((item) => {
              const idCol = String(item.id).padEnd(5);
              const nameCol = item.name.padEnd(32);
              const typeCol = item.type.padEnd(13);
              const stateCol = (item.enabled ? 'ENABLED' : 'DISABLED').padEnd(9);
              const splitCol =
                item.variants.length > 0 ? item.variants.join(' | ') : String(item.default_value);
              return `${idCol} ${nameCol} ${typeCol} ${stateCol} ${splitCol}`;
            }),
          ];
          return finish(0, lines.join('\n'));
        }

        if (action === 'enable' || action === 'disable') {
          const featureName = tokens[3];
          if (!featureName) {
            return finish(1, '', `Usage: flagsmith flag ${action} <feature_name>`);
          }
          const updated = this.client.setFeatureEnabled(
            featureName,
            action === 'enable',
            'flagsmith-cli-v2',
            'FLAGSMITH_CLI'
          );
          return finish(
            0,
            JSON.stringify(
              {
                status: 'ok',
                feature: updated.feature.name,
                enabled: updated.enabled,
                updated_at: updated.updated_at,
              },
              null,
              2
            )
          );
        }

        return finish(1, '', `Unknown flag subcommand "${action}". Expected: list | enable | disable`);
      }

      // 2. flagsmith evaluate / eval [feature_name] [--identity <id>] [--trait k=v] [--js] [--test]
      if (sub === 'evaluate' || sub === 'eval') {
        let featureName: string | undefined;
        let identityId = 'cli_default_identity';
        const traits: Record<string, string | number | boolean> = {};
        let isJsFormat = false;
        let isTestAssertion = false;

        let idx = 2;
        while (idx < tokens.length) {
          const tok = tokens[idx];
          if (tok === '--identity' || tok === '-i') {
            identityId = tokens[idx + 1] || identityId;
            idx += 2;
          } else if (tok === '--trait' || tok === '-t') {
            const rawTrait = tokens[idx + 1] || '';
            const eqPos = rawTrait.indexOf('=');
            if (eqPos > 0) {
              const k = rawTrait.slice(0, eqPos);
              const vRaw = rawTrait.slice(eqPos + 1);
              if (vRaw === 'true') traits[k] = true;
              else if (vRaw === 'false') traits[k] = false;
              else if (!Number.isNaN(Number(vRaw)) && vRaw.trim() !== '') traits[k] = Number(vRaw);
              else traits[k] = vRaw;
            }
            idx += 2;
          } else if (tok === '--js') {
            isJsFormat = true;
            idx++;
          } else if (tok === '--test') {
            isTestAssertion = true;
            idx++;
          } else if (!tok.startsWith('-')) {
            featureName = tok;
            idx++;
          } else {
            idx++;
          }
        }

        if (featureName) {
          const evaluated = this.client.evaluateFlag(featureName, identityId, traits, {
            recordExposure: false,
          });
          if (isTestAssertion && !evaluated.enabled) {
            return finish(
              1,
              JSON.stringify(evaluated, null, 2),
              `CI Assertion Failed (--test): Feature "${featureName}" resolved to DISABLED for identity "${identityId}".`
            );
          }
          return finish(0, JSON.stringify(evaluated, null, 2));
        }

        const allFlags = this.client.evaluateAllFlags(identityId, traits, {
          recordExposure: false,
        });
        if (isJsFormat) {
          const jsHydration: Record<
            string,
            { enabled: boolean; value: string | number | boolean; variant: string }
          > = {};
          for (const f of allFlags) {
            jsHydration[f.feature_name] = {
              enabled: f.enabled,
              value: f.value,
              variant: f.variant_key,
            };
          }
          return finish(0, JSON.stringify({ identity: identityId, traits, flags: jsHydration }, null, 2));
        }
        return finish(0, JSON.stringify({ identity: identityId, traits, evaluated_flags: allFlags }, null, 2));
      }

      // 3. flagsmith environment document
      if (sub === 'environment' && tokens[2] === 'document') {
        return finish(0, JSON.stringify(this.client.getEnvironmentDocument(), null, 2));
      }

      // 4. flagsmith api <endpoint> [--method GET|PATCH|POST] [--data <json>]
      if (sub === 'api') {
        const endpoint = tokens[2] || '/environments/';
        let method = 'GET';
        let rawData = '{}';
        for (let i = 3; i < tokens.length; i++) {
          if (tokens[i] === '--method' || tokens[i] === '-X') {
            method = (tokens[i + 1] || 'GET').toUpperCase();
            i++;
          } else if (tokens[i] === '--data' || tokens[i] === '-d') {
            rawData = tokens[i + 1] || '{}';
            i++;
          }
        }

        if (method === 'PATCH' && endpoint.includes('/features/')) {
          const parts = endpoint.split('/features/');
          const featureName = (parts[1] || '').replace(/\//g, '').trim();
          const parsed = JSON.parse(rawData) as { weights?: Record<string, number> };
          if (featureName && parsed.weights) {
            const updated = this.client.updateMultivariateWeights(
              featureName,
              parsed.weights,
              'flagsmith-cli-v2',
              'FLAGSMITH_CLI',
              'Updated multivariate weights via flagsmith api PATCH'
            );
            return finish(
              0,
              JSON.stringify(
                {
                  endpoint,
                  method,
                  status: 200,
                  feature: updated.feature.name,
                  multivariate_allocations: updated.multivariate_feature_state_values.map((v) => ({
                    key: v.key,
                    percentage_allocation: v.default_percentage_allocation,
                  })),
                },
                null,
                2
              )
            );
          }
        }

        return finish(
          0,
          JSON.stringify(
            {
              endpoint,
              method,
              environment_key: this.client.getEnvironmentDocument().api_key,
              experiments: this.client.getExperiments(),
            },
            null,
            2
          )
        );
      }

      // 5. Help output
      return finish(
        0,
        [
          'Flagsmith CLI v2 (Flagr Embedded & Native Bridge)',
          'Usage:',
          '  flagsmith flag list [--json]',
          '  flagsmith flag enable <feature_name>',
          '  flagsmith flag disable <feature_name>',
          '  flagsmith evaluate [feature_name] --identity <id> [--trait key=value] [--js] [--test]',
          '  flagsmith environment document',
          '  flagsmith api <path> [--method GET|PATCH] [--data <json>]',
        ].join('\n')
      );
    } catch (err) {
      return finish(1, '', err instanceof Error ? err.message : String(err));
    }
  }

  private tokenize(input: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes: '"' | "'" | null = null;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (inQuotes) {
        if (ch === inQuotes) {
          inQuotes = null;
        } else {
          current += ch;
        }
      } else if (ch === '"' || ch === "'") {
        inQuotes = ch;
      } else if (/\s/.test(ch)) {
        if (current.length > 0) {
          result.push(current);
          current = '';
        }
      } else {
        current += ch;
      }
    }
    if (current.length > 0) {
      result.push(current);
    }
    return result;
  }
}
