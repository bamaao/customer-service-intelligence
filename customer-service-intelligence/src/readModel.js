export const SERVICE_KEY = 'csi';

const CONTAINER_UNAVAILABLE = new Set([
  'INVALID_CONTAINER_SERVICE_ERR',
  'API_NOT_READY_ERR',
]);

function containerUnavailable(error) {
  if (CONTAINER_UNAVAILABLE.has(error?.name)) {
    return true;
  }
  return String(error?.message ?? '').includes('__forge_fetch__');
}

export function createReadHandlers({ invokeService, sampleData }) {
  return {
    getServiceWorkspace: () =>
      read('/v1/workspace', invokeService, () => sampleData.getServiceWorkspace()),
    getTicketIntelligence: ({ payload } = {}) =>
      read(
        `/v1/tickets/${encodeURIComponent(payload?.ticketKey || 'JSM-1024')}`,
        invokeService,
        () => sampleData.getTicketIntelligence(payload?.ticketKey),
      ),
    getProblemResolution: ({ payload } = {}) =>
      read(
        `/v1/problems/${encodeURIComponent(payload?.problemId || 'PRB-00128')}`,
        invokeService,
        () => sampleData.getProblemResolution(payload?.problemId),
      ),
    getCustomer360: ({ payload } = {}) =>
      read(
        `/v1/customers/${encodeURIComponent(payload?.customerId || 'acme')}`,
        invokeService,
        () => sampleData.getCustomer360(payload?.customerId),
      ),
    getKnowledgeIntelligence: () =>
      read('/v1/knowledge', invokeService, () => sampleData.getKnowledgeIntelligence()),
  };
}

async function read(path, invokeService, fallback) {
  let response;
  try {
    response = await invokeService(SERVICE_KEY, { method: 'GET', path });
  } catch (error) {
    if (containerUnavailable(error)) {
      return fallback();
    }
    throw error;
  }

  if (!response?.ok) {
    throw new Error(`csi service ${path} returned ${response?.status ?? 'unknown status'}`);
  }
  return response.json();
}
