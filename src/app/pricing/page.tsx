import { getPlans, stripeConfigured } from "@/lib/billing/plans";
import Link from "next/link";
export const dynamic = "force-dynamic";
export default function PricingPage() {
  const plans = getPlans();
  return <main style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>
    <h1 style={{ fontSize: 32, fontWeight: 800 }}>RepoLens pricing</h1>
    {!stripeConfigured() && <p style={{ color: "#facc15" }}>Paid plans are not live yet — billing configuration is pending. Free plan features work today; no charges can be made.</p>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14, marginTop: 20 }}>
      {plans.map((p) => <section key={p.key} style={{ border: "1px solid rgba(128,128,128,.3)", borderRadius: 18, padding: 18 }}>
        <h2 style={{ fontWeight: 700, fontSize: 20 }}>{p.name}{p.perSeat ? " · per seat" : ""}</h2>
        <p style={{ fontSize: 22, fontWeight: 800 }}>{p.displayPrice.monthly ?? "Price not configured"}</p>
        <ul style={{ opacity: 0.85, lineHeight: 1.7 }}>
          <li>{p.limits.repositories} repositories</li><li>{p.limits.members} member(s)</li>
          <li>{p.limits.healthScansPerMonth} health scans / month</li>
          <li>{p.limits.verificationRunsPerMonth} verifications / month</li>
          <li>{p.limits.aiReviewsPerMonth} AI reviews / month</li>
          <li>{p.limits.advancedQualityGates ? "Advanced quality gates" : "Basic quality gate"}</li>
          <li>{p.limits.reportExport ? "Report export" : "No report export"}</li>
        </ul>
        <Link href="/workspaces" style={{ fontWeight: 600 }}>{p.key === "free" ? "Start free" : "Upgrade from your workspace"}</Link>
      </section>)}
    </div>
    <p style={{ opacity: 0.7, marginTop: 16 }}>When a limit is reached, RepoLens explains which limit and preserves your data — nothing is deleted on downgrade. No surprise overage charges.</p>
  </main>;
}
