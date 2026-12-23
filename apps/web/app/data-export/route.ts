import { requestDataExport } from '../data-export';

// GET /data-export (#40 40f): the signed-in learner's data as a JSON file.
// It reads nothing from the request: the API takes the learner from the
// session token, server-side. Never cached.
const statusOf = { unauthenticated: 401, unavailable: 503, failed: 502 };

export async function GET() {
  const result = await requestDataExport();
  if (!result.ok)
    return Response.json(
      { error: result.error },
      {
        status: statusOf[result.error],
        headers: { 'cache-control': 'private, no-store' },
      },
    );
  return new Response(result.body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': 'attachment; filename="elzero-data-export.json"',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
