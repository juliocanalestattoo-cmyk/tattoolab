const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..'),XLSX=require(path.join(root,'public/vendor/xlsx.full.min.js'));
const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
const ctx={window:{XLSX},crypto:webcrypto,TextEncoder,Date,Number,String,Map,Set,Intl,financeStatementDate:value=>String(value)};
vm.createContext(ctx);
vm.runInContext(html.slice(html.indexOf('function financeParse(raw,account){'),html.indexOf('async function financeReadFile(file,account){')),ctx);
function bytes(table,type='xlsx',options={}){
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(table),'Movimientos');
 if(options.date1904)wb.Workbook={WBProps:{date1904:true}};
 return XLSX.write(wb,{type:'buffer',bookType:type});
}
const historical=[['Cuenta:','00123456789'],['Moneda:','Pesos Chilenos (CLP)'],['Detalle Cartola Histórica','Fecha de Emisión','31/07/2026'],['Saldo Inicial','Saldo Contable'],[1000,1100],[],['Fecha','Descripción','Canal o Sucursal','Cargos (PESOS)','Abonos (PESOS)','Saldo (PESOS)'],['30/06','SALDO INICIAL','','','',1000],['01/07','Cargo ficticio','INTERNET',100,'',900],['02/07','Abono ficticio','INTERNET','',250,1150],['31/07','Cargo ficticio','INTERNET',50,'',1100],['31/07','SALDO FINAL','','','',1100]];
(async()=>{
 const xls=await ctx.financeReadWorkbook(bytes(historical,'xls'),'Office-banking');
 assert.equal(xls.length,3);assert(xls.every(row=>row.account==='Banco de Chile'));
 assert.equal(xls.importInfo.openingBalance,1000);assert.equal(xls.importInfo.closingBalance,1100);
 assert.equal(xls[0].date,'2026-07-01');assert.equal(xls[2].date,'2026-07-31');
 const xlsx=await ctx.financeReadWorkbook(bytes(historical),'Office-banking');
 assert.deepEqual(xls.map(row=>row.id),xlsx.map(row=>row.id),'XLS and XLSX must deduplicate to the same transactions');
 const wrong=structuredClone(historical);wrong[4][1]=1101;
 await assert.rejects(()=>ctx.financeReadWorkbook(bytes(wrong),'Office-banking'),/saldos finales|saldo final/);
 const wrongCurrency=structuredClone(historical);wrongCurrency[1][1]='US DOLLARS USD';
 await assert.rejects(()=>ctx.financeReadWorkbook(bytes(wrongCurrency),'Office-banking'),/pesos chilenos/);
 const generic=[['','',''],['Fecha','Descripción','Cargos (PESOS)','Abonos (PESOS)','Referencia'],['2026-07-01','Cargo ficticio',150,null,'99001'],[46205,'Abono ficticio',null,250,'99002']];
 const g=await ctx.financeReadWorkbook(bytes(generic),'Office-banking');
 assert.equal(g.length,2);assert.deepEqual(Array.from(g,row=>row.amount),[-150,250]);
 assert(g.every(row=>row.account==='Office-banking'));
 const malformed=[['Fecha','Descripcion','Monto'],['2026-07-32','Error de fecha',100]];
 await assert.rejects(()=>ctx.financeReadWorkbook(bytes(malformed),'Office-banking'),/Fecha inválida/);
 await assert.rejects(()=>ctx.financeReadWorkbook(bytes([['Fecha','Descripcion','Monto'],['01/07','Año desconocido',100]]),'Office-banking'),/Fecha inválida/);
 await assert.rejects(()=>ctx.financeReadWorkbook(bytes(generic,'xlsx',{date1904:true}),'Office-banking'),/1904/);
 await assert.rejects(()=>ctx.financeReadWorkbook(bytes([['Fecha','Descripcion','Monto'],['2026-07-01','Sin monto',null]]),'Office-banking'),/monto/);
 if(process.argv[2]){
  const actual=await ctx.financeReadWorkbook(fs.readFileSync(process.argv[2]),'Office-banking');
  assert.equal(actual.length,25);assert.equal(actual.importInfo.openingBalance,508796);assert.equal(actual.importInfo.closingBalance,189225);
  assert.equal(actual.reduce((n,row)=>n+Math.max(row.amount,0),0),1452735);
  assert.equal(actual.reduce((n,row)=>n-Math.min(row.amount,0),0),1772306);
  assert.equal(actual[0].date,'2026-07-01');assert.equal(actual.at(-1).date,'2026-07-31');
  assert(actual.every(row=>row.account==='Banco de Chile'));
  console.log('Real July fixture: 25 movements; balances, signed amounts, dates and Banco de Chile assignment verified.');
 }
 console.log('Workbook reader: legacy/modern Excel, balance checks, bank routing, stable IDs, blank rows, split amounts, invalid/missing dates and currency checks passed.');
})().catch(error=>{console.error(error.stack);process.exitCode=1});
