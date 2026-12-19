// Paid counts remain valid inventory snapshots. Change only built-in warehouse macros.
const names = [
  'warehouse-stock', 'warehouse-latest', 'warehouse-latest-admin',
  'warehouse-history', 'warehouse-history-admin',
  'warehouse-ai-count-result', 'warehouse-io-result'
];
function installPaymentStatus(db) {
  for (const name of names) {
    const macro = db.prepare('SELECT source FROM system_macros WHERE name=?').get(name);
    if (!macro) continue;
    const source = macro.source.replace(/\bstatus='applied'/g, "status IN ('applied','paid')");
    if (source !== macro.source) db.prepare('UPDATE system_macros SET source=? WHERE name=?').run(source,name);
  }
}
module.exports = {installPaymentStatus};
