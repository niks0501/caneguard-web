import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/ApiError";
import type { AerialAnalysis, DiseaseReport } from "../../domain/report.types";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import {
  useAddAerialAnalysis,
  useAerialMask,
  useRemoveAerialAnalysis,
  useRestoreAerialAnalysis,
} from "../../hooks/useReports";
import { AerialCheckCard } from "./AerialCheckCard";

vi.mock("../../hooks/useOnlineStatus", () => ({ useOnlineStatus: vi.fn() }));
vi.mock("../../hooks/useReports", () => ({
  useAddAerialAnalysis: vi.fn(),
  useRemoveAerialAnalysis: vi.fn(),
  useRestoreAerialAnalysis: vi.fn(),
  useAerialMask: vi.fn(),
}));

const analysis = (overrides: Partial<AerialAnalysis> = {}): AerialAnalysis => ({
  uuid: "a1",
  imageUrl: "http://api.test/image",
  maskUrl: "http://api.test/mask",
  imageWidth: 400,
  imageHeight: 300,
  enoughCanopy: true,
  normalCanopyPercent: 82,
  abnormalCanopyPercent: 18,
  canopyCoveragePercent: 71,
  modelVersion: "aerial-v3",
  uploadedBy: { uuid: "u1", name: "Rey Reviewer" },
  createdAt: "2026-11-11T04:11:03.000Z",
  ...overrides,
});

const report = (aerialAnalyses: AerialAnalysis[], extra: Partial<DiseaseReport> = {}) =>
  ({
    uuid: "r1",
    affectedFields: [{
      fieldSurveyId: 7,
      areaSqm: 6075,
      affectedAreaSqm: 1580,
      affectedAreaMeasurement: "measured",
      affectedPercent: 26,
      lossRatePercent: null,
    }],
    aerialAnalyses,
    ...extra,
  }) as unknown as DiseaseReport;

type Settle = {
  onSuccess?: (result?: { removalId: string }) => void;
  onError?: (error: unknown) => void;
};
const succeeds = () => vi.fn((_arg: unknown, callbacks?: Settle) => callbacks?.onSuccess?.({ removalId: "rm-1" }));
const pending = () => {
  const callbacks: Settle[] = [];
  const mutate = vi.fn((_arg: unknown, options?: Settle) => {
    if (options) callbacks.push(options);
  });
  return { mutate, callbacks };
};
const fails = (error: unknown = new Error("nope")) =>
  vi.fn((_arg: unknown, options?: Settle) => options?.onError?.(error));

function setup(
  options: {
    online?: boolean;
    mutate?: ReturnType<typeof vi.fn>;
    pending?: boolean;
    restoreMutate?: ReturnType<typeof vi.fn>;
    restoreError?: boolean;
  } = {},
) {
  const add = { mutate: options.mutate ?? vi.fn(), isPending: options.pending ?? false };
  const remove = { mutate: vi.fn(), isPending: false, isError: false };
  const restore = {
    mutate: options.restoreMutate ?? vi.fn(),
    reset: vi.fn(),
    isPending: false,
    isError: options.restoreError ?? false,
  };
  vi.mocked(useOnlineStatus).mockReturnValue(options.online ?? true);
  vi.mocked(useAddAerialAnalysis).mockReturnValue(add as never);
  vi.mocked(useRemoveAerialAnalysis).mockReturnValue(remove as never);
  vi.mocked(useRestoreAerialAnalysis).mockReturnValue(restore as never);
  vi.mocked(useAerialMask).mockReturnValue({ data: undefined, isError: false } as never);
  return { add, remove, restore };
}

