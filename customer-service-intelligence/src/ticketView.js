export function ticketSections(ticket) {
  return {
    description: Boolean(ticket?.description),
    understanding: Array.isArray(ticket?.understanding) && ticket.understanding.length > 0,
    evidence: Array.isArray(ticket?.evidence) && ticket.evidence.length > 0,
    conclusion: Boolean(ticket?.conclusion),
  };
}
