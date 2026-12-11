import type { z } from 'zod';
import {
  ContextRequestSchema,
  ContextResponseSchema,
  DocumentDetailSchema,
  DocumentsRequestSchema,
  DocumentsResponseSchema,
  jsonSchemaOf,
  LIST_PARAMETERS,
  ProblemSchema,
  PUBLIC_API_VERSION,
  ResponseFormatSchema,
  SourceDetailSchema,
  SourcesRequestSchema,
  SourcesResponseSchema,
  TagsResponseSchema
} from './public-api.ts';

// The OpenAPI 3.1 document of the public API (architecture.md, Section 6.6), generated from the
// Zod schemas of the contract. Every parameter schema is the JSON Schema of one field of a request
// schema; a list parameter is comma-separated (style form, explode false). Served at /openapi.json.

type Json = Record<string, unknown>;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

// The query parameters of a request schema, each with the JSON Schema of its field
function parametersOf(schema: z.ZodObject): Json[] {
  const json = jsonSchemaOf(schema, 'input') as { properties: Record<string, Json>; required?: string[] };
  return Object.entries(json.properties).map(([name, property]) => {
    const { description, ...fieldSchema } = property;
    return {
      name,
      in: 'query',
      required: json.required?.includes(name) ?? false,
      ...(description !== undefined && { description }),
      ...(LIST_PARAMETERS.has(name) && { style: 'form', explode: false }),
      schema: fieldSchema
    };
  });
}

const formatParameter = { name: 'format', in: 'query', required: false, description: ResponseFormatSchema.description, schema: (() => {
  const { description: _d, ...rest } = jsonSchemaOf(ResponseFormatSchema, 'input');
  return rest;
})() };

const problem = (description: string) => ({ description, content: { 'application/problem+json': { schema: ref('Problem') } } });

const limitHeaders = {
  'RateLimit-Policy': { description: 'The limit policies (IETF draft of the RateLimit header fields).', schema: { type: 'string' } },
  RateLimit: { description: 'The remaining quota of each policy.', schema: { type: 'string' } },
  'X-Request-Id': { description: 'The id of this answer.', schema: { type: 'string' } }
};

const common = {
  '400': problem('Invalid parameters.'),
  '429': { ...problem('A limit is reached; retry after the seconds of Retry-After.'), headers: { 'Retry-After': { schema: { type: 'integer' } } } },
  '503': problem('The retrieval service is not ready.')
};

// The end of the first catalogue path, announced on every answer of /api/v1/documents (RFC 9745
// and RFC 8594): deprecated since 19 October 2026, withdrawn after 5 February 2027
export const DOCUMENTS_ALIAS_DEPRECATED_AT = new Date('2026-10-19T00:00:00Z');
export const DOCUMENTS_ALIAS_SUNSET_AT = new Date('2027-02-05T23:59:59Z');

const deprecationHeaders = {
  Deprecation: { description: 'The time this path was deprecated, as an RFC 9651 date (RFC 9745).', schema: { type: 'string' } },
  Sunset: { description: 'The time after which this path is withdrawn (RFC 8594).', schema: { type: 'string' } },
  Link: { description: 'The successor, /api/v1/sources, with the relation successor-version.', schema: { type: 'string' } }
};

function deprecatedOk(schemaName: string, description: string) {
  const answer = ok(schemaName, description);
  return { ...answer, headers: { ...answer.headers, ...deprecationHeaders } };
}

function ok(schemaName: string, description: string) {
  return {
    description,
    headers: limitHeaders,
    content: { 'application/json': { schema: ref(schemaName) }, 'text/markdown': { schema: { type: 'string' } } }
  };
}

export function buildOpenApiDocument(baseUrl: string): Json {
  return {
    openapi: '3.1.1',
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: {
      title: 'Uni Context Agent: public API of the Óbuda University documents',
      version: PUBLIC_API_VERSION,
      description:
        'Read-only retrieval over the public official sources of Óbuda University (regulations, curricula, subject sheets, timetables, the academic calendar, procedures), each a web page, a PDF, a Word or spreadsheet file or a text. It returns context with its sources and an evidence decision, and never generates an answer. No login. Limits are announced in the RateLimit-Policy and RateLimit headers. /api/v1/documents is a deprecated alias of /api/v1/sources in the first shape of the contract.'
    },
    servers: [{ url: baseUrl.replace(/\/$/, '') }],
    paths: {
      '/api/v1/context': {
        get: {
          operationId: 'getContext',
          summary: 'The context and sources for one question',
          parameters: [...parametersOf(ContextRequestSchema), formatParameter],
          responses: { '200': ok('ContextResponse', 'The context, its sources and the evidence decision.'), ...common }
        }
      },
      '/api/v1/sources': {
        get: {
          operationId: 'listSources',
          summary: 'The catalogue of the sources',
          parameters: [...parametersOf(SourcesRequestSchema), formatParameter],
          responses: { '200': ok('SourcesResponse', 'One page of the catalogue.'), ...common }
        }
      },
      '/api/v1/sources/{id}': {
        get: {
          operationId: 'getSource',
          summary: 'One source with its versions',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, formatParameter],
          responses: { '200': ok('SourceDetail', 'The source.'), '404': problem('No served source has this id.'), ...common }
        }
      },
      '/api/v1/documents': {
        get: {
          operationId: 'listDocuments',
          summary: 'Deprecated: the catalogue in the first shape; use /api/v1/sources',
          deprecated: true,
          parameters: [...parametersOf(DocumentsRequestSchema), formatParameter],
          responses: { '200': deprecatedOk('DocumentsResponse', 'One page of the catalogue.'), ...common }
        }
      },
      '/api/v1/documents/{id}': {
        get: {
          operationId: 'getDocument',
          summary: 'Deprecated: one source in the first shape; use /api/v1/sources/{id}',
          deprecated: true,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, formatParameter],
          responses: { '200': deprecatedOk('DocumentDetail', 'The source.'), '404': problem('No served source has this id.'), ...common }
        }
      },
      '/api/v1/tags': {
        get: {
          operationId: 'listTags',
          summary: 'The tag library',
          parameters: [formatParameter],
          responses: { '200': ok('TagsResponse', 'The tags with their source counts.'), ...common }
        }
      }
    },
    components: {
      schemas: {
        ContextResponse: jsonSchemaOf(ContextResponseSchema, 'output'),
        SourcesResponse: jsonSchemaOf(SourcesResponseSchema, 'output'),
        SourceDetail: jsonSchemaOf(SourceDetailSchema, 'output'),
        DocumentsResponse: jsonSchemaOf(DocumentsResponseSchema, 'output'),
        DocumentDetail: jsonSchemaOf(DocumentDetailSchema, 'output'),
        TagsResponse: jsonSchemaOf(TagsResponseSchema, 'output'),
        Problem: jsonSchemaOf(ProblemSchema, 'output')
      }
    }
  };
}
