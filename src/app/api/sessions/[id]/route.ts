export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  await context.params;
  return Response.json({ session: null, messages: [], storage: "local" });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = await request.json() as Record<string, unknown>;
  return Response.json({ session: { id, ...body }, storage: "local" });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  await context.params;
  return Response.json({ ok: true, storage: "local" });
}
