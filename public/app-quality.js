
/* Reuse administrative identity and unfinished client-form data without
   saving or changing a record merely by opening its form. */
(function tattooRestoreClientIdentity() {
  const attached = new WeakSet();
  const nonempty = (...values) => values.find(v => typeof v === 'string' && v.trim()) || '';
  const normalize = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const phoneValid = v => /^\+[1-9]\d{6,14}$/.test(String(v || '').replace(/[\s().-]/g, ''));
  window.addEventListener('message', function(event) {
    const frame = document.getElementById('hub-case-frame');
    if (event.data?.kind !== 'tattoolab:ready' || !frame || event.source !== frame.contentWindow) return;
    const child = frame.contentWindow;
    try {
      if (attached.has(child.document) || !child.document.getElementById('rut') ||
          typeof child.selectNationality !== 'function' || typeof child.showStep !== 'function') return;
      attached.add(child.document);
      child.addEventListener('message', function restore(e) {
        if (e.source !== window || e.data?.kind !== 'tattoolab:init' || e.data.role !== 'Cliente') return;
        child.removeEventListener('message', restore);
        const c = e.data.client || {}, s = e.data.snapshot || {};
        if (s.submitted && s.clinical) return;
        const d = s.clinicalDraft || {}, clinical = s.clinical || {};
        let local = {};
        try { local = JSON.parse(child.localStorage.getItem('tattoolab-ipad-draft-' + c.id)) || {}; } catch {}
        const get = id => child.document.getElementById(id);
        function fill(id, ...values) {
          const el = get(id);
          if (el && !String(el.value || '').trim()) {
            const value = nonempty(...values);
            if (value) el.value = value;
          }
        }
        fill('name', local.name, d.name, clinical.name, c.name, s.clientName);
        fill('email', local.email, d.email, clinical.email, c.email, s.clientEmail);
        fill('phone', local.phone, d.phone, clinical.phone, c.phone, s.reservationPhone);
        fill('birth', local.birth, d.birth, clinical.birth, c.birth, c.dateOfBirth);
        fill('selectedArtist', local.selectedArtist, d.selectedArtist, clinical.selectedArtist, c.artist, c.appointment?.artist);
        fill('commune', local.commune, d.commune, clinical.commune, c.clientAddress?.commune);
        fill('address', local.address, d.address, clinical.address, c.clientAddress?.address);
        for (const id of ['channel','mood','medicationDetail','allergyDetail','otherCondition','skinDetail','imagePermission'])
          fill(id, local[id], d[id], clinical[id]);
        const country = nonempty(local.country, d.country, clinical.country, c.clientAddress?.country);
        if (country && !get('country')?.value && typeof child.fillCountries === 'function') child.fillCountries(country);
        const city = nonempty(local.city, d.city, clinical.city, c.clientAddress?.city);
        if (city && !get('city')?.value && typeof child.fillCities === 'function') child.fillCities(false, city);
        fill('identity-phone', get('phone')?.value, c.phone);
        const rut = get('rut');
        if (rut && typeof child.validRut === 'function' && !child.validRut(rut.value)) {
          const valid = [local.document, d.document, clinical.document, c.rut].find(v => typeof v === 'string' && child.validRut(v));
          if (valid) rut.value = valid;
        }
        const nation = normalize(nonempty(local.nationality, d.nationality, clinical.nationality, c.nationality));
        const isChile = ['chile','chilena','chileno'].includes(nation);
        const isForeign = ['extranjero','extranjera','foreign'].includes(nation);
        if (!isChile && !isForeign) return; // do not guess nationality
        // selectNationality normally saves a draft. Disable only that save
        // while restoring existing data; user actions retain normal saving.
        const save = child.saveDraft;
        if (typeof save !== 'function') return;
        try {
          child.saveDraft = function() {};
          child.selectNationality(isChile ? 'Chilena' : 'Extranjero');
          if (isChile && rut && child.validRut(rut.value)) child.showStep(2);
          else if (isForeign && phoneValid(get('identity-phone')?.value)) child.showStep(2);
        } finally { child.saveDraft = save; }
      });
    } catch { /* the original form remains usable if unavailable */ }
  }, true);
})();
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
/* Save validated identification from an accepted client-form draft to its
   administrative record, without waiting for the final consent submission. */
