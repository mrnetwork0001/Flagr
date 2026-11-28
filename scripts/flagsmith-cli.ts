import { FlagsmithEngineClient } from '../src/flagsmith/flagsmithClient.js';
import { FlagsmithCLIRunner } from '../src/flagsmith/cliRunner.js';

const client = new FlagsmithEngineClient();
const runner = new FlagsmithCLIRunner(client);

const args = process.argv.slice(2);
const cmd = args.length > 0 ? `flagsmith ${args.join(' ')}` : 'flagsmith --help';

const result = runner.executeCommand(cmd);
if (result.stdout) {
  process.stdout.write(result.stdout + '\n');
}
if (result.stderr) {
  process.stderr.write(result.stderr + '\n');
}
process.exit(result.exit_code);
