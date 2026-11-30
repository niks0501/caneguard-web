import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { highlightMatch } from "./highlightMatch";

const html = (text: string, query: string) => {
  const { container } = render(<p>{highlightMatch(text, query)}</p>);
  return container.innerHTML;
};

describe("highlightMatch", () => {
  it("marks every match and ignores case", () => {
    expect(html("Maria Santos, mariano", "MARIA")).toBe(
      "<p><mark>Maria</mark> Santos, <mark>maria</mark>no</p>",
    );
  });

  it("does not fold accents", () => {
    expect(html("José", "jose")).toBe("<p>José</p>");
    expect(html("José", "josé")).toBe("<p><mark>José</mark></p>");
  });

  it("returns the text untouched for a blank query or no match", () => {
    expect(highlightMatch("Aga", "  ")).toBe("Aga");
    expect(highlightMatch("Aga", "zz")).toBe("Aga");
  });

  it("treats the query literally and never injects markup", () => {
    expect(html("a.b axb", "a.b")).toBe("<p><mark>a.b</mark> axb</p>");
    const { container } = render(<p>{highlightMatch("<img src=x onerror=alert(1)>", "img")}</p>);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("mark")?.textContent).toBe("img");
  });
});
