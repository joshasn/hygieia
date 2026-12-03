import { redirect } from "next/navigation";
import { formatDateTimeManila } from "@/config/locale";
import { requireWorkspace } from "@/lib/business";
import { AccessEditor, InviteForm, RemoveStaff, RevokeButton, TimeOffRow } from "./Client";

type Member = { user_id: string; full_name: string | null; email: string; role: "owner" | "manager" | "staff"; permissions: string[]; staff_id: string | null; staff_name: string | null; is_active: boolean };
type TimeOff = { id: string; starts_at: string; ends_at: string; reason: string | null; status: string; review_note: string | null; staff: { display_name: string } | null };

export default async function StaffPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws, user, can } = await requireWorkspace(id);
  if (ws.role === "staff") redirect(`/business/${id}`);            // staff have no team-management page (the database would refuse list_team too)
  const isOwner = ws.role === "owner", manage = can("manage_staff");
  const [team, inv, off] = await Promise.all([
    supabase.rpc("list_team", { p_business: id }),
    manage ? supabase.from("business_invitations").select("id, email, role, invitee_name, expires_at").eq("business_id", id).eq("status", "pending").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    supabase.from("staff_time_off_requests").select("id, starts_at, ends_at, reason, status, review_note, staff:staff_members(display_name)").eq("business_id", id).order("starts_at", { ascending: false }).limit(30),
  ]);
  const members = (team.data ?? []) as Member[];
  const invites = (inv.data ?? []) as { id: string; email: string; role: string; invitee_name: string | null; expires_at: string }[];
  const requests = (off.data ?? []) as unknown as TimeOff[];
  const pending = requests.filter((r) => r.status === "pending");
  const approver = can("approve_time_off");
  return (
    <div>
      <p className="eyebrow">Employee Management</p>
      <h1 className="display text-3xl mt-2">Your team</h1>
      <p className="mt-1 text-sm text-stone">Roles and permissions are enforced by the database, not just this page. Removing someone with upcoming bookings always requires a decision for each booking.</p>
      {team.error && <p role="alert" className="mt-4 border border-danger/40 px-4 py-3 text-sm text-danger">You don&apos;t have permission to view the team.</p>}
      {manage && <div className="mt-5"><InviteForm businessId={id} isOwner={isOwner} /></div>}

      <h2 className="mt-8 font-medium">Members ({members.length})</h2>
      <ul className="mt-3 space-y-3">
        {members.map((m) => {
          const self = m.user_id === user.id, name = m.full_name || m.staff_name || m.email;
          const editable = !self && m.role !== "owner" && (isOwner || (m.role === "staff" && manage));
          return (
            <li key={m.user_id} className="border border-line bg-paper p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-medium">{name}{self ? " (you)" : ""}</p><p className="text-sm text-stone">{m.email} · <span className="capitalize">{m.role}</span>{m.staff_id ? " · bookable" : ""}</p></div>
                <span className="text-xs uppercase tracking-wider text-stone">{m.is_active ? "Active" : "Inactive"}</span>
              </div>
              {editable && (
                <div className="mt-3 flex flex-wrap items-start gap-2">
                  <AccessEditor businessId={id} m={{ user_id: m.user_id, name, role: m.role, permissions: m.permissions, staff_id: m.staff_id }} />
                  {m.staff_id && <RemoveStaff businessId={id} staffId={m.staff_id} name={name} isOwner={isOwner} />}
                </div>)}
            </li>);
        })}
      </ul>

      {invites.length > 0 && (<>
        <h2 className="mt-8 font-medium">Pending invitations</h2>
        <ul className="mt-3 divide-y divide-line border border-line bg-paper">
          {invites.map((i) => <li key={i.id} className="flex items-center justify-between gap-3 p-4 text-sm"><span>{i.invitee_name} <span className="capitalize text-stone">({i.role})</span><span className="block text-xs text-stone">{i.email} · expires {formatDateTimeManila(i.expires_at, { timeStyle: undefined })}</span></span><RevokeButton businessId={id} id={i.id} /></li>)}
        </ul></>)}

      <h2 className="mt-8 font-medium">Time off</h2>
      <ul className="mt-3 divide-y divide-line border border-line bg-paper">
        {requests.length === 0 && <li className="p-5 text-sm text-stone">No time-off requests.</li>}
        {requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <span><span className="font-medium">{r.staff?.display_name ?? "Employee"}</span> · {formatDateTimeManila(r.starts_at)} → {formatDateTimeManila(r.ends_at)}
              {r.reason && <span className="block text-xs text-stone">{r.reason}</span>}</span>
            {r.status === "pending" && approver ? <TimeOffRow businessId={id} id={r.id} /> : <span className="text-xs uppercase tracking-wider text-stone">{r.status}</span>}
          </li>))}
      </ul>
      {pending.length > 0 && !approver && <p className="mt-2 text-xs text-stone">You don&apos;t have permission to approve time off.</p>}
    </div>
  );
}
