// @vitest-environment jsdom
// jsdom fallback (D1): postMessage origin/source checks behave differently under happy-dom.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError } from "axios";
import { MemoryRouter, Route, Routes } from "react-router";
import { toApiError } from "../../api/ApiError";
import { axiosClient } from "../../api/axiosClient";
import { checkApiHealth } from "../../api/apiHealth";
import { env } from "../../config/env";
import { ReportDocumentBuilder, type ReportDocumentMode } from "./ReportDocumentBuilder";

vi.mock("../../api/apiHealth", () => ({
  checkApiHealth: vi.fn(),
}));

// Authentication is covered by the route guard and approval-component suites.
vi.mock("../../auth/useAuth", () => ({ useAuth: () => ({ user: null }) }));

beforeEach(() => {
  vi.mocked(checkApiHealth).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const noFilterScope = {
  filters: {
    queue: "",
    predicted_label: "",
    barangay: "",
    case_state: "",
    verification_outcome: "",
    field_validation_state: "",
    authority_classified_condition: "",
  },
  removed: [],
};

function renderBuilder(onClose: () => void = vi.fn(), mode: ReportDocumentMode = "custom") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/reports"]}>
      <Routes>
        <Route path="/reports" element={<ReportDocumentBuilder mode={mode} onClose={onClose} scope={noFilterScope} />} />
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ReportDocumentBuilder", () => {
  it("surfaces API connection failures before loading a document preview", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({
      reachability: "unreachable",
      reason: "network",
    });
    renderBuilder();

    expect(await screen.findByRole("alert")).toHaveTextContent(/CaneGuard cannot be reached right now/);
    expect(screen.getByRole("button", { name: "Retry connection" })).toBeInTheDocument();
    expect(screen.queryByTitle("Live report preview")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  });

  it("explains a network failure from the PDF request itself", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({
      reachability: "reachable",
      checks: { database: "ready", storage: "ready" },
    });
    vi.spyOn(axiosClient, "get").mockRejectedValue(toApiError(new AxiosError("Network Error")));
    const user = userEvent.setup();
    renderBuilder();
    const download = screen.getByRole("button", { name: "Download PDF" });

    await waitFor(() => expect(download).toBeEnabled());
    await user.click(download);

    expect(await screen.findByRole("alert")).toHaveTextContent(/CaneGuard cannot be reached right now/);
  });

  it("distinguishes a reachable API with a failed PDF renderer", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({
      reachability: "reachable",
      checks: { database: "ready", storage: "ready" },
    });
    const rendererError = new AxiosError("PDF renderer unavailable");
    rendererError.response = {
      data: new Blob([JSON.stringify({
        message: "The PDF could not be generated.",
        code: "PDF_RENDER_FAILED",
      })], { type: "application/json" }),
      status: 503,
      statusText: "Service Unavailable",
      headers: {},
      config: {} as never,
    };
    const get = vi.spyOn(axiosClient, "get").mockRejectedValue(toApiError(rendererError));
    const user = userEvent.setup();
    renderBuilder();
    const download = screen.getByRole("button", { name: "Download PDF" });

    await waitFor(() => expect(download).toBeEnabled());
    await user.click(download);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/PDF service could not produce a file/i);
    expect(alert).not.toHaveTextContent(/Dompdf/);
    expect(alert).toHaveTextContent(/HTML preview remains available|report preview is available/i);
    expect(get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/reports/documents/report/pdf?"),
      { responseType: "blob" },
    );
  });

  it("offers Print and Download PDF for the custom list, with no Back to home", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({
      reachability: "reachable",
      checks: { database: "ready", storage: "ready" },
    });
    renderBuilder();

    expect(await screen.findByRole("button", { name: "Print" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back to home" })).not.toBeInTheDocument();
  });

  it("keeps the PDF download and live preview off until the period is complete and ordered", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole("button", { name: "Print" });
    await user.selectOptions(screen.getAllByLabelText("Period")[0], "custom");

    // Blank dates: nothing to build.
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
    expect(screen.queryByTitle("Live report preview")).not.toBeInTheDocument();
    expect(screen.getByText("Choose both dates to see the report.")).toBeInTheDocument();

    const from = screen.getAllByLabelText("From")[0];
    const to = screen.getAllByLabelText("To")[0];
    await user.type(from, "2026-11-20");
    await user.type(to, "2026-11-10");
    expect(screen.getByText(/The start date is after the end date/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();

    await user.clear(to);
    await user.type(to, "2026-11-25");
    expect(await screen.findByTitle("Live report preview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled();
  });

  it("shows three common filters up front and the rest under More", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    renderBuilder();

    const more = screen.getByText("More").closest("details") as HTMLElement;
    expect(more).not.toHaveAttribute("open");
    for (const label of ["Barangay", "Possible Condition (AI)", "Case state"]) {
      expect(within(more).queryByLabelText(label)).not.toBeInTheDocument();
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    for (const label of ["Verification", "Field validation", "Staff condition", "Operational queue", "Include planter/farm identifier appendix"]) {
      expect(within(more).getByLabelText(label)).toBeInTheDocument();
    }
  });

  it("no longer offers the legacy downy mildew staff condition", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    renderBuilder();

    const staff = screen.getByLabelText("Staff condition");
    expect(within(staff).queryByRole("option", { name: "Outside current scope" })).not.toBeInTheDocument();
    expect(within(staff).getByRole("option", { name: "Sugarcane Smut" })).toBeInTheDocument();
  });

  it("warns before including the farmer identifier appendix", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    const user = userEvent.setup();
    renderBuilder();

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    await user.click(screen.getByLabelText("Include planter/farm identifier appendix"));
    expect(screen.getByRole("note")).toHaveTextContent(/Planter and farm references are included/);
  });
});

describe("ReportDocumentBuilder weekly RSSI export", () => {
  it("offers the RSSI export as a download-only mode with no farmer appendix option", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({
      reachability: "reachable",
      checks: { database: "ready", storage: "ready" },
    });
    renderBuilder(vi.fn(), "rssi");

    expect(screen.getByRole("region", { name: "Weekly RSSI export" })).toBeInTheDocument();
    expect(screen.getByText(/reviewed and validated RSSI cases/i)).toBeInTheDocument();
    expect(screen.queryByText("Include planter/farm identifier appendix")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download PDF" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Download RSSI CSV" })).toBeEnabled());
  });
});

