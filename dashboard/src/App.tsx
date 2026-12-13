// dashboard/src/App.tsx
import React, { useState, useEffect } from "react";
import { MetricsBar } from "./components/MetricsBar";
import { EventTable } from "./components/EventTable";
import { EventDetail } from "./components/EventDetail";
import { Filters } from "./components/Filters";
import { Pagination } from "./components/Pagination";
import { ChartsBar } from "./components/ChartsBar";
import { ReplayMode } from "./components/ReplayMode";
import { TestEventsButton } from "./components/TestEventsButton";
import { useEvents, useMetrics, useCharts } from "./hooks/useEvents";
import { demoMode } from "./lib/client";
import { Event, connect, signOut } from "./lib/api";

const globalStyles = `
  @media (max-width: 730px) {
    nav { flex-wrap: wrap; height: auto !important; padding: 10px 14px !important; gap: 10px; }
    nav > div { width: 100%; justify-content: space-between; }
    nav .brand-tag { display: none; }
    nav .send-log { left: 0; right: auto !important; }
    nav button { padding-inline: 8px !important; }
    main { padding: 16px 12px !important; }
  }
  @media (max-width: 380px) {
    nav .demo-tag { position: absolute; left: 50%; top: 100%; transform: translateX(-50%); }
  }
  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }
  @keyframes slideIn {
    from { opacity: 0; transform: translateY(-8px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: #0d1117; }
  ::-webkit-scrollbar-thumb { background: #30363d; border-radius: 3px; }
  ::-webkit-scrollbar-thumb:hover { background: #484f58; }
`;

type DashboardMode = "live" | "replay";

