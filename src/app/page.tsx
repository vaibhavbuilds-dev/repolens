import { auth } from "@/auth";
import { LandingPage } from "@/components/landing/LandingPage";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await auth();
  return <LandingPage signedIn={Boolean(session?.user?.id)} />;
}
