import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const project = 'entretenimento-staging';
const name = 'projects/' + project + '/locations/us-central1/functions/createPlatformCheckoutSession';
const sandbox = 'https://api-sandbox.asaas.com/v3/myAccount/status/';

// Deliberately return fixed codes only. Neither upstream errors nor response bodies are safe to print.
export async function diagnose({ projects, token, get = fetch }) {
  if (projects?.staging !== project || projects.default === project || projects.dev === project) {
    return 'PROJECT_MISMATCH';
  }
  if (!token) return 'NO_GOOGLE_IDENTITY';
  let stage = 'FUNCTION';
  async function read(url, headers) {
    const response = await get(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(12000), headers,
    });
    if (response.status !== 200) {
      if (Number.isInteger(response.status)) stage += '_HTTP_' + response.status;
      throw new Error();
    }
    return response.json();
  }
  try {
    const google = { Authorization: 'Bearer ' + token };
    const fn = await read('https://cloudfunctions.googleapis.com/v2/' + name, google);
    if (fn.name !== name || fn.state !== 'ACTIVE') return 'FUNCTION_NOT_ACTIVE_OR_MISMATCH';
    const config = fn.serviceConfig;
    if (config?.environmentVariables?.ASAAS_ENVIRONMENT !== 'sandbox') return 'NOT_SANDBOX';
    const refs = config.secretEnvironmentVariables?.filter(item => item.key === 'ASAAS_API_KEY');
    const ref = refs?.[0];
    if (refs?.length !== 1 || ref.secret !== 'ASAAS_API_KEY'
        || !/^(latest|[1-9][0-9]*)$/.test(ref.version)) return 'SECRET_REFERENCE_INVALID';
    // Always address staging by its fixed project ID, even if Functions returns a project number.
    if (ref.projectId && ref.projectId !== project && !/^[0-9]+$/.test(ref.projectId)) {
      return 'SECRET_PROJECT_MISMATCH';
    }
    stage = 'SECRET';
    const secret = await read('https://secretmanager.googleapis.com/v1/projects/' + project
      + '/secrets/ASAAS_API_KEY/versions/' + ref.version + ':access', google);
    const resource = /^projects\/([0-9]+|entretenimento-staging)\/secrets\/ASAAS_API_KEY\/versions\/([1-9][0-9]*)$/
      .exec(secret.name);
    if (!resource || (ref.version !== 'latest' && resource[2] !== ref.version)
        || (/^[0-9]+$/.test(ref.projectId) && resource[1] !== ref.projectId)) return 'SECRET_RESOURCE_MISMATCH';
    const key = Buffer.from(secret.payload.data, 'base64').toString('utf8').trim();
    if (!/^\$aact_hmlg_\S+$/.test(key)) return 'NOT_SANDBOX_KEY';
    stage = 'ASAAS';
    const status = await read(sandbox, {
      access_token: key, Accept: 'application/json', 'User-Agent': 'entretenimento-staging-readonly/1.0',
    });
    return typeof status?.general === 'string' && status.general.trim() ? 'OK' : 'ASAAS_UNEXPECTED_RESPONSE';
  } catch {
    return stage + '_FAILED';
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let code = 'INVALID_CONTEXT';
  try {
    const env = process.env;
    if (env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch'
        && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_REPOSITORY === 'entretenimento-sexual/entretenimento') {
      const { projects } = JSON.parse(readFileSync(new URL('../../.firebaserc', import.meta.url), 'utf8'));
      code = await diagnose({ projects, token: env.STAGING_ACCESS_TOKEN });
    }
  } catch { code = 'CONFIG_READ_FAILED'; }
  console.log('Asaas sandbox | staging | ' + code);
  if (code !== 'OK') process.exitCode = 1;
}
