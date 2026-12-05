function financeChileText(value){return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toUpperCase();}
function financeChilePesos(value){
 if(value===null||value===undefined||value==='')return null;
 if(typeof value==='number'){if(!Number.isSafeInteger(value))throw Error('Monto no entero en pesos.');return value;}
 let text=String(value).replace(/[$\s]/g,'');
 if(!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,0+)?$/.test(text))throw Error('Monto en pesos no reconocido.');
 const number=Number(text.replace(/\./g,'').replace(/,0+$/,''));if(!Number.isSafeInteger(number))throw Error('Monto fuera del rango permitido.');return number;
}
function financeChileDate(value,closing){
 const text=String(value??'').trim();let year,month,day;
 let match=text.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?$/);
 if(match){day=Number(match[1]);month=Number(match[2]);year=match[3]?Number(match[3]):Number(closing?.slice(0,4))-(month>Number(closing?.slice(5,7))?1:0);}
 else if(/^\d{4}-\d{2}-\d{2}$/.test(text)){[year,month,day]=text.split('-').map(Number);}
 else if(typeof value==='number'){const date=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);return date.toISOString().slice(0,10);}
 else throw Error('Fecha no reconocida: '+text);
 const date=new Date(Date.UTC(year,month-1,day));
 if(!year||date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)throw Error('Fecha inválida: '+text);
 return date.toISOString().slice(0,10);
}
function financeValidateChileAccount(account,bankAccount){
 const canonical=String(bankAccount??'').replace(/\D/g,'').replace(/^0+/,'').padStart(12,'0');
 if(!canonical.replace(/^0+/,''))throw Error('No se identificó el número de cuenta de Banco de Chile.');
 return canonical;
}
async function financeChileRows(records,account,bank){
 const counts=new Map(),rows=[];
 for(const item of records){
  const fingerprint=JSON.stringify([item.date,item.amount,financeChileText(item.description),financeChileText(item.channel)]);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprint))),byte=>byte.toString(16).padStart(2,'0')).join('');
  const count=(counts.get(hash)||0)+1;counts.set(hash,count);
  const reference='CHILE:'+bank+':'+hash+':'+count;
  const description=item.description.replace(/\s+/g,' ').trim();
  const row=financeParse('Fecha;Descripcion;Monto;Referencia\n'+item.date+';"'+description.replace(/"/g,'""')+'";'+item.amount+';'+reference,account)[0];
  rows.push({...row,bankReference:reference,referenceKind:'derived',bankSourceAccount:bank,bankChannel:item.channel||'',...(item.balance==null?{}:{bankRunningBalance:item.balance}),statementKind:'BancoChileHistorical'});
 }
 return rows;
}
async function financeReadChileHistorical(workbook,account){
 const selectedAccount=account;
 for(const name of workbook.SheetNames){
  const sheet=workbook.Sheets[name];if(!sheet?.['!ref'])continue;
  const range=window.XLSX.utils.decode_range(sheet['!ref']);if(range.e.r>50000)throw Error('El Excel contiene demasiadas filas.');range.e.c=Math.min(range.e.c,40);
  const table=window.XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null,blankrows:false,range});
  const header=table.findIndex(row=>row.some(value=>financeChileText(value)==='FECHA')&&row.some(value=>/^CARGOS\b/.test(financeChileText(value)))&&row.some(value=>/^ABONOS\b/.test(financeChileText(value))));
  if(header<0)continue;
  const metadata=table.slice(0,header),flat=metadata.flat().map(value=>String(value??''));
  if(!flat.some(value=>/DETALLE CARTOLA HISTORICA/.test(financeChileText(value))))continue;
  const field=(label)=>{for(const row of metadata){const column=row.findIndex(value=>financeChileText(value).replace(/:$/,'')===label);if(column>=0)return row[column+1];}return null;};
  const currency=financeChileText(field('MONEDA'));if(currency&&!/CLP|PESOS CHILENOS/.test(currency))throw Error('Esta cartola no está expresada en pesos chilenos.');
  account='Banco de Chile';
  const bank=financeValidateChileAccount(account,field('CUENTA'));
  if(!bank.replace(/^0+/,''))throw Error('No se identificó el número de la cuenta de Banco de Chile.');
  const closing=financeChileDate(field('FECHA DE EMISION'));
  const cols={};table[header].forEach((value,column)=>{const label=financeChileText(value);if(label==='FECHA')cols.date=column;else if(label==='DESCRIPCION')cols.description=column;else if(/^CARGOS\b/.test(label))cols.debit=column;else if(/^ABONOS\b/.test(label))cols.credit=column;else if(/^SALDO\b/.test(label))cols.balance=column;else if(/CANAL|SUCURSAL/.test(label))cols.channel=column;});
  if(cols.description==null||cols.balance==null)throw Error('Faltan columnas del detalle de la cartola.');
  const numericBelow=label=>{for(let index=0;index<metadata.length;index++){const column=metadata[index].findIndex(value=>financeChileText(value)===label);if(column>=0&&metadata[index+1])return financeChilePesos(metadata[index+1][column]);}return null;};
  let opening=numericBelow('SALDO INICIAL'),ending=numericBelow('SALDO CONTABLE'),start='',finalBalance=null;
  const records=[];
  for(let index=header+1;index<table.length;index++){
   const cells=table[index],description=String(cells[cols.description]??'').trim(),label=financeChileText(description);
   if(/^SALDO INICIAL$/.test(label)){start=financeChileDate(cells[cols.date],closing);const balance=financeChilePesos(cells[cols.balance]);if(balance!=null){if(opening!=null&&balance!==opening)throw Error('Los saldos iniciales no coinciden.');opening=balance;}continue;}
   if(/^SALDO FINAL$/.test(label)){finalBalance=financeChilePesos(cells[cols.balance]);continue;}
   if(!description&&!cells[cols.date])continue;
   const debit=financeChilePesos(cells[cols.debit])||0,credit=financeChilePesos(cells[cols.credit])||0;
   if(!debit&&!credit){if(!/^\d{1,2}[/\-]\d{1,2}/.test(String(cells[cols.date]??'')))continue;throw Error('Fila '+(index+1)+' con fecha pero sin cargo ni abono.');}
   if(debit<0||credit<0||debit&&credit)throw Error('Cargo y abono ambiguos en la fila '+(index+1)+'.');
   const date=financeChileDate(cells[cols.date],closing);if(date>closing||start&&date<start)throw Error('La fecha de un movimiento queda fuera del período de la cartola.');
   records.push({date,description,amount:credit-debit,channel:String(cells[cols.channel]??''),balance:financeChilePesos(cells[cols.balance])});
  }
  if(ending!=null&&finalBalance!=null&&ending!==finalBalance)throw Error('Los saldos finales no coinciden.');if(ending==null)ending=finalBalance;
  if(opening==null||ending==null)throw Error('No se identificaron los saldos inicial y final.');
  let running=opening;
  for(const item of records){running+=item.amount;if(item.balance!=null&&running!==item.balance)throw Error('Los movimientos no cuadran con el saldo informado el '+financeStatementDate(item.date)+'.');}
  if(running!==ending)throw Error('Los cargos y abonos no cuadran con el saldo final. Revisa esta versión de la cartola.');
  const rows=await financeChileRows(records,account,bank);
  rows.importInfo={account,selectedAccount,bankSourceAccount:bank,kind:'BancoChileHistorical',label:'Banco de Chile · Cartola histórica',accepted:rows.length,excluded:0,openingBalance:opening,closingBalance:ending,closingDate:closing,start,emptyStatement:rows.length===0,message:'Cartola histórica verificada: cargos, abonos y saldo final coinciden. Período hasta '+financeStatementDate(closing)+'.'};
  return rows;
 }
 return null;
}

