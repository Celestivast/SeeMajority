const CONFIG=window.SUPABASE_CONFIG||{};
const db=CONFIG.url&&CONFIG.anonKey&&window.supabase?window.supabase.createClient(CONFIG.url,CONFIG.anonKey):null;
const root=document.querySelector('#admin-app');
let qs=[],active=null,editing=null;

function login(){
  root.innerHTML=`<div class="panel"><div class="login-card"><div class="eyebrow">PRIVATE AREA · ADMIN</div><h1>进入管理后台</h1><div class="field"><label>邮箱</label><input id="email" type="email" placeholder="admin@example.com"></div><div class="field"><label>密码</label><input id="password" type="password" placeholder="••••••••"></div><button class="button" onclick="signIn()">登录　→</button><p id="error" class="small"></p></div></div>`;
}
async function signIn(){
  if(!db){document.querySelector('#error').textContent='请先在浏览器 localStorage 配置 Supabase URL 和 anon key。';return}
  const {error}=await db.auth.signInWithPassword({email:email.value,password:password.value});
  if(error)document.querySelector('#error').textContent=error.message;else render();
}

async function render(){
  document.querySelector('#logout').classList.remove('hidden');
  const {data}=await db.from('questions').select('id,text,sort_order,is_active,question_options(id,label,sort_order)').order('sort_order');
  qs=data||[];
  const q=editing?qs.find(x=>x.id===editing):null;
  const formTitle=editing?'编辑题目':'新增题目';
  const formBody=q||{text:'',question_options:[]};
  const currentOpts=[0,1,2,3].map(i=>formBody.question_options?.find(o=>o.sort_order===i)?.label||'');
  root.innerHTML=`<div class="panel"><div class="panel-head"><div class="eyebrow">CONTROL ROOM</div><h1>题目与参与数据</h1></div>
    <div class="admin-grid">
    <div class="admin-card"><h2>${formTitle}${editing?' <button class="text-button" onclick="cancelEdit()">取消编辑</button>':''}</h2>
      <div class="field"><label>题目</label><textarea id="newText" placeholder="输入题目内容">${escapeHtml(formBody.text)}</textarea></div>
      ${[1,2,3,4].map(i=>`<div class="field"><label>选项 ${i}</label><input id="opt${i}" value="${escapeHtml(currentOpts[i-1])}" placeholder="选项内容"></div>`).join('')}
      <button class="button" onclick="saveQuestion()">${editing?'保存修改':'保存题目'}</button>
    </div>
    <div class="admin-right">
      <div id="overall-stats" class="admin-card"><h2>总体从众比例</h2><p class="small">所有题目、所有答题记录的修改 / 保持不变统计。</p><div class="small">统计加载中…</div></div>
      <div class="admin-card"><h2>已添加题目 <span class="small">${qs.length} 题</span></h2><div class="question-list">
        ${qs.map(item=>`<div class="q-wrap">
          <div class="q-item ${active===item.id?'active':''} ${editing===item.id?'editing':''}" onclick="selectQ('${item.id}')"><b>${item.sort_order}. ${escapeHtml(item.text)}</b><div class="small">${item.question_options?.map(x=>x.label).join(' · ')||''}</div>
            <div class="q-actions"><button class="mini-btn" onclick="event.stopPropagation();startEdit('${item.id}')">编辑</button><button class="mini-btn danger" onclick="event.stopPropagation();deleteQ('${item.id}')">删除</button></div>
          </div>
          ${active===item.id?`<div id="detail-${item.id}" class="inline-detail"><div class="small">明细加载中…</div></div>`:''}
        </div>`).join('')||'<p class="small">还没有题目。</p>'}
      </div></div>
    </div></div></div>`;
  if(active)loadDetail(active);
  loadOverallStats();
}

// 总体统计：所有题目、所有记录合并后的从众比例
async function loadOverallStats(){
  const box=document.querySelector('#overall-stats');
  if(!box)return;
  const {data,error}=await db.from('answer_comparison').select('changed').order('created_at',{ascending:false});
  if(error){box.innerHTML='<h2>总体从众比例</h2><p class="small">统计加载失败：'+escapeHtml(error.message)+'</p>';return}
  box.innerHTML=`<h2>总体从众比例</h2><p class="small">所有题目、所有答题记录的修改 / 保持不变统计。</p>${renderPie(data||[])}`;
}

