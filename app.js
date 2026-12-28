const SEED=[...(window.APP_SEED||[]),...(window.LFF_INTROS||[]),...(window.CIRCUIT_20261101||[])].map(x=>({...x,favorite:false,source:x.source||''}));
const WEEKLY_TYPES=['평일 집회','파수대 연구'];
const WEEKLY_URL='./weekly-current.json';
const WEEKLY_REFRESH_MS=5*60*1000;
const WEEKLY_FALLBACK_KEY='personalStudyWeeklyFallbackV1';
let weeklyFeedLoadedAt=0,weeklyFeedCheck=null;
let weeklySeed=Array.isArray(window.WEEKLY_MEETING)?window.WEEKLY_MEETING:[];
if(window.MINISTRY_SHORT){for(const s of SEED){const p=window.MINISTRY_SHORT[s.id];if(p)Object.assign(s,p)}}
const BUILTIN=new Set([...SEED,...weeklySeed].map(x=>x.id));
const STATE_KEY='personalStudyStateV2';
const OLD_KEY='personalStudyDataV1';
const BASE_CATS=['봉사모임','봉사서론','개인연구','집회준비'];
const FAVORITES_CAT='즐겨찾기';
const $=s=>document.querySelector(s);

const SUPABASE_URL='https://rhphbkduummnientfgmp.supabase.co';
const SUPABASE_KEY='sb_publishable_fIylxaS2q2Na0X7iycwzTQ_G3E2bf4C';
const AUTH_KEY='personalStudyAuthV1';
const DIRTY_KEY='personalStudySyncDirtyV1';
const SERVER_KEY='personalStudyServerUpdatedAtV1';
let authSession=(()=>{try{return JSON.parse(localStorage.getItem(AUTH_KEY)||'null')}catch{return null}})();
let syncTimer=null;

