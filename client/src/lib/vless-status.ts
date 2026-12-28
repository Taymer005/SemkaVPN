export function describePoolError(code: string | null, stale: boolean): string | null {
  if (code === "no_eligible_inputs") {
    return "No server source with the required operator authorization is configured. The SemkaVPN subscription is empty.";
  }
  if (code === "verification_quality_gate_failed") {
    return "No server met the minimum real Xray verification threshold. The subscription is empty.";
  }
  if (code === "previous_pool_retention_gate_failed") {
    return "The latest refresh fell below the safe pool-retention threshold. No servers are being served.";
  }
  if (code === "refresh_failed") {
    return "The latest pool refresh failed. No current subscription is available.";
  }
  if (stale) return "The latest pool snapshot is not current, so no servers are available.";
  if (code) return "The pool reported a refresh issue.";
  return null;
}
