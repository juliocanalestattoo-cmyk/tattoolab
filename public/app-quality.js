/* Regression fixes for local registry backups and Money Manager workflows. */
function tattooPlainObject(value){return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function tattooMergeMissing(current,incoming,atomic=false){
 if(current===undefined)return copyData(incoming);
 if(atomic)return current;
 if(Array.isArray(current)&&Array.isArray(incoming)){
  const key=value=>tattooPlainObject(value)&&value.id!=null?'id:'+value.id:'value:'+JSON.stringify(value);
  const seen=new Set(current.map(key)),result=current.slice();
  for(const item of incoming)if(!seen.has(key(item))){result.push(copyData(item));seen.add(key(item));}
  return result;
 }
 if(tattooPlainObject(current)&&tattooPlainObject(incoming)){
  const result={...current};
  for(const key of Object.keys(incoming))if(!['__proto__','prototype','constructor'].includes(key))result[key]=tattooMergeMissing(result[key],incoming[key]);
  return result;
 }
 return current;
}
function tattooBackupMerge(current,incoming){
 if(!tattooPlainObject(incoming)||!Array.isArray(incoming.clients)||incoming.clients.some(c=>!tattooPlainObject(c)||typeof c.id!=='string'||!c.id||/['"<>\\\u0000-\u001f]/.test(c.id)||typeof c.name!=='string'||!c.name.trim()||!tattooPlainObject(c.pricing)||!tattooPlainObject(c.deposit)))throw Error('El archivo no tiene la estructura de un respaldo de TattooLab.');
 for(const key of ['groups','activity','financeLedger','supplierDocuments','products','productSales','artists','professionGroups'])if(incoming[key]!==undefined&&!Array.isArray(incoming[key]))throw Error('La sección '+key+' del respaldo no es válida.');
 if(incoming.sessionRecords!==undefined&&!tattooPlainObject(incoming.sessionRecords))throw Error('Las fichas del respaldo no son válidas.');
 if(incoming.moneyManager!==undefined&&(!tattooPlainObject(incoming.moneyManager)||!Array.isArray(incoming.moneyManager.accounts)||!Array.isArray(incoming.moneyManager.transactions)))throw Error('Money Manager no tiene la estructura esperada.');
 const next=tattooMergeMissing(current,incoming);
 // A signed/session record is an indivisible snapshot. Never combine two versions.
 next.sessionRecords={...(current.sessionRecords||{})};
 for(const [id,record] of Object.entries(incoming.sessionRecords||{}))if(!['__proto__','prototype','constructor'].includes(id)&&!Object.hasOwn(next.sessionRecords,id))next.sessionRecords[id]=copyData(record);
 return next;
}
async function importData(input){
 const before=copyData(db);
 try{
  const file=input.files?.[0];if(!file||file.size>50*1024*1024)throw Error('Selecciona un respaldo JSON de hasta 50 MB.');
  const incoming=JSON.parse(await file.text()),next=tattooBackupMerge(db,incoming);
  const count=next.clients.length-db.clients.length;
  db=next;pendingAuditAction='Respaldo incorporado sin reemplazar los registros actuales';
  if(!persist()){db=before;throw Error(notice);}
  toast('Respaldo incorporado: '+count+' clientes nuevos. Los registros actuales se conservaron.');render();
 }catch(error){db=before;toast(error.message||'No se pudo incorporar el respaldo.');}
 finally{input.value='';}
}
const tattooBackupViewBefore=backupView;
backupView=function(){return tattooBackupViewBefore().replace('Incluye clientes, modificaciones administrativas y grupos.','Incluye clientes, fichas, movimientos financieros, productos, Money Manager y configuración. Los originales de cartolas guardados en el navegador y archivos de carpetas locales se respaldan por separado.').replace('Agrega clientes nuevos. Si el identificador ya existe, conserva tus datos actuales y evita duplicados.','Recupera los registros y la configuración que falten. Si un registro ya existe, conserva la versión actual y evita duplicados.');};
function archiveClient(){
 const before=copyData(db),client=current();
 pendingAuditAction=(client.archived?'Cliente restaurado: ':'Cliente archivado: ')+client.name;client.archived=!client.archived;
 if(!persist()){db=before;toast(notice);return;}
 go('clients');toast(client.archived?'Cliente archivado; puedes restaurarlo desde el filtro Archivados.':'Cliente restaurado.');
}
function mmSetMonth(value){if(/^\d{4}-(0[1-9]|1[0-2])$/.test(value))mmCurrentMonth=value;render();}

function mmPesoValue(value){
 const text=String(value??'').replace(/[$\s]/g,'');
 if(!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,0+)?$/.test(text))return null;
 const number=Number(text.replace(/\./g,'').replace(/,0+$/,''));return Number.isSafeInteger(number)?number:null;
}
function mmValidDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
function mmCommit(action,update){
 const before=copyData(db);update(db.moneyManager);pendingAuditAction=action;
 if(!persist()){db=before;toast('No se pudo guardar. Revisa el espacio disponible.');return false;}
 render();toast(action);return true;
}
function mmNewAccount(){
 const name=prompt('Account name:');if(name===null)return;
 const type=prompt('Account type (Cash / Checking / Savings / Credit Card / Other):');if(type===null)return;
 const raw=prompt('Opening balance (CLP):');if(raw===null)return;
 const balance=mmPesoValue(raw);ensureMoneyManagerDB();
 if(!name.trim()||!type.trim()||balance===null){toast('Enter an account name, type and a valid whole-peso balance.');return;}
 if(db.moneyManager.accounts.some(a=>a.name.trim().toLowerCase()===name.trim().toLowerCase())){toast('An account with that name already exists.');return;}
 mmCommit('Account added',mm=>mm.accounts.push({id:'acc-'+crypto.randomUUID(),name:name.trim(),type:type.trim(),balance}));
}
function mmEditAccount(id){
 const account=db.moneyManager.accounts.find(a=>a.id===id);if(!account)return;
 const name=prompt('Account name:',account.name);if(name===null)return;
 const type=prompt('Account type:',account.type);if(type===null)return;
 const raw=prompt('Balance (CLP):',String(account.balance));if(raw===null)return;
 const balance=mmPesoValue(raw);
 if(!name.trim()||!type.trim()||balance===null){toast('Enter an account name, type and a valid whole-peso balance.');return;}
 if(db.moneyManager.accounts.some(a=>a.id!==id&&a.name.trim().toLowerCase()===name.trim().toLowerCase())){toast('An account with that name already exists.');return;}
 mmCommit('Account updated',mm=>{const row=mm.accounts.find(a=>a.id===id);Object.assign(row,{name:name.trim(),type:type.trim(),balance});});
}
function mmDeleteAccount(id){
 ensureMoneyManagerDB();const account=db.moneyManager.accounts.find(a=>a.id===id);if(!account)return;
 if(db.moneyManager.transactions.some(t=>t.account===id||t.account===account.name)){toast('This account has transactions. Move or delete them before removing it.');return;}
 if(confirm('Delete this account? This cannot be undone.'))mmCommit('Account deleted',mm=>{mm.accounts=mm.accounts.filter(a=>a.id!==id)});
}
function mmNewTransaction(){
 ensureMoneyManagerDB();const date=prompt('Date (YYYY-MM-DD):',mmCurrentMonth+'-01');if(date===null)return;
 const description=prompt('Description:');if(description===null)return;
 const kind=prompt('Type (income / expense / transfer):');if(kind===null)return;
 const raw=prompt('Amount (CLP):');if(raw===null)return;
 const type=kind.trim().toLowerCase(),amount=mmPesoValue(raw);
 if(!mmValidDate(date.trim())||!description.trim()||!['income','expense','transfer'].includes(type)||amount===null||amount<=0){toast('Enter a valid date, description, transaction type and positive whole-peso amount.');return;}
 const categories=type==='income'?db.moneyManager.categories.income:db.moneyManager.categories.expense;
 const category=prompt('Category:\n'+categories.join('\n')+'\n\nEnter one:');if(category===null)return;
 if(!category.trim()){toast('Enter a category.');return;}
 const answer=prompt('Account name or ID (optional):');if(answer===null)return;
 const account=answer.trim()?db.moneyManager.accounts.find(a=>a.id===answer.trim()||a.name.toLowerCase()===answer.trim().toLowerCase()):null;
 if(answer.trim()&&!account){toast('Choose an existing account name or ID.');return;}
 mmCommit('Transaction added',mm=>mm.transactions.push({id:'txn-'+crypto.randomUUID(),date:date.trim(),description:description.trim(),type,amount,category:category.trim(),account:account?.id||''}));
}
function mmEditTransaction(id){
 const txn=db.moneyManager.transactions.find(t=>t.id===id);if(!txn)return;
 const date=prompt('Date:',txn.date);if(date===null)return;
 const description=prompt('Description:',txn.description);if(description===null)return;
 const raw=prompt('Amount:',String(txn.amount));if(raw===null)return;
 const category=prompt('Category:',txn.category);if(category===null)return;
 const amount=mmPesoValue(raw);
 if(!mmValidDate(date.trim())||!description.trim()||!category.trim()||amount===null||amount<=0){toast('Enter a valid date, description, category and positive whole-peso amount.');return;}
 mmCommit('Transaction updated',mm=>Object.assign(mm.transactions.find(t=>t.id===id),{date:date.trim(),description:description.trim(),amount,category:category.trim()}));
}
function mmDeleteTransaction(id){if(confirm('Delete transaction?'))mmCommit('Transaction deleted',mm=>{mm.transactions=mm.transactions.filter(t=>t.id!==id)});}
function computeChartData(accounts,txns){
 const misCuentas={positive:0,negative:0},empresas={income:0,expense:0,subgroups:Object.create(null)};
 const personal=['BancoEstado · CuentaRUT','Santander · Cuenta corriente · 69605290','Efectivo','PayPal','Transbank'];
 for(const account of accounts){
  const balance=Number(account.balance)||0;
  if(personal.some(name=>account.name.includes(name))){if(balance>0)misCuentas.positive+=balance;else misCuentas.negative-=balance;continue;}
  const matching=txns.filter(t=>t.account===account.id||t.account===account.name);
  const income=matching.filter(t=>t.type==='income').reduce((sum,t)=>sum+Number(t.amount||0),0),expense=matching.filter(t=>t.type==='expense').reduce((sum,t)=>sum+Number(t.amount||0),0);
  empresas.income+=income;empresas.expense+=expense;
  if(income||expense){const group=empresas.subgroups[account.name]||{income:0,expense:0};group.income+=income;group.expense+=expense;empresas.subgroups[account.name]=group;}
 }
 return {misCuentas,empresas};
}
function mmChartsHTML(accounts,txns){
 const {misCuentas,empresas}=computeChartData(accounts,txns);
 const chart=slices=>'<div class="tl-pie-host" data-slices="'+esc(JSON.stringify(slices))+'"></div>';
 return '<section class="panel"><h2>Breakdown</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:24px"><div><h3>Mis cuentas</h3>'+chart([{name:'Saldos positivos',value:misCuentas.positive},{name:'Saldos negativos',value:misCuentas.negative}])+'</div><div><h3>Empresas</h3>'+chart(Object.entries(empresas.subgroups).flatMap(([name,values])=>[{name:name+' ingresos',value:values.income},{name:name+' egresos',value:values.expense}]))+'</div></div></section>';
}
// The existing local SVG chart renderer updates these hosts without a CDN.
function initCharts(){}

function mmGlobalContext(){
 if(document.querySelector('#main > .finance')&&typeof window.tattooFinanceContext==='function')return window.tattooFinanceContext();
 if(view==='money-manager')return mmContext();
 if(view==='clients'){const clients=active();return {view:'clients',activeClients:clients.length,pending:clients.filter(c=>pending(c).length).length,reportedCLP:clients.reduce((sum,c)=>sum+Number(c.deposit?.reportedCLP||0),0)};}
 if(view==='agenda')return typeof window.tattooAgendaContext==='function'?window.tattooAgendaContext():{view:'agenda',appointments:active().filter(c=>c.appointment?.date).length};
 if(view==='birthdays')return typeof window.tattooBirthdayContext==='function'?window.tattooBirthdayContext():{view:'birthdays'};
 if(view==='groups')return {view:'groups',groups:(db.groups||[]).length,professionGroups:(db.professionGroups||[]).length};
 if(view==='backup')return {view:'backup',changes:(db.activity||[]).length};
 return {view};
}
let tattooAskBusy=false;
async function mmAsk(){
 const input=$('mm-ask'),chat=$('mm-chat');if(!input||!chat||tattooAskBusy)return;
 const question=input.value.trim();if(!question)return;
 if(question.length>2000){toast('Keep the question under 2,000 characters.');return;}
 if(!mmChatOpen)mmToggleChat();
 const add=(text,role)=>{const node=document.createElement('div');node.textContent=role+': '+text;chat.appendChild(node);return node;};
 add(question,'You');input.value='';const thinking=add('Thinking…','AI');tattooAskBusy=true;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const response=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,context:mmGlobalContext()}),signal:controller.signal});
  let data;try{data=await response.json()}catch{throw Error('The AI assistant returned an unreadable response.');}
  if(!response.ok)throw Error(response.status===503?'The AI assistant is unavailable in this preview.':data.error||'The AI assistant is unavailable. Please try again later.');
  if(typeof data.answer!=='string'||!data.answer.trim())throw Error('The AI assistant returned no answer.');
  add(data.answer,'AI');
 }catch(error){add(error.name==='AbortError'?'The request timed out. Please try again.':error.message,'AI');}
 finally{clearTimeout(timer);thinking.remove();tattooAskBusy=false;chat.scrollTop=chat.scrollHeight;}
}
const tattooInitialChat=$('mm-chat-modal');if(tattooInitialChat){tattooInitialChat.style.display='none';mmChatOpen=false;}