describe("ReportDocumentBuilder document scope", () => {
  const scope = {
    filters: {
      queue: "needs_review",
      predicted_label: "rust",
      barangay: "Bacoor",
      case_state: "",
      verification_outcome: "",
      field_validation_state: "",
      authority_classified_condition: "",
    },
    removed: ["Field Inspector", "Map location"],
  };

  it("starts the printable report from the current work scope and names what it cannot carry", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    renderBuilderWithScope(scope);

    const summary = await screen.findByLabelText("Printable report scope");
    expect(summary).toHaveTextContent("Queue: Needs Review");
    expect(summary).toHaveTextContent("Barangay: Bacoor");
    expect(summary).toHaveTextContent("Possible Condition: Rust");
    expect(summary).toHaveTextContent("Not carried into this document: Field Inspector, Map location");
    expect(screen.getByLabelText("Operational queue")).toHaveValue("needs_review");
    expect(screen.getByLabelText("Barangay")).toHaveValue("Bacoor");
  });

  it("offers the register's unverified queue instead of a blank control", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    renderBuilderWithScope({
      filters: {
        queue: "unverified_no_active_work",
        predicted_label: "",
        barangay: "",
        case_state: "",
        verification_outcome: "",
        field_validation_state: "",
        authority_classified_condition: "",
      },
      removed: [],
    });

    expect(screen.getByLabelText("Operational queue")).toHaveValue("unverified_no_active_work");
    expect(screen.getByLabelText("Printable report scope")).toHaveTextContent("Queue: Unverified, no active work");
    const iframe = await screen.findByTitle("Live report preview") as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toContain("queue=unverified_no_active_work");
  });

  it("persists only the builder fields it restores", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "unreachable", reason: "network" });
    renderBuilderWithScope({
      filters: {
        queue: "needs_review",
        predicted_label: "",
        barangay: "Bacoor",
        case_state: "",
        verification_outcome: "",
        field_validation_state: "",
        authority_classified_condition: "",
      },
      removed: [],
    });

    await screen.findByLabelText("Printable report scope");
    const stored = JSON.parse(window.sessionStorage.getItem("caneguard-report-builder-filters") ?? "{}");

    expect(stored).toMatchObject({ periodType: expect.any(String), week: expect.any(String) });
    expect(stored).not.toHaveProperty("filters");
    expect(stored).not.toHaveProperty("appendix");
  });

  it("restores the arriving scope instead of leaving an edited filter in place", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    const user = userEvent.setup();
    renderBuilderWithScope(scope);

    await screen.findByLabelText("Printable report scope");
    const queue = screen.getByLabelText("Operational queue");
    await user.selectOptions(queue, "follow_up_due");
    expect(queue).toHaveValue("follow_up_due");
    // The scope summary follows the filters the document is built from.
    expect(screen.getByLabelText("Printable report scope")).toHaveTextContent("Queue: Follow-up Due");

    await user.click(screen.getByRole("button", { name: "Reset to the current work scope" }));
    expect(queue).toHaveValue("needs_review");
  });

  it("keeps the official weekly version on its own path, never the filtered preview", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    renderBuilderWithScope(scope, "official");

    const official = screen.getByRole("region", { name: "Official weekly version" });
    expect(within(official).getByRole("heading", { name: "This week's official report" })).toBeInTheDocument();
    expect(within(official).getByRole("button", { name: "Prepare district version" })).toBeInTheDocument();
    expect(screen.queryByTitle("Live report preview")).not.toBeInTheDocument();
  });
});

