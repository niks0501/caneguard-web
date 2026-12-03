/**
 * Nasugbu barangay reference points for the dashboard map's default layer
 * (overhaul §3.4). Coordinates mirror the API seeder's checked envelope
 * (DashboardReportSeeder::BARANGAY_COORDINATES, verified against the OSM
 * Nasugbu municipal relation); counts always come from the analytics
 * aggregate, never from this file.
 *
 * All 42 barangays in `knownBarangays` (src/domain/locationScope.ts) are
 * covered. The original 12 (Aga-Dayap) come from the seeder envelope above;
 * the other 30 are the OpenStreetMap place nodes for each barangay (queried
 * through the OSM Nominatim search for "<name>, Nasugbu, Batangas",
 * (c) OpenStreetMap contributors, ODbL). Poblacion Barangays 1-12 are
 * place=neighbourhood nodes. Lumbangan, Natipuan, Pantalan, Talangan and Wawa
 * are mapped in OSM only as place=quarter nodes, so treat them as the
 * barangay's labelled point, not a centroid. Points are for placing a count
 * marker; report-level coordinates always win.
 */
export interface BarangayReferencePoint {
  barangay: string;
  latitude: number;
  longitude: number;
}

export const NASUGBU_BARANGAY_POINTS: BarangayReferencePoint[] = [
  { barangay: "Aga", latitude: 14.09, longitude: 120.7792 },
  { barangay: "Balaytigui", latitude: 14.126, longitude: 120.6039 },
  { barangay: "Banilad", latitude: 14.073, longitude: 120.7408 },
  { barangay: "Barangay 1 (Poblacion)", latitude: 14.0776, longitude: 120.6309 },
  { barangay: "Barangay 10 (Poblacion)", latitude: 14.0687, longitude: 120.6309 },
  { barangay: "Barangay 11 (Poblacion)", latitude: 14.0612, longitude: 120.6349 },
  { barangay: "Barangay 12 (Poblacion)", latitude: 14.0667, longitude: 120.634 },
  { barangay: "Barangay 2 (Poblacion)", latitude: 14.076, longitude: 120.632 },
  { barangay: "Barangay 3 (Poblacion)", latitude: 14.0722, longitude: 120.6303 },
  { barangay: "Barangay 4 (Poblacion)", latitude: 14.0729, longitude: 120.634 },
  { barangay: "Barangay 5 (Poblacion)", latitude: 14.074, longitude: 120.6354 },
  { barangay: "Barangay 6 (Poblacion)", latitude: 14.07, longitude: 120.6382 },
  { barangay: "Barangay 7 (Poblacion)", latitude: 14.0697, longitude: 120.6364 },
  { barangay: "Barangay 8 (Poblacion)", latitude: 14.0694, longitude: 120.6347 },
  { barangay: "Barangay 9 (Poblacion)", latitude: 14.069, longitude: 120.6329 },
  { barangay: "Bilaran", latitude: 14.0487, longitude: 120.6846 },
  { barangay: "Bucana", latitude: 14.0678, longitude: 120.6267 },
  { barangay: "Bulihan", latitude: 14.1552, longitude: 120.654 },
  { barangay: "Bunducan", latitude: 14.1069, longitude: 120.6521 },
  { barangay: "Butucan", latitude: 14.1394, longitude: 120.6805 },
  { barangay: "Calayo", latitude: 14.1461, longitude: 120.6141 },
  { barangay: "Catandaan", latitude: 14.0804, longitude: 120.6815 },
  { barangay: "Cogunan", latitude: 14.0625, longitude: 120.6555 },
  { barangay: "Dayap", latitude: 14.1013, longitude: 120.6627 },
  { barangay: "Kaylaway", latitude: 14.0959, longitude: 120.8236 },
  { barangay: "Kayrilaw", latitude: 14.1085, longitude: 120.7825 },
  { barangay: "Latag", latitude: 14.1215, longitude: 120.7223 },
  { barangay: "Looc", latitude: 14.1636, longitude: 120.6296 },
  { barangay: "Lumbangan", latitude: 14.0516, longitude: 120.66 },
  { barangay: "Malapad na Bato", latitude: 14.1042, longitude: 120.6827 },
  { barangay: "Mataas na Pulo", latitude: 14.0897, longitude: 120.728 },
  { barangay: "Maugat", latitude: 14.0856, longitude: 120.6812 },
  { barangay: "Munting Indan", latitude: 14.0947, longitude: 120.6984 },
  { barangay: "Natipuan", latitude: 14.1197, longitude: 120.6234 },
  { barangay: "Pantalan", latitude: 14.0836, longitude: 120.6344 },
  { barangay: "Papaya", latitude: 14.1748, longitude: 120.6081 },
  { barangay: "Putat", latitude: 14.0817, longitude: 120.6593 },
  { barangay: "Reparo", latitude: 14.0767, longitude: 120.6907 },
  { barangay: "Talangan", latitude: 14.077, longitude: 120.6369 },
  { barangay: "Tumalim", latitude: 14.0798, longitude: 120.7231 },
  { barangay: "Utod", latitude: 14.1191, longitude: 120.6472 },
  { barangay: "Wawa", latitude: 14.082, longitude: 120.6246 },
];

export const NASUGBU_MAP_CENTER = {
  longitude: 120.67,
  latitude: 14.1,
  zoom: 10.5,
} as const;
