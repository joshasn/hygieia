import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTimeManila } from "@/config/locale";

const STATUSES = ["submitted", "under_review", "info_required", "approved", "rejected", "suspended", "draft"] as const;
const LABEL: Record<string, string> = { submitted: "Submitted", under_review: "Under review", info_required: "Info required", approved: "Approved", rejected: "Rejected", suspended: "Suspended", draft: "Draft" };

export default async function Applications({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { q = "", status = "" } = await searchParams;
  const { supabase } = await requireAdmin();

  let query = supabase.from("business_applications")
    .select("id, status, business_name, legal_name, applicant_email, business_type, city_municipality, submitted_at, updated_at")
    .order("submitted_at", { ascending: true, nullsFirst: false }).limit(200);
  if (status) query = query.eq("status", status);
  else query = query.neq("status", "draft");
  const term = q.trim().replace(/[%,()]/g, " ");
  if (term) query = query.or(`business_name.ilike.%${term}%,legal_name.ilike.%${term}%,applicant_email.ilike.%${term}%`);
  const { data: rows } = await query;

  const { data: counts } = await supabase.from("business_applications").select("status");
  const tally = new Map<string, number>();
  (counts ?? []).forEach((r) => tally.set(r.status, (tally.get(r.status) ?? 0) + 1));

  return (
    <>
      <h1 className="display text-4xl mb-6">Applications</h1>
      <form className="mb-6 flex flex-wrap gap-3">
        <input name="q" defaultValue={q} placeholder="Search business, applicant or email" className="h-11 min-w-72 flex-1 border border-line bg-paper px-4 outline-none focus:border-ink" />
        <select name="status" defaultValue={status} className="h-11 border border-line bg-paper px-3">
          <option value="">All (excluding drafts)</option>
          {STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]} ({tally.get(s) ?? 0})</option>)}
        </select>
        <button className="h-11 bg-ink px-6 text-ivory">Filter</button>
      </form>
      <div className="overflow-x-auto border border-line bg-paper">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-stone"><tr><th className="p-3">Business</th><th className="p-3">Applicant</th><th className="p-3">Type</th><th className="p-3">City</th><th className="p-3">Status</th><th className="p-3">Submitted</th></tr></thead>
          <tbody>
            {(rows ?? []).length === 0 && <tr><td colSpan={6} className="p-6 text-center text-stone">No applications match.</td></tr>}
            {(rows ?? []).map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-sand/40">
                <td className="p-3"><Link className="underline underline-offset-4" href={`/admin/applications/${r.id}`}>{r.business_name || "Untitled"}</Link></td>
                <td className="p-3">{r.legal_name}<div className="text-xs text-stone">{r.applicant_email}</div></td>
                <td className="p-3 capitalize">{r.business_type?.replace(/_/g, " ") ?? "—"}</td>
                <td className="p-3">{r.city_municipality ?? "—"}</td>
                <td className="p-3">{LABEL[r.status] ?? r.status}</td>
                <td className="p-3">{r.submitted_at ? formatDateTimeManila(r.submitted_at) : "—"}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}
