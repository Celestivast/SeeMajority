const CONFIG=window.SUPABASE_CONFIG||{};
window.addEventListener('error',e=>{const app=document.querySelector('#app');if(app&&app.querySelector('.eyebrow')&&app.textContent.includes('正在载入'))app.innerHTML='<div class="hero"><div class="eyebrow">LOAD ERROR</div><h1>页面载入失败。</h1><p class="lede">'+(e.message||'未知错误')+'</p></div>'});

const demoQuestions=[{id:'demo-1',text:'周末晚上，你更想把时间交给什么？',options:['一部没人推荐过的电影','最近大家都在看的剧','一本放了很久的书','随便刷刷短视频']},{id:'demo-2',text:'看到一个新产品时，你通常会？',options:['先看看评价再决定','直接试试','按自己的判断','等一段时间再说']}];
const db=CONFIG.url&&CONFIG.anonKey&&window.supabase?window.supabase.createClient(CONFIG.url,CONFIG.anonKey):null;let questions=[],answers=[],step='intro',index=0,selected=null,counts=[];
const app=document.querySelector('#app');
function render(){if(step==='intro')return app.innerHTML=`<div class="hero"><div class="eyebrow">CHOICE TEST · 01</div><h1>凭直觉<br/><em>做出选择</em></h1><p class="lede">几道关于日常偏好的小问题。每题作答后会显示当前统计，你可以确认或调整自己的选择。</p><button class="button" onclick="start()">开始测试 <span>→</span></button></div>`;if(step==='summary')return renderSummary();if(step==='done')return app.innerHTML=`<div class="done"><span class="stamp">THANK YOU FOR PARTICIPATING</span><h2>已记录。</h2><p>你的选择已提交。</p><button class="button" onclick="location.reload()">再做一次</button></div>`;return renderQuestion()}
function renderQuestion(){const q=questions[index],isSecond=step==='second';app.innerHTML=`<div class="question-wrap"><div class="question-meta"><span>QUESTION ${String(index+1).padStart(2,'0')} / ${String(questions.length).padStart(2,'0')}</span><span>${isSecond?'确认选择':'作答'}</span></div><div class="progress"><i style="width:${((index+(isSecond?1:0))/questions.length)*100}%"></i></div><h2 class="question">${q.text}</h2><div class="options">${q.options.map((o,i)=>`<button class="option ${selected===i?'selected':''}" onclick="pick(${i})"><span>${String.fromCharCode(65+i)}　${o}</span><i class="mark"></i></button>`).join('')}</div><div class="actions"><span class="small">请选择一个答案</span><button class="button" ${selected===null?'disabled':''} onclick="next()">${isSecond?(index===questions.length-1?'提交':'下一题'):'查看统计'}　→</button></div></div>`}
function renderSummary(){app.innerHTML=`<div class="question-wrap"><div class="eyebrow">RESULTS</div><h2 class="question">当前选择分布</h2><div class="progress" style="margin-bottom:28px"><i style="width:${((index+0.5)/questions.length)*100}%"></i></div><div class="summary-grid">${counts.map((n,i)=>`<div class="summary-row"><header><span>${String.fromCharCode(65+i)}　${questions[index].options[i]}</span><b>${n} 人</b></header><div class="bar"><i style="width:${Math.max(4,n/Math.max(...counts,1)*100)}%"></i></div></div>`).join('')}</div><p class="summary-note">以上是当前的统计结果。请再次确认你的选择。</p><div class="actions"><button class="button" onclick="confirmChoice()">继续　→</button></div></div>`}
async function load(){if(!db){app.innerHTML='<div class="hero"><div class="eyebrow">CONFIGURATION REQUIRED</div><h1>还没有连接<br/><em>Supabase</em></h1><p class="lede">请在部署前编辑 config.js，填入真实项目 URL 和 anon key。</p></div>';return}const {data,error}=await db.from('questions').select('id,text,question_options(id,label,sort_order)').eq('is_active',true).order('sort_order');if(error){app.innerHTML=`<div class="hero"><h1>题目加载失败。</h1><p class="lede">${error.message}</p></div>`;return}questions=(data||[]).map(q=>({id:q.id,text:q.text,options:q.question_options.sort((a,b)=>a.sort_order-b.sort_order).map(x=>x.label)}));if(!questions.length){app.innerHTML='<div class="hero"><h1>后台还没有题目。</h1><p class="lede">请进入 /admin 添加题目后再开始测试。</p></div>';return}render()}
function start(){step='first';index=0;selected=null;answers=[];render()}
function pick(i){selected=i;render()}
let busy=false;
// 每题流程：first(作答) → summary(看统计) → second(确认) → 下一题 / 提交
async function next(){if(busy)return;if(step==='first'){busy=true;answers[index]={first:selected,second:null};step='summary';try{await showCounts()}finally{busy=false}render();return}
  if(step==='second'){busy=true;answers[index].second=selected;if(index<questions.length-1){index++;step='first';selected=null;busy=false;render()}else{try{await submit();step='done';render()}catch(e){busy=false;renderSubmitError(e.message)}finally{busy=false}}}}
