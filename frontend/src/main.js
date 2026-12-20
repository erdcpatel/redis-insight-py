import { state, escapeHtml, SCAN_BATCH_SIZES } from "./modules/state.js";
import { setupIcons } from "./modules/icons.js";
import { initWorkspaceTabs, switchWorkspaceTab, registerTabLoader } from "./modules/tabs.js";
import {
  refreshBenchmarkUI,
  resetBenchmarkState,
  setupBenchmarkEventListeners
} from "./modules/benchmark.js";
import {
  openMemoryModal,
  loadMemoryOverview,
  resetMemoryState,
  setupMemoryEventListeners,
  registerMemoryKeyHandlers
} from "./modules/memory.js";
import {
  openSlowlogModal,
  loadSlowlog,
  resetSlowlogState,
  setupSlowlogEventListeners
} from "./modules/slowlog.js";
import {
  openTopologyModal,
  loadTopologyData,
  resetTopologyState,
  openKeyspaceModal,
  updateBulkDeleteToolbarVisibility,
  setupTopologyEventListeners,
  registerTopologyClusterConnect
} from "./modules/topology.js";
import {
  openClientsModal,
  loadConnectedClients,
  resetClientsState,
  setupClientsEventListeners,
  registerClientsRefresh
} from "./modules/clients.js";
import {
  initPubSubModule,
  initOrRefreshPubSubUI,
  resetPubSubState
} from "./modules/pubsub.js";
import {
  loadConnections,
  renderEmptyWorkspace,
  connectCluster,
  disconnectCluster,
  setupConnectionsEventListeners,
  registerConnectionsCallbacks,
  registerClusterSwitchedCallback,
  updateAllPaneClusterContexts
} from "./modules/connections.js";
import {
  openKeyDetail,
  setupInspectorEventListeners,
  registerInspectorDeleteKey,
  registerInspectorKeyDeleted
} from "./modules/inspector.js";
import {
  triggerDeleteConfirmation,
  setupActionsEventListeners,
  registerActionsResetAndScan
} from "./modules/actions.js";
import {
  resetAndScan,
  removeKeySurgically,
  setupKeysEventListeners,
  updateScanUI,
  loadDelimitersForActiveConnection
} from "./modules/keys.js";

// Global test and diagnostic access
if (typeof window !== "undefined") {
  window.__redisState = state;
  window.__redisKeys = { updateScanUI, resetAndScan, removeKeySurgically };
}

// Global fetch interceptor to inject X-Connection-ID header for multi-user session isolation
const originalFetch = window.fetch;
window.fetch = function (input, init) {
  let url = "";
  if (typeof input === "string") {
    url = input;
  } else if (input instanceof URL) {
    url = input.toString();
  } else if (input && typeof input.url === "string") {
    url = input.url;
  }

  if (url.startsWith("/api/") || url.includes("/api/")) {
    const connId = state.selectedConnectionId || localStorage.getItem("redis_insight_selected_conn_id");
    if (connId) {
      if (input instanceof Request) {
        try {
          input.headers.set("X-Connection-ID", connId);
        } catch (_) {}
      } else {
        init = init || {};
        const headers = new Headers(init.headers || {});
        if (!headers.has("X-Connection-ID")) {
          headers.set("X-Connection-ID", connId);
        }
        init = { ...init, headers };
      }
    }
  }
  return originalFetch.call(this, input, init);
};

// Wire module cross-callbacks
registerConnectionsCallbacks(refreshStatus, resetAndScan);
registerActionsResetAndScan(resetAndScan);
registerInspectorDeleteKey(triggerDeleteConfirmation);
registerInspectorKeyDeleted(removeKeySurgically);
registerMemoryKeyHandlers(openKeyDetail, triggerDeleteConfirmation, refreshStatus);
registerClientsRefresh(refreshStatus);
registerTopologyClusterConnect(connectCluster);

// Centralized cluster-switched lifecycle handler: resets diagnostic state without firing auto-commands
registerClusterSwitchedCallback((conn) => {
  resetMemoryState(conn);
  resetBenchmarkState(conn);
  resetSlowlogState(conn);
  resetClientsState(conn);
  resetTopologyState(conn);
  resetPubSubState(conn);
});

// Register tab lazy loaders - tabs render clean safeguard/prompt UI until user explicitly requests data
registerTabLoader("benchmark", () => refreshBenchmarkUI());
registerTabLoader("memory", () => openMemoryModal());
registerTabLoader("slowlog", () => openSlowlogModal());
registerTabLoader("topology", () => openTopologyModal());
registerTabLoader("clients", () => openClientsModal());
registerTabLoader("pubsub", () => initOrRefreshPubSubUI());

