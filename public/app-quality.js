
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


/* Private calendar identification importer: the chosen ICS files are parsed
   in this browser; only confirmed missing RUT fields are written to clients. */
(function tattooCalendarRutImport() {
  const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const phone = v => {const p=String(v||'').replace(/\D/g,'');return /^569\d{8}$/.test(p)?p.slice(2):p;};
  const email = v => (String(v||'').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]||'').toLowerCase();
  function validRut(value) {
    const r=String(value||'').replace(/[.\s-]/g,'').toUpperCase();
    if(!/^\d{7,8}[\dK]$/.test(r))return '';
    let sum=0;for(let i=0;i<r.length-1;i++)sum+=Number(r[r.length-2-i])*(2+i%6);
    const n=11-sum%11;
    return r.at(-1)===(n===11?'0':n===10?'K':String(n))?r.slice(0,-1)+'-'+r.at(-1):'';
  }
  function decode(v) {
    return String(v||'').replace(/\\([nN,;\\])/g,(_,c)=>/[nN]/.test(c)?'\n':c)
      .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi,'\n').replace(/<[^>]*>/g,'')
      .replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\*\*/g,'');
  }
  function field(text,label) {
    const re=new RegExp('^\\s*(?:\\d+\\s*[.)-]\\s*)?(?:'+label+')\\s*:\\s*(.+)$','im');
    return re.exec(text)?.[1]?.trim()||'';
  }
  function parseEvents(text) {
    const unfolded=String(text).replace(/\r?\n[ \t]/g,'');
    if(!/BEGIN:VCALENDAR/i.test(unfolded))throw Error('Selecciona archivos .ics exportados de Google Calendar.');
    const events=[];
    for(const part of unfolded.split(/(?:^|\r?\n)BEGIN:VEVENT(?:\r?\n|$)/i).slice(1)){
      const block=part.split(/\r?\nEND:VEVENT/i)[0];
      if(/^STATUS:CANCELLED\s*$/im.test(block))continue;
      const desc=decode(/^DESCRIPTION(?:;[^:\r\n]*)?:(.*)$/im.exec(block)?.[1]||'');
      const title=decode(/^SUMMARY(?:;[^:\r\n]*)?:(.*)$/im.exec(block)?.[1]||'');
      if(!/\b(tattoo|tatuaje|tatuar|tattoos|tatuado|tatuadora?|tatuador)\b/i.test(desc+' '+title))continue;
      const name=field(desc,'Nombre(?:\\s+completo|\\s+y\\s+apellido[s]?)?');
      const rawRut=field(desc,'R\\.?U\\.?T\\.?|RUN');
      if(!name||!rawRut)continue;
      const rut=validRut(rawRut);
      const p=phone(field(desc,'Celular|Tel[eé]fono(?:\\s+personal)?|M[oó]vil|WhatsApp'));
      const e=email(field(desc,'Correo(?:\\s+electr[oó]nico)?|E-?mail'));
      events.push({name:norm(name),rut,phone:p,email:e});
    }
    return events;
  }
  function matches(c,event) {
    if(norm(c.name)!==event.name)return false;
    const p=phone(c.phone),e=email(c.email);
    const samePhone=!!p&&!!event.phone&&p===event.phone;
    const sameEmail=!!e&&!!event.email&&e===event.email;
    return (samePhone||sameEmail)&&(!p||!event.phone||samePhone)&&(!e||!event.email||sameEmail);
  }
  function plan(events,rows) {
    const stats={events:events.length,invalid:0,unmatched:0,already:0,conflict:0};
    const chosen=new Map(),ambiguous=new Set(),rutOwners=new Map();
    for(const row of rows){
      const r=validRut(row.data?.rut);if(!r)continue;
      if(!rutOwners.has(r))rutOwners.set(r,new Set());rutOwners.get(r).add(row.id);
    }
    for(const event of events){
      if(!event.rut){stats.invalid++;continue;}
      const hits=rows.filter(row=>row.data&&matches(row.data,event));
      if(hits.length!==1){stats.unmatched++;continue;}
      const row=hits[0],existing=String(row.data.rut||'').trim();
      if(existing){if(validRut(existing)===event.rut)stats.already++;else stats.conflict++;continue;}
      const previous=chosen.get(row.id);
      if(previous&&previous.rut!==event.rut)ambiguous.add(row.id);
      else if(!previous)chosen.set(row.id,{id:row.id,rut:event.rut,event});
      if(!rutOwners.has(event.rut))rutOwners.set(event.rut,new Set());
      rutOwners.get(event.rut).add(row.id);
    }
    for(const [id,p] of chosen)if(ambiguous.has(id)||rutOwners.get(p.rut)?.size!==1){chosen.delete(id);stats.conflict++;}
    return {stats,items:[...chosen.values()]};
  }
  // A Chilean RUT can belong to a foreign national. Show any already
  // stored document without inventing or changing the client's nationality.
  const previousToggle=toggleAdminRut;
  function revealStoredRut(){
    const field=document.getElementById('admin-rut-field'),input=document.getElementById('rut');
    if(field&&input&&input.value.trim())field.hidden=false;
  }
  toggleAdminRut=function(){previousToggle.apply(this,arguments);revealStoredRut();};
  let dialog,button,preview=[],busy=false;
  const admin=()=>document.getElementById('hub-role')?.value==='Administrador';
  function mount(){
    const host=document.querySelector('.sidebar .user')||document.querySelector('.sidebar');
    if(!host||!admin()) {if(button)button.hidden=true;return;}
    revealStoredRut();
    if(!button||!button.isConnected){button=document.createElement('button');button.type='button';button.className='btn';
      button.style.cssText='display:block;width:100%;margin-top:10px;font-size:12px';button.textContent='Importar RUT del calendario';
      button.onclick=open;host.appendChild(button);}
    button.hidden=false;
  }
  async function authorized(){
    if(!admin()||!supabaseReady||!supabaseClient)throw Error('Conecta primero tu cuenta privada de TattooLab.');
    const {data,error}=await supabaseClient.auth.getUser();
    if(error||!data?.user)throw Error('Inicia sesión en tu cuenta privada.');
  }
  async function clients(){
    const result=[];
    for(let offset=0;;offset+=500){
      const {data,error}=await supabaseClient.from('clients').select('id,data,updated_at').order('id').range(offset,offset+499);
      if(error)throw Error('No se pudieron comprobar las fichas remotas.');
      if(!data?.length)break;
      result.push(...data);if(data.length<500)break;
    }
    return result;
  }
  function open(){
    if(!admin()||busy)return;
    if(!dialog){
      dialog=document.createElement('dialog');
      dialog.style.cssText='border:1px solid #e0e4d9;border-radius:14px;padding:24px;max-width:480px;width:calc(100% - 32px);color:#252922;background:white';
      dialog.innerHTML='<h2 style="margin-top:0">Importar RUT del calendario</h2><p>Extrae los archivos .ics de la exportación de Google Calendar y selecciónalos. Se analizarán aquí, sin subir el calendario completo.</p><label>Archivos de calendario <input type="file" accept=".ics,text/calendar" multiple style="display:block;margin:8px 0"></label><p role="status" aria-live="polite" style="white-space:pre-line"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" data-scan>Revisar coincidencias</button><button type="button" class="btn dark" data-apply disabled>Completar RUT vacíos</button><button type="button" class="btn" data-close>Cerrar</button></div>';
      document.body.appendChild(dialog);
      const input=dialog.querySelector('input'),status=dialog.querySelector('[role=status]'),scan=dialog.querySelector('[data-scan]'),apply=dialog.querySelector('[data-apply]'),close=dialog.querySelector('[data-close]');
      const reset=()=>{preview=[];apply.disabled=true;status.textContent='';};
      input.onchange=reset;
      scan.onclick=async()=>{
        if(busy)return;reset();busy=true;scan.disabled=true;input.disabled=true;close.disabled=true;
        try{
          await authorized();const files=[...input.files];
          if(!files.length)throw Error('Selecciona al menos un archivo .ics.');
          if(files.reduce((n,f)=>n+f.size,0)>100*1024*1024)throw Error('Selecciona un máximo de 100 MB por revisión.');
          let events=[];
          for(const file of files)events.push(...parseEvents(await file.text()));
          const p=plan(events,await clients());preview=p.items;
          status.textContent='RUT disponibles para completar: '+preview.length+'\nCitas con identificación: '+p.stats.events+'\nYa registrados: '+p.stats.already+'\nSin coincidencia única: '+p.stats.unmatched+'\nRUT inválidos: '+p.stats.invalid+'\nConflictos omitidos: '+p.stats.conflict+'\nNo se han cambiado datos.';
          apply.disabled=!preview.length;
        }catch(error){status.textContent=error.message||'No se pudo revisar el calendario.';}
        finally{busy=false;scan.disabled=false;input.disabled=false;close.disabled=false;}
      };
      apply.onclick=async()=>{
        if(busy||!preview.length)return;busy=true;apply.disabled=true;scan.disabled=true;input.disabled=true;close.disabled=true;
        let done=0,skip=0,failed=0,total=preview.length;
        try{
          await authorized();const fresh=await clients();const byId=new Map(fresh.map(row=>[row.id,row]));
          const owners=new Map();
          for(const row of fresh){const r=validRut(row.data?.rut);if(r)owners.set(r,row.id);}
          for(const item of preview){
            const row=byId.get(item.id);
            if(!row?.data||String(row.data.rut||'').trim()||!matches(row.data,item.event)||owners.has(item.rut)){skip++;continue;}
            try{
              const updated={...row.data,rut:item.rut};
              const {data,error}=await supabaseClient.from('clients').update({data:updated,updated_at:new Date().toISOString()}).eq('id',item.id).eq('updated_at',row.updated_at).select('id').maybeSingle();
              if(error||!data){failed++;continue;}
              done++;owners.set(item.rut,item.id);
              const local=db.clients.find(c=>c.id===item.id);if(local&&!String(local.rut||'').trim())local.rut=item.rut;
            }catch{failed++;}
            status.textContent='Guardando '+(done+skip+failed)+' de '+total+'…';
          }
          try{localStorage.setItem(STORAGE,JSON.stringify(db));}catch{}
          if(typeof render==='function')render();
          status.textContent='RUT incorporados y confirmados en Supabase: '+done+'\nOmitidos por cambios o conflictos: '+skip+'\nNo guardados: '+failed+'\nNo se crearon clientes ni se cambiaron otros campos.';
        }catch(error){status.textContent='Guardados: '+done+'. '+(error.message||'No se pudo completar.');}
        finally{preview=[];busy=false;input.value='';input.disabled=false;scan.disabled=false;close.disabled=false;apply.disabled=true;}
      };
      close.onclick=()=>{if(!busy)dialog.close();};
      dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
      dialog.addEventListener('close',()=>{preview=[];input.value='';reset();});
    }
    dialog.showModal();
  }
  new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});
  window.addEventListener('change',mount);mount();
})();
