// The date of the question in the university's time zone: the validity filter and the "today" of
// the prompt (architecture.md, Section 7.2). Kept apart from service.ts so that the answer probe of
// the evaluation package reads the same date without loading the web application's wiring.
export function todayInBudapest(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
