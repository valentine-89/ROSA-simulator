(function () {
  "use strict";

  /*
   * TEMPLATE PLATFORM INVARIANT
   * Use only standard ROSA IoT-page telemetry/realtime/macros and
   * iot-cmd/system_cmds. Never add a biomass API, auth or c1 action to core.
   */
  var configNode = document.getElementById("biomass-burner-config");
  var runtimeScript = document.currentScript;
  var assetBase = runtimeScript && runtimeScript.src ? new URL(".", runtimeScript.src).href : "";
  var iconUrls = {
    offline: assetBase + "burner-offline.png",
    online: assetBase + "burner-online.png",
    burning: assetBase + "burner-burning.png"
  };
  // Eight hardware levels: 0 is strongest, 56 is weakest (not percentages).
  var settingDefinitions = [
    { key: "1005", group: "Mồi lò", label: "Điện trở", minimum: 30, maximum: 180, unit: "s" },
    { key: "1007", group: "8 mức lửa", label: "Sơ cấp", list: true, unit: "" },
    { key: "1008", group: "8 mức lửa", label: "Thứ cấp", list: true, unit: "" }
  ];
  var cfg = {
    title: "Quản lý lò sinh khối", subtitle: "", fleetIoid: "", publicBaseUrl: "", pageSize: 50, refreshMs: 60000,
    fleetViewPageId: "biomass-fleet-view", fleetAdminPageId: "biomass-fleet-admin",
    activeStaleMinutes: 15, idleStaleMinutes: 15,
    mapCenterLat: 10.798, mapCenterLng: 106.651, mapZoom: 12
  };
  try { cfg = Object.assign(cfg, JSON.parse(configNode && configNode.textContent || "{}")); } catch (_) {}
  // The simulator preview runs in an about:srcdoc frame. Always keep links local.
  cfg.publicBaseUrl = new URL(document.baseURI).origin;
  var query = new URLSearchParams(location.search);
  cfg.fleetIoid = String(query.get("ioid") || cfg.fleetIoid || "").trim().split("@")[0];
  cfg.refreshMs = Math.max(60000, Number(cfg.refreshMs) || 60000);
  cfg.activeStaleMinutes = Math.max(1, Number(cfg.activeStaleMinutes) || 15);
  cfg.idleStaleMinutes = Math.max(1, Number(cfg.idleStaleMinutes) || 15);
  var leaseStorageKey = "rosa-batch-lease:" + cfg.fleetIoid + ":" + cfg.fleetViewPageId;
  var storedLeaseId = "";
  try { storedLeaseId = String(sessionStorage.getItem(leaseStorageKey) || ""); } catch (_) {}

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    title: $("bb-title"), subtitle: $("bb-subtitle"), status: $("bb-status"), refresh: $("bb-refresh"),
    addOpen: $("bb-add-open"), lotOpen: $("bb-lot-open"), lotSectionOpen: $("bb-lot-section-open"),
    addModal: $("bb-add-modal"), addForm: $("bb-add-form"), addClose: $("bb-add-close"), addCancel: $("bb-add-cancel"),
    search: $("bb-search"), pageSize: $("bb-page-size"), apply: $("bb-apply-filter"), body: $("bb-table-body"), empty: $("bb-empty"),
    prev: $("bb-prev"), next: $("bb-next"), pageInfo: $("bb-page-info"), total: $("bb-kpi-total"), active: $("bb-kpi-active"),
    online: $("bb-kpi-online"), burned: $("bb-kpi-burned"), purchased: $("bb-kpi-purchased"), map: $("bb-map"),
    mapLoading: $("bb-map-loading"), mapFit: $("bb-map-fit"), mapList: $("bb-map-list"), mapCount: $("bb-map-count"),
    settingsModal: $("bb-settings-modal"), settingsTitle: $("bb-settings-title"), settingsSubtitle: $("bb-settings-subtitle"),
    settingsClose: $("bb-settings-close"), coordinateSource: $("bb-coordinate-source"), deviceForm: $("bb-device-form"),
    settingsGrid: $("bb-settings-grid"), settingsState: $("bb-settings-read-state"), deleteBurner: $("bb-delete-burner"),
    creditPurchased: $("bb-credit-purchased"), creditBurned: $("bb-credit-burned"), creditEdit: $("bb-credit-edit"),
    openRefuel: $("bb-open-refuel"), showQr: $("bb-show-qr"), creditModal: $("bb-credit-modal"), creditForm: $("bb-credit-form"),
    creditClose: $("bb-credit-close"), creditCancel: $("bb-credit-cancel"), creditValue: $("bb-credit-value"),
    lotModal: $("bb-lot-modal"), lotForm: $("bb-lot-form"), lotClose: $("bb-lot-close"), lotCancel: $("bb-lot-cancel"),
    lotSearch: $("bb-lot-search"), lotStatus: $("bb-lot-status"), lotApply: $("bb-lot-apply"), lotBody: $("bb-lot-body"),
    lotEmpty: $("bb-lot-empty"), lotPrev: $("bb-lot-prev"), lotNext: $("bb-lot-next"), lotPageInfo: $("bb-lot-page-info"),
    batchModal: $("bb-batch-modal"), batchSummary: $("bb-batch-summary"), batchCodes: $("bb-batch-codes"),
    batchClose: $("bb-batch-close"), batchCopy: $("bb-batch-copy"), batchCsv: $("bb-batch-csv"),
    qrModal: $("bb-qr-modal"), qrClose: $("bb-qr-close"), qrCode: $("bb-qr-code"), qrDevice: $("bb-qr-device"),
    qrUrl: $("bb-qr-url"), qrCopy: $("bb-qr-copy"), qrPrint: $("bb-qr-print"), toast: $("bb-toast-stack"),
    themePicker: $("theme-picker"), themePickerToggle: $("theme-picker-toggle"), themePickerMenu: $("theme-picker-menu")
  };
  var state = {
    page: 1, pageSize: Math.max(1, Number(cfg.pageSize) || 50), total: 0,
    lotRows: [], batchRows: [],
    loading: false, timer: 0, renderTimer: 0, current: null, listRows: [], mapRows: [], telemetry: {},
    map: null, markers: null, mapIcons: {}, stream: null, viewerLeaseId: storedLeaseId, generation: ""
  };
  els.title.textContent = cfg.title;
  els.subtitle.textContent = cfg.subtitle;
  els.pageSize.value = String(state.pageSize);

  function esc(value) { return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function number(value) { return Number(value || 0).toLocaleString("vi-VN"); }
  function dateTime(value) { return value ? new Date(Number(value)).toLocaleString("vi-VN") : "--"; }
  function modeLabel(mode) { return ["OFF", "START", "HIGH", "MEDIUM", "LOW", "CHỜ TẮT"][Number(mode)] || "OFF"; }
  function coordinateSourceLabel(source) { return source === "gps" ? "GPS" : source === "manual" ? "Thủ công" : "Mặc định"; }
  function validCoordinates(lat, lng) { return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && Number(lat) >= -90 && Number(lat) <= 90 && Number(lng) >= -180 && Number(lng) <= 180 && !(Number(lat) === 0 && Number(lng) === 0); }
  function showModal(modal, visible) { modal.setAttribute("aria-hidden", visible ? "false" : "true"); modal.classList.toggle("is-open", visible); }
  function notify(message, error) { var item = document.createElement("div"); item.className = "bb-toast" + (error ? " is-error" : ""); item.textContent = message; els.toast.appendChild(item); setTimeout(function () { item.remove(); }, 4200); }
  function setStatus(text, status) { els.status.textContent = text; els.status.dataset.state = status; }
  function setTheme(nextTheme) {
    var allowed = ["neumorphism", "aurora-ui", "modern-flat", "glassmorphism", "cyberpunk", "neo-brutalism", "bento-grid"];
    var theme = allowed.includes(String(nextTheme || "")) ? String(nextTheme) : "neumorphism";
    document.documentElement.setAttribute("data-theme", theme);
    try { window.localStorage.setItem("sample-dashboard-theme", theme); } catch (_) {}
    if (els.themePickerMenu) {
      els.themePickerMenu.querySelectorAll("[data-theme-option]").forEach(function (button) {
        var active = button.getAttribute("data-theme-option") === theme;
        button.setAttribute("aria-checked", active ? "true" : "false");
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }
  }
  function closeThemePicker() { if (!els.themePicker) return; els.themePicker.classList.remove("is-open"); els.themePickerToggle.setAttribute("aria-expanded", "false"); }
  function toggleThemePicker() { if (!els.themePicker) return; var open = !els.themePicker.classList.contains("is-open"); els.themePicker.classList.toggle("is-open", open); els.themePickerToggle.setAttribute("aria-expanded", open ? "true" : "false"); }
  function requestId(prefix) {
    var id = window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
    return String(prefix || "REQ") + "-" + id;
  }
  function semanticTelemetry(payload) {
    var source = payload || {};
    var names = ["mode", "burned_minutes", "program_version", "cfg_1005", "cfg_1007", "cfg_1008", "latitude", "longitude", "purchased_minutes_cache"];
    var normalized = Object.assign({}, source);
    names.forEach(function (name, index) { if (index >= 3 && source.c3 !== "compact-v2.8.0") return; if (normalized[name] == null && source["c" + (index + 1)] != null) normalized[name] = source["c" + (index + 1)]; });
    return normalized;
  }
  function publicMacroUrl(pageId) { return "/api/iot-page-macro/" + encodeURIComponent(cfg.fleetIoid) + "/" + encodeURIComponent(pageId); }
  function batchTelemetryUrl(cursor) { var q = new URLSearchParams(); if (state.viewerLeaseId) q.set("lease", state.viewerLeaseId); if (cursor) q.set("cursor", cursor); return "/api/iot-page-batch-telemetry/" + encodeURIComponent(cfg.fleetIoid) + "/" + encodeURIComponent(cfg.fleetViewPageId) + "?" + q; }
  function batchRealtimeUrl() { return "/api/iot-page-batch-realtime/" + encodeURIComponent(cfg.fleetIoid) + "/" + encodeURIComponent(cfg.fleetViewPageId) + "?lease=" + encodeURIComponent(state.viewerLeaseId); }
  function refuelUrl(item) { var base = String(cfg.publicBaseUrl).replace(/\/+$/, ""); return base + "/iot-page/" + encodeURIComponent(cfg.fleetIoid) + "/" + encodeURIComponent(item.refuel_page_id); }
  async function jsonRequest(url, options) { var request = Object.assign({ credentials: "same-origin", cache: "no-store" }, options || {}); var share = /^\/shared\/(?:embed\/)?([A-Za-z0-9_-]{16,256})\/?$/.exec(location.pathname); if (share) request.headers = Object.assign({}, request.headers || {}, { "X-ROSA-Dashboard-Share": share[1] }); var response = await fetch(url, request); var data = await response.json().catch(function () { return {}; }); if (!response.ok) throw new Error(data.message || data.error || "Yêu cầu thất bại"); return data; }
  async function writeSetting(ioid, key, value) { var fleetPage = String(cfg.fleetCommandPageId || ""); var url = "/api/iot-cmd/" + encodeURIComponent(fleetPage ? cfg.fleetIoid : ioid) + "/biomass-set-" + key; var body = { value: value }; if (fleetPage) { url += "?pageId=" + encodeURIComponent(fleetPage); body.burner_id = ioid; } return jsonRequest(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  async function runMacro(pageId, macro, params) { var data = await jsonRequest(publicMacroUrl(pageId), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ macro: macro, params: params || {} }) }); return Array.isArray(data.rows) ? data.rows : []; }
  function applyBatchDevice(device) { if (!device || !device.ioid) return; state.telemetry[String(device.ioid)] = { serverTime: Number(device.serverTime || 0), payload: semanticTelemetry(device.payload), credentialStatus: String(device.credentialStatus || "pending") }; }
  async function loadBatchTelemetry() { var cursor = 0; var first = true; do { var data = await jsonRequest(batchTelemetryUrl(cursor)); if (first) { state.viewerLeaseId = String(data.viewerLeaseId || state.viewerLeaseId); try { sessionStorage.setItem(leaseStorageKey, state.viewerLeaseId); } catch (_) {} state.generation = String(data.generation || ""); state.telemetry = {}; first = false; } (data.devices || []).forEach(applyBatchDevice); cursor = data.nextCursor == null ? -1 : Number(data.nextCursor); } while (cursor >= 0); }

  function enriched(row) {
    var latest = state.telemetry[String(row.ioid)] || null;
    var payload = latest && latest.payload || {};
    var credentialStatus = String(latest && latest.credentialStatus || "pending");
    var mode = Number(payload.mode == null ? row.stored_mode || 0 : payload.mode);
    var staleAfter = (mode === 0 ? cfg.idleStaleMinutes : cfg.activeStaleMinutes) * 60000;
    var lastReportedAt = Number(latest && latest.serverTime || row.reported_at || 0);
    var stale = credentialStatus !== "accepted" || !lastReportedAt || Date.now() - lastReportedAt > staleAfter;
    var gps = validCoordinates(payload.latitude, payload.longitude);
    var purchased = Number(row.purchased_minutes || 0);
    var burned = Number(row.burned_minutes == null ? payload.burned_minutes || 0 : row.burned_minutes);
    return Object.assign({}, row, {
      mode: mode, stale: stale, credentialStatus: credentialStatus, lastReportedAt: lastReportedAt || null, burnedMinutes: burned,
      purchasedMinutes: purchased, remainingMinutes: Math.max(purchased - burned, 0),
      programVersion: String(payload.program_version || ""),
      latitude: gps ? Number(payload.latitude) : Number(row.latitude), longitude: gps ? Number(payload.longitude) : Number(row.longitude),
      coordinateSource: gps ? "gps" : String(row.coordinate_source || "default"), payload: payload
    });
  }
  function deviceState(item) { return item && item.stale ? "offline" : Number(item && item.mode) > 0 ? "burning" : "online"; }
  function deviceStateLabel(item) { var value = deviceState(item); return value === "offline" ? "Mất kết nối" : value === "burning" ? "Đang đốt" : "Online"; }
  function credentialLabel(value) { return value === "accepted" ? "Đã nhận" : value === "rejected" ? "Sai khóa" : "Chờ thiết bị"; }
  function iconUrl(itemOrState) { var value = typeof itemOrState === "string" ? itemOrState : deviceState(itemOrState); return iconUrls[value] || iconUrls.offline; }

  function renderSummary(items) {
    var active = 0; var online = 0; var burned = 0; var purchased = 0;
    items.forEach(function (item) { if (!item.stale) { online += 1; if (Number(item.mode) > 0) active += 1; } burned += item.burnedMinutes; purchased += item.purchasedMinutes; });
    els.total.textContent = number(state.total); els.active.textContent = number(active); els.online.textContent = number(online);
    els.burned.textContent = number(burned); els.purchased.textContent = number(purchased);
  }
  function renderTable(items) {
    els.empty.hidden = items.length > 0;
    els.body.innerHTML = items.map(function (item) {
      var visual = deviceState(item); var modeText = visual === "burning" ? " · " + modeLabel(item.mode) : "";
      return "<tr data-ioid=\"" + esc(item.ioid) + "\"><td><strong>" + esc(item.ioid) + "</strong><small class=\"bb-credential-state\" data-state=\"" + esc(item.credentialStatus) + "\">" + esc(credentialLabel(item.credentialStatus)) + "</small></td>" +
        "<td><strong>" + esc(item.name || "--") + "</strong><small>" + esc(item.location || "--") + "</small></td>" +
        "<td><span class=\"bb-live-pill\" data-state=\"" + visual + "\">" + esc(deviceStateLabel(item) + modeText) + "</span></td>" +
        "<td>" + number(item.burnedMinutes) + "</td><td><strong>" + number(item.purchasedMinutes) + "</strong></td>" +
        "<td>" + number(item.remainingMinutes) + "</td>" +
        "<td>" + esc(dateTime(item.lastReportedAt)) + "</td><td><div class=\"bb-row-actions\"><button class=\"bb-btn\" data-settings=\"" + esc(item.ioid) + "\">Cài đặt</button><button class=\"bb-btn\" data-refuel=\"" + esc(item.ioid) + "\">Nạp</button><button class=\"bb-btn\" data-qr=\"" + esc(item.ioid) + "\">QR</button></div></td></tr>";
    }).join("");
    var pages = Math.max(1, Math.ceil(state.total / state.pageSize));
    els.pageInfo.textContent = "Trang " + state.page + " / " + pages; els.prev.disabled = state.page <= 1; els.next.disabled = state.page >= pages;
  }
  const firstLot = {before_at:9999999999999, after_code:"000000"};
  const lots = {cursors:[firstLot], search:"", status:"all", selected:new Map(), request:0, timer:null};
  function initLotTools() {
    const tools = document.createElement("div");
    tools.className = "bb-lot-tools";
    tools.innerHTML = '<button type="button" class="bb-btn" id="bb-lot-clear" hidden>Bỏ chọn</button>' +
      '<button type="button" class="bb-btn" id="bb-lot-print" disabled>In QR đã chọn (0)</button>';
    els.lotSectionOpen.before(tools);
    tools.append(els.lotSectionOpen);
    const head = els.lotBody.closest("table").tHead.rows[0];
    head.insertAdjacentHTML("afterbegin",'<th class="bb-check"><input id="bb-lot-all" type="checkbox" aria-label="Chọn tất cả tem trên trang" disabled></th>');
    head.cells[1].insertAdjacentHTML("afterend","<th>Thao tác</th>");
    els.lotAll = $("bb-lot-all");
    els.lotPrint = $("bb-lot-print");
    els.lotClear = $("bb-lot-clear");
    els.lotSearch.maxLength = 120;
    els.lotAll.onchange = function () {
      for (const box of els.lotBody.querySelectorAll("[data-lot-check]")) box.checked = this.checked;
      saveChecks();
    };
    els.lotBody.addEventListener("change", event => {
      if (event.target.matches("[data-lot-check]")) saveChecks();
    });
    els.lotClear.onclick = () => { lots.selected.clear(); renderLots(); };
    els.lotPrint.onclick = () => printLabels(Array.from(lots.selected.values()));
    els.lotBody.addEventListener("click", event => {
      const receipt = event.target.closest("[data-receipt]");
      if (receipt) showReceipt(receipt);
      const print = event.target.closest("[data-fuel-label]");
      if (print) printLabels(state.lotRows.filter(row => row.code === print.dataset.fuelLabel));
    });
    els.lotSearch.onkeydown = e => { if (e.key === "Enter") els.lotApply.click(); };
    els.lotApply.onclick = () => loadLots([firstLot], els.lotSearch.value.trim(), els.lotStatus.value);
    els.lotFirst = document.createElement("button");
    els.lotFirst.type = "button";
    els.lotFirst.className = "bb-btn";
    els.lotFirst.textContent = "Đầu";
    els.lotFirst.setAttribute("aria-label","Về trang đầu");
    els.lotFirst.hidden = true;
    els.lotPrev.before(els.lotFirst);
    els.lotFirst.onclick = () => loadLots([firstLot]);
    els.lotPrev.onclick = () => loadLots(lots.cursors.slice(0,-1));
    els.lotNext.onclick = () => {
      const last = state.lotRows.at(-1);
      if (last) loadLots(lots.cursors.concat({before_at:Number(last.created_at),after_code:last.code}));
    };
    loadLots();
  }
  function saveChecks() {
    const checked = new Set(Array.from(els.lotBody.querySelectorAll("[data-lot-check]:checked"), box => box.value));
    for (const row of state.lotRows) {
      if (checked.has(row.code)) lots.selected.set(row.code,row);
      else lots.selected.delete(row.code);
    }
    updateChecks();
  }
  function updateChecks() {
    const count = els.lotBody.querySelectorAll("[data-lot-check]").length;
    const checked = els.lotBody.querySelectorAll("[data-lot-check]:checked").length;
    els.lotAll.disabled = !count;
    els.lotAll.checked = count > 0 && count === checked;
    els.lotAll.indeterminate = checked > 0 && checked < count;
    els.lotClear.hidden = !lots.selected.size;
    els.lotPrint.disabled = !lots.selected.size;
    els.lotPrint.textContent = "In QR đã chọn (" + number(lots.selected.size) + ")";
  }
  async function loadLots(cursors=lots.cursors, search=lots.search, status=lots.status) {
    const request = ++lots.request;
    clearTimeout(lots.timer);
    els.lotPrev.disabled = els.lotNext.disabled = true;
    els.lotBody.setAttribute("aria-busy","true");
    try {
      const rows = await runMacro(cfg.fleetAdminPageId,"biomass-fuel-label-page",
        Object.assign({search,status}, cursors.at(-1)));
      if (request !== lots.request) return;
      if (!rows.length && cursors.length > 1) return loadLots([firstLot],search,status);
      const moved = cursors !== lots.cursors;
      Object.assign(lots,{cursors,search,status});
      state.lotRows = rows.filter(row => /^[A-Z0-9]{6}$/.test(row.code));
      renderLots();
      if (moved) els.lotBody.closest(".bb-table-scroll").scrollTop = 0;
    } catch (error) {
      if (request === lots.request) notify(error.message,true);
    } finally {
      if (request === lots.request) {
        els.lotBody.removeAttribute("aria-busy");
        els.lotFirst.hidden = lots.cursors.length < 3;
        els.lotPrev.disabled = lots.cursors.length < 2;
        els.lotNext.disabled = !Number(state.lotRows[0]?.has_more);
        lots.timer = setTimeout(refreshVisibleLots,30000);
      }
    }
  }
  function refreshVisibleLots() {
    if (document.hidden) lots.timer = setTimeout(refreshVisibleLots,30000);
    else loadLots();
  }
  function renderLots() {
    els.lotEmpty.hidden = state.lotRows.length > 0;
    const labels = {review:"Cần đối soát",sending:"Đang xử lý",confirmed:"Cần đối soát",credited:"Đã nạp"};
    els.lotBody.innerHTML = state.lotRows.map(function (row) {
      const used = !!row.redeemed_at, code = esc(row.code), url = fuelUrl(row);
      const payment = row.payment_state === "sending" && Date.now()-row.payment_created > 190000 ? "review" : row.payment_state;
      const status = labels[payment] || (used ? "Đã nạp" : "Chưa nạp");
      if (lots.selected.has(row.code)) {
        if (url) lots.selected.set(row.code,row);
        else lots.selected.delete(row.code);
      }
      const check = url ? '<input data-lot-check type="checkbox" value="'+code+'" aria-label="Chọn tem '+code+'"'+(lots.selected.has(row.code)?" checked":"")+'>' : "";
      let actions = url ? '<button type="button" class="bb-btn" data-fuel-label="'+code+'">In QR</button>' : "";
      if (url && !used && !payment) actions += '<a class="bb-btn" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Mở nạp</a>';
      if (Number(row.has_receipt)) actions += '<button type="button" class="bb-btn" data-receipt="'+code+'">Xem mã</button>';
      return '<tr><td class="bb-check">'+check+'</td><td><code class="bb-lot-code">'+code+'</code></td>' +
        '<td><div class="bb-row-actions">'+(actions || "Chưa có QR")+'</div></td><td>'+esc(row.description)+'</td><td>'+number(row.purchased_minutes)+'</td>' +
        '<td>'+esc(dateTime(row.created_at))+'</td><td>'+esc(dateTime(row.redeemed_at))+'</td><td>'+esc(row.redeemed_ioid || "--")+'</td>' +
        '<td><span class="bb-lot-state" title="'+esc(row.sale_code)+'" data-state="'+(used?"redeemed":"unused")+'">'+esc(status)+'</span></td></tr>';
    }).join("");
    els.lotPageInfo.textContent = "Trang "+number(lots.cursors.length)+" · "+state.lotRows.length+" tem";
    updateChecks();
  }
  async function showReceipt(button) {
    button.disabled = true;
    const code = button.dataset.receipt;
    try {
      const [row] = await runMacro(cfg.fleetAdminPageId,"biomass-fuel-receipt",{lot_code:code});
      if (!row?.voucher) throw new Error("Không tìm thấy biên nhận của tem "+code);
      const dialog = document.createElement("dialog");
      dialog.className = "bb-receipt";
      dialog.innerHTML = '<h2></h2><p></p><input class="bb-input" aria-label="Mã nạp" readonly>' +
        '<form method="dialog" class="bb-form-actions"><button type="submit" class="bb-btn">Đóng</button>' +
        '<button class="bb-btn bb-btn-primary" type="button">Sao chép mã</button></form>';
      dialog.querySelector("h2").textContent = "Mã nạp · Lò "+row.unit;
      dialog.querySelector("p").textContent = "Tem "+code+" · "+number(row.minutes)+" phút";
      const input = dialog.querySelector("input");
      input.value = row.voucher;
      input.onclick = () => input.select();
      dialog.querySelector('button[type="button"]').onclick = async function () {
        input.select();
        try { await navigator.clipboard.writeText(input.value); this.textContent = "Đã sao chép"; }
        catch (_) { this.textContent = "Hãy sao chép mã đã chọn"; }
      };
      dialog.onclose = () => dialog.remove();
      document.body.append(dialog);
      dialog.showModal();
    } catch (error) { notify(error.message,true); }
    finally { button.disabled = false; }
  }
  function initOfflinePanel(){
    const anchor=els.lotBody.closest("section")||els.lotBody.closest(".bb-panel");if(!anchor)return;
    const panel=document.createElement("section");panel.className="bb-panel";
    panel.innerHTML='<div class="bb-panel-head"><h2>Lò offline</h2><button class="bb-btn" type="button">Xem danh sách</button></div><div class="bb-table-scroll" hidden></div>';
    anchor.after(panel);const button=panel.querySelector("button"),content=panel.lastElementChild;
    let unit="",offset=0;
    async function show(){
      content.hidden=false;button.disabled=true;
      try{const rows=await runMacro(cfg.fleetAdminPageId,unit?"biomass-offline-history":"biomass-offline-sales",{unit,offset});
        const head=unit?["Mã tem","Phút mua","Ngày mua","Giao dịch"]:["Mã lò","Tổng phút đã mua","Lần mua gần nhất"];
        content.innerHTML='<table class="bb-table"><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+(unit?
        [esc(r.lot_code),number(r.minutes),esc(dateTime(r.finished_at)),esc(r.sale_code)]:
        ['<button class="bb-btn" data-unit="'+esc(r.unit)+'">'+esc(r.unit)+'</button>',number(r.minutes),esc(dateTime(r.last_purchase))]).map(v=>'<td>'+v+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
        if(!rows.length)content.append("Chưa có giao dịch.");
        for(const [label,move] of [["Trước",-100],["Sau",100]])if(move<0?offset>0:rows.length===100){const b=document.createElement("button");b.className="bb-btn";b.textContent=label;b.onclick=()=>{offset+=move;show();};content.append(b);}
        button.textContent=unit?"Danh sách lò":"Làm mới";
      }catch(e){content.textContent=e.message;}finally{button.disabled=false;}
    }
    button.onclick=()=>{unit="";offset=0;show();};content.onclick=e=>{const b=e.target.closest("[data-unit]");if(b){unit=b.dataset.unit;offset=0;show();}};
  }
  initLotTools();
  initOfflinePanel();
  function ensureMap() {
    if (state.map || !window.L) return;
    state.map = window.L.map(els.map).setView([Number(cfg.mapCenterLat), Number(cfg.mapCenterLng)], Number(cfg.mapZoom));
    window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      // Identify tile requests without exposing the token in a shared-page URL.
      referrerPolicy: "strict-origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(state.map);
    state.markers = window.L.markerClusterGroup ? window.L.markerClusterGroup({ chunkedLoading: true }) : window.L.layerGroup();
    state.map.addLayer(state.markers);
    els.mapLoading.hidden = true;
  }
  function leafletIcon(visual) { if (!window.L) return null; if (!state.mapIcons[visual]) state.mapIcons[visual] = window.L.icon({ iconUrl: iconUrl(visual), iconSize: [52, 52], iconAnchor: [26, 50], popupAnchor: [0, -45] }); return state.mapIcons[visual]; }
  function renderMap(items) {
    ensureMap(); if (!state.map) return; state.markers.clearLayers(); els.mapCount.textContent = items.length + " lò có tọa độ";
    els.mapList.innerHTML = items.slice(0, 100).map(function (item) { var visual = deviceState(item); return "<div class=\"bb-map-item\" data-state=\"" + visual + "\"><img class=\"bb-map-item-icon\" src=\"" + esc(iconUrl(visual)) + "\" alt=\"\"><span class=\"bb-map-item-main\"><strong>" + esc(item.ioid) + "</strong><span>" + esc(item.location || item.name || coordinateSourceLabel(item.coordinateSource)) + "</span></span><span class=\"bb-map-item-state\">" + esc(deviceStateLabel(item)) + "</span></div>"; }).join("");
    items.forEach(function (item) { if (!validCoordinates(item.latitude, item.longitude)) return; var visual = deviceState(item); var marker = window.L.marker([item.latitude, item.longitude], { title: item.ioid, icon: leafletIcon(visual) }); marker.bindPopup("<div class=\"bb-map-popup\"><div class=\"bb-map-popup-head\"><strong>" + esc(item.ioid) + "</strong><span class=\"bb-map-popup-status\" data-state=\"" + visual + "\">" + esc(deviceStateLabel(item)) + "</span></div><div class=\"bb-map-popup-grid\"><span>Đã mua</span><b>" + number(item.purchasedMinutes) + " phút</b><span>Còn lại</span><b>" + number(item.remainingMinutes) + " phút</b></div></div>"); marker._biomassIoid = item.ioid; state.markers.addLayer(marker); });
  }
  function renderAll() { var mapItems = state.mapRows.map(enriched); var listItems = state.listRows.map(enriched); renderSummary(mapItems); renderTable(listItems); renderMap(mapItems); }
  function scheduleLiveRender() { clearTimeout(state.renderTimer); state.renderTimer = setTimeout(renderAll, 200); }
  function fitMap() { var items = state.mapRows.map(enriched).filter(function (item) { return validCoordinates(item.latitude, item.longitude); }); if (!state.map || !items.length) return; state.map.fitBounds(window.L.latLngBounds(items.map(function (item) { return [item.latitude, item.longitude]; })), { padding: [30, 30], maxZoom: 13 }); }
  function findItem(ioid) { var row = state.mapRows.concat(state.listRows).find(function (item) { return String(item.ioid) === String(ioid); }); return row ? enriched(row) : null; }
  function closeStream() { if (state.stream) state.stream.close(); state.stream = null; }
  function connectBatchStream() { if (state.stream || !state.viewerLeaseId || !window.EventSource) return; var stream = new EventSource(batchRealtimeUrl()); state.stream = stream; stream.onmessage = function (event) { try { var data = JSON.parse(event.data); if (data.type === "reset") { state.telemetry = {}; state.generation = String(data.generation || ""); } else if (data.type === "snapshot") { (data.devices || []).forEach(applyBatchDevice); } else if (data.type === "delta" && data.device) { applyBatchDevice(data.device); } else if (data.type === "billing_blocked") { closeStream(); setStatus("Hết hạn mức", "error"); notify("SyncID đã hết hạn mức", true); return; } scheduleLiveRender(); } catch (_) {} }; stream.onerror = function () { if (state.stream === stream) { closeStream(); setTimeout(connectBatchStream, 3000); } }; }
  async function cacheGps(rows) { await Promise.all(rows.map(async function (row) { var latest = state.telemetry[row.ioid]; var payload = latest && latest.payload || {}; if (!validCoordinates(payload.latitude, payload.longitude)) return; if (String(row.coordinate_source) === "gps" && Number(row.latitude) === Number(payload.latitude) && Number(row.longitude) === Number(payload.longitude)) return; try { await runMacro(cfg.fleetAdminPageId, "biomass-fleet-cache-gps", { burner_id: row.ioid, latitude: Number(payload.latitude), longitude: Number(payload.longitude) }); row.latitude = Number(payload.latitude); row.longitude = Number(payload.longitude); row.coordinate_source = "gps"; } catch (_) {} })); }

  async function refresh() {
    if (state.loading) return; state.loading = true; setStatus("Đang tải", "loading");
    try {
      var fleetOffset = (state.page - 1) * state.pageSize;
      var results = await Promise.all([
        runMacro(cfg.fleetViewPageId, "biomass-fleet-summary"),
        runMacro(cfg.fleetViewPageId, "biomass-fleet-list", { search: els.search.value.trim(), page_size: state.pageSize, offset: fleetOffset }),
        runMacro(cfg.fleetViewPageId, "biomass-fleet-map")
      ]);
      state.total = Number(results[0][0] && results[0][0].total || 0);
      state.listRows = results[1] || []; state.mapRows = results[2] || [];
      await loadBatchTelemetry();
      await cacheGps(state.mapRows); renderAll();
      connectBatchStream();
      setStatus("Đã cập nhật", "online");
    } catch (error) { setStatus("Không thể tải", "error"); notify(error.message, true); }
    finally { state.loading = false; clearTimeout(state.timer); state.timer = setTimeout(refresh, cfg.refreshMs); }
  }

  function validSettingValue(definition, value) { if (definition.list) return /^(?:[0-9]|[1-4][0-9]|5[0-6])(?:,(?:[0-9]|[1-4][0-9]|5[0-6])){7}$/.test(value); if (!Number.isInteger(value)) return false; if (Array.isArray(definition.choices)) return definition.choices.includes(value); return value >= definition.minimum && value <= definition.maximum; }
  function settingControl(definition, value) { if (definition.list) return '<input class="bb-input" name="value" type="text" maxlength="23" autocomplete="off" spellcheck="false" aria-label="' + esc(definition.label) + '" value="' + esc(value == null ? "" : value) + '">'; if (Array.isArray(definition.choices)) return "<select class=\"bb-input\" name=\"value\">" + definition.choices.map(function (choice) { return "<option value=\"" + choice + "\"" + (Number(value) === choice ? " selected" : "") + ">" + choice + "</option>"; }).join("") + "</select>"; return "<input class=\"bb-input\" name=\"value\" type=\"number\" step=\"1\" min=\"" + definition.minimum + "\" max=\"" + definition.maximum + "\" value=\"" + esc(value == null ? "" : value) + "\">"; }
  function settingsMarkup(payload) { var previousGroup = ""; return settingDefinitions.map(function (definition) { var heading = definition.group !== previousGroup ? "<div class=\"bb-setting-group-title\">" + esc(definition.group) + "</div>" : ""; previousGroup = definition.group; var value = payload["cfg_" + definition.key]; return heading + "<form class=\"bb-setting-card\" data-setting-key=\"" + definition.key + "\"><label><span>" + esc(definition.label) + "</span><code>#" + definition.key + "</code></label><div class=\"bb-setting-control\">" + settingControl(definition, value) + "<span>" + definition.unit + "</span><button class=\"bb-btn\" type=\"submit\">Ghi</button></div></form>"; }).join(""); }
  async function openSettings(ioid) { try { var rows = await runMacro(cfg.fleetViewPageId, "biomass-fleet-device", { burner_id: ioid }); if (!rows.length) throw new Error("Không tìm thấy lò"); if (!state.telemetry[ioid]) await loadBatchTelemetry(); var item = enriched(rows[0]); state.current = item; els.settingsTitle.textContent = "Cài đặt " + ioid; els.settingsSubtitle.textContent = deviceStateLabel(item) + (Number(item.mode) > 0 ? " · " + modeLabel(item.mode) : ""); els.coordinateSource.textContent = coordinateSourceLabel(item.coordinateSource); els.creditPurchased.textContent = number(item.purchasedMinutes); els.creditBurned.textContent = number(item.burnedMinutes); ["name", "location", "latitude", "longitude"].forEach(function (key) { els.deviceForm.elements[key].value = item[key] == null ? "" : item[key]; }); els.deviceForm.elements.api_key.value = ""; els.settingsGrid.innerHTML = settingsMarkup(item.payload); els.settingsState.textContent = item.credentialStatus === "accepted" ? "Đã đọc telemetry" : credentialLabel(item.credentialStatus); showModal(els.settingsModal, true); } catch (error) { notify(error.message, true); } }
  async function waitSetting(ioid, key, expected) { for (var attempt = 0; attempt < 8; attempt += 1) { await new Promise(function (resolve) { setTimeout(resolve, 1000); }); var latest = state.telemetry[ioid]; if (latest && String(latest.payload["cfg_" + key]) === String(expected)) return true; } return false; }
  async function auditSetting(ioid, key, value, resultState) { try { await runMacro(cfg.fleetAdminPageId, "biomass-setting-audit", { burner_id: ioid, setting_key: key, value: String(value), state: resultState }); } catch (_) {} }
  function openQr(item) { if (!item) return; var url = refuelUrl(item); els.qrDevice.textContent = item.ioid; els.qrUrl.value = url; if (window.BiomassQr) window.BiomassQr.render(els.qrCode, url, 236); showModal(els.qrModal, true); }
  function fuelUrl(row) {
    if (!/^[0-9a-f]{32}$/.test(row.qr_token) || !/^[0-9a-f]{64}$/.test(row.qr_binding)) return "";
    const url = new URL("/iot-page/"+encodeURIComponent(cfg.fleetIoid)+"/nap-nhien-lieu", cfg.publicBaseUrl);
    url.searchParams.set("tem",row.qr_token); url.searchParams.set("k",row.qr_binding); return url.toString();
  }
  function printLabels(rows) {
    if(!rows.length || rows.some(row=>!fuelUrl(row))) {notify("Chưa liên kết dịch vụ cấp mã.",true);return;}
    const popup=window.open("", "_blank");if(!popup){notify("Trình duyệt đã chặn cửa sổ in.",true);return;}
    popup.opener=null; const doc=popup.document; doc.title="Tem nhiên liệu";
    const style=doc.createElement("style");
    style.textContent="@page{size:A4;margin:10mm}body{margin:0;font:14px system-ui}"+
      "section{width:189mm;display:grid;grid-template-columns:repeat(3,63mm);grid-auto-rows:67mm;break-after:page}"+
      "section:last-child{break-after:auto}article{display:grid;place-content:center;gap:2mm;text-align:center;break-inside:avoid;border:0.2mm dashed #bbb}"+
      "svg,canvas,img{display:block;margin:auto;width:46mm;height:46mm}";
    doc.head.append(style);
    let sheet;
    rows.forEach((row,i) => {
      if (i%12===0) {sheet=doc.createElement("section");doc.body.append(sheet);}
      const card=doc.createElement("article"),qr=doc.createElement("div"),label=doc.createElement("strong");
      label.textContent=row.code+" · "+number(row.purchased_minutes)+" phút · Mẫu";
      card.append(qr,label);sheet.append(card);
      window.BiomassQr.render(qr,fuelUrl(row),180);
    });
    popup.focus();popup.setTimeout(()=>popup.print(),250);
  }
  function downloadCsv(rows) { var lines = ["code,description,purchased_minutes,created_at,qr_url"].concat(rows.map(function (row) { return [row.code, row.description, row.purchased_minutes, new Date(Number(row.created_at)).toISOString(),fuelUrl(row)].map(function (value) { return '"' + String(value).replace(/"/g, '""') + '"'; }).join(","); })); var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }); var link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "lo-nhien-lieu-" + new Date().toISOString().slice(0, 10) + ".csv"; link.click(); setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000); }

  els.refresh.onclick = () => { refresh(); loadLots(); };
  els.apply.onclick = function () { state.page = 1; state.pageSize = Number(els.pageSize.value); refresh(); };
  els.prev.onclick = function () { if (state.page > 1) { state.page -= 1; refresh(); } };
  els.next.onclick = function () { if (state.page * state.pageSize < state.total) { state.page += 1; refresh(); } };
  els.mapFit.onclick = fitMap;
  els.addOpen.onclick = function () { els.addForm.reset(); showModal(els.addModal, true); };
  els.addClose.onclick = els.addCancel.onclick = function () { showModal(els.addModal, false); };
  els.settingsClose.onclick = function () { showModal(els.settingsModal, false); };
  Object.assign(els.lotForm.elements.minutes_per_lot,{min:"10",max:"655340",step:"10"});
  els.lotOpen.onclick = els.lotSectionOpen.onclick = function () { els.lotForm.reset(); els.lotForm.elements.minutes_per_lot.value = "300"; els.lotForm.elements.quantity.value = "1"; showModal(els.lotModal, true); };
  els.lotClose.onclick = els.lotCancel.onclick = function () { showModal(els.lotModal, false); };
  els.batchClose.onclick = function () { showModal(els.batchModal, false); };
  els.creditClose.onclick = els.creditCancel.onclick = function () { showModal(els.creditModal, false); };
  els.qrClose.onclick = function () { showModal(els.qrModal, false); };
  els.creditEdit.onclick = function () { if (!state.current) return; els.creditValue.value = String(state.current.purchasedMinutes); showModal(els.creditModal, true); els.creditValue.focus(); els.creditValue.select(); };
  els.openRefuel.onclick = function () { if (state.current) window.open(refuelUrl(state.current), "_blank", "noopener"); };
  els.showQr.onclick = function () { openQr(state.current); };
  els.qrCopy.onclick = async function () { try { await navigator.clipboard.writeText(els.qrUrl.value); notify("Đã sao chép URL"); } catch (_) { els.qrUrl.select(); document.execCommand("copy"); notify("Đã sao chép URL"); } };
  els.qrPrint.onclick = function () { var popup = window.open("", "_blank"); if (!popup) { notify("Trình duyệt đã chặn cửa sổ in", true); return; } popup.document.write("<!doctype html><title>QR " + esc(els.qrDevice.textContent) + "</title><style>body{font-family:system-ui;text-align:center;padding:28px}svg{width:320px;height:320px}h1{font-size:24px}</style><h1>" + esc(els.qrDevice.textContent) + "</h1>" + els.qrCode.innerHTML + "<p>Quét để nạp nhiên liệu</p><script>onload=function(){print()}<\/script>"); popup.document.close(); };
  els.batchCopy.onclick = async function () { try { await navigator.clipboard.writeText(els.batchCodes.value); notify("Đã sao chép mã"); } catch (_) { els.batchCodes.select(); document.execCommand("copy"); notify("Đã sao chép mã"); } };
  const printButton=document.createElement("button");printButton.type="button";printButton.className="bb-btn";printButton.textContent="In tem QR";
  els.batchCsv.before(printButton);printButton.onclick=()=>printLabels(state.batchRows);
  els.batchCsv.onclick = function () { downloadCsv(state.batchRows); };

  els.addForm.onsubmit = async function (event) { event.preventDefault(); var form = new FormData(els.addForm); var params = { burner_id: String(form.get("ioid") || "").trim(), device_key: String(form.get("api_key") || "").trim(), name: String(form.get("name") || "").trim(), location: String(form.get("location") || "").trim() }; if (String(form.get("latitude") || "").trim() && String(form.get("longitude") || "").trim()) { params.latitude = Number(form.get("latitude")); params.longitude = Number(form.get("longitude")); } try { await runMacro(cfg.fleetAdminPageId, "biomass-fleet-create", params); showModal(els.addModal, false); notify("Đã thêm lò và trang nạp"); refresh(); } catch (error) { notify(error.message, true); } };
  els.lotForm.onsubmit = async function (event) { event.preventDefault(); var form = new FormData(els.lotForm); var params = { client_request_id: requestId("BATCH"), description: String(form.get("description") || "").trim(), minutes_per_lot: Number(form.get("minutes_per_lot")), quantity: Number(form.get("quantity")) }; var button = els.lotForm.querySelector("button[type=submit]"); button.disabled = true; try { var rows = await runMacro(cfg.fleetAdminPageId, "biomass-fuel-lot-create-batch", params); if (!rows.length || rows.some(function (row) { return row.status !== "OK"; })) throw new Error("Không thể tạo đủ mã cho lô"); if (rows.length !== params.quantity) throw new Error("Số mã trả về không đúng yêu cầu"); state.batchRows = rows; els.batchSummary.textContent = rows.length + " mã · " + number(params.minutes_per_lot) + " phút/mã"; els.batchCodes.value = rows.map(function (row) { return row.code; }).join("\n"); showModal(els.lotModal, false); showModal(els.batchModal, true); els.lotSearch.value = ""; els.lotStatus.value = "all"; loadLots([firstLot],"","all"); notify("Đã tạo " + rows.length + " mã"); } catch (error) { notify(error.message, true); } finally { button.disabled = false; } };
  els.creditForm.onsubmit = async function (event) { event.preventDefault(); if (!state.current) return; var value = Number(els.creditValue.value); if (!Number.isInteger(value) || value < 0 || value > 2147483647) { notify("Giá trị phút không hợp lệ", true); return; } if (!confirm("Đặt phút đã mua của " + state.current.ioid + " thành " + number(value) + "?")) return; try { var rows = await runMacro(cfg.fleetAdminPageId, "biomass-purchased-minutes-set", { burner_id: state.current.ioid, purchased_minutes: value }); if (!rows[0] || rows[0].status !== "OK") throw new Error("Không tìm thấy lò"); showModal(els.creditModal, false); notify("Đã cập nhật phút mua"); await openSettings(state.current.ioid); refresh(); } catch (error) { notify(error.message, true); } };
  els.deviceForm.onsubmit = async function (event) { event.preventDefault(); if (!state.current) return; var form = new FormData(els.deviceForm); try { await runMacro(cfg.fleetAdminPageId, "biomass-fleet-update", { burner_id: state.current.ioid, device_key: String(form.get("api_key") || "").trim(), name: String(form.get("name") || "").trim(), location: String(form.get("location") || "").trim(), latitude: Number(form.get("latitude")), longitude: Number(form.get("longitude")) }); notify("Đã lưu"); await loadBatchTelemetry(); await openSettings(state.current.ioid); refresh(); } catch (error) { notify(error.message, true); } };
  els.settingsGrid.onsubmit = async function (event) { event.preventDefault(); var form = event.target.closest("[data-setting-key]"); if (!form || !state.current) return; if (state.current.payload.program_version !== "compact-v2.8.0") { notify("Cần cập nhật chương trình mẫu", true); return; } var key = form.dataset.settingKey; var definition = settingDefinitions.find(function (item) { return item.key === key; }); var value = definition && definition.list ? form.elements.value.value.split(",").map(function (part) { return part.trim(); }).join(",") : Number(form.elements.value.value); if (!definition || !validSettingValue(definition, value)) { notify("Giá trị không hợp lệ", true); return; } var button = form.querySelector("button"); button.disabled = true; els.settingsState.textContent = "Đang ghi"; try { await writeSetting(state.current.ioid, key, value); var matched = await waitSetting(state.current.ioid, key, value); if (!matched) throw new Error("Chưa nhận được telemetry đọc lại"); await auditSetting(state.current.ioid, key, value, "confirmed"); els.settingsState.textContent = "Đã đọc lại"; notify("Đã cập nhật #" + key); scheduleLiveRender(); } catch (error) { await auditSetting(state.current.ioid, key, value, "failed"); els.settingsState.textContent = "Ghi lỗi"; notify(error.message, true); } finally { button.disabled = false; } };
  els.deleteBurner.onclick = async function () { if (!state.current || !confirm("Xóa " + state.current.ioid + "?")) return; try { await runMacro(cfg.fleetAdminPageId, "biomass-fleet-delete", { burner_id: state.current.ioid }); showModal(els.settingsModal, false); notify("Đã xóa lò"); state.current = null; refresh(); } catch (error) { notify(error.message, true); } };
  document.addEventListener("click", function (event) {
    var themeOption = event.target.closest("[data-theme-option]");
    if (themeOption) { setTheme(themeOption.getAttribute("data-theme-option")); closeThemePicker(); return; }
    if (event.target.closest("#theme-picker-toggle")) { toggleThemePicker(); return; }
    if (els.themePicker && !els.themePicker.contains(event.target)) closeThemePicker();
    var settings = event.target.closest("[data-settings]"); if (settings) openSettings(settings.dataset.settings);
    var refuel = event.target.closest("[data-refuel]"); if (refuel) { var refuelItem = findItem(refuel.dataset.refuel); if (refuelItem) window.open(refuelUrl(refuelItem), "_blank", "noopener"); }
    var qr = event.target.closest("[data-qr]"); if (qr) openQr(findItem(qr.dataset.qr));
  });
  window.addEventListener("beforeunload", function () { clearTimeout(state.timer); clearTimeout(lots.timer); clearTimeout(state.renderTimer); closeStream(); });
  setTheme(document.documentElement.getAttribute("data-theme") || "neumorphism");
  document.querySelectorAll("[data-burner-icon]").forEach(function (image) { image.src = iconUrl(image.dataset.burnerIcon); });
  refresh();
})();