// 看完成统计后回到同一题确认，预选刚才的答案
function confirmChoice(){step='second';selected=answers[index].first;render()}
async function showCounts(){/* 统计页展示的是“第二次（改后）选择”的分布，即 get_question_counts 的第二个选项，反映当前共识 */if(db){const {data}=await db.rpc('get_question_counts',{target_question_id:questions[index].id});if(data)counts=questions[index].options.map((_,i)=>data.find(x=>x.option_index===i)?.total||0)}}
function beginSecond(){step='second';index=0;selected=answers[0].first;render()}

// ---------- 人机验证（Turnstile）与提交 ----------
// 说明：Site Key 是公开的，可以放在前端；Secret Key 只在服务端（Edge Function）使用。
const TURNSTILE_SITE_KEY=CONFIG.turnstileSiteKey||'';
const SUBMIT_ENDPOINT=CONFIG.submitEndpoint||'';

let turnstileWidgetId=null;
function getTurnstileToken(){
  return new Promise((resolve,reject)=>{
    // 未配置则跳过验证（便于本地开发）
    if(!TURNSTILE_SITE_KEY||!window.turnstile||!SUBMIT_ENDPOINT)return resolve(null);
    const done=token=>{
      // 用完即销毁，避免重复执行时报 "already rendered"
      if(turnstileWidgetId!==null){try{window.turnstile.remove(turnstileWidgetId)}catch{}turnstileWidgetId=null}
      resolve(token);
    };
    const fail=msg=>{
      if(turnstileWidgetId!==null){try{window.turnstile.remove(turnstileWidgetId)}catch{}turnstileWidgetId=null}
      reject(new Error(msg));
    };
    const timer=setTimeout(()=>fail('人机验证超时，请重试'),25000);
    try{
      window.turnstile.ready(()=>{
        try{
          turnstileWidgetId=window.turnstile.render('#turnstile-widget',{
            sitekey:TURNSTILE_SITE_KEY,
            callback:token=>{clearTimeout(timer);done(token)},
            'error-callback':()=>{clearTimeout(timer);fail('人机验证失败，请刷新重试')},
            'timeout-callback':()=>{clearTimeout(timer);fail('人机验证超时，请重试')}
          });
          // 渲染后立即执行
          window.turnstile.execute(turnstileWidgetId);
        }catch(e){clearTimeout(timer);fail(e.message||'人机验证初始化失败')}
      });
    }catch(e){clearTimeout(timer);reject(e)}
  });
}

function renderSubmitError(msg){
  app.innerHTML=`<div class="done"><span class="stamp">SUBMIT FAILED</span><h2>提交失败。</h2><p>${msg||'请稍后重试'}</p><div class="actions" style="justify-content:center"><button class="button" onclick="render()">返回重试</button></div></div>`;
}

async function submit(){
  const payload=answers.map((a,i)=>({question_id:questions[i].id,first_option_index:a.first,second_option_index:a.second}));
  // 走 Edge Function：服务端校验 token 后写库，Secret 不暴露给浏览器
  if(SUBMIT_ENDPOINT){
    if(TURNSTILE_SITE_KEY&&!window.turnstile){
      throw new Error('人机验证组件加载失败，请检查网络后刷新页面重试');
    }
    const token=await getTurnstileToken();
    const res=await fetch(SUBMIT_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','apikey':CONFIG.anonKey||'','Authorization':'Bearer '+(CONFIG.anonKey||'')},body:JSON.stringify({turnstileToken:token,answers:payload})});
    if(!res.ok){let msg='提交失败';try{msg=(await res.json()).error||msg}catch{}throw new Error(msg)}
    return;
  }
  // 回退：未配置时沿用直连写入（仅本地开发使用）
  if(db){
    const responseId=crypto.randomUUID();
    const {error}=await db.from('responses').insert({id:responseId});
    if(!error)await db.from('answers').insert(payload.map(a=>({...a,response_id:responseId})));
  }
}
load();
