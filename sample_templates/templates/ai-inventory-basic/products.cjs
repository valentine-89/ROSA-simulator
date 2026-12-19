'use strict';
// Warehouse-wide product catalog. Camera configuration never owns product names.
const schema=`
CREATE TABLE IF NOT EXISTS warehouse_catalog(sync_id TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS warehouse_products(sync_id TEXT NOT NULL,sku TEXT NOT NULL,name TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),PRIMARY KEY(sync_id,sku));
`;
function macros(){return [
  {name:'warehouse-products-admin',source:`SELECT
    COALESCE((SELECT revision FROM warehouse_catalog WHERE sync_id=:sync_id),0) AS revision,
    (SELECT json_group_array(json_object('sku',sku,'name',name,'enabled',enabled)) FROM
      (SELECT sku,name,enabled FROM warehouse_products WHERE sync_id=:sync_id ORDER BY sku)) AS products;`},
  {name:'warehouse-products-save',source:`
    DROP TABLE IF EXISTS temp._product_guard;
    CREATE TEMP TABLE _product_guard(valid INTEGER NOT NULL CHECK(valid=1));
    INSERT INTO _product_guard SELECT CASE WHEN
      CAST(:expected_revision AS INTEGER)=COALESCE((SELECT revision FROM warehouse_catalog WHERE sync_id=:sync_id),0)
      AND json_valid(:products) AND json_type(:products)='array' AND json_array_length(:products)<=500
      AND NOT EXISTS(SELECT 1 FROM json_each(:products) WHERE
        json_type(value,'$.sku') IS NOT 'text' OR length(json_extract(value,'$.sku')) NOT BETWEEN 1 AND 96
        OR json_extract(value,'$.sku') GLOB '*[^A-Za-z0-9._-]*'
        OR (lower(substr(json_extract(value,'$.sku'),1,4))='type' AND length(json_extract(value,'$.sku'))>4
          AND substr(json_extract(value,'$.sku'),5) NOT GLOB '*[^0-9]*')
        OR json_type(value,'$.name') IS NOT 'text' OR length(trim(json_extract(value,'$.name'))) NOT BETWEEN 1 AND 160
        OR json_type(value,'$.enabled') IS NOT 'integer' OR json_extract(value,'$.enabled') NOT IN (0,1))
      AND (SELECT count(DISTINCT json_extract(value,'$.sku')) FROM json_each(:products))=json_array_length(:products)
      AND NOT EXISTS(SELECT 1 FROM warehouse_products p WHERE p.sync_id=:sync_id
        AND NOT EXISTS(SELECT 1 FROM json_each(:products) WHERE json_extract(value,'$.sku')=p.sku)
        AND EXISTS(SELECT 1 FROM warehouse_items i JOIN warehouse_events e USING(request_id)
          JOIN system_ai_cameras c USING(camera_id) WHERE c.sync_id=:sync_id AND i.sku=p.sku))
      THEN 1 ELSE 0 END;
    DELETE FROM warehouse_products WHERE sync_id=:sync_id AND sku NOT IN (SELECT json_extract(value,'$.sku') FROM json_each(:products));
    INSERT INTO warehouse_products(sync_id,sku,name,enabled)
      SELECT :sync_id,json_extract(value,'$.sku'),trim(json_extract(value,'$.name')),json_extract(value,'$.enabled') FROM json_each(:products) WHERE 1
      ON CONFLICT(sync_id,sku) DO UPDATE SET name=excluded.name,enabled=excluded.enabled;
    INSERT INTO warehouse_catalog(sync_id,revision) VALUES(:sync_id,1) ON CONFLICT(sync_id) DO UPDATE SET revision=revision+1;
    UPDATE system_ai_cameras SET revision=revision+1 WHERE sync_id=:sync_id;
    DROP TABLE _product_guard;
    SELECT revision FROM warehouse_catalog WHERE sync_id=:sync_id;`}
];}
function install(db){db.exec(schema);const write=db.prepare('INSERT INTO system_macros(name,source,enabled) VALUES(?,?,1) ON CONFLICT(name) DO UPDATE SET source=excluded.source,enabled=1');for(const m of macros())write.run(m.name,m.source);}
module.exports={schema,macros,install};
