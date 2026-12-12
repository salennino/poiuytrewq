export async function PATCH(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    return Response.json({ settings: body, storage: "local" });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save settings locally" }, { status: 400 });
  }
}
