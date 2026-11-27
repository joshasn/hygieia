import { notFound } from "next/navigation";
import Link from "next/link";
import { decide } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/admin";
import { formatDateTimeManila } from "@/config/locale";

const ACTION: Record<string, string> = { submitted: "Submitted", review_started: "Review started", info_requested: "More information requested", info_provided: "Information provided", approved: "Approved", rejected: "Rejected", suspended: "Business suspended", reinstated: "Business reinstated" };

function Row({ k, v }: { k: string; v?: React.ReactNode }) {
  return <div className="grid grid-cols-[11rem_1fr] gap-4 border-b border-line py-2 text-sm"><dt className="text-stone">{k}</dt><dd className="break-words">{v || "—"}</dd></div>;
}

export default async function ApplicationReview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; done?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, user, isSuper } = await requireAdmin();

  const { data: a } = await supabase.from("business_applications").select("*").eq("id", id).maybeSingle();
  if (!a) notFound();
  const [{ data: docs }, { data: history }, { data: biz }] = await Promise.all([
    supabase.from("business_application_documents").select("id, doc_type, file_name, mime_type, size_bytes, storage_path, created_at").eq("application_id", id).order("created_at"),
    supabase.from("business_application_reviews").select("id, action, reason, created_at, actor_id, from_status, to_status").eq("application_id", id).order("created_at", { ascending: false }),
    a.business_id ? supabase.from("businesses").select("id, status, is_published, suspension_reason").eq("id", a.business_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  // Private documents are only reachable via short-lived signed URLs minted for an authorised admin.
  const signed = await Promise.all((docs ?? []).map(async (d) => {
    const { data } = await supabase.storage.from("application-documents").createSignedUrl(d.storage_path, 300);
    return { ...d, url: data?.signedUrl ?? null };
  }));

  const own = a.applicant_id === user.id;
  const canStart = a.status === "submitted";
  const canDecide = ["submitted", "under_review"].includes(a.status);
  const canReject = ["submitted", "under_review", "info_required"].includes(a.status);
  const btn = "h-10 px-5 text-sm";

  return (
    <>
      <Link href="/admin/applications" className="text-sm underline underline-offset-4">← All applications</Link>
      <h1 className="display text-4xl mt-3">{a.business_name || "Untitled business"}</h1>
      <p className="mt-2 text-stone">Status: <strong className="text-ink">{a.status.replace(/_/g, " ")}</strong>{a.submitted_at && <> · submitted {formatDateTimeManila(a.submitted_at)}</>}</p>
      {sp.error && <p role="alert" className="mt-4 border border-danger/40 px-4 py-3 text-sm text-danger">{sp.error}</p>}
      {sp.done && <p role="status" className="mt-4 border border-sage/40 px-4 py-3 text-sm text-sage">Decision recorded.</p>}
      {own && <p className="mt-4 border border-line bg-sand/60 px-4 py-3 text-sm">This is your own application. You cannot review it.</p>}

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <h2 className="display text-2xl mb-3">Applicant</h2>
          <dl><Row k="Legal name" v={a.legal_name} /><Row k="Email" v={a.applicant_email} /><Row k="Mobile" v={a.applicant_phone} /><Row k="Residence" v={[a.applicant_city, a.applicant_province].filter(Boolean).join(", ")} /><Row k="Role" v={a.applicant_role?.replace(/_/g, " ")} /></dl>
          <h2 className="display text-2xl mb-3 mt-8">Business</h2>
          <dl>
            <Row k="Type" v={a.business_type?.replace(/_/g, " ")} /><Row k="Categories" v={(a.category_slugs ?? []).join(", ")} /><Row k="Description" v={a.description} />
            <Row k="Address" v={[a.street_address, a.barangay, a.city_municipality, a.province, a.region].filter(Boolean).join(", ")} />
            <Row k="Phone" v={a.business_phone} /><Row k="Email" v={a.business_email} /><Row k="Website" v={a.website} />
            <Row k="Social" v={Object.entries(a.social_links ?? {}).map(([k, v]) => `${k}: ${v}`).join(" · ")} />
            <Row k="Team size" v={a.team_size} /><Row k="Services" v={(a.services_offered ?? []).join(", ")} /><Row k="Appointments / month" v={a.monthly_appointments_estimate} />
            <Row k="Terms accepted" v={a.terms_accepted_at ? `${formatDateTimeManila(a.terms_accepted_at)} (${a.terms_version})` : "No"} />
          </dl>
          <h2 className="display text-2xl mb-3 mt-8">Documents</h2>
          {signed.length === 0 ? <p className="text-stone text-sm">No documents uploaded.</p> : (
            <ul className="divide-y divide-line border-y border-line text-sm">
              {signed.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-4 py-3">
                  <span><span className="text-stone">{d.doc_type.replace(/_/g, " ")}</span><br />{d.file_name} <span className="text-xs text-stone">({Math.round(d.size_bytes / 1024)} KB)</span></span>
                  {d.url ? <a href={d.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Open (5 min link)</a> : <span className="text-danger">Unavailable</span>}
                </li>))}
            </ul>)}
        </div>

        <aside className="space-y-8">
          <section className="border border-line bg-paper p-5">
            <h2 className="display text-2xl mb-3">Decision</h2>
            {own ? <p className="text-sm text-stone">Not available for your own application.</p> : (
              <div className="space-y-4">
                {canStart && <form action={decide}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="start_review" /><button className={`${btn} bg-ink text-ivory`}>Start review</button></form>}
                {canDecide && <form action={decide}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="approve" /><button className={`${btn} bg-sage text-ivory`}>Approve and create business</button></form>}
                {(canDecide || canReject) && (
                  <form action={decide} className="space-y-2">
                    <input type="hidden" name="id" value={id} />
                    <label className="eyebrow block">Reason / message (required)</label>
                    <textarea name="reason" required rows={3} className="w-full border border-line p-3 text-sm outline-none focus:border-ink" placeholder="Shown to the applicant." />
                    <div className="flex gap-2">
                      {canDecide && <button name="action" value="request_info" className={`${btn} border border-ink`}>Request information</button>}
                      {canReject && <button name="action" value="reject" className={`${btn} border border-danger text-danger`}>Reject</button>}
                    </div>
                  </form>)}
                {!canStart && !canDecide && !canReject && a.status !== "approved" && a.status !== "suspended" && <p className="text-sm text-stone">No decision is available in this state.</p>}
              </div>)}
          </section>

          {a.business_id && (
            <section className="border border-line bg-paper p-5">
              <h2 className="display text-2xl mb-3">Business account</h2>
              <p className="text-sm text-stone mb-3">Business is <strong className="text-ink">{biz?.status ?? "unknown"}</strong>{biz?.is_published ? " · published" : " · not published"}.</p>
              {!isSuper ? <p className="text-sm text-stone">Only full administrators can suspend or reinstate.</p> : biz?.status === "suspended" ? (
                <form action={decide}><input type="hidden" name="id" value={id} /><input type="hidden" name="business_id" value={a.business_id} /><input type="hidden" name="action" value="reinstate" /><button className={`${btn} bg-ink text-ivory`}>Reinstate business</button></form>
              ) : (
                <form action={decide} className="space-y-2"><input type="hidden" name="id" value={id} /><input type="hidden" name="business_id" value={a.business_id} /><input type="hidden" name="action" value="suspend" />
                  <textarea name="reason" required rows={2} placeholder="Reason for suspension" className="w-full border border-line p-3 text-sm outline-none focus:border-ink" />
                  <button className={`${btn} border border-danger text-danger`}>Suspend business</button></form>)}
            </section>)}

          <section>
            <h2 className="display text-2xl mb-3">History</h2>
            {(history ?? []).length === 0 ? <p className="text-sm text-stone">No events yet.</p> : (
              <ol className="space-y-3 text-sm">
                {(history ?? []).map((h) => (
                  <li key={h.id} className="border-l-2 border-line pl-3"><strong>{ACTION[h.action] ?? h.action}</strong><div className="text-xs text-stone">{formatDateTimeManila(h.created_at)}{h.actor_id ? ` · ${h.actor_id === user.id ? "you" : h.actor_id.slice(0, 8)}` : ""}</div>{h.reason && <div className="mt-1">{h.reason}</div>}</li>))}
              </ol>)}
          </section>
        </aside>
      </div>
    </>
  );
}
