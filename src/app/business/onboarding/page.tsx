import type { Metadata } from "next";
import { OnboardingFlow } from "@/components/onboarding/Flow";

export const metadata: Metadata = { title: "Create your business listing", robots: { index: false } };

export default function OnboardingPage() { return <OnboardingFlow />; }
