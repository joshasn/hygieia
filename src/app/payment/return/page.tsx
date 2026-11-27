import type { Metadata } from "next";

export const metadata: Metadata = { title: "Payment", robots: { index: false, follow: false } };

export default async function PaymentReturn({ searchParams }: { searchParams: Promise<{ ref?: string; cancelled?: string }> }) {
  const { ref, cancelled } = await searchParams;
  return (
    <main className="min-h-screen grid place-items-center px-6 text-center">
      <div className="max-w-md">
        <p className="eyebrow mb-3">HYGIEIA</p>
        <h1 className="display text-4xl">{cancelled ? "Payment not completed" : "Thanks — return to the app"}</h1>
        <p className="mt-4 text-stone">
          {cancelled ? "Your time slot is held for a few minutes. Go back to the HYGIEIA app to try again." : "Your booking is confirmed as soon as the payment is verified. Open the HYGIEIA app to see it."}
        </p>
        {ref && <p className="mt-4 text-sm">Booking reference: <strong>{ref}</strong></p>}
      </div>
    </main>
  );
}
