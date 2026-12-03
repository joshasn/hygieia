import { ImageSlot } from "@/components/ui/ImageSlot";

/** CSS device frame. `children` is the screen content. Illustrative UI, not a screenshot. */
export function PhoneMockup({ children, className = "", tilt = 0 }: { children: React.ReactNode; className?: string; tilt?: number }) {
  return (
    <div className={`relative mx-auto w-[15.5rem] sm:w-[17rem] ${className}`} style={{ transform: `rotate(${tilt}deg)` }}>
      <div className="rounded-[2.6rem] bg-ink p-[0.55rem] shadow-[0_40px_80px_-30px_rgba(27,24,22,0.55)] ring-1 ring-black/20">
        <div className="relative aspect-[9/19.2] overflow-hidden rounded-[2.1rem] bg-ivory text-ink">
          <div className="absolute left-1/2 top-2 z-10 h-5 w-20 -translate-x-1/2 rounded-full bg-ink" />
          {children}
        </div>
      </div>
    </div>
  );
}

const sans = "font-sans";
export function HomeScreen() {
  return (
    <div className={`${sans} h-full pt-9`}>
      <p className="display text-center text-[0.8rem] tracking-[0.3em] mb-2">HYGIEIA</p>
      <div className="relative"><ImageSlot alt="" ratio="aspect-[4/4.2]" seed={4} label="" />
        <p className="display absolute bottom-3 left-3 right-3 text-white text-[1.35rem] leading-[1.02]">Beauty, booked beautifully.</p></div>
      <div className="px-3 pt-3"><div className="bg-paper border border-line h-8 px-2 flex items-center text-[0.6rem] text-stone">Search a business or service</div></div>
      <div className="flex gap-2 px-3 pt-3 overflow-hidden">
        {["Nails", "Lashes", "Hair"].map((c, i) => <div key={c} className="w-[4.2rem] shrink-0"><ImageSlot alt="" ratio="aspect-[3/4]" seed={i} label="" /><p className="text-[0.6rem] mt-1">{c}</p></div>)}
      </div>
    </div>
  );
}
export function DiscoverScreen() {
  return (
    <div className={`${sans} h-full pt-9 px-3`}>
      <p className="eyebrow !text-[0.5rem]">Discover</p>
      <p className="display text-[1.25rem] mb-2">Find your artist.</p>
      <div className="flex gap-1 mb-3">{["All", "Nails", "Hair"].map((c, i) => <span key={c} className={`text-[0.55rem] px-2 py-1 border ${i === 0 ? "bg-ink text-ivory border-ink" : "border-line"}`}>{c}</span>)}</div>
      {[2, 3].map((s) => <div key={s} className="mb-3"><ImageSlot alt="" ratio="aspect-[4/3]" seed={s} label="" />
        <div className="flex justify-between mt-1"><p className="display text-[0.8rem]">Studio name</p><p className="text-[0.55rem]">★ 4.8</p></div><p className="text-[0.55rem] text-stone">From ₱450</p></div>)}
    </div>
  );
}
export function ProfileScreen() {
  return (
    <div className={`${sans} h-full pt-0`}>
      <ImageSlot alt="" ratio="aspect-[4/3]" seed={5} label="" />
      <div className="px-3 pt-2"><p className="display text-[1.2rem]">Studio name</p><p className="text-[0.55rem] text-stone mb-2">Makati · ★ 4.9</p>
        {[["Gel manicure", "₱450"], ["Nail art", "₱300"], ["Extensions", "₱1,200"]].map(([n, p]) => <div key={n} className="flex justify-between border-b border-line py-1.5 text-[0.6rem]"><span>{n}</span><span>{p}</span></div>)}
        <div className="mt-3 bg-ink text-ivory text-center text-[0.65rem] py-2">Book appointment</div></div>
    </div>
  );
}
export function BusinessScreen() {
  return (
    <div className={`${sans} h-full pt-9 px-3`}>
      <p className="eyebrow !text-[0.5rem]">Workspace</p>
      <p className="display text-[1.2rem] mb-3">Today</p>
      {[["10:00", "Gel manicure", "Confirmed"], ["12:30", "Lash lift", "Confirmed"], ["15:00", "Consultation", "Requested"]].map(([t, n, s]) => (
        <div key={t} className="flex gap-2 border-b border-line py-2 text-[0.6rem]"><span className="w-9 text-stone">{t}</span><span className="flex-1">{n}</span><span className="text-stone">{s}</span></div>))}
      <div className="grid grid-cols-2 gap-2 mt-4">{["Customers", "Services", "Employees", "Insights"].map((x) => <div key={x} className="border border-line bg-paper text-[0.6rem] py-3 text-center">{x}</div>)}</div>
    </div>
  );
}
