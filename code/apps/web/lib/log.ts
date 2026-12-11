// One small logger for the web application (architecture.md, Sections 9 and 12; audit round 2,
// items 16 and 31): every line is one JSON object with the time, the level, the event name and the
// request id, written to standard output (standard error for errors), which `docker compose logs`
// collects. It never formats free text, so a caller passes fields, and the rule of Section 9 holds
// at the call: no personal data, tool values, question texts or credentials in a field.
//
// The request id is set by the request proxy (proxy.ts) on the request as `x-request-id` and
// returned to the client as `X-Request-Id`, so a route reads it with requestIdOf(request) and the
// answer, the proxy's line and the route's lines carry the same id. A request the proxy did not see
// (the public API, which the proxy skips) gets a fresh id.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

export interface Logger {
  readonly requestId: string | undefined;
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  // A logger whose lines carry these fields as well
  with(fields: LogFields): Logger;
}

export const REQUEST_ID_HEADER = 'x-request-id';

// A request id is a UUID; anything else in the header is replaced, so that a client cannot write
// arbitrary text into the log through it
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function newRequestId(): string {
  return crypto.randomUUID();
}

export function isRequestId(value: string | null | undefined): value is string {
  return typeof value === 'string' && REQUEST_ID.test(value);
}

// The id the proxy set on the request, or a fresh one
export function requestIdOf(request: Request | Headers): string {
  const headers = request instanceof Headers ? request : request.headers;
  const value = headers.get(REQUEST_ID_HEADER);
  return isRequestId(value) ? value.toLowerCase() : newRequestId();
}

export type LogSink = (level: LogLevel, line: string) => void;

const consoleSink: LogSink = (level, line) => {
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

let sink: LogSink = consoleSink;

// Tests capture the lines; production writes to the console
export function setLogSink(next: LogSink | null): void {
  sink = next ?? consoleSink;
}

// An Error becomes its name and message only: a stack or a cause may hold a connection string
function serialisable(value: unknown): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  return value;
}

function write(level: LogLevel, event: string, requestId: string | undefined, base: LogFields, fields: LogFields | undefined, now: () => Date): void {
  const record: LogFields = { at: now().toISOString(), level, event };
  if (requestId) record.requestId = requestId;
  for (const [key, value] of Object.entries({ ...base, ...fields })) {
    if (value !== undefined && key !== 'at' && key !== 'level' && key !== 'event' && key !== 'requestId') record[key] = serialisable(value);
  }
  let line: string;
  try {
    line = JSON.stringify(record);
  } catch {
    line = JSON.stringify({ at: record.at, level, event, ...(requestId && { requestId }), unserialisable: true });
  }
  sink(level, line);
}

export function createLogger(options: { requestId?: string | undefined; fields?: LogFields; now?: () => Date } = {}): Logger {
  const base = options.fields ?? {};
  const now = options.now ?? (() => new Date());
  const requestId = options.requestId;
  return {
    requestId,
    debug: (event, fields) => write('debug', event, requestId, base, fields, now),
    info: (event, fields) => write('info', event, requestId, base, fields, now),
    warn: (event, fields) => write('warn', event, requestId, base, fields, now),
    error: (event, fields) => write('error', event, requestId, base, fields, now),
    with: fields => createLogger({ requestId, fields: { ...base, ...fields }, now })
  };
}

// The logger of a route: its lines carry the request id the proxy set
export function requestLogger(request: Request | Headers, fields: LogFields = {}): Logger {
  return createLogger({ requestId: requestIdOf(request), fields });
}

// Lines that belong to no request (start-up, background work)
export const log: Logger = createLogger();
