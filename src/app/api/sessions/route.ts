export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ settings: null, sessions: [] });
}

export async function POST(request: Request) {
  const body = await request.json() as { id?: string };
  return Response.json({ session: { id: body.id?.trim() || crypto.randomUUID() }, storage: "local" }, { status: 201 });
}

export async function DELETE() {
  return Response.json({ ok: true, storage: "local" });
}
