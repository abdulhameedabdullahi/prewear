import "server-only";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";

/**
 * Delete customer photos and every try-on result made from them.
 * Used by "delete my photo" and by the retention cron. Returns how many photos were deleted.
 */
export async function deleteShopperPhotos(opts: { shopperIds: string[] }) {
  if (!opts.shopperIds.length) return 0;
  const db = adminClient();

  const { data: photos } = await db
    .from("photos")
    .select("id, storage_path")
    .in("shopper_id", opts.shopperIds)
    .is("deleted_at", null);
  const list = (photos ?? []) as { id: string; storage_path: string }[];
  if (!list.length) return 0;

  const ids = list.map((p) => p.id);
  const { data: results } = await db
    .from("tryons")
    .select("result_path")
    .in("photo_id", ids)
    .not("result_path", "is", null);

  await db.storage.from(BUCKETS.photos).remove(list.map((p) => p.storage_path));
  const resultPaths = ((results ?? []) as { result_path: string }[]).map((r) => r.result_path);
  if (resultPaths.length) await db.storage.from(BUCKETS.results).remove(resultPaths);

  await db.from("tryons").update({ result_path: null } as never).in("photo_id", ids);
  await db.from("photos").update({ deleted_at: new Date().toISOString() } as never).in("id", ids);
  return ids.length;
}
