'use strict';
// Local demo only. No payment service, device command or production issuer.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const adminPage = 'biomass-fleet-admin';
const binding = '0'.repeat(64);
const lookup = `SELECT code FROM biomass_sim_labels WHERE token=:token AND :binding='${binding}'`;
const code = {type:'string',required:true,maxLength:6,pattern:'^[0-9A-Z]{6}$'};
const unit = {type:'string',required:true,maxLength:64,pattern:'^([0-9]{6}|IO[A-Za-z0-9._-]{1,62})$'};
const ticket = {
  token:{type:'string',required:true,maxLength:32,pattern:'^[a-f0-9]{32}$'},
  binding:{type:'string',required:true,maxLength:64,pattern:'^[a-f0-9]{64}$'}
};

function install(db) {
  db.transaction(()=>{
    const admin = db.prepare('SELECT meta,sync_id,require_email FROM system_pages WHERE page_id=?').get(adminPage);
    assert(admin && admin.require_email===1);
    const meta = JSON.parse(admin.meta);
    assert(!meta.fuelBinding,'A linked production dashboard cannot be used as a simulator fixture');
    const save = db.prepare(`INSERT INTO system_macros(name,comment,source,enabled) VALUES(?,'Simulator fuel',?,1)
      ON CONFLICT(name) DO UPDATE SET source=excluded.source,enabled=1`);
    const register = (name,params,source) => {
      meta.publicApi.macros[name] = {params};
      save.run(name,source);
    };
    db.exec(`
      CREATE TABLE IF NOT EXISTS biomass_sim_labels (
        code TEXT PRIMARY KEY REFERENCES biomass_fuel_lots(code) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE, voucher TEXT
      );
      CREATE TRIGGER IF NOT EXISTS biomass_sim_new AFTER INSERT ON biomass_fuel_lots BEGIN
        INSERT INTO biomass_sim_labels(code,token) VALUES(NEW.code,lower(hex(randomblob(16))));
      END;
      INSERT OR IGNORE INTO biomass_sim_labels(code,token)
        SELECT code,lower(hex(randomblob(16))) FROM biomass_fuel_lots;
      CREATE TRIGGER IF NOT EXISTS biomass_sim_credit AFTER UPDATE OF redeemed_at ON biomass_fuel_lots
      WHEN OLD.redeemed_at IS NULL AND NEW.redeemed_at IS NOT NULL AND NEW.redeemed_request_id='SIM-'||NEW.code
      BEGIN
        UPDATE biomass_sim_labels SET voucher='DEMO-'||NEW.code||'-'||NEW.redeemed_ioid
          WHERE code=NEW.code AND NEW.redeemed_ioid NOT GLOB '*[^0-9]*';
        UPDATE biomass_device_meter SET purchased_minutes=purchased_minutes+NEW.purchased_minutes
          WHERE ioid=NEW.redeemed_ioid AND NEW.redeemed_ioid LIKE 'IO%';
      END;
    `);
    const batch = 'biomass-fuel-lot-create-batch';
    const {source} = db.prepare('SELECT source FROM system_macros WHERE name=?').get(batch);
    if (!source.includes(' qr_binding,')) {
      assert(source.includes(' l.code,l.description'));
      save.run(batch,source.replace(' l.code,l.description',
        ` (SELECT token FROM biomass_sim_labels WHERE code=l.code) qr_token,'${binding}' qr_binding,l.code,l.description`));
    }
    // Seek by time and code even when every label in a batch has the same timestamp.
    register('biomass-fuel-label-page',{
      search:{type:'string',maxLength:120},status:{type:'string',enum:['all','unused','redeemed']},
      before_at:{type:'integer',min:0,max:9999999999999,required:true},after_code:code
    },`WITH visible AS MATERIALIZED (
      SELECT code,description,purchased_minutes,created_at,redeemed_at,redeemed_ioid
      FROM biomass_fuel_lots
      WHERE created_at<=:before_at AND (created_at<:before_at OR code>:after_code)
        AND (:status='all' OR (:status='unused' AND redeemed_at IS NULL) OR (:status='redeemed' AND redeemed_at IS NOT NULL))
        AND (:search='' OR instr(code,upper(:search)) OR instr(upper(description),upper(:search))
             OR instr(upper(redeemed_ioid),upper(:search)))
      ORDER BY created_at DESC,code LIMIT 51
    )
    SELECT v.*, (SELECT COUNT(*)>50 FROM visible) has_more, q.token qr_token, '${binding}' qr_binding,
      q.voucher IS NOT NULL has_receipt
    FROM visible v JOIN biomass_sim_labels q ON q.code=v.code
    ORDER BY v.created_at DESC,v.code LIMIT 50`);
    register('biomass-fuel-receipt',{lot_code:code},`
      SELECT l.redeemed_ioid unit,l.purchased_minutes minutes,q.voucher
      FROM biomass_sim_labels q JOIN biomass_fuel_lots l USING(code)
      WHERE l.code=:lot_code AND l.redeemed_at IS NOT NULL AND q.voucher IS NOT NULL`);
    const offline = `FROM biomass_sim_labels q JOIN biomass_fuel_lots l USING(code) WHERE q.voucher IS NOT NULL`;
    const history = {unit:{type:'string',maxLength:6},offset:{type:'integer',min:0,max:10000000}};
    register('biomass-offline-sales',history,`SELECT l.redeemed_ioid unit,SUM(l.purchased_minutes) minutes,
      MAX(l.redeemed_at) last_purchase,COUNT(*) purchases ${offline} AND (:unit='' OR l.redeemed_ioid=:unit)
      GROUP BY l.redeemed_ioid ORDER BY last_purchase DESC,unit LIMIT 100 OFFSET :offset`);
    register('biomass-offline-history',history,`SELECT l.code lot_code,l.purchased_minutes minutes,l.redeemed_request_id sale_code,
      l.redeemed_at finished_at ${offline} AND l.redeemed_ioid=:unit ORDER BY finished_at DESC,l.code LIMIT 100 OFFSET :offset`);
    db.prepare('UPDATE system_pages SET meta=? WHERE page_id=?').run(JSON.stringify(meta),adminPage);

    save.run('biomass-sim-inspect',`SELECT 'ready' status,purchased_minutes minutes FROM biomass_fuel_lots
      WHERE code=(${lookup})`);
    // One conditional update and its trigger, in the simulator's macro transaction.
    save.run('biomass-sim-redeem',`
      UPDATE biomass_fuel_lots SET redeemed_at=CAST(strftime('%s','now') AS INTEGER)*1000,
        credited_at=CAST(strftime('%s','now') AS INTEGER)*1000,redeemed_ioid=:unit,redeemed_request_id='SIM-'||code
      WHERE code=(${lookup}) AND redeemed_at IS NULL
        AND ((length(:unit)=6 AND :unit NOT GLOB '*[^0-9]*') OR
             EXISTS(SELECT 1 FROM biomass_device_meter m WHERE m.ioid=:unit AND m.purchased_minutes<=2147483647-biomass_fuel_lots.purchased_minutes));
      SELECT CASE WHEN l.redeemed_ioid=:unit AND l.redeemed_request_id='SIM-'||l.code THEN 'credited'
        WHEN l.redeemed_at IS NOT NULL THEN 'ALREADY_USED'
        WHEN EXISTS(SELECT 1 FROM biomass_device_meter WHERE ioid=:unit) THEN 'CREDIT_LIMIT' ELSE 'UNKNOWN_UNIT' END status,
        l.purchased_minutes added_minutes,CASE WHEN l.redeemed_ioid=:unit THEN q.voucher END voucher
      FROM biomass_fuel_lots l JOIN biomass_sim_labels q USING(code) WHERE l.code=(${lookup})`);
    const page = {publicApi:{macros:{
      'biomass-sim-inspect':{params:ticket},'biomass-sim-redeem':{params:{...ticket,unit}}
    },rateLimit:{limit:60,windowMs:60000}}};
    db.prepare(`INSERT INTO system_pages(page_id,html,require_email,require_phone,sync_id,enabled,title,meta)
      VALUES('nap-nhien-lieu',?,0,0,?,1,'Nạp nhiên liệu · Mô phỏng',?)
      ON CONFLICT(page_id) DO UPDATE SET html=excluded.html,meta=excluded.meta`)
      .run(fs.readFileSync(path.join(__dirname,'fuel-page.html'),'utf8'),admin.sync_id,JSON.stringify(page));
  }).immediate();
}
module.exports={install};
