function incomeRows(){
 const rows=[],coveredProducts=new Set();
 const dateOf=value=>{if(!value)return '';const date=new Date(value);return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santiago'}).format(date);};
 for(const client of db.clients){
  const state=db.sessionRecords?.[client.id]?.snapshot||{},sessions=new Map();
  for(const [index,session] of (state.completedSessions||[]).entries()){
   const number=String(session.number||Number(String(session.id||'').match(/(\d+)$/)?.[1])||index+1);sessions.set(number,session);
  }
  const number=String(Math.max(1,parseInt(state.sessionNumber,10)||1));
  if(state.closed){
   const prior=sessions.get(number)||{},selection=state.sessionProducts;
   sessions.set(number,{...prior,...state,closedAt:state.closedAt||prior.closedAt,paymentAt:state.paymentAt||prior.paymentAt,products:selection?.includedInClosing&&selection.sessionKey===number?selection:prior.products,paymentBreakdown:state.sessionPaymentBreakdown||prior.paymentBreakdown});
  }
  for(const session of sessions.values()){
   const amount=Number(session.paid||0);if(!Number.isSafeInteger(amount)||amount<=0)continue;
   const products=session.products;
   if(products?.includedInClosing&&products.id&&amount>=Number(products.totalCLP||0))coveredProducts.add('session-products:'+client.id+':'+products.id);
   const date=dateOf(session.closedAt||session.paymentAt)||session.sessionDate||client.appointment?.date||'';
   const lines=Array.isArray(session.paymentLines)?session.paymentLines:[];
   const gross=line=>Number(line.amount||0)+Math.round(Number(line.amount||0)*Number(line.surchargeRate||0)/100);
   if(lines.length&&lines.every(line=>Number.isSafeInteger(gross(line))&&gross(line)>0)&&lines.reduce((sum,line)=>sum+gross(line),0)===amount){
    for(const line of lines)rows.push({client:client.name,type:line.concept||'Pago de sesión',amount:gross(line),method:line.method||'Sin medio registrado',date,basis:line.method==='Transferencia'&&!line.bankVerified?'Pendiente de cotejo bancario':''});
   }else rows.push({client:client.name,type:(session.paymentBreakdown?.products||products?.totalCLP)>0?'Tatuaje y productos':'Tatuaje',amount,method:session.payment||'Sin medio registrado',date,basis:!session.closedAt&&!session.paymentAt?'Fecha de la cita':''});
  }
  if(client.deposit?.verified||state.verified){
   const raw=client.deposit?.reportedDate||'',iso=raw.match(/\d{4}-\d{2}-\d{2}/)?.[0],slash=raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/),date=iso||(slash?slash[3]+'-'+slash[2]+'-'+slash[1]:'');
   const amount=Number(client.deposit?.reportedCLP||0);if(amount>0)rows.push({client:client.name,type:'Abono verificado',amount,method:client.deposit?.method||'Sin medio registrado',date,basis:date?'':'Falta fecha completa del abono'});
  }
 }
 for(const sale of db.productSales||[])if(sale.receivedConfirmed&&!(sale.includedInSessionPayment&&coveredProducts.has(sale.id)))rows.push({client:sale.clientName,type:'Productos',amount:Number(sale.totalCLP)||0,method:sale.method||'Sin medio registrado',date:dateOf(sale.at),basis:sale.method==='Transferencia'&&!sale.bankVerified?'Pendiente de cotejo bancario':''});
 return rows;
}