function authHeaders(token){return {'apikey':SUPABASE_KEY,'Authorization':'Bearer '+(token||SUPABASE_KEY),'Content-Type':'application/json'}}
async function authFetch(path,opts={}){return fetch(SUPABASE_URL+'/auth/v1'+path,{...opts,headers:{...authHeaders(),...(opts.headers||{})}})}
async function refreshSession(){
  if(!authSession?.refresh_token)return false;
  try{
    const r=await authFetch('/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:authSession.refresh_token})});
    if(!r.ok)return false;
    const j=await r.json();authSession={...j,user:j.user};localStorage.setItem(AUTH_KEY,JSON.stringify(authSession));return true;
  }catch{return false}
}
async function ensureSession(){
  if(!authSession)return false;
  const exp=(authSession.expires_at||0)*1000;
  if(exp&&Date.now()>exp-60000)return refreshSession();
  return true;
}
function setSyncButton(label){
  const b=$('#syncBtn');if(!b)return;
  b.textContent=label;
  b.dataset.state=label;
  b.title=authSession?.user?.email?('로그인: '+authSession.user.email):'기기 동기화';
}
function friendlyAuthError(j,status){
  const code=String(j?.error_code||j?.code||'');
  const msg=String(j?.msg||j?.error_description||j?.message||'').toLowerCase();
  if(code==='invalid_credentials'||msg.includes('invalid login credentials'))return '이메일 또는 비밀번호가 맞지 않습니다.';
  if(code==='email_not_confirmed'||msg.includes('email not confirmed'))return '이메일 확인이 아직 완료되지 않았습니다.';
  if(code==='user_already_exists'||msg.includes('already registered')||msg.includes('already exists'))return '이미 가입된 이메일입니다. 로그인해 주세요.';
  if(code==='weak_password'||msg.includes('password'))return '비밀번호를 6자 이상으로 입력해 주세요.';
  if(status===429)return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
  return j?.msg||j?.error_description||j?.message||'처리 중 오류가 발생했습니다.';
}
function isStateEmpty(s){return !(s.custom?.length||Object.keys(s.overrides||{}).length||s.deleted?.length||Object.keys(s.favorites||{}).length||s.categories?.length||s.hiddenCategories?.length)}
async function cloudRead(){
  if(!await ensureSession())return null;
  const uid=authSession?.user?.id;if(!uid)return null;
  const r=await fetch(SUPABASE_URL+'/rest/v1/user_state?select=state,updated_at&user_id=eq.'+encodeURIComponent(uid),{headers:authHeaders(authSession.access_token)});
  if(!r.ok)throw new Error('read '+r.status);
  const rows=await r.json();return rows[0]||null;
}
async function cloudWrite(){
  if(!navigator.onLine||!await ensureSession())return false;
  const uid=authSession?.user?.id;if(!uid)return false;
  const now=new Date().toISOString();
  const r=await fetch(SUPABASE_URL+'/rest/v1/user_state?on_conflict=user_id',{method:'POST',headers:{...authHeaders(authSession.access_token),'Prefer':'resolution=merge-duplicates,return=representation'},body:JSON.stringify({user_id:uid,state,updated_at:now})});
  if(!r.ok)throw new Error('write '+r.status);
  const rows=await r.json();const t=rows?.[0]?.updated_at||now;
  localStorage.setItem(DIRTY_KEY,'0');localStorage.setItem(SERVER_KEY,t);setSyncButton('동기화됨');return true;
}
async function syncNow(first=false){
  if(!authSession||!navigator.onLine)return;
  setSyncButton('동기화 중…');
  try{
    const remote=await cloudRead();
    const dirty=localStorage.getItem(DIRTY_KEY)==='1';
    if(!remote){
      await cloudWrite();
    }else if(first&&isStateEmpty(state)){
      state=remote.state||state;localStorage.setItem(STATE_KEY,JSON.stringify(state));localStorage.setItem(DIRTY_KEY,'0');localStorage.setItem(SERVER_KEY,remote.updated_at||'');data=buildData();render();setSyncButton('동기화됨');
    }else if(dirty){
      await cloudWrite();
    }else{
      const last=localStorage.getItem(SERVER_KEY)||'';
      if(remote.updated_at&&remote.updated_at!==last){state=remote.state||state;localStorage.setItem(STATE_KEY,JSON.stringify(state));localStorage.setItem(SERVER_KEY,remote.updated_at);data=buildData();render()}
      setSyncButton('동기화됨');
    }
  }catch(e){setSyncButton('동기화 오류');console.warn('sync error',e)}
}
function scheduleSync(){clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncNow(false),500)}
function markDirty(){localStorage.setItem(DIRTY_KEY,'1');setSyncButton(authSession?'동기화 대기':'동기화');if(authSession&&navigator.onLine)scheduleSync()}
async function signIn(email,password){
  const r=await authFetch('/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})});
  const j=await r.json();if(!r.ok)throw new Error(friendlyAuthError(j,r.status));
  authSession={...j,user:j.user};localStorage.setItem(AUTH_KEY,JSON.stringify(authSession));await syncNow(true);return j;
}
async function signUp(email,password){
  const r=await authFetch('/signup',{method:'POST',body:JSON.stringify({email,password})});
  const j=await r.json();if(!r.ok)throw new Error(friendlyAuthError(j,r.status));
  if(j.access_token){authSession={...j,user:j.user};localStorage.setItem(AUTH_KEY,JSON.stringify(authSession));await syncNow(true)}
  return j;
}
function signOut(){authSession=null;localStorage.removeItem(AUTH_KEY);setSyncButton('동기화')}
function openSyncDialog(){
  let d=$('#syncDialog');if(!d){d=document.createElement('dialog');d.id='syncDialog';document.body.appendChild(d)}
  if(authSession?.user){
    d.innerHTML='<div class="authWrap"><h2>기기 동기화</h2><p><b>로그인됨</b><br>'+esc(authSession.user.email||'')+'</p><div class="authMessage authOk">이 계정으로 폴드7 · 아이패드 · PC에서 로그인하면 추가·수정·삭제·즐겨찾기가 동기화됩니다. 오프라인에서 수정한 내용은 인터넷 연결 후 자동으로 올라갑니다.</div><div class="authRow"><button id="syncNowBtn">지금 동기화</button><button id="logoutBtn" class="ghost">로그아웃</button></div><button id="syncClose" class="ghost">닫기</button></div>';
    d.querySelector('#syncNowBtn').onclick=async()=>{await syncNow(false);d.close()};
    d.querySelector('#logoutBtn').onclick=()=>{signOut();d.close()};
  }else{
    d.innerHTML='<div class="authWrap"><h2>기기 동기화</h2><p>폴드7 · 아이패드 · PC에서 <b>같은 이메일과 비밀번호</b>로 로그인하면 개인 자료가 함께 저장됩니다.</p><div class="authGrid"><input id="authEmail" type="email" autocomplete="email" placeholder="이메일"><div class="passwordRow"><input id="authPw" type="password" minlength="6" autocomplete="current-password" placeholder="비밀번호 (6자 이상)"><button type="button" id="pwToggle" class="ghost smallBtn">보기</button></div></div><div id="authMsg" class="authMessage" hidden></div><div class="authRow"><button id="loginBtn">로그인</button><button id="signupBtn" class="ghost">처음 가입</button></div><div class="authHint">처음 가입한 뒤에는 받은 확인 메일을 열어 인증하고, 다시 이 화면에서 로그인하세요.</div><button id="syncClose" class="ghost">닫기</button></div>';
    const msg=(t,err=false)=>{const m=d.querySelector('#authMsg');m.hidden=false;m.textContent=t;m.className='authMessage '+(err?'authErr':'authOk')};
    const email=()=>d.querySelector('#authEmail').value.trim();
    const pw=()=>d.querySelector('#authPw').value;
    d.querySelector('#pwToggle').onclick=()=>{const p=d.querySelector('#authPw');const show=p.type==='password';p.type=show?'text':'password';d.querySelector('#pwToggle').textContent=show?'숨기기':'보기'};
    d.querySelector('#loginBtn').onclick=async()=>{if(!email()||!pw())return msg('이메일과 비밀번호를 입력해 주세요.',true);try{msg('로그인 확인 중…');await signIn(email(),pw());d.close()}catch(e){msg(e.message,true)}};
    d.querySelector('#signupBtn').onclick=async()=>{if(!email()||pw().length<6)return msg('사용 가능한 이메일과 6자 이상의 비밀번호를 입력해 주세요.',true);try{msg('가입 처리 중…');const j=await signUp(email(),pw());if(j.access_token)d.close();else msg('가입 확인 메일을 보냈습니다. 메일에서 확인한 뒤 이 화면에서 로그인해 주세요.')}catch(e){msg(e.message,true)}};
  }
  d.querySelector('#syncClose').onclick=()=>d.close();d.showModal();
}

const esc=(s='')=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

const BIBLE_BOOKS={
'창세기':1,'창':1,'출애굽기':2,'출':2,'레위기':3,'레':3,'민수기':4,'민':4,'신명기':5,'신':5,
'여호수아':6,'수':6,'사사기':7,'삿':7,'룻기':8,'룻':8,'사무엘상':9,'사무엘 전서':9,'삼상':9,'사무엘하':10,'사무엘 후서':10,'삼하':10,
'열왕기상':11,'왕상':11,'열왕기하':12,'왕하':12,'역대기상':13,'대상':13,'역대기하':14,'대하':14,'에스라':15,'라':15,
'느헤미야':16,'느':16,'에스더':17,'더':17,'욥기':18,'욥':18,'시편':19,'시':19,'잠언':20,'잠':20,'전도서':21,'전':21,
'아가':22,'아':22,'이사야':23,'사':23,'예레미야':24,'렘':24,'애가':25,'애':25,'에스겔':26,'겔':26,'다니엘':27,'단':27,
'호세아':28,'호':28,'요엘':29,'욜':29,'아모스':30,'암':30,'오바댜':31,'옵':31,'요나':32,'욘':32,'미가':33,'미':33,
'나훔':34,'나':34,'하박국':35,'합':35,'스바냐':36,'습':36,'학개':37,'학':37,'스가랴':38,'슥':38,'말라기':39,'말':39,
'마태복음':40,'마태':40,'마':40,'마가복음':41,'마가':41,'막':41,'누가복음':42,'누가':42,'눅':42,'요한복음':43,'요한':43,'요':43,
'사도행전':44,'행':44,'로마서':45,'롬':45,'고린도 전서':46,'고린도전서':46,'고전':46,'고린도 후서':47,'고린도후서':47,'고후':47,
'갈라디아서':48,'갈':48,'에베소서':49,'엡':49,'빌립보서':50,'빌':50,'골로새서':51,'골':51,
'데살로니가 전서':52,'데살로니가전서':52,'살전':52,'데살로니가 후서':53,'데살로니가후서':53,'살후':53,
'디모데 전서':54,'디모데전서':54,'딤전':54,'디모데 후서':55,'디모데후서':55,'딤후':55,'디도서':56,'딛':56,'빌레몬서':57,'몬':57,
'히브리서':58,'히':58,'야고보서':59,'약':59,'베드로 전서':60,'베드로전서':60,'벧전':60,'베드로 후서':61,'베드로후서':61,'벧후':61,
'요한 1서':62,'요한1서':62,'요일':62,'요한 2서':63,'요한2서':63,'요이':63,'요한 3서':64,'요한3서':64,'요삼':64,
'유다서':65,'유':65,'요한 계시록':66,'계시록':66,'계':66
};
function bibleFinder(ref){
  const s=String(ref||'').trim();
  if(!s)return '';
  const names=Object.keys(BIBLE_BOOKS).sort((a,b)=>b.length-a.length);
  const name=names.find(n=>s.startsWith(n));
  if(!name)return '';
  const rest=s.slice(name.length).trim();
  const m=rest.match(/^(\d+)(?::(\d+)(?:\s*[-–]\s*(\d+)|\s*,\s*(\d+))?)?/);
  if(!m)return '';
  const book=String(BIBLE_BOOKS[name]).padStart(2,'0');
  const ch=String(Number(m[1])).padStart(3,'0');
  const v1=m[2]?String(Number(m[2])).padStart(3,'0'):'000';
  let code=book+ch+v1;
  const v2=m[3]||m[4];
  if(v2)code+='-'+book+ch+String(Number(v2)).padStart(3,'0');
  return 'https://www.jw.org/finder?pub=nwtsty&bible='+code+'&wtlocale=KO&srcid=share';
}
function jwLibraryUrl(url){
  if(!url)return '';
  try{
    const u=new URL(url,location.href);
    if(u.hostname==='www.jw.org'&&(u.pathname==='/finder'||u.pathname==='/open'))return u.href;
    const bible=u.searchParams.get('bible'),docid=u.searchParams.get('docid'),pub=u.searchParams.get('pub'),lank=u.searchParams.get('lank');
    if(bible)return 'https://www.jw.org/finder?pub=nwtsty&bible='+encodeURIComponent(bible)+'&wtlocale=KO&srcid=share';
    if(docid)return 'https://www.jw.org/finder?wtlocale=KO&docid='+encodeURIComponent(docid)+'&srcid=share';
    if(lank)return 'https://www.jw.org/open?lank='+encodeURIComponent(lank)+'&wtlocale=KO';
    if(pub)return 'https://www.jw.org/finder?wtlocale=KO&pub='+encodeURIComponent(pub)+'&srcid=share';
    if(u.hostname.includes('wol.jw.org')){
      let m=u.pathname.match(/\/d\/r\d+\/lp-ko\/(\d+)/);
      if(m)return 'https://www.jw.org/finder?wtlocale=KO&docid='+m[1]+'&srcid=share';
      m=u.pathname.match(/\/publication\/r\d+\/lp-ko\/([^/]+)/);
      if(m)return 'https://www.jw.org/finder?wtlocale=KO&pub='+encodeURIComponent(m[1])+'&srcid=share';
    }
    return u.href;
  }catch{return url}
}
function scriptureHtml(ref){
  const href=bibleFinder(ref);
  return href?'<a class="scriptureLink" href="'+href+'">'+esc(ref)+' ↗</a>':esc(ref);
}


function loadState(){
  let st={custom:[],overrides:{},deleted:[],favorites:{},categories:[],hiddenCategories:[]};
  try{Object.assign(st,JSON.parse(localStorage.getItem(STATE_KEY)||'{}'))}catch{}
  st.custom=Array.isArray(st.custom)?st.custom:[];
  st.overrides=st.overrides||{};
  st.deleted=Array.isArray(st.deleted)?st.deleted:[];
  st.favorites=st.favorites||{};
  st.categories=Array.isArray(st.categories)?st.categories:[];
  st.hiddenCategories=Array.isArray(st.hiddenCategories)?st.hiddenCategories:[];
  if(!localStorage.getItem('personalStudyRepairV37')){
    st.deleted=[];
    st.hiddenCategories=[];
    localStorage.setItem('personalStudyRepairV37','1');
    localStorage.setItem(STATE_KEY,JSON.stringify(st));
  }
  if(!localStorage.getItem(STATE_KEY)){
    try{
      const old=JSON.parse(localStorage.getItem(OLD_KEY)||'[]');
      st.custom=old.filter(x=>!BUILTIN.has(x.id));
      for(const x of old){if(BUILTIN.has(x.id)&&x.favorite)st.favorites[x.id]=true}
    }catch{}
    localStorage.setItem(STATE_KEY,JSON.stringify(st));
    if(!isStateEmpty(st))localStorage.setItem(DIRTY_KEY,'1');
  }
  return st;
}
let state=loadState();
function getCategories(includeHidden=false){
  const hidden=new Set(state.hiddenCategories||[]);
  const seeded=[...new Set([...SEED,...weeklySeed].map(x=>x.category).filter(Boolean))];
  const all=[...new Set([...BASE_CATS,...seeded,...(state.categories||[])])].filter(x=>x&&x!==FAVORITES_CAT);
  const visible=includeHidden?all:all.filter(x=>!hidden.has(x));
  return [...visible,FAVORITES_CAT];
}
function categoryExists(name){return getCategories(true).includes(name)}
function buildData(){
  const deleted=new Set(state.deleted||[]);
  const built=[...SEED,...weeklySeed].filter(x=>!deleted.has(x.id)).map(s=>({...s,...(state.overrides?.[s.id]||{}),favorite:!!state.favorites?.[s.id]}));
  const custom=(state.custom||[]).map(x=>({...x,favorite:!!x.favorite}));
  return [...built,...custom];
}
let data=buildData(),tab='개인연구',sub='전체',editId=null;

function persist(){
  localStorage.setItem(STATE_KEY,JSON.stringify(state));
  data=buildData();
  markDirty();
}
function formatContent(v){
  const s=String(v||'').replace(/\\n/g,'\n');
  return s.split(/\n\s*\n/).map(p=>'<p class="para">'+esc(p).replace(/\n/g,'<br>')+'</p>').join('');
}
function weeklyListItem(item){
  if(item&&typeof item==='object'){
    const text=item.text||item.point||'';
    const scripture=item.scripture||'';
    const scripturePoint=item.scripturePoint||item.note||'';
    return '<li><div class="weeklyItemText">'+esc(text)+'</div>'+(scripture?'<div class="weeklyItemScripture"><span class="weeklyItemScriptureLabel">연결 성구</span>'+weeklyResearchRefHtml(scripture)+(scripturePoint?'<span class="weeklyScripturePoint">'+esc(scripturePoint)+'</span>':'')+'</div>':'')+'</li>';
  }
  return '<li><div class="weeklyItemText">'+esc(item)+'</div></li>';
}
function weeklyListBlock(title,items,kind){
  if(!Array.isArray(items)||!items.length)return '';
  return '<div class="weeklyInsight '+kind+'"><div class="weeklyInsightTitle">'+esc(title)+'</div><ul>'+items.map(weeklyListItem).join('')+'</ul></div>';
}
function weeklyStudyBlockHtml(block,index){
  if(!block||typeof block!=='object')return '';
  const points=Array.isArray(block.points)?block.points:[];
  return '<div class="weeklyStudyBlock"><div class="weeklyStudyMeta">'+(block.label?'<span class="weeklyStudyLabel">'+esc(block.label)+'</span>':'')+(block.scripture?'<span class="weeklyStudyScripture">'+weeklyResearchRefHtml(block.scripture)+'</span>':'')+'</div>'+(block.title?'<h4>'+esc(block.title)+'</h4>':'')+(block.focus?'<div class="weeklyStudyFocus"><b>'+esc(block.focusLabel||'자료를 살펴보는 방향')+'</b><p>'+esc(block.focus)+'</p></div>':'')+(points.length?'<ul class="weeklyStudyPoints">'+points.map(weeklyListItem).join('')+'</ul>':'')+weeklyResearchResourcesHtml(block.resources)+'</div>';
}
function weeklyStudyBlocksHtml(blocks){
  if(!Array.isArray(blocks)||!blocks.length)return '';
  return '<div class="weeklyStudyBlocks">'+blocks.map(weeklyStudyBlockHtml).join('')+'</div>';
}
function weeklyResourceHtml(r){
  return '<a class="weeklyResource" target="_blank" rel="noopener" href="'+esc(jwLibraryUrl(r.url||''))+'"><span><b>'+esc(r.title||'공식 자료')+'</b>'+(r.note?'<small>'+esc(r.note)+'</small>':'')+'</span><em>열기 ↗</em></a>';
}
function weeklyResearchResourcesHtml(resources){
  if(!Array.isArray(resources)||!resources.length)return '';
  return '<div class="weeklyResearchSources"><div class="weeklyResearchSourceTitle">함께 읽을 공식 자료</div><div class="weeklyResources">'+resources.map(weeklyResourceHtml).join('')+'</div></div>';
}
function weeklyResearchRefHtml(ref){
  const value=String(ref||'');
  const chapterRange=value.match(/^(.+?)\s+(\d+)[–-](\d+)장$/);
  if(chapterRange&&Number(chapterRange[3])-Number(chapterRange[2])<=5){
    const chapters=[];
    for(let c=Number(chapterRange[2]);c<=Number(chapterRange[3]);c++)chapters.push(weeklyResearchRefHtml(chapterRange[1]+' '+c+'장'));
    if(chapters.length)return chapters.join(' · ');
  }
  const disjoint=value.match(/^([^:]+ \d+):(\d+(?:\s*,\s*\d+)+)$/);
  if(disjoint)return disjoint[2].split(',').map(v=>weeklyResearchRefHtml(disjoint[1]+':'+v.trim())).join(' · ');
  const href=bibleFinder(value);
  return href?'<a class="scriptureLink" target="_blank" rel="noopener" href="'+esc(href)+'">'+esc(ref)+' ↗</a>':esc(ref);
}
function weeklyResearchVersesHtml(verses,heading){
  if(!Array.isArray(verses)||!verses.length)return '';
  const rows=verses.map(v=>'<li class="weeklyResearchVerse"><div class="weeklyResearchVerseRef">'+weeklyResearchRefHtml(v.ref||'')+'</div><p><b>문맥과 요점</b> '+esc(v.meaning||'')+'</p><p><b>질문·주제와의 연결</b> '+esc(v.role||'')+'</p></li>').join('');
  return '<div class="weeklyResearchVerseGroup"><div class="weeklyResearchSourceTitle">'+esc(heading)+'</div><ul>'+rows+'</ul></div>';
}
function weeklyParagraphStudyHtml(questions){
  if(!Array.isArray(questions)||!questions.length)return '';
  const cards=questions.map(q=>{
    const paragraphs=Array.isArray(q.paragraphs)?q.paragraphs:[];
    const body=paragraphs.map(p=>{
      const hasCitations=Array.isArray(p.verses)&&p.verses.length>0;
      return '<div class="weeklyResearchParagraph" data-paragraph="'+esc(p.num)+'">'+(paragraphs.length>1?'<h5>'+esc(p.num)+'항</h5>':'')+(p.topic?'<p class="weeklyResearchFocus">'+esc(p.topic)+'</p>':'')+(hasCitations?weeklyResearchVersesHtml(p.verses,'이 항에서 직접 인용한 성구'):'<p class="weeklyResearchNote">이 항에는 직접 인용된 성구가 없습니다.</p>')+weeklyResearchVersesHtml(p.supplemental,'참고 성구 · 이 항의 직접 인용 아님')+'</div>';
    }).join('');
    const heading=esc(q.num)+'항 · '+esc(q.prompt);
    return '<div class="weeklyResearchCard weeklyWatchQuestion"><div class="weeklyResearchEyebrow">항 질문의 초점</div><h4>'+heading+'</h4>'+body+weeklyResearchVersesHtml(q.contextVerses,'함께 보는 기사 속 네모의 성구 · 본문과 별도')+(q.connection?'<div class="weeklyResearchConnection"><b>성구와 항을 함께 읽는 방향</b><p>'+esc(q.connection)+'</p></div>':'')+weeklyResearchResourcesHtml(q.resources)+'</div>';
  }).join('');
  return '<div class="weeklyResearchStack">'+cards+'</div>';
}
function weeklyCongregationStudyHtml(study){
  if(!study||typeof study!=='object')return '';
  const groups=[
    {heading:'지정 범위 먼저 보기',key:'context',kind:'range'},
    {heading:'본문 문단별 근거 자료',key:'body',kind:'paragraph'},
    {heading:'책의 질문별 참고 자료',key:'questions',kind:'question'}
  ];
  return '<div class="weeklyResearchStack">'+groups.map(g=>{
    const blocks=study[g.key];
    if(!Array.isArray(blocks)||!blocks.length)return '';
    const cards=blocks.map(b=>{
      const refs=Array.isArray(b.references)?b.references:[];
      const notes=refs.length?'<ul class="weeklyResearchEvidence">'+refs.map(r=>'<li>'+weeklyResearchRefHtml(r.ref||'')+'<p>'+esc(r.detail||'')+'</p></li>').join('')+'</ul>':'';
      const label=g.kind==='paragraph'?'본문 '+esc(b.num)+'문단':esc(b.num);
      return '<div class="weeklyResearchCard weeklyCongregationCard" data-study-kind="'+g.kind+'"><div class="weeklyResearchEyebrow">'+label+'</div><h5>'+esc(b.prompt)+'</h5><p class="weeklyResearchFocus">'+esc(b.focus)+'</p>'+notes+weeklyResearchResourcesHtml(b.resources)+'</div>';
    }).join('');
    return '<div class="weeklyResearchGroup"><h4>'+g.heading+'</h4><div class="weeklyResearchStack">'+cards+'</div></div>';
  }).join('')+'</div>';
}
function weeklyRecapHtml(items){
  if(!Array.isArray(items)||!items.length)return '';
  return '<ul class="weeklyResearchEvidence weeklyResearchRecap">'+items.map(r=>'<li><b>'+esc(r.meaning)+'</b> '+weeklyResearchRefHtml(r.ref||'')+'<p>'+esc(r.role)+'</p></li>').join('')+'</ul>';
}
function weeklyMeetingHtml(x){
  const sections=Array.isArray(x.sections)?x.sections:[];
  return '<article class="weeklyDoc" data-week-start="'+esc(x.weekStart)+'"><div class="weeklyDocHead"><div class="weeklyWeek">'+esc(x.weekLabel||x.subcategory||'이번 주')+'</div><h2>'+esc(x.title)+'</h2>'+(x.scripture?'<div class="scripture">'+weeklyResearchRefHtml(x.scripture)+'</div>':'')+(x.intro?'<p>'+esc(x.intro)+'</p>':'')+(x.source?'<a class="weeklyMainLink" target="_blank" rel="noopener" href="'+esc(jwLibraryUrl(x.source))+'">공식 원문 열기 ↗</a>':'')+'</div>'+sections.map((section,index)=>'<section class="weeklySection"><div class="weeklySectionNo">'+String(index+1).padStart(2,'0')+'</div><div class="weeklySectionBody"><h3>'+esc(section.title||'')+'</h3>'+(section.program?'<div class="weeklyProgram">'+formatContent(section.program)+'</div>':'')+(section.summary?'<div class="weeklySummary"><div class="weeklyInsightTitle">'+esc(section.summaryLabel||'배경과 내용의 흐름')+'</div>'+formatContent(section.summary)+'</div>':'')+weeklyStudyBlocksHtml(section.studyBlocks)+weeklyCongregationStudyHtml(section.congregationStudy)+weeklyParagraphStudyHtml(section.paragraphStudy)+weeklyRecapHtml(section.recap)+weeklyListBlock('더 깊이 살펴볼 점',section.insights,'deeper')+weeklyListBlock('다양한 교훈',section.lessons,'lesson')+weeklyListBlock('적용할 수 있는 방향',section.applications,'apply')+(section.resources?.length?'<details class="weeklySources"><summary>근거가 된 공식 자료 '+section.resources.length+'개</summary><div class="weeklyResources">'+section.resources.map(weeklyResourceHtml).join('')+'</div></details>':'')+'</div></section>').join('')+'</article>';
}
function meetingMonday(now=new Date()){
  const parts=new Intl.DateTimeFormat('en',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(now);
  const num=type=>Number(parts.find(p=>p.type===type)?.value);
  const date=new Date(Date.UTC(num('year'),num('month')-1,num('day')));
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
}
function officialWeeklyUrl(monday){
  const thursday=new Date(monday+'T12:00:00Z');
  thursday.setUTCDate(thursday.getUTCDate()+3);
  const year=thursday.getUTCFullYear();
  const week=Math.floor((thursday-Date.UTC(year,0,1))/604800000)+1;
  return 'https://wol.jw.org/ko/wol/meetings/r8/lp-ko/'+year+'/'+String(week).padStart(2,'0');
}
function currentWeekSource(source){
  try {
    const u=new URL(source);
    return u.protocol==='https:'&&u.hostname==='wol.jw.org'&&u.pathname.startsWith('/ko/wol/');
  }catch{return false}
}
function weeklyFeedValid(feed){
  if(feed?.schemaVersion!==1||typeof feed.weekStart!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(feed.weekStart))return false;
  const parsed=new Date(feed.weekStart+'T12:00:00Z');
  if(Number.isNaN(+parsed)||parsed.getUTCDay()!==1||parsed.toISOString().slice(0,10)!==feed.weekStart)return false;
  return Array.isArray(feed.meetings)&&feed.meetings.length===WEEKLY_TYPES.length&&new Set(feed.meetings.map(x=>x?.id)).size===2&&WEEKLY_TYPES.every(type=>feed.meetings.some(x=>x?.weekly===true&&x.weekStart===feed.weekStart&&x.meetingType===type&&x.category==='집회준비'&&typeof x.id==='string'&&typeof x.title==='string'&&typeof x.weekLabel==='string'&&currentWeekSource(x.source)&&Array.isArray(x.sections)&&x.sections.length>0));
}
function applyWeeklyFeed(feed){
  if(!weeklyFeedValid(feed))return false;
  const latest=weeklySeed.reduce((max,x)=>x.weekStart>max?x.weekStart:max,'');
  if(feed.weekStart<latest)return false;
  const unchanged=feed.meetings.every(m=>weeklySeed.some(p=>p.id===m.id&&JSON.stringify(p)===JSON.stringify(m)));
  if(unchanged)return false;
  const previous=weeklySeed.map(x=>x.weekStart).filter(x=>x<feed.weekStart).sort().at(-1);
  weeklySeed=[...feed.meetings,...weeklySeed.filter(x=>x.weekStart===previous)];
  for(const entry of weeklySeed)BUILTIN.add(entry.id);
  data=buildData();
  return true;
}
function restoreWeeklyFeed(){
  try{applyWeeklyFeed(JSON.parse(localStorage.getItem(WEEKLY_FALLBACK_KEY)||'null'));}catch{}
}
function refreshWeeklyFeed({force=false}={}){
  if(weeklyFeedCheck)return weeklyFeedCheck;
  if(!force&&Date.now()-weeklyFeedLoadedAt<WEEKLY_REFRESH_MS)return Promise.resolve();
  const controller=new AbortController();
  const timer=window.setTimeout(()=>controller.abort(),8500);
  weeklyFeedCheck=(async()=>{
    try {
      const response=await fetch(WEEKLY_URL,{cache:'no-store',signal:controller.signal});
      if(!response.ok)return;
      const feed=await response.json();
      if(!weeklyFeedValid(feed))return;
      const latest=weeklySeed.reduce((max,x)=>x.weekStart>max?x.weekStart:max,'');
      if(feed.weekStart<latest)return;
      weeklyFeedLoadedAt=Date.now();
      const changed=applyWeeklyFeed(feed);
      try{localStorage.setItem(WEEKLY_FALLBACK_KEY,JSON.stringify(feed));}catch{}
      if(tab==='집회준비'&&(changed||!$('#list').querySelector('.weeklyDoc')))render();
    }catch{
      // Keep the most recently verified feed when the network is unavailable.
    }finally{
      window.clearTimeout(timer);
      weeklyFeedCheck=null;
    }
  })();
  return weeklyFeedCheck;
}
function renderWeeklyPrep(base,q){
  const weekly=base.filter(x=>x.weekly===true);
  if(!WEEKLY_TYPES.includes(sub))sub=WEEKLY_TYPES[0];
  $('#subcats').innerHTML=WEEKLY_TYPES.map(type=>'<button class="chip '+(sub===type?'active':'')+'" data-sub="'+esc(type)+'">'+esc(type)+'</button>').join('');
  const monday=meetingMonday();
  const byType=weekly.filter(x=>x.meetingType===sub&&x.weekStart<=monday).sort((a,b)=>String(b.weekStart||'').localeCompare(String(a.weekStart||'')));
  const shown=byType[0];
  const readOfficial='<a class="weeklyOfficialWeek" href="'+esc(officialWeeklyUrl(monday))+'" target="_blank" rel="noopener">이번 주 공식 교재와 파수대 열기 ↗</a>';
  if(!shown){
    $('#list').innerHTML='<div class="weeklyNotice"><b>이번 주 자료를 확인하고 있습니다</b>'+readOfficial+'</div>';
    return;
  }
  const isCurrent=shown.weekStart===monday;
  const info=sub==='파수대 연구'?'각 항의 인용 성구와 질문의 연결을 살펴보세요.':'성경 읽기 범위와 프로그램별 요점·질문을 따라 깊이 살펴보세요.';
  const notice=isCurrent?'<b>이번 주 깊이 연구 자료</b><span>'+esc(info)+'</span>':'<b>이번 주 자료는 아직 게시되지 않았습니다.</b><span>아래는 마지막으로 게시된 '+esc(shown.weekLabel)+' 자료입니다. '+readOfficial+'</span>';
  const heading='<div class="weeklyNotice">'+notice+'</div>';
  const matching=!q||JSON.stringify(shown).toLowerCase().includes(q);
  $('#list').innerHTML=heading+(matching?weeklyMeetingHtml(shown):'<div class="empty">검색 결과가 없습니다.</div>');
}
function card(x){
  return '<article class="card compact" data-open="'+x.id+'"><div class="cardTop"><div><div class="meta">'+esc(x.subcategory)+'</div><h3>'+esc(x.title)+'</h3>'+(x.scripture?'<div class="scripture">'+scriptureHtml(x.scripture)+'</div>':'')+'</div><span>'+(x.favorite?'⭐':'')+'</span></div><div class="cardActions"><button class="fav" data-fav="'+x.id+'">'+(x.favorite?'즐겨찾기 해제':'☆ 즐겨찾기')+'</button><button data-edit="'+x.id+'">수정</button><button class="danger" data-del="'+x.id+'">삭제</button></div></article>';
}
function render(){
  const cats=getCategories();
  if(!cats.includes(tab))tab=cats.find(x=>x!==FAVORITES_CAT)||FAVORITES_CAT;
  $('#tabs').innerHTML=cats.map(c=>'<button class="'+(tab===c?'active':'')+'" data-tab="'+esc(c)+'">'+esc(c)+'</button>').join('');
  let base=tab===FAVORITES_CAT?data.filter(x=>x.favorite):data.filter(x=>x.category===tab);
  const q=$('#search').value.trim().toLowerCase();
  if(tab==='집회준비'){renderWeeklyPrep(base,q);return}
  const subs=['전체',...new Set(base.map(x=>x.subcategory).filter(Boolean))];
  if(!subs.includes(sub))sub='전체';
  $('#subcats').innerHTML=subs.map(s=>'<button class="chip '+(sub===s?'active':'')+'" data-sub="'+esc(s)+'">'+esc(s)+'</button>').join('');
  const rows=base.filter(x=>(sub==='전체'||x.subcategory===sub)&&(!q||[x.title,x.scripture,x.content,x.application,(x.keywords||[]).join(' ')].join(' ').toLowerCase().includes(q)));
  $('#list').innerHTML=rows.length?rows.map(card).join(''):'<div class="empty">해당 자료가 없습니다.<br>＋ 새 자료로 직접 추가할 수 있습니다.</div>';
}
function openDetail(x){
  if(!x)return;
  let d=$('#detail');
  if(!d){d=document.createElement('dialog');d.id='detail';document.body.appendChild(d)}
  d.classList.toggle('fullscreenDialog',x.category==='평일 집회 사회');
  d.innerHTML='<div class="detailWrap"><button class="detailClose" aria-label="닫기">✕</button><div class="meta">'+esc(x.category)+' · '+esc(x.subcategory)+'</div><h2>'+esc(x.title)+'</h2>'+(x.scripture?'<div class="scripture">'+scriptureHtml(x.scripture)+'</div>':'')+'<div class="detailBody">'+formatContent(x.content)+'</div>'+(x.application?'<div class="detailApply"><b>적용:</b> '+esc(x.application)+'</div>':'')+'<div class="tags">'+(x.keywords||[]).map(k=>'<span class="tag">#'+esc(k)+'</span>').join('')+'</div>'+(x.source?'<p><a target="_blank" rel="noopener" href="'+esc(jwLibraryUrl(x.source))+'">JW Library로 열기 ↗</a></p>':'')+'</div>';
  d.querySelector('.detailClose').onclick=()=>d.close();
  d.showModal();
}
function openEditor(x=null){
  editId=x?.id||null;
  $('#formTitle').textContent=x?'자료 수정':'새 자료';
  $('#category').innerHTML=getCategories().filter(c=>c!==FAVORITES_CAT).map(c=>'<option>'+esc(c)+'</option>').join('');
  $('#category').value=x?.category||(tab===FAVORITES_CAT?(getCategories().find(c=>c!==FAVORITES_CAT)||'개인연구'):tab);
  for(const k of ['subcategory','title','scripture','content','application','source'])$('#'+k).value=x?.[k]||'';
  $('#keywords').value=(x?.keywords||[]).join(', ');
  const full=(x?.category==='평일 집회 사회'||(!x&&tab==='평일 집회 사회'));
  $('#editor').classList.toggle('fullscreenDialog',full);
  $('#content').classList.toggle('meetingEditorArea',full);
  $('#application').classList.toggle('meetingEditorSmall',full);
  $('#editor').showModal();
}
function setFavorite(id){
  if(BUILTIN.has(id))state.favorites[id]=!state.favorites[id];
  else{const x=state.custom.find(v=>v.id===id);if(x)x.favorite=!x.favorite}
  persist();render();
}
function removeItem(id){
  if(BUILTIN.has(id)){if(!state.deleted.includes(id))state.deleted.push(id);delete state.overrides[id];delete state.favorites[id]}
  else state.custom=state.custom.filter(x=>x.id!==id);
  persist();render();
}

function addCategory(name){
  name=String(name||'').trim();
  if(!name)return '대주제 이름을 입력해 주세요.';
  if(name===FAVORITES_CAT)return '즐겨찾기는 기본 메뉴라 사용할 수 없는 이름입니다.';
  if(categoryExists(name))return '이미 있는 대주제입니다.';
  state.categories.push(name);
  state.hiddenCategories=state.hiddenCategories.filter(x=>x!==name);
  persist();tab=name;sub='전체';render();return '';
}
function deleteCategory(name){
  if(BASE_CATS.includes(name)){
    if(!confirm('기본 대주제 “'+name+'”를 숨길까요?\n자료는 삭제되지 않으며 나중에 다시 표시할 수 있습니다.'))return;
    if(!state.hiddenCategories.includes(name))state.hiddenCategories.push(name);
  }else{
    const count=(state.custom||[]).filter(x=>x.category===name).length;
    const msg=count?('“'+name+'” 대주제와 그 안의 사용자 추가 자료 '+count+'개를 삭제할까요?'):('“'+name+'” 대주제를 삭제할까요?');
    if(!confirm(msg))return;
    state.categories=state.categories.filter(x=>x!==name);
    state.custom=state.custom.filter(x=>x.category!==name);
    for(const [id,ov] of Object.entries(state.overrides||{})){
      if(ov?.category===name){
        const base=[...SEED,...weeklySeed].find(x=>x.id===id);
        if(base)state.overrides[id]={...ov,category:base.category};
      }
    }
  }
  if(tab===name)tab=getCategories().find(x=>x!==FAVORITES_CAT)||FAVORITES_CAT;
  persist();render();openCategoryManager();
}
function restoreCategory(name){
  state.hiddenCategories=state.hiddenCategories.filter(x=>x!==name);
  persist();render();openCategoryManager();
}
function openCategoryManager(){
  let d=$('#categoryManager');if(!d){d=document.createElement('dialog');d.id='categoryManager';document.body.appendChild(d)}
  const hidden=new Set(state.hiddenCategories||[]);
  const visibleBase=BASE_CATS.filter(x=>!hidden.has(x));
  const hiddenBase=BASE_CATS.filter(x=>hidden.has(x));
  const custom=state.categories||[];
  const row=(name,type)=>'<div class="catRow"><span>'+esc(name)+'</span><button type="button" class="'+(type==='restore'?'ghost':'danger')+'" data-cat-action="'+type+'" data-cat-name="'+esc(name)+'">'+(type==='restore'?'다시 표시':'삭제')+'</button></div>';
  d.innerHTML='<div class="authWrap categoryManage"><h2>대주제 관리</h2><p>새 대주제를 추가하거나 필요 없는 대주제를 정리할 수 있습니다.</p><div class="catAdd"><input id="newCategoryName" placeholder="새 대주제 이름"><button id="categoryAddBtn" type="button">＋ 추가</button></div><div class="catList">'+visibleBase.map(x=>row(x,'delete')).join('')+custom.map(x=>row(x,'delete')).join('')+'</div>'+(hiddenBase.length?'<div class="hiddenCats"><b>숨긴 기본 대주제</b>'+hiddenBase.map(x=>row(x,'restore')).join('')+'</div>':'')+'<button id="categoryClose" class="ghost" type="button">닫기</button></div>';
  d.querySelector('#categoryAddBtn').onclick=()=>{const input=d.querySelector('#newCategoryName');const err=addCategory(input.value);if(err)alert(err);else openCategoryManager()};
  d.querySelector('#newCategoryName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();d.querySelector('#categoryAddBtn').click()}});
  d.querySelectorAll('[data-cat-action]').forEach(b=>b.onclick=()=>{const n=b.dataset.catName;if(b.dataset.catAction==='restore')restoreCategory(n);else deleteCategory(n)});
  d.querySelector('#categoryClose').onclick=()=>d.close();
  if(!d.open)d.showModal();
}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b){const card=e.target.closest('.card');if(card?.dataset.open)openDetail(data.find(v=>v.id===card.dataset.open));return}
  if(b.dataset.tab){tab=b.dataset.tab;sub='전체';render();if(tab==='집회준비')refreshWeeklyFeed({force:true})}
  else if(b.dataset.sub){sub=b.dataset.sub;render()}
  else if(b.dataset.fav)setFavorite(b.dataset.fav);
  else if(b.dataset.edit)openEditor(data.find(v=>v.id===b.dataset.edit));
  else if(b.dataset.del&&confirm('이 자료를 삭제할까요?'))removeItem(b.dataset.del);
});
$('#search').addEventListener('input',render);
$('#addBtn').onclick=()=>openEditor();
$('#categoryManageBtn').onclick=openCategoryManager;
$('#syncBtn').onclick=openSyncDialog;
$('#cancel').onclick=()=>$('#editor').close();
$('#form').onsubmit=e=>{
  e.preventDefault();
  const old=data.find(x=>x.id===editId);
  const obj={id:editId||String(Date.now()),category:$('#category').value,subcategory:$('#subcategory').value.trim(),title:$('#title').value.trim(),scripture:$('#scripture').value.trim(),content:$('#content').value.trim(),application:$('#application').value.trim(),keywords:$('#keywords').value.split(',').map(x=>x.trim()).filter(Boolean),source:$('#source').value.trim(),favorite:old?.favorite||false};
  if(editId&&BUILTIN.has(editId)){
    const base=[...SEED,...weeklySeed].find(x=>x.id===editId)||{};
    state.overrides[editId]={...obj};
    if(obj.favorite)state.favorites[editId]=true;else delete state.favorites[editId];
  }else if(editId){
    state.custom=state.custom.map(x=>x.id===editId?obj:x);
  }else{
    state.custom.unshift(obj);
  }
  persist();$('#editor').close();tab=obj.category;sub='전체';render();
};
let deferred;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;$('#installBtn').hidden=false});
$('#installBtn').onclick=async()=>{if(deferred){deferred.prompt();await deferred.userChoice;deferred=null;$('#installBtn').hidden=true}};
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js?v=54',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{});}
restoreWeeklyFeed();
render();
refreshWeeklyFeed();
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&tab==='집회준비'){render();refreshWeeklyFeed({force:true});}});
window.setInterval(()=>{
  if(document.visibilityState==='visible'&&tab==='집회준비'){
    const shownWeek=$('.weeklyDoc')?.dataset.weekStart;
    if(shownWeek&&shownWeek!==meetingMonday()&&!$('.weeklyOfficialWeek'))render();
    refreshWeeklyFeed();
  }
},WEEKLY_REFRESH_MS);
if(authSession){setSyncButton('로그인됨');syncNow(true)}else{setSyncButton('동기화')}
window.addEventListener('online',()=>{refreshWeeklyFeed({force:true});if(authSession)syncNow(false)});
