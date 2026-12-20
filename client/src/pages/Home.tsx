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

function SignalMark({ small = false }: { small?: boolean }) {
  return (
    <div className={`signal-mark ${small ? "signal-mark-small" : ""}`} aria-hidden="true">
      <span /><span /><span />
    </div>
  );
}

function StatusPill({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "amber" | "green" }) {
  return <span className={`status-pill status-${tone}`}><i />{children}</span>;
}

export default function Home() {
  const [activePath, setActivePath] = useState("/");
  const [mobileNav, setMobileNav] = useState(false);
  const [copied, setCopied] = useState(false);
  const [walletQr, setWalletQr] = useState("");
  const activeLabel = useMemo(() => nav.find((item) => item.path === activePath)?.label ?? "Overview", [activePath]);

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
          <button className={`nav-item ${activePath === "/admin" ? "nav-active" : ""}`} onClick={() => setActivePath("/admin")}><SlidersHorizontal size={17} /><span>Admin console</span></button>
          <div className="operator-card"><div className="avatar">T</div><div><strong>Operator</strong><small>Workspace owner</small></div><ChevronRight size={15} /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={19} /></button><div className="breadcrumb"><span>SemkaVPN</span><ChevronRight size={14} /><strong>{activeLabel}</strong></div><div className="topbar-actions"><span className="secure-badge"><ShieldCheck size={14} /> Control plane</span><div className="top-avatar">T</div></div></header>
        <div className="content-wrap">
          <section className="page-heading"><div><p className="eyebrow">SUNDAY · 20 DECEMBER 2026</p><h1>Your connection, under control.</h1><p className="heading-copy">A clear view of your VPN infrastructure and connection state.</p></div><button className="outline-button"><Activity size={16} /> System status <span className="status-dot amber" /></button></section>

          <section className="hero-grid">
            <div className="status-hero"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-top"><div><StatusPill tone="amber">Setup required</StatusPill><h2>No active connection</h2><p>Connect a real VLESS node to begin.</p></div><div className="signal-orb"><Signal size={25} /></div></div><div className="hero-divider" /><div className="hero-meta"><div><span>Current server</span><strong>—</strong></div><div><span>Next rotation</span><strong>Not scheduled</strong></div><div><span>Protocol</span><strong>VLESS <small>only</small></strong></div></div><button className="primary-button" onClick={() => toast.info("No VLESS nodes are configured yet", { description: "Add a real VLESS node in Admin console to enable connections." })}><Zap size={16} fill="currentColor" /> Connect VPN <ArrowUpRight size={15} /></button></div>
            <div className="side-stack"><div className="metric-card"><div className="card-label"><span>Available nodes</span><span className="label-icon"><Globe2 size={15} /></span></div><div className="metric-value">0 <small>/ 0</small></div><p className="metric-note"><CircleAlert size={14} /> No production nodes connected</p></div><div className="metric-card"><div className="card-label"><span>Rotation engine</span><span className="label-icon"><Clock3 size={15} /></span></div><div className="metric-value metric-text">60 <small>min interval</small></div><p className="metric-note"><span className="mini-dot amber" /> Waiting for first healthy node</p></div></div>
          </section>

          <section className="section-header"><div><p className="eyebrow">OPERATIONS</p><h3>What needs your attention</h3></div><span className="section-count">2 items</span></section>
          <section className="attention-grid"><div className="attention-card attention-amber"><div className="attention-icon"><KeyRound size={18} /></div><div><h4>Connect your first node</h4><p>VLESS endpoint, UUID, transport, and TLS/Reality settings are required before issuing a client configuration.</p><button className="text-button" onClick={() => setActivePath("/admin")}>Open VLESS setup <ArrowUpRight size={14} /></button></div></div><div className="attention-card"><div className="attention-icon attention-icon-muted"><WalletCards size={18} /></div><div><h4>Wallet configured · TON</h4><p>Public address is ready. Automatic payment confirmation is not configured yet.</p><button className="text-button" onClick={copyWallet}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy address</>}</button></div></div></section>

          <section className="lower-grid"><div className="activity-card"><div className="card-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h3>Rotation history</h3></div><button className="icon-button"><ArrowUpRight size={16} /></button></div><div className="empty-state"><div className="empty-icon"><ScanLine size={20} /></div><strong>No VLESS configuration yet</strong><span>Add a healthy node to enable links, subscription, and QR import.</span><div className="vless-actions"><button className="secondary-button" disabled><Copy size={14} /> Copy VLESS link</button><button className="secondary-button" disabled><Copy size={14} /> Copy config</button><button className="secondary-button" disabled><ArrowUpRight size={14} /> Open in client</button><button className="secondary-button" disabled><QrCode size={14} /> Get QR</button><button className="secondary-button" disabled><Network size={14} /> Get subscription</button></div></div></div><div className="activity-card wallet-card"><div><p className="eyebrow">PAYMENT WALLET · TON</p><h3>Send only to this address</h3></div><div className="wallet-content">{walletQr ? <img className="wallet-qr" src={walletQr} alt="TON payment wallet QR code" /> : <div className="wallet-qr wallet-qr-loading"><QrCode size={28} /></div>}<div className="wallet-details"><StatusPill tone="green">TON · UQ format</StatusPill><code>{PAYMENT_WALLET_ADDRESS}</code><button className="text-button" onClick={copyWallet}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy address</>}</button></div></div><p className="wallet-warning">Payment remains pending until a real TON transaction verifier confirms it.</p></div></section>
          <footer><span><SignalMark small /> SemkaVPN control plane</span><span>UTC · Honest infrastructure by default</span></footer>
        </div>
      </main>
    </div>
  );
}