export default function App() {
  const [connected, setConnected] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (demoMode || connected) return <Dashboard />;

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("token") as HTMLInputElement;
    setPending(true);
    setError("");
    try {
      await connect(input.value.trim());
      setConnected(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect.");
    } finally {
      input.value = "";
      setPending(false);
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
      <form method="post" onSubmit={login} style={{
        width: "100%", maxWidth: 408, padding: 28, background: "#0d1117",
        border: "1px solid #30363d", borderRadius: 12, display: "grid", gap: 16,
      }}>
        <Logo />
        <h1 style={{ fontSize: 21, marginTop: 10 }}>Connect to your event stream</h1>
        <p style={{ color: "#8b949e", lineHeight: 1.5, fontSize: 14 }}>
          Enter your API key to view and manage its events. Refreshing this page signs you out.
        </p>
        <label htmlFor="token" style={{ fontSize: 14 }}>API key</label>
        <input type="password" id="token" name="token" required autoComplete="off"
          spellCheck={false} disabled={pending} style={{
            background: "#161b22", border: "1px solid #30363d", color: "#e1e4e8",
            borderRadius: 6, padding: 12, width: "100%", fontSize: 16,
          }} />
        {error && <p role="alert" style={{ color: "#f85149", fontSize: 14 }}>{error}</p>}
        <button disabled={pending} style={{
          background: "#238636", color: "white", padding: 12, border: 0, borderRadius: 6,
          fontWeight: 600, cursor: pending ? "wait" : "pointer",
        }}>{pending ? "Connecting…" : "Connect"}</button>
        <div style={{ display: "flex", alignItems: "center", gap: 12, color: "#8b949e", fontSize: 12 }}>
          <span style={{ height: 1, background: "#30363d", flex: 1 }} />or
          <span style={{ height: 1, background: "#30363d", flex: 1 }} />
        </div>
        <a href="?demo=true" style={{
          display: "block", textAlign: "center", textDecoration: "none", fontSize: 14,
          color: "#79c0ff", background: "#122035", border: "1px solid #305a86",
          borderRadius: 6, fontWeight: 600, padding: 12,
        }}>▶ Explore Demo Mode</a>
        <p style={{ color: "#8b949e", textAlign: "center", fontSize: 13, lineHeight: 1.5 }}>
          Try simulated events in your browser. No API key required.
        </p>
      </form>
    </main>
  );
}

function SignOut() {
  if (demoMode) return <a href={window.location.pathname} style={{
    fontSize: 13, fontWeight: 600, color: "#e1e4e8", textDecoration: "none",
    padding: "6px 12px", borderRadius: 6, border: "1px solid #30363d",
  }}>Exit Demo</a>;
  return <button onClick={signOut} style={{
    padding: "6px 12px", borderRadius: 6, color: "#c9d1d9", background: "#161b22",
    border: "1px solid #30363d", cursor: "pointer", whiteSpace: "nowrap",
  }}>Sign out</button>;
}

function Dashboard() {
  const [mode, setMode] = useState<DashboardMode>("live");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [chartWindow, setChartWindow] = useState(60);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const { events, total, page, pageSize, loading, error, goToPage, retry, replay, refresh } =
    useEvents({
      status: statusFilter || undefined,
      type: typeFilter || undefined,
      autoRefresh: mode === "live" && autoRefresh,
    });

  const { metrics, loading: metricsLoading, refresh: refreshMetrics } = useMetrics(mode === "live" && autoRefresh);
  const { data: chartData, loading: chartLoading, refresh: refreshCharts } = useCharts(chartWindow, mode === "live" && autoRefresh);

  useEffect(() => {
    if (!loading) setLastRefreshed(new Date());
  }, [loading, events]);

  const refreshAll = () => {
    refresh();
    if (demoMode) {
      refreshMetrics();
      refreshCharts();
    }
  };

  const handleRetry = async (id: string) => {
    try { await retry(id); } catch (e) { console.error("Retry failed:", e); }
  };

  const handleReplay = async (id: string) => {
    const result = await replay(id);
    return result;
  };

  if (mode === "replay") {
    return (
      <>
        <style>{globalStyles}</style>
        <div style={{ minHeight: "100vh", background: "#0f1117" }}>
          <nav style={{
            borderBottom: "1px solid #21262d", padding: "0 24px",
            height: 56, display: "flex", alignItems: "center",
            justifyContent: "space-between", background: "#0d1117",
            position: "sticky", top: 0, zIndex: 30,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Logo />
              <ModeToggle mode={mode} onChange={setMode} />
            </div>
            <SignOut />
          </nav>
          <main style={{ padding: "24px", maxWidth: 1280, margin: "0 auto" }}>
            <ReplayMode
              events={events}
              onExit={() => setMode("live")}
            />
          </main>
        </div>
      </>
    );
  }

  return (
    <>
      <style>{globalStyles}</style>
      <div style={{ minHeight: "100vh", background: "#0f1117" }}>

        {/* Nav */}
        <nav style={{
          borderBottom: "1px solid #21262d", padding: "0 24px",
          height: 56, display: "flex", alignItems: "center",
          justifyContent: "space-between", position: "sticky",
          top: 0, background: "#0d1117", zIndex: 30,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Logo />
            <ModeToggle mode={mode} onChange={setMode} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <TestEventsButton onDone={refreshAll} />
            <SignOut />
          </div>
        </nav>

        <main style={{ padding: "24px", maxWidth: 1280, margin: "0 auto" }}>
          <div style={{ marginBottom: 24 }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: "#e1e4e8", marginBottom: 4 }}>
              Event Stream
            </h1>
            <p style={{ fontSize: 14, color: "#8b949e" }}>
              {demoMode
                ? "Simulated events run only in this tab. Send a batch or retry a failed event. Refresh to reset."
                : "Events for the connected API key."}
            </p>
          </div>

          {/* Metrics */}
          <MetricsBar metrics={metrics} loading={metricsLoading} />

          {/* Charts */}
          <ChartsBar
            data={chartData}
            loading={chartLoading}
            window={chartWindow}
            onWindowChange={setChartWindow}
          />

          {/* Events panel */}
          <div style={{
            background: "#0d1117", border: "1px solid #21262d",
            borderRadius: 8, overflow: "hidden",
          }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #21262d" }}>
              <Filters
                status={statusFilter}
                type={typeFilter}
                onStatusChange={(s) => { setStatusFilter(s); goToPage(1); }}
                onTypeChange={(t) => { setTypeFilter(t); goToPage(1); }}
                onRefresh={refreshAll}
                lastRefreshed={lastRefreshed}
                autoRefresh={autoRefresh}
                onAutoRefreshChange={setAutoRefresh}
              />
            </div>

            {error && (
              <div style={{
                padding: "12px 20px",
                background: "rgba(248,81,73,0.1)",
                borderBottom: "1px solid rgba(248,81,73,0.3)",
                color: "#f85149", fontSize: 13,
              }}>
                ⚠ {error}
              </div>
            )}

            <EventTable
              events={events}
              loading={loading}
              onRetry={handleRetry}
              onSelect={setSelectedEvent}
            />

            <div style={{ padding: "0 20px" }}>
              <Pagination
                page={page}
                pageSize={pageSize}
                total={total}
                onPageChange={goToPage}
              />
            </div>
          </div>

        </main>
      </div>

      <EventDetail
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
        onRetry={handleRetry}
        onReplay={handleReplay}
      />
    </>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Logo() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{
        width: 24, height: 24,
        background: "linear-gradient(135deg, #58a6ff, #3fb950)",
        borderRadius: 6, display: "inline-block",
      }} />
      <span style={{ fontWeight: 700, fontSize: 16, color: "#e1e4e8" }}>
        EventFlow
      </span>
      <span className={demoMode ? "demo-tag" : "brand-tag"} style={{
        fontSize: 11, whiteSpace: "nowrap", color: demoMode ? "#e3b341" : "#8b949e",
        background: demoMode ? "#332813" : "#21262d",
        padding: "2px 8px", borderRadius: 20,
      }}>
        {demoMode ? "● Demo Mode" : "Dashboard"}
      </span>
    </div>
  );
}

function ModeToggle({
  mode, onChange,
}: {
  mode: DashboardMode;
  onChange: (m: DashboardMode) => void;
}) {
  return (
    <div style={{
      display: "flex", gap: 2,
      background: "#161b22", border: "1px solid #30363d",
      borderRadius: 8, padding: 3,
    }}>
      {(["live", "replay"] as DashboardMode[]).map((m) => (
        <button
          key={m}
          onClick={() => onChange(m)}
          style={{
            padding: "4px 14px", borderRadius: 6, fontSize: 12,
            fontWeight: 600, border: "none", cursor: "pointer",
            background: mode === m ? "#21262d" : "transparent",
            color: mode === m
              ? m === "live" ? "#3fb950" : "#d29922"
              : "#8b949e",
          }}
        >
          {m === "live" ? "● Live" : "▶ Replay"}
        </button>
      ))}
    </div>
  );
}
