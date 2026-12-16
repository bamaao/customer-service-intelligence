function connected(context) {
  if (context?.installation != null && typeof context.installation === 'object') {
    return true;
  }
  if (typeof context?.cloudId === 'string' && context.cloudId !== '') {
    return true;
  }
  if (typeof context?.installContext === 'string' && context.installContext !== '') {
    return true;
  }
  return false;
}

export function authorize(context, action) {
  if (!connected(context)) {
    return { allowed: false, reason: 'jsm_not_connected' };
  }
  if (context.access && context.access[action] !== true) {
    return { allowed: false, reason: 'permission_denied' };
  }
  return { allowed: true };
}

export function auditRecord({ action, decision, at }) {
  const record = {
    action,
    outcome: decision.allowed ? 'allowed' : 'denied',
    at,
  };
  if (decision.reason) {
    record.reason = decision.reason;
  }
  return record;
}
