import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  Copy,
  Gauge,
  Globe2,
  KeyRound,
  LayoutDashboard,
  Menu,
  Network,
  Plus,
  QrCode,
  ScanLine,
  ShieldCheck,
  Signal,
  SlidersHorizontal,
  UserRound,
  WalletCards,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

const nav = [
  { label: "Overview", path: "/", icon: LayoutDashboard },
  { label: "Connections", path: "/connections", icon: Network },
  { label: "Servers", path: "/servers", icon: Globe2 },
  { label: "Payments", path: "/payments", icon: WalletCards },
  { label: "Profile", path: "/profile", icon: UserRound },
];

const PAYMENT_WALLET_ADDRESS = "UQCS0hP75N7YMTd91tXhPATDMObzFqx0Dz-TBLAEi0iC4KSx";
const VOLUNTEER_SERVER_ISSUE_URL = "https://github.com/Taymer005/SemkaVPN/issues/new?template=volunteer-vless-server.yml";

type BackendConfig = { url: string; error: string | null };

function readBackendConfig(): BackendConfig {
  const value = import.meta.env.VITE_SEMKAVPN_BACKEND_URL?.trim() ?? "";
  if (!value) return { url: "", error: null };
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("invalid backend URL");
    return { url: value.replace(/\/+$/, ""), error: null };
  } catch {
    return { url: "", error: "VITE_SEMKAVPN_BACKEND_URL must be a valid HTTPS URL without credentials or fragments" };
  }
}

const backendConfig = readBackendConfig();

function getHappSubscriptionUrl(): string | null {
  if (backendConfig.error) return null;
  if (backendConfig.url) return `${backendConfig.url}/sub/auto`;
  const path = import.meta.env.VITE_SEMKAVPN_STATIC === "true"
    ? import.meta.env.BASE_URL + "sub/auto.txt"
    : "/sub/auto";
  return new URL(path, window.location.origin).toString();
}

type VlessStatusNode = {
  id: string;
  label: string;
  address: string;
  country: string;
  latencyMs: number;
  sourceId: string;
  checkedAt: string;
};

type VlessSourceDiagnostic = {
  id: string;
  state: "disabled" | "rejected" | "failed" | "empty" | "parsed";
  publicAccessBasis: "operator-consent" | "publisher-public-share" | null;
  attribution: string | null;
  trustWarning: string | null;
  fetched: boolean;
  linksFound?: number;
  parsedCount?: number;
  duplicateCount?: number;
  parseRejectedCount?: number;
  parseRejectionReasons?: Record<string, number>;
  candidateCount: number;
  rejectedCount: number;
  geolocatedCount: number;
  verifiedCount: number;
  regionRejectedCount: number;
  geoErrorCount: number;
  verificationFailedCount: number;
  reason: string | null;
};

type VlessPoolStatus = {
  checkedAt: string | null;
  snapshotAgeMs?: number | null;
  lastSuccessfulRefreshAt?: string | null;
  lastKnownSnapshotAgeMs?: number | null;
  lastKnownVerifiedCount?: number;
  persistenceEnabled?: boolean;
  registryPersistenceEnabled?: boolean;
  registeredServerCount?: number;
  registeredCandidateCount?: number;
  registeredVerifiedCount?: number;
  lastKnownRegisteredVerifiedCount?: number;
  registeredDiagnostics?: Array<{
    serverId: string;
    state: "pending" | "verified" | "unverified" | "failed" | "disabled";
    reasonCode: string | null;
    lastCheckedAt: string | null;
    latencyMs: number | null;
    country: string | null;
  }>;
  stale: boolean;
  lastAttemptStartedAt: string | null;
  nextRefreshAt: string | null;
  refreshInProgress: boolean;
  consecutiveFailures: number;
  lastRefreshDurationMs: number;
  sourceDiagnostics: VlessSourceDiagnostic[];
  sourceCount: number;
  enabledSourceCount: number;
  fetchedSourceCount: number;
  candidateCount: number;
  linksFound?: number;
  parsedCount?: number;
  duplicateCount?: number;
  parseRejectedCount?: number;
  parseRejectionReasons?: Record<string, number>;
  geolocatedCount: number;
  probeCandidateCount?: number;
  probePassedCount?: number;
  verificationRate?: number;
  minimumVerificationRate?: number;
  qualityGatePassed?: boolean;
  verifiedCount: number;
  rejectedCount: number;
  lastError: string | null;
  fastest: Omit<VlessStatusNode, "sourceId" | "checkedAt"> | null;
  servers: VlessStatusNode[];
};

