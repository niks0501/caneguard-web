import { beforeEach, describe, expect, it, vi } from "vitest";
import { axiosClient } from "../api/axiosClient";
import { exportFarmerInquiries, exportFilename, listFarmerInquiries } from "./farmerInquiries.api";

vi.mock("../api/axiosClient", () => ({ axiosClient: { get: vi.fn() } }));
vi.mock("../auth/auth.api", () => ({ initializeCsrf: vi.fn() }));
const meta = { page: 1, per_page: 25, total: 0, waiting: 0 };
const filters = { page: 1, status: "" as const, barangay: "" };

describe("farmer inquiry list transport", () => {
  beforeEach(() => vi.clearAllMocks());
  it("accepts an old response with no counts", async () => {
    vi.mocked(axiosClient.get).mockResolvedValue({ data: { data: [], meta } });
    expect((await listFarmerInquiries(filters)).meta.counts).toBeUndefined();
  });
  it("parses meta.counts when the server sends it and rejects a malformed one", async () => {
    const counts = { new: 9, reviewing: 3, replied: 34 };
    vi.mocked(axiosClient.get).mockResolvedValue({ data: { data: [], meta: { ...meta, counts } } });
    expect((await listFarmerInquiries(filters)).meta.counts).toEqual(counts);
    vi.mocked(axiosClient.get).mockResolvedValue({ data: { data: [], meta: { ...meta, counts: { new: "9" } } } });
    await expect(listFarmerInquiries(filters)).rejects.toThrow();
  });
  it("sends sort and search only when they differ from the defaults", async () => {
    vi.mocked(axiosClient.get).mockResolvedValue({ data: { data: [], meta } });
    await listFarmerInquiries({ ...filters, sort: "-created_at", search: "garcia" });
    expect(axiosClient.get).toHaveBeenLastCalledWith("/api/v1/farmer-inquiries", { params: expect.objectContaining({ sort: "-created_at", search: "garcia" }), signal: undefined });
    await listFarmerInquiries({ ...filters, sort: "waiting", search: "" });
    expect(axiosClient.get).toHaveBeenLastCalledWith("/api/v1/farmer-inquiries", { params: expect.objectContaining({ sort: undefined, search: undefined }), signal: undefined });
  });
  it("exports with the current filters, never a page, and returns the CSV blob", async () => {
    vi.mocked(axiosClient.get).mockResolvedValue({ data: new TextEncoder().encode("a,b").buffer, headers: { "content-type": "text/csv; charset=UTF-8", "content-disposition": 'attachment; filename=caneguard-farmer-requests-2026-12-04.csv' } });
    const { blob, filename } = await exportFarmerInquiries({ status: "new", barangay: "Aga", sort: "-created_at", search: "maria" });
    expect(axiosClient.get).toHaveBeenLastCalledWith("/api/v1/farmer-inquiries/export", { params: { status: "new", barangay: "Aga", sort: "-created_at", search: "maria" }, responseType: "arraybuffer" });
    expect(blob.type).toContain("text/csv");
    expect(filename).toBe("caneguard-farmer-requests-2026-12-04.csv");
    await exportFarmerInquiries({ status: "", barangay: "", sort: "waiting", search: "" });
    expect(axiosClient.get).toHaveBeenLastCalledWith("/api/v1/farmer-inquiries/export", { params: { status: undefined, barangay: undefined, sort: undefined, search: undefined }, responseType: "arraybuffer" });
  });
  it("reads the dated filename from the server and falls back for a missing or odd header", () => {
    expect(exportFilename('attachment; filename="caneguard-farmer-requests-2026-12-04.csv"')).toBe("caneguard-farmer-requests-2026-12-04.csv");
    expect(exportFilename(undefined)).toBe("caneguard-farmer-requests.csv");
    expect(exportFilename('attachment; filename="../../evil.sh"')).toBe("caneguard-farmer-requests.csv");
  });
});
