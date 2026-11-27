export const FAQS: { q: string; a: string }[] = [
  { q: "What is HYGIEIA?", a: "HYGIEIA is a mobile app for beauty in the Philippines. Customers discover beauty professionals, explore styles, and book appointments. Beauty businesses manage their appointments, customers, services and team in the same app." },
  { q: "Is HYGIEIA free to download?", a: "Yes. The app is free to download. Businesses can start on a free plan; paid business plans with extra tools are planned, and pricing will be announced before launch." },
  { q: "Where and when can I download it?", a: "HYGIEIA is being prepared for the Apple App Store and Google Play. The download buttons on this page will go live as soon as the app is published." },
  { q: "I run a salon or work independently. Is there a separate business app?", a: "No. There is one HYGIEIA app. Create an account, then create your business workspace inside the app. You can switch between your personal and business views without signing out." },
  { q: "Which payment methods will be supported?", a: "We are designing payments for GCash, Maya, cards and other local methods. Availability will be confirmed at launch." },
  { q: "Are the AI features available now?", a: "The AI inspiration and AI business assistants are part of our roadmap and will roll out in stages. We'll say clearly inside the app what is available." },
  { q: "Can I use HYGIEIA on the website?", a: "This website is for learning about HYGIEIA and downloading the app. Booking and business management happen inside the mobile app." },
];

export function Faq() {
  return (
    <div className="divide-y divide-line border-y border-line">
      {FAQS.map((f) => (
        <details key={f.q} className="group py-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 display text-xl md:text-2xl">
            {f.q}<span aria-hidden className="text-stone transition-transform group-open:rotate-45">+</span>
          </summary>
          <p className="mt-3 max-w-2xl text-stone leading-relaxed">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
