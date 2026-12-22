/**
 * Expected status codes are written like "200-299", "200,204" or "200-299,301".
 */
export type StatusMatcher = (code: number) => boolean;

const PART = /^(\d{3})(?:-(\d{3}))?$/;

export function isValidStatusExpression(expression: string): boolean {
  const parts = expression.split(",").map((p) => p.trim());
  if (parts.length === 0) return false;
  return parts.every((part) => {
    const match = PART.exec(part);
    if (!match) return false;
    const from = Number(match[1]);
    const to = match[2] ? Number(match[2]) : from;
    return from >= 100 && to <= 599 && from <= to;
  });
}

export function parseStatusExpression(expression: string): StatusMatcher {
  if (!isValidStatusExpression(expression)) {
    throw new Error(`Invalid status code expression: "${expression}"`);
  }
  const ranges = expression.split(",").map((part) => {
    const [from, to] = part.trim().split("-").map(Number) as [number, number | undefined];
    return [from, to ?? from] as const;
  });
  return (code) => ranges.some(([from, to]) => code >= from && code <= to);
}
