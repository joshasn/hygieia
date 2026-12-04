import { requireAdmin } from "@/lib/admin";
import { moderatePost } from "@/app/admin/actions";

const REASON: Record<string, string> = { not_the_business_work: "Not their own work", misleading: "Misleading", inappropriate: "Inappropriate", no_consent: "No consent", copyright: "Copyright", other: "Other" };
const TABS = [["open", "Open"], ["actioned", "Taken down"], ["dismissed", "Dismissed"]] as const;

type Row = { post_id: string; title: string | null; image_url: string; business_name: string; post_status: string; moderation_hold: boolean; report_count: number; reasons: string[]; details: string[]; first_reported_at: string };

/** Reported portfolio posts, grouped by post. Every decision goes through moderate_post, which re-checks admin rights, logs the action and notifies the business. */
export default async function Reports({ searchParams }: { searchParams: Promise<{ status?: string; error?: string; done?: string }> }) {
  const sp = await searchParams;
  const status = TABS.some(([k]) => k === sp.status) ? sp.status! : "open";
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("admin_report_queue", { p_status: status });
  const rows = (data ?? []) as Row[];

  return (
    <>
      <h1 className="display text-4xl mb-6">Reported posts</h1>
      <div className="mb-6 flex gap-4 text-sm">
        {TABS.map(([k, l]) => <a key={k} href={`/admin/reports?status=${k}`} className={k === status ? "underline underline-offset-8" : "text-stone"}>{l}</a>)}
      </div>
      {sp.error && <p className="mb-4 border border-line bg-paper p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.done && <p className="mb-4 border border-line bg-paper p-3 text-sm">Done.</p>}
      {error && <p className="text-sm text-red-700">Couldn&apos;t load the queue.</p>}
      {rows.length === 0 && !error && <p className="text-stone">Nothing here.</p>}
      <div className="grid gap-4">
        {rows.map((r) => (
          <div key={r.post_id} className="flex gap-4 border border-line bg-paper p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={r.image_url} alt="" className="h-40 w-32 shrink-0 bg-sand object-cover" />
            <div className="flex-1 text-sm">
              <div className="text-lg">{r.title ?? "Untitled"}</div>
              <div className="text-stone">{r.business_name} · post is {r.post_status}{r.moderation_hold ? " (held)" : ""}</div>
              <div className="mt-2">{r.report_count} report{r.report_count === 1 ? "" : "s"}: {r.reasons.map((x) => REASON[x] ?? x).join(", ")}</div>
              {r.details.map((d, i) => <p key={i} className="mt-1 text-stone">“{d}”</p>)}
              <form action={moderatePost} className="mt-3 flex flex-wrap items-center gap-2">
                <input type="hidden" name="post" value={r.post_id} />
                <input name="note" placeholder="Note (required for a takedown)" className="h-10 min-w-64 flex-1 border border-line px-3" />
                {status === "open" && !r.moderation_hold && <button name="action" value="take_down" className="h-10 bg-ink px-4 text-ivory">Take down</button>}
                {status === "open" && <button name="action" value="dismiss" className="h-10 border border-ink px-4">Dismiss</button>}
                {r.moderation_hold && <button name="action" value="restore" className="h-10 border border-ink px-4">Restore to draft</button>}
              </form>
            </div>
          </div>))}
      </div>
    </>
  );
}