function renderAppShell() {
  const app = document.getElementById("app");
  if (!app) return;
  app.innerHTML = `
    <div class="app-container">
      <!-- Left Sidebar -->
      <aside class="sidebar">
        <div class="sidebar-header">
          <div class="brand">
            <div class="brand-icon">
              <i data-lucide="layers" style="width: 18px; height: 18px;"></i>
            </div>
            <div class="brand-title">
              <h2>RedisInsight</h2>
            </div>
          </div>
          <button type="button" class="sidebar-toggle-btn" id="btnToggleSidebar" title="Toggle Sidebar (Ctrl+B)">
            <i data-lucide="panel-left" style="width: 14px; height: 14px;"></i>
          </button>
        </div>

        <div class="sidebar-action-bar">
          <div class="action-bar-title">
            <span>Connections</span>
            <span class="conn-count-badge" id="totalConnCountBadge">0</span>
          </div>
          <div style="display: flex; gap: 0.35rem;">
            <button type="button" class="btn btn-secondary btn-icon-only" id="btnReloadConfigStatic" title="Sync & reload connections from config/connections.yaml">
              <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
            </button>
            <button type="button" class="btn btn-primary btn-add-conn" id="btnAddConn" title="Add new Redis connection">
              <i data-lucide="plus" style="width: 13px; height: 13px;"></i>
              <span>Add</span>
            </button>
          </div>
        </div>

        <div class="sidebar-filter-section">
          <div class="sidebar-search-box">
            <i data-lucide="search" class="sidebar-search-icon" style="width: 13px; height: 13px;"></i>
            <input type="text" id="connSearchInput" class="sidebar-search-input" placeholder="Filter clusters...">
          </div>
          <div class="sidebar-env-tabs" id="envFilterPills">
            <button type="button" class="env-pill-btn active" data-env="ALL">ALL (0)</button>
            <button type="button" class="env-pill-btn" data-env="DEV">DEV (0)</button>
            <button type="button" class="env-pill-btn" data-env="UAT">UAT (0)</button>
            <button type="button" class="env-pill-btn" data-env="PROD">PROD (0)</button>
          </div>
        </div>

        <div class="sidebar-limit-bar" id="sidebarLimitBar">
          <div class="limit-bar-top">
            <div class="limit-status-label">
              <i data-lucide="shield-check" style="width: 13px; height: 13px; color: var(--accent-primary);"></i>
              <span class="limit-title">Active Capacity</span>
              <span class="limit-count-pill" id="limitCountPill">
                <span id="connectedCountDisplay">0</span>/<span id="connLimitDisplay">2</span>
              </span>
            </div>
            <div class="limit-select-wrapper">
              <label for="connLimitSelect" class="limit-select-label">Max:</label>
              <select id="connLimitSelect" class="limit-select conn-limit-select" title="Simultaneous connection limit (1-10)">
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="5">5</option>
                <option value="10" selected>10</option>
              </select>
            </div>
          </div>
          <div class="limit-progress-dots" id="limitProgressDots">
            <span class="limit-slot-dot empty"></span>
            <span class="limit-slot-dot empty"></span>
          </div>
        </div>

        <div class="connections-list-wrapper" id="connectionsList">
          <div style="padding: 2rem; text-align: center; color: var(--text-muted);">
            <i data-lucide="refresh-cw" class="spin" style="width: 18px; height: 18px; margin-bottom: 0.5rem; display: inline-block;"></i>
            <div>Loading connections...</div>
          </div>
        </div>

        <div class="sidebar-footer">
          <div class="footer-meta">
            <span class="status-indicator-dot online"></span>
            <span>FastAPI Backend Ready</span>
          </div>
          <span class="version-tag">v0.1.0</span>
        </div>
      </aside>

      <!-- Main Workspace Wrapper -->
      <main class="main-wrapper">
        <!-- Top Status Bar -->
        <header class="top-navbar">
          <div class="top-navbar-left">
            <button type="button" class="sidebar-expand-btn" id="btnShowSidebar" title="Show connections sidebar (Ctrl+B)" style="display: none;">
              <i data-lucide="panel-left" style="width: 14px; height: 14px; color: var(--accent-primary);"></i>
              <i data-lucide="chevron-right" style="width: 12px; height: 12px; margin-left: -2px; color: var(--text-muted);"></i>
            </button>
            <div id="topConnContainer">
              <div class="top-conn-badge">
                <span class="status-indicator connected"></span>
                <span class="top-conn-name">Connecting to Redis...</span>
              </div>
            </div>
          </div>

          <div class="top-navbar-center" id="topVitalsContainer">
            <!-- Streamlined vitals capsule populated dynamically -->
          </div>

          <div class="top-navbar-right" id="topActionsContainer">
            <button type="button" class="tool-icon-btn" id="btnRefreshStats" title="Ping active instance & refresh vitals">
              <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i>
            </button>
          </div>
        </header>

        <!-- Modern Workspace Tabs Bar -->
        <nav class="workspace-tabs-bar" id="workspaceTabsBar" role="tablist">
          <button type="button" class="ws-tab-btn active" id="tabBtnWorkspaceKeys" data-tab="keys" role="tab" aria-selected="true" title="Key Browser & Virtual Namespace Tree (Ctrl+1)">
            <i data-lucide="key" style="width: 13px; height: 13px;"></i>
            <span>Keys</span>
          </button>
          <button type="button" class="ws-tab-btn" id="btnOpenBenchmarkModal" data-tab="benchmark" role="tab" aria-selected="false" title="Redis Benchmark & Latency Studio (Ctrl+2)">
            <i data-lucide="zap" style="width: 13px; height: 13px; color: #f59e0b;"></i>
            <span>Benchmark Studio</span>
          </button>
          <button type="button" class="ws-tab-btn" id="btnOpenMemoryModal" data-tab="memory" role="tab" aria-selected="false" title="Memory Diagnostics & BigKeys Profiler (Ctrl+3)">
            <i data-lucide="pie-chart" style="width: 13px; height: 13px; color: #a78bfa;"></i>
            <span>Memory & BigKeys</span>
          </button>
          <button type="button" class="ws-tab-btn" id="btnOpenSlowlog" data-tab="slowlog" role="tab" aria-selected="false" title="Real-Time Slowlog & Latency Profiler (Ctrl+4)">
            <i data-lucide="activity" style="width: 13px; height: 13px; color: #38bdf8;"></i>
            <span>Slowlog</span>
          </button>
          <button type="button" class="ws-tab-btn" id="tabBtnWorkspaceTopology" data-tab="topology" role="tab" aria-selected="false" title="Cluster Topology & Node Health (Ctrl+5)">
            <i data-lucide="layers" style="width: 13px; height: 13px; color: var(--accent-primary);"></i>
            <span>Cluster Topology</span>
          </button>
          <button type="button" class="ws-tab-btn" id="tabBtnWorkspaceClients" data-tab="clients" role="tab" aria-selected="false" title="Connected Client Sessions (Ctrl+6)">
            <i data-lucide="users" style="width: 13px; height: 13px; color: #38bdf8;"></i>
            <span>Clients</span>
          </button>
          <button type="button" class="ws-tab-btn" id="btnOpenPubsubModal" data-tab="pubsub" role="tab" aria-selected="false" title="Pub/Sub Studio (Live Message Stream) (Ctrl+7)">
            <i data-lucide="radio" style="width: 13px; height: 13px; color: #ec4899;"></i>
            <span>Pub/Sub Studio</span>
          </button>
        </nav>

        <!-- Workspace Panes Container -->
        <div class="workspace-container">
          <!-- 1. Keys Tab Pane (Default) -->
          <div class="ws-tab-pane active" id="paneWorkspaceKeys">
            <div class="workspace-content">
              <!-- Filter Controls -->
              <div class="controls-card">
                <div class="search-group">
                  <div class="search-input-wrapper">
                    <i data-lucide="search" class="search-icon" style="width: 15px; height: 15px;"></i>
                    <input type="text" id="keySearchInput" class="search-input" placeholder="Filter loaded keys by regex, glob (*), or text (instant)..." value="*">
                    <button type="button" id="btnClearSearchQuery" class="search-clear-btn" title="Clear query" style="display: none;">
                      <i data-lucide="x" style="width: 12px; height: 12px;"></i>
                    </button>
                  </div>
                  <span id="searchMatchCountBadge" class="search-match-badge" title="Matching keys in browser memory" style="display: none;"></span>

                  <div class="search-scope-toggle" id="searchScopeToggle" title="Toggle Search Scope">
                    <button type="button" class="scope-tab active" data-scope="local" id="scopeBtnLocal" title="Filter already-loaded keys instantly (~5ms) using Regex, Glob (*), or Substring">
                      <i data-lucide="zap" style="width: 11px; height: 11px; color: var(--accent-warning);"></i>
                      <span>In-Memory Filter</span>
                    </button>
                    <button type="button" class="scope-tab" data-scope="remote" id="scopeBtnRemote" title="Query Redis Cluster directly with this pattern (clears local cache and fetches fresh keys)">
                      <i data-lucide="globe" style="width: 11px; height: 11px; color: var(--accent-primary);"></i>
                      <span>Cluster SCAN</span>
                    </button>
                  </div>
                </div>

                <div class="type-filter-group" id="typeFilterGroup">
                  <button type="button" class="type-tab active" data-type="all">All</button>
                  <button type="button" class="type-tab" data-type="string">Strings</button>
                  <button type="button" class="type-tab" data-type="hash">Hashes</button>
                  <button type="button" class="type-tab" data-type="list">Lists</button>
                  <button type="button" class="type-tab" data-type="set">Sets</button>
                  <button type="button" class="type-tab" data-type="zset">ZSets</button>
                  <button type="button" class="type-tab" data-type="json">JSON</button>
                </div>

                <div class="ttl-filter-control-wrap" id="ttlFilterControlWrap" title="Filter keys by TTL expiration status">
                  <i data-lucide="clock" style="width: 12px; height: 12px; color: var(--accent-warning);"></i>
                  <span class="ttl-filter-label">TTL:</span>
                  <select id="ttlFilterSelect" class="ttl-filter-select">
                    <option value="all" selected>All TTLs</option>
                    <option value="expiring">⏳ Expiring Only</option>
                    <option value="persistent">∞ No TTL (Persistent)</option>
                  </select>
                </div>
              </div>

              <!-- Browser Memory Safety Ceiling Guard Banner (Conditional) -->
              <div id="memoryLimitBanner" class="memory-limit-banner" style="display: none;"></div>

              <!-- Unified Controls Bar: Mode Toggle, Scan Health, Refresh & Bulk Actions -->
              <div class="keys-actions-bar">
                <div class="actions-left" id="scanActionsGroup">
                  <div class="view-mode-toggle-group" id="viewModeToggleGroup">
                    <button type="button" class="view-mode-tab ${state.currentViewMode === 'table' ? 'active' : ''}" id="btnViewTable" data-mode="table" title="Flat Table View">
                      <i data-lucide="table" style="width: 13px; height: 13px;"></i>
                      <span>Table</span>
                    </button>
                    <button type="button" class="view-mode-tab ${state.currentViewMode === 'tree' ? 'active' : ''}" id="btnViewTree" data-mode="tree" title="Virtual Tree / Namespace Folder View">
                      <i data-lucide="folder-tree" style="width: 13px; height: 13px;"></i>
                      <span>Tree</span>
                    </button>
                  </div>
                  <div class="actions-divider"></div>
                  <span class="safety-badge">
                    <i data-lucide="shield-check" style="width: 12px; height: 12px;"></i>
                    <span id="scanChunkLabel">Safe (50)</span>
                  </span>
                  <span id="scanStatusText" class="scan-status-text">Scanning keys...</span>
                </div>

                <div class="actions-right">
                  <div class="auto-refresh-control-group" id="autoRefreshGroup" title="Auto-refresh keys matching current pattern & type filter">
                    <button type="button" class="btn btn-secondary btn-auto-refresh" id="btnToggleAutoRefresh" title="Click to start auto-refreshing keys for this pattern">
                      <span class="auto-refresh-dot" id="autoRefreshDot"></span>
                      <i data-lucide="timer" style="width: 12px; height: 12px;"></i>
                      <span id="autoRefreshStatusText">Auto: Off</span>
                    </button>
                    <select id="autoRefreshIntervalSelect" class="auto-refresh-select" title="Auto-refresh interval (5s to 5m)">
                      <option value="5">5s</option>
                      <option value="10" selected>10s</option>
                      <option value="15">15s</option>
                      <option value="30">30s</option>
                      <option value="60">1m</option>
                      <option value="120">2m</option>
                      <option value="300">5m</option>
                    </select>
                  </div>

                  <button type="button" class="btn btn-secondary btn-toolbar-action" id="btnResetScan" title="Reload keys matching pattern immediately">
                    <i data-lucide="refresh-cw" style="width: 12px; height: 12px;"></i>
                    <span>Refresh</span>
                  </button>

                  <div class="actions-divider"></div>

                  <label for="scanBatchSizeSelect" class="batch-size-label">Batch:</label>
                  <select id="scanBatchSizeSelect" class="batch-size-select" title="Keys requested per SCAN batch (applies to the next Load More)">
                    ${SCAN_BATCH_SIZES.map(n => `<option value="${n}"${n === 50 ? " selected" : ""}>${n.toLocaleString()}</option>`).join("")}
                  </select>
                  <button type="button" class="btn btn-primary btn-toolbar-action" id="btnScanNext">
                    <i data-lucide="arrow-down-circle" style="width: 12px; height: 12px;"></i>
                    <span>Load More</span>
                  </button>

                  <div class="actions-divider"></div>

                  <button type="button" class="btn btn-secondary btn-toolbar-action" id="btnOpenNamespaceModal" title="Analyze namespace distribution & key hygiene on loaded keys (0 Redis calls)">
                    <i data-lucide="pie-chart" style="width: 12px; height: 12px; color: #a78bfa;"></i>
                    <span>Namespaces</span>
                  </button>

                  <button type="button" class="btn btn-secondary btn-toolbar-action" id="btnOpenExportModal" title="Export matched key names (CSV/TXT)">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i>
                    <span>Export</span>
                  </button>
                  <button type="button" class="btn btn-secondary btn-toolbar-action btn-danger-action" id="btnOpenBulkDeleteModal" title="Bulk delete matched keys (Dry-run & confirmation required)">
                    <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>
                    <span>Bulk Delete</span>
                  </button>
                </div>
              </div>

              <!-- Key Browser Data Grid Card -->
              <div class="grid-card" id="gridCard">
                <div id="emptyWorkspaceState" class="empty-workspace-state" style="display: none;">
                  <div class="empty-state-icon">
                    <i data-lucide="database" style="width: 36px; height: 36px; color: var(--accent-primary);"></i>
                  </div>
                  <h3>No Redis Cluster Connected</h3>
                  <p>Select a cluster from the left panel to review its configuration and connect.</p>
                  <div style="margin-top: 1rem;">
                    <button type="button" class="btn btn-secondary" id="btnConnectFirstAvailable" style="font-size: 0.8rem;">
                      <i data-lucide="server" style="width: 14px; height: 14px;"></i>
                      View Available Clusters
                    </button>
                  </div>
                </div>
                <div class="keys-grid-wrapper" style="width: 100%; height: 100%; position: relative;">
                  <div class="scan-progress-shimmer" id="keysLoadingShimmer"></div>
                  <div id="gridViewerContainer" style="width: 100%; height: 100%;"></div>
                </div>
              </div>
            </div>
          </div>

          <!-- 2. Benchmark Studio Tab Pane (Full Width) -->
          <div class="ws-tab-pane ws-dashboard-pane modal-backdrop" id="benchmarkModal">
            <div class="benchmark-modal-card">
              <div class="modal-header">
                <div style="display: flex; align-items: center; gap: 0.65rem;">
                  <i data-lucide="zap" style="width: 22px; height: 22px; color: #f59e0b;"></i>
                  <div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <h3 class="modal-title">Benchmark & Latency Studio</h3>
                      <span id="benchmarkReadOnlyBadge" class="badge-db" style="display: none; background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.4);">
                        <i data-lucide="lock" style="width: 11px; height: 11px; vertical-align: middle;"></i> READ ONLY
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div class="benchmark-modal-body">
                <div class="benchmark-nav-tabs">
                  <button type="button" class="benchmark-tab-btn active" data-tab="probe" id="tabBtnProbe">
                    <i data-lucide="activity" style="width: 14px; height: 14px;"></i>
                    <span>1. Network & RTT Probe</span>
                  </button>
                  <button type="button" class="benchmark-tab-btn" data-tab="commands" id="tabBtnCommands">
                    <i data-lucide="zap" style="width: 14px; height: 14px;"></i>
                    <span>2. Core Command Suite</span>
                  </button>
                  <button type="button" class="benchmark-tab-btn" data-tab="lua" id="tabBtnLua">
                    <i data-lucide="code" style="width: 14px; height: 14px;"></i>
                    <span>3. Lua Script Profiler</span>
                  </button>
                  <button type="button" class="benchmark-tab-btn" data-tab="cluster" id="tabBtnCluster">
                    <i data-lucide="network" style="width: 14px; height: 14px;"></i>
                    <span>4. Cluster Matrix</span>
                  </button>
                </div>

                <!-- Tab 1: Probe Pane -->
                <div class="benchmark-content-pane" id="benchmarkPaneProbe">
                  <div class="benchmark-controls-card">
                    <div class="benchmark-controls-row">
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Probe Count:</span>
                        <select class="benchmark-select" id="selProbeCount">
                          <option value="50">50 Probes (Fast)</option>
                          <option value="100" selected>100 Probes (Recommended)</option>
                          <option value="250">250 Probes (High Precision)</option>
                          <option value="500">500 Probes (Deep Sample)</option>
                        </select>
                      </div>
                      <button type="button" class="btn btn-primary" id="btnRunProbe" style="padding: 0.4rem 0.9rem; font-size: 0.8rem; font-weight: 600;">
                        <i data-lucide="play" style="width: 14px; height: 14px;"></i>
                        <span>Run Latency Probe</span>
                      </button>
                      <div style="font-size: 0.74rem; color: var(--text-muted); margin-left: auto;">
                        Isolates client network RTT from server CPU execution using rapid PING sampling.
                      </div>
                    </div>
                  </div>
                  <div id="benchmarkProbeResults" style="display: flex; flex-direction: column; gap: 1rem;">
                    <div class="benchmark-metrics-grid" style="opacity: 0.65;">
                      <div class="benchmark-metric-card">
                        <div class="label"><i data-lucide="activity" style="width: 12px; height: 12px; color: #38bdf8;"></i> Total Round-Trip (RTT)</div>
                        <div class="val">-- <span style="font-size: 0.8rem; font-weight: normal; color: var(--text-muted);">ms</span></div>
                        <div class="sub">Average client observed latency</div>
                      </div>
                      <div class="benchmark-metric-card">
                        <div class="label"><i data-lucide="cpu" style="width: 12px; height: 12px; color: #10b981;"></i> Redis Server CPU Time</div>
                        <div class="val" style="color: #6ee7b7;">-- <span style="font-size: 0.8rem; font-weight: normal; color: var(--text-muted);">ms</span></div>
                        <div class="sub">Isolated server execution delay</div>
                      </div>
                      <div class="benchmark-metric-card">
                        <div class="label"><i data-lucide="network" style="width: 12px; height: 12px; color: #38bdf8;"></i> Network Overhead</div>
                        <div class="val" style="color: #38bdf8;">-- <span style="font-size: 0.8rem; font-weight: normal; color: var(--text-muted);">ms</span></div>
                        <div class="sub">Transit & TCP stack overhead</div>
                      </div>
                      <div class="benchmark-metric-card">
                        <div class="label"><i data-lucide="zap" style="width: 12px; height: 12px; color: #f59e0b;"></i> Probe Throughput</div>
                        <div class="val" style="color: #fbbf24;">-- <span style="font-size: 0.8rem; font-weight: normal; color: var(--text-muted);">ops/s</span></div>
                        <div class="sub">Click "Run Latency Probe" above to benchmark</div>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Tab 2: Commands Pane -->
                <div class="benchmark-content-pane" id="benchmarkPaneCommands" style="display: none;">
                  <div class="benchmark-controls-card">
                    <div class="benchmark-controls-row">
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Workload Preset:</span>
                        <select class="benchmark-select" id="selCommandPreset">
                          <option value="read" selected>Read-Heavy (100% GET)</option>
                          <option value="write" id="optCommandPresetWrite">Write / Set (100% SET)</option>
                          <option value="balanced">Balanced Mix (80% GET, 20% SET)</option>
                          <option value="structures" id="optCommandPresetStruct">Data Structures (HSET / HGET)</option>
                        </select>
                      </div>
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Requests:</span>
                        <select class="benchmark-select" id="selCommandRequests">
                          <option value="500">500 ops</option>
                          <option value="1000" selected>1,000 ops</option>
                          <option value="2500">2,500 ops</option>
                          <option value="5000">5,000 ops</option>
                        </select>
                      </div>
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Concurrency:</span>
                        <select class="benchmark-select" id="selCommandConcurrency">
                          <option value="1">1 Worker (Sequential)</option>
                          <option value="5" selected>5 Workers (Balanced)</option>
                          <option value="10">10 Workers (Concurrent)</option>
                          <option value="20">20 Workers (High Load)</option>
                        </select>
                      </div>
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Pipeline:</span>
                        <select class="benchmark-select" id="selCommandPipeline">
                          <option value="1" selected>1 (No Pipeline)</option>
                          <option value="5">5 Batch</option>
                          <option value="10">10 Batch</option>
                        </select>
                      </div>
                      <button type="button" class="btn btn-primary" id="btnRunCommandBench" style="padding: 0.4rem 0.9rem; font-size: 0.8rem; font-weight: 600;">
                        <i data-lucide="play" style="width: 14px; height: 14px;"></i>
                        <span>Start Benchmark</span>
                      </button>
                    </div>
                    <div style="font-size: 0.73rem; color: #6ee7b7; display: flex; align-items: center; gap: 0.35rem;">
                      <i data-lucide="shield-check" style="width: 13px; height: 13px;"></i>
                      Safe & Ephemeral: Benchmark keys are generated in isolated prefix <code>__ri_bench__:*</code> and automatically cleaned up via <code>UNLINK</code> on completion.
                    </div>
                  </div>
                  <div id="benchmarkCommandResults" style="display: flex; flex-direction: column; gap: 1rem;">
                    <div style="text-align: center; color: var(--text-muted); padding: 3rem 1rem; font-size: 0.85rem;">
                      Configure parameters and click <strong>Start Benchmark</strong> to evaluate synthetic command throughput & latency distribution.
                    </div>
                  </div>
                </div>

                <!-- Tab 3: Lua Script Pane -->
                <div class="benchmark-content-pane" id="benchmarkPaneLua" style="display: none;">
                  <div class="benchmark-controls-card">
                    <div class="benchmark-controls-row">
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Sample Preset:</span>
                        <select class="benchmark-select" id="selLuaPreset">
                          <option value="counter" selected>Atomic Counter & Dynamic TTL (INCR + EXPIRE)</option>
                          <option value="hash">Batch Hash Field Lookup (Loop & Filter)</option>
                          <option value="lock">Distributed Lock Simulation (SET NX PX)</option>
                          <option value="custom">Custom Lua Script...</option>
                        </select>
                      </div>
                      <div class="benchmark-control-group">
                        <span class="benchmark-control-label">Mode:</span>
                        <select class="benchmark-select" id="selLuaMode">
                          <option value="profile" selected>🔍 Single Run Profiler (Deep Inspect)</option>
                          <option value="benchmark">⚡ Concurrency Benchmark (N Runs)</option>
                        </select>
                      </div>
                      <div class="benchmark-control-group" id="groupLuaBenchmarkControls" style="display: none;">
                        <span class="benchmark-control-label">Iterations:</span>
                        <select class="benchmark-select" id="selLuaIterations">
                          <option value="50">50 runs</option>
                          <option value="100" selected>100 runs</option>
                          <option value="250">250 runs</option>
                          <option value="500">500 runs</option>
                        </select>
                      </div>
                      <button type="button" class="btn btn-primary" id="btnRunLuaBench" style="padding: 0.4rem 0.9rem; font-size: 0.8rem; font-weight: 600;">
                        <i data-lucide="play" style="width: 14px; height: 14px;"></i>
                        <span>Execute & Profile</span>
                      </button>
                    </div>
                  </div>

                  <div class="lua-editor-wrapper">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                      <span style="font-size: 0.74rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase;">Lua Script (Executes on Redis Server)</span>
                      <span style="font-size: 0.72rem; color: #38bdf8; font-family: var(--font-mono);">Preloaded via SCRIPT LOAD + EVALSHA</span>
                    </div>
                    <textarea id="txtLuaScript" class="lua-textarea" spellcheck="false"></textarea>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
                      <div>
                        <label style="font-size: 0.72rem; font-weight: 600; color: var(--text-muted); display: block; margin-bottom: 0.2rem;">KEYS (comma-separated)</label>
                        <input type="text" id="txtLuaKeys" class="benchmark-input" style="width: 100%;" placeholder="e.g. key1, key2" value="bench_counter">
                      </div>
                      <div>
                        <label style="font-size: 0.72rem; font-weight: 600; color: var(--text-muted); display: block; margin-bottom: 0.2rem;">ARGV (comma-separated)</label>
                        <input type="text" id="txtLuaArgs" class="benchmark-input" style="width: 100%;" placeholder="e.g. 60, val1" value="60">
                      </div>
                    </div>
                  </div>

                  <div id="benchmarkLuaResults" style="display: flex; flex-direction: column; gap: 1rem;">
                    <div style="text-align: center; color: var(--text-muted); padding: 2rem 1rem; font-size: 0.85rem;">
                      Click <strong>Execute & Profile</strong> to measure the script's exact server microsecond execution time and check for atomicity bottlenecks.
                    </div>
                  </div>
                </div>

                <!-- Tab 4: Cluster Matrix Pane -->
                <div class="benchmark-content-pane" id="benchmarkPaneCluster" style="display: none;">
                  <div class="benchmark-controls-card">
                    <div class="benchmark-controls-row" style="display: flex; align-items: center; gap: 0.85rem; flex-wrap: wrap;">
                      <button type="button" class="btn btn-primary" id="btnRunClusterMatrix" style="padding: 0.42rem 0.95rem; font-size: 0.8rem; font-weight: 600;">
                        <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i>
                        <span>Evaluate Cluster Latency Matrix</span>
                      </button>
                      <span style="font-size: 0.76rem; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 0.35rem;">
                        <i data-lucide="info" style="width: 13px; height: 13px; color: #38bdf8; flex-shrink: 0;"></i>
                        Probes each cluster master node individually to spot uneven slot distribution or CPU-throttled hot shards.
                      </span>
                    </div>
                  </div>
                  <div id="benchmarkClusterResults" style="display: flex; flex-direction: column; gap: 1rem;">
                    <div style="text-align: center; color: var(--text-muted); padding: 3rem 1rem; font-size: 0.85rem;">
                      Click <strong>Evaluate Cluster Latency Matrix</strong> to probe all primary master nodes side-by-side.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 3. Memory & BigKeys Tab Pane (Full Width) -->
          <div class="ws-tab-pane ws-dashboard-pane modal-backdrop" id="memoryModal">
            <div class="memory-modal-card">
              <div class="modal-header">
                <div style="display: flex; align-items: center; gap: 0.65rem;">
                  <i data-lucide="pie-chart" style="width: 20px; height: 20px; color: #a78bfa;"></i>
                  <div>
                    <h3 class="modal-title" style="margin: 0; line-height: 1.2;">Memory Analysis & BigKeys Profiler</h3>
                  </div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <button type="button" class="btn btn-secondary" id="btnRefreshMemoryModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    Refresh Overview
                  </button>
                </div>
              </div>

              <div style="flex: 1; overflow-y: auto; padding: 1.25rem;" id="memoryModalBody">
                <div id="memoryOverviewContainer">
                  <div style="padding: 1.5rem; text-align: center; color: var(--text-muted);">Fetching memory metrics...</div>
                </div>
                <div id="memoryProfilingContainer" style="margin-top: 1rem;"></div>
              </div>
            </div>
          </div>

          <!-- 4. Slowlog Tab Pane (Full Width) -->
          <div class="ws-tab-pane ws-dashboard-pane modal-backdrop" id="slowlogModal">
            <div class="slowlog-modal-card">
              <div class="modal-header">
                <div style="display: flex; align-items: center; gap: 0.65rem;">
                  <i data-lucide="activity" style="width: 20px; height: 20px; color: #38bdf8;"></i>
                  <div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <h3 class="modal-title">Real-Time Slowlog & Latency Profiler</h3>
                      <span class="badge-duration badge-duration-warning" id="slowlogThresholdBadge" style="font-size: 0.7rem; font-weight: 500;">
                        Threshold: &gt; 10ms
                      </span>
                    </div>
                  </div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <button type="button" class="btn btn-secondary" id="btnExportSlowlogModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="download" style="width: 13px; height: 13px;"></i>
                    Export
                  </button>
                  <button type="button" class="btn btn-secondary" id="btnRefreshSlowlogModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    Refresh
                  </button>
                  <button type="button" class="btn btn-danger" id="btnClearSlowlogModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                    Reset Slowlog
                  </button>
                </div>
              </div>

              <div style="padding: 0.75rem 1.5rem; background: rgba(0,0,0,0.2); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
                <div class="search-group" style="flex: 1; min-width: 260px; max-width: 420px;">
                  <i data-lucide="search" class="search-icon" style="width: 14px; height: 14px;"></i>
                  <input type="text" id="slowlogSearchInput" class="search-input" placeholder="Search by command, arguments, or client IP..." style="padding: 0.45rem 0.75rem 0.45rem 2rem; font-size: 0.8rem;">
                </div>
                <div style="display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap;">
                  <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
                    <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600;">Time Window:</span>
                    <button type="button" class="env-pill-btn slowlog-time-btn active" data-time-window="all">All</button>
                    <button type="button" class="env-pill-btn slowlog-time-btn" data-time-window="5m">5m</button>
                    <button type="button" class="env-pill-btn slowlog-time-btn" data-time-window="15m">15m</button>
                    <button type="button" class="env-pill-btn slowlog-time-btn" data-time-window="1h">1h</button>
                    <button type="button" class="env-pill-btn slowlog-time-btn" data-time-window="24h">24h</button>
                  </div>
                  <div class="actions-divider" style="height: 18px; margin: 0 0.15rem;"></div>
                  <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
                    <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600;">Min Latency:</span>
                    <button type="button" class="env-pill-btn slowlog-filter-btn active" data-min-duration="0">All</button>
                    <button type="button" class="env-pill-btn slowlog-filter-btn" data-min-duration="1">&gt; 1ms</button>
                    <button type="button" class="env-pill-btn slowlog-filter-btn" data-min-duration="5">&gt; 5ms</button>
                    <button type="button" class="env-pill-btn slowlog-filter-btn" data-min-duration="10">&gt; 10ms</button>
                    <button type="button" class="env-pill-btn slowlog-filter-btn" data-min-duration="50">&gt; 50ms</button>
                  </div>
                  <div id="slowlogNodeFilterContainer" style="display: inline-flex; align-items: center;"></div>
                </div>
              </div>

              <div style="flex: 1; overflow-y: auto; padding: 0.75rem 1.25rem;" id="slowlogTableContainer">
                <div style="padding: 2.5rem; text-align: center; color: var(--text-muted);">Loading slowlog records...</div>
              </div>

              <div style="padding: 0.6rem 1.25rem; background: rgba(15,23,42,0.6); border-top: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; font-size: 0.72rem; color: var(--text-muted);">
                <span><i data-lucide="alert-circle" style="width: 12px; height: 12px; display: inline-block; vertical-align: middle; margin-right: 4px;"></i> Slowlog only measures command execution time on Redis CPU, excluding network I/O latency.</span>
                <span id="slowlogFooterStats">Buffer size: 128</span>
              </div>
            </div>
          </div>

          <!-- 5. Cluster Topology Tab Pane (Full Width) -->
          <div class="ws-tab-pane ws-dashboard-pane modal-backdrop" id="clusterTopologyModal">
            <div class="topology-modal-card">
              <div class="modal-header">
                <div style="display: flex; align-items: center; gap: 0.6rem;">
                  <i data-lucide="layers" style="width: 20px; height: 20px; color: var(--accent-primary);"></i>
                  <div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <h3 class="modal-title">Cluster Topology & Nodes</h3>
                    </div>
                  </div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <button type="button" class="btn btn-secondary" id="btnRefreshTopologyModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    Refresh
                  </button>
                </div>
              </div>

              <div class="topology-stats-grid" id="topologyStatsGrid"></div>

              <div style="padding: 0.75rem 1.5rem; background: rgba(0,0,0,0.15); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
                <div class="search-group" style="flex: 1; min-width: 260px; max-width: 450px;">
                  <i data-lucide="search" class="search-icon" style="width: 14px; height: 14px;"></i>
                  <input type="text" id="topologySearchInput" class="search-input" placeholder="Filter nodes by IP, port, node ID, or slot..." style="padding: 0.45rem 0.75rem 0.45rem 2rem; font-size: 0.8rem;">
                </div>
                <div class="type-filter-group" id="topologyRoleFilter">
                  <button type="button" class="type-tab active" data-role="all">All Nodes</button>
                  <button type="button" class="type-tab" data-role="master">Masters</button>
                  <button type="button" class="type-tab" data-role="replica">Replicas</button>
                </div>
              </div>

              <div style="flex: 1; overflow-y: auto; padding: 0.75rem 1.25rem;" id="topologyTableContainer">
                <div style="padding: 2.5rem; text-align: center; color: var(--text-muted);">
                  <i data-lucide="network" style="width: 28px; height: 28px; opacity: 0.35; margin-bottom: 0.5rem;"></i>
                  <div>Click <strong>Load Cluster Topology</strong> or refresh to inspect nodes</div>
                </div>
              </div>
            </div>
          </div>

          <!-- 6. Connected Clients Tab Pane (Full Width) -->
          <div class="ws-tab-pane ws-dashboard-pane modal-backdrop" id="clientsListModal">
            <div class="clients-modal-card">
              <div class="modal-header">
                <div style="display: flex; align-items: center; gap: 0.6rem;">
                  <i data-lucide="users" style="width: 20px; height: 20px; color: var(--accent-primary);"></i>
                  <div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <h3 class="modal-title">Connected Clients</h3>
                    </div>
                  </div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <button type="button" class="btn btn-secondary" id="btnRefreshClientsModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    Refresh
                  </button>
                </div>
              </div>

              <div style="padding: 0.85rem 1.5rem; background: rgba(0,0,0,0.2); border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
                <div style="display: flex; align-items: center; gap: 0.75rem; flex: 1; min-width: 280px; max-width: 600px;">
                  <div class="search-group" style="flex: 1;">
                    <i data-lucide="search" class="search-icon" style="width: 14px; height: 14px;"></i>
                    <input type="text" id="clientsSearchInput" class="search-input" placeholder="Search by IP, port, client name, user, or cmd..." style="padding: 0.45rem 0.75rem 0.45rem 2rem; font-size: 0.8rem;">
                  </div>
                  <button type="button" class="btn btn-secondary btn-sm" id="btnToggleHideInternalClients" style="font-size: 0.72rem; padding: 0.35rem 0.65rem; white-space: nowrap;" title="Filter out background and internal connections initiated by this tool">
                    <i data-lucide="eye-off" style="width: 12px; height: 12px;"></i>
                    <span>Hide Internal (This App)</span>
                  </button>
                </div>
                <div id="clientsQuickStats" style="font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono);">
                  Loading...
                </div>
              </div>

              <div style="flex: 1; overflow-y: auto; padding: 0.75rem 1.25rem;" id="clientsTableContainer">
                <div style="padding: 2.5rem; text-align: center; color: var(--text-muted);">Fetching connected clients...</div>
              </div>
            </div>
          </div>

          <!-- 7. Pub/Sub Studio Tab Pane (Full Width) -->
          <div class="ws-tab-pane ws-dashboard-pane modal-backdrop" id="pubsubModal">
            <div class="pubsub-modal-card">
              <div class="modal-header">
                <div style="display: flex; align-items: center; gap: 0.65rem;">
                  <i data-lucide="radio" style="width: 20px; height: 20px; color: #ec4899;"></i>
                  <div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <h3 class="modal-title">Pub/Sub Studio</h3>
                      <span class="badge-status-pill disconnected" id="pubsubWsStatusBadge">
                        <span class="status-dot"></span>
                        <span id="pubsubWsStatusText">Disconnected</span>
                      </span>
                      <span class="badge-tag" id="pubsubSubsCountBadge" style="font-size: 0.72rem; color: #a78bfa; background: rgba(167, 139, 250, 0.15);">
                        0 Subscriptions
                      </span>
                      <span class="badge-tag" id="pubsubMsgCountBadge" style="font-size: 0.72rem; color: #38bdf8; background: rgba(56, 189, 248, 0.15);">
                        0 Messages
                      </span>
                    </div>
                  </div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <button type="button" class="btn btn-secondary" id="btnTogglePublishCard" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="send" style="width: 13px; height: 13px; color: #ec4899;"></i>
                    Publish Message
                  </button>
                  <button type="button" class="btn btn-secondary" id="btnPubsubPauseToggle" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="pause" style="width: 13px; height: 13px;"></i>
                    <span>Pause Stream</span>
                  </button>
                  <button type="button" class="btn btn-secondary" id="btnPubsubClearMessages" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                    Clear Buffer
                  </button>
                  <button type="button" class="btn btn-primary" id="btnPubsubReconnect" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
                    <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
                    Reconnect
                  </button>
                </div>
              </div>

              <!-- Active Subscription Controls & Filter Bar -->
              <div class="pubsub-controls-bar">
                <!-- Subscription Input Group -->
                <form id="pubsubSubscribeForm" class="pubsub-sub-form">
                  <div class="search-group" style="flex: 1; min-width: 220px;">
                    <i data-lucide="hash" class="search-icon" style="width: 14px; height: 14px;"></i>
                    <input type="text" id="pubsubChannelInput" class="search-input" placeholder="Channel or glob pattern (e.g. events:*, orders, chat)" required style="padding: 0.45rem 0.75rem 0.45rem 2rem; font-size: 0.8rem;">
                  </div>
                  <label class="pubsub-pattern-checkbox-label" title="Subscribe using glob pattern (PSUBSCRIBE)">
                    <input type="checkbox" id="pubsubIsPattern">
                    <span>Pattern (*)</span>
                  </label>
                  <button type="submit" class="btn btn-primary btn-sm" id="btnPubsubSubscribe" style="white-space: nowrap;">
                    <i data-lucide="plus" style="width: 13px; height: 13px;"></i>
                    <span>Subscribe</span>
                  </button>
                </form>

                <!-- Message Search / Filter -->
                <div class="search-group" style="min-width: 200px; max-width: 320px;">
                  <i data-lucide="search" class="search-icon" style="width: 14px; height: 14px;"></i>
                  <input type="text" id="pubsubSearchInput" class="search-input" placeholder="Filter captured messages..." style="padding: 0.45rem 0.75rem 0.45rem 2rem; font-size: 0.8rem;">
                </div>
                <span id="pubsubFilterMatchBadge" class="search-match-badge" style="display: none;"></span>
              </div>

              <!-- Active Subscriptions Chips Bar -->
              <div class="pubsub-active-subs-bar" id="pubsubActiveSubsContainer">
                <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600;">Active Subscriptions:</span>
                <div id="pubsubActiveSubsList" class="pubsub-chips-wrap">
                  <span class="pubsub-no-subs-text">No active subscriptions. Enter a channel or pattern above to subscribe.</span>
                </div>
              </div>

              <!-- Collapsible Publish Message Card -->
              <div class="pubsub-publish-drawer" id="pubsubPublishDrawer" style="display: none;">
                <div class="pubsub-publish-card">
                  <div class="pubsub-publish-header">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                      <i data-lucide="send" style="width: 15px; height: 15px; color: #ec4899;"></i>
                      <h4 style="margin: 0; font-size: 0.88rem; font-weight: 600;">Publish Message to Channel</h4>
                    </div>
                    <button type="button" class="btn-close-subcard" id="btnClosePublishDrawer" title="Close Publish Card">
                      <i data-lucide="x" style="width: 14px; height: 14px;"></i>
                    </button>
                  </div>
                  <div class="pubsub-publish-body">
                    <div style="margin-bottom: 0.75rem;">
                      <label style="font-size: 0.75rem; color: var(--text-secondary); font-weight: 500; display: block; margin-bottom: 0.25rem;">Target Channel</label>
                      <input type="text" id="pubsubPublishChannel" class="search-input" placeholder="e.g. notifications, events:user, orders" style="width: 100%; font-family: var(--font-mono); font-size: 0.82rem; padding: 0.45rem 0.75rem;">
                    </div>
                    <div style="margin-bottom: 0.75rem;">
                      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.25rem;">
                        <label style="font-size: 0.75rem; color: var(--text-secondary); font-weight: 500;">Payload (Text or JSON)</label>
                        <button type="button" class="btn btn-secondary btn-sm" id="btnPubsubBeautifyJson" style="font-size: 0.7rem; padding: 0.2rem 0.5rem;">
                          <i data-lucide="code" style="width: 11px; height: 11px;"></i>
                          Beautify JSON
                        </button>
                      </div>
                      <textarea id="pubsubPublishPayload" class="pubsub-textarea" rows="4" placeholder='{"event": "user_signup", "userId": 42}'></textarea>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                      <span id="pubsubPublishStatus" style="font-size: 0.75rem; color: var(--text-muted);"></span>
                      <button type="button" class="btn btn-primary" id="btnSubmitPublish" style="font-size: 0.82rem; padding: 0.45rem 1.15rem;">
                        <i data-lucide="send" style="width: 13px; height: 13px;"></i>
                        Publish Message
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Live Messages Feed Container / Target Cluster Prompt Container -->
              <div class="pubsub-messages-container" id="pubsubMessagesContainer">
                <div id="pubsubPromptContainer"></div>
                <div id="pubsubFeedList" class="pubsub-feed-list" style="display: none;"></div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>

    <!-- Cluster Configuration & Connect Modal (Dialog) -->
    <div class="modal-backdrop" id="clusterConfigModal" role="dialog" aria-modal="true">
      <div class="config-modal-card">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem; min-width: 0;">
            <i data-lucide="server" style="color: var(--accent-primary); width: 20px; height: 20px; flex-shrink: 0;"></i>
            <div>
              <h3 class="modal-title" id="cfgModalTitle">Cluster Configuration</h3>
              <div style="font-size: 0.72rem; color: var(--text-muted);" id="cfgModalSubtitle">Review configuration before connecting</div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseConfigModalHeader">
            <i data-lucide="x"></i>
          </button>
        </div>

        <div class="modal-body" id="cfgModalBody"></div>
        <div class="modal-footer" id="cfgModalFooter"></div>
      </div>
    </div>

    <!-- Connection Modal (Dialog) -->
    <div class="modal-backdrop" id="connectionModal" role="dialog" aria-modal="true">
      <div class="modal-card">
        <div class="modal-header">
          <h3 class="modal-title" id="connectionModalTitle">
            <i data-lucide="database" style="color: var(--accent-primary);"></i>
            Add Redis Connection
          </h3>
          <button type="button" class="btn-icon" id="btnCloseModal">
            <i data-lucide="x"></i>
          </button>
        </div>

        <form id="connectionForm">
          <div class="modal-body">
            <div class="form-group">
              <label class="form-label" for="connName">Connection Name *</label>
              <input class="form-input" type="text" id="connName" name="name" placeholder="e.g. Staging Cluster, Local Redis" required value="New Connection">
            </div>

            <div class="form-row">
              <div class="form-group">
                <label class="form-label" for="connEnv">Environment *</label>
                <select class="form-input" id="connEnv" name="env">
                  <option value="LOCAL">LOCAL</option>
                  <option value="DEV" selected>DEV</option>
                  <option value="UAT">UAT</option>
                  <option value="PROD">PROD</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="connTypeSelect">Connection Type</label>
                <select class="form-input" id="connTypeSelect" name="conn_type">
                  <option value="standalone" selected>Standalone Redis</option>
                  <option value="cluster">Redis Cluster (Multi-Node)</option>
                  <option value="sentinel">Redis Sentinel (HA)</option>
                </select>
              </div>
            </div>

            <div class="form-row" id="connHostPortRow">
              <div class="form-group">
                <label class="form-label" for="connHost" id="connHostLabel">Host *</label>
                <input class="form-input" type="text" id="connHost" name="host" placeholder="localhost" required value="localhost">
              </div>
              <div class="form-group">
                <label class="form-label" for="connPort" id="connPortLabel">Port *</label>
                <input class="form-input" type="number" id="connPort" name="port" placeholder="6379" required value="6379">
              </div>
            </div>

            <div class="form-group" id="clusterNodesGroup" style="display: none;">
              <div class="cluster-nodes-panel">
                <div class="cluster-discover-header">
                  <div style="display: flex; align-items: center; gap: 0.4rem;">
                    <i data-lucide="network" style="width: 15px; height: 15px; color: #a855f7;"></i>
                    <strong style="font-size: 0.8rem; color: var(--text-primary);">Cluster Nodes & Discovery</strong>
                    <span id="clusterNodeCountBadge" class="cluster-node-count-badge">0 configured</span>
                  </div>
                  <button type="button" class="cluster-discover-btn" id="btnAutoDiscoverCluster" title="Connect to the seed node above to automatically discover all cluster nodes">
                    <i data-lucide="sparkles" style="width: 13px; height: 13px;"></i>
                    <span>Auto-Discover Nodes</span>
                  </button>
                </div>

                <div id="clusterDiscoveryStatus" class="cluster-discovery-status" style="display: none;"></div>

                <div style="font-size: 0.72rem; color: var(--text-muted); margin-bottom: 0.35rem;">
                  Configured seed nodes for high-availability cluster discovery:
                </div>

                <div id="clusterNodesList" class="cluster-nodes-list"></div>

                <div class="cluster-add-node-bar">
                  <input class="form-input" type="text" id="inputCustomClusterNode" placeholder="Add node e.g. 127.0.0.1:7001" style="font-size: 0.78rem; padding: 0.35rem 0.6rem;">
                  <button type="button" class="btn btn-secondary" id="btnAddCustomClusterNode" style="padding: 0.35rem 0.75rem; font-size: 0.78rem; white-space: nowrap;">
                    <i data-lucide="plus" style="width: 13px; height: 13px;"></i> Add Node
                  </button>
                </div>
              </div>
            </div>

            <div class="form-row" id="connDbRow">
              <div class="form-group" id="connDbGroup">
                <label class="form-label" for="connDb">Database Index</label>
                <input class="form-input" type="number" id="connDb" name="db" min="0" max="15" value="0">
              </div>
              <div class="form-group">
                <label class="form-label" for="connUsername">Username</label>
                <input class="form-input" type="text" id="connUsername" name="username" placeholder="Optional (Redis ACL)">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="connPassword">Password</label>
              <input class="form-input" type="password" id="connPassword" name="password" placeholder="Leave empty if none">
            </div>

            <div style="display: flex; gap: 1.5rem; margin-top: 0.25rem; flex-wrap: wrap;">
              <label class="form-checkbox-group">
                <input type="checkbox" id="connTls" name="use_tls">
                <span>Use TLS/SSL</span>
              </label>
              <label class="form-checkbox-group">
                <input type="checkbox" id="connAutoActivate" name="auto_activate" checked>
                <span>Activate on save</span>
              </label>
              <label class="form-checkbox-group" title="Locks all mutating operations (delete, TTL, client kill, slowlog reset). Automatically enabled for PROD.">
                <input type="checkbox" id="connReadOnly" name="read_only">
                <span style="display: inline-flex; align-items: center; gap: 4px;">Read-Only Mode 🔒</span>
              </label>
            </div>

            <div id="testResultBox" class="test-result-box"></div>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" id="btnTestConnModal">
              <i data-lucide="zap"></i>
              Test Connection
            </button>
            <div style="display: flex; gap: 0.5rem;">
              <button type="button" class="btn btn-secondary" id="btnCancelModal">Cancel</button>
              <button type="submit" class="btn btn-primary" id="btnSaveConn">Save Connection</button>
            </div>
          </div>
        </form>
      </div>
    </div>

    <!-- Phase 2: Key Inspector Detail Modal (Dialog) -->
    <div class="modal-backdrop" id="keyDetailModal" role="dialog" aria-modal="true" aria-labelledby="detailKeyTitle">
      <div class="detail-modal-card">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem; min-width: 0;">
            <i data-lucide="database" style="color: var(--accent-primary); flex-shrink: 0;"></i>
            <span class="modal-title" id="detailKeyTitle" style="font-family: var(--font-mono); font-size: 0.95rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Key Details</span>
            <button type="button" class="btn-icon" id="btnCopyKeyName" title="Copy key name">
              <i data-lucide="copy" style="width: 14px; height: 14px;"></i>
            </button>
          </div>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <button type="button" class="btn btn-secondary" id="btnDownloadKeyValue" title="Download the full value of this key" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
              <i data-lucide="download" style="width: 13px; height: 13px;"></i>
              Download Value
            </button>
            <button type="button" class="btn btn-danger" id="btnDeleteKeyFromDetail" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
              <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
              Delete Key
            </button>
            <button type="button" class="btn-icon" id="btnCloseDetailModal">
              <i data-lucide="x"></i>
            </button>
          </div>
        </div>

        <div class="detail-header-meta" id="detailHeaderMeta"></div>
        <div class="detail-body-content" id="detailBodyContent"></div>
      </div>
    </div>

    <!-- Safe Delete Confirmation Modal (Dialog) -->
    <div class="modal-backdrop" id="deleteKeyConfirmModal" role="dialog" aria-modal="true">
      <div class="danger-confirm-card">
        <div class="danger-header">
          <div style="display: flex; align-items: center; gap: 0.5rem; font-weight: 700;">
            <i data-lucide="alert-circle" style="width: 20px; height: 20px;"></i>
            <span>Confirm Key Deletion</span>
          </div>
          <button type="button" class="btn-icon" id="btnCloseDeleteConfirmModal" style="color: #fca5a5;">
            <i data-lucide="x"></i>
          </button>
        </div>

        <div style="padding: 1.5rem; display: flex; flex-direction: column; gap: 0.85rem;">
          <p style="font-size: 0.85rem; color: var(--text-secondary); line-height: 1.5;">
            This operation is <strong style="color: #f87171;">irreversible</strong>. The key and all its associated data will be immediately removed from Redis:
          </p>

          <div class="key-delete-target-badge" id="deleteKeyTargetName">key:name</div>

          <div style="margin-top: 0.25rem;">
            <label style="font-size: 0.75rem; text-transform: uppercase; font-weight: 600; color: var(--text-muted); letter-spacing: 0.05em;">
              Type <span style="color: var(--accent-danger); font-family: var(--font-mono);">CONFIRM</span> to enable deletion:
            </label>
            <input type="text" id="inputConfirmDelete" class="confirm-input-field" placeholder="Type CONFIRM here" autocomplete="off">
          </div>
        </div>

        <div style="padding: 1rem 1.5rem; background: rgba(0,0,0,0.3); border-top: 1px solid rgba(239, 68, 68, 0.25); display: flex; justify-content: flex-end; gap: 0.6rem;">
          <button type="button" class="btn btn-secondary" id="btnCancelDeleteConfirm">Cancel</button>
          <button type="button" class="btn-danger-confirm" id="btnSubmitDeleteKey" disabled>
            Delete Permanently
          </button>
        </div>
      </div>
    </div>

    <!-- Keyspace by Node Modal (Dialog) -->
    <div class="modal-backdrop" id="keyspaceNodesModal" role="dialog" aria-modal="true">
      <div class="clients-modal-card" style="max-width: 820px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <i data-lucide="database" style="width: 20px; height: 20px; color: var(--accent-primary);"></i>
            <h3 class="modal-title">Keyspace by Node</h3>
            <span class="badge-db" id="keyspaceTotalBadge">0 keys</span>
          </div>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <button type="button" class="btn btn-secondary" id="btnKeyspaceOpenTopology" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
              <i data-lucide="layers" style="width: 13px; height: 13px;"></i>
              Topology
            </button>
            <button type="button" class="btn btn-secondary" id="btnRefreshKeyspaceModal" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;">
              <i data-lucide="refresh-cw" style="width: 13px; height: 13px;"></i>
              Refresh
            </button>
            <button type="button" class="btn-icon" id="btnCloseKeyspaceModal">
              <i data-lucide="x"></i>
            </button>
          </div>
        </div>
        <div style="flex: 1; overflow-y: auto; padding: 0.75rem 1.25rem;" id="keyspaceNodesContainer">
          <div style="padding: 2.5rem; text-align: center; color: var(--text-muted);">Fetching node key counts...</div>
        </div>
      </div>
    </div>

    <!-- Export Keys Modal (Dialog) -->
    <div class="modal-backdrop" id="exportKeysModal" role="dialog" aria-modal="true">
      <div class="config-modal-card" style="max-width: 480px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <i data-lucide="download" style="color: var(--accent-primary); width: 20px; height: 20px;"></i>
            <div>
              <h3 class="modal-title">Export Matched Keys</h3>
              <div style="font-size: 0.72rem; color: var(--text-muted);">Export key names, data types, and TTLs</div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseExportModal">
            <i data-lucide="x"></i>
          </button>
        </div>
        <div style="padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem;">
          <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; padding: 0.75rem 1rem; font-size: 0.8rem;">
            <div style="display: flex; justify-content: space-between;">
              <span>Pattern:</span>
              <code id="exportPatternDisplay" style="color: var(--accent-primary); font-weight: 600;">*</code>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
              <span>Type Filter:</span>
              <span id="exportTypeDisplay" style="font-weight: 500;">All Types</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
              <span>TTL Filter:</span>
              <span id="exportTtlDisplay" style="font-weight: 500;">All TTLs</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
              <span>Loaded in Browser:</span>
              <strong id="exportLoadedCount">0 keys</strong>
            </div>
          </div>

          <div>
            <label style="font-size: 0.78rem; font-weight: 600; color: var(--text-secondary); margin-bottom: 0.4rem; display: block;">Export Format</label>
            <div style="display: flex; gap: 1rem;">
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportFormatRadio" value="csv" checked>
                <span>CSV (Key, Type, TTL)</span>
              </label>
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportFormatRadio" value="txt">
                <span>TXT (Keys only)</span>
              </label>
            </div>
          </div>

          <div>
            <label style="font-size: 0.78rem; font-weight: 600; color: var(--text-secondary); margin-bottom: 0.4rem; display: block;">Export Scope</label>
            <div style="display: flex; flex-direction: column; gap: 0.4rem;">
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportScopeRadio" value="loaded" checked>
                <span>Currently Loaded Keys (<strong id="exportScopeLoadedText">0</strong>)</span>
              </label>
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportScopeRadio" value="all">
                <span>All Matched Keys in Database (Scans Redis)</span>
              </label>
            </div>
          </div>
        </div>
        <div style="padding: 0.85rem 1.25rem; background: rgba(0,0,0,0.25); border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end; gap: 0.6rem;">
          <button type="button" class="btn btn-secondary" id="btnCancelExportModal">Cancel</button>
          <button type="button" class="btn btn-primary" id="btnExecuteExport" style="display: flex; align-items: center; gap: 0.35rem;">
            <i data-lucide="download" style="width: 14px; height: 14px;"></i>
            <span>Download</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Export Slowlog Modal (Dialog) -->
    <div class="modal-backdrop" id="exportSlowlogModal" role="dialog" aria-modal="true">
      <div class="config-modal-card" style="max-width: 480px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <i data-lucide="download" style="color: #38bdf8; width: 20px; height: 20px;"></i>
            <div>
              <h3 class="modal-title">Export Slowlog Entries</h3>
              <div style="font-size: 0.72rem; color: var(--text-muted);">Download slow query telemetry and command arguments</div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseExportSlowlogModal">
            <i data-lucide="x"></i>
          </button>
        </div>
        <div style="padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem;">
          <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; padding: 0.75rem 1rem; font-size: 0.8rem;">
            <div style="display: flex; justify-content: space-between;">
              <span style="color: var(--text-muted);">Time Window:</span>
              <strong id="exportSlowlogTimeWindowDisplay" style="color: #38bdf8;">All</strong>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
              <span style="color: var(--text-muted);">Min Latency:</span>
              <span id="exportSlowlogMinLatencyDisplay" style="font-weight: 500;">All (&gt; 0ms)</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
              <span style="color: var(--text-muted);">Filtered Entries:</span>
              <strong id="exportSlowlogFilteredCount" style="color: var(--accent-primary);">0 entries</strong>
            </div>
            <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
              <span style="color: var(--text-muted);">Total Buffer:</span>
              <span id="exportSlowlogTotalCount" style="color: var(--text-secondary);">0 entries</span>
            </div>
          </div>

          <div>
            <label style="font-size: 0.78rem; font-weight: 600; color: var(--text-secondary); margin-bottom: 0.4rem; display: block;">Export Format</label>
            <div style="display: flex; gap: 1rem;">
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportSlowlogFormatRadio" value="json" checked>
                <span>JSON (Full telemetry &amp; args array)</span>
              </label>
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportSlowlogFormatRadio" value="csv">
                <span>CSV (Spreadsheet compatible)</span>
              </label>
            </div>
          </div>

          <div>
            <label style="font-size: 0.78rem; font-weight: 600; color: var(--text-secondary); margin-bottom: 0.4rem; display: block;">Export Scope</label>
            <div style="display: flex; flex-direction: column; gap: 0.4rem;">
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportSlowlogScopeRadio" value="filtered" checked>
                <span>Currently Filtered Entries (<strong id="exportSlowlogScopeFilteredText">0</strong>)</span>
              </label>
              <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; cursor: pointer;">
                <input type="radio" name="exportSlowlogScopeRadio" value="all">
                <span>All Loaded Buffer Entries (<strong id="exportSlowlogScopeAllText">0</strong>)</span>
              </label>
            </div>
          </div>
        </div>
        <div style="padding: 0.85rem 1.25rem; background: rgba(0,0,0,0.25); border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end; gap: 0.6rem;">
          <button type="button" class="btn btn-secondary" id="btnCancelExportSlowlogModal">Cancel</button>
          <button type="button" class="btn btn-primary" id="btnExecuteExportSlowlog" style="display: flex; align-items: center; gap: 0.35rem; background: #38bdf8; border-color: #38bdf8; color: #07090e; font-weight: 600;">
            <i data-lucide="download" style="width: 14px; height: 14px;"></i>
            <span>Download Export</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Slowlog Command Zoom & Detailed Inspector Modal -->
    <div class="modal-backdrop" id="slowlogDetailModal" role="dialog" aria-modal="true">
      <div class="config-modal-card slowlog-detail-card">
        <div class="modal-header" style="flex-shrink: 0;">
          <div style="display: flex; align-items: center; gap: 0.65rem;">
            <i data-lucide="zoom-in" style="color: #38bdf8; width: 22px; height: 22px;"></i>
            <div>
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <h3 class="modal-title" id="slowlogDetailTitle">Slowlog Command Details</h3>
                <span id="slowlogDetailDurationBadge" class="badge-duration badge-duration-warning" style="font-size: 0.75rem;">-- ms</span>
              </div>
              <div id="slowlogDetailSubtitle" style="font-size: 0.72rem; color: var(--text-muted);">
                Entry #-- • Timestamp: --
              </div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseSlowlogDetailModal">
            <i data-lucide="x"></i>
          </button>
        </div>

        <div id="slowlogDetailBody" style="padding: 1.25rem; overflow-y: auto; display: flex; flex-direction: column; gap: 1rem; flex: 1;">
          <!-- Content dynamically rendered by slowlog.js -->
        </div>

        <div class="modal-actions" style="padding: 0.75rem 1.25rem; background: var(--bg-secondary); border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; flex-shrink: 0;">
          <div id="slowlogDetailFooterTelemetry" style="font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono);">
            --
          </div>
          <button type="button" class="btn btn-secondary" id="btnDismissSlowlogDetailModal">Close</button>
        </div>
      </div>
    </div>

    <!-- Namespace & Key Hygiene Studio Modal (Phase 3) -->
    <div class="modal-backdrop" id="namespaceModal" style="display: none;" role="dialog" aria-modal="true">
      <div class="config-modal-card" style="max-width: 820px; border-top: 3px solid #a78bfa;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <i data-lucide="pie-chart" style="color: #a78bfa; width: 20px; height: 20px;"></i>
            <div>
              <h3 class="modal-title" style="color: #c4b5fd;">Namespace & Key Hygiene Studio</h3>
              <div id="nsStudioSubtitle" style="font-size: 0.72rem; color: var(--text-muted);">
                Analyzed from Browser In-Memory Keyspace • Zero Redis Load
              </div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseNamespaceModal">
            <i data-lucide="x"></i>
          </button>
        </div>

        <div style="padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem;">
          <!-- Empty State if no keys loaded -->
          <div id="nsEmptyState" style="display: none; text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
            <i data-lucide="database" style="width: 32px; height: 32px; color: var(--text-muted); margin-bottom: 0.5rem; display: inline-block;"></i>
            <div style="font-weight: 600; font-size: 0.9rem;">No Keys Loaded in Memory</div>
            <div style="font-size: 0.75rem; margin-top: 0.25rem;">
              Load keys in the Keys Browser first to run zero-Redis namespace tokenization and hygiene linting.
            </div>
          </div>

          <!-- Content Wrapper -->
          <div id="nsContentWrapper" style="display: flex; flex-direction: column; gap: 1rem;">
            <!-- KPI Summary Cards -->
            <div class="ns-kpi-grid">
              <div class="ns-kpi-card">
                <span class="ns-kpi-label">Analyzed Keys</span>
                <span class="ns-kpi-value" id="kpiNsTotalKeys">0</span>
              </div>
              <div class="ns-kpi-card">
                <span class="ns-kpi-label">Distinct Namespaces</span>
                <span class="ns-kpi-value" id="kpiNsCount">0</span>
              </div>
              <div class="ns-kpi-card">
                <span class="ns-kpi-label">Top Namespace</span>
                <span class="ns-kpi-value" id="kpiNsTop">—</span>
              </div>
              <div class="ns-kpi-card">
                <span class="ns-kpi-label">Key Hygiene Status</span>
                <span class="ns-kpi-value" id="kpiNsHygiene">0 Flags</span>
              </div>
            </div>

            <!-- Sub Navigation Tabs -->
            <div class="ns-tab-bar">
              <button type="button" class="ns-tab-btn active" id="tabBtnNsDistribution">
                <i data-lucide="folder-tree" style="width: 13px; height: 13px;"></i>
                <span>Namespace Distribution</span>
                <span class="ns-tab-badge" id="badgeNsDistCount">0</span>
              </button>
              <button type="button" class="ns-tab-btn" id="tabBtnNsHygiene">
                <i data-lucide="shield-alert" style="width: 13px; height: 13px;"></i>
                <span>Key Hygiene & Linting</span>
                <span class="ns-tab-badge" id="badgeNsHygCount">0</span>
              </button>
            </div>

            <!-- Tab 1: Namespace Distribution Pane -->
            <div class="ns-pane" id="paneNsDistribution">
              <div class="ns-table-container">
                <table class="ns-table">
                  <thead>
                    <tr>
                      <th>Prefix / Namespace</th>
                      <th>Key Count</th>
                      <th>Share (% of Keys)</th>
                      <th>Data Types</th>
                      <th style="text-align: right;">Action</th>
                    </tr>
                  </thead>
                  <tbody id="tbodyNsDistribution">
                    <!-- Populated dynamically -->
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Tab 2: Key Hygiene & Linting Pane -->
            <div class="ns-pane" id="paneNsHygiene" style="display: none;">
              <div class="hygiene-filter-bar">
                <span style="font-size: 0.74rem; color: var(--text-muted); font-weight: 600;">FILTER ANOMALIES:</span>
                <button type="button" class="hygiene-cat-pill active" data-cat="all">All</button>
                <button type="button" class="hygiene-cat-pill" data-cat="delimiter">Delimiters</button>
                <button type="button" class="hygiene-cat-pill" data-cat="whitespace">Whitespace</button>
                <button type="button" class="hygiene-cat-pill" data-cat="non-ascii">Non-ASCII</button>
                <button type="button" class="hygiene-cat-pill" data-cat="long">Length</button>
                <button type="button" class="hygiene-cat-pill" data-cat="missing">Root</button>
              </div>

              <div class="ns-table-container">
                <table class="ns-table">
                  <thead>
                    <tr>
                      <th>Offending Key</th>
                      <th>Hygiene Issue</th>
                      <th>Diagnostic Description</th>
                      <th style="text-align: right;">Action</th>
                    </tr>
                  </thead>
                  <tbody id="tbodyNsHygiene">
                    <!-- Populated dynamically -->
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Bulk Delete Modal (Dialog) -->
    <div class="modal-backdrop" id="bulkDeleteModal" role="dialog" aria-modal="true">
      <div class="config-modal-card" style="max-width: 520px; border-top: 3px solid var(--accent-danger);">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <i data-lucide="trash-2" style="color: var(--accent-danger); width: 20px; height: 20px;"></i>
            <div>
              <h3 class="modal-title" style="color: var(--accent-danger);">Bulk Delete (UNLINK)</h3>
              <div style="font-size: 0.72rem; color: var(--text-muted);">Non-blocking key deletion in batches per node</div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseBulkDeleteModal">
            <i data-lucide="x"></i>
          </button>
        </div>

        <div style="padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem;">
          <div id="bulkDeleteProdBanner" style="display: none; background: rgba(239, 68, 68, 0.15); border: 1px solid var(--accent-danger); border-radius: 6px; padding: 0.75rem; color: #fca5a5; font-size: 0.8rem;">
            <div style="font-weight: 700; display: flex; align-items: center; gap: 0.35rem; color: var(--accent-danger);">
              <i data-lucide="alert-triangle" style="width: 15px; height: 15px;"></i>
              CRITICAL: PRODUCTION ENVIRONMENT
            </div>
            <div style="margin-top: 0.25rem; font-size: 0.75rem;">
              You are performing a destructive bulk deletion on a <strong>PROD</strong> connection. Extra confirmation is required.
            </div>
          </div>

          <div id="bulkDeleteDryRunStatus" style="font-size: 0.8rem; color: var(--text-muted); text-align: center; padding: 1.5rem 0;">
            <i data-lucide="refresh-cw" class="spin" style="width: 18px; height: 18px; margin-bottom: 0.4rem; display: inline-block;"></i>
            <div>Calculating dry-run count across Redis cluster...</div>
          </div>

          <div id="bulkDeleteDetails" style="display: none; flex-direction: column; gap: 0.85rem;">
            <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; padding: 0.75rem 1rem; font-size: 0.8rem;">
              <div style="display: flex; justify-content: space-between;">
                <span>Pattern:</span>
                <code id="bdPatternDisplay" style="font-weight: 600; color: var(--accent-danger);">*</code>
              </div>
              <div style="display: flex; justify-content: space-between; margin-top: 0.25rem;">
                <span>Type Filter:</span>
                <span id="bdTypeDisplay" style="font-weight: 500;">All Types</span>
              </div>
              <div style="display: flex; justify-content: space-between; margin-top: 0.25rem; font-weight: 700; font-size: 0.85rem;">
                <span>Total Matched Keys:</span>
                <span id="bdCountDisplay" style="color: var(--accent-danger);">0</span>
              </div>
              <div id="bdPerNodeBreakdown" style="margin-top: 0.5rem; font-size: 0.73rem; color: var(--text-muted); border-top: 1px solid var(--border-color); padding-top: 0.35rem;"></div>
            </div>

            <div id="bdSampleKeysSection" style="font-size: 0.75rem;">
              <div style="color: var(--text-muted); margin-bottom: 0.25rem;">Sample keys to be unlinked:</div>
              <div id="bdSampleKeysList" style="font-family: var(--font-mono); font-size: 0.72rem; background: rgba(0,0,0,0.25); padding: 0.5rem; border-radius: 4px; max-height: 80px; overflow-y: auto;"></div>
            </div>

            <div>
              <label style="font-size: 0.78rem; font-weight: 600; color: var(--text-secondary); display: block; margin-bottom: 0.25rem;">
                Type <strong id="bdRequiredCountText" style="color: var(--accent-danger); font-family: var(--font-mono);">0</strong> to confirm count:
              </label>
              <input type="text" id="bdCountConfirmInput" class="confirm-input-field" placeholder="Type key count here..." autocomplete="off">
            </div>

            <div id="bdProdConfirmGroup" style="display: none;">
              <label style="font-size: 0.78rem; font-weight: 600; color: var(--accent-danger); display: block; margin-bottom: 0.25rem;">
                Type <strong>PROD</strong> to confirm production deletion:
              </label>
              <input type="text" id="bdProdConfirmInput" class="confirm-input-field" placeholder="Type PROD here..." autocomplete="off" style="border-color: var(--accent-danger);">
            </div>
          </div>
        </div>

        <div style="padding: 0.85rem 1.25rem; background: rgba(0,0,0,0.25); border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end; gap: 0.6rem;">
          <button type="button" class="btn btn-secondary" id="btnCancelBulkDelete">Cancel</button>
          <button type="button" class="btn-danger-confirm" id="btnConfirmBulkDelete" disabled>
            <i data-lucide="trash-2" style="width: 14px; height: 14px; display: inline-block; vertical-align: middle; margin-right: 4px;"></i>
            Unlink Keys
          </button>
        </div>
      </div>
    </div>

    <!-- Deep Cluster Scan Safety Confirmation Modal -->
    <div class="modal-backdrop" id="deepScanSafetyModal" role="dialog" aria-modal="true">
      <div class="config-modal-card" style="max-width: 500px;">
        <div class="modal-header">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <i data-lucide="shield-alert" style="color: #fbbf24; width: 22px; height: 22px;"></i>
            <div>
              <h3 class="modal-title">Deep Cluster Keyspace Scan</h3>
              <div style="font-size: 0.72rem; color: var(--text-muted);">Non-blocking cluster memory & TTL audit</div>
            </div>
          </div>
          <button type="button" class="btn-icon" id="btnCloseDeepScanModal">
            <i data-lucide="x"></i>
          </button>
        </div>
        <div style="padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem;">
          <div style="background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 6px; padding: 0.85rem 1rem; font-size: 0.8rem; line-height: 1.5; color: var(--text-secondary);">
            <div style="display: flex; gap: 0.5rem; align-items: flex-start; margin-bottom: 0.4rem;">
              <i data-lucide="info" style="color: #fbbf24; width: 16px; height: 16px; flex-shrink: 0; margin-top: 2px;"></i>
              <strong style="color: var(--text-primary);">Zero-Downtime Safe Execution</strong>
            </div>
            This scan uses cursor-based <code>SCAN</code> across primary nodes with a bounded concurrency pool (25 workers) and event loop yielding. Redis single-threaded execution will <strong>NOT</strong> be blocked.
          </div>
          <div style="font-size: 0.8rem; color: var(--text-secondary); line-height: 1.45;">
            Expected behavior during deep profiling:
            <ul style="margin: 0.4rem 0 0 1.2rem; padding: 0;">
              <li>Keys analyzed: up to <strong>25,000 keys</strong> (or custom limit)</li>
              <li>TTL expiry horizon buckets & space reclaim forecast</li>
              <li>Full audit of persistent keys leaking RAM without TTL</li>
            </ul>
          </div>
        </div>
        <div class="modal-actions" style="padding: 1rem 1.25rem; background: var(--bg-secondary); border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end; gap: 0.75rem;">
          <button type="button" class="btn btn-secondary" id="btnCancelDeepScan">Cancel</button>
          <button type="button" class="btn btn-primary" id="btnConfirmDeepScan" style="background: #f59e0b; border-color: #f59e0b; color: #000; font-weight: 600;">
            <i data-lucide="zap" style="width: 14px; height: 14px;"></i>
            Run Deep Scan
          </button>
        </div>
      </div>
    </div>
  `;
}

