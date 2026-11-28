import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import { mapReportDetail } from "../../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../../data/api/schemas/report.schema";
import type { ReportDetailRequest } from "../../domain/report.types";
import { reportsRepository } from "../../services/reports.service";
import { reportDetailDto } from "../../test/fixtures";
import { AskReporterModal, DetailRequestWaiting } from "./DetailRequestParts";

vi.mock("../../services/reports.service", () => ({
  reportsRepository: { createDetailRequest: vi.fn(), withdrawDetailRequest: vi.fn() },
}));

const base = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
const report = { ...base, cropAge: undefined, sugarcaneVariety: undefined, reviewVersion: 4 };
const request: ReportDetailRequest = {
  uuid: "r1", fields: ["crop_age", "sugarcane_variety"], message: null, status: "open", answers: {}, ignoredFields: [],
  requestedBy: { uuid: "u", name: "Ana" }, answeredBy: null, requestedAt: "2026-11-28T06:14:00Z", answeredAt: null, closedAt: null,
};

function wrap(node: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{node}</QueryClientProvider>);
}

describe("AskReporterModal", () => {
  const onClose = vi.fn();
  const onSent = vi.fn();
  const onRefresh = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
  });
  const renderModal = () => wrap(<AskReporterModal report={report} open onClose={onClose} onSent={onSent} onRefresh={onRefresh} />);

  it("lists only missing fields, pre-ticked, and sends them with the version", async () => {
    vi.mocked(reportsRepository.createDetailRequest).mockResolvedValue(request);
    const user = userEvent.setup();
    renderModal();

    expect(screen.getByRole("dialog", { name: `Ask ${report.submittedByName} for missing details` })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Crop age" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sugarcane variety" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Cane class" })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Why you need it/), " Age decides it ");
    await user.click(screen.getByRole("button", { name: "Send request" }));

    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(reportsRepository.createDetailRequest).toHaveBeenCalledWith(report.uuid, {
      fields: ["sugarcane_variety", "crop_age"],
      message: "Age decides it",
      expectedVersion: 4,
    });
  });

  it("requires at least one field", async () => {
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole("checkbox", { name: "Crop age" }));
    await user.click(screen.getByRole("checkbox", { name: "Sugarcane variety" }));
    await user.click(screen.getByRole("button", { name: "Send request" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Pick at least one detail.");
    expect(reportsRepository.createDetailRequest).not.toHaveBeenCalled();
  });

  it("caps the note at 500 characters", () => {
    renderModal();
    expect(screen.getByLabelText(/Why you need it/)).toHaveAttribute("maxlength", "500");
  });

  it.each([
    [409, "OPEN_REQUEST_EXISTS", "Details were already requested for this case.", true],
    [409, "CONFLICT", "This case changed. The latest version is loaded.", true],
    [422, "FIELD_ALREADY_PROVIDED", "Some of these details were already provided.", true],
    [422, "CASE_CLOSED", "This case is closed.", true],
    [422, "NO_REPORTER", "This case has no field reporter to ask.", false],
    [423, undefined, "Another reviewer is reviewing this case.", false],
  ])("shows a short message for %s %s", async (status, code, message, refetches) => {
    vi.mocked(reportsRepository.createDetailRequest).mockRejectedValue(new ApiError("x", { status, code }));
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole("button", { name: "Send request" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(onRefresh).toHaveBeenCalledTimes(refetches ? 1 : 0);
    expect(onSent).not.toHaveBeenCalled();
  });
});

describe("DetailRequestWaiting", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the chip, asked fields, 12-hour time and who asked", () => {
    wrap(<DetailRequestWaiting reportId="r" request={request} canWithdraw onRefresh={vi.fn()} />);
    expect(screen.getByText("Waiting for reporter")).toBeInTheDocument();
    expect(screen.getByText(/Crop age, Sugarcane variety · asked .*2:14 PM by Ana/)).toBeInTheDocument();
  });

  it("withdraws the request", async () => {
    vi.mocked(reportsRepository.withdrawDetailRequest).mockResolvedValue({ ...request, status: "withdrawn" });
    wrap(<DetailRequestWaiting reportId="rep" request={request} canWithdraw onRefresh={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    await waitFor(() => expect(reportsRepository.withdrawDetailRequest).toHaveBeenCalledWith("rep", "r1"));
  });

  it("refetches and explains when the reporter answered first", async () => {
    const onRefresh = vi.fn();
    vi.mocked(reportsRepository.withdrawDetailRequest).mockRejectedValue(new ApiError("x", { status: 409, code: "ALREADY_ANSWERED" }));
    wrap(<DetailRequestWaiting reportId="rep" request={request} canWithdraw onRefresh={onRefresh} />);
    await userEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The reporter already answered.");
    expect(onRefresh).toHaveBeenCalled();
  });

  it("hides Withdraw when the page is read-only", () => {
    wrap(<DetailRequestWaiting reportId="r" request={request} canWithdraw={false} onRefresh={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Withdraw request" })).not.toBeInTheDocument();
  });
});
