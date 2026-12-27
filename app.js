(function(){
"use strict";
const {types,check,keyOf,isPost,dueOf,formatTime,detail}=KuAlerts;
const $=id=>document.getElementById(id);
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const icons={
  video:'<rect x="2" y="4" width="20" height="16" rx="4"/><path d="m10 9 5 3-5 3Z" fill="currentColor"/>',
  assignment:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm0 0v6h6M8 12h8M8 16h5"/>',
  board:'<path d="M2 8V6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8Zm1 3h18"/>',
  notice:'<path d="M3 9h5l12-5v16L8 15H3zm5 0v6m-3 0 2 6h4l-2-6"/>',
  quiz:'<circle cx="12" cy="12" r="10"/><path d="M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3v.1"/>',
  up:'<path d="M6 18 18 6M7 6h11v11"/>',
  refresh:'<path d="M20 6v5h-5M4 18v-5h5M4.4 9A8 8 0 0 1 20 11M4 13a8 8 0 0 0 15.6 2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  double:'<path d="m1 12 5 5L16 6m-5 10 2 2L23 7"/>',
  reset:'<path d="M3 5v6h6M3 10a9 9 0 1 1 2 8"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M4 16c-1 0-2-1-2-2V4c0-1 1-2 2-2h10c1 0 2 1 2 2"/>',
  chat:'<path d="M21 14a4 4 0 0 1-4 4h-7l-6 4v-5a4 4 0 0 1-2-3V7a4 4 0 0 1 4-4h11a4 4 0 0 1 4 4zm-14-4h.1m4.4 0h.1m4.4 0h.1"/>'
};
icons.event=icons.clock;
const icon=k=>`<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">${icons[k]}</svg></i>`;
document.querySelectorAll("[data-icon]").forEach(el=>el.innerHTML=icon(el.dataset.icon));
const {day,minute,fromInput,post,row,parseText,parseICS}=Plan;
const key='eoheung.web.v2', modal=$('modal'),categories={all:'전체',...types};
const timeLabel=k=>post(k)?'게시 시각':k==='event'?'수업 일시':k==='video'?'출석 인정 마감':'마감 시각';
const now=()=>Date.now(),hr=3600000,stamp=x=>x.posted??dueOf(x);
let view='campus',filter='all',limit=25,showOld=false,timer,drafts=[],original=null;
const blank=()=>({items:[],memory:{},events:[],notify:false});
let data=blank(),canStore=true;
try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&Array.isArray(saved.items)&&Array.isArray(saved.events))data=Campus.pruneRetired(saved);}catch{canStore=false}
const toast=txt=>{clearTimeout(timer);$('toast').textContent=txt;$('toast').className='show';timer=setTimeout(()=>$('toast').className='',3400)};
const persist=()=>{try{localStorage.setItem(key,JSON.stringify(data));return true}catch{canStore=false;toast('저장 공간이 부족해요. 이 탭에서만 유지돼요.');return false}};
const button=(action,text,ico='',cls='quiet',extra='')=>`<button class="${cls}" data-act="${action}" ${extra}>${ico?icon(ico):''}${text}</button>`;
const notifyOK=()=>window.isSecureContext&&'Notification'in window&&Notification.permission==='granted';
const remaining=x=>Math.ceil((dueOf(x)-now())/60000);
const late=x=>!post(x.kind)&&dueOf(x)!=null&&dueOf(x)<=now()&&!x.done;
const status=x=>{
 if(x.done)return '완료';
 if(post(x.kind))return x.kind==='notice'?'공지':'게시글';
 if(x.required===false)return '출결 제외';
 if(dueOf(x)==null)return '기한 미정';
 if(late(x))return x.kind==='event'?'지난 일정':'마감 지남';
 let n=remaining(x);
 return n<60?Math.max(1,n)+'분 남음':n<2880?Math.floor(n/60)+'시간 남음':Math.floor(n/1440)+'일 남음';
};
function receive(rows){
 const events=rows.map(row=>({id:keyOf(row),row,reason:'새 학교 공지',at:now(),read:false}));
 data.events=[...events,...data.events].slice(0,300);
 if(data.notify&&notifyOK()){
   try{new Notification(rows[0].course+' · 새 공지 '+rows.length+'건',{body:rows[0].title,tag:'school-news'})}catch{data.notify=false}
 }
 persist();render();
}
const campus=Campus.install({$,esc,icon,get:()=>data,persist,toast,receive});
const brief=Brief.install({$,button,dialog,esc,modal,get:()=>data,
  save:x=>{data.items.push(x);update(!!x.sample)},
  showTasks:()=>{modal.close();view='tasks';filter='all';limit=25;showOld=true;render()}
});
const ku=KuLink.install({$,esc,icon,button,dialog,modal,brief,get:()=>data,persist,render,commit:({added,changed,older})=>{
  modal.close();view='tasks';filter='all';limit=25;showOld=false;
  const n=update();
  toast('추가 '+added+'건 · 변경 '+changed+'건 · 알림 '+n+'건'+(older?' · 이전 기록 '+older+'건 제외':''));
}});
const visibleItems=()=>data.items.filter(x=>!x.kuNonVideo);
function update(silent=false){
 const result=check(visibleItems(),data.memory);
 data.memory=result.state;
 const events=result.events.map(e=>({...e,row:{...e.row},read:false,n:crypto.randomUUID?.()||String(Math.random())}));
 data.events=[...events,...data.events].slice(0,300);
 if(events.length&&data.notify&&notifyOK()&&!silent){
   const e=events[0];try{new Notification('수업 알림 · '+e.reason+(events.length>1?' 외 '+(events.length-1)+'건':''),{body:e.row.course+' · '+e.row.title+'\n'+detail(e.row),tag:'ku-due'})}catch{data.notify=false}
 }
 persist();render();return events.length;
}
function example(){
 const batch=[row('5주차 온라인 강의','인지심리학','video',now()+2*hr,{duration:'32:15'}),row('그래프 탐색 실습','자료구조','assignment',now()+6*hr),row('중간고사 연습문제 해설','선형대수','board',now()-15*60000),row('6주차 복습 퀴즈','자료구조','quiz',now()+32*hr),row('다음 수업 강의실 변경','경제학원론','notice',now()-2*hr)];
 const exampleRows=batch.map(x=>({...x,id:'example-'+x.id,sample:true}));
 data.items.push(...exampleRows);
 filter='all';view='tasks';update(true);toast('예시 5개를 추가했어요. 언제든 예시만 지울 수 있어요.');
}
const idx=x=>data.items.indexOf(x);
const section=(title,n)=>`<div class="section">${title}<span>${n}</span></div>`;
function entry(x,e){
 const ispost=post(x.kind),done=x.done;
 const cls=done||late(x)||x.required===false?'dim':ispost?'new':'';
 const article=x.ku&&x.kind==='board';
 const desc=x.school?'학교 공지 · 원문 보기':(post(x.kind)?'등록 '+formatTime(x.posted)+(article?(x.kuBody?' · 본문 저장됨':' · 본문 보기'):''):detail(x));
 return `<article class="entry ${x.kind} ${!e||e.read?'read':''} ${done?'isdone':''}">
    <button class="row" data-act="${e?'event':article?'kuPost':'edit'}" data-i="${e?data.events.indexOf(e):idx(x)}">
    <span class="badge">${icon(x.kind)}</span><span class="content">
    <span class="label"><span class="type">${esc(x.course)} · ${categories[x.kind]}${x.sample?' · 예시':''}</span><span class="pill ${cls}">${esc(e?e.reason:status(x))}</span></span>
    <span class="rowtitle">${esc(x.title)}</span>${article&&!e?ku.preview(x):''}<span class="meta">${esc(e?formatTime(e.at)+' 알림 · ':'')}${esc(e?.previousDue&&e.previousDue!==dueOf(x)?'이전 기한 '+formatTime(e.previousDue)+' · ':'')}${esc(desc)}</span></span></button>
    ${!ispost&&!e?`<div class="bottom">${button('finish',done?'완료 취소':(x.kind==='video'?'시청 완료':x.kind==='quiz'?'응시 완료':x.kind==='event'?'확인 완료':'제출 완료'),'check','action',`data-i="${idx(x)}"`)}</div>`:''}
  </article>`;
}
function render(){
 const all=visibleItems(),events=data.events,unread=events.filter(e=>!e.read).length;
 $('campus').hidden=$('campusBanner').hidden=view!=='campus';
 $('personal').hidden=$('calendarBanner').hidden=view==='campus';
 $('unread').textContent=unread||'';
 document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-pressed',b.dataset.view===view)});
 if(view==='campus'){campus.paint();return}
 const near=all.filter(x=>!x.done&&x.required!==false&&dueOf(x)>now()&&remaining(x)<=1440);
 const archive=all.filter(x=>x.done||late(x)||x.required===false);
 const posts=all.filter(x=>post(x.kind)).sort((a,b)=>b.posted-a.posted);
 const inbox=view==='inbox', empty=all.length===0;
 ku.paint(!inbox&&(filter==='all'||filter==='board'));
 const active=all.filter(x=>!x.done&&!isPost(x)&&!late(x)&&x.required!==false).sort((a,b)=>(dueOf(a)??Infinity)-(dueOf(b)??Infinity));
 $('week').innerHTML=Array.from({length:7},(_,i)=>{
   const time=now()+i*86400000;
   const d=day(time);
   const short='일월화수목금토'[new Date(d).getUTCDay()];
   const due=active.filter(x=>dueOf(x)!=null&&day(dueOf(x))===d).length;
   return `<span class="datecell ${i?'':'today'} ${due?'hasdue':''}" title="${formatTime(time).split(' ').slice(0,2).join(' ')} 일정 ${due}건"><small>${short}</small><strong>${+d.slice(-2)}</strong></span>`;
 }).join('');
 const sample=all.filter(x=>x.sample).length;
 $('mode').textContent=sample===all.length&&sample?'예시 체험':'주간 일정';
 $('stamp').textContent=new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'}).format(now());
 $('title').innerHTML=empty&&!inbox?'놓치기 쉬운 <em>수업 소식</em>':`하루 내 일정 <em>${near.length}건</em>, 안 읽은 알림 <em>${unread}건</em>`;
 $('summary').textContent=empty?'과제부터 출석 영상, 강의자료실 새 글까지 한곳에서 챙겨요.':`남은 일정 ${active.length}개 · 게시글과 공지 ${posts.length}개 · 완료 ${all.filter(x=>x.done).length}개`;
 $('feedname').textContent=inbox?'알림함':empty?'수업 일정 가져오기':'내 일정';
 $('read').style.display=inbox?'inline-flex':'none';$('read').disabled=!unread;$('read').innerHTML=icon('double')+'모두 읽음';
 $('filters').innerHTML=empty?'':Object.entries(categories).map(([k,v])=>button('filter',v,'',filter===k?'active':'',`data-k="${k}" aria-pressed="${filter===k}"`)).join('');
 $('filters').style.display=empty?'none':'flex';
 const accept=x=>filter==='all'||filter===x.kind;
 const display=events.filter(e=>accept(e.row));
 let rows='';
 if(inbox)rows=display.slice(0,limit).map(e=>entry(e.row,e)).join('')+(display.length>limit?button('more','알림 더 보기','','wide'):'');
 else if(empty)rows=`<div class="choices">${[['paste','board','LMS 목록 붙여넣기','과제, 주차학습, 강의자료실에서 복사한 텍스트'],['ics','clock','캘린더 파일 불러오기','LMS 또는 캘린더에서 내려받은 .ics 파일'],['manual','assignment','직접 입력','일정 한 개를 빠르게 등록']].map(([k,i,h,s])=>`<button data-act="${k}" class="choice ${i}"><span class="badge">${icon(i)}</span><span><b>${h}</b><span class="meta">${s}</span></span></button>`).join('')}</div><div class="emptyact">${button('demo','예시 5개로 체험하기','','wide')}<p class="helper">가입 없이 이 브라우저에서 바로 사용해 보세요.</p></div>`;
 else{
   const block=(arr,title)=>{let sub=arr.filter(accept);return sub.length?section(title,sub.length)+sub.slice(0,limit).map(x=>entry(x)).join('')+(sub.length>limit?button('more','더 보기','','wide'):''):''};
   rows=block(active,'남은 일정')+block(posts,'게시판과 공지');
   const old=archive.filter(accept).sort((a,b)=>stamp(b)-stamp(a));
   if(old.length)rows+=button('old',(showOld?'접기':'완료·마감·출결 제외 보기')+' · '+old.length+'건','','older')+(showOld?block(old,'완료·마감·출결 제외'):'');
 }
 $('rows').innerHTML=rows||`<div class="blank">${inbox?'아직 받은 알림이 없어요.':'이 분류에 등록한 일정이 없어요.'}</div>`;
 const on=data.notify&&notifyOK();
 $('context').innerHTML=`<div class="boxhead"><h2>고대 LMS</h2>${ku.linked()?'<span class="pill new">본문 연결됨</span>':'<span class="pill dim">PC 베타</span>'}</div>
 <p class="helper">${data.kuLast?'마지막 반영 · '+formatTime(data.kuLast):'고대 LMS에서 즐겨찾기로 과목을 한 번에 확인해요.'}</p>
 ${button('kuGuide','고대 LMS 가져오기','refresh','wide')}
 ${button('brief','공지 요약','notice','wide')}
 <hr><div class="boxhead"><h2>캘린더 비교</h2></div><p class="helper">주차학습 목록에서 캘린더에 빠진 마감을 찾아요.</p>${button('compare','누락 일정 찾기','clock','wide')}
 <hr><div class="boxhead"><h2>웹 알림</h2><span class="pill ${on?'new':'dim'}">${on?'켜짐':'알림함만'}</span></div>
 <p class="helper">일정 24시간 전과 3시간 전에 알려드려요. 새 글과 기한 변경은 목록을 다시 가져올 때 확인해요.</p>
 ${button('notify',on?'브라우저 알림 끄기':'브라우저 알림 켜기','chat','wide')}
 <p class="fine">탭이 열려 있을 때 확인해요. 다시 방문하면 아직 기한이 남은 일정을 확인해요.</p>
 ${active.some(x=>dueOf(x)>now())?`<div class="export">${button('export','남은 일정 내보내기 (.ics)','clock','tool')}<p class="fine">휴대폰 캘린더에 추가하고 알림 설정을 확인하세요. 파일은 자동으로 갱신되지 않아요.</p></div>`:''}`;
 $('preview').innerHTML=empty?`<h2>이렇게 시작해요</h2><ol><li>수업 목록을 복사해 붙여넣어요.</li><li>인식한 날짜와 시간을 확인해요.</li><li>끝낸 항목을 체크하면 알림이 멈춰요.</li></ol>${button('help','지원하는 입력 형식 보기','quiz')}`:
 `<div class="boxhead"><h2>일정 관리</h2>${button('manual','직접 추가','assignment')}</div>
 <div class="stat"><span>미완료 영상</span><strong>${active.filter(x=>x.kind==='video').length}개</strong></div>
 <div class="stat"><span>남은 과제·퀴즈</span><strong>${active.filter(x=>['assignment','quiz'].includes(x.kind)).length}개</strong></div>
 <p class="helper">항목을 누르면 내용을 수정하거나 지울 수 있어요.</p>
 ${button('paste','목록 다시 붙여넣기','refresh','wide')}<div class="links">${button(sample?'clearDemo':'demo',sample?'예시 삭제':'예시 추가','reset')}${button('clear','전체 삭제')}</div>`;
 if(!canStore)$('summary').textContent='브라우저 저장소에 접근할 수 없어 현재 탭에서만 사용할 수 있어요.';
}
const options=k=>Object.entries(categories).filter(([v])=>v!=='all').map(([v,s])=>`<option value="${v}" ${k===v?'selected':''}>${s}</option>`).join('');
function dialog(title,html){
 modal.innerHTML=`<div class="boxhead"><h2 id="modalTitle">${title}</h2>${button('close','닫기','','close')}</div>${html}<p class="error" role="alert" id="error"></p>`;
 if(!modal.open)modal.showModal();
 modal.scrollTop=0;
}
let lastMode='paste',draftText='',draftGroup='',category='auto';
let comparison=null;
function compareForm(demo=false,prior=null){
 const saved=data.items.filter(x=>x.calendar&&!isPost(x));
 const init=demo?Match.example():prior||{};
 const ref=init.ref||(init.calendar?'text':saved.length?'saved':'file');
 comparison=null;
 dialog('누락 일정 찾기',`<p class="helper">LearningX에서 주차학습 또는 과제 목록을 복사하세요. 비교는 이 브라우저에서만 진행해요.</p>
 <div class="boxhead"><b>1. 수업 목록</b>${button('compareDemo','예시 넣기','copy')}</div>
 <textarea id="compareText" aria-label="수업 목록" maxlength="80000" rows="5" placeholder="[자료구조] 7주차 강의 영상 내일 23:59&#10;[경제학] 퀴즈 모레 18:00">${esc(init.text||'')}</textarea>
 <input id="compareCourse" aria-label="과목명" placeholder="과목명 (선택)" maxlength="80" value="${esc(init.course||'')}">
 <label>2. 비교할 캘린더<select id="compareSource">
 <option value="file">캘린더 파일 (.ics)</option>
 <option value="text">캘린더 일정 붙여넣기</option>
 ${saved.length?'<option value="saved">가져온 캘린더 일정 · '+saved.length+'개</option>':''}
 <option value="local">내 일정 전체와 비교</option>
 </select></label>
 <input type="file" id="compareFile" aria-label="캘린더 파일" accept=".ics,text/calendar">
 <textarea id="compareRef" aria-label="캘린더 일정" maxlength="80000" rows="3" placeholder="[경제학] 퀴즈 모레 18:00">${esc(init.calendar||'')}</textarea>
 <p class="fine" id="compareHelp"></p>
 ${button('runCompare','비교하기','','wide primary')}`);
 const source=$('compareSource');source.value=ref;
 function switchSource(){
   $('compareFile').hidden=source.value!=='file';$('compareRef').hidden=source.value!=='text';
   $('compareHelp').textContent=({file:'학교 캘린더에서 내려받은 파일을 선택하세요. 비교용 파일은 저장되지 않아요.',text:'과목명은 [ ] 안에, 마감은 날짜와 시간까지 적어 주세요.',saved:'이전에 .ics 파일에서 가져온 일정을 기준으로 비교해요.',local:'과제·영상·퀴즈 등 이 브라우저에 저장한 일정과 비교해요.'})[source.value];
 }
 source.onchange=switchSource;switchSource();
 const isDemo=demo||prior?.demo;
 if(isDemo){
   $('compareHelp').textContent='예시 데이터예요. 비교한 뒤 저장할 항목을 선택할 수 있어요.';
   $('compareText').dataset.demo='1';
   for(const id of ['compareText','compareRef','compareCourse','compareSource'])$(id).addEventListener('input',()=>{delete $('compareText').dataset.demo;switchSource()});
 }
}
async function compareNow(){
 const text=$('compareText').value,course=$('compareCourse').value.trim(),demo=!!$('compareText').dataset.demo;
 const ref=$('compareSource').value,calendar=$('compareRef').value;
 const parsed=parseText(text,course);
 if(!parsed.rows.some(x=>!isPost(x)))throw Error('마감이 있는 수업을 찾지 못했어요. 제목과 날짜를 확인하세요.');
 if(parsed.rows.length>350)throw Error('한 번에 350개까지 비교할 수 있어요.');
 let refs,refSkipped=0;
 if(ref==='file'){
   const file=$('compareFile').files[0];
   if(!file||file.size>2500000)throw Error('2.5MB 이하의 .ics 파일을 선택해 주세요.');
   try{const result=parseICS(await file.text());refs=result.rows;refSkipped=result.skipped}
   catch{throw Error('캘린더 파일을 읽지 못했어요. .ics 파일을 확인해 주세요.')}
   if(!modal.open||!$('compareSource'))return;
 }else if(ref==='text'){
   const other=parseText(calendar);refs=other.rows;refSkipped=other.skipped;
 }else refs=visibleItems().filter(x=>ref==='local'||x.calendar);
 if(ref!=='local'&&!refs.some(x=>Number.isFinite(dueOf(x))))throw Error('비교할 일정이 없어요. 캘린더 날짜를 확인하거나 내 일정 전체와 비교를 선택하세요.');
 const result=Match.compare(parsed.rows,refs);
 comparison={result,text,course,ref,calendar,demo,skipped:parsed.skipped+refSkipped,options:[...result.missing,...result.review].map(x=>demo?{...x,sample:true}:x)};
 showComparison();
}
function showComparison(){
 const {result,options,demo,skipped,ref}=comparison;
 const {missing,review,found,skipped:ignored}=result;
 const rows=options.map((x,i)=>`<label class="pick"><input type="checkbox" data-pick="${i}" ${x.reason?'':'checked'}>
 <span><small>${esc(x.course)} · ${categories[x.kind]}</small><strong>${esc(x.title)}</strong>
 <span class="meta">${esc(detail(x))}</span>${x.reason||x.guess?`<span class="fine warn">${esc(x.reason||x.guess)}</span>`:''}</span></label>`);
 dialog(demo?'예시 비교 결과':'비교 결과',`<div class="compareSummary"><b>${ref==='local'?'내 일정':'캘린더'}에서 찾지 못한 마감 ${missing.length}건</b>
 <div>일치 ${found.length}건 · 확인 필요 ${review.length}건 · 완료·기한 지남 등 제외 ${ignored.length}건</div></div>
 ${skipped?'<p class="fine warn">날짜가 없거나 읽지 못한 항목 '+skipped+'개가 있어요. 원본을 확인하세요.</p>':''}
 ${rows.slice(0,missing.length).join('')}
 ${review.length?'<h3>확인 필요</h3>'+rows.slice(missing.length).join(''):''}
 ${found.length?'<details><summary>이미 있는 일정 '+found.length+'건</summary>'+found.map(x=>'<p class="fine">'+esc(x.course+' · '+x.title+' · '+formatTime(dueOf(x)))+'</p>').join('')+'</details>':''}
 <p class="fine">제목이나 마감 표기가 다르면 같은 일정도 누락으로 보일 수 있어요. 저장 전에 선택을 확인하세요.</p>
 <div class="savebar">${button('compareBack','다시 비교')}${rows.length?button('compareSave','선택한 일정 등록하기','','wide primary'):button('close','확인','','wide primary')}</div>`);
}
modal.addEventListener('close',()=>{comparison=null;drafts=[];original=null;modal.replaceChildren()});
function add(mode='paste'){
 lastMode=mode;
 dialog('일정 가져오기',`<div class="filters">${[['paste','붙여넣기'],['ics','캘린더 파일'],['manual','직접 입력']].map(([k,s])=>button(k,s,'',k===mode?'active':'')).join('')}</div>
 <div class="pair"><label>과목명 <small>선택</small><input id="group" placeholder="예) 자료구조" maxlength="80" value="${esc(draftGroup)}"></label>
 <label>분류<select id="cat"><option value="auto">자동으로 구분</option>${options(category)}</select></label></div>
 ${mode==='paste'?`<label>목록 또는 공지 텍스트<textarea id="raw" maxlength="80000" rows="6" placeholder="[자료구조] 5주차 과제 내일 18:00&#10;[경제학] 강의 영상 모레 23:59&#10;[글쓰기] 공지 다음 수업 휴강">${esc(draftText)}</textarea></label>
 <div class="boxhead"><span class="fine">한 줄에 한 항목씩 넣어주세요.</span>${button('fill','예시 넣기')}</div>`:
 `<label>캘린더 파일 (.ics)<input type="file" id="file" accept=".ics,text/calendar"></label><p class="helper">LMS 캘린더에서 내려받은 파일을 선택하세요. 피드 주소나 계정 정보는 필요 없어요.</p>`}
 <p class="fine">민감한 내용은 빼주세요. 내용은 이 브라우저 안에서만 처리해요.</p>
 ${button('parse','인식 결과 확인','','wide primary')}`);
}
function edit(rows,idx=null,skipped=0){
 drafts=rows;original=idx;
 dialog(idx!==null?'일정 수정':lastMode==='manual'?'직접 입력':`가져올 항목 ${rows.length}개`,
 `<p class="helper">한국 시간 기준이에요. 날짜와 분류를 확인해 주세요. ${skipped?`날짜를 못 읽은 줄이나 생략한 항목 ${skipped}개가 있어요.`:''}</p>
 ${rows.map((x,i)=>`<section class="draft" data-index="${i}">
 <div class="boxhead">${rows.length===1?'<b>일정 정보</b>':`<label class="enable"><input type="checkbox" data-use checked> ${i+1}번 포함</label>`}
 <span class="fine warn">${esc(x.guess||'')}</span></div>
 <label>제목<input data-title maxlength="180" placeholder="예) 실습 과제" value="${esc(x.title)}"></label>
 <div class="pair"><label>과목명<input data-group maxlength="80" value="${esc(x.course)}" placeholder="내 수업"></label>
 <label>분류<select data-kind>${options(x.kind)}</select></label></div>
 <label><span data-what>${timeLabel(x.kind)}</span><input type="datetime-local" data-time value="${stamp(x)==null?'':minute(stamp(x))}"></label>
 <label class="enable" data-att ${x.kind==='video'?'':'hidden'}><input type="checkbox" data-req ${x.required!==false?'checked':''}> 출결 대상 영상</label>
 </section>`).join('')}
 <div class="savebar">${idx!==null?button('delete','삭제','','quiet danger'):lastMode!=='manual'?button('back','다시 입력'):''}
 ${button('save','저장하기','','wide primary')}</div>`);
}
function save(){
 const selected=new Map();
 for(const box of modal.querySelectorAll('.draft')){
  const f=q=>box.querySelector('[data-'+q+']');
  if(f('use')&&!f('use').checked)continue;
  const src=drafts[+box.dataset.index],title=f('title').value.trim(),kind=f('kind').value;
  const undated=src.ku&&!post(kind)&&!f('time').value;
  const t=undated?null:fromInput(f('time').value);
  if(!title||(!undated&&!Number.isFinite(t))){(!title?f('title'):f('time')).focus();throw Error('제목과 날짜를 모두 확인해 주세요.')}
  const x=row(title,f('group').value,kind,t);
  if(src.kind===kind&&src.course===x.course&&src.title===title)x.id=src.id;
  if(kind==='video'){x.required=f('req').checked;if(src.duration)x.duration=src.duration}
  if(src.sample){x.sample=true;if(!x.id.startsWith('example-'))x.id='example-'+x.id}
  if(src.calendar)x.calendar=true;
  if(src.ku&&src.kind===kind)Object.assign(x,{ku:true,kuChecked:src.kuChecked,id:src.id,courseId:src.courseId});
  if(x.ku&&src.kuBody&&kind==='board'&&src.title===title&&src.posted===t)x.kuBody=src.kuBody;
  if(!post(kind))x.done=Boolean(src.done);
  const ident=keyOf(x);
  if(selected.has(ident)&&stamp(selected.get(ident))!==t)throw Error('같은 과목에 같은 이름의 일정이 있어요. 제목에 주차나 회차를 추가해 주세요.');
  selected.set(ident,x);
 }
 if(!selected.size)throw Error('포함할 항목을 한 개 이상 선택해 주세요.');
 let count=0;
 if(original!==null&&!selected.has(keyOf(data.items[original])))removeAt(original);
 for(const [id,x] of selected){
  const pos=data.items.findIndex(v=>keyOf(v)===id);
  if(pos<0){data.items.push(x);count++;continue}
  const prior=data.items[pos];
  if(!isPost(x))x.done=x.done||prior.done;
  if(isPost(x)&&original===null) x.posted=prior.posted;
  if(stamp(prior)!==stamp(x)||x.done!==prior.done||x.required!==prior.required)count++;
  data.items[pos]=x;
 }
 draftText='';draftGroup='';category='auto';
 view='tasks';filter='all';limit=25;modal.close();
 showOld=[...selected.values()].some(x=>late(x)||x.done||x.required===false);
 let n=update();toast(count?`${count}개 반영 · 새 알림 ${n}건`:'같은 항목은 중복해서 추가하지 않았어요.');
}
function removeAt(i){
 const k=keyOf(data.items[i]);
 data.events=data.events.filter(e=>e.id!==k);delete data.memory[k];data.items.splice(i,1);
}
function capture(){
 if($('raw'))draftText=$('raw').value;
 if($('group'))draftGroup=$('group').value;
 if($('cat'))category=$('cat').value;
}
modal.addEventListener('change',({target})=>{
 if(target.hasAttribute('data-kind')){
   const s=target.closest('section'),k=target.value;
   s.querySelector('[data-att]').hidden=k!=='video';
   s.querySelector('[data-what]').textContent=timeLabel(k);
 }
});
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('button');if(!b)return;
 const {view:target,act,k,i}=b.dataset;
 try{
  if(target){view=target;filter='all';limit=25;render();return}
  if(campus.action(act,k,i))return;
  if(ku.action(act,i))return;
  if(brief.action(act,i))return;
  if(act==='compare'||act==='compareDemo'){compareForm(act==='compareDemo');return}
  if(act==='runCompare'){await compareNow();return}
  if(act==='compareBack'){compareForm(false,comparison);return}
  if(act==='compareSave'){
    const selected=Array.from(modal.querySelectorAll('[data-pick]:checked'),box=>comparison.options[+box.dataset.pick]);
    if(!selected.length)throw Error('등록할 일정을 선택해 주세요.');
    lastMode='compare';edit(selected);return;
  }
  if(act==='back'&&lastMode==='compare'){showComparison();return}
  if(act==='close'){modal.close();return}
  if(act==='help'){
    dialog('수업 알림 사용법',`<p>학교와 관계없이 일정 텍스트나 캘린더 파일을 가져오세요. 별도 계정이 필요 없어요.</p>
    <h3>공지 요약</h3><p>강의자료실에서 불러온 본문은 바로 요약해요. 첫 화면의 공지 요약에 다른 글을 붙여 넣어도 돼요. 글의 표현과 날짜를 규칙으로 찾아서 틀릴 수 있어요. 원문을 확인하고 필요한 일정만 추가하세요. 기존 마감은 직접 수정해야 해요.</p>
    <h3>학교 공지</h3><p>선택한 학교의 공개 게시판을 주기적으로 확인해요. 첫 방문은 기준 목록을 만들고, 이후 새로 수집한 글 중 키워드와 맞는 공지를 알림함에 넣어요. 여러 키워드는 하나만 맞아도 돼요. 학교마다 키워드를 따로 저장해요.</p>
    <h3>누락 일정 찾기</h3><p>주차학습과 캘린더를 과목명·제목·마감 시각으로 비교해요. 두 목록의 과목명이나 제목 표기가 다르면 결과가 달라질 수 있어요. 이미 완료했거나 출결 대상이 아닌 영상은 제외해요. 실제 출석 여부는 학교 시스템에서 확인하세요.</p>
    <h3>목록 붙여넣기</h3><p>날짜와 시간이 있는 줄을 복사하세요. 과목명은 대괄호로 감싸고, 연도가 빠진 일정은 올해로 인식해요. 날짜가 없는 게시글은 분류에서 게시판이나 공지를 선택하세요.</p>
    <div class="message">[자료구조] 그래프 과제 내일 18:00<br>[물리학] 강의 영상 11월 5일 오후 7시<br>[선형대수] 공지 시험장 변경</div>
    <h3>업데이트와 알림</h3><p>자동으로 LMS에 로그인하지 않아요. 목록을 다시 가져오면 같은 과목·분류·제목의 항목은 한 번만 등록되고, 바뀐 마감은 갱신돼요. .ics 파일은 일정 식별자를 사용해요. 반복 일정은 첫 회만 가져와요.</p>
    <p>브라우저가 열려 있고 페이지가 동작할 때만 알림을 확인해요. 닫았던 탭을 열면 아직 마감 전인 항목을 다시 확인해요. 기기 알림에는 일정 제목이 표시될 수 있어요.</p>
    <p>내용은 이 브라우저에 저장돼요. 공용 PC에서는 사용 후 저장된 데이터를 지워 주세요.</p>
    ${button('clear','저장된 데이터 삭제','','quiet danger')}<br><br>
    <a href="./ICAL-LICENSE.txt" target="_blank" rel="noopener noreferrer" class="quiet">ical.js 2.2.1 · MPL 2.0</a>`);return;
  }
  if(act==='add'||act==='paste'||act==='ics'||act==='back'){capture();add(act==='back'?lastMode:act==='ics'?'ics':'paste');return}
  if(act==='fill'){$('raw').value='[자료구조] 5주차 과제 내일 18:00\n[경제학] 강의 영상 모레 23:59\n[글쓰기] 공지 다음 수업 휴강';return}
  if(act==='manual'){lastMode='manual';edit([row('',draftGroup,'assignment',now()+24*hr)]);return}
  if(act==='parse'){
    capture();let parsed;
    if(lastMode==='ics'){
      const file=$('file').files[0];if(!file||file.size>2500000)throw Error('2.5MB 이하 .ics 파일을 선택하세요.');
      try{parsed=parseICS(await file.text(),draftGroup,category)}catch{throw Error('파일을 읽을 수 없어요. 올바른 .ics 파일을 선택해 주세요.')}
    }else parsed=parseText(draftText,draftGroup,category);
    if(!parsed.rows.length)throw Error('일정을 찾지 못했어요. 날짜를 넣거나 게시판·공지 분류를 선택해 주세요.');
    if(parsed.rows.length>350)throw Error('한 번에 350개까지 입력할 수 있어요. 목록을 나눠주세요.');
    edit(parsed.rows,null,parsed.skipped);return;
  }
  if(act==='save'){save();return}
  if(act==='kuPost'){ku.postView(data.items[+i]);return}
  if(act==='edit'){edit([data.items[+i]],+i);return}
  if(act==='delete'){removeAt(original);modal.close();persist();render();toast('일정을 삭제했어요.');return}
  if(act==='export'){
    const calendar=Plan.exportICS(visibleItems(),now());
    const url=URL.createObjectURL(new Blob([calendar],{type:'text/calendar;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='수업 알림-'+day()+'.ics';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);toast('캘린더 앱에 가져온 뒤 알림 설정을 확인해 주세요.');return;
  }
  if(act==='demo'){example();return}
  if(act==='clear'){dialog('저장된 데이터를 지울까요?',`<p>이 브라우저에 저장된 일정, 키워드와 알림을 모두 삭제해요. 복구할 수 없어요.</p>${button('confirm','모두 삭제','','wide primary')}`);return}
  if(act==='confirm'){ku.reset();data=blank();draftText=draftGroup='';drafts=[];comparison=null;$('word').value='';campus.reset();modal.close();view='tasks';filter='all';persist();render();return}
  if(act==='clearDemo'){for(let j=data.items.length-1;j>=0;j--)if(data.items[j].sample)removeAt(j);view='tasks';filter='all';persist();render();return}
  if(act==='filter'){filter=k;limit=25;render();return}
  if(act==='old'){showOld=!showOld;render();return}
  if(act==='more'){limit+=50;render();return}
  if(act==='finish'){data.items[+i].done=!data.items[+i].done;update();return}
  if(act==='event'){
    const e=data.events[+i];e.read=true;persist();render();
    const saved=data.items.find(x=>x.ku&&x.kind==='board'&&keyOf(x)===e.id);
    if(saved){ku.postView(saved);return}
    const publicPost=e.row.school&&Campus.valid(e.row.url,e.row.school);
    const link=publicPost?`<a href="${esc(e.row.url)}" target="_blank" rel="noopener noreferrer" class="wide primary">학교 원문 보기 ${icon('up')}</a>`:button('locate','현재 일정 열기','','wide primary',`data-i="${i}"`);
    dialog('알림 상세',`<div class="message"><b>${esc(e.row.course)} · ${esc(e.reason)}</b><p>${esc(e.row.title)}</p>${esc(publicPost?day(e.row.posted):detail(e.row))}</div>${link}`);return;
  }
  if(act==='locate'){const j=data.items.findIndex(x=>keyOf(x)===data.events[+i].id);if(j>=0)edit([data.items[j]],j);return}
  if(b.id==='read'){data.events.forEach(e=>e.read=true);persist();render();return}
  if(act==='notify'){
    if(data.notify&&notifyOK()){data.notify=false;toast('알림함에만 기록해요.')}
    else{
      if(!('Notification'in window)||!isSecureContext)throw Error('이 브라우저에서는 웹 알림함을 이용해 주세요.');
      if(await Notification.requestPermission()!=='granted')throw Error('기기 알림이 차단되어 있어요. 웹 알림함은 계속 사용할 수 있어요.');
      try{new Notification('수업 알림',{body:'이 탭이 열려 있을 때 일정 알림을 보내요.'});data.notify=true}catch{throw Error('기기 알림을 지원하지 않아요. 웹 알림함에서 확인해 주세요.')}
    }persist();render();
  }
 }catch(err){if(modal.open&&$('error'))$('error').textContent=err.message;else toast(err.message)}
});
function tick(){if(!modal.open)update()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){tick();campus.sync()}});
window.addEventListener('storage',e=>{if(e.key===key&&e.newValue){
 const next=Campus.pruneRetired(JSON.parse(e.newValue));
 if(!next.kuLast&&data.kuLast)ku.reset();
 if(modal.open&&JSON.stringify(data.items)!==JSON.stringify(next.items)){modal.close();toast('다른 탭에서 일정을 수정했어요. 다시 확인해 주세요.')}
 if(next.campus?.school!==data.campus?.school)campus.reset();
 data=next;render();
}});
update();ku.start();campus.sync();setInterval(tick,60000);setInterval(()=>campus.sync(),5*60000);
})();