// Periodic Health Status & Vitals Polling
export async function refreshStatus() {
  const targetConnId = state.selectedConnectionId;
  const connContainer = document.getElementById("topConnContainer");
  const vitalsContainer = document.getElementById("topVitalsContainer");

  try {
    const res = await fetch("/api/status");
    if (!res.ok) return;
    const s = await res.json();
    if (targetConnId && state.selectedConnectionId !== targetConnId) return;

    if (s.connected) {
      const activeConn = state.cachedConnections.find(c => c.is_selected) || state.cachedConnections.find(c => c.id === s.connection_id) || state.cachedConnections.find(c => c.is_connected);
      const isCluster = (activeConn && activeConn.conn_type === "cluster") || (s.cluster_nodes && s.cluster_nodes.length > 0) || s.is_cluster;
      const totalNodes = s.cluster_nodes_count || (s.node_stats && s.node_stats.length > 0 ? s.node_stats.length : 1);
      const masterStats = (s.node_stats || []).filter(n => n.role === "master");
      state.lastStatus = s;
      loadDelimitersForActiveConnection(s.connection_id || activeConn?.id);
      updateBulkDeleteToolbarVisibility();
      updateAllPaneClusterContexts(activeConn);

      if (connContainer) {
        const envVal = (s.env || activeConn?.env || "LOCAL").toUpperCase();
        connContainer.innerHTML = `
          <div class="top-conn-badge">
            <span class="status-indicator connected"></span>
            <span class="top-conn-name" title="${escapeHtml(s.connection_name || 'Connected')}">${escapeHtml(s.connection_name || "Connected")}</span>
            <span class="badge-env badge-env-${envVal.toLowerCase()}" style="font-size: 0.65rem; padding: 0.1rem 0.35rem; margin-right: 0.25rem;">${envVal}</span>
            ${s.read_only ? `<span class="badge-readonly" title="Read-Only Mode: All write, update, and delete actions are locked" style="margin-right: 0.25rem;"><i data-lucide="lock"></i> READ ONLY</span>` : ''}
            <span class="top-conn-endpoint">${s.host}:${s.port}</span>
            <span class="top-conn-tag">${isCluster ? 'CLUSTER' : `DB${s.db}`}</span>
            <button type="button" class="top-conn-disconnect" id="btnTopDisconnect" title="Disconnect ${escapeHtml(s.connection_name || 'instance')}">
              <i data-lucide="power" style="width: 12px; height: 12px;"></i>
            </button>
          </div>
        `;
      }

      if (vitalsContainer) {
        vitalsContainer.innerHTML = `
          <div class="top-vitals-capsule">
            <div class="vital-item clickable" id="btnOpenTopologyTop" title="View Cluster Topology & Node Health">
              <i data-lucide="layers" style="width: 12px; height: 12px; color: ${isCluster ? '#a78bfa' : 'var(--accent-primary)'};"></i>
              <span class="vital-val" style="color: ${isCluster ? '#c084fc' : 'var(--accent-primary)'};">
                ${isCluster ? `${totalNodes} ${totalNodes === 1 ? 'Node' : 'Nodes'}` : `1 Node`}
              </span>
            </div>

            <span class="vital-divider"></span>

            <div class="vital-item" title="PING round-trip latency">
              <i data-lucide="zap" style="width: 11px; height: 11px; color: var(--accent-success);"></i>
              <span class="vital-val" style="color: var(--accent-success);">${s.latency_ms} ms</span>
            </div>

            <span class="vital-divider"></span>

            <div class="vital-item${masterStats.length ? ' clickable' : ''}" id="btnOpenKeyspaceTop" title="${masterStats.length ? `Total keys across ${masterStats.length} master nodes. Click for per-node breakdown` : 'Total keys in active keyspace'}">
              <span class="vital-label">Keys:</span>
              <span class="vital-val">${(s.dbsize || 0).toLocaleString()}</span>
            </div>

            <span class="vital-divider"></span>

            <div class="vital-item clickable" id="btnOpenMemoryTop" title="Memory usage. Click to open Memory Analysis & BigKeys Profiler">
              <i data-lucide="pie-chart" style="width: 12px; height: 12px; color: #a78bfa;"></i>
              <span class="vital-val" style="color: #c084fc;">${s.used_memory_human || "N/A"}</span>
            </div>

            <span class="vital-divider"></span>

            <div class="vital-item clickable" id="btnOpenClientsModal" title="Connected clients. Click to view clients list">
              <i data-lucide="users" style="width: 12px; height: 12px; color: #38bdf8;"></i>
              <span class="vital-val" style="color: #38bdf8;">${s.connected_clients || 1}</span>
            </div>

            <span class="vital-divider"></span>

            <div class="vital-item" title="Redis server version">
              <span class="vital-label">v${s.redis_version}</span>
            </div>
          </div>
        `;
      }

      // Update workspace tab badges
      const tabBadgeKeys = document.getElementById("tabBadgeKeys");
      if (tabBadgeKeys) tabBadgeKeys.textContent = (s.dbsize || 0).toLocaleString();

      const tabBadgeTopology = document.getElementById("tabBadgeTopology");
      if (tabBadgeTopology) tabBadgeTopology.textContent = isCluster ? `${totalNodes} Nodes` : `1 Node`;

      const tabBadgeClients = document.getElementById("tabBadgeClients");
      if (tabBadgeClients) tabBadgeClients.textContent = String(s.connected_clients || 1);

      setupIcons();

      const btnDisconnectTop = document.getElementById("btnTopDisconnect");
      if (btnDisconnectTop) {
        btnDisconnectTop.addEventListener("click", () => {
          if (s.connection_id) {
            disconnectCluster(s.connection_id);
          }
        });
      }
      const btnClients = document.getElementById("btnOpenClientsModal");
      if (btnClients) {
        btnClients.addEventListener("click", openClientsModal);
      }
      const btnTopTopology = document.getElementById("btnOpenTopologyTop");
      if (btnTopTopology) {
        btnTopTopology.addEventListener("click", () => openTopologyModal(null, true));
      }
      const btnKeyspaceTop = document.getElementById("btnOpenKeyspaceTop");
      if (btnKeyspaceTop && masterStats.length) {
        btnKeyspaceTop.addEventListener("click", openKeyspaceModal);
      }
      const btnMemoryTop = document.getElementById("btnOpenMemoryTop");
      if (btnMemoryTop) {
        btnMemoryTop.addEventListener("click", openMemoryModal);
      }
    } else {
      if (connContainer) {
        connContainer.innerHTML = `
          <div class="top-conn-badge disconnected">
            <span class="status-indicator disconnected"></span>
            <span class="top-conn-name">Disconnected</span>
            ${s.error ? `<span class="top-conn-error" title="${escapeHtml(s.error)}">${escapeHtml(s.error)}</span>` : ''}
          </div>
        `;
      }
      if (vitalsContainer) {
        vitalsContainer.innerHTML = `
          <div class="top-vitals-idle">
            <span>Select or connect an instance to browse keys & diagnostics</span>
          </div>
        `;
      }
      setupIcons();
      if (state.totalScanned === 0 && state.keysTableRows.length === 0) {
        renderEmptyWorkspace();
      }
    }
  } catch (err) {
    if (connContainer) {
      connContainer.innerHTML = `
        <div class="top-conn-badge disconnected">
          <span class="status-indicator disconnected"></span>
          <span class="top-conn-name">Network Error</span>
        </div>
      `;
    }
    if (vitalsContainer) {
      vitalsContainer.innerHTML = "";
    }
    setupIcons();
  }
}