function escapeHtml(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

async function saveQuestion(){
  const text=document.querySelector('#newText').value.trim();
  const opts=[1,2,3,4].map(i=>document.querySelector('#opt'+i).value.trim());
  if(!text||opts.some(x=>!x))return alert('请完整填写题目和四个选项');
  if(editing){
    const {error}=await db.from('questions').update({text}).eq('id',editing);
    if(error)return alert(error.message);
    const old=qs.find(x=>x.id===editing);
    for(let i=0;i<4;i++){
      const opt=old.question_options?.find(o=>o.sort_order===i);
      if(opt){await db.from('question_options').update({label:opts[i]}).eq('id',opt.id)}
      else{await db.from('question_options').insert({question_id:editing,label:opts[i],sort_order:i})}
    }
    editing=null;
  }else{
    const {data,error}=await db.from('questions').insert({text,sort_order:qs.length+1}).select().single();
    if(error)return alert(error.message);
    await db.from('question_options').insert(opts.map((label,i)=>({question_id:data.id,label,sort_order:i})));
  }
  render();
}

function startEdit(id){editing=id;render()}
function cancelEdit(){editing=null;render()}

async function deleteQ(id){
  const q=qs.find(x=>x.id===id);
  if(!confirm(`确定删除题目「${q?.text||''}」吗？该题的所有选项和答题记录也会一并删除，此操作不可撤销。`))return;
  const {error}=await db.from('questions').delete().eq('id',id);
  if(error)return alert(error.message);
  if(active===id)active=null;
  if(editing===id)editing=null;
  render();
}

function selectQ(id){active=(active===id?null:id);render()}

// 用纯 SVG 画饼图：红色＝修改了答案，绿色＝保持不变；无数据时画一整张灰饼
function renderPie(data){
  const rows=data||[];
  const total=rows.length;
  const changed=rows.filter(r=>r.changed).length;
  const keep=total-changed;
  const size=180,r=size/2,cx=r,cy=r;
  const pct=n=>total?Math.round(n/total*100):0;

  if(!total){
    return `<div class="pie-block"><svg class="pie-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="暂无数据"><circle cx="${cx}" cy="${cy}" r="${r}" fill="#dfe3dc"/></svg>
      <ul class="pie-legend"><li><i class="dot gray"></i>暂无答题数据</li></ul></div>`;
  }

  const slices=[{v:changed,color:'#c0392b',label:'修改了答案'},{v:keep,color:'#7fae4e',label:'保持不变'}].filter(s=>s.v>0);
  let a0=-Math.PI/2,shapes='';
  for(const s of slices){
    const frac=s.v/total,a1=a0+frac*2*Math.PI;
    if(slices.length===1){
      shapes+=`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${s.color}"/>`;
    }else{
      const x1=cx+r*Math.cos(a0),y1=cy+r*Math.sin(a0),x2=cx+r*Math.cos(a1),y2=cy+r*Math.sin(a1);
      shapes+=`<path d="M${cx} ${cy} L${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${frac>0.5?1:0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${s.color}"/>`;
      // 扇区够大时把百分比直接写在饼上
      if(frac>=0.12){
        const am=a0+frac*Math.PI, tx=cx+r*0.62*Math.cos(am), ty=cy+r*0.62*Math.sin(am);
        shapes+=`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" class="pie-pct" text-anchor="middle" dominant-baseline="central">${pct(s.v)}%</text>`;
      }
    }
    a0=a1;
  }

  return `<div class="pie-block"><svg class="pie-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="修改与保持不变的比例">${shapes}</svg>
    <ul class="pie-legend">
      <li><i class="dot changed"></i>修改了答案 <b>${pct(changed)}%</b><span class="cnt">${changed} 人</span></li>
      <li><i class="dot keep"></i>保持不变 <b>${pct(keep)}%</b><span class="cnt">${keep} 人</span></li>
      <li class="pie-total">共 ${total} 位参与者</li>
    </ul></div>`;
}

async function loadDetail(id){
  const {data}=await db.from('answer_comparison').select('*').eq('question_id',id).order('created_at',{ascending:false});
  const box=document.querySelector('#detail-'+id);
  if(!box||active!==id)return;  // 已被折叠或切换题目，避免写错位置
  box.innerHTML=`<div class="inline-detail-inner"><div class="detail-head"><b>选择明细</b><span class="small">第一次与第二次选择的对照</span></div>${renderPie(data)}<div class="table-wrap"><table class="data-table"><thead><tr><th>参与者</th><th>第一次</th><th>第二次</th><th>结果</th><th>时间</th></tr></thead><tbody>${(data||[]).map(r=>`<tr><td>${r.response_id.slice(0,8)}…</td><td>${r.first_option}</td><td>${r.second_option}</td><td><span class="pill ${r.changed?'changed':''}">${r.changed?'修改了答案':'保持不变'}</span></td><td>${new Date(r.created_at).toLocaleString('zh-CN')}</td></tr>`).join('')||'<tr><td colspan="5">暂无答题数据</td></tr>'}</tbody></table></div></div>`;
}
async function boot(){if(!db)return login();const {data:{session}}=await db.auth.getSession();session?render():login()}
document.querySelector('#logout').onclick=async()=>{await db.auth.signOut();location.reload()};
boot();
