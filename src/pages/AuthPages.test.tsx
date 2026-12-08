// @vitest-environment jsdom
// jsdom fallback (D1): happy-dom matches both the field and its show/hide toggle for a wrapping label (getByLabelText finds two elements).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { AppProviders } from "../app/AppProviders";
import { appRoutes } from "../app/appRoutes";
import { queryClient } from "../app/queryClient";
import { server } from "../test/server";

const baseUrl = "http://localhost:8000";

// Keep app imports outside the timed tests so a cold import cannot mount
// a route after cleanup. Give each render its own history.
function renderAuthPage(path: string) {
  server.use(
    http.get(`${baseUrl}/api/v1/me`, () =>
      HttpResponse.json(
        { message: "Unauthenticated.", code: "UNAUTHENTICATED" },
        { status: 401 },
      ),
    ),
  );
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  const user = userEvent.setup({ delay: null });

  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );

  return { router, user };
}

afterEach(() => {
  queryClient.clear();
});

describe("public authentication pages", () => {
  it("redirects the retired registration route to sign-in without exposing registration", async () => {
    let called = false;
    server.use(http.post(`${baseUrl}/register`, () => {
      called = true;
      return HttpResponse.json({ code: "REGISTRATION_DISABLED" }, { status: 403 });
    }));
    const { router } = renderAuthPage("/register");
    expect(await screen.findByRole("heading", { name: "Sign in to review field reports" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create an account" })).not.toBeInTheDocument();
    expect(called).toBe(false);
  });

  it("keeps forgot-password feedback generic", async () => {
    server.use(
      http.get(`${baseUrl}/sanctum/csrf-cookie`, () =>
        new HttpResponse(null, { status: 204 }),
      ),
      http.post(`${baseUrl}/forgot-password`, () =>
        HttpResponse.json(
          {
            message: "If an account matches, a password recovery link will be sent.",
            code: "PASSWORD_RESET_LINK_SENT",
          },
          { status: 202 },
        ),
      ),
    );
    const { user } = renderAuthPage("/forgot-password");

    await user.type(screen.getByLabelText("Email"), "unknown@example.test");
    await user.click(screen.getByRole("button", { name: "Send recovery link" }));

    expect(await screen.findByText("Check your email.")).toBeInTheDocument();
    expect(screen.getByText("If an account matches, a password recovery link will be sent. The link expires in one hour.")).toBeInTheDocument();
    expect(screen.getByText("If no link arrives and you have not set a password yet, contact support to verify your identity; support will escalate to a deployment operator who can issue a set-password link.")).toBeInTheDocument();
  });

  it("verifies an email link through the Laravel endpoint", async () => {
    server.use(
      http.get(`${baseUrl}/email/verify/42/email-hash`, ({ request }) => {
        const url = new URL(request.url);
        expect(url.searchParams.get("expires")).toBe("9999999999");
        expect(url.searchParams.get("signature")).toBe("signature");
        return HttpResponse.json({
          message: "Email address verified.",
          code: "EMAIL_VERIFIED",
        });
      }),
    );
    renderAuthPage(
      "/verify-email?id=42&hash=email-hash&expires=9999999999&signature=signature",
    );

    expect(await screen.findByText("Your email is verified.")).toBeInTheDocument();
  });

  it("resets a password without logging in", async () => {
    let requestBody: Record<string, unknown> | undefined;
    server.use(
      http.get(`${baseUrl}/sanctum/csrf-cookie`, () =>
        new HttpResponse(null, { status: 204 }),
      ),
      http.post(`${baseUrl}/reset-password`, async ({ request }) => {
        requestBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          message: "Password updated.",
          code: "PASSWORD_RESET",
        });
      }),
    );
    const { user } = renderAuthPage(
      "/reset-password?email=reviewer%40example.test&token=one-time-token",
    );

    await user.type(screen.getByLabelText("New password"), "A replacement passphrase");
    await user.type(
      screen.getByLabelText("Confirm password"),
      "A replacement passphrase",
    );
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(await screen.findByText("Password updated.")).toBeInTheDocument();
    expect(requestBody).toEqual({
      email: "reviewer@example.test",
      token: "one-time-token",
      password: "A replacement passphrase",
      password_confirmation: "A replacement passphrase",
    });
  });

  it("hands a mobile account to the app after a reset instead of the web sign-in", async () => {
    server.use(
      http.get(`${baseUrl}/sanctum/csrf-cookie`, () => new HttpResponse(null, { status: 204 })),
      http.post(`${baseUrl}/reset-password`, () =>
        HttpResponse.json({
          message: "Password updated.",
          code: "PASSWORD_RESET",
          sign_in_surface: "mobile",
          locale_hint: "tl",
        }),
      ),
    );
    const { user } = renderAuthPage("/reset-password?email=farmer%40example.test&token=one-time-token");

    await user.type(screen.getByLabelText("New password"), "tubo sa bukid 2026");
    await user.type(screen.getByLabelText("Confirm password"), "tubo sa bukid 2026");
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(await screen.findByText("Na-save na ang iyong bagong password.")).toBeInTheDocument();
    expect(screen.getByText(/Buksan ang CaneGuard Mobile/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Return to sign in" })).not.toBeInTheDocument();
  });

  it("shows the Tagalog passphrase tip on the reset form", () => {
    renderAuthPage("/reset-password?email=farmer%40example.test&token=one-time-token");

    expect(screen.getByText(/Gumamit ng 3 madaling salita/)).toBeInTheDocument();
  });

  it("hands an inspector to the app after verification in English", async () => {
    server.use(
      http.get(`${baseUrl}/email/verify/42/email-hash`, () =>
        HttpResponse.json({
          message: "Email address verified.",
          code: "EMAIL_VERIFIED",
          sign_in_surface: "mobile",
          locale_hint: "en",
        }),
      ),
    );
    renderAuthPage("/verify-email?id=42&hash=email-hash&expires=9999999999&signature=signature");

    expect(await screen.findByText("Your email is verified.")).toBeInTheDocument();
    expect(screen.getByText(/Open the CaneGuard Mobile app/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Return to sign in" })).not.toBeInTheDocument();
  });

  it("keeps the web sign-in for web accounts after verification", async () => {
    server.use(
      http.get(`${baseUrl}/email/verify/42/email-hash`, () =>
        HttpResponse.json({
          message: "Email address verified.",
          code: "EMAIL_VERIFIED",
          sign_in_surface: "web",
          locale_hint: "en",
        }),
      ),
    );
    renderAuthPage("/verify-email?id=42&hash=email-hash&expires=9999999999&signature=signature");

    expect(await screen.findByRole("link", { name: "Return to sign in" })).toBeInTheDocument();
  });
});
