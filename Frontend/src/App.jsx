import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, Bell, Check, CheckCheck, ChevronDown,
  ChevronRight, CircleAlert, Clock3, Download, FileText, Filter, Inbox, Layers3,
  LoaderCircle, Mail, Menu, MoreHorizontal, Plus, Search, Send, ShieldCheck,
  Sparkles, Timer, X,
} from "lucide-react";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const SCENARIOS = [
  {
    customer: "Apex Treasury Group",
    contact: "Jordan Lee",
    channel: "Email",
    subject: "URGENT: $1.8M payout batch missing ahead of market close",
    message: "Our treasury payout batch is still showing as processing and the funds have not reached our recipients. This is the second delay this month and our CFO is asking for an update. If this isn't fixed before market close we will need to review our contract. Please escalate immediately.",
  },
  {
    customer: "Harborline Bank",
    contact: "Nina Patel",
    channel: "Support portal",
    subject: "Payment API returning intermittent 504 responses",
    message: "We have seen intermittent 504 responses on the payment initiation API for about 20 minutes. Our retry queue is growing and merchants are asking about delayed payments. Can you confirm if there is an incident?",
  },
  {
    customer: "Lumen Commerce",
    contact: "Chris Morgan",
    channel: "Email",
    subject: "Question about two pending ledger export entries",
    message: "Could someone help explain two entries marked pending in yesterday's ledger export? The totals look right and this is not blocking today's reconciliation. No rush, thank you.",
  },
];

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}/api${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${response.status})`);
  }
  return response;
}

function timeRemaining(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Overdue";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${minutes}m ${Math.floor((ms % 60000) / 1000)}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatAge(iso) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m ago`;
}

function Sentiment({ value }) {
  const cls = value === "Critical" ? "critical" : value === "Urgent" ? "urgent" : "routine";
  const Icon = value === "Critical" ? CircleAlert : value === "Urgent" ? ArrowUpRight : Check;
  return <span className={`sentiment ${cls}`}><Icon size={12} strokeWidth={2.5} />{value}</span>;
}

function RiskMeter({ score }) {
  const color = score >= 80 ? "risk-high" : score >= 55 ? "risk-mid" : "risk-low";
  return <div className="risk-wrap"><div className={`risk-track ${color}`}><span style={{ width: `${score}%` }} /></div><b className={color}>{score}</b></div>;
}

