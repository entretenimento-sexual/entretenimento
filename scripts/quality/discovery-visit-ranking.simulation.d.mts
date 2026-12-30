// Test-only surface consumed by the Angular comparison.
interface VisitSession {
  viewer: string;
  generation: number;
  authorized: boolean;
}
interface VisitRow {
  id: string;
  score: number;
  eligible: boolean;
  blocked: boolean;
  fixed?: boolean;
}
export function visitSimulation(observer?: unknown, pageSize?: number): {
  now: number;
  hour: number;
  pageSize: number;
  session: VisitSession;
  rank(rows: VisitRow[], mode: 'two',
    snapshot: VisitSession & { entries: [string, number][] },
    active: VisitSession): VisitRow[];
};
