import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const json = (data: unknown, init?: ResponseInit) => Response.json(data, init);

export async function parseJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Body must be JSON", "BAD_JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? "Invalid input", "INVALID");
  return parsed.data;
}

/** Wrap a route handler so thrown HttpErrors become JSON responses and everything else is logged. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      unstable_rethrow(err); // let Next.js prerender/redirect signals through
      if (err instanceof HttpError) {
        return json({ error: err.message, code: err.code }, { status: err.status });
      }
      console.error("[route error]", err);
      return json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}