type VlessAutoServer = {
  selection: "fastest-verified";
  checkedAt: string;
  server: Omit<VlessStatusNode, "sourceId" | "checkedAt"> & { uri: string };
};

function SignalMark({ small = false }: { small?: boolean }) {
  return (
    <div className={`signal-mark ${small ? "signal-mark-small" : ""}`} aria-hidden="true">
      <span /><span /><span />
    </div>
  );
}

function formatNextRefresh(value: string | null, now: number): string {
  if (!value) return "Not scheduled";
  const target = Date.parse(value);
  if (!Number.isFinite(target)) return "Not scheduled";
  const remaining = Math.max(0, target - now);
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  const at = new Date(target).toLocaleTimeString("en-GB", {
    timeZone: "UTC", hour: "2-digit", minute: "2-digit",
  });
  return `${at} UTC · in ${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function describePoolError(code: string | null, stale: boolean): string | null {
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

function StatusPill({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "amber" | "green" }) {
  return <span className={`status-pill status-${tone}`}><i />{children}</span>;
}

export default function Home() {
  const [activePath, setActivePath] = useState("/");
  const [mobileNav, setMobileNav] = useState(false);
  const [copied, setCopied] = useState(false);
  const [walletQr, setWalletQr] = useState("");
  const [vlessQr, setVlessQr] = useState("");
  const [subscriptionQr, setSubscriptionQr] = useState("");
  const [poolStatus, setPoolStatus] = useState<VlessPoolStatus | null>(null);
  const [autoServer, setAutoServer] = useState<VlessAutoServer | null>(null);
  const [poolLoading, setPoolLoading] = useState(true);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(Date.now());
  const activeLabel = useMemo(() => nav.find((item) => item.path === activePath)?.label ?? "Overview", [activePath]);
  const lastRefreshValue = poolStatus?.lastSuccessfulRefreshAt ?? poolStatus?.checkedAt;
  const lastRefreshText = lastRefreshValue && Number.isFinite(Date.parse(lastRefreshValue))
    ? new Date(lastRefreshValue).toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" }) + " UTC"
    : "Not checked";
  const currentDateText = new Intl.DateTimeFormat("en-GB", {
    weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date()).toUpperCase().replace(",", " ·");
  const nextRefreshText = poolStatus?.refreshInProgress
    ? "Refresh running"
    : formatNextRefresh(poolStatus?.nextRefreshAt ?? null, clockNow);
  const openAdmin = () => window.location.assign(`${import.meta.env.BASE_URL}admin`);

  const copyWallet = async () => {
    const value = PAYMENT_WALLET_ADDRESS;
    try { await navigator.clipboard.writeText(value); } catch { /* clipboard permission is optional */ }
    setCopied(true);
    toast.success("TON wallet address copied", { description: "Payment confirmation is still pending until a verifier is configured." });
    window.setTimeout(() => setCopied(false), 1800);
  };

  useEffect(() => {
    QRCode.toDataURL(`ton://transfer/${PAYMENT_WALLET_ADDRESS}`, { width: 180, margin: 1, color: { dark: "#07111f", light: "#ffffff" } })
      .then(setWalletQr)
      .catch(() => setWalletQr(""));
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const loadPool = async () => {
      try {
        if (backendConfig.error) throw new Error(backendConfig.error);
        const staticSite = import.meta.env.VITE_SEMKAVPN_STATIC === "true";
        const cacheBust = staticSite ? `?t=${Date.now()}` : "";
        const statusUrl = backendConfig.url
          ? `${backendConfig.url}/api/vless/status`
          : staticSite
            ? `${import.meta.env.BASE_URL}api/vless/status.json${cacheBust}`
            : "/api/vless/status";
        const autoUrl = backendConfig.url
          ? `${backendConfig.url}/api/vless/auto`
          : staticSite
            ? `${import.meta.env.BASE_URL}api/vless/auto.json${cacheBust}`
            : "/api/vless/auto";
        const statusResponse = await fetch(statusUrl, { cache: "no-store" });
        if (!statusResponse.ok) throw new Error(`Pool status returned HTTP ${statusResponse.status}`);
        const status = await statusResponse.json() as VlessPoolStatus;
        const autoResponse = await fetch(autoUrl, { cache: "no-store" });
        const automatic = autoResponse.ok ? await autoResponse.json() as VlessAutoServer | null : null;
        const automaticIsCurrent = Boolean(
          automatic &&
          automatic.checkedAt === status.checkedAt &&
          automatic.server?.uri?.startsWith("vless://")
        );
        const checkedAt = status.checkedAt ? Date.parse(status.checkedAt) : Number.NaN;
        const ageMs = Date.now() - checkedAt;
        const stale = status.stale || !Number.isFinite(checkedAt) || ageMs < 0 || ageMs > 90 * 60_000;
        const safeStatus = stale
          ? {
              ...status,
              stale: true,
              snapshotAgeMs: Number.isFinite(ageMs) && ageMs >= 0 ? ageMs : null,
              lastAttemptStartedAt: null,
              nextRefreshAt: null,
              refreshInProgress: false,
              consecutiveFailures: 0,
              lastRefreshDurationMs: 0,
              // Keep safe source-level diagnostics visible even when the pool is stale.
              // Credentials, parsed nodes, and serving counters remain cleared below.
              sourceDiagnostics: status.sourceDiagnostics ?? [],
              sourceCount: status.sourceCount ?? 0,
              enabledSourceCount: status.enabledSourceCount ?? 0,
              fetchedSourceCount: 0,
              candidateCount: 0,
              linksFound: 0,
              parsedCount: 0,
              duplicateCount: 0,
              parseRejectedCount: 0,
              parseRejectionReasons: {},
              geolocatedCount: 0,
              probeCandidateCount: 0,
              probePassedCount: 0,
              verificationRate: 0,
              qualityGatePassed: false,
              verifiedCount: 0,
              rejectedCount: 0,
              registeredServerCount: 0,
              registeredCandidateCount: 0,
              registeredVerifiedCount: 0,
              registeredDiagnostics: [],
              fastest: null,
              servers: [],
            }
          : status;
        if (cancelled) return;
        setPoolStatus(safeStatus);
        setAutoServer(!stale && status.verifiedCount > 0 && automaticIsCurrent ? automatic : null);
        setPoolError(describePoolError(status.lastError, stale));
      } catch (error) {
        if (cancelled) return;
        setPoolStatus(null);
        setAutoServer(null);
        setPoolError(error instanceof Error ? error.message : "Unable to load VLESS pool status");
      } finally {
        if (!cancelled) {
          setPoolLoading(false);
          timer = window.setTimeout(loadPool, 20_000);
        }
      }
    };
    void loadPool();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!autoServer?.server.uri) {
      setVlessQr("");
      return () => { active = false; };
    }
    QRCode.toDataURL(autoServer.server.uri, { width: 180, margin: 1, color: { dark: "#07111f", light: "#ffffff" } })
      .then((value) => { if (active) setVlessQr(value); })
      .catch(() => { if (active) setVlessQr(""); });
    return () => { active = false; };
  }, [autoServer?.server.uri]);

  useEffect(() => {
    let active = true;
    if (!autoServer || !poolStatus?.verifiedCount) {
      setSubscriptionQr("");
      return () => { active = false; };
    }
    const subscriptionUrl = getHappSubscriptionUrl();
    if (!subscriptionUrl) {
      setSubscriptionQr("");
      return () => { active = false; };
    }
    QRCode.toDataURL(subscriptionUrl, { width: 180, margin: 1, color: { dark: "#07111f", light: "#ffffff" } })
      .then((value) => { if (active) setSubscriptionQr(value); })
      .catch(() => { if (active) setSubscriptionQr(""); });
    return () => { active = false; };
  }, [autoServer?.server.uri, poolStatus?.verifiedCount]);

  const copyVless = async () => {
    if (!autoServer) return;
    try {
      await navigator.clipboard.writeText(autoServer.server.uri);
      toast.success("Fastest VLESS link copied");
    } catch {
      toast.error("Clipboard access is unavailable");
    }
  };

  const copySubscription = async () => {
    const subscriptionUrl = getHappSubscriptionUrl();
    if (!autoServer || !poolStatus?.verifiedCount || !subscriptionUrl) {
      if (!subscriptionUrl) toast.error("HAPP subscription URL is not configured");
      return;
    }
    try {
      await navigator.clipboard.writeText(subscriptionUrl);
      toast.success("HAPP subscription URL copied");
    } catch {
      toast.error("Clipboard access is unavailable");
    }
  };

  const openFastest = () => {
    if (!autoServer) return;
    window.location.href = autoServer.server.uri;
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <div className="brand-lockup"><SignalMark /><span>semka<span>vpn</span></span></div>
          <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <div className="workspace-label">Workspace <span className="live-dot" />
        </div>
        <nav className="primary-nav" aria-label="Primary navigation">
          {nav.map(({ label, path, icon: Icon }) => (
            <button key={path} className={`nav-item ${activePath === path ? "nav-active" : ""}`} onClick={() => { setActivePath(path); setMobileNav(false); }}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>{activePath === path && <span className="nav-arrow"><ChevronRight size={14} /></span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className={`nav-item ${activePath === "/admin" ? "nav-active" : ""}`} onClick={openAdmin}><SlidersHorizontal size={17} /><span>Admin console</span></button>
          <div className="operator-card"><div className="avatar">T</div><div><strong>Operator</strong><small>Workspace owner</small></div><ChevronRight size={15} /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={19} /></button><div className="breadcrumb"><span>SemkaVPN</span><ChevronRight size={14} /><strong>{activeLabel}</strong></div><div className="topbar-actions"><span className="secure-badge"><ShieldCheck size={14} /> Control plane</span><div className="top-avatar">T</div></div></header>
        <div className="content-wrap">
          <section className="page-heading"><div><p className="eyebrow">{currentDateText}</p><h1>Your connection, under control.</h1><p className="heading-copy">A clear view of your VPN infrastructure and connection state.</p></div><button className="outline-button"><Activity size={16} /> System status <span className="status-dot amber" /></button></section>

          <section className="hero-grid">
            <div className="status-hero"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-top"><div><StatusPill tone={autoServer ? "green" : "amber"}>{autoServer ? "Fastest server selected" : poolLoading ? "Checking VLESS pool" : "No verified servers"}</StatusPill><h2>{autoServer ? "Fastest node ready" : poolLoading ? "Checking server pool" : "No verified server available"}</h2><p>{autoServer ? `${autoServer.server.label} · ${autoServer.server.country} · ${autoServer.server.latencyMs} ms` : poolError ?? "No server has passed the real VLESS tunnel check yet."}</p></div><div className="signal-orb"><Signal size={25} /></div></div><div className="hero-divider" /><div className="hero-meta"><div><span>Fastest server</span><strong>{autoServer?.server.label ?? "—"}</strong></div><div><span>Last pool refresh</span><strong>{lastRefreshText}</strong></div><div><span>Protocol</span><strong>VLESS <small>only</small></strong></div></div><button className="primary-button" disabled={!autoServer} onClick={openFastest}><Zap size={16} fill="currentColor" /> Open fastest in HAPP <ArrowUpRight size={15} /></button></div>
            <div className="side-stack"><div className="metric-card"><div className="card-label"><span>Passed Xray checks</span><span className="label-icon"><Globe2 size={15} /></span></div><div className="metric-value">{poolStatus?.probePassedCount ?? poolStatus?.verifiedCount ?? 0} <small>/ {poolStatus?.probeCandidateCount ?? poolStatus?.geolocatedCount ?? poolStatus?.candidateCount ?? 0}</small></div><p className="metric-note"><CircleAlert size={14} /> {poolStatus?.geolocatedCount ?? 0} passed geo filter{poolStatus?.verificationRate !== undefined ? ` · ${Math.round(poolStatus.verificationRate * 100)}% pass rate; must exceed ${Math.round((poolStatus.minimumVerificationRate ?? 0.5) * 100)}%` : ""}{poolStatus?.registeredServerCount ? ` · ${poolStatus.registeredVerifiedCount ?? 0} registered verified` : ""}</p></div><div className="metric-card"><div className="card-label"><span>Auto-selection</span><span className="label-icon"><Clock3 size={15} /></span></div><div className="metric-value metric-text">60 <small>min interval</small></div><p className="metric-note"><span className="mini-dot amber" /> Updates after every completed refresh</p></div></div>
          </section>

          <section className="activity-card" style={{ marginTop: 20 }}>
            <div className="card-heading">
              <div><p className="eyebrow">FEED SOURCES</p><h3>VLESS source diagnostics</h3></div>
              <StatusPill tone={poolStatus?.stale ? "amber" : poolStatus?.enabledSourceCount ? "green" : "muted"}>
                {poolStatus ? `${poolStatus.enabledSourceCount} / ${poolStatus.sourceCount} enabled` : "Loading"}
              </StatusPill>
            </div>
            <p className="wallet-warning" style={{ marginTop: 8 }}>
              {poolStatus
                ? `${poolStatus.fetchedSourceCount} feeds fetched · ${poolStatus.linksFound ?? poolStatus.candidateCount} links found · ${poolStatus.parsedCount ?? poolStatus.candidateCount} parsed · ${poolStatus.duplicateCount ?? 0} duplicates · ${poolStatus.parseRejectedCount ?? 0} parse rejects · ${poolStatus.rejectedCount} total rejected · ${poolStatus.verifiedCount} verified · next check: ${nextRefreshText}${poolStatus.lastRefreshDurationMs ? ` · last cycle: ${poolStatus.lastRefreshDurationMs} ms` : ""}${poolStatus.consecutiveFailures ? ` · retry failures: ${poolStatus.consecutiveFailures}` : ""}${poolStatus.stale && poolStatus.lastKnownVerifiedCount ? ` · last known verified: ${poolStatus.lastKnownVerifiedCount}` : ""}${poolStatus.persistenceEnabled === false ? " · persistence disabled" : ""}`
                : poolError ?? "Waiting for the backend status endpoint."}
              {poolStatus?.stale ? " · Pool snapshot is stale; no nodes are served." : ""}
            </p>
            {poolStatus?.lastError === "no_eligible_inputs" && (
              <p className="wallet-warning" style={{ marginTop: 8 }}>
                No eligible authorized feed or registered server is configured. Add an operator-approved VLESS source before a pool can be tested.
              </p>
            )}
            <p className="wallet-warning" style={{ marginTop: 8 }}>
              Xray checks run from hosted GitHub Actions, not from your ISP or device. A passing check does not guarantee connectivity from Russia or your mobile network.
            </p>
            <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
              {poolStatus?.sourceDiagnostics.map((source) => (
                <div key={source.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "10px 0", borderTop: "1px solid rgba(148, 163, 184, 0.14)" }}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: 13 }}>{source.id}</strong>
                    <span style={{ display: "block", marginTop: 4, overflowWrap: "anywhere" }}>
                      {`${source.linksFound ?? source.candidateCount} links found · ${source.parsedCount ?? source.candidateCount} parsed · ${source.duplicateCount ?? 0} duplicates · ${source.parseRejectedCount ?? 0} parse rejected · ${source.rejectedCount} total rejected · ${source.geolocatedCount} passed GeoIP · ${source.verifiedCount} verified · ${source.regionRejectedCount} region-blocked · ${source.geoErrorCount} GeoIP errors · ${source.verificationFailedCount} Xray failures${source.reason ? ` · ${source.reason}` : ""}`}
                    </span>
                    {Object.keys(source.parseRejectionReasons ?? {}).length > 0 && (
                      <span style={{ display: "block", marginTop: 4, overflowWrap: "anywhere", opacity: 0.8 }}>
                        Parse rejection reasons: {Object.entries(source.parseRejectionReasons ?? {}).map(([reason, count]) => `${reason} × ${count}`).join(", ")}
                      </span>
                    )}
                    <span style={{ display: "block", marginTop: 4, overflowWrap: "anywhere", opacity: 0.8 }}>
                      {`Access basis: ${source.publicAccessBasis === "operator-consent" ? "operator consent" : source.publicAccessBasis === "publisher-public-share" ? "publisher public-share statement" : "not authorized"}${source.attribution ? ` · Attribution: ${source.attribution}` : ""}`}
                    </span>
                    {source.trustWarning && (
                      <span className="wallet-warning" style={{ display: "block", marginTop: 5, overflowWrap: "anywhere" }}>
                        Trust warning: {source.trustWarning}
                      </span>
                    )}
                  </div>
                  <StatusPill tone={source.state === "disabled" ? "muted" : source.verifiedCount > 0 ? "green" : "amber"}>
                    {source.state.replace("_", " ")}
                  </StatusPill>
                </div>
              ))}
              {!poolStatus?.sourceDiagnostics.length && (
                <span>{poolStatus ? "No feed sources are configured." : "Source diagnostics are unavailable until the backend responds."}</span>
              )}
            </div>
          </section>

          <section className="section-header"><div><p className="eyebrow">OPERATIONS</p><h3>What needs your attention</h3></div><span className="section-count">2 items</span></section>
          <section className="attention-grid"><div className="attention-card attention-amber"><div className="attention-icon"><KeyRound size={18} /></div><div><h4>Contribute an approved server</h4><p>Help grow the verified pool by offering a VLESS node you own or are authorized to operate. Permission evidence is reviewed before any active check; never post UUIDs or private keys publicly.</p><a className="text-button" href={VOLUNTEER_SERVER_ISSUE_URL} target="_blank" rel="noopener noreferrer">Offer a volunteer node <ArrowUpRight size={14} /></a></div></div><div className="attention-card"><div className="attention-icon attention-icon-muted"><WalletCards size={18} /></div><div><h4>Wallet configured · TON</h4><p>Public address is ready. Automatic payment confirmation is not configured yet.</p><button className="text-button" onClick={copyWallet}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy address</>}</button></div></div></section>

          <section className="lower-grid"><div className="activity-card"><div className="card-heading"><div><p className="eyebrow">AUTO SERVER</p><h3>Fastest verified VLESS node</h3></div><StatusPill tone={autoServer ? "green" : "muted"}>{autoServer ? `${autoServer.server.latencyMs} ms` : "Unavailable"}</StatusPill></div><div className="empty-state"><div className="empty-icon"><ScanLine size={20} /></div><strong>{autoServer ? autoServer.server.label : poolLoading ? "Checking server pool…" : "No VLESS configuration yet"}</strong><span>{autoServer ? `${autoServer.server.country} · ${poolStatus?.verifiedCount ?? 0} verified servers · selected automatically by measured latency.` : "Only real Xray-verified VLESS nodes are shown here. The first server is always the fastest."}</span>{vlessQr && <img src={vlessQr} alt="Fastest VLESS server QR code" style={{ width: 144, height: 144, borderRadius: 12, marginTop: 16, background: "#ffffff" }} />}
            {subscriptionQr && (
              <div style={{ display: "grid", justifyItems: "center", gap: 8, marginTop: 18, maxWidth: 280, textAlign: "center" }}>
                <strong>HAPP subscription QR</strong>
                <img src={subscriptionQr} alt="HAPP QR code for the auto-updating VLESS subscription" style={{ width: 144, height: 144, borderRadius: 12, background: "#ffffff" }} />
                <span>Scan in HAPP to import the full pool. Refresh the subscription in HAPP to receive later server updates.</span>
                <a href={`happ://add/${getHappSubscriptionUrl()}`}>Open in HAPP on this device</a>
              </div>
            )}
            {autoServer && <p className="wallet-warning" style={{ marginTop: 12 }}>Xray verification confirms connectivity, not operator trust. Only import nodes from operators you trust.</p>}<div className="vless-actions"><button className="secondary-button" disabled={!autoServer} onClick={copyVless}><Copy size={14} /> Copy fastest link</button><button className="secondary-button" disabled={!autoServer} onClick={openFastest}><ArrowUpRight size={14} /> Open in client</button><button className="secondary-button" disabled={!autoServer || !poolStatus?.verifiedCount} onClick={copySubscription}><Network size={14} /> Copy HAPP subscription</button><button className="secondary-button" disabled={!autoServer || !vlessQr} onClick={() => toast.info("Scan the QR code with a VLESS-compatible client.")}><QrCode size={14} /> Get QR</button></div></div></div><div className="activity-card wallet-card"><div><p className="eyebrow">PAYMENT WALLET · TON</p><h3>Send only to this address</h3></div><div className="wallet-content">{walletQr ? <img className="wallet-qr" src={walletQr} alt="TON payment wallet QR code" /> : <div className="wallet-qr wallet-qr-loading"><QrCode size={28} /></div>}<div className="wallet-details"><StatusPill tone="green">TON · UQ format</StatusPill><code>{PAYMENT_WALLET_ADDRESS}</code><button className="text-button" onClick={copyWallet}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy address</>}</button></div></div><p className="wallet-warning">Payment remains pending until a real TON transaction verifier confirms it.</p></div></section>
          <footer><span><SignalMark small /> SemkaVPN control plane</span><span>UTC · Honest infrastructure by default</span></footer>
        </div>
      </main>
    </div>
  );
}
