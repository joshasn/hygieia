/** Shared types for the universal UNIFAI onboarding flow. One schema for every industry; the category registry decides what is shown. */
export type CategoryId = "beauty" | "food" | "shopping" | "services";

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday

/** Union of every optional item field any category can use. The registry says which ones a category exposes. */
export type OfferItem = {
  id: string;
  name: string;
  price: string;            // PHP, as typed; parsed on validation
  priceMode: "fixed" | "quote"; // "quote" = quotation required (services)
  description: string;
  photo: string | null;     // data URL (draft) – see repository.ts
  duration: string;         // minutes (beauty/services)
  prepTime: string;         // minutes (food)
  quantity: string;         // units (shopping)
  available: boolean;       // availability / pickup toggle
  employees: string;        // comma separated names (beauty)
};

export type DayHours = { day: Weekday; open: boolean; opens: string; closes: string };

export type Availability = {
  timeZone: string;
  hours: DayHours[];
  acceptsAppointments: boolean;
  acceptsOrders: boolean;
  pickupAvailable: boolean;
  prepMinutes: string;      // default prep/lead time for orders
  bookingLeadHours: string; // minimum notice for appointments
};

export type BusinessInfo = {
  name: string; address: string; phone: string; email: string; description: string;
  logo: string | null; cover: string | null;
};

export type OnboardingDraft = {
  version: 1;
  step: 1 | 2 | 3 | 4;
  category: CategoryId | null;
  businessType: string;
  info: BusinessInfo;
  items: OfferItem[];
  availability: Availability;
  updatedAt: string | null;
};

export type SubmissionReceipt = { reference: string; submittedAt: string; status: "pending_approval"; mode: "local-prototype" | "supabase" };
export type Errors = Record<string, string>;
