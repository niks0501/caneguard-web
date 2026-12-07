import type {
  FieldSurveyBoundaryFeature,
  FieldSurveyPolygon,
  FieldSurveyPosition,
} from "../../domain/fieldSurvey.types";

type Point2D = [number, number];
type Triangle = [Point2D, Point2D, Point2D];

const AREA_EPSILON = 1e-14;

export interface PolygonOverlapMetrics {
  intersects: boolean;
  intersectionArea: number;
  areaA: number;
  areaB: number;
  ratioOfSmaller: number;
  intersectionRings: FieldSurveyPosition[][];
}

export interface CrossCaseOverlapPair {
  first: FieldSurveyBoundaryFeature;
  second: FieldSurveyBoundaryFeature;
  ratioOfSmaller: number;
  intersectionRings: FieldSurveyPosition[][];
}

function outerRing(geometry: FieldSurveyPolygon | undefined): FieldSurveyPosition[] {
  const raw = geometry?.coordinates[0] ?? [];
  if (raw.length < 3) return [];
  const first = raw[0];
  const last = raw[raw.length - 1];
  const open = first[0] === last[0] && first[1] === last[1] ? raw.slice(0, -1) : raw;
  return open.length >= 3 ? open : [];
}

function ringBbox(ring: readonly Point2D[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function bboxesInteriorOverlap(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

function signedArea(ring: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return sum / 2;
}

function ensureCCW(ring: readonly Point2D[]): Point2D[] {
  return signedArea(ring) < 0 ? [...ring].reverse() : [...ring];
}

function cross(o: Point2D, a: Point2D, b: Point2D): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function pointInTriangle(p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/** Ear-clipping triangulation of a simple CCW polygon. */
function triangulate(ccwRing: readonly Point2D[]): Triangle[] {
  const verts = [...ccwRing];
  const triangles: Triangle[] = [];
  let guard = verts.length * verts.length + 4;

  while (verts.length > 3 && guard-- > 0) {
    let earFound = false;
    for (let i = 0; i < verts.length; i++) {
      const prev = verts[(i - 1 + verts.length) % verts.length];
      const curr = verts[i];
      const next = verts[(i + 1) % verts.length];
      if (cross(prev, curr, next) <= 0) continue;

      let containsOther = false;
      for (let j = 0; j < verts.length; j++) {
        if (j === i || j === (i - 1 + verts.length) % verts.length || j === (i + 1) % verts.length) {
          continue;
        }
        if (pointInTriangle(verts[j], prev, curr, next)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        triangles.push([prev, curr, next]);
        verts.splice(i, 1);
        earFound = true;
        break;
      }
    }
    if (!earFound) break;
  }

  if (verts.length === 3) {
    triangles.push([verts[0], verts[1], verts[2]]);
  }
  return triangles;
}

/** Clip a convex polygon against the left half-plane of directed edge (a -> b). */
function clipAgainstEdge(subject: readonly Point2D[], a: Point2D, b: Point2D): Point2D[] {
  if (subject.length === 0) return [];
  const output: Point2D[] = [];
  const isInside = (p: Point2D) => cross(a, b, p) >= 0;
  const intersect = (s: Point2D, e: Point2D): Point2D => {
    const dx1 = b[0] - a[0];
    const dy1 = b[1] - a[1];
    const dx2 = e[0] - s[0];
    const dy2 = e[1] - s[1];
    const denom = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(denom) < 1e-18) return e;
    const t = ((s[0] - a[0]) * dy1 - (s[1] - a[1]) * dx1) / denom;
    return [s[0] + t * dx2, s[1] + t * dy2];
  };

  let prev = subject[subject.length - 1];
  let prevInside = isInside(prev);
  for (const curr of subject) {
    const currInside = isInside(curr);
    if (currInside) {
      if (!prevInside) output.push(intersect(prev, curr));
      output.push(curr);
    } else if (prevInside) {
      output.push(intersect(prev, curr));
    }
    prev = curr;
    prevInside = currInside;
  }
  return output;
}

function intersectTriangles(triA: Triangle, triB: Triangle): Point2D[] {
  let poly: Point2D[] = [triA[0], triA[1], triA[2]];
  for (let i = 0; i < 3; i++) {
    poly = clipAgainstEdge(poly, triB[i], triB[(i + 1) % 3]);
    if (poly.length < 3) return [];
  }
  return poly;
}

const EMPTY_OVERLAP: PolygonOverlapMetrics = {
  intersects: false,
  intersectionArea: 0,
  areaA: 0,
  areaB: 0,
  ratioOfSmaller: 0,
  intersectionRings: [],
};

/**
 * Symmetric planar polygon-polygon intersection in local cos(lat)-scaled degrees.
 * Shared-edge-only or corner-only touches have zero area and return `intersects: false`.
 */
export function polygonOverlap(
  a: FieldSurveyPolygon | undefined,
  b: FieldSurveyPolygon | undefined,
): PolygonOverlapMetrics {
  const ringA = outerRing(a);
  const ringB = outerRing(b);
  if (ringA.length < 3 || ringB.length < 3) return EMPTY_OVERLAP;

  const rawBoxA = ringBbox(ringA);
  const rawBoxB = ringBbox(ringB);
  if (!bboxesInteriorOverlap(rawBoxA, rawBoxB)) return EMPTY_OVERLAP;

  const originLon = (Math.min(rawBoxA[0], rawBoxB[0]) + Math.max(rawBoxA[2], rawBoxB[2])) / 2;
  const originLat = (Math.min(rawBoxA[1], rawBoxB[1]) + Math.max(rawBoxA[3], rawBoxB[3])) / 2;
  const cosLat = Math.max(0.01, Math.cos((originLat * Math.PI) / 180));

  const project = ([lon, lat]: FieldSurveyPosition): Point2D => [
    (lon - originLon) * cosLat,
    lat - originLat,
  ];
  const unproject = ([x, y]: Point2D): FieldSurveyPosition => [
    originLon + x / cosLat,
    originLat + y,
  ];

  const projA = ensureCCW(ringA.map(project));
  const projB = ensureCCW(ringB.map(project));
  const areaA = Math.abs(signedArea(projA));
  const areaB = Math.abs(signedArea(projB));
  if (areaA <= AREA_EPSILON || areaB <= AREA_EPSILON) return EMPTY_OVERLAP;

  const trisA = triangulate(projA);
  const trisB = triangulate(projB);
  const boxesB = trisB.map((tri) => ringBbox(tri));

  let intersectionArea = 0;
  const intersectionRings: FieldSurveyPosition[][] = [];

  for (const triA of trisA) {
    const boxA = ringBbox(triA);
    for (let j = 0; j < trisB.length; j++) {
      if (!bboxesInteriorOverlap(boxA, boxesB[j])) continue;
      const clipped = intersectTriangles(triA, trisB[j]);
      if (clipped.length < 3) continue;
      const pieceArea = Math.abs(signedArea(clipped));
      if (pieceArea <= AREA_EPSILON) continue;
      intersectionArea += pieceArea;
      const ring = clipped.map(unproject);
      ring.push(ring[0]);
      intersectionRings.push(ring);
    }
  }

  if (intersectionArea <= AREA_EPSILON) {
    return {
      intersects: false,
      intersectionArea: 0,
      areaA,
      areaB,
      ratioOfSmaller: 0,
      intersectionRings: [],
    };
  }

  const smaller = Math.min(areaA, areaB);
  return {
    intersects: true,
    intersectionArea,
    areaA,
    areaB,
    ratioOfSmaller: Math.min(1, intersectionArea / smaller),
    intersectionRings,
  };
}

function confirmedCaseUuids(feature: FieldSurveyBoundaryFeature): Set<string> {
  const uuids = new Set<string>();
  for (const link of feature.properties.cases) {
    if (link.link === "confirmed") uuids.add(link.uuid);
  }
  return uuids;
}

/**
 * Detect partial intersections between confirmed plots belonging to different cases.
 * Same-case plots are excluded (handled by same-field grouping / confirmation replacement).
 */
export function detectCrossCaseOverlaps(
  features: readonly FieldSurveyBoundaryFeature[],
  minRatio = 0.01,
): CrossCaseOverlapPair[] {
  const confirmed = features
    .map((feature) => ({ feature, cases: confirmedCaseUuids(feature) }))
    .filter((entry) => entry.cases.size > 0);

  const pairs: CrossCaseOverlapPair[] = [];
  for (let i = 0; i < confirmed.length; i++) {
    for (let j = i + 1; j < confirmed.length; j++) {
      const a = confirmed[i];
      const b = confirmed[j];
      let sharesCase = false;
      for (const uuid of a.cases) {
        if (b.cases.has(uuid)) {
          sharesCase = true;
          break;
        }
      }
      if (sharesCase) continue;

      const overlap = polygonOverlap(a.feature.geometry, b.feature.geometry);
      if (overlap.intersects && overlap.ratioOfSmaller >= minRatio) {
        pairs.push({
          first: a.feature,
          second: b.feature,
          ratioOfSmaller: overlap.ratioOfSmaller,
          intersectionRings: overlap.intersectionRings,
        });
      }
    }
  }
  return pairs;
}
