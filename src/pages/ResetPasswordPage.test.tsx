import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/ApiError";
import { ResetPasswordPage } from "./ResetPasswordPage";

const authApi = vi.hoisted(() => ({ resetPasswordRequest: vi.fn() }));
vi.mock("../auth/auth.api", () => authApi);
const resetPasswordRequest = authApi.resetPasswordRequest;

function renderPage(url = "/reset-password?token=t&email=a%40b.co") {
  return render(<MemoryRouter initialEntries={[url]}><ResetPasswordPage /></MemoryRouter>);
}

async function submit() {
  const user = userEvent.setup();
  const [pw, confirm] = Array.from(document.querySelectorAll<HTMLInputElement>("input[name^=password]"));
  await user.type(pw, "a long enough phrase 1");
  await user.type(confirm, "a long enough phrase 1");
  await user.click(screen.getByRole("button", { name: "Update password" }));
}

describe("ResetPasswordPage errors", () => {
  beforeEach(() => { resetPasswordRequest.mockReset(); });

  it("offers a new link only when the token itself is invalid", async () => {
    resetPasswordRequest.mockRejectedValue(new ApiError("x", { status: 422, code: "INVALID_RESET_TOKEN" }));
    renderPage();
    await submit();
    expect(await screen.findByText(/invalid, expired, or already used/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toBeInTheDocument();
  });

  it("shows server messages for other 422s and keeps the form", async () => {
    resetPasswordRequest.mockRejectedValue(new ApiError("x", { status: 422, code: "VALIDATION_ERROR", errors: { password: ["Password is too common."] } }));
    renderPage();
    await submit();
    expect(await screen.findByText("Password is too common.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Request a new link" })).not.toBeInTheDocument();
  });

  it("explains throttling on 429", async () => {
    resetPasswordRequest.mockRejectedValue(new ApiError("x", { status: 429 }));
    renderPage();
    await submit();
    expect(await screen.findByText(/Too many attempts/)).toBeInTheDocument();
  });
});