(function tattooSaveValidatedIdentity() {
  const before = new WeakMap(), saving = new Map(), pending = new Map();
  const canonical = value => String(value || '').replace(/[^0-9k]/gi, '').toUpperCase();
  function valid(value) {
    const r = canonical(value);
    if (!/^\d{7,8}[\dK]$/.test(r)) return false;
    let sum = 0;
    for (let i = 0; i < r.length - 1; i++) sum += Number(r[r.length - 2 - i]) * (2 + i % 6);
    const n = 11 - sum % 11;
    return r.at(-1) === (n === 11 ? '0' : n === 10 ? 'K' : String(n));
  }
  function feedback(frame, text) {
    if (document.getElementById('hub-case-frame') !== frame) return;
    const status = frame.contentDocument?.getElementById('save-state');
    if (status) status.textContent = text;
  }
  async function synchronize(id, rut, frame) {
    if (!supabaseReady || !supabaseClient) return;
    if (saving.has(id)) return;
    saving.set(id, true);
    try {
      const {data: row, error} = await supabaseClient.from('clients').select('data,updated_at').eq('id',id).maybeSingle();
      if (error || !row?.data || row.data.id !== id) throw Error('No se pudo verificar la ficha remota');
      if (valid(row.data.rut) && canonical(row.data.rut) !== canonical(rut)) throw Error('El RUT remoto es distinto');
      if (canonical(row.data.rut) !== canonical(rut) || !row.data.nationality) {
        const data = {...row.data, rut, nationality:row.data.nationality || 'Chilena'};
        const {data: saved, error: writeError} = await supabaseClient.from('clients')
          .update({data, updated_at:new Date().toISOString()}).eq('id',id)
          .eq('updated_at',row.updated_at).select('id').maybeSingle();
        if (writeError || !saved) throw Error('No se pudo confirmar la actualización');
      }
      pending.delete(id);
      feedback(frame, 'Identificación guardada en Supabase / Identification saved');
    } catch {

/* Reuse administrative identity and unfinished client-form data without
   saving or changing a record merely by opening its form. */
(function tattooRestoreClientIdentity() {
  const attached = new WeakSet();
  const nonempty = (...values) => values.find(v => typeof v === 'string' && v.trim()) || '';
  const normalize = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const phoneValid = v => /^\+[1-9]\d{6,14}$/.test(String(v || '').replace(/[\s().-]/g, ''));
  window.addEventListener('message', function(event) {
    const frame = document.getElementById('hub-case-frame');
    if (event.data?.kind !== 'tattoolab:ready' || !frame || event.source !== frame.contentWindow) return;
    const child = frame.contentWindow;
    try {
      if (attached.has(child.document) || !child.document.getElementById('rut') ||
          typeof child.selectNationality !== 'function' || typeof child.showStep !== 'function') return;
      attached.add(child.document);
      child.addEventListener('message', function restore(e) {
        if (e.source !== window || e.data?.kind !== 'tattoolab:init' || e.data.role !== 'Cliente') return;
        child.removeEventListener('message', restore);
        const c = e.data.client || {}, s = e.data.snapshot || {};
        if (s.submitted && s.clinical) return;
        const d = s.clinicalDraft || {}, clinical = s.clinical || {};
        let local = {};
        try { local = JSON.parse(child.localStorage.getItem('tattoolab-ipad-draft-' + c.id)) || {}; } catch {}
        const get = id => child.document.getElementById(id);
        function fill(id, ...values) {
          const el = get(id);
          if (el && !String(el.value || '').trim()) {
            const value = nonempty(...values);
            if (value) el.value = value;
          }
        }
        fill('name', local.name, d.name, clinical.name, c.name, s.clientName);
        fill('email', local.email, d.email, clinical.email, c.email, s.clientEmail);
        fill('phone', local.phone, d.phone, clinical.phone, c.phone, s.reservationPhone);
        fill('birth', local.birth, d.birth, clinical.birth, c.birth, c.dateOfBirth);
        fill('selectedArtist', local.selectedArtist, d.selectedArtist, clinical.selectedArtist, c.artist, c.appointment?.artist);
        fill('commune', local.commune, d.commune, clinical.commune, c.clientAddress?.commune);
        fill('address', local.address, d.address, clinical.address, c.clientAddress?.address);
        for (const id of ['channel','mood','medicationDetail','allergyDetail','otherCondition','skinDetail','imagePermission'])
          fill(id, local[id], d[id], clinical[id]);
        const country = nonempty(local.country, d.country, clinical.country, c.clientAddress?.country);
        if (country && !get('country')?.value && typeof child.fillCountries === 'function') child.fillCountries(country);
        const city = nonempty(local.city, d.city, clinical.city, c.clientAddress?.city);
        if (city && !get('city')?.value && typeof child.fillCities === 'function') child.fillCities(false, city);
        fill('identity-phone', get('phone')?.value, c.phone);
        const rut = get('rut');
        if (rut && typeof child.validRut === 'function' && !child.validRut(rut.value)) {
          const valid = [local.document, d.document, clinical.document, c.rut].find(v => typeof v === 'string' && child.validRut(v));
          if (valid) rut.value = valid;
        }
        const nation = normalize(nonempty(local.nationality, d.nationality, clinical.nationality, c.nationality));
        const isChile = ['chile','chilena','chileno'].includes(nation);
        const isForeign = ['extranjero','extranjera','foreign'].includes(nation);
        if (!isChile && !isForeign) return; // do not guess nationality
        // selectNationality normally saves a draft. Disable only that save
        // while restoring existing data; user actions retain normal saving.
        const save = child.saveDraft;
        if (typeof save !== 'function') return;
        try {
          child.saveDraft = function() {};
          child.selectNationality(isChile ? 'Chilena' : 'Extranjero');
          if (isChile && rut && child.validRut(rut.value)) child.showStep(2);
          else if (isForeign && phoneValid(get('identity-phone')?.value)) child.showStep(2);
        } finally { child.saveDraft = save; }
      });
    } catch { /* the original form remains usable if unavailable */ }
  }, true);
})();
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

/* Save validated identification from an accepted client-form draft to its
   administrative record, without waiting for the final consent submission. */
(function tattooSaveValidatedIdentity() {
  const saving = new Map(), pending = new Map();
  const canonical = value => String(value || '').replace(/[^0-9k]/gi, '').toUpperCase();
  function valid(value) {
    const r = canonical(value);
    if (!/^\d{7,8}[\dK]$/.test(r)) return false;
    let sum = 0;
    for (let i = 0; i < r.length - 1; i++) sum += Number(r[r.length - 2 - i]) * (2 + i % 6);
    const n = 11 - sum % 11;
    return r.at(-1) === (n === 11 ? '0' : n === 10 ? 'K' : String(n));
  }
  function feedback(frame, text) {
    if (document.getElementById('hub-case-frame') !== frame) return;
    const status = frame.contentDocument?.getElementById('save-state');
    if (status) status.textContent = text;
  }
  async function synchronize(id, rut, frame) {
    if (!supabaseReady || !supabaseClient) return;
    if (saving.has(id)) return;
    saving.set(id, true);
    try {
      const {data: row, error} = await supabaseClient.from('clients').select('data,updated_at').eq('id',id).maybeSingle();
      if (error || !row?.data || row.data.id !== id) throw Error('No se pudo verificar la ficha remota');
      if (valid(row.data.rut) && canonical(row.data.rut) !== canonical(rut)) throw Error('El RUT remoto es distinto');
      if (canonical(row.data.rut) !== canonical(rut) || !row.data.nationality) {
        const data = {...row.data, rut, nationality:row.data.nationality || 'Chilena'};
        const {data: saved, error: writeError} = await supabaseClient.from('clients')
          .update({data, updated_at:new Date().toISOString()}).eq('id',id)
          .eq('updated_at',row.updated_at).select('id').maybeSingle();
        if (writeError || !saved) throw Error('No se pudo confirmar la actualización');
      }
      pending.delete(id);
      feedback(frame, 'Identificación guardada en Supabase / Identification saved');
    } catch {
      feedback(frame, 'Identificación guardada localmente. Sincronización pendiente; revisa la conexión.');
    } finally { saving.delete(id); }
  }
  const originalPersist = persist;
  persist = function() {
    const frame = document.getElementById('hub-case-frame');
    const id = document.getElementById('hub-client')?.value;
    const record = id && db.clients.find(c => c.id === id);
    const saved = id && db.sessionRecords?.[id];
    const value = saved?.snapshot?.submitted ? saved.snapshot?.clinical : saved?.snapshot?.clinicalDraft;
    if (!frame || !record || saved?.actor !== 'Cliente' ||
        pendingAuditAction !== 'Datos guardados por Cliente: ' + record.name ||
        !value || value.nationality !== 'Chilena' || !valid(value.document)) {
      return originalPersist.apply(this, arguments);
    }
    const rut = String(value.document).trim();
    if (valid(record.rut) && canonical(record.rut) !== canonical(rut)) return originalPersist.apply(this, arguments);
    const oldRut = record.rut, oldNationality = record.nationality;
    const changed = canonical(oldRut) !== canonical(rut) || !oldNationality;
    if (changed) { record.rut = rut; record.nationality = oldNationality || 'Chilena'; }
    const ok = originalPersist.apply(this, arguments);
    if (!ok) { record.rut = oldRut; record.nationality = oldNationality; return ok; }
    if (changed) pending.set(id,rut);
    if (pending.has(id)) synchronize(id,pending.get(id),frame);
    return ok;
  };
})();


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

/* Private Supabase client access. The server policy is the authorization boundary.
   Never bulk-upload local records on connection; remote versions win by ID. */
(function () {
  let control, dialog, connecting = false;
  function status(text) {
    if (control) control.textContent = text;
  }
  function mountControl() {
    if (control && control.isConnected) return;
    const host = document.querySelector('.sidebar .user') || document.querySelector('.sidebar');
    if (!host) return;
    control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn';
    control.style.cssText = 'display:block;width:100%;margin-top:10px;font-size:12px';
    control.textContent = 'Conectar clientes';
    control.onclick = () => showConnectionDialog();
    host.appendChild(control);
  }
  async function pullPrivateClients() {
    if (!supabaseClient) throw Error('La conexión no está disponible.');
    const {data: userResult, error: userError} = await supabaseClient.auth.getUser();
    if (userError || !userResult?.user) throw Error('Inicia sesión en tu cuenta privada.');
    const {data, error} = await supabaseClient.from('clients').select('data').order('updated_at', {ascending:false});
    if (error) throw error;
    if (!Array.isArray(data) || !data.length) throw Error('No hay fichas accesibles para esta cuenta.');
    const records = data.map(row => row.data);
    if (records.some(c => !c || typeof c.id !== 'string' || typeof c.name !== 'string')) throw Error('Las fichas remotas no tienen el formato esperado.');
    const merged = new Map((db.clients || []).map(c => [String(c.id), c]));
    records.forEach(c => merged.set(String(c.id), c));
    const next = {...db, clients:[...merged.values()]};
    localStorage.setItem(STORAGE, JSON.stringify(next));
    db = next;
    supabaseReady = true;
    status('Clientes sincronizados');
    if (typeof render === 'function') render();
    mountControl();
    status('Clientes sincronizados');
    return records.length;
  }
  function showConnectionDialog() {
    if (dialog?.open) return;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.style.cssText = 'border:1px solid #e0e4d9;border-radius:14px;padding:24px;max-width:420px;width:calc(100% - 32px);color:#252922;background:white';
      dialog.innerHTML = '<h2 style="margin-top:0">Acceso privado a clientes</h2><p>Usa el correo y la contraseña de tu cuenta TattooLab.</p><form><label style="display:block;margin-top:12px">Correo electrónico<input name="email" type="email" autocomplete="username" required style="display:block;width:100%;margin-top:5px"></label><label style="display:block;margin-top:12px">Contraseña<input name="password" type="password" autocomplete="current-password" required style="display:block;width:100%;margin-top:5px"></label><p role="status" aria-live="polite"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark" type="submit">Conectar</button><button class="btn" type="button" data-close>Cerrar</button></div></form><div data-connected hidden><p role="status">La conexión privada está activa.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark" type="button" data-refresh>Actualizar clientes</button><button class="btn" type="button" data-signout>Desconectar</button><button class="btn" type="button" data-close>Cerrar</button></div></div>';
      document.body.appendChild(dialog);
      const form = dialog.querySelector('form');
      const message = form.querySelector('[role=status]');
      const submit = form.querySelector('button[type=submit]');
      form.onsubmit = async e => {
        e.preventDefault();
        if (connecting) return;
        if (!supabaseClient) {message.textContent='Conexión no disponible. Recarga la página e inténtalo de nuevo.';return;}
        connecting = true;
        submit.disabled = true;
        message.textContent = 'Conectando…';
        try {
          const {error} = await supabaseClient.auth.signInWithPassword({email:form.elements.email.value.trim(),password:form.elements.password.value});
          form.elements.password.value = '';
          if (error) throw error;
          await pullPrivateClients();
          dialog.close();
          toast('Clientes sincronizados con Supabase.');
        } catch {
          supabaseReady = false;
          message.textContent = 'No se pudo conectar. Comprueba tus credenciales y permisos.';
        } finally {
          connecting = false;
          submit.disabled = false;
          form.elements.password.value = '';
        }
      };
      dialog.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dialog.close());
      dialog.addEventListener('close', () => {form.elements.password.value = '';});
      dialog.querySelector('[data-refresh]').onclick = async () => {
        if (connecting) return;
        connecting = true;
        const feedback = dialog.querySelector('[data-connected] [role=status]');
        feedback.textContent = 'Actualizando…';
        try {const count=await pullPrivateClients();feedback.textContent=count+' fichas verificadas.';}
        catch {supabaseReady=false;status('Conectar clientes');feedback.textContent='No se pudo actualizar. Vuelve a iniciar sesión.';}
        finally {connecting=false;}
      };
      dialog.querySelector('[data-signout]').onclick = async () => {
        if (!supabaseClient || connecting) return;
        const {error} = await supabaseClient.auth.signOut();
        if(error){dialog.querySelector('[data-connected] [role=status]').textContent='No fue posible cerrar la sesión.';return;}
        supabaseReady=false;
        status('Conectar clientes');
        dialog.close();
      };
    }
    dialog.querySelector('form').hidden=!!supabaseReady;
    dialog.querySelector('[data-connected]').hidden=!supabaseReady;
    dialog.showModal();
  }
  // A valid Supabase recovery session permits the owner to choose a new password.
  let recoveryPending = new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery';
  let recoveryDialog;
  function showRecoveryDialog() {
    if (recoveryDialog?.open) return;
    supabaseReady = false;
    if (!recoveryDialog) {
      recoveryDialog=document.createElement('dialog');
      recoveryDialog.style.cssText='border:1px solid #e0e4d9;border-radius:14px;padding:24px;max-width:420px;width:calc(100% - 32px);color:#252922;background:white';
      recoveryDialog.innerHTML='<h2 style="margin-top:0">Restablecer contraseña de TattooLab</h2><p>Elige una nueva contraseña para tu cuenta privada de clientes.</p><form><label style="display:block;margin-top:12px">Nueva contraseña<input name="newPassword" type="password" minlength="12" required autocomplete="new-password" style="display:block;width:100%;margin-top:5px"></label><label style="display:block;margin-top:12px">Repetir contraseña<input name="repeatPassword" type="password" minlength="12" required autocomplete="new-password" style="display:block;width:100%;margin-top:5px"></label><p role="status" aria-live="polite"></p><button class="btn dark" type="submit">Guardar nueva contraseña</button> <button class="btn" type="button" data-cancel>Cancelar</button></form>';
      document.body.appendChild(recoveryDialog);
      const form=recoveryDialog.querySelector('form');
      const message=form.querySelector('[role=status]');
      const submit=form.querySelector('button[type=submit]');
      form.onsubmit=async e=>{
        e.preventDefault();
        if(form.elements.newPassword.value!==form.elements.repeatPassword.value){message.textContent='Las contraseñas no coinciden.';return;}
        submit.disabled=true;
        try {
          const {data,error:sessionError}=await supabaseClient.auth.getSession();
          if(sessionError||!data.session)throw Error('El enlace de recuperación expiró.');
          const {error}=await supabaseClient.auth.updateUser({password:form.elements.newPassword.value});
          if(error)throw error;
          form.reset();
          recoveryPending=false;
          await supabaseClient.auth.signOut();
          supabaseReady=false;
          recoveryDialog.close();
          status('Conectar clientes');
          toast('Contraseña actualizada. Inicia sesión con tu nueva clave.');
          window.alert('Contraseña actualizada correctamente. Ya puedes conectar tus clientes con la nueva contraseña.');
        } catch(error) {message.textContent='No se pudo cambiar la contraseña. Comprueba que el enlace siga vigente y que la clave cumpla los requisitos.';}
        finally {submit.disabled=false;}
      };
      const cancel=async()=>{recoveryPending=false;form.reset();await supabaseClient.auth.signOut();supabaseReady=false;recoveryDialog.close();};
      form.querySelector('[data-cancel]').onclick=cancel;
      recoveryDialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});
    }
    recoveryDialog.showModal();
  }
  // Called by the existing application boot after the bundled Supabase library loads.
  initSupabase = async function () {
    supabaseReady = false;
    mountControl();
    await loadSupabaseConfig();
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || typeof window.supabase?.createClient !== 'function') {
      status('Conexión no disponible');
      return;
    }
    if (!supabaseClient) {
      supabaseClient = window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
      supabaseClient.auth.onAuthStateChange((event) => {
        if (event==='PASSWORD_RECOVERY') {recoveryPending=true;setTimeout(showRecoveryDialog,0);}
        if (event==='SIGNED_OUT') {supabaseReady=false;status('Conectar clientes');}
      });
    }
    try {
      const {data, error} = await supabaseClient.auth.getSession();
      if (error || !data.session) return;
      if (recoveryPending) {showRecoveryDialog();return;}
      await pullPrivateClients();
    } catch {
      supabaseReady=false;
      status('Conectar clientes');
    }
  };
  // Disable the legacy anonymous migration and the automatic upload on startup.
  migrateLocalStorageToSupabase = async function () {};
  loadClientsFromSupabase = pullPrivateClients;
})();
      feedback(frame, 'Identificación guardada localmente. Sincronización pendiente; revisa la conexión.');
    } finally { saving.delete(id); }
  }
  // Observe only messages that the existing authenticated profile handler
  // actually accepts and saves. Never trust a message from another window.
  window.addEventListener('message', e => {
    const frame = document.getElementById('hub-case-frame'), m = e.data;
    if (!frame || e.source !== frame.contentWindow || m?.kind !== 'tattoolab:update' ||
        m.role !== 'Cliente' || typeof m.clientId !== 'string') return;
    const record = db.clients.find(c => c.id === m.clientId);
    if (record) before.set(e, {frame, previous:db.sessionRecords?.[m.clientId], rut:record.rut});
  }, true);
  window.addEventListener('message', e => {
    const start = before.get(e);
    if (!start) return;
    const id = e.data.clientId, saved = db.sessionRecords?.[id];
    if (!saved || saved === start.previous || saved.actor !== 'Cliente') return;
    const record = db.clients.find(c => c.id === id);
    const value = saved.snapshot?.submitted ? saved.snapshot?.clinical : saved.snapshot?.clinicalDraft;
    if (!record || !value || value.nationality !== 'Chilena' || !valid(value.document)) return;
    const rut = String(value.document).trim();
    // Existing valid identity takes precedence until explicitly corrected
    // by the administrator or the completed, signed form.
    if (valid(record.rut) && canonical(record.rut) !== canonical(rut)) return;
    const changed = canonical(start.rut) !== canonical(rut) || !valid(record.rut) || !record.nationality;
    if (changed) {
      const oldRut = record.rut, oldNationality = record.nationality;
      record.rut = rut;
      record.nationality = record.nationality || 'Chilena';
      pendingAuditAction = 'Identificación válida incorporada a la ficha administrativa';
      if (!persist()) {record.rut = oldRut; record.nationality = oldNationality;return;}
      pending.set(id,rut);
    }
    if (pending.has(id)) synchronize(id,pending.get(id),start.frame);
  });
})();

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