describe("ReportDocumentBuilder cross-origin document actions", () => {
  const apiOrigin = new URL(env.apiBaseUrl).origin;

  it("asks the document to print in its own window at the explicit API origin", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    renderBuilderWithScope();

    const iframe = await screen.findByTitle("Live report preview") as HTMLIFrameElement;
    const postMessage = vi.fn();
    Object.defineProperty(iframe, "contentWindow", { configurable: true, value: { postMessage } });

    await userEvent.setup().click(screen.getByRole("button", { name: "Print" }));

    // The parent never calls contentWindow.print() across origins.
    expect(postMessage).toHaveBeenCalledWith({ type: "caneguard-report-print" }, apiOrigin);
  });

  it("ignores download messages from another origin or another window", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    const get = vi.spyOn(axiosClient, "get");
    renderBuilderWithScope();

    const iframe = await screen.findByTitle("Live report preview") as HTMLIFrameElement;
    const frameWindow = iframe.contentWindow;

    dispatchReportDownload("https://attacker.test", frameWindow);
    dispatchReportDownload(apiOrigin, null);
    await Promise.resolve();
    expect(get).not.toHaveBeenCalled();

    dispatchReportDownload(apiOrigin, frameWindow);
    await waitFor(() => expect(get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/reports/documents/report/pdf?"),
      { responseType: "blob" },
    ));
  });

  it("asks to close when the embedded document asks to, and only from its own frame at the API origin", async () => {
    vi.mocked(checkApiHealth).mockResolvedValue({ reachability: "reachable", checks: { database: "ready", storage: "ready" } });
    const onClose = vi.fn();
    renderBuilder(onClose);

    const iframe = await screen.findByTitle("Live report preview") as HTMLIFrameElement;
    const frameWindow = iframe.contentWindow;

    dispatchReportClose("https://attacker.test", frameWindow);
    dispatchReportClose(apiOrigin, null);
    await Promise.resolve();
    expect(onClose).not.toHaveBeenCalled();

    dispatchReportClose(apiOrigin, frameWindow);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function dispatchReportDownload(origin: string, source: unknown) {
  const event = new MessageEvent("message", {
    data: { type: "caneguard-report-download" },
    origin,
  });
  Object.defineProperty(event, "source", { value: source });
  window.dispatchEvent(event);
}

function dispatchReportClose(origin: string, source: unknown) {
  const event = new MessageEvent("message", {
    data: { type: "caneguard-report-close" },
    origin,
  });
  Object.defineProperty(event, "source", { value: source });
  window.dispatchEvent(event);
}

function renderBuilderWithScope(scope: Parameters<typeof ReportDocumentBuilder>[0]["scope"] = noFilterScope, mode: ReportDocumentMode = "custom") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/reports"]}>
        <Routes>
          <Route path="/reports" element={<ReportDocumentBuilder mode={mode} onClose={vi.fn()} scope={scope} />} />
          </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
