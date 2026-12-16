function installationPresent(installation) {
  return installation != null && typeof installation === 'object';
}

export function authorize(context, action) {
  if (!installationPresent(context?.installation)) {
    return { allowed: false, reason: 'jsm_not_connected' };
  }
  if (context.access?.[action] === true) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'permission_denied' };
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
