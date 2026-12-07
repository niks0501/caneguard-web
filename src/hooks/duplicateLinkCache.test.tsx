import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { mapReportDetail } from "../data/api/mappers/report.mapper";
import { reportDetailResponseSchema } from "../data/api/schemas/report.schema";
import { reportsRepository } from "../services/reports.service";
import { reportDetailDto } from "../test/fixtures";
import { reportKeys } from "./reportQueries";
import { useLinkDuplicateReport, useUnlinkDuplicateReport } from "./useReports";

vi.mock("../services/reports.service", () => ({
  reportsRepository: { linkDuplicate: vi.fn(), unlinkDuplicate: vi.fn() },
}));

// The approved Possible Duplicate workflow shows linked records from both cases.
describe("duplicate link detail cache", () => {
  it.each(["link", "unlink"] as const)("invalidates an already viewed original after %s", async (action) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const duplicate = mapReportDetail(reportDetailResponseSchema.parse({ data: reportDetailDto }).data);
    const originalId = "00000000-0000-4000-8000-000000000004";
    const originalKey = reportKeys.detail(originalId);
    client.setQueryData(originalKey, { referenceCode: "CG-2026-0714" });
    vi.mocked(reportsRepository.linkDuplicate).mockResolvedValue(duplicate);
    vi.mocked(reportsRepository.unlinkDuplicate).mockResolvedValue(duplicate);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => ({ link: useLinkDuplicateReport(duplicate.uuid), unlink: useUnlinkDuplicateReport(duplicate.uuid) }), { wrapper });

    await act(async () => {
      if (action === "link") await result.current.link.mutateAsync({ canonicalReportUuid: originalId, expectedVersion: 0, closeDuplicate: true });
      else await result.current.unlink.mutateAsync({ expectedVersion: 1, reopen: true });
    });

    expect(client.getQueryState(originalKey)?.isInvalidated).toBe(true);
  });
});
