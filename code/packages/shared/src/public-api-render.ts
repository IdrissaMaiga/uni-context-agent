import type { ContextResponse, DocumentDetail, DocumentSummary, DocumentsResponse, SourceDetail, SourceSummary, SourcesResponse, TagsResponse } from './public-api.ts';

// The Markdown rendering of the public API's answers (architecture.md, Section 6.6). It reads the
// types of the contract in public-api.ts and nothing else, so a Markdown answer carries the same
// facts as the JSON answer it renders. A model that reads text gets the blocks with their numbers
// and provenance, the evidence decision and the usage note.

const window = (from: string | null, to: string | null) => (from || to ? `${from ?? 'open'} to ${to ?? 'open'}` : 'no validity window');
const line = (label: string, value: string | number | null | undefined) => (value === null || value === undefined || value === '' ? [] : [`- ${label}: ${value}`]);

export function renderContextMarkdown(response: ContextResponse): string {
  const { evidence, configuration } = response;
  const out = [
    `# Context: ${response.query}`,
    '',
    `- Language: ${response.language}`,
    `- Programme: ${response.programme}`,
    `- Valid on: ${response.valid_on}`,
    `- Retrieved at: ${response.retrieved_at}`,
    `- Configuration: ${configuration.chunking}, ${configuration.embedding}, ${configuration.retrieval}, reranking ${configuration.reranking ? `on (${configuration.reranker})` : 'off'}, index generation ${configuration.index_generation}`,
    `- Evidence: ${evidence.sufficient ? 'sufficient' : 'insufficient'} (${evidence.measure} score ${evidence.score ?? 'none'}, threshold ${evidence.threshold})`,
    `- Budget: ${response.budget.used} of ${response.budget.limit} tokens`,
    '',
    `> ${response.usage_note}`,
    ''
  ];
  if (response.context.length === 0) {
    out.push('## Context', '', 'No passage is returned: the sources do not hold enough evidence for this question.', '');
  } else {
    out.push('## Context', '');
    for (const block of response.context) {
      out.push(
        `### [${block.n}] ${block.title}`,
        '',
        ...line('Section', [block.heading_path.join(' > '), block.section].filter(Boolean).join(', ')),
        ...line('Page', block.page),
        `- Source: ${block.source_id} (${block.source_type ?? 'unknown type'}), category ${block.type ?? 'unknown'}, language ${block.language}, version ${block.version ?? 'unknown'}`,
        `- Valid: ${window(block.valid_from, block.valid_to)}`,
        ...line('Tags', block.tags.join(', ')),
        ...line('URL', block.url),
        `- Cite as: ${block.cite_as}`,
        '',
        '```text',
        block.text.replaceAll('```', "'''"),
        '```',
        ''
      );
    }
  }
  out.push(response.context.length === 0 ? '## Closest sources' : '## Sources', '');
  if (response.sources.length === 0) out.push('None.');
  for (const source of response.sources) {
    out.push(`- ${source.title} (${source.source_type ?? 'unknown type'}, version ${source.version ?? 'unknown'}${source.fetched_at ? `, fetched ${source.fetched_at}` : ''})${source.url ? `: ${source.url}` : ''}`);
  }
  return `${out.join('\n')}\n`;
}

function documentLines(document: DocumentSummary): string[] {
  return [
    ...line('Id', document.id),
    `- Type: ${document.type}, language ${document.language}, status ${document.status}`,
    `- Programmes: ${document.programmes.length > 0 ? document.programmes.join('; ') : 'every programme'}`,
    ...line('Tags', document.tags.join(', ')),
    `- Valid: ${window(document.valid_from, document.valid_to)}`,
    ...line('Current version', document.current_version && `${document.current_version.version}, fetched ${document.current_version.fetched_at}`),
    ...line('Other language version', document.language_version_id),
    `- URL: ${document.url}`
  ];
}

export function renderDocumentsMarkdown(response: DocumentsResponse): string {
  const out = ['# Documents', ''];
  if (response.documents.length === 0) out.push('No document matches the filters.', '');
  for (const document of response.documents) out.push(`## ${document.title}`, '', ...documentLines(document), '');
  out.push(response.next_cursor ? `Next page: cursor=${response.next_cursor}` : 'Last page.');
  return `${out.join('\n')}\n`;
}

export function renderDocumentMarkdown(document: DocumentDetail): string {
  const out = [`# ${document.title}`, '', ...documentLines(document), `- Source: ${document.source.name} (${document.source.kind}), ${document.source.url}`, '', '## Versions', ''];
  for (const version of document.versions) {
    out.push(
      `- Version ${version.version}${version.current ? ' (current)' : ''}: fetched ${version.fetched_at}${version.superseded_at ? `, superseded ${version.superseded_at}` : ''}, ${version.mime_type}${version.page_count !== null ? `, ${version.page_count} pages` : ''}`
    );
  }
  return `${out.join('\n')}\n`;
}

function sourceLines(source: SourceSummary): string[] {
  return [
    ...line('Id', source.source_id),
    `- Type: ${source.type}, category ${source.category}, language ${source.language}, status ${source.status}`,
    ...line('Website', source.website && `${source.website.title}, ${source.website.url}`),
    `- Programmes: ${source.programmes.length > 0 ? source.programmes.join('; ') : 'every programme'}`,
    ...line('Tags', source.tags.join(', ')),
    `- Valid: ${window(source.valid_from, source.valid_to)}`,
    ...line('Current version', source.current_version && `${source.current_version.version}, fetched ${source.current_version.fetched_at}`),
    ...line('Other language version', source.language_version_id),
    ...line('URL', source.url)
  ];
}

export function renderSourcesMarkdown(response: SourcesResponse): string {
  const out = ['# Sources', ''];
  if (response.sources.length === 0) out.push('No source matches the filters.', '');
  for (const source of response.sources) out.push(`## ${source.title}`, '', ...sourceLines(source), '');
  out.push(response.next_cursor ? `Next page: cursor=${response.next_cursor}` : 'Last page.');
  return `${out.join('\n')}\n`;
}

export function renderSourceMarkdown(source: SourceDetail): string {
  const out = [`# ${source.title}`, '', ...sourceLines(source), '', '## Versions', ''];
  for (const version of source.versions) {
    out.push(
      `- Version ${version.version}${version.current ? ' (current)' : ''}: fetched ${version.fetched_at}${version.superseded_at ? `, superseded ${version.superseded_at}` : ''}, ${version.mime_type}${version.page_count !== null ? `, ${version.page_count} pages` : ''}`
    );
  }
  return `${out.join('\n')}\n`;
}

export function renderTagsMarkdown(response: TagsResponse): string {
  const out = ['# Tags', ''];
  if (response.tags.length === 0) out.push('The tag library is empty.');
  for (const tag of response.tags) {
    out.push(`- \`${tag.slug}\`: ${tag.label_en} (${tag.label_hu})${tag.group ? `, group ${tag.group}` : ''}, ${tag.documents} sources${tag.description ? `. ${tag.description}` : ''}`);
  }
  return `${out.join('\n')}\n`;
}