describe("AerialCheckCard", () => {
  beforeEach(() => vi.clearAllMocks());

  // Intent: an office user can start a check from the case page with one file choice.
  it("uploads a chosen photo and shows the checking state", async () => {
    const mutate = vi.fn();
    setup({ mutate });
    const { rerender } = render(<AerialCheckCard report={report([])} />);
    const file = new File(["x"], "field.jpg", { type: "image/jpeg" });

    await userEvent.upload(screen.getByLabelText(/add aerial photo/i), file);
    expect(mutate).toHaveBeenCalledWith(file, expect.any(Object));

    setup({ pending: true });
    rerender(<AerialCheckCard report={report([])} />);
    expect(screen.getByRole("status")).toHaveTextContent("Checking the photo…");
  });

  // Intent: a wrong type or oversize file is refused before any upload.
  it("rejects unsupported files without calling the server", () => {
    const mutate = vi.fn();
    setup({ mutate });
    render(<AerialCheckCard report={report([])} />);

    fireEvent.change(screen.getByLabelText(/add aerial photo/i), {
      target: { files: [new File(["x"], "notes.pdf", { type: "application/pdf" })] },
    });

    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Use a JPG, PNG or WebP under 20 MB.");
  });

  it.each([new Error("network lost"), new Error("invalid response"), new ApiError("down", { status: 503 })])(
    "reports an unknown outcome without offering an immediate retry",
    async (error) => {
      const mutate = vi.fn((_file: File, callbacks: { onError: (e: unknown) => void }) => callbacks.onError(error));
      setup({ mutate });
      render(<AerialCheckCard report={report([])} />);

      await userEvent.upload(screen.getByLabelText(/add aerial photo/i), new File(["x"], "field.png", { type: "image/png" }));
      expect(screen.getByRole("alert")).toHaveTextContent("We could not confirm the photo was added. Refresh the case and check before adding it again.");
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    },
  );

  it("offers a retry when the server rejects a concurrent check", async () => {
    const mutate = vi.fn((_file: File, callbacks: { onError: (e: unknown) => void }) =>
      callbacks.onError(new ApiError("busy", { status: 429 })),
    );
    setup({ mutate });
    render(<AerialCheckCard report={report([])} />);
    await userEvent.upload(screen.getByLabelText(/add aerial photo/i), new File(["x"], "field.png", { type: "image/png" }));
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  // Intent: no upload is possible while offline.
  it("disables the file input offline", () => {
    setup({ online: false });
    render(<AerialCheckCard report={report([])} />);

    expect(screen.getByLabelText(/add aerial photo/i)).toBeDisabled();
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
  });

  // Intent: shares read as percent of detected canopy and whole-photo coverage sits above the split bar.
  it("shows whole-photo coverage above detected-canopy shares, metadata, and unavailable vantage notice", () => {
    setup();
    render(<AerialCheckCard report={report([analysis()])} />);

    const coverage = screen.getByText(/Estimated canopy · % of whole photo:/i).closest("p")!;
    const bar = screen.getByRole("img", {
      name: "Within detected canopy: Normal-looking 82%, Abnormal-looking 18%",
    });
    expect(coverage).toHaveTextContent("71%");
    expect(coverage.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const headline = screen.getByText("18%").closest("p")!;
    expect(headline).toHaveTextContent(/18%\s+abnormal-looking within detected canopy/i);
    expect(screen.getByText("Normal-looking 82%")).toBeInTheDocument();
    expect(screen.getByText("Abnormal-looking 18%")).toBeInTheDocument();
    expect(screen.getByText("AI model: aerial-v3")).toBeInTheDocument();
    expect(screen.getByText("400 × 300 px")).toBeInTheDocument();
    expect(screen.getByText(/^Uploaded\b/)).toBeInTheDocument();
    expect(screen.queryByText(/Captured/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Capture height and viewing angle unavailable.")).toHaveLength(1);
    expect(screen.getAllByText("From AI model")).toHaveLength(2);
  });

  // Intent: below the coverage floor or with null shares, coverage stays visible and no zero shares appear, even if coverage rounds to 10%.
  it.each([
    { enoughCanopy: false, normalCanopyPercent: null, abnormalCanopyPercent: null, canopyCoveragePercent: 4, expectedCoverage: "4%" },
    { enoughCanopy: false, normalCanopyPercent: null, abnormalCanopyPercent: null, canopyCoveragePercent: 9.6, expectedCoverage: "10%" },
    { enoughCanopy: true, normalCanopyPercent: null, abnormalCanopyPercent: null, canopyCoveragePercent: 12, expectedCoverage: "12%" },
  ])("shows coverage only and never substitutes zero shares when server withholds split (%#)", (overrides) => {
    setup();
    render(<AerialCheckCard report={report([analysis(overrides)])} />);

    expect(screen.getByText(/Estimated canopy · % of whole photo:/i).closest("p")).toHaveTextContent(
      overrides.expectedCoverage,
    );
    expect(
      screen.getByText("Not enough detected canopy to split normal-looking and abnormal-looking shares"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Within detected canopy/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Normal-looking/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\b0%\b/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seen in this photo" }).parentElement).toHaveTextContent(
      `Not enough detected canopy · ${overrides.expectedCoverage} estimated canopy of whole photo`,
    );
  });

  // Intent: ground GPS figures and photo shares sit in separate, labelled columns, never merged.
  it("keeps ground and photo figures apart", () => {
    setup();
    render(<AerialCheckCard report={report([analysis()])} />);

    expect(screen.getByRole("heading", { name: "Measured on the ground" }).parentElement).toHaveTextContent(
      "Boundary 7: 0.61 ha · 0.16 ha affected · 26% affected",
    );
    expect(screen.getByRole("heading", { name: "Seen in this photo" }).parentElement).toHaveTextContent(
      "18% abnormal-looking within detected canopy · 71% estimated canopy of whole photo",
    );
    expect(screen.getByText("Phone GPS · office")).toBeInTheDocument();
    expect(screen.getByText("AI aerial estimate · experimental")).toBeInTheDocument();
  });

  it("distinguishes unmeasured ground boundaries, confirmed zero, and 40 m² patches", () => {
    setup();
    render(
      <AerialCheckCard
        report={report([analysis()], {
          affectedFields: [
            { fieldSurveyId: 11, areaSqm: 12_000, affectedAreaSqm: 0, affectedAreaMeasurement: "not_measured", affectedPercent: null, lossRatePercent: null } as never,
            { fieldSurveyId: 12, areaSqm: 12_000, affectedAreaSqm: 0, affectedAreaMeasurement: "measured", affectedPercent: 0, lossRatePercent: null } as never,
            { fieldSurveyId: 13, areaSqm: 12_000, affectedAreaSqm: 40, affectedAreaMeasurement: "measured", affectedPercent: 0.3, lossRatePercent: null } as never,
          ],
        })}
      />,
    );

    const ground = screen.getByRole("heading", { name: "Measured on the ground" }).parentElement!;
    expect(ground).toHaveTextContent("Boundary 11: 1.2 ha · Not measured");
    expect(ground).toHaveTextContent("Boundary 12: 1.2 ha · 0 ha affected · 0% affected");
    expect(ground).toHaveTextContent("Boundary 13: 1.2 ha · 0.004 ha affected · 0.3% affected");
  });

  // Intent: removal is confirmed in-app first; earlier checks collapse under one summary.
  it("confirms removal in an in-app dialog and collapses earlier checks", async () => {
    const { remove } = setup();
    const nativeConfirm = vi.spyOn(window, "confirm");
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);

    expect(screen.getByText("Earlier aerial checks (1)")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    expect(remove.mutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    expect(remove.mutate).toHaveBeenCalledWith("a1", expect.any(Object));
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  // Intent: declining the in-app confirm leaves the check in place.
  it("keeps the check when removal is declined", async () => {
    const { remove } = setup();
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(remove.mutate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // Intent: removing the latest check offers an in-app Undo that restores it on the server.
  it("offers Undo after the latest check is removed and restores it", async () => {
    const restoreMutate = succeeds();
    const { remove } = setup({ restoreMutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);

    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    expect(screen.getByRole("dialog")).toHaveTextContent("You can undo the removal right after.");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/add the photo again/i);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    expect(screen.getByRole("status")).toHaveTextContent("Check removed.");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restoreMutate).toHaveBeenCalledWith(
      { analysisUuid: "a1", removalId: "rm-1" },
      expect.any(Object),
    );
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  // Intent: removing an earlier check through the same confirmation offers Undo for that check.
  it("offers Undo for an earlier check and restores that check", async () => {
    const restoreMutate = succeeds();
    const { remove } = setup({ restoreMutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);

    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    expect(remove.mutate).toHaveBeenCalledWith("a0", expect.any(Object));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restoreMutate).toHaveBeenCalledWith(
      { analysisUuid: "a0", removalId: "rm-1" },
      expect.any(Object),
    );
  });

  // Intent: Undo only appears once the removal succeeded on the server.
  it("does not offer Undo when the removal has not succeeded", async () => {
    setup();
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  // Intent: a refused file is not an added photo, so the pending Undo stays available.
  it("keeps Undo when the chosen file is refused", async () => {
    const mutate = vi.fn();
    const { remove } = setup({ mutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();

    const oversized = new File(["x"], "huge.jpg", { type: "image/jpeg" });
    Object.defineProperty(oversized, "size", { value: 20 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText(/another aerial photo/i), { target: { files: [oversized] } });

    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Use a JPG, PNG or WebP under 20 MB.");
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  // Intent: a failed later removal never replaces the earlier Undo target.
  it("keeps the previous Undo target when another removal fails", async () => {
    const restoreMutate = succeeds();
    const { remove } = setup({ restoreMutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    remove.mutate = vi.fn();
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(restoreMutate).toHaveBeenCalledWith(
      { analysisUuid: "a1", removalId: "rm-1" },
      expect.any(Object),
    );
  });

  // Intent: an undo that finishes late must not clear the newer removal's Undo.
  it("keeps the newer undo target when an earlier undo finishes late", async () => {
    const restore = pending();
    const { remove } = setup({ restoreMutate: restore.mutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    const removals = pending();
    remove.mutate = removals.mutate;
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    act(() => removals.callbacks[0]?.onSuccess?.({ removalId: "rm-b" }));
    act(() => restore.callbacks[0]?.onSuccess?.());

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restore.mutate).toHaveBeenLastCalledWith(
      { analysisUuid: "a0", removalId: "rm-b" },
      expect.any(Object),
    );
  });

  // Intent: a photo that finishes uploading late must not clear a removal made meanwhile.
  it("keeps the undo target for a check removed while an upload is pending", async () => {
    const uploads = pending();
    const { remove, restore } = setup({ mutate: uploads.mutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    await userEvent.upload(
      screen.getByLabelText(/another aerial photo/i),
      new File(["x"], "field.jpg", { type: "image/jpeg" }),
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    act(() => uploads.callbacks[0]?.onSuccess?.());

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restore.mutate).toHaveBeenLastCalledWith(
      { analysisUuid: "a0", removalId: "rm-1" },
      expect.any(Object),
    );
  });

  // Intent: a re-removed check is a new removal, so an older upload must not clear its Undo.
  it("keeps the newer undo target when an upload finishes after the check is removed again", async () => {
    const uploads = pending();
    const restore = pending();
    const { remove } = setup({ mutate: uploads.mutate, restoreMutate: restore.mutate });
    remove.mutate = vi.fn((_arg: unknown, options?: Settle) =>
      options?.onSuccess?.({ removalId: `rm-${remove.mutate.mock.calls.length}` }),
    );
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    await userEvent.upload(
      screen.getByLabelText(/another aerial photo/i),
      new File(["x"], "field.jpg", { type: "image/jpeg" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    act(() => restore.callbacks[0]?.onSuccess?.());
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    act(() => uploads.callbacks[0]?.onSuccess?.());

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restore.mutate).toHaveBeenLastCalledWith(
      { analysisUuid: "a1", removalId: "rm-2" },
      expect.any(Object),
    );
  });

  // Intent: a failed undo reports only against the removal it belongs to.
  it("shows the undo error only for the target that failed", async () => {
    const { remove, restore } = setup({ restoreMutate: fails(), restoreError: true });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Could not undo. Try again.");

    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restore.mutate).toHaveBeenLastCalledWith(
      { analysisUuid: "a0", removalId: "rm-1" },
      expect.any(Object),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Could not undo. Try again.");
  });

  // Intent: a stale Undo is dropped and the reviewer is told the check changed.
  it("drops Undo and says the check changed when the server rejects a stale undo", async () => {
    const restoreMutate = fails(new ApiError("The check was changed by someone else.", { status: 409 }));
    const { remove, restore } = setup({ restoreMutate, restoreError: true });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/changed by someone else/i);
    expect(restore.mutate).toHaveBeenCalledWith(
      { analysisUuid: "a1", removalId: "rm-1" },
      expect.any(Object),
    );
  });

  // Intent: a late stale response must not attach its message to a newer removal.
  it("keeps the newer removal's Undo and message when an older undo reports stale", async () => {
    const restore = pending();
    const { remove } = setup({ restoreMutate: restore.mutate });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    act(() =>
      restore.callbacks[0]?.onError?.(new ApiError("The check was changed by someone else.", { status: 409 })),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(restore.mutate).toHaveBeenLastCalledWith(
      { analysisUuid: "a0", removalId: "rm-1" },
      expect.any(Object),
    );
  });

  // Intent: a notice on the same removal must not stop an added photo from clearing Undo.
  it.each([
    ["failed", () => fails()],
    ["stale", () => fails(new ApiError("The check was changed by someone else.", { status: 409 }))],
  ])("clears Undo after an added photo despite a %s undo notice", async (_kind, makeRestore) => {
    const uploads = pending();
    const restoreMutate = makeRestore();
    const { remove } = setup({ mutate: uploads.mutate, restoreMutate, restoreError: true });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    await userEvent.upload(
      screen.getByLabelText(/another aerial photo/i),
      new File(["x"], "field.jpg", { type: "image/jpeg" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();

    act(() => uploads.callbacks[0]?.onSuccess?.());

    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Intent: a removal started before an upload is cleared when that photo is added, even if the removal finishes later.
  it("clears Undo when a removal started before the upload finishes after it", async () => {
    const removals = pending();
    const uploads = pending();
    const { remove } = setup({ mutate: uploads.mutate });
    remove.mutate = removals.mutate;
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    await userEvent.upload(
      screen.getByLabelText(/another aerial photo/i),
      new File(["x"], "field.jpg", { type: "image/jpeg" }),
    );
    act(() => removals.callbacks[0]?.onSuccess?.({ removalId: "rm-1" }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();

    act(() => uploads.callbacks[0]?.onSuccess?.());

    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  // Intent: a removal whose callback finishes after a later-started upload is expired by that photo.
  it("shows no Undo when the upload succeeds before the earlier removal finishes", async () => {
    const removals = pending();
    const uploads = pending();
    const { remove } = setup({ mutate: uploads.mutate });
    remove.mutate = removals.mutate;
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));

    await userEvent.upload(
      screen.getByLabelText(/another aerial photo/i),
      new File(["x"], "field.jpg", { type: "image/jpeg" }),
    );
    act(() => uploads.callbacks[0]?.onSuccess?.());
    act(() => removals.callbacks[0]?.onSuccess?.({ removalId: "rm-1" }));

    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  // Intent: a failed undo says so and keeps Undo available to try again.
  it("keeps Undo available when restoring fails", async () => {
    const restoreMutate = fails();
    const { remove } = setup({ restoreMutate, restoreError: true });
    remove.mutate = succeeds();
    render(<AerialCheckCard report={report([analysis()])} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove check" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Could not undo. Try again.");
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  // Intent: the aerial check opens on abnormal-looking highlights, disables the compare slider in Photo only mode, and explains unhighlighted pixels.
  it("defaults to Abnormal-looking, disables reveal in Photo only, and clarifies unhighlighted pixels per mode", async () => {
    setup();
    render(<AerialCheckCard report={report([analysis()])} />);
    expect(screen.getByRole("radio", { name: "Abnormal-looking" })).toBeChecked();
    expect(screen.getByRole("slider", { name: "Highlight reveal" })).toBeEnabled();
    expect(
      screen.getByText("Unhighlighted areas include both normal-looking canopy and background."),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Photo only" }));
    expect(screen.getByRole("radio", { name: "Photo only" })).toBeChecked();
    expect(screen.getByRole("slider", { name: "Highlight reveal" })).toBeDisabled();

    await userEvent.click(screen.getByRole("radio", { name: "Both canopy classes" }));
    expect(screen.getByRole("radio", { name: "Both canopy classes" })).toBeChecked();
    expect(screen.getByRole("slider", { name: "Highlight reveal" })).toBeEnabled();
    expect(
      screen.getByText("Unhighlighted background means only that the model did not mark canopy."),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Abnormal-looking" }));
    expect(screen.getByRole("radio", { name: "Abnormal-looking" })).toBeChecked();
    expect(screen.getByRole("slider", { name: "Highlight reveal" })).toBeEnabled();
  });

  // Intent: dropping a valid image onto the dashed dropzone uploads it directly (D-05).
  it("accepts drag-and-drop photo uploads on the dropzone", () => {
    const mutate = vi.fn();
    setup({ mutate });
    render(<AerialCheckCard report={report([])} />);
    const file = new File(["x"], "drone-north.jpg", { type: "image/jpeg" });
    const dropzone = screen.getByText("Add aerial photo").closest("label")!;

    fireEvent.dragOver(dropzone);
    expect(dropzone).toHaveClass("is-dragging");
    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });

    expect(dropzone).not.toHaveClass("is-dragging");
    expect(mutate).toHaveBeenCalledWith(file, expect.any(Object));
  });

  // Intent: reviewers can click any earlier aerial check to inspect its photo and shares without deleting newer checks (D-06), resetting zoom to Fit.
  it("lets reviewers switch to an earlier aerial check, resets zoom, and returns to latest", async () => {
    setup();
    const older = analysis({
      uuid: "a0",
      imageUrl: "http://api.test/older-image",
      abnormalCanopyPercent: 34,
      normalCanopyPercent: 66,
      canopyCoveragePercent: 64,
      uploadedBy: { uuid: "u2", name: "Maria Santos" },
    });
    render(<AerialCheckCard report={report([analysis(), older])} />);

    expect(screen.getByText("18%")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("Zoom: 2× relative to Fit")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /34% abnormal-looking within canopy/i }));
    expect(screen.getByText("34%")).toBeInTheDocument();
    expect(screen.getByAltText("Aerial photo")).toHaveAttribute("src", "http://api.test/older-image");
    expect(screen.getByText("Maria Santos")).toBeInTheDocument();
    expect(screen.getByText("Viewing an earlier check.")).toBeInTheDocument();
    expect(screen.getByText("Zoom: Fit (whole photo)")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Back to latest" }));
    expect(screen.getByText("18%")).toBeInTheDocument();
  });

  // Intent: a case claimed by another reviewer keeps aerial checks readable and zoomable while blocking uploads and removals (D-02).
  it("enforces read-only mode when locked by another reviewer's claim while keeping inspection controls usable", async () => {
    setup();
    render(<AerialCheckCard report={report([analysis(), analysis({ uuid: "a0" })])} locked />);

    expect(screen.getByText(/Read-only while another reviewer holds this case/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/add another aerial photo/i)).not.toBeInTheDocument();
    for (const btn of screen.getAllByRole("button", { name: "Remove" })) {
      expect(btn).toBeDisabled();
    }
    expect(screen.getByRole("radio", { name: "Abnormal-looking" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("Zoom: 2× relative to Fit")).toBeInTheDocument();
  });

  // Intent: busy-lock 429 and rate-limit 429 report distinct, accurate recovery messages (D-03).
  it("distinguishes server busy-lock 429 from upload rate-limit 429", async () => {
    const busyMutate = vi.fn((_file: File, callbacks: { onError: (e: unknown) => void }) =>
      callbacks.onError(new ApiError("busy", { status: 429, code: "AERIAL_BUSY" })),
    );
    setup({ mutate: busyMutate });
    const { unmount } = render(<AerialCheckCard report={report([])} />);
    await userEvent.upload(screen.getByLabelText(/add aerial photo/i), new File(["x"], "a.jpg", { type: "image/jpeg" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Wait a few seconds and retry/i);
    unmount();

    const rateMutate = vi.fn((_file: File, callbacks: { onError: (e: unknown) => void }) =>
      callbacks.onError(new ApiError("Too Many Attempts", { status: 429 })),
    );
    setup({ mutate: rateMutate });
    render(<AerialCheckCard report={report([])} />);
    await userEvent.upload(screen.getByLabelText(/add aerial photo/i), new File(["x"], "b.jpg", { type: "image/jpeg" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Upload limit reached/i);
  });

  // Intent: failed aerial photo loads disable zoom controls and keep Retry photo accessible (D-07).
  it("offers photo retry and disables zoom when the aerial image fails to load", async () => {
    setup();
    render(<AerialCheckCard report={report([analysis()])} />);

    fireEvent.error(screen.getByAltText("Aerial photo"));
    expect(screen.getByRole("alert")).toHaveTextContent("Aerial photo could not be loaded.");
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Retry photo" }));
    expect(screen.getByAltText("Aerial photo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeEnabled();
  });

  // Intent: display zoom (Fit, 2x, 4x) and bounded pan keep whole-photo percentages fixed, retain position across highlight modes, and apply one transform to photo and mask.
  it("steps Fit, 2x, and 4x with bounded pan, keeps percentages fixed, and retains viewport across highlight modes", async () => {
    const user = userEvent.setup({ delay: null });
    setup();
    vi.mocked(useAerialMask).mockReturnValue({
      data: new Blob(["mask"], { type: "image/png" }),
      isError: false,
      isPending: false,
    } as never);
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const decodeSpy = vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() });
    Object.defineProperty(globalThis, "createImageBitmap", { value: decodeSpy, configurable: true });
    try {
      const { container } = render(<AerialCheckCard report={report([analysis()])} />);

      const zoomOut = screen.getByRole("button", { name: "Zoom out" });
      const zoomIn = screen.getByRole("button", { name: "Zoom in" });
      const fitBtn = screen.getByRole("button", { name: "Fit" });

      expect(zoomOut).toBeDisabled();
      expect(fitBtn).toBeDisabled();
      expect(zoomIn).toBeEnabled();
      expect(screen.getByText("Zoom: Fit (whole photo)")).toBeInTheDocument();
      expect(screen.queryByRole("group", { name: "Pan enlarged photo" })).not.toBeInTheDocument();

      // Zoom to 2x
      await user.click(zoomIn);
      expect(screen.getByText("Zoom: 2× relative to Fit")).toBeInTheDocument();
      expect(zoomOut).toBeEnabled();
      expect(fitBtn).toBeEnabled();
      expect(zoomIn).toBeEnabled();

      const panLeft = screen.getByRole("button", { name: "Pan left" });
      const panRight = screen.getByRole("button", { name: "Pan right" });
      const panUp = screen.getByRole("button", { name: "Pan up" });
      const panDown = screen.getByRole("button", { name: "Pan down" });

      // Pan to left edge limit (2 steps of 25% = 50% at 2x)
      await user.click(panLeft);
      await user.click(panLeft);
      expect(panLeft).toBeDisabled();
      expect(panRight).toBeEnabled();
      await user.click(panUp);

      const viewports = container.querySelectorAll<HTMLElement>(".aerial-check__viewport");
      expect(viewports).toHaveLength(2);
      expect(viewports[0].style.transform).toBe("translate3d(50%, 25%, 0) scale(2)");
      expect(viewports[1].style.transform).toBe(viewports[0].style.transform);

      // Switch highlight modes and adjust reveal: transform stays preserved and percentages remain unchanged
      await user.click(screen.getByRole("radio", { name: "Both canopy classes" }));
      fireEvent.change(screen.getByRole("slider", { name: "Highlight reveal" }), { target: { value: "40" } });
      expect(container.querySelector<HTMLElement>(".aerial-check__reveal")?.style.clipPath).toBe("inset(0 60% 0 0)");
      expect(container.querySelector<HTMLElement>(".aerial-check__viewport")?.style.transform).toBe(
        "translate3d(50%, 25%, 0) scale(2)",
      );
      expect(screen.getByText(/Estimated canopy · % of whole photo:/i).closest("p")).toHaveTextContent("71%");
      expect(screen.getByText("Normal-looking 82%")).toBeInTheDocument();
      expect(screen.getByText("Abnormal-looking 18%")).toBeInTheDocument();

      // Zoom to 4x and verify upper limit disables Zoom in
      await user.click(zoomIn);
      expect(screen.getByText("Zoom: 4× relative to Fit")).toBeInTheDocument();
      expect(zoomIn).toBeDisabled();
      expect(panDown).toBeEnabled();

      // Fit resets zoom and recenters
      await user.click(fitBtn);
      expect(screen.getByText("Zoom: Fit (whole photo)")).toBeInTheDocument();
      expect(fitBtn).toBeDisabled();
      expect(zoomOut).toBeDisabled();
      expect(screen.queryByRole("group", { name: "Pan enlarged photo" })).not.toBeInTheDocument();
      expect(container.querySelector<HTMLElement>(".aerial-check__viewport")?.style.transform).toBe("");
      expect(decodeSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "createImageBitmap", {
        value: originalCreateImageBitmap,
        configurable: true,
      });
    }
  });

  // Intent: when zoomed, dragging the frame pans while dragging the split handle adjusts reveal; at Fit dragging the frame adjusts reveal.
  it("routes pointer drag to compare at Fit, pan on zoomed image, and compare on zoomed split handle", async () => {
    const user = userEvent.setup({ delay: null });
    setup();
    vi.mocked(useAerialMask).mockReturnValue({
      data: new Blob(["mask"], { type: "image/png" }),
      isError: false,
      isPending: false,
    } as never);
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    Object.defineProperty(globalThis, "createImageBitmap", {
      value: vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() }),
      configurable: true,
    });
    try {
      const { container } = render(<AerialCheckCard report={report([analysis()])} />);
      const frame = container.querySelector<HTMLElement>(".aerial-check__frame")!;
      vi.spyOn(frame, "getBoundingClientRect").mockReturnValue({
        left: 0,
        top: 0,
        width: 400,
        height: 300,
        right: 400,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      // At Fit: dragging frame compares
      fireEvent.pointerDown(frame, { pointerId: 1, clientX: 200, clientY: 150, buttons: 1 });
      expect(screen.getByRole("slider", { name: "Highlight reveal" })).toHaveValue("50");

      // Zoom to 2x: dragging frame pans without changing reveal
      await user.click(screen.getByRole("button", { name: "Zoom in" }));
      fireEvent.pointerDown(frame, { pointerId: 2, clientX: 200, clientY: 150, buttons: 1 });
      fireEvent.pointerMove(frame, { pointerId: 2, clientX: 280, clientY: 120, buttons: 1 });
      fireEvent.pointerUp(frame, { pointerId: 2 });
      expect(screen.getByRole("slider", { name: "Highlight reveal" })).toHaveValue("50");
      expect(container.querySelector<HTMLElement>(".aerial-check__viewport")?.style.transform).toBe(
        "translate3d(20%, -10%, 0) scale(2)",
      );

      // Dragging the split handle while zoomed updates reveal without altering pan
      const handle = container.querySelector<HTMLElement>(".aerial-check__split-handle")!;
      fireEvent.pointerDown(handle, { pointerId: 3, clientX: 100, clientY: 150, buttons: 1 });
      fireEvent.pointerMove(handle, { pointerId: 3, clientX: 120, clientY: 150, buttons: 1 });
      fireEvent.pointerUp(handle, { pointerId: 3 });
      expect(screen.getByRole("slider", { name: "Highlight reveal" })).toHaveValue("30");
      expect(container.querySelector<HTMLElement>(".aerial-check__viewport")?.style.transform).toBe(
        "translate3d(20%, -10%, 0) scale(2)",
      );
    } finally {
      Object.defineProperty(globalThis, "createImageBitmap", {
        value: originalCreateImageBitmap,
        configurable: true,
      });
    }
  });

  // Intent: a missing or undecodable mask shows an explicit notice while keeping the photo zoomable.
  it("keeps photo inspection usable when the mask fails to load or cannot be decoded", async () => {
    const user = userEvent.setup({ delay: null });
    setup();
    vi.mocked(useAerialMask).mockReturnValue({ data: undefined, isError: true, isPending: false } as never);
    render(<AerialCheckCard report={report([analysis()])} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Highlights could not be loaded.");
    expect(screen.getByRole("slider", { name: "Highlight reveal" })).toBeDisabled();
    expect(screen.getByAltText("Aerial photo")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("Zoom: 2× relative to Fit")).toBeInTheDocument();
  });

  // Intent: undecodable mask blobs trigger the error notice and leave the photo zoomable without re-decoding across zoom changes.
  it("reports undecodable masks and reuses decoded masks across zoom changes", async () => {
    const user = userEvent.setup({ delay: null });
    setup();
    const maskBlob = new Blob(["bad-png"], { type: "image/png" });
    vi.mocked(useAerialMask).mockReturnValue({ data: maskBlob, isError: false, isPending: false } as never);
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const decodeSpy = vi.fn().mockRejectedValue(new Error("corrupt mask"));
    Object.defineProperty(globalThis, "createImageBitmap", { value: decodeSpy, configurable: true });
    try {
      render(<AerialCheckCard report={report([analysis()])} />);
      expect(await screen.findByRole("alert")).toHaveTextContent("Highlights could not be loaded.");
      expect(screen.getByRole("slider", { name: "Highlight reveal" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Zoom in" }));
      expect(screen.getByText("Zoom: 2× relative to Fit")).toBeInTheDocument();
      expect(decodeSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "createImageBitmap", {
        value: originalCreateImageBitmap,
        configurable: true,
      });
    }
  });
});