function setupGlobalEventListeners() {
  const btnRefreshStats = document.getElementById("btnRefreshStats");
  if (btnRefreshStats) btnRefreshStats.addEventListener("click", refreshStatus);

  // Cluster config modal backdrop click & header close
  const clusterConfigModal = document.getElementById("clusterConfigModal");
  const btnCloseConfigHeader = document.getElementById("btnCloseConfigModalHeader");
  if (btnCloseConfigHeader && clusterConfigModal) {
    btnCloseConfigHeader.addEventListener("click", () => clusterConfigModal.classList.remove("active"));
  }
  if (clusterConfigModal) {
    clusterConfigModal.addEventListener("click", (e) => {
      if (e.target === clusterConfigModal) clusterConfigModal.classList.remove("active");
    });
  }

  // Sidebar toggle & shortcut
  const sidebar = document.querySelector(".sidebar");
  const btnToggleSidebar = document.getElementById("btnToggleSidebar");
  const btnShowSidebar = document.getElementById("btnShowSidebar");

  const toggleSidebar = (collapse) => {
    if (!sidebar) return;
    const shouldCollapse = collapse !== undefined ? collapse : !sidebar.classList.contains("collapsed");
    sidebar.classList.toggle("collapsed", shouldCollapse);
    if (btnShowSidebar) {
      btnShowSidebar.style.display = shouldCollapse ? "inline-flex" : "none";
    }
    localStorage.setItem("redis_insight_sidebar_collapsed", shouldCollapse ? "true" : "false");
    setupIcons();
  };

  if (btnToggleSidebar) btnToggleSidebar.addEventListener("click", () => toggleSidebar(true));
  if (btnShowSidebar) btnShowSidebar.addEventListener("click", () => toggleSidebar(false));

  const savedSidebar = localStorage.getItem("redis_insight_sidebar_collapsed");
  if (savedSidebar === "true") {
    toggleSidebar(true);
  }

  // Shortcut Ctrl+B to toggle sidebar
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      toggleSidebar();
    }
  });

  // Global Escape key handler
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      // 1. Check if any dialog modal is active
      const dialogModal = document.querySelector(".modal-backdrop:not(.ws-dashboard-pane).active");
      if (dialogModal) {
        dialogModal.classList.remove("active");
        if (dialogModal.id === "namespaceModal") {
          dialogModal.style.display = "none";
        }
        return;
      }
      // 2. If no dialog modal is active and currently on analytical tab, return to keys tab
      if (state.activeWorkspaceTab && state.activeWorkspaceTab !== "keys") {
        switchWorkspaceTab("keys");
      }
    }
  });

  // Auto-refresh config on window focus
  window.addEventListener("focus", () => {
    loadConnections();
  });

  // Background vitals heartbeat (15s)
  setInterval(refreshStatus, 15000);
}

async function startApp() {
  renderAppShell();
  setupIcons();
  initWorkspaceTabs();

  // Setup event listeners in each module
  setupConnectionsEventListeners();
  setupKeysEventListeners();
  setupBenchmarkEventListeners();
  setupMemoryEventListeners();
  setupSlowlogEventListeners();
  setupTopologyEventListeners();
  setupClientsEventListeners();
  initPubSubModule();
  setupInspectorEventListeners();
  setupActionsEventListeners();
  setupGlobalEventListeners();

  // Load initial data
  await loadConnections();
  await refreshStatus();
  await resetAndScan();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startApp);
} else {
  startApp();
}
