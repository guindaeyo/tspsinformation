(function () {
'use strict';
const $ = id => document.getElementById(id);
const cfg = window.TSPS_CONFIG || {};
const S = {db:null,role:null,view:'overview',authMode:'employee',activate:false,year:2027,employees:[],leaves:[],rules:[],access:{},employee:null,filters:{search:'',dept:'',status:'',person:'',type:''},page:1,loadId:0,generation:0,toastTimer:0,photo:'',photoPending:false};
const types = {sick:'ลาป่วย',vacation:'ลาพักร้อน',personal:'ลากิจ',other:'ลาอื่น ๆ'};
const statusName = {active:'ใช้งาน',inactive:'พ้นสภาพ / ไม่ใช้งาน'};
const accessName = {'not-issued':'ยังไม่ออกรหัส','invited':'รอเปิดใช้งาน','active':'ตั้งรหัสแล้ว'};
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = v => String(v??'').trim().toLocaleLowerCase('th').replace(/\s+/g,' ');
const fullName = e => [e?.first_name,e?.last_name].filter(Boolean).join(' ');
const num = v => Number(v||0).toLocaleString('th-TH',{maximumFractionDigits:2});
const fmt = d => {if(!d)return '—';const v=new Date(d+'T00:00:00');return isNaN(v)?'—':new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'numeric'}).format(v);};
const age = d => {if(!d)return '—';let t=new Date(),b=new Date(d+'T00:00:00'),n=t.getFullYear()-b.getFullYear();if(t.getMonth()<b.getMonth()||(t.getMonth()===b.getMonth()&&t.getDate()<b.getDate()))n--;return n<0?'—':n+' ปี';};
const byName = (a,b)=>fullName(a).localeCompare(fullName(b),'th') || a.employee_code.localeCompare(b.employee_code,'th',{numeric:true});
const byCode = (a,b)=>String(a.employee_code??'').localeCompare(String(b.employee_code??''),'th',{numeric:true,sensitivity:'base'}) || byName(a,b);
const employeeById = id=>S.employees.find(e=>e.id===id);
const rule = ()=>S.rules.find(r=>Number(r.leave_year)===S.year)||{leave_year:S.year,sick_limit:30,vacation_limit:7,personal_limit:null};
const currentLeaves = ()=>S.leaves.filter(l=>Number(l.leave_year)===S.year);
const sumDays = (list,t)=>list.filter(l=>l.leave_type===t).reduce((n,l)=>n+Number(l.days),0);
const avatar = (e,large=false)=> /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(e?.photo_data||'') ? `<img class="avatar ${large?'large':''}" alt="รูปพนักงาน" src="${esc(e.photo_data)}">` : `<span class="avatar ${large?'large':''}">${esc((e?.first_name||'?').slice(0,1).toUpperCase())}</span>`;
const badge = (s,color='')=>`<span class="tag ${color}">${esc(s)}</span>`;
const empBadge = e=>badge(statusName[e.status]||e.status,e.status==='active'?'green':'');
const accessBadge = id=>{const a=S.access[id]||'not-issued';return badge(accessName[a],a==='active'?'green':a==='invited'?'amber':'');};
const action = (name,label,id='',cls='outline small')=>`<button type="button" class="btn ${cls}" data-action="${name}"${id?` data-id="${esc(id)}"`:''}>${esc(label)}</button>`;
const field = (label,name,value='',type='text',extra='',wide=false)=>`<label class="field ${wide?'field-wide':''}"><span>${esc(label)}</span><input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
const textArea = (label,name,value='',extra='')=>`<label class="field field-wide"><span>${esc(label)}</span><textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`;
const opts = (items,value)=>items.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(l)}</option>`).join('');
const selectField = (label,name,items,value,extra='',wide=false)=>`<label class="field ${wide?'field-wide':''}"><span>${esc(label)}</span><select name="${name}" ${extra}>${opts(items,value)}</select></label>`;
const empty = (h,p)=>`<div class="empty"><strong>${esc(h)}</strong>${esc(p)}</div>`;
const card = (label,value,sub)=>`<div class="stat"><div class="stat-label">${esc(label)}</div><strong>${esc(value)}</strong><small>${esc(sub)}</small></div>`;
const nameInput = ()=>field('ชื่อจริง หรือชื่อ–นามสกุล','name','','text','required maxlength="310" autocomplete="username" placeholder="กรอกชื่อของคุณ"');
const passInput = (label='รหัสผ่าน',name='password',autocomplete='current-password')=>field(label,name,'','password',`required minlength="6" maxlength="72" autocomplete="${autocomplete}" placeholder="อย่างน้อย 6 ตัวอักษร"`);
function message(target,msg=''){const el=$(target);el.textContent=msg;el.hidden=!msg;}
function toast(msg){clearTimeout(S.toastTimer);$('toast').textContent=msg;$('toast').hidden=false;S.toastTimer=setTimeout(()=>$('toast').hidden=true,4200);}
function setBusy(form,busy){for(const el of form.querySelectorAll('button[type=submit]')){el.disabled=busy;if(busy){el.dataset.label=el.textContent;el.textContent='กำลังดำเนินการ…';}else if(el.dataset.label)el.textContent=el.dataset.label;}}
function errText(e){console.error(e); if(e?.code==='23505')return 'รหัสพนักงานซ้ำ กรุณาใช้รหัสอื่น';if(e?.code==='23503')return 'ไม่สามารถลบได้ เนื่องจากยังมีข้อมูลวันลาผูกกับพนักงานคนนี้';if(e?.code==='42501'||e?.code==='PGRST116')return 'ไม่มีสิทธิ์ดำเนินการ หรือไม่พบข้อมูล กรุณาเข้าสู่ระบบใหม่';return 'ดำเนินการไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อและลองอีกครั้ง';}
function ready(){return !!S.db;}
function requireDb(){if(!ready())throw Error('ฐานข้อมูลยังไม่ได้ตั้งค่า');}
async function allRows(q){const results=[];for(let page=0;;page++){const {data,error}=await q.range(page*200,page*200+199);if(error)throw error;results.push(...(data||[]));if((data||[]).length<200)return results;}}
function authRender(){
  for(const b of document.querySelectorAll('[data-action=auth-mode]'))b.classList.toggle('active',b.dataset.mode===S.authMode);
  let html='';
  if(S.authMode==='admin')html=`<form id="login-form" class="auth-form"><h2>เข้าสู่ระบบแอดมิน</h2><p>สำหรับเจ้าหน้าที่ที่ได้รับสิทธิ์จัดการข้อมูลเท่านั้น</p>${field('อีเมล','email','','email','required autocomplete="username" placeholder="อีเมลแอดมิน"')}${passInput('รหัสผ่านแอดมิน')}<button type="submit" class="btn full">เข้าสู่ระบบ</button></form>`;
  else if(S.activate)html=`<form id="activation-form" class="auth-form"><h2>เปิดใช้งานครั้งแรก</h2><p>ใช้รหัสยืนยันที่ได้รับจากแอดมินเพื่อตั้งรหัสผ่านของคุณ</p>${nameInput()}${field('รหัสยืนยันครั้งแรก','activation_code','','text','required maxlength="12" minlength="12" autocomplete="off" autocapitalize="characters" placeholder="รหัส 12 ตัวจากแอดมิน"')}${passInput('ตั้งรหัสผ่านใหม่','password','new-password')}${passInput('ยืนยันรหัสผ่าน','confirm_password','new-password')}<button type="submit" class="btn full">ตั้งรหัสผ่านและเข้าสู่ระบบ</button><div class="auth-switch"><button type="button" class="text-btn" data-action="activate-toggle">กลับไปเข้าสู่ระบบ</button></div></form>`;
  else html=`<form id="login-form" class="auth-form"><h2>เข้าสู่ระบบพนักงาน</h2><p>กรอกชื่อและรหัสผ่านเพื่อดูข้อมูลของคุณ</p>${nameInput()}${passInput()}<button type="submit" class="btn full">เข้าสู่ระบบ</button><div class="auth-switch">เข้าใช้งานครั้งแรก? <button type="button" class="text-btn" data-action="activate-toggle">ตั้งรหัสผ่าน</button></div><div class="auth-switch">ลืมรหัสผ่าน? ติดต่อแอดมินเพื่อออกรหัสยืนยันใหม่</div></form>`;
  $('auth-content').innerHTML=html;message('auth-error');$('config-warning').hidden=ready();
}
function showAuth(){S.generation++;S.loadId++;S.role=null;S.employee=null;S.employees=[];S.leaves=[];S.rules=[];S.access={};S.photo='';S.activate=false;S.view='overview';S.year=2027;S.page=1;S.filters={search:'',dept:'',status:'',person:'',type:''};$('app-view').hidden=true;$('auth-view').hidden=false;$('top-actions').hidden=true;$('screen').replaceChildren();$('account-label').textContent='';closeModal();authRender();window.scrollTo(0,0);}
function setApp(){
  $('auth-view').hidden=true;$('app-view').hidden=false;$('top-actions').hidden=false;
  $('account-label').textContent=S.role==='admin'?'แอดมิน':fullName(S.employee);
  $('portal-label').textContent=S.role==='admin'?'HR MANAGEMENT':'EMPLOYEE PORTAL';
  $('dashboard-title').textContent=S.role==='admin'?'จัดการข้อมูลพนักงาน':`สวัสดี ${S.employee.first_name}`;
  $('dashboard-subtitle').textContent=S.role==='admin'?cfg.company:S.employee.department;
  $('year-select').innerHTML=opts(Array.from({length:31},(_,i)=>[2027+i,2570+i]),S.year);
  S.view=S.role==='admin'?'overview':'profile';message('app-message');renderTabs();render();window.scrollTo(0,0);
}
function renderTabs(){const tabs=S.role==='admin'?[['overview','ภาพรวม'],['employees','ทะเบียนพนักงาน'],['leaves','บันทึกวันลา'],['settings','ตั้งค่าวันลา']]:[['profile','ข้อมูลของฉัน'],['my-leaves','วันลาของฉัน']];$('app-tabs').innerHTML=tabs.map(([v,l])=>`<button type="button" data-action="tab" data-view="${v}" class="${S.view===v?'active':''}" ${S.view===v?'aria-current="page"':''}>${l}</button>`).join('');}
async function adminAllowed(user){if(!user)return false;const {data,error}=await S.db.from('hr_admins').select('user_id').eq('user_id',user.id).maybeSingle();if(error)throw error;return !!data;}
async function loadAdmin(){
  const id=++S.loadId;const year=S.year;
  $('screen').innerHTML='<div class="loading">กำลังโหลดข้อมูล…</div>';message('app-message');
  try {
    const [employees,leaves,rules,access]=await Promise.all([
      allRows(S.db.from('hr_employees').select('*').order('id')),
      allRows(S.db.from('hr_leaves').select('*').eq('leave_year',year).order('start_date',{ascending:false}).order('id')),
      allRows(S.db.from('hr_leave_rules').select('*').order('leave_year')),
      allRows(S.db.rpc('hr_admin_access_status').order('employee_id'))
    ]);
    if(id!==S.loadId||S.role!=='admin')return;
    
    S.employees=employees.sort(byName);S.leaves=leaves;S.rules=rules;S.access=Object.fromEntries((access||[]).map(x=>[x.employee_id,x.access_status]));render();
  } catch(e){if(id!==S.loadId)return;message('app-message',errText(e));$('screen').innerHTML=empty('โหลดข้อมูลไม่สำเร็จ','ตรวจสอบฐานข้อมูลหรือเข้าสู่ระบบใหม่')+action('refresh','ลองอีกครั้ง');}
}
function profile(e,admin=false){
  const details=[['รหัสพนักงาน',e.employee_code],['ชื่อ–นามสกุล',fullName(e)],['ชื่อเล่น',e.nickname],['วันเกิด',fmt(e.birth_date)],['อายุ',age(e.birth_date)],['แผนก',e.department],['ตำแหน่ง',e.position],['วันที่เริ่มงาน',fmt(e.start_date)],['เบอร์โทรศัพท์',e.phone],['อีเมล',e.email],['สถานะ',statusName[e.status]],['หมายเหตุ',e.notes]];
  return `<div class="detail-top">${avatar(e,true)}<div><h2>${esc(fullName(e))}</h2><p>${esc(e.department)}${e.position?' · '+esc(e.position):''}</p>${empBadge(e)} ${admin?accessBadge(e.id):''}</div></div><div class="details">${details.map(([label,val])=>`<div class="detail"><span>${esc(label)}</span><strong>${esc(val||'—')}</strong></div>`).join('')}</div>`;
}
function balance(e){
  const r=rule(),list=currentLeaves().filter(l=>l.employee_id===e.id);
  return `<div class="balance-grid">${[['sick',r.sick_limit],['vacation',r.vacation_limit],['personal',r.personal_limit]].map(([t,limit])=>{const used=sumDays(list,t),max=limit===null||limit===undefined?null:Number(limit),rem=max===null?null:max-used,percentage=max===null?0:max===0?(used?100:0):Math.min(100,100*used/max);return `<div class="balance ${rem!==null&&rem<0?'warn':''}"><h3>${types[t]}</h3><strong>${rem===null?num(used):num(rem<0?0:rem)} <small>วัน</small></strong><small>${max===null?'ใช้ไป · ยังไม่กำหนดสิทธิ์':'คงเหลือจาก '+num(max)+' วัน'}</small>${max===null?'':`<div class="progress ${rem<0?'over':''}"><i style="width:${percentage}%"></i></div><small>ใช้ไป ${num(used)} วัน${rem<0?' · เกินสิทธิ์ '+num(-rem)+' วัน':''}</small>`}</div>`;}).join('')}</div>`;
}
function typeLabel(l){return l.leave_type==='other'?(l.other_type||types.other):(types[l.leave_type]||l.leave_type);}
function leaveTable(rows,admin=false){
 if(!rows.length)return empty('ยังไม่มีประวัติวันลา','ไม่มีรายการในปีหรือเงื่อนไขที่เลือก');
 return `<div class="table-wrap"><table class="data-table mobile-cards"><thead><tr>${admin?'<th>พนักงาน</th>':''}<th>ประเภท</th><th>วันที่ลา</th><th>จำนวน</th><th>รายละเอียด</th>${admin?'<th>จัดการ</th>':''}</tr></thead><tbody>${rows.map(l=>{const e=employeeById(l.employee_id)||S.employee||{};return `<tr>${admin?`<td data-label="พนักงาน"><div class="person-cell">${avatar(e)}<span><strong>${esc(fullName(e))}</strong><small>${esc(e.department||'')}</small></span></div></td>`:''}<td data-label="ประเภท">${badge(typeLabel(l),l.leave_type==='sick'?'amber':l.leave_type==='vacation'?'blue':'')}</td><td data-label="วันที่ลา">${esc(fmt(l.start_date))}${l.end_date!==l.start_date?' – '+esc(fmt(l.end_date)):''}</td><td data-label="จำนวน"><strong>${num(l.days)} วัน</strong></td><td data-label="รายละเอียด"><div class="record-note">${esc(l.reason||'—')}</div></td>${admin?`<td data-label="จัดการ"><div class="actions">${action('edit-leave','แก้ไข',l.id)}${action('delete-leave','ลบ',l.id,'danger small')}</div></td>`:''}</tr>`;}).join('')}</tbody></table></div>`;
}
function employeeTable(rows){
 if(!rows.length)return empty('ไม่พบข้อมูลพนักงาน','เพิ่มพนักงานใหม่ หรือเปลี่ยนคำค้นหา');
 return `<div class="table-wrap"><table class="data-table mobile-cards"><thead><tr><th>พนักงาน</th><th>แผนก / ตำแหน่ง</th><th>วันเกิด</th><th>สถานะ</th><th>การเข้าใช้งาน</th><th>จัดการ</th></tr></thead><tbody>${rows.map(e=>`<tr><td data-label="พนักงาน"><div class="person-cell">${avatar(e)}<span><strong>${esc(fullName(e))}</strong><small>${esc(e.employee_code)}${e.nickname?' · '+esc(e.nickname):''}</small></span></div></td><td data-label="แผนก / ตำแหน่ง">${esc(e.department)}<div class="muted">${esc(e.position||'—')}</div></td><td data-label="วันเกิด">${esc(fmt(e.birth_date))}</td><td data-label="สถานะ">${empBadge(e)}</td><td data-label="การเข้าใช้งาน">${accessBadge(e.id)}</td><td data-label="จัดการ"><div class="actions">${action('detail','ดูข้อมูล',e.id)}${action('edit-employee','แก้ไข',e.id)}${action('issue-code','ออกรหัส',e.id)}</div></td></tr>`).join('')}</tbody></table></div>`;
}
function pageRows(rows,table){const count=Math.ceil(rows.length/15)||1;S.page=Math.max(1,Math.min(count,S.page));return table(rows.slice((S.page-1)*15,S.page*15))+`<div class="pagination"><span>${num(rows.length)} รายการ · หน้า ${S.page}/${count}</span><button type="button" class="btn outline small" data-action="page" data-delta="-1" ${S.page===1?'disabled':''}>ก่อนหน้า</button><button type="button" class="btn outline small" data-action="page" data-delta="1" ${S.page===count?'disabled':''}>ถัดไป</button></div>`;}
function render(){
 if(!S.role)return;
 const screen=$('screen');const list=currentLeaves();const r=rule();
 if(S.role==='employee'){
  if(S.view==='profile')screen.innerHTML=`<section class="panel"><div class="panel-head"><h2>ข้อมูลส่วนตัวของฉัน</h2>${action('edit-my-profile','แก้ไขข้อมูลส่วนตัว','','')}</div>${profile(S.employee)}</section><section class="panel"><div class="panel-head"><div><h2>สิทธิ์วันลา ปี ${S.year+543}</h2><p>ข้อมูลตามที่แอดมินบันทึก</p></div>${action('my-leaves','ดูประวัติวันลา')}</div>${balance(S.employee)}</section>`;
  else screen.innerHTML=`<section class="panel"><div class="panel-head"><div><h2>สิทธิ์วันลา ปี ${S.year+543}</h2><p>${esc(fullName(S.employee))}</p></div></div>${balance(S.employee)}</section><section class="panel"><div class="panel-head"><h2>ประวัติวันลา</h2></div>${leaveTable(list)}</section>`;return;
 }
 if(S.view==='overview'){
  const active=S.employees.filter(e=>e.status==='active').length;
  screen.innerHTML=`<div class="stats">${card('พนักงานทั้งหมด',num(S.employees.length),num(active)+' คนกำลังทำงาน')}${card('แผนกทั้งหมด',num(new Set(S.employees.map(e=>e.department)).size),'แผนกในทะเบียน')}${card('วันลาที่บันทึก',num(list.reduce((a,b)=>a+Number(b.days),0)),'วัน · ปี '+(S.year+543))}${card('รายการวันลา',num(list.length),'รายการในปี '+(S.year+543))}</div><section class="panel"><div class="panel-head"><div><h2>สรุปวันลาประจำปี ${S.year+543}</h2><p>จำนวนวันที่บันทึกของพนักงานทุกคน</p></div>${action('new-leave','+ บันทึกวันลา','','')}</div><div class="stats" style="margin-bottom:0">${Object.entries(types).map(([t,l])=>card(l,num(sumDays(list,t)),t==='other'?'วัน':t==='personal'&&r.personal_limit==null?'วัน · ยังไม่กำหนดสิทธิ์':'วัน')).join('')}</div></section><section class="panel"><div class="panel-head"><div><h2>ทะเบียนพนักงาน</h2><p>รายการเรียงตามชื่อ</p></div>${action('new-employee','+ เพิ่มพนักงาน','','')}</div>${employeeTable(S.employees.slice(0,5))}${S.employees.length>5?action('all-employees','ดูพนักงานทั้งหมด'):''}</section><section class="panel"><div class="panel-head"><h2>วันลาล่าสุด</h2>${action('all-leaves','ดูทั้งหมด')}</div>${leaveTable(list.slice(0,5),true)}</section>`;
 }else if(S.view==='employees'){
  const depts=[...new Set(S.employees.map(e=>e.department))].sort((a,b)=>a.localeCompare(b,'th'));
  screen.innerHTML=`<section class="panel"><div class="panel-head"><div><h2>ทะเบียนพนักงาน</h2><p>เพิ่ม แก้ไข และจัดการสิทธิ์เข้าใช้งาน</p></div>${action('new-employee','+ เพิ่มพนักงาน','','')}</div><div class="filters"><input id="filter-search" aria-label="ค้นหาพนักงาน" placeholder="ค้นหาชื่อ รหัส หรือแผนก..." value="${esc(S.filters.search)}"><select id="filter-dept" aria-label="แผนก">${opts([['','ทุกแผนก'],...depts.map(d=>[d,d])],S.filters.dept)}</select><select id="filter-status" aria-label="สถานะ">${opts([['','ทุกสถานะ'],...Object.entries(statusName)],S.filters.status)}</select></div><div id="filter-results"></div></section>`;renderFilter();
 }else if(S.view==='leaves'){
  screen.innerHTML=`<section class="panel"><div class="panel-head"><div><h2>บันทึกวันลา ปี ${S.year+543}</h2><p>เพิ่ม แก้ไข ลบ และตรวจสอบยอดวันลา</p></div>${action('new-leave','+ บันทึกวันลา','','')}</div><div class="filters"><select id="filter-person" aria-label="พนักงาน">${opts([['','พนักงานทั้งหมด'],...S.employees.map(e=>[e.id,fullName(e)+' · '+e.employee_code])],S.filters.person)}</select><select id="filter-type" aria-label="ประเภทการลา">${opts([['','ทุกประเภท'],...Object.entries(types)],S.filters.type)}</select></div><div id="filter-results"></div></section>`;renderFilter();
 }else if(S.view==='settings'){
  screen.innerHTML=`<section class="panel"><div class="panel-head"><div><h2>ตั้งค่าสิทธิ์วันลา ปี ${S.year+543}</h2><p>สิทธิ์ต่อพนักงานหนึ่งคนต่อปี</p></div></div><form id="rules-form"><div class="form-grid">${field('ลาป่วย (วัน/ปี)','sick_limit',r.sick_limit,'number','required min="0" max="9999" step="0.5"')}${field('ลาพักร้อน (วัน/ปี)','vacation_limit',r.vacation_limit,'number','required min="0" max="9999" step="0.5"')}${field('ลากิจ (วัน/ปี)','personal_limit',r.personal_limit??'','number','min="0" max="9999" step="0.5" placeholder="ไม่กำหนดจำนวนวัน"')}</div><p class="muted">เว้นช่องลากิจว่างหากยังไม่กำหนดสิทธิ์ ระบบจะแสดงจำนวนวันที่ใช้ไปโดยไม่คำนวณยอดคงเหลือ การลาอื่น ๆ บันทึกได้ตามจริง</p><button class="btn" type="submit">บันทึกการตั้งค่า</button></form></section>`;
 }
}
function renderFilter(){if(!$('filter-results'))return;const f=S.filters;if(S.view==='employees'){const q=norm(f.search);const rows=S.employees.filter(e=>(!q||norm([fullName(e),e.employee_code,e.department,e.nickname,e.position].join(' ')).includes(q))&&(!f.dept||e.department===f.dept)&&(!f.status||e.status===f.status)).sort(byCode);$('filter-results').innerHTML=pageRows(rows,employeeTable);}else{const rows=currentLeaves().filter(l=>(!f.person||l.employee_id===f.person)&&(!f.type||l.leave_type===f.type));$('filter-results').innerHTML=(f.person&&employeeById(f.person)?balance(employeeById(f.person)):'')+pageRows(rows,x=>leaveTable(x,true));}}
function openModal(title,html){$('modal-title').textContent=title;$('modal-body').innerHTML=html;if(!$('modal').open)$('modal').showModal();$('modal').scrollTop=0;}
function closeModal(){if($('modal').open)$('modal').close();$('modal-body').replaceChildren();}
function modalFoot(label='บันทึกข้อมูล',extra=''){return `<div id="modal-error" class="notice danger" hidden role="alert"></div><div class="modal-footer">${extra}<button type="button" class="btn outline" data-action="close-modal">ยกเลิก</button><button type="submit" class="btn">${esc(label)}</button></div>`;}
function myProfileForm(){
  if(S.role!=='employee'||S.view!=='profile'||!S.employee)return;
  const x=S.employee;
  openModal('แก้ไขข้อมูลส่วนตัว',`<form id="my-profile-form"><p class="muted">แก้ไขได้เฉพาะข้อมูลส่วนตัว หากเปลี่ยนชื่อ ให้ใช้ชื่อใหม่ในการเข้าสู่ระบบครั้งต่อไป</p><div class="form-grid">${field('ชื่อจริง *','first_name',x.first_name,'text','required maxlength="150"')}${field('นามสกุล *','last_name',x.last_name,'text','required maxlength="150"')}${field('ชื่อเล่น','nickname',x.nickname,'text','maxlength="100"')}${field('วันเกิด','birth_date',x.birth_date,'date')}${field('เบอร์โทรศัพท์','phone',x.phone,'tel','maxlength="50"')}${field('อีเมล','email',x.email,'email','maxlength="150"')}<div class="field-wide">${passInput('ยืนยันรหัสผ่านปัจจุบัน *')}</div></div><div class="notice">รูปโปรไฟล์ รหัสพนักงาน แผนก ตำแหน่ง วันที่เริ่มงาน สถานะ หมายเหตุ และข้อมูลวันลา แก้ไขได้เฉพาะแอดมิน</div>${modalFoot('บันทึกข้อมูลส่วนตัว')}</form>`);
}
function employeeForm(e=null){
  const x=e||{};S.photo=x.photo_data||'';S.photoPending=false;
  openModal(e?'แก้ไขข้อมูลพนักงาน':'เพิ่มพนักงานใหม่',`<form id="employee-form" data-id="${esc(x.id||'')}"><div class="photo-editor"><div id="photo-preview">${avatar(x,true)}</div><label class="field"><span>รูปพนักงาน</span><input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp"><small>JPG, PNG, WEBP · ระบบย่อรูปให้อัตโนมัติ</small><button type="button" class="text-btn" data-action="remove-photo">ลบรูป</button></label></div><div class="form-grid">${field('รหัสพนักงาน *','employee_code',x.employee_code,'text','required maxlength="50"')}${field('ชื่อเล่น','nickname',x.nickname,'text','maxlength="100"')}${field('ชื่อจริง *','first_name',x.first_name,'text','required maxlength="150"')}${field('นามสกุล *','last_name',x.last_name,'text','required maxlength="150"')}${field('วันเกิด','birth_date',x.birth_date,'date')}${field('วันที่เริ่มงาน','start_date',x.start_date,'date')}${field('แผนก *','department',x.department,'text','required maxlength="150" list="departments"')}${field('ตำแหน่ง','position',x.position,'text','maxlength="150"')}${field('เบอร์โทรศัพท์','phone',x.phone,'tel','maxlength="50"')}${field('อีเมล','email',x.email,'email','maxlength="150"')}${selectField('สถานะ','status',Object.entries(statusName),x.status||'active','',true)}${textArea('หมายเหตุ','notes',x.notes,'maxlength="4000"')}</div><datalist id="departments">${[...new Set(S.employees.map(e=>e.department))].map(d=>`<option value="${esc(d)}"></option>`).join('')}</datalist>${modalFoot(e?'บันทึกการแก้ไข':'เพิ่มพนักงาน',e?action('delete-employee','ลบพนักงาน',e.id,'danger'):'')}</form>`);
}
function detail(e){openModal('ข้อมูลพนักงาน',`${profile(e,true)}<h3>สิทธิ์วันลา ปี ${S.year+543}</h3>${balance(e)}<h3>ประวัติวันลา</h3>${leaveTable(currentLeaves().filter(l=>l.employee_id===e.id))}<div class="modal-footer">${action('new-leave','+ บันทึกวันลา',e.id)}${action('edit-employee','แก้ไขข้อมูล',e.id,'')}${action('issue-code','ออกรหัสยืนยัน',e.id)}</div>`);}
function leaveForm(l=null,employeeId=''){
  if(!S.employees.length){toast('กรุณาเพิ่มพนักงานก่อนบันทึกวันลา');return;}
  const today=new Date();const date=today.getFullYear()===S.year?`${S.year}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`:`${S.year}-01-01`;
  const x=l||{employee_id:employeeId||S.filters.person||S.employees[0].id,leave_type:'sick',start_date:date,end_date:date,days:1};
  const min=`min="${S.year}-01-01" max="${S.year}-12-31" required`;
  openModal(l?'แก้ไขบันทึกวันลา':`บันทึกวันลา ปี ${S.year+543}`,`<form id="leave-form" data-id="${esc(x.id||'')}"><div class="form-grid">${selectField('พนักงาน *','employee_id',S.employees.map(e=>[e.id,fullName(e)+' · '+e.employee_code]),x.employee_id,'required',true)}${selectField('ประเภทการลา *','leave_type',Object.entries(types),x.leave_type,'required',true)}<div id="other-field" class="field-wide" ${x.leave_type==='other'?'':'hidden'}>${field('ระบุประเภทการลา','other_type',x.other_type,'text','maxlength="150"')}</div>${field('วันที่เริ่มลา *','start_date',x.start_date,'date',min)}${field('วันสุดท้าย *','end_date',x.end_date,'date',min)}${field('จำนวนวันลา *','days',x.days,'number','required min="0.5" step="0.5" max="366"',true)}<p class="muted field-wide">ระบุจำนวนวันตามที่นับจริง เช่น 0.5 วัน โดยหักวันหยุดตามกฎบริษัทด้วยตนเอง</p>${textArea('รายละเอียด / เหตุผลการลา','reason',x.reason,'maxlength="4000"')}</div>${modalFoot(l?'บันทึกการแก้ไข':'บันทึกวันลา')}</form>`);
}
async function issueCode(id,confirmReset=true){
 const e=employeeById(id);if(!e)return;
 if(confirmReset&&S.access[id]&&S.access[id]!=='not-issued'&&!window.confirm('ออกรหัสยืนยันใหม่ให้ '+fullName(e)+' หรือไม่? รหัสผ่านและรหัสเดิมจะใช้ไม่ได้ทันที'))return;
 const {data,error}=await S.db.rpc('hr_admin_issue_activation',{p_employee_id:id});if(error)throw error;
 S.access[id]='invited';render();
 openModal('รหัสยืนยันสำหรับพนักงาน',`<p>ส่งรหัสนี้ให้ <strong>${esc(fullName(e))}</strong> เป็นการส่วนตัว เพื่อเปิดใช้งานครั้งแรกและตั้งรหัสผ่านของตนเอง</p><code id="issued-code" class="activation-code">${esc(data)}</code><div class="notice">รหัสนี้แสดงครั้งเดียว หากสูญหายให้แอดมินออกรหัสใหม่ รหัสผ่านเดิมจะถูกยกเลิก</div><div class="modal-footer">${action('copy-code','คัดลอกรหัส','','')}${action('close-modal','ปิด')}</div>`);
}
function changeView(view){S.view=view;S.page=1;S.filters={search:'',dept:'',status:'',person:'',type:''};renderTabs();render();}
async function handleSubmit(form){
  if(!form.reportValidity())return;
  if(!ready()){message('auth-error','ระบบยังไม่ได้เชื่อมฐานข้อมูล กรุณาตั้งค่า Supabase ก่อน');return;}
  const gen=S.generation;const f=Object.fromEntries(new FormData(form));setBusy(form,true);
  try{
    if(form.id==='login-form'||form.id==='activation-form'){
      message('auth-error');
      if(S.authMode==='admin'){
        const {data,error}=await S.db.auth.signInWithPassword({email:f.email.trim(),password:f.password});if(error){message('auth-error','อีเมลหรือรหัสผ่านไม่ถูกต้อง');return;}
        if(!(await adminAllowed(data.user))){await S.db.auth.signOut();message('auth-error','บัญชีนี้ไม่ได้รับสิทธิ์แอดมิน');return;}
        S.generation++;S.role='admin';setApp();await loadAdmin();return;
      }
      if(form.id==='activation-form'&&f.password!==f.confirm_password){message('auth-error','รหัสผ่านทั้งสองช่องไม่ตรงกัน');return;}
      if(new TextEncoder().encode(f.password).length>72){message('auth-error','รหัสผ่านยาวเกินไป');return;}
      const p={p_name:f.name.trim(),p_password:f.password};if(form.id==='activation-form')p.p_activation_code=f.activation_code.trim();
      const {data,error}=await S.db.rpc(form.id==='activation-form'?'hr_employee_activate':'hr_employee_login',p);if(error)throw error;
      if(!data?.ok){message('auth-error',data?.error==='limited'?'ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอ 15 นาที หรือใช้ชื่อ–นามสกุลเต็ม':'ชื่อหรือรหัสไม่ถูกต้อง หากชื่อซ้ำให้กรอกชื่อ–นามสกุลเต็ม หรือติดต่อแอดมิน');return;}
      if(gen!==S.generation)return;
      S.generation++;S.role='employee';S.employee=data.employee;S.employees=[data.employee];S.leaves=data.leaves||[];S.rules=data.rules||[];form.reset();$('auth-content').replaceChildren();setApp();return;
    }
    if(form.id==='my-profile-form'){
      if(S.role!=='employee'||S.view!=='profile'||!S.employee)throw Error('not authorized');
      message('modal-error');
      const data={};
      for(const k of ['first_name','last_name','nickname','phone','email'])data[k]=String(f[k]||'').trim();
      if(!data.first_name||!data.last_name){message('modal-error','กรุณากรอกชื่อและนามสกุลให้ครบ');return;}
      if(!f.password||new TextEncoder().encode(f.password).length>72){message('modal-error','กรุณากรอกรหัสผ่านปัจจุบันให้ถูกต้อง');return;}
      data.birth_date=f.birth_date||null;
      const {data:result,error}=await S.db.rpc('hr_employee_update_profile',{
        p_employee_id:S.employee.id,p_name:fullName(S.employee),p_password:f.password,
        p_expected_updated_at:S.employee.updated_at,p_profile:data
      });
      if(gen!==S.generation||S.role!=='employee')return;
      if(error)throw error;
      if(!result?.ok){
        const text=result?.error==='limited'?'ลองยืนยันรหัสหลายครั้งเกินไป กรุณารอ 15 นาที':
          result?.error==='stale'?'ข้อมูลมีการเปลี่ยนแปลง กรุณาออกจากระบบและเข้าสู่ระบบใหม่ก่อนแก้ไข':
          result?.error==='invalid_data'?'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบชื่อ วันเกิด และอีเมล':
          'รหัสผ่านไม่ถูกต้อง หรือบัญชีถูกเปลี่ยนแปลง กรุณาลองใหม่หรือติดต่อแอดมิน';
        if(form.isConnected){message('modal-error',text);form.querySelector('[name="password"]').value='';}
        else toast(text);
        return;
      }
      S.employee=result.employee;S.employees=[result.employee];S.leaves=result.leaves||[];S.rules=result.rules||[];
      $('account-label').textContent=fullName(S.employee);$('dashboard-title').textContent=`สวัสดี ${S.employee.first_name}`;
      $('dashboard-subtitle').textContent=S.employee.department;
      if(form.isConnected)closeModal();
      render();toast('บันทึกข้อมูลส่วนตัวเรียบร้อย');return;
    }
    if(S.role!=='admin')throw Error('not authorized');
    if(form.id==='employee-form'){
      if(S.photoPending){message('modal-error','กรุณารอให้ระบบเตรียมรูปภาพเสร็จก่อน');return;}
      const id=form.dataset.id;const data={};for(const k of ['employee_code','first_name','last_name','nickname','department','position','phone','email','status','notes'])data[k]=String(f[k]||'').trim();
      for(const k of ['employee_code','first_name','last_name','department'])if(!data[k]){message('modal-error','กรุณากรอกข้อมูลที่มีเครื่องหมาย * ให้ครบ');return;}
      data.birth_date=f.birth_date||null;data.start_date=f.start_date||null;data.photo_data=S.photo;data.updated_at=new Date().toISOString();
      const q=id?S.db.from('hr_employees').update(data).eq('id',id):S.db.from('hr_employees').insert(data);
      const res=await q.select('id').single();if(res.error)throw res.error;
      closeModal();await loadAdmin();toast(id?'แก้ไขข้อมูลสำเร็จ':'เพิ่มพนักงานสำเร็จ');
      if(!id&&S.role==='admin'){try{await issueCode(res.data.id,false);}catch(e){toast('เพิ่มพนักงานแล้ว แต่ออกรหัสไม่สำเร็จ กรุณากดออกรหัสจากทะเบียนพนักงาน');}}
    }else if(form.id==='leave-form'){
      const id=form.dataset.id;const start=f.start_date,end=f.end_date,days=Number(f.days);const max=(Date.parse(end)-Date.parse(start))/86400000+1;
      if(start>end||!Number.isFinite(days)||days<0.5||days>max||Math.round(days*2)!==days*2||!start.startsWith(String(S.year))||!end.startsWith(String(S.year))){message('modal-error','ตรวจสอบวันที่และจำนวนวันลา ให้เป็นวันในปีที่เลือกและไม่เกินระยะวันที่ลา');return;}
      const other=String(f.other_type||'').trim();if(f.leave_type==='other'&&!other){message('modal-error','กรุณาระบุประเภทการลา');return;}
      const data={employee_id:f.employee_id,leave_year:S.year,leave_type:f.leave_type,other_type:f.leave_type==='other'?other:'',start_date:start,end_date:end,days,reason:String(f.reason||'').trim(),updated_at:new Date().toISOString()};
      const q=id?S.db.from('hr_leaves').update(data).eq('id',id):S.db.from('hr_leaves').insert(data);
      const res=await q.select('id').single();if(res.error)throw res.error;
      closeModal();await loadAdmin();toast('บันทึกวันลาเรียบร้อย');
    }else if(form.id==='rules-form'){
      const data={leave_year:S.year,sick_limit:Number(f.sick_limit),vacation_limit:Number(f.vacation_limit),personal_limit:f.personal_limit===''?null:Number(f.personal_limit)};
      const {error}=await S.db.from('hr_leave_rules').upsert(data,{onConflict:'leave_year'});if(error)throw error;await loadAdmin();toast('บันทึกสิทธิ์วันลาเรียบร้อย');
    }
  }catch(e){const target=form.id==='my-profile-form'?(form.isConnected?'modal-error':'app-message'):S.role==='admin'?($('modal').open?'modal-error':'app-message'):'auth-error';if($(target))message(target,errText(e));else toast(errText(e));}
  finally{setBusy(form,false);}
}
async function convertPhoto(file){
 if(!file||!/^image\/(jpeg|png|webp)$/.test(file.type))throw Error('เลือกไฟล์ JPG, PNG หรือ WEBP');
 if(file.size>15*1024*1024)throw Error('รูปต้องมีขนาดไม่เกิน 15 MB');
 const url=URL.createObjectURL(file);
 try{const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');const scale=Math.min(1,640/Math.max(img.width,img.height));c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);let data=c.toDataURL('image/jpeg',.82);if(data.length>400000)data=c.toDataURL('image/jpeg',.6);if(data.length>400000)throw Error('รูปมีขนาดใหญ่เกินไป');return data;}finally{URL.revokeObjectURL(url);}
}
document.addEventListener('submit',e=>{if(['employee-form','leave-form','login-form','activation-form','rules-form','my-profile-form'].includes(e.target.id)){e.preventDefault();handleSubmit(e.target);}});
document.addEventListener('input',e=>{if(e.target.id==='filter-search'){S.filters.search=e.target.value;S.page=1;renderFilter();}});
document.addEventListener('change',async e=>{
 const t=e.target;
 if(t.id==='year-select'){S.year=Number(t.value);S.page=1;if(S.role==='admin')await loadAdmin();else render();}
 else if(['filter-dept','filter-status','filter-person','filter-type'].includes(t.id)){S.filters[t.id.split('-')[1]]=t.value;S.page=1;renderFilter();}
 else if(t.name==='leave_type'&&t.closest('#leave-form')){$('other-field').hidden=t.value!=='other';$('other-field').querySelector('input').required=t.value==='other';}
 else if(t.id==='photo-file'){
   if(!t.files.length)return;S.photoPending=true;const form=t.closest('form');try{const result=await convertPhoto(t.files[0]);if(form.isConnected){S.photo=result;$('photo-preview').innerHTML=avatar({photo_data:result},true);message('modal-error');}}catch(error){if(form.isConnected)message('modal-error',error.message);}finally{if(form.isConnected)S.photoPending=false;}
 }
});
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 const a=b.dataset.action,id=b.dataset.id;try{
  if(a==='auth-mode'){S.authMode=b.dataset.mode;S.activate=false;authRender();return;}
  if(a==='activate-toggle'){S.activate=!S.activate;authRender();return;}
  if(a==='logout'){if(S.role==='admin'){const {error}=await S.db.auth.signOut();if(error){toast('ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง');return;}}showAuth();return;}
  if(a==='tab'){changeView(b.dataset.view);return;}
  if(a==='my-leaves'){changeView('my-leaves');return;}
  if(a==='close-modal'){closeModal();return;}
  if(a==='edit-my-profile'&&S.role==='employee'&&S.view==='profile'){myProfileForm();return;}
  if(S.role!=='admin')return;
  if(a==='refresh'){await loadAdmin();return;}
  if(a==='page'){S.page+=Number(b.dataset.delta);renderFilter();return;}
  if(a==='all-employees'){changeView('employees');return;}
  if(a==='all-leaves'){changeView('leaves');return;}
  if(a==='new-employee'){employeeForm();return;}
  if(a==='edit-employee'){employeeForm(employeeById(id));return;}
  if(a==='detail'){detail(employeeById(id));return;}
  if(a==='new-leave'){leaveForm(null,id);return;}
  if(a==='edit-leave'){leaveForm(S.leaves.find(l=>l.id===id));return;}
  if(a==='remove-photo'){S.photo='';$('photo-preview').innerHTML=avatar({},true);$('photo-file').value='';return;}
  if(a==='issue-code'){b.disabled=true;try{await issueCode(id);}finally{b.disabled=false;}return;}
  if(a==='copy-code'){let code=$('issued-code').textContent;try{await navigator.clipboard.writeText(code);toast('คัดลอกรหัสแล้ว');}catch{toast('กรุณาเลือกข้อความรหัสแล้วคัดลอกด้วยตนเอง');}return;}
  if(a==='delete-leave'||a==='delete-employee'){
    const isEmployee=a==='delete-employee';
    if(!window.confirm(isEmployee?'ลบข้อมูลพนักงานนี้ถาวรหรือไม่? หากมีประวัติวันลาให้เปลี่ยนสถานะแทนเพื่อรักษาประวัติ':'ลบรายการวันลานี้ถาวรหรือไม่?'))return;
    b.disabled=true;try{const {data,error}=await S.db.from(isEmployee?'hr_employees':'hr_leaves').delete().eq('id',id).select('id');if(error)throw error;if(!data?.length)throw Error('not found');closeModal();await loadAdmin();toast('ลบข้อมูลแล้ว');}finally{b.disabled=false;}
  }
 }catch(error){if($('modal-error'))message('modal-error',errText(error));else toast(errText(error));}
});
$('modal').addEventListener('close',()=>{if(!$('modal').open){$('modal-body').replaceChildren();S.photo='';S.photoPending=false;}});
$('brand-logo').src=cfg.logo||'';$('brand-logo').addEventListener('error',()=>{$('brand-logo').hidden=true;});$('brand-name').textContent=cfg.company||'T.SPS CORPORATION CO.,LTD.';
for(const id of ['welcome-banner','dashboard-banner'])if(cfg.header)$(id).style.backgroundImage=`url("${cfg.header}")`;
try{if(window.supabase&&/^https:\/\/[\w-]+\.supabase\.co$/.test(cfg.supabaseUrl||'')&&!/YOUR-/i.test(cfg.supabaseUrl)&& cfg.supabasePublishableKey&&!cfg.supabasePublishableKey.includes('YOUR_KEY'))S.db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{storage:sessionStorage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});}catch(e){console.error(e);}
authRender();
if(S.db){
 S.db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'&&S.role==='admin')setTimeout(()=>showAuth(),0);});
 (async()=>{try{const {data,error}=await S.db.auth.getSession();if(error)throw error;if(data.session){const {data:userData,error:userError}=await S.db.auth.getUser();if(userError)throw userError;if(await adminAllowed(userData.user)){S.role='admin';setApp();await loadAdmin();}else await S.db.auth.signOut();}}catch(e){console.error(e);await S.db.auth.signOut().catch(()=>{});}})();
}
})();

