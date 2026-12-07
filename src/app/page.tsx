import type { Metadata } from "next";
import { UnifaiHome } from "@/components/unifai/Home";

export const metadata: Metadata = {
  title: { absolute: "UNIFAI — discover local businesses" },
  description: "Beauty, food, shopping and services from local businesses in one place.",
  alternates: { canonical: "/" },
  openGraph: { title: "UNIFAI — discover local businesses", siteName: "UNIFAI" },
};
export const revalidate = 60;

export default function Home() { return <UnifaiHome />; }
