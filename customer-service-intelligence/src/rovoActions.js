export function createRovoActions(handlers) {
  return {
    readTicket: (payload, context) =>
      handlers.getTicketIntelligence({
        context,
        payload: { ticketKey: payload?.ticketKey || payload?.issueKey || '' },
      }),
    readProblem: (payload, context) =>
      handlers.getProblemResolution({
        context,
        payload: { problemId: payload?.problemId || '' },
      }),
    searchWiki: (payload, context) =>
      handlers.searchWiki({
        context,
        payload: { query: payload?.query || '' },
      }),
  };
}
