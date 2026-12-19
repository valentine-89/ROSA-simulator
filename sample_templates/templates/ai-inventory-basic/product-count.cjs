'use strict';
// items[].code is the actual product SKU. Missing codes are never synthesized as zero.
const validItems=`json_type(:result,'$.items')='array' AND json_array_length(:result,'$.items') BETWEEN 1 AND 500
 AND NOT EXISTS(SELECT 1 FROM json_each(:result,'$.items') item WHERE
   json_type(item.value,'$.code') IS NOT 'text' OR json_type(item.value,'$.quantity') IS NOT 'integer'
   OR json_extract(item.value,'$.quantity') NOT BETWEEN 0 AND 9007199254740991
   OR NOT EXISTS(SELECT 1 FROM warehouse_products p WHERE p.sync_id=:sync_id AND p.enabled=1
     AND p.sku=json_extract(item.value,'$.code')))
 AND (SELECT count(DISTINCT json_extract(value,'$.code')) FROM json_each(:result,'$.items'))=json_array_length(:result,'$.items')`;
const callback=`
 INSERT OR IGNORE INTO warehouse_events(request_id,camera_id,revision,area_name,actor,requested_at,captured_at,status,image_url,cost,error,result_json)
 SELECT :request_id,:camera_id,CAST(:camera_revision AS INTEGER),:area_name,
   CASE WHEN instr(COALESCE(:actor,''),'@')=0 THEN :actor ELSE '' END,
   CAST(:requested_at AS INTEGER),json_extract(:result,'$.captured_at'),
   CASE WHEN c.revision<>CAST(:camera_revision AS INTEGER) OR c.enabled<>1 THEN 'stale'
     WHEN json_extract(:result,'$.status')<>'succeeded' THEN json_extract(:result,'$.status')
     WHEN json_extract(:result,'$.image_saved')=0 OR NOT COALESCE((${validItems}),0) THEN 'needs_review'
     WHEN EXISTS(SELECT 1 FROM warehouse_events WHERE camera_id=:camera_id AND status='applied' AND requested_at>=CAST(:requested_at AS INTEGER)) THEN 'stale'
     ELSE 'applied' END,
   json_extract(:result,'$.image_url'),json_extract(:result,'$.cost'),
   CASE WHEN json_extract(:result,'$.status')='succeeded' AND NOT COALESCE((${validItems}),0)
     THEN 'Vision phải trả mã sản phẩm đã khai báo, không trùng, kèm số lượng nguyên hợp lệ.' ELSE json_extract(:result,'$.error') END,
   json_remove(:result,'$.metadata.email')
 FROM system_ai_cameras c WHERE c.camera_id=:camera_id AND c.sync_id=:sync_id;
 INSERT OR IGNORE INTO warehouse_items(request_id,sku,name,quantity,delta)
 SELECT :request_id,p.sku,p.name,json_extract(item.value,'$.quantity'),
   json_extract(item.value,'$.quantity')-(SELECT i.quantity FROM warehouse_items i JOIN warehouse_events e USING(request_id)
     WHERE e.camera_id=:camera_id AND e.status='applied' AND e.requested_at<CAST(:requested_at AS INTEGER)
       AND i.sku=p.sku ORDER BY e.requested_at DESC,e.rowid DESC LIMIT 1)
 FROM json_each(:result,'$.items') item JOIN warehouse_products p ON p.sku=json_extract(item.value,'$.code') AND p.sync_id=:sync_id AND p.enabled=1
 WHERE EXISTS(SELECT 1 FROM warehouse_events WHERE request_id=:request_id AND camera_id=:camera_id AND status='applied');
 SELECT request_id,status FROM warehouse_events WHERE request_id=:request_id;
`;
const stock=`WITH latest AS (
 SELECT i.sku,i.quantity,e.camera_id,row_number() OVER(PARTITION BY e.camera_id,i.sku ORDER BY e.requested_at DESC,e.rowid DESC) AS ordinal
 FROM warehouse_items i JOIN warehouse_events e USING(request_id) JOIN system_ai_cameras c USING(camera_id)
 WHERE e.status='applied' AND c.enabled=1 AND c.sync_id=:sync_id
) SELECT p.sku,p.name,sum(l.quantity) AS quantity,count(l.camera_id) AS areas,count(l.quantity) AS counted_areas
 FROM warehouse_products p LEFT JOIN latest l ON l.sku=p.sku AND l.ordinal=1
 WHERE p.sync_id=:sync_id AND p.enabled=1 GROUP BY p.sku,p.name ORDER BY p.name,p.sku;`;
module.exports={callback:callback.trim(),stock};
