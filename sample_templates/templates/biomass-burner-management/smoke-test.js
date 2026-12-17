const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Database = require('better-sqlite3');

const source = path.join(__dirname, 'sample.sqlite');
const temp = path.join(os.tmpdir(), `rosa-biomass-${process.pid}-${Date.now()}.sqlite`);
fs.copyFileSync(source, temp);
const db = new Database(temp);

function compileNamedSql(sql, bindings) {
  const params = [];
  const compiledSql = sql.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_match, name) => {
    params.push(Object.prototype.hasOwnProperty.call(bindings, name) ? bindings[name] : null);
    return '?';
  });
  return { sql: compiledSql, params };
}

function runMacro(name, bindings) {
  const row = db.prepare('SELECT source FROM system_macros WHERE name = ? AND enabled = 1').get(name);
  if (!row) throw new Error(`Missing macro ${name}`);
  let rows = [];
  const transaction = db.transaction(() => {
    for (const statement of String(row.source).split(';').map((item) => item.trim()).filter(Boolean)) {
      const compiled = compileNamedSql(statement, bindings);
      const prepared = db.prepare(compiled.sql);
      if (/^(SELECT|WITH|PRAGMA)\b/i.test(statement)) rows = prepared.all(compiled.params);
      else prepared.run(compiled.params);
    }
  });
  transaction();
  return rows;
}

function testSetupPage() {
  const source = fs.readFileSync(path.join(__dirname, 'setup_biomass_vi.js'), 'utf8');
  const fields = new Map();
  const body = {};
  Object.defineProperty(body, 'innerHTML', {
    set(value) {
      this.value = String(value);
      for (const match of this.value.matchAll(/<input id="([^"]+)"/g)) fields.set(match[1], { value: '' });
    },
    get() { return this.value || ''; }
  });
  let handlers = null;
  vm.runInNewContext(source, {
    document: { body, getElementById: (id) => fields.get(id) || null },
    DashboardSetupBridge: { start: (value) => { handlers = value; } }
  });
  if (!handlers) throw new Error('Biomass setup bridge did not start');
  if (/IOID fleet|Định danh capability ROSA/.test(body.innerHTML)) throw new Error('Technical biomass identifiers leaked into setup UI');
  handlers.onInit({
    config: {
      fleetIoid: 'IO2729MB1@expanded-api-key',
      fleetViewPageId: 'unsafe-view',
      fleetAdminPageId: 'unsafe-admin'
    },
    context: { sessionId: 'IO2729MB1@redacted', ioid: 'IO2729MB1' }
  });
  const config = handlers.onCollect();
  if (config.fleetIoid !== 'IO2729MB1') throw new Error('Setup did not normalize the active fleet IOID');
  if (config.fleetViewPageId !== 'biomass-fleet-view'
      || config.fleetAdminPageId !== 'biomass-fleet-admin') {
    throw new Error('Setup did not enforce fixed biomass capability page IDs');
  }
  if (config.mapCenterLat !== 10.798 || config.mapCenterLng !== 106.651 || config.mapZoom !== 12) {
    throw new Error('Setup did not preserve the compact-v2 sample map defaults');
  }
}

const context = { session_id: 'IO2729MB1@redacted', sync_id: 'test', ioid: 'IO2729MB1' };
function createBatch(quantity, suffix, minutes = 300) {
  const rows = runMacro('biomass-fuel-lot-create-batch', {
    ...context,
    client_request_id: `BATCH-REQUEST-${suffix}-${quantity}`,
    description: `Gỗ nén ${suffix}`,
    minutes_per_lot: String(minutes),
    quantity: String(quantity)
  });
  if (rows.length !== quantity || rows.some((row) => row.status !== 'OK')) {
    throw new Error(`Batch ${quantity} returned ${rows.length} rows`);
  }
  return rows;
}

