import { useRef, type FormEvent } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

function formatDate(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Never";
  return new Date(value).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC";
}

export default function Admin() {
  const formRef = useRef<HTMLFormElement>(null);
  const utils = trpc.useUtils();
  const list = trpc.vlessAdmin.list.useQuery();
  const refreshList = () => void utils.vlessAdmin.list.invalidate();
  const register = trpc.vlessAdmin.register.useMutation({
    onSuccess: () => {
      formRef.current?.reset();
      refreshList();
      toast.success("Approved VLESS server registered");
    },
    onError: () => toast.error("Registration failed; check the fields and permissions"),
  });
  const check = trpc.vlessAdmin.check.useMutation({
    onSuccess: () => {
      refreshList();
      toast.success("VLESS check completed");
    },
    onError: () => toast.error("VLESS check failed"),
  });
  const remove = trpc.vlessAdmin.delete.useMutation({
    onSuccess: () => {
      refreshList();
      toast.success("VLESS server deleted");
    },
    onError: () => toast.error("Delete failed"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "");
    const optional = (name: string) => value(name) || undefined;
    register.mutate({
      label: value("label"),
      kind: value("kind") === "own" ? "own" : "volunteer",
      address: value("address"),
      port: Number(value("port")),
      uuid: value("uuid"),
      network: value("network") as "tcp" | "ws" | "grpc",
      security: value("security") as "none" | "tls" | "reality",
      flow: optional("flow") as "xtls-rprx-vision" | undefined,
      tlsServerName: optional("tlsServerName"),
      path: optional("path"),
      serviceName: optional("serviceName"),
      publicKey: optional("publicKey"),
      shortId: optional("shortId"),
      fingerprint: optional("fingerprint"),
      permissionGranted: true,
      publicAccessGranted: true,
      activeCheckGranted: data.get("activeCheckGranted") === "on",
      rightsEvidenceUrl: value("rightsEvidenceUrl"),
      publicAccessEvidenceUrl: value("publicAccessEvidenceUrl"),
      activeCheckEvidenceUrl: optional("activeCheckEvidenceUrl"),
      attribution: value("attribution"),
    });
  };

  return (
    <div className="app-shell">
      <main className="main-area">
        <div className="content-wrap">
          <section className="page-heading">
            <div>
              <p className="eyebrow">SEMKAVPN OPERATIONS</p>
              <h1>Approved VLESS servers</h1>
              <p className="heading-copy">Permission-gated registration, authorized checks, and persistent diagnostics.</p>
            </div>
            <a className="outline-button" href={import.meta.env.BASE_URL}>Back to dashboard</a>
          </section>

          {import.meta.env.VITE_SEMKAVPN_STATIC === "true" && (
            <section className="activity-card"><p className="wallet-warning">The static Pages build cannot manage the registry directly. Use the admin page on the same-origin production backend.</p></section>
          )}
          {list.error && (
            <section className="activity-card"><p className="wallet-warning">Administrator access is required or the registry is unavailable.</p></section>
          )}

          <section className="activity-card">
            <div className="card-heading"><div><p className="eyebrow">REGISTRY</p><h3>Register an approved server</h3></div></div>
            <p className="wallet-warning">Registration is offline validation only. Active checks run separately and require active-check permission evidence. Never register a private or personal node.</p>
            <form ref={formRef} onSubmit={submit} style={{ display: "grid", gap: 12, marginTop: 16 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                <label>Label<input name="label" required maxLength={80} /></label>
                <label>Operator kind<select name="kind" defaultValue="own"><option value="own">Own server</option><option value="volunteer">Volunteer operator</option></select></label>
                <label>Address<input name="address" required maxLength={253} placeholder="vpn.example.com" /></label>
                <label>Port<input name="port" required type="number" min={1} max={65535} defaultValue={443} /></label>
                <label>UUID<input name="uuid" required type="password" autoComplete="off" maxLength={36} /></label>
                <label>Transport<select name="network" defaultValue="ws"><option value="tcp">TCP</option><option value="ws">WebSocket</option><option value="grpc">gRPC</option></select></label>
                <label>Security<select name="security" defaultValue="tls"><option value="none">None</option><option value="tls">TLS</option><option value="reality">REALITY</option></select></label>
                <label>Flow<select name="flow" defaultValue=""><option value="">None</option><option value="xtls-rprx-vision">XTLS Vision</option></select></label>
                <label>TLS / SNI<input name="tlsServerName" maxLength={253} /></label>
                <label>WS path<input name="path" maxLength={2048} placeholder="/edge" /></label>
                <label>gRPC service<input name="serviceName" maxLength={255} /></label>
                <label>Fingerprint<input name="fingerprint" maxLength={64} /></label>
                <label>Public key<input name="publicKey" type="password" autoComplete="off" maxLength={512} /></label>
                <label>Short ID<input name="shortId" type="password" autoComplete="off" maxLength={128} /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                <label>Rights evidence HTTPS URL<input name="rightsEvidenceUrl" required type="url" /></label>
                <label>Public access evidence HTTPS URL<input name="publicAccessEvidenceUrl" required type="url" /></label>
                <label>Active check evidence HTTPS URL<input name="activeCheckEvidenceUrl" type="url" /></label>
                <label>Attribution<input name="attribution" required minLength={3} maxLength={300} /></label>
              </div>
              <label><input name="activeCheckGranted" type="checkbox" /> Allow automatic and manual active checks</label>
              <button className="primary-button" disabled={register.isPending} type="submit">{register.isPending ? "Registering…" : "Register approved server"}</button>
            </form>
          </section>

          <section className="activity-card" style={{ marginTop: 20 }}>
            <div className="card-heading"><div><p className="eyebrow">SERVERS</p><h3>Registered pool</h3></div><span>{list.data?.servers.length ?? 0} total</span></div>
            {list.isLoading && <p>Loading registry…</p>}
            {list.data && list.data.servers.length === 0 && <p className="empty-state">No approved servers are registered. The pool is honestly empty.</p>}
            <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
              {list.data?.servers.map((server) => (
                <div key={server.id} style={{ display: "grid", gap: 8, padding: "12px 0", borderTop: "1px solid rgba(148, 163, 184, 0.14)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <strong>{server.label} · {server.kind}</strong>
                    <span className={`status-pill status-${server.status === "verified" ? "green" : "amber"}`}>{server.status}</span>
                  </div>
                  <span>{server.node.address}:{server.node.port} · {server.node.network}/{server.node.security} · {server.country ?? "country unknown"}</span>
                  <span>Latency: {server.latencyMs ?? "—"} ms · Uptime: {server.uptimePercent === null ? "not measured" : `${server.uptimePercent}%`} · Checks: {server.successfulCheckCount}/{server.checkCount} · Last success: {formatDate(server.lastSuccessfulCheckAt)}</span>
                  <span>Last check: {formatDate(server.lastCheckedAt)} · Active checks: {server.activeCheckGranted ? "allowed" : "not allowed"}</span>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button className="secondary-button" disabled={!server.activeCheckGranted || check.isPending} onClick={() => check.mutate({ id: server.id })}>Check now</button>
                    <button className="secondary-button" disabled={remove.isPending} onClick={() => { if (window.confirm(`Delete ${server.label}?`)) remove.mutate({ id: server.id }); }}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="activity-card" style={{ marginTop: 20 }}>
            <div className="card-heading"><div><p className="eyebrow">DIAGNOSTICS</p><h3>Recent check history</h3></div></div>
            {list.data?.history.length === 0 && <p>No checks have been recorded.</p>}
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {list.data?.history.slice(0, 20).map((entry) => (
                <div key={entry.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", fontSize: 13 }}>
                  <span>{entry.serverId} · {entry.status} · {entry.reasonCode}</span>
                  <span>{formatDate(entry.checkedAt)} · {entry.latencyMs ?? "—"} ms</span>
                </div>
              ))}
            </div>
          </section>

          <section className="activity-card" style={{ marginTop: 20 }}>
            <div className="card-heading"><div><p className="eyebrow">AUDIT</p><h3>Registry event journal</h3></div></div>
            {list.data?.events.length === 0 && <p>No registry events have been recorded.</p>}
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {list.data?.events.slice(0, 20).map((event) => (
                <div key={event.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", fontSize: 13 }}>
                  <span>{event.entityId} · {event.type} · {event.reasonCode}</span>
                  <span>{formatDate(event.occurredAt)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
