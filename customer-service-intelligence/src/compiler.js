export const COMPILER_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const INGEST_SYSTEM = [
  '你是知识编译器。只输出 JSON，不要写解释。',
  '格式：{"revisions":[{"documentId":"","synthesis":"","entities":[{"type":"","id":"","title":"","note":""}],"claims":[{"id":"","text":""}]}]}',
  '每条综合、实体说明和主张都必须包含输入里给出的原文定位和证据编号，写成 [来源: 定位]。',
  '没有已确认假设时，不要写已确认。模型整理不是已验证事实。',
].join('\n');

const ROUTE_SYSTEM = [
  '你是检索路由器。只输出 JSON：{"action":"expand"}、{"action":"raw"} 或 {"action":"answer","text":""}。',
  '证据不够且还没有 expanded 时用 expand。需要原文数字或发现冲突且还没有 raw 时用 raw。',
  'answer.text 里每一处引用都必须来自 allowedCitations，格式为 [来源: 定位]。不要把推断写成已确认事实。',
].join('\n');

const AUDIT_SYSTEM = [
  '你是知识巡检器。只输出 JSON：{"findings":[{"kind":"stale|conflict|overlap","pageIds":[""],"note":""}]}。',
  'pageIds 只能使用输入里出现的页面。没有问题就返回 {"findings":[]}。不要修改原文，不要把假设写成已确认。',
].join('\n');

const COMPLETE_SYSTEM = [
  '根据输入整理一段知识综合。必须逐字包含 locator 和每条 evidence.id，并写成 [来源: 编号]。',
  '未确认的假设保持未确认。不要输出 JSON。',
].join('\n');

export function createCompilerClient({ fetch: fetchImpl, env = {} } = {}) {
  const account = String(env.CLOUDFLARE_ACCOUNT_ID ?? '').trim();
  const token = String(env.CLOUDFLARE_API_TOKEN ?? '').trim();
  if (!account || !token || typeof fetchImpl !== 'function') {
    return null;
  }
  const chat = (system, user) => completeChat({ fetch: fetchImpl, account, token, system, user });
  return {
    id: `cloudflare:${COMPILER_MODEL}`,
    complete(input) {
      return chat(COMPLETE_SYSTEM, JSON.stringify(input ?? {}));
    },
    async ingest(input) {
      return parseModelJson(await chat(INGEST_SYSTEM, JSON.stringify(input ?? {})));
    },
    async route(input) {
      return parseModelJson(await chat(ROUTE_SYSTEM, JSON.stringify(input ?? {})));
    },
    async audit(input) {
      return parseModelJson(await chat(AUDIT_SYSTEM, JSON.stringify(input ?? {})));
    },
  };
}

async function completeChat({ fetch: fetchImpl, account, token, system, user }) {
  const response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${COMPILER_MODEL}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      max_tokens: 800,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`cloudflare compiler returned ${response.status}`);
  }
  const payload = await response.json();
  const text = payload?.result?.response ?? payload?.result;
  return typeof text === 'string' ? text : '';
}

export function parseModelJson(text) {
  const stripped = String(text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    const value = JSON.parse(stripped.slice(start, end + 1));
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}
