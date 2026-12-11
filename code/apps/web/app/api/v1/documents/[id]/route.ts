import { preflight } from '../../../../../lib/public/http.ts';
import { publicApi } from '../../../../../lib/public/server.ts';

// GET /api/v1/documents/{id}: the deprecated alias of /api/v1/sources/{id} in the first shape,
// announcing its end with Deprecation, Sunset and Link (Section 6.6)
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return publicApi().document(request, (await params).id);
}
export const OPTIONS = () => preflight();

// The resource is read-only: any other method is a method-not-allowed problem with Allow
const notAllowed = (request: Request) => publicApi().methodNotAllowed(request, 'GET, HEAD, OPTIONS');
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