function App() {
  const [tickets, setTickets] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [filter, setFilter] = useState("All tickets");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showSimulator, setShowSimulator] = useState(false);
  const [draft, setDraft] = useState("");
  const [scenario, setScenario] = useState(0);
  const [now, setNow] = useState(Date.now());

  const loadTickets = useCallback(async () => {
    try {
      const response = await request("/tickets");
      const data = await response.json();
      setTickets(data.tickets);
      setSelectedId((current) => current && data.tickets.some((ticket) => ticket.id === current) ? current : data.tickets[0]?.id ?? null);
      setError("");
    } catch (err) {
      setError(`Could not connect to AutoOps API: ${err.message}. Start the backend at localhost:8000 and refresh.`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadTickets(); }, [loadTickets]);
  useEffect(() => {
    const timer = window.setInterval(loadTickets, 15000);
    return () => window.clearInterval(timer);
  }, [loadTickets]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 3800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const activeTickets = useMemo(() => tickets.filter((ticket) => ticket.status !== "Resolved"), [tickets]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tickets.filter((ticket) => {
      const matchesFilter = filter === "All tickets" || (filter === "Open" || filter === "Resolved" ? ticket.status === filter : ticket.sentiment === filter);
      const haystack = `${ticket.id} ${ticket.customer} ${ticket.contact} ${ticket.subject} ${ticket.root_cause}`.toLowerCase();
      return matchesFilter && (!query || haystack.includes(query));
    });
  }, [tickets, filter, search]);
  const selected = tickets.find((ticket) => ticket.id === selectedId) || null;
  const criticalCount = activeTickets.filter((ticket) => ticket.sentiment === "Critical").length;
  const resolvedCount = tickets.filter((ticket) => ticket.status === "Resolved").length;
  const responseDurations = tickets
    .filter((ticket) => ticket.dispatched_at)
    .map((ticket) => new Date(ticket.dispatched_at).getTime() - new Date(ticket.received_at).getTime())
    .filter((duration) => duration >= 0);
  const avgResponseTime = responseDurations.length
    ? `${Math.max(1, Math.round(responseDurations.reduce((sum, duration) => sum + duration, 0) / responseDurations.length / 60000))}m`
    : "—";
  const resolutionRate = tickets.length ? Math.round((resolvedCount / tickets.length) * 100) : 0;
  const preventable = tickets.filter((ticket) => ticket.risk_score >= 70 && ticket.status === "Resolved").length;

  useEffect(() => {
    if (selected) setDraft(selected.draft_response || "");
  }, [selectedId, selected?.draft_response]);

  const updateTicket = (updated) => setTickets((current) => current.map((ticket) => ticket.id === updated.id ? updated : ticket));
  const simulate = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const response = await request("/tickets", {
        method: "POST",
        body: JSON.stringify({
          customer: form.get("customer"),
          contact: form.get("contact"),
          channel: form.get("channel"),
          subject: form.get("subject"),
          message: form.get("message"),
        }),
      });
      const ticket = await response.json();
      setTickets((current) => [ticket, ...current]);
      setSelectedId(ticket.id);
      setFilter("All tickets");
      setSearch("");
      setShowSimulator(false);
      setNotice(`Ticket ${ticket.id} triaged and added to the live queue`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const dispatch = async () => {
    if (!selected || !draft.trim()) return;
    setBusy(true);
    try {
      const response = await request(`/tickets/${selected.id}/dispatch`, {
        method: "POST",
        body: JSON.stringify({ response: draft }),
      });
      updateTicket(await response.json());
      setNotice(`Response approved and dispatched for ${selected.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const bulkTriage = async () => {
    if (!selectedIds.length) return;
    setBusy(true);
    try {
      const response = await request("/tickets/bulk-triage", {
        method: "POST",
        body: JSON.stringify({ ticket_ids: selectedIds }),
      });
      const data = await response.json();
      setTickets((current) => current.map((ticket) => data.tickets.find((item) => item.id === ticket.id) || ticket));
      setNotice(`${data.total} ticket${data.total === 1 ? "" : "s"} re-triaged successfully`);
      setSelectedIds([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const exportAudit = async () => {
    try {
      const response = await request("/audit.xlsx");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "autoops-sla-escalation-audit.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice("SLA escalation audit downloaded");
    } catch (err) {
      setError(err.message);
    }
  };
  const toggleTicket = (ticketId) => setSelectedIds((current) => current.includes(ticketId) ? current.filter((id) => id !== ticketId) : [...current, ticketId]);
  const allVisibleSelected = filtered.length > 0 && filtered.every((ticket) => selectedIds.includes(ticket.id));

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Activity size={19} strokeWidth={2.4} /></div><span>autoops<span className="brand-period">.</span></span></div>
        <div className="workspace-switch"><div className="workspace-avatar">N</div><div><strong>Northstar Ops</strong><small>Enterprise workspace</small></div><ChevronDown size={15} /></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="primary-nav">
          <a className="nav-item active" href="#queue"><Inbox size={17} /><span>Escalation queue</span><span className="nav-count">{activeTickets.length}</span></a>
          <a className="nav-item" href="#queue" onClick={() => setFilter("Critical")}><CircleAlert size={17} /><span>Critical cases</span></a>
          <a className="nav-item" href="#queue" onClick={() => setFilter("Resolved")}><CheckCheck size={17} /><span>Resolved</span></a>
          <a className="nav-item" href="#audit" onClick={(event) => { event.preventDefault(); exportAudit(); }}><FileText size={17} /><span>Audit & reports</span></a>
        </nav>
        <div className="nav-label team-label">YOUR TEAMS</div>
        <div className="team-row"><i className="team-dot green" />Payments Reliability<span>4</span></div>
        <div className="team-row"><i className="team-dot amber" />Platform Operations<span>2</span></div>
        <div className="team-row"><i className="team-dot blue" />Customer Operations<span>8</span></div>
        <div className="sidebar-bottom">
          <div className="system-card"><div className="system-heading"><span className="pulse-dot" />All systems operational</div><small>Last synced just now</small></div>
          <div className="profile"><div className="profile-avatar">AC</div><div><strong>Alex Chen</strong><small>Operations lead</small></div><MoreHorizontal size={17} /></div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>Escalation queue</strong></div>
          <div className="top-actions"><span className="live-indicator"><i />Live monitoring</span><button className="icon-button notification-button" aria-label="Notifications"><Bell size={17} /><i /></button><div className="top-avatar">AC</div></div>
        </header>
        <div className="content">
          <section className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line" />OPERATIONS OVERVIEW</div><h1>Command center</h1><p className="page-subtitle">Stay ahead of every customer escalation.</p></div>
            <div className="heading-actions"><button className="button button-outline" onClick={exportAudit}><Download size={15} />Export SLA audit</button><button className="button button-primary" onClick={() => setShowSimulator(true)}><Plus size={16} />Simulate incoming</button></div>
          </section>

          {error && <div className="error-banner"><CircleAlert size={16} /><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
          {notice && <div className="toast"><Check size={15} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={14} /></button></div>}

          <section className="metrics-grid" aria-label="Operations KPIs">
            <Metric icon={CircleAlert} label="Critical escalations" value={criticalCount} detail={criticalCount ? "Requires immediate attention" : "No active critical cases"} tone="red" trend={criticalCount ? "Needs focus" : "Looking good"} trendUp={false} />
            <Metric icon={Timer} label="Avg. SLA response time" value={avgResponseTime} detail={responseDurations.length ? `Across ${responseDurations.length} dispatched response${responseDurations.length === 1 ? "" : "s"}` : "No approved responses yet"} tone="blue" trend={responseDurations.length ? "Response performance" : "Awaiting data"} trendUp />
            <Metric icon={ShieldCheck} label="Churn risk prevented" value={preventable} detail="High-risk customers retained" tone="green" trend="This session" trendUp />
            <Metric icon={Sparkles} label="Auto-resolved rate" value={`${resolutionRate}%`} detail={`${resolvedCount} resolved of ${tickets.length} tickets`} tone="violet" trend="Queue performance" trendUp />
          </section>

          <section className="queue-section" id="queue">
            <div className="queue-header">
              <div><div className="queue-title-row"><h2>Live triage queue</h2><span className="live-tag"><i />LIVE</span></div><p>Prioritized by customer impact and SLA urgency</p></div>
              <button className="button button-outline export-mobile" onClick={exportAudit}><Download size={15} />Export audit</button>
            </div>
            <div className="queue-toolbar">
              <div className="filter-tabs">
                {["All tickets", "Open", "Critical", "Urgent", "Routine", "Resolved"].map((item) => <button key={item} className={filter === item ? "filter-tab selected" : "filter-tab"} onClick={() => setFilter(item)}>{item}{item === "All tickets" && <span>{tickets.length}</span>}</button>)}
              </div>
              <div className="queue-tools"><label className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search queue..." aria-label="Search queue" /></label><button className="icon-button filter-button" title="Filter queue"><Filter size={15} /></button></div>
            </div>
            {selectedIds.length > 0 && <div className="bulk-bar"><span>{selectedIds.length} selected</span><button className="button button-small" disabled={busy} onClick={bulkTriage}><Sparkles size={14} />Re-run AI triage</button><button className="clear-selection" onClick={() => setSelectedIds([])}>Clear</button></div>}
            <div className="queue-table-wrap">
              <table className="queue-table">
                <thead><tr><th className="check-col"><input type="checkbox" aria-label="Select visible tickets" checked={allVisibleSelected} onChange={() => setSelectedIds(allVisibleSelected ? selectedIds.filter((id) => !filtered.some((ticket) => ticket.id === id)) : [...new Set([...selectedIds, ...filtered.map((ticket) => ticket.id)])])} /></th><th>Customer / subject</th><th>Churn risk</th><th>Sentiment</th><th>SLA countdown</th><th>Status</th><th aria-label="Open ticket" /></tr></thead>
                <tbody>
                  {loading && <tr><td colSpan="7" className="empty-row"><LoaderCircle className="spin" size={18} />Loading live queue…</td></tr>}
                  {!loading && filtered.map((ticket) => <tr key={ticket.id} className={`${selectedId === ticket.id ? "row-selected " : ""}${ticket.status === "Resolved" ? "row-resolved" : ""}`} onClick={() => setSelectedId(ticket.id)}>
                    <td className="check-col" onClick={(event) => event.stopPropagation()}><input type="checkbox" checked={selectedIds.includes(ticket.id)} onChange={() => toggleTicket(ticket.id)} aria-label={`Select ${ticket.id}`} /></td>
                    <td><div className="ticket-cell"><div className={`customer-avatar avatar-${ticket.customer.length % 5}`}>{ticket.customer.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div><div className="ticket-copy"><div className="customer-line"><strong>{ticket.customer}</strong><span>{ticket.id}</span></div><div className="ticket-subject">{ticket.subject}</div><div className="ticket-meta"><span><Mail size={11} />{ticket.channel}</span><span>{formatAge(ticket.received_at)}</span></div></div></div></td>
                    <td><RiskMeter score={ticket.risk_score} /></td>
                    <td><Sentiment value={ticket.sentiment} /></td>
                    <td><div className={`sla ${new Date(ticket.sla_due_at).getTime() < now ? "sla-late" : ticket.sentiment === "Critical" ? "sla-urgent" : ""}`}><Clock3 size={13} /><span>{timeRemaining(ticket.sla_due_at)}</span></div></td>
                    <td><span className={`status-pill ${ticket.status === "Resolved" ? "status-resolved" : "status-open"}`}><i />{ticket.status}</span></td>
                    <td><button className="row-chevron" aria-label={`View ${ticket.id}`}><ChevronRight size={16} /></button></td>
                  </tr>)}
                  {!loading && filtered.length === 0 && <tr><td colSpan="7" className="empty-row"><Inbox size={18} />No tickets match this view.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{tickets.length}</strong> tickets</span><span><i className="footer-live-dot" />Queue updates in real time</span></div>
          </section>
          <footer className="page-footer"><span>AutoOps Intelligence <span>·</span> v1.0</span><span>Customer operations, in control.</span></footer>
        </div>
      </main>

      <aside className={`action-drawer ${selected ? "drawer-open" : ""}`}>
        <div className="drawer-header"><div><div className="drawer-eyebrow"><Sparkles size={13} />AI AGENT BRIEFING</div><h2>Action center</h2></div><button className="icon-button drawer-close" aria-label="Close action center" onClick={() => setSelectedId(null)}><X size={17} /></button></div>
        {selected ? <div className="drawer-content">
          <div className="drawer-ticket-top"><div className="ticket-id">{selected.id}<span className={`status-pill ${selected.status === "Resolved" ? "status-resolved" : "status-open"}`}><i />{selected.status}</span></div><Sentiment value={selected.sentiment} /></div>
          <h3 className="drawer-subject">{selected.subject}</h3>
          <div className="drawer-customer"><div className="customer-avatar avatar-2">{selected.customer.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div><div><strong>{selected.customer}</strong><span>{selected.contact} · {selected.channel}</span></div></div>
          <div className="message-preview"><div className="mini-label">CUSTOMER MESSAGE</div><p>{selected.message}</p><span>{formatAge(selected.received_at)}</span></div>
          <div className="drawer-sla-card"><div className="sla-icon"><Clock3 size={15} /></div><div><strong>SLA response due</strong><span>{new Date(selected.sla_due_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} local time</span></div><b className={new Date(selected.sla_due_at).getTime() < now ? "text-danger" : ""}>{timeRemaining(selected.sla_due_at)}</b></div>
          <div className="section-rule" />
          <div className="insight-title"><span>AGENT ANALYSIS</span><span className="confidence"><span />{selected.ai_source === "Gemini" ? "Gemini AI" : "Rules engine"}</span></div>
          <div className="analysis-grid"><div className="analysis-item"><span>Root-cause classification</span><strong><Layers3 size={14} />{selected.root_cause}</strong></div><div className="analysis-item"><span>Recommended team owner</span><strong><div className="owner-avatar">{selected.team_owner.split(/\s+/).map((part) => part[0]).slice(0, 2).join("")}</div>{selected.team_owner}<ChevronDown size={14} /></strong></div></div>
          <div className="risk-summary"><div><span>Churn risk score</span><strong>{selected.risk_score}<small>/100</small></strong></div><RiskMeter score={selected.risk_score} /></div>
          <div className="section-rule" />
          <div className="draft-heading"><div><span className="draft-icon"><Sparkles size={13} /></span><strong>Executive response</strong></div><span>AI DRAFT</span></div>
          <textarea className="response-editor" value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Edit AI drafted executive response" disabled={selected.status === "Resolved"} />
          {selected.status === "Resolved" && selected.dispatched_response && <div className="sent-confirmation"><CheckCircleIcon />Dispatched {selected.dispatched_at ? new Date(selected.dispatched_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}</div>}
          <div className="dispatch-note"><ShieldCheck size={13} />Review before sending. You stay in control.</div>
          <button className="dispatch-button" onClick={dispatch} disabled={busy || selected.status === "Resolved" || !draft.trim()}>{busy ? <LoaderCircle className="spin" size={16} /> : selected.status === "Resolved" ? <Check size={16} /> : <Send size={15} />}{selected.status === "Resolved" ? "Response dispatched" : "Approve & dispatch"}{selected.status !== "Resolved" && <ArrowUpRight size={15} />}</button>
          <div className="drawer-bottom-note">AI-generated insight may need review <span>·</span> Activity is logged</div>
        </div> : <div className="drawer-empty"><Sparkles size={25} /><strong>Select a ticket to review</strong><p>AI analysis, recommended ownership, and a response draft will appear here.</p></div>}
      </aside>

      {showSimulator && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowSimulator(false); }}>
        <form className="simulator-modal" onSubmit={simulate}>
          <div className="modal-header"><div className="modal-icon"><Sparkles size={18} /></div><div><h2>Simulate incoming ticket</h2><p>Test real-time AI triage with a customer scenario.</p></div><button type="button" className="icon-button" aria-label="Close modal" onClick={() => setShowSimulator(false)}><X size={17} /></button></div>
          <label className="scenario-label">LOAD A SAMPLE SCENARIO</label><div className="scenario-picker">{SCENARIOS.map((item, index) => <button type="button" key={item.customer} className={`scenario-option ${scenario === index ? "scenario-active" : ""}`} onClick={() => setScenario(index)}><span className={`scenario-dot scenario-${index}`} />{item.customer}<ChevronRight size={14} /></button>)}</div>
          <div className="form-grid"><label>Company / customer<input name="customer" required defaultValue={SCENARIOS[scenario].customer} key={`customer-${scenario}`} /></label><label>Contact name<input name="contact" required defaultValue={SCENARIOS[scenario].contact} key={`contact-${scenario}`} /></label><label>Channel<select name="channel" defaultValue={SCENARIOS[scenario].channel} key={`channel-${scenario}`}><option>Email</option><option>Support portal</option><option>Phone</option><option>Chat</option></select></label><label>Subject<input name="subject" required defaultValue={SCENARIOS[scenario].subject} key={`subject-${scenario}`} /></label></div>
          <label className="message-label">CUSTOMER MESSAGE<textarea name="message" rows="5" required defaultValue={SCENARIOS[scenario].message} key={`message-${scenario}`} /></label>
          <div className="modal-footer"><span><ShieldCheck size={14} />No external message is sent until approved.</span><button type="button" className="button button-outline" onClick={() => setShowSimulator(false)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}Analyze & triage</button></div>
        </form>
      </div>}
    </div>
  );
}

function Metric({ icon: Icon, label, value, detail, tone, trend, trendUp }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={17} /></div><div className="metric-trend">{trendUp ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{trend}</div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-detail">{detail}</div></article>;
}

function CheckCircleIcon() {
  return <span className="check-circle"><Check size={11} /></span>;
}

export default App;
