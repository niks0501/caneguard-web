/** Reports register link for a barangay drill-down, carrying the dashboard's date window. */
export function barangayReportsPath(barangay: string, from: string, to: string): string {
  const params = new URLSearchParams({ barangay, date_from: from, date_to: to });
  return `/reports?${params.toString()}`;
}
