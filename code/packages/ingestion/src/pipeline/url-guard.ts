// The URL rules of the fetcher (architecture.md, Section 5.1) live in the shared package, so that
// the admin routes of the web application apply the same guard when a source is saved
export * from '@rag/shared/url-guard';