try {
  testSetupPage();
  const runtimeSource = fs.readFileSync(path.join(__dirname, 'dashboard-runtime.js'), 'utf8');
  const dashboardSource = fs.readFileSync(path.join(__dirname, 'dashboard_vi.html'), 'utf8');
  const dashboardCss = fs.readFileSync(path.join(__dirname, 'dashboard.css'), 'utf8');
  const deviceTemplate = JSON.parse(fs.readFileSync(path.join(__dirname, 'IO2729MB1-compact-v2.iodata'), 'utf8'));
  const refuelSource = fs.readFileSync(path.join(__dirname, 'refuel-runtime.js'), 'utf8');
  const refuelHtmlSource = fs.readFileSync(path.join(__dirname, 'refuel_page.html'), 'utf8');
  const refuelCssSource = fs.readFileSync(path.join(__dirname, 'refuel.css'), 'utf8');
  const qrSource = fs.readFileSync(path.join(__dirname, 'qrcode-runtime.js'), 'utf8');
  for (const key of ['1005','1007','1008']) {
    if (!runtimeSource.includes(`key: "${key}"`)) throw new Error(`Dashboard setting #${key} is missing`);
  }
  for (const token of ['biomass-fuel-lot-create-batch', 'biomass-purchased-minutes-set', 'downloadCsv', 'BiomassQr', 'iot-page-batch-telemetry', 'iot-page-batch-realtime']) {
    if (!runtimeSource.includes(token)) throw new Error(`Dashboard feature ${token} is missing`);
  }
  for (const token of ['bb-overview-card', 'bb-kpi-online', 'theme-picker-toggle', 'data-theme-option="bento-grid"', 'sample-dashboard-theme']) {
    if (!dashboardSource.includes(token) && !runtimeSource.includes(token)) throw new Error(`Compact overview/theme feature ${token} is missing`);
  }
  if (dashboardSource.includes('bb-kpi-grid') || dashboardSource.includes('bb-kpi-stale') || dashboardCss.includes('.bb-kpi')) {
    throw new Error('Legacy standalone KPI cards remain');
  }
  if (!runtimeSource.includes('var active = 0; var online = 0') || !runtimeSource.includes('els.online.textContent')) {
    throw new Error('Online KPI does not use the current non-stale fleet count');
  }
  for (const obsolete of ['Chờ thiết bị đồng bộ', 'bb-settings-open', 'data-map-ioid', 'item.programVersion || "--"', 'Quạt sơ / thứ', 'primaryFanPct', 'secondaryFanPct', 'data.serverTime || Date.now()', 'iot-page-telemetry/', 'iot-page-realtime/', 'deviceStatusPageId']) {
    if (dashboardSource.includes(obsolete) || runtimeSource.includes(obsolete)) throw new Error(`Obsolete dashboard control or label remains: ${obsolete}`);
  }
  const n20 = deviceTemplate.io_programs.flatMap((group) => group.io_n_list || []).find((program) => String(program.n_id) === '20');
  if (!n20 || /(?:^|,)#10[23](?:,|$)/.test(n20.n_content) || /,""/.test(n20.n_content) || !n20.n_content.includes('#894,#1003,#1005')) throw new Error('N20 is not using the dense compact-v2 telemetry contract');
  if (/primary_fan_pct|secondary_fan_pct/.test(runtimeSource)) throw new Error('Fan telemetry semantic mapping remains');
  if (runtimeSource.includes('https://rosa.technology') || !runtimeSource.includes('new URL(document.baseURI).origin')) {
    throw new Error('Simulator fuel links must use the local origin');
  }
  for (const token of ['sessionStorage', 'window.close()', 'client_request_id', 'pendingKey',
    'biomass-refuel-check', '/api/iot-cmd/', 'gatewayText', 'JSON.parse(gatewayAck).result']) {
    if (!refuelSource.includes(token)) throw new Error(`Refuel safety ${token} is missing`);
  }
  for (const token of ['br-success-view', 'br-burned', 'br-purchased', 'br-remaining']) {
    if (!refuelHtmlSource.includes(token)) throw new Error(`Refuel UI ${token} is missing`);
  }
  if (/font-family:\s*Inter\b/.test(refuelCssSource)
      || !/button\s*\{[\s\S]*?font-family:\s*inherit/.test(refuelCssSource)
      || !refuelHtmlSource.includes('refuel.css?v=2026.08.24.2')) {
    throw new Error('Refuel page does not use the UTF-8-safe inherited UI font stack');
  }
  const n24 = deviceTemplate.io_programs.flatMap((group) => group.io_n_list || []).find((program) => String(program.n_id) === '24');
  const n26 = deviceTemplate.io_programs.flatMap((group) => group.io_n_list || []).find((program) => String(program.n_id) === '26');
  if (!n20.n_content.includes('#1022') || !n24?.n_content.includes('D4#1022,#2') || !n26?.n_content.includes('D4#1022,#1022+#2') || !n26?.n_content.includes('D9,"OK"')) {
    throw new Error('Compact-v2 purchased-minute programs do not consistently use #1022');
  }
  for (const marker of [
    'AI-BRIDGE-EDITABLE HTML LAYOUT: START',
    'AI-BRIDGE-EDITABLE HTML LAYOUT: END',
    'AI-BRIDGE-EDITABLE DASHBOARD CONFIG: START',
    'AI-BRIDGE-EDITABLE DASHBOARD CONFIG: END',
    'AI-BRIDGE-LOCKED RUNTIME SCRIPT: START',
    'AI-BRIDGE-LOCKED RUNTIME SCRIPT: END'
  ]) {
    if (!dashboardSource.includes(marker)) throw new Error(`Dashboard marker ${marker} is missing`);
  }
  if (!qrSource.includes('global.BiomassQr') || /(?:fetch|src\s*=)\s*\(?["']https?:\/\//.test(qrSource)) throw new Error('Local QR runtime is invalid');

  const pages = db.prepare('SELECT page_id, require_email, meta, html FROM system_pages ORDER BY page_id').all();
  if (pages.length !== 4 || !pages.some(row=>row.page_id==="nap-nhien-lieu")
      || pages.find((row) => row.page_id === 'biomass-fleet-admin')?.require_email !== 1
      || pages.find((row) => row.page_id === 'biomass-fleet-view')?.require_email !== 1) {
    throw new Error('System page policy is invalid');
  }
  const viewMeta = JSON.parse(pages.find((row) => row.page_id === 'biomass-fleet-view').meta);
  if (viewMeta.publicApi.batchTelemetry.sourceId !== 'biomass-fleet') {
    throw new Error('Public batch telemetry source policy is invalid');
  }
  const source = db.prepare('SELECT * FROM system_iot_batch_sources WHERE source_id=?').get('biomass-fleet');
  const sourceFields = JSON.parse(source.fields_json);
  const initialBatchDevice = db.prepare('SELECT ioid,api_key FROM system_iot_batch_devices WHERE source_id=?').get('biomass-fleet');
  const initialBurner = db.prepare('SELECT latitude,longitude,coordinate_source FROM biomass_burners WHERE ioid=?').get('IO2729MB1');
  if (sourceFields.length !== 9 || sourceFields[0] !== 'c1' || sourceFields[8] !== 'c9'
      || initialBatchDevice.ioid !== 'IO2729MB1' || initialBatchDevice.api_key !== '<<apikey>>'
      || initialBurner.latitude !== 10.798 || initialBurner.longitude !== 106.651 || initialBurner.coordinate_source !== 'default') {
    throw new Error('Standard batch source schema is invalid');
  }
  if (!dashboardSource.includes('"activeStaleMinutes":15') || !dashboardSource.includes('"idleStaleMinutes":15')) throw new Error('Device stale thresholds are invalid');
  if (!dashboardSource.includes('dashboard-runtime.js?v=2026.12.17.1')
      || !dashboardSource.includes('dashboard.css?v=2026.12.17.1')) throw new Error('Dashboard asset cache version is stale');
  const refuelPage = pages.find((row) => /^[0-9a-f]{32}$/.test(row.page_id));
  const parsedRefuelMeta = JSON.parse(refuelPage.meta);
  if (parsedRefuelMeta.hideLink !== true) throw new Error('Refuel page does not enable the standard ROSA hidden-link flow');
  const refuelMeta = parsedRefuelMeta.publicApi;
  if (refuelMeta.rateLimit.limit !== 20 || refuelMeta.maxBodyBytes !== 1024 || refuelMeta.context.burner_id !== 'IO2729MB1') {
    throw new Error('Refuel page scope or rate limit is invalid');
  }
  if (refuelMeta.commandTarget.type !== 'batch-device' || refuelMeta.commandTarget.sourceId !== 'biomass-fleet'
      || refuelMeta.commandTarget.ioid !== 'IO2729MB1' || !refuelMeta.allowedCommands.includes('biomass-refuel')) {
    throw new Error('Refuel page command target is invalid');
  }
  const refuelCommand = db.prepare('SELECT command_template,page_only FROM system_cmds WHERE cmd_id=?').get('biomass-refuel');
  if (!refuelCommand || refuelCommand.page_only !== 1 || refuelCommand.command_template !== 'N26,"<<lot_code>>",<<minutes>>') {
    throw new Error('Page-only refuel command is invalid');
  }
  if (!refuelPage.html.includes('refuel-runtime.js') || /@[^<\s/]+\/[A-Za-z0-9]{12,}/.test(refuelPage.html)) {
    throw new Error('Refuel page missing runtime or leaking credentials');
  }
  for (const page of pages) {
    const publicApi = JSON.parse(page.meta).publicApi || {};
    for (const macro of Object.values(publicApi.macros || {})) {
      for (const reserved of ['ioid', 'api_key']) {
        if (macro.params && Object.prototype.hasOwnProperty.call(macro.params, reserved)) {
          throw new Error(`Reserved public API param leaked: ${reserved}`);
        }
      }
    }
  }

  const initial = runMacro('IO-biomass-meter', { ...context, c1: 'IO2729MB1', c2: '12', c3: '5' })[0];
  if (initial.c1 !== 'OK' || initial.c2 !== 0) throw new Error('Meter response contract failed');
  const regression = runMacro('IO-biomass-meter', { ...context, c1: 'IO2729MB1', c2: '7', c3: '0' })[0];
  if (regression.c1 !== 'METER_REGRESSION' || regression.c2 !== 0) throw new Error('Meter regression contract failed');
  if (runMacro('IO-biomass-meter', { ...context, c1: 'IO-NOT-REGISTERED', c2: '1', c3: '0' })[0].c1 !== 'UNKNOWN_DEVICE') {
    throw new Error('Unknown meter device was accepted');
  }

  for (const [value, label] of [[500, 'up'], [20, 'down'], [0, 'zero'], [2147483647, 'max']]) {
    const result = runMacro('biomass-purchased-minutes-set', { ...context, burner_id: 'IO2729MB1', purchased_minutes: String(value) })[0];
    if (result.status !== 'OK' || result.purchased_minutes !== value) throw new Error(`Manual credit ${label} failed`);
  }
  if (runMacro('biomass-purchased-minutes-set', { ...context, burner_id: 'IO-NOPE', purchased_minutes: '10' })[0].status !== 'NOT_FOUND') {
    throw new Error('Manual credit accepted unknown burner');
  }
  runMacro('biomass-purchased-minutes-set', { ...context, burner_id: 'IO2729MB1', purchased_minutes: '0' });

  const batch1 = createBatch(1, 'one');
  createBatch(100, 'hundred');
  createBatch(500, 'five-hundred');
  const cursor = {search:'',status:'all',before_at:9999999999999,after_code:'000000'};
  const selected = new Set();
  let lastPage;
  do {
    lastPage = runMacro('biomass-fuel-label-page',cursor);
    if (!lastPage.length || lastPage.length > 50) throw Error('Invalid fuel page size');
    for (const row of lastPage) {
      if (selected.has(row.code) || !row.qr_token || !row.qr_binding || 'voucher' in row) throw Error('Unexpected label row');
      selected.add(row.code);
    }
    cursor.before_at = lastPage.at(-1).created_at;
    cursor.after_code = lastPage.at(-1).code;
  } while (lastPage[0].has_more);
  if (selected.size!==601 || lastPage.length!==1) throw Error('Incomplete fuel label pagination');

  const allCodes = db.prepare('SELECT code FROM biomass_fuel_lots').all().map((row) => row.code);
  if (new Set(allCodes).size !== 601 || allCodes.some((code) => !/^[A-Z0-9]{6}$/.test(code))) {
    throw new Error('Generated fuel-lot codes are not globally unique six-character codes');
  }

  const code = batch1[0].code;
  const check = runMacro('biomass-refuel-check', { ...context, burner_id: 'IO2729MB1', lot_code: code })[0];
  if (check.status !== 'READY' || check.added_minutes !== 300) throw new Error('Refuel precheck failed');
  const first = runMacro('biomass-refuel-redeem', { ...context, burner_id: 'IO2729MB1', lot_code: code, client_request_id: 'REDEEM-REQUEST-0001' })[0];
  if (first.status !== 'OK' || first.added_minutes !== 300 || first.purchased_minutes !== 300) throw new Error('First redeem failed');
  const retry = runMacro('biomass-refuel-redeem', { ...context, burner_id: 'IO2729MB1', lot_code: code, client_request_id: 'REDEEM-REQUEST-0001' })[0];
  if (retry.status !== 'OK' || retry.purchased_minutes !== 300) throw new Error('Idempotent redeem retry failed');
  const duplicate = runMacro('biomass-refuel-redeem', { ...context, burner_id: 'IO2729MB1', lot_code: code, client_request_id: 'REDEEM-REQUEST-0002' })[0];
  if (duplicate.status !== 'ALREADY_USED' || duplicate.purchased_minutes !== 300) throw new Error('Duplicate redeem was not rejected');
  if (runMacro('biomass-refuel-check', { ...context, burner_id: 'IO2729MB1', lot_code: code })[0].status !== 'ALREADY_USED') throw new Error('Refuel precheck accepted a used code');
  if (runMacro('biomass-refuel-redeem', { ...context, burner_id: 'IO2729MB1', lot_code: 'BAD@@@', client_request_id: 'REDEEM-REQUEST-0003' })[0].status !== 'INVALID') {
    throw new Error('Invalid fuel code was not rejected');
  }

  const revisionBeforeCreate = db.prepare('SELECT revision FROM system_iot_batch_sources WHERE source_id=?').get('biomass-fleet').revision;
  const newBurner = runMacro('biomass-fleet-create', { ...context, burner_id: 'IO2729TEST', device_key: 'test-api-key', name: 'Lò test', location: '', latitude: '', longitude: '' })[0];
  if (!/^[0-9a-f]{32}$/.test(newBurner.refuel_page_id) || newBurner.refuel_page_id === refuelPage.page_id) throw new Error('New burner random refuel page id failed');
  const simLabels = runMacro('biomass-fuel-label-page',{search:'',status:'unused',before_at:9999999999999,after_code:'000000'});
  const ticket = r=>({token:r.qr_token,binding:r.qr_binding});
  const demo = {...ticket(simLabels[0]),unit:'001234'};
  if (runMacro('biomass-sim-inspect',ticket(simLabels[0]))[0]?.status!=='ready') throw Error('Cannot open simulated label');
  if (runMacro('biomass-sim-redeem',{...demo,binding:'f'.repeat(64)}).length) throw Error('Accepted a bad label');
  const sale = runMacro('biomass-sim-redeem',demo)[0];
  const receipt = runMacro('biomass-fuel-receipt',{lot_code:simLabels[0].code})[0];
  if (!sale.voucher?.startsWith('DEMO-') || receipt.voucher!==sale.voucher ||
      runMacro('biomass-sim-redeem',demo)[0].voucher!==sale.voucher) throw Error('Simulated offline receipt mismatch');
  const other = runMacro('biomass-sim-redeem',{...demo,unit:'009999'})[0];
  if (other.status!=='ALREADY_USED' || other.voucher) throw Error('Simulated receipt disclosed to wrong stove');
  const offline = runMacro('biomass-offline-sales',{unit:demo.unit,offset:0})[0];
  if (offline.minutes!==300 || offline.purchases!==1) throw Error('Duplicate simulated offline credit');
  const online = {...ticket(simLabels[1]),unit:'IO2729MB1'};
  const balance = ()=>db.prepare('SELECT purchased_minutes FROM biomass_device_meter WHERE ioid=?').get(online.unit).purchased_minutes;
  const prior = balance();
  for (let i=0;i<2;i++) {
    if (runMacro('biomass-sim-redeem',online)[0].status!=='credited' || balance()!==prior+300) throw Error('Simulated online credit mismatch');
  }
  const createdPage = db.prepare('SELECT meta FROM system_pages WHERE page_id = ?').get(newBurner.refuel_page_id);
  if (!createdPage || JSON.parse(createdPage.meta).publicApi.context.burner_id !== 'IO2729TEST'
      || JSON.parse(createdPage.meta).publicApi.commandTarget.ioid !== 'IO2729TEST') throw new Error('New burner page context failed');
  const createdBurner = db.prepare('SELECT latitude,longitude,coordinate_source FROM biomass_burners WHERE ioid=?').get('IO2729TEST');
  if (createdBurner.latitude !== 10.798 || createdBurner.longitude !== 106.651 || createdBurner.coordinate_source !== 'default') {
    throw new Error('New burner default coordinates are invalid');
  }
  const createdBatchDevice = db.prepare('SELECT api_key FROM system_iot_batch_devices WHERE source_id=? AND ioid=?').get('biomass-fleet','IO2729TEST');
  const revisionAfterCreate = db.prepare('SELECT revision FROM system_iot_batch_sources WHERE source_id=?').get('biomass-fleet').revision;
  if (createdBatchDevice?.api_key !== 'test-api-key' || revisionAfterCreate <= revisionBeforeCreate) throw new Error('Batch device create/revision failed');

  runMacro('IO-biomass-gps', { ...context, c1: 'IO2729MB1', c2: '10.7769', c3: '106.7009' });
  const burner = db.prepare('SELECT latitude,longitude,coordinate_source FROM biomass_burners WHERE ioid=?').get('IO2729MB1');
  if (burner.latitude !== 10.7769 || burner.longitude !== 106.7009 || burner.coordinate_source !== 'gps') throw new Error('GPS cache failed');

  console.log('biomass compact-v2.7 smoke test passed');
} finally {
  db.close();
  fs.rmSync(temp, { force: true });
}