/* Private Supabase client access. The server policy is the authorization boundary.
   Never bulk-upload local records on connection; remote versions win by ID. */
(function () {
  let control, dialog, connecting = false;
  function status(text) {
    if (control) control.textContent = text;
  }
  function mountControl() {
    if (control && control.isConnected) return;
    const host = document.querySelector('.sidebar .user') || document.querySelector('.sidebar');
    if (!host) return;
    control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn';
    control.style.cssText = 'display:block;width:100%;margin-top:10px;font-size:12px';
    control.textContent = 'Conectar clientes';
    control.onclick = () => showConnectionDialog();
    host.appendChild(control);
  }
  async function pullPrivateClients() {
    if (!supabaseClient) throw Error('La conexión no está disponible.');
    const {data: userResult, error: userError} = await supabaseClient.auth.getUser();
    if (userError || !userResult?.user) throw Error('Inicia sesión en tu cuenta privada.');
    const {data, error} = await supabaseClient.from('clients').select('data').order('updated_at', {ascending:false});
    if (error) throw error;
    if (!Array.isArray(data) || !data.length) throw Error('No hay fichas accesibles para esta cuenta.');
    const records = data.map(row => row.data);
    if (records.some(c => !c || typeof c.id !== 'string' || typeof c.name !== 'string')) throw Error('Las fichas remotas no tienen el formato esperado.');
    const merged = new Map((db.clients || []).map(c => [String(c.id), c]));
    records.forEach(c => merged.set(String(c.id), c));
    const next = {...db, clients:[...merged.values()]};
    localStorage.setItem(STORAGE, JSON.stringify(next));
    db = next;
    supabaseReady = true;
    status('Clientes sincronizados');
    if (typeof render === 'function') render();
    mountControl();
    status('Clientes sincronizados');
    return records.length;
  }
  function showConnectionDialog() {
    if (dialog?.open) return;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.style.cssText = 'border:1px solid #e0e4d9;border-radius:14px;padding:24px;max-width:420px;width:calc(100% - 32px);color:#252922;background:white';
      dialog.innerHTML = '<h2 style="margin-top:0">Acceso privado a clientes</h2><p>Usa el correo y la contraseña de tu cuenta TattooLab.</p><form><label style="display:block;margin-top:12px">Correo electrónico<input name="email" type="email" autocomplete="username" required style="display:block;width:100%;margin-top:5px"></label><label style="display:block;margin-top:12px">Contraseña<input name="password" type="password" autocomplete="current-password" required style="display:block;width:100%;margin-top:5px"></label><p role="status" aria-live="polite"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark" type="submit">Conectar</button><button class="btn" type="button" data-close>Cerrar</button></div></form><div data-connected hidden><p role="status">La conexión privada está activa.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark" type="button" data-refresh>Actualizar clientes</button><button class="btn" type="button" data-signout>Desconectar</button><button class="btn" type="button" data-close>Cerrar</button></div></div>';
      document.body.appendChild(dialog);
      const form = dialog.querySelector('form');
      const message = form.querySelector('[role=status]');
      const submit = form.querySelector('button[type=submit]');
      form.onsubmit = async e => {
        e.preventDefault();
        if (connecting) return;
        if (!supabaseClient) {message.textContent='Conexión no disponible. Recarga la página e inténtalo de nuevo.';return;}
        connecting = true;
        submit.disabled = true;
        message.textContent = 'Conectando…';
        try {
          const {error} = await supabaseClient.auth.signInWithPassword({email:form.elements.email.value.trim(),password:form.elements.password.value});
          form.elements.password.value = '';
          if (error) throw error;
          await pullPrivateClients();
          dialog.close();
          toast('Clientes sincronizados con Supabase.');
        } catch {
          supabaseReady = false;
          message.textContent = 'No se pudo conectar. Comprueba tus credenciales y permisos.';
        } finally {
          connecting = false;
          submit.disabled = false;
          form.elements.password.value = '';
        }
      };
      dialog.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dialog.close());
      dialog.addEventListener('close', () => {form.elements.password.value = '';});
      dialog.querySelector('[data-refresh]').onclick = async () => {
        if (connecting) return;
        connecting = true;
        const feedback = dialog.querySelector('[data-connected] [role=status]');
        feedback.textContent = 'Actualizando…';
        try {const count=await pullPrivateClients();feedback.textContent=count+' fichas verificadas.';}
        catch {supabaseReady=false;status('Conectar clientes');feedback.textContent='No se pudo actualizar. Vuelve a iniciar sesión.';}
        finally {connecting=false;}
      };
      dialog.querySelector('[data-signout]').onclick = async () => {
        if (!supabaseClient || connecting) return;
        const {error} = await supabaseClient.auth.signOut();
        if(error){dialog.querySelector('[data-connected] [role=status]').textContent='No fue posible cerrar la sesión.';return;}
        supabaseReady=false;
        status('Conectar clientes');
        dialog.close();
      };
    }
    dialog.querySelector('form').hidden=!!supabaseReady;
    dialog.querySelector('[data-connected]').hidden=!supabaseReady;
    dialog.showModal();
  }
  // A valid Supabase recovery session permits the owner to choose a new password.
  let recoveryPending = new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery';
  let recoveryDialog;
  function showRecoveryDialog() {
    if (recoveryDialog?.open) return;
    supabaseReady = false;
    if (!recoveryDialog) {
      recoveryDialog=document.createElement('dialog');
      recoveryDialog.style.cssText='border:1px solid #e0e4d9;border-radius:14px;padding:24px;max-width:420px;width:calc(100% - 32px);color:#252922;background:white';
      recoveryDialog.innerHTML='<h2 style="margin-top:0">Restablecer contraseña de TattooLab</h2><p>Elige una nueva contraseña para tu cuenta privada de clientes.</p><form><label style="display:block;margin-top:12px">Nueva contraseña<input name="newPassword" type="password" minlength="12" required autocomplete="new-password" style="display:block;width:100%;margin-top:5px"></label><label style="display:block;margin-top:12px">Repetir contraseña<input name="repeatPassword" type="password" minlength="12" required autocomplete="new-password" style="display:block;width:100%;margin-top:5px"></label><p role="status" aria-live="polite"></p><button class="btn dark" type="submit">Guardar nueva contraseña</button> <button class="btn" type="button" data-cancel>Cancelar</button></form>';
      document.body.appendChild(recoveryDialog);
      const form=recoveryDialog.querySelector('form');
      const message=form.querySelector('[role=status]');
      const submit=form.querySelector('button[type=submit]');
      form.onsubmit=async e=>{
        e.preventDefault();
        if(form.elements.newPassword.value!==form.elements.repeatPassword.value){message.textContent='Las contraseñas no coinciden.';return;}
        submit.disabled=true;
        try {
          const {data,error:sessionError}=await supabaseClient.auth.getSession();
          if(sessionError||!data.session)throw Error('El enlace de recuperación expiró.');
          const {error}=await supabaseClient.auth.updateUser({password:form.elements.newPassword.value});
          if(error)throw error;
          form.reset();
          recoveryPending=false;
          await supabaseClient.auth.signOut();
          supabaseReady=false;
          recoveryDialog.close();
          status('Conectar clientes');
          toast('Contraseña actualizada. Inicia sesión con tu nueva clave.');
          window.alert('Contraseña actualizada correctamente. Ya puedes conectar tus clientes con la nueva contraseña.');
        } catch(error) {message.textContent='No se pudo cambiar la contraseña. Comprueba que el enlace siga vigente y que la clave cumpla los requisitos.';}
        finally {submit.disabled=false;}
      };
      const cancel=async()=>{recoveryPending=false;form.reset();await supabaseClient.auth.signOut();supabaseReady=false;recoveryDialog.close();};
      form.querySelector('[data-cancel]').onclick=cancel;
      recoveryDialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});
    }
    recoveryDialog.showModal();
  }
  // Called by the existing application boot after the bundled Supabase library loads.
  initSupabase = async function () {
    supabaseReady = false;
    mountControl();
    await loadSupabaseConfig();
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || typeof window.supabase?.createClient !== 'function') {
      status('Conexión no disponible');
      return;
    }
    if (!supabaseClient) {
      supabaseClient = window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
      supabaseClient.auth.onAuthStateChange((event) => {
        if (event==='PASSWORD_RECOVERY') {recoveryPending=true;setTimeout(showRecoveryDialog,0);}
        if (event==='SIGNED_OUT') {supabaseReady=false;status('Conectar clientes');}
      });
    }
    try {
      const {data, error} = await supabaseClient.auth.getSession();
      if (error || !data.session) return;
      if (recoveryPending) {showRecoveryDialog();return;}
      await pullPrivateClients();
    } catch {
      supabaseReady=false;
      status('Conectar clientes');
    }
  };
  // Disable the legacy anonymous migration and the automatic upload on startup.
  migrateLocalStorageToSupabase = async function () {};
  loadClientsFromSupabase = pullPrivateClients;
})();
