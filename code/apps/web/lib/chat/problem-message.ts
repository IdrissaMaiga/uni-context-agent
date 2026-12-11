// The message the chat page shows for a refused request (architecture.md, Section 3.2): the title
// and detail of the problem detail, or the status when the body is not one

export async function problemMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { title?: string; detail?: string } | null;
  return [body?.title, body?.detail].filter(Boolean).join(': ') || `The request failed (HTTP ${response.status}).`;
}
