export function hideCodeChanges(body) {
  if (!body?.ticket?.evidence) {
    return body;
  }
  return {
    ...body,
    ticket: {
      ...body.ticket,
      evidence: body.ticket.evidence.filter((item) => !isCodeChange(item)),
    },
  };
}

function isCodeChange(item) {
  const title = String(item?.title || '').toLowerCase();
  const detail = String(item?.detail || '');
  return title === 'code change' || title === '代码变更' || /^PR-\d+\b/.test(detail);
}

export function ticketSections(ticket) {
  return {
    description: Boolean(ticket?.description),
    understanding: Array.isArray(ticket?.understanding) && ticket.understanding.length > 0,
    evidence: Array.isArray(ticket?.evidence) && ticket.evidence.length > 0,
    conclusion: Boolean(ticket?.conclusion),
  };
}
