import { Link, useLocation } from "react-router";
import { routes } from "../../app/routes";

const sectionLabels: Record<string, string> = {
  todo: "To do",
  reports: "Cases",
  monitoring: "Field visits",
  settings: "Settings",
  "farmer-requests": "Farmer requests",
  accounts: "User Management",
  "report-approval": "Report Approval",
  "farmer-broadcasts": "Barangay broadcasts",
};

const sectionPaths: Record<string, string> = {
  todo: routes.todo,
  reports: routes.reports,
  monitoring: routes.monitoring,
  settings: routes.settings,
  "farmer-requests": routes.farmerRequests,
  accounts: routes.accounts,
  "report-approval": routes.reportApproval,
  "farmer-broadcasts": routes.farmerBroadcasts,
};

interface Trail {
  /** The section's name and where it lives, so it can be a link from a deeper page. */
  section: { label: string; to: string };
  /** A single case under Cases: its reference code comes from the case itself. */
  caseId?: string;
}

/** Home has no trail; a section is one crumb, and a case adds its reference code. */
function trailFor(pathname: string): Trail | null {
  const normalizedPath = pathname.replace(/\/+$/, "");
  if (normalizedPath === routes.printableReports) return { section: { label: "Weekly Reports", to: routes.printableReports } };
  const [section, detail] = normalizedPath.split("/").filter(Boolean);
  const label = section ? sectionLabels[section] : undefined;
  if (!label) return null;
  const to = sectionPaths[section];
  return { section: { label, to }, caseId: section === "reports" ? detail : undefined };
}

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const trail = trailFor(pathname);
  if (!trail || trail.caseId) return null;

  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <ol>
        <li>
          <Link to={routes.dashboard}>Home</Link>
        </li>
        <li>
          <span aria-current="page">{trail.section.label}</span>
        </li>
      </ol>
    </nav>
  );
}
