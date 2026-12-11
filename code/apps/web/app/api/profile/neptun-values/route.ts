import type { NextRequest } from 'next/server';
import { getNeptunValues, postNeptunValues } from '../../../../lib/profile/handlers.ts';
import { profileRouteDependencies } from '../../../../lib/profile/server.ts';

// GET and POST /api/profile/neptun-values: the values the linked Neptun module offers for the
// programme, the specialisation and the semester, and their application once the student confirms
// them (architecture.md, Section 8.5)
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest) {
  return getNeptunValues(request, profileRouteDependencies());
}

export function POST(request: NextRequest) {
  return postNeptunValues(request, profileRouteDependencies());
}
