// Embedded in public/index.html. Uses the bundled, offline SheetJS reader.
function financeWorkbookLabel(value){
 return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toUpperCase();
}
async function financeReadWorkbook(bytes,account){
 if(!window.XLSX)throw Error('No se pudo cargar el lector de Excel. Recarga el panel.');
 const workbook=window.XLSX.read(bytes,{type:'array',cellDates:false,cellStyles:false,bookVBA:false});
 if(workbook.Workbook?.WBProps?.date1904)throw Error('Este Excel utiliza fechas de 1904. Exporta la cartola como CSV con fechas completas.');
 const historical=await financeReadChileHistorical(workbook,account);
 if(historical)return historical;
 const aliases={
  date:['FECHA','DATE','FEC','FECHA MOV','FECHA MOVIMIENTO','FECHA OPERACION'],
  description:['DESCRIPCION','DESCRIPCION MOVIMIENTO','GLOSA','DETALLE','DESCRIPTION','CONCEPTO','DETALLE MOVIMIENTO','DETALLE OPERACION','MOVIMIENTO','CONCEPTO MOVIMIENTO'],
  amount:['MONTO','AMOUNT','IMPORTE','VALOR','MONTO MOVIMIENTO','IMPORTE MOVIMIENTO'],
  debit:['CARGOS','CARGO','DEBITO','DEBIT','EGRESO','SALIDA','CARGOS (PESOS)','CARGO (PESOS)','CARGO PESOS','CARGOS PESOS','DEBITOS','DEBITO (PESOS)'],
  credit:['ABONOS','ABONO','CREDITO','CREDIT','INGRESO','ENTRADA','ABONOS (PESOS)','ABONO (PESOS)','ABONO PESOS','ABONOS PESOS','CREDITOS','CREDITO (PESOS)'],
  reference:['REFERENCIA','REF','N° MOVIMIENTO','N MOVIMIENTO','NUMERO','ID','DOCUMENTO','N° DOCUMENTO'],
  balance:['SALDO','BALANCE','SALDO (PESOS)']
 };
 for(const name of workbook.SheetNames){
  const sheet=workbook.Sheets[name];if(!sheet?.['!ref'])continue;
  const range=window.XLSX.utils.decode_range(sheet['!ref']);
  if(range.e.r>50000||range.e.c>200)throw Error('El Excel contiene demasiadas filas o columnas. Exporta un período más corto.');
  const table=window.XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null,blankrows:false,range});
  let head=-1,cols;
  for(let i=0;i<Math.min(table.length,100);i++){
   const labels=table[i].map(financeWorkbookLabel),candidate={};
   for(const [kind,names] of Object.entries(aliases)){
    const matches=labels.map((label,col)=>label&&names.includes(label)?col:-1).filter(col=>col>=0);
    if(matches.length===1)candidate[kind]=matches[0];
   }
   if(candidate.date!=null&&candidate.description!=null&&(candidate.amount!=null||(candidate.debit!=null&&candidate.credit!=null))){head=i;cols=candidate;break;}
  }
  if(head<0)continue;
  const metadata=table.slice(0,head);
  let dateContext='';
  for(const row of metadata){
   const col=row.findIndex(v=>/^FECHA (?:DE EMISION|EMISION|CIERRE)$/.test(financeWorkbookLabel(v)));
   if(col>=0&&row[col+1]!=null){dateContext=financeChileDate(row[col+1]);break;}
  }
  const records=[];
  for(let i=head+1;i<table.length;i++){
   const row=table[i],description=String(row[cols.description]??'').replace(/\s+/g,' ').trim();
   if(/^(SALDO INICIAL|SALDO FINAL|TOTAL|TOTALES|TOTAL CARGOS|TOTAL ABONOS)$/.test(financeWorkbookLabel(description)))continue;
   const rawDate=row[cols.date];
   const rawMoney=cols.amount!=null?[row[cols.amount]]:[row[cols.debit],row[cols.credit]];
   if((rawDate==null||rawDate==='')&&rawMoney.every(v=>v==null||v===''))continue;
   if(!description)throw Error('Falta la descripción de un movimiento en la fila '+(i+1)+'.');
   const date=financeChileDate(rawDate,dateContext||undefined);
   let amount;
   if(cols.amount!=null){amount=financeChilePesos(row[cols.amount]);}
   else{
    const debit=financeChilePesos(row[cols.debit])||0,credit=financeChilePesos(row[cols.credit])||0;
    if(debit<0||credit<0||(debit&&credit))throw Error('Cargo y abono ambiguos en la fila '+(i+1)+'.');
    amount=credit-debit;
   }
   if(amount==null||amount===0)throw Error('Falta un monto distinto de cero en la fila '+(i+1)+'.');
   records.push({date,description,amount,reference:cols.reference!=null?String(row[cols.reference]??''):''});
  }
  if(!records.length)throw Error('Se encontraron las columnas, pero no hay movimientos con fecha y monto.');
  return financeBankRows(records,account,'');
 }
 throw Error('No encontramos una tabla con Fecha, Descripción y Monto, o con Cargos y Abonos. Revisa el formato de la cartola.');
}
