import { useEffect } from "react";
import { FarmerBroadcastsSection } from "../components/farmers/FarmerBroadcastsSection";
import { PageContent, PageHeader } from "../components/layout/Page";
import "./FarmerBroadcastsPage.css";

export function FarmerBroadcastsPage() {
  useEffect(() => { document.title = "Barangay broadcasts | CaneGuard"; }, []);
  return <PageContent className="farmer-broadcasts-page">
    <PageHeader title="Barangay broadcasts" description="Guidance for farmers. Not part of cases, maps or reports." />
    <FarmerBroadcastsSection />
  </PageContent>;
}
