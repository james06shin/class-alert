(function(root){
'use strict';
const school='https://mylms.korea.ac.kr';
const names={video:'영상',assignment:'과제',quiz:'퀴즈',notice:'공지',board:'강의자료실'};
function parse(packet){
  const invalid=()=>{throw Error('고대 LMS에서 만든 수업 알림 파일을 선택해 주세요.')};
  const good=t=>Number.isSafeInteger(t)&&t>=946652400000&&t<4102444800000;
  if(packet?.type!=='ku-reader-1'||!good(packet.at)||!Array.isArray(packet.courses)||packet.courses.length>100)invalid();
  const courses=[];
  let total=0;
  for(const c of packet.courses){
    if(!/^\d{1,15}$/.test(c?.id)||typeof c.course!=='string'||!Array.isArray(c.items))invalid();
    total+=c.items.length;
    if(total>5000)invalid();
    const items=new Map();
    const lines=v=>Array.isArray(v)?v.filter(s=>typeof s==='string').slice(0,8).map(s=>s.slice(0,70)):[];
    const issues=lines(c.issues),notes=lines(c.notes);
    const courseId='ku/'+c.id;
    const covered=Object.keys(names).filter(k=>Array.isArray(c.covered)&&c.covered.includes(k));
    const nonVideos=Array.isArray(c.nonVideos)?c.nonVideos.filter(s=>typeof s==='string'&&/^\d{1,20}$/.test(s)).slice(0,1000).map(id=>'ku-'+id):[];
    for(const x of c.items){
      if(!x||!Object.hasOwn(names,x.kind)||typeof x.title!=='string'||!x.title.trim())invalid();
      if(!good(x.time)&&(x.time!==null||Plan.post(x.kind)))invalid();
      const row=Plan.row(x.title,c.course,x.kind,x.time);
      row.courseId='ku/'+c.id;
      row.id='ku-'+(/^\d{1,20}$/.test(x.id)?x.id:row.id+(Plan.post(x.kind)?'-'+x.time:''));
      row.ku=true;
      if(!Plan.post(x.kind))row.done=typeof x.done==='boolean'?x.done:null;
      if(x.kind==='video'){
        row.required=x.required!==false;
        if(typeof x.duration==='string'&&/^(?:\d{1,2}:)?\d{1,2}:\d\d$/.test(x.duration))row.duration=x.duration;
      }
      items.set(KuAlerts.keyOf(row),row);
    }
    courses.push({courseId,course:c.course.slice(0,180),issues,notes,covered,nonVideos,items:[...items.values()]});
  }
  if(!courses.some(c=>c.items.length||c.covered.length))throw Error('저장할 수업이 없어요. LMS에서 조회 결과를 확인해 주세요.');
  return {courses,at:packet.at,reader:packet.reader};
}
function merge(data,incoming,at,courses=[]){
  const byId=new Map(data.items.map((x,i)=>[KuAlerts.keyOf(x),i]));
  const existing=new Set([...(data.kuCovered||[]),...data.items.filter(x=>x.ku).map(x=>x.courseId+'/'+x.kind)]);
  const ignored=new Set(courses.flatMap(c=>c.nonVideos.map(id=>c.courseId+'/'+id)));
  for(const x of data.items){
    if(x.ku&&x.kind==='video'&&!x.attendanceDue&&!x.duration&&x.kuChecked<=at&&ignored.has(x.courseId+'/'+x.id))x.kuNonVideo=true;
  }
  let added=0,changed=0,older=0;
  for(const x of incoming){
    const k=KuAlerts.keyOf(x);
    const pos=byId.get(k);
    if(pos===undefined){
      // Baseline each received category once. Imminent deadlines still alert.
      if(!existing.has(x.courseId+'/'+x.kind))data.memory[k]={due:KuAlerts.dueOf(x),sent:[]};
      byId.set(k,data.items.length);
      data.items.push({...x,kuChecked:at});added++;
    }else{
      const old=data.items[pos];
      if(old.kuChecked>at){older++;continue}
      const merged={...x,kuChecked:at};
      if(old.kuBody&&old.title===x.title&&old.posted===x.posted&&x.kind==='board')merged.kuBody=old.kuBody;
      if(x.done===null&&!KuAlerts.isPost(x))merged.done=old.done;
      if(x.kind==='video'){
        if(!x.attendanceDue&&old.attendanceDue)merged.attendanceDue=old.attendanceDue;
        if(!old.attendanceDue&&merged.attendanceDue&&data.memory[k])data.memory[k].due=merged.attendanceDue;
      }
      if(old.title!==x.title||old.done!==merged.done||old.required!==x.required||KuAlerts.dueOf(old)!==KuAlerts.dueOf(x))changed++;
      data.items[pos]=merged;
    }
  }
  for(const c of courses)for(const k of c.covered)existing.add(c.courseId+'/'+k);
  data.kuCovered=[...existing];
  data.kuLast=Math.max(data.kuLast||0,at);
  return {added,changed,older};
}
// Keep the live bookmark's selection separate from saved posts and file imports.
function planPosts(saved,rows,refresh=false){
  const byKey=new Map(saved.map(x=>[KuAlerts.keyOf(x),x])),next=new Map();
  let cached=0;
  for(const x of rows){
    if(!x.ku||x.kind!=='board')continue;
    const key=KuAlerts.keyOf(x),old=byKey.get(key);
    if(old?.kuBody&&old.title===x.title&&old.posted===x.posted){
      cached++;
      if(!refresh)continue;
    }
    next.set(key,{key,title:x.title,posted:x.posted,course:x.course});
  }
  return {cached,queue:[...next.values()].sort((a,b)=>b.posted-a.posted)};
}
function install({$,esc,dialog,button,modal,commit,get,persist,render,brief}){
  let pending=null,channel=null,reader=null,request=null,seq=0,originWindow=null;
  const linked=()=>!!channel&&!originWindow?.closed;
  let batch=null;
  const summaries=new WeakMap();
  function findings(x){
    const body=x.kuBody;
    if(!body?.text)return [];
    if(!summaries.has(body))summaries.set(body,Brief.analyze({text:body.text,title:x.title,posted:x.posted}));
    return summaries.get(body);
  }
  const caption=it=>[it.label,it.detail,it.day?.replaceAll('-','.'),it.time].filter(Boolean).join(' · ');
  function preview(x){
    if(!x.kuBody)return '';
    const found=findings(x);
    return found.length?`<span class="kuPreview">${esc(caption(found[0]))}${found.length>1?' 외 '+(found.length-1)+'건':''}</span>`:'';
  }
  function savedPosts(){
    return get().items.filter(x=>x.ku&&x.kind==='board'&&x.kuBody).sort((a,b)=>b.posted-a.posted);
  }
  function digest(){
    const posts=savedPosts(),important=posts.filter(x=>findings(x).length);
    const group=xs=>xs.map(x=>{
      const body=x.kuBody,found=findings(x);
      const plain=body.text.trim().replace(/\s+/g,' ');
      const snippet=plain?plain.slice(0,110)+(plain.length>110?'…':''):
        body.files.length?'첨부파일 · '+body.files.join(', ').slice(0,110):'텍스트 없음 · LMS에서 확인';
      return `<button class="kuDigestRow" data-act="kuDigestPost" data-i="${get().items.indexOf(x)}">
        <span class="meta">${esc(x.course)} · ${esc(KuAlerts.formatTime(x.posted))}</span>
        <b>${esc(x.title)}</b>
        ${found.length?found.map(it=>'<span class="kuPreview">'+esc(caption(it))+'</span>').join(''):'<span class="meta">'+esc(snippet)+'</span>'}
      </button>`;
    }).join('');
    dialog('강의자료실 요약',`<p class="helper">저장된 글 ${posts.length}개 중 ${important.length}개에서 수업 일정을 찾았어요. 글을 누르면 원문을 확인하고 일정을 추가할 수 있어요.</p>
      ${group(important)}
      ${posts.length>important.length?'<h3>그 외 글 · 본문 미리보기</h3>'+group(posts.filter(x=>!findings(x).length)):''}`);
  }
  function paint(show=true){
    const hub=$('kuHub'),posts=savedPosts(),b=batch;
    hub.hidden=(!show&&!b?.running)||(!posts.length&&!b);
    if(hub.hidden){hub.replaceChildren();return}
    const count=posts.reduce((n,x)=>n+findings(x).length,0);
    let html='';
    if(b){
      const remaining=b.queue.length-b.index;
      const title=b.running?(b.stop?'현재 글을 마치고 중지할게요':'본문 불러오는 중'):b.reason||'본문 확인 완료';
      const btn=b.running?button('kuStop','중지','','quiet',b.stop?'disabled':''):
        remaining+b.failed.length&&linked()?button('kuRetry','남은 '+(remaining+b.failed.length)+'건 다시 시도'):button('kuDismiss','닫기');
      html=`<div class="boxhead"><b role="status">${title} · ${b.index}/${b.queue.length}</b>${btn}</div>
        <progress max="${b.queue.length}" value="${b.index}"></progress>
        <div class="meta">저장 ${b.saved}건 · 실패 ${b.failed.length}건${remaining?' · 남은 글 '+remaining+'건':''}</div>
        ${b.running?'<div class="meta">LMS와 이 탭을 열어 두세요. 글마다 읽음 처리될 수 있어요.</div>':''}
        ${!b.running&&b.failed.length?'<details><summary>실패한 글과 이유</summary>'+b.failed.map(x=>'<p>'+esc(x.course+' · '+x.title+' — '+x.error)+'</p>').join('')+'</details>':''}`;
    }
    if(posts.length&&show){
      html+=`<button class="kuDigest" data-act="kuDigest"><span><b>강의자료실 요약</b><small>저장된 글 ${posts.length}개 · 찾은 일정 ${count}건</small></span>모아보기 →</button>`;
    }
    hub.innerHTML=html;
  }
  function runBatch(queue){
    if(!queue.length)return;
    if(request||batch?.running)throw Error('이미 본문을 확인하고 있어요.');
    batch={queue,index:0,saved:0,failed:[],running:true};
    advance(batch);
  }
  function advance(b){
    if(b!==batch||!b.running)return;
    const job=b.queue[b.index];
    if(!job||b.stop||!linked()){
      b.running=false;
      if(!b.reason&&job)b.reason=b.stop?'가져오기 중지':'LMS 연결 끊김';
      render();return;
    }
    const x=get().items.find(x=>KuAlerts.keyOf(x)===job.key);
    if(!x||x.title!==job.title||x.posted!==job.posted){
      b.failed.push({...job,error:'목록이 변경됐어요.'});b.index++;
      setTimeout(()=>advance(b),0);return;
    }
    paint();sendPost(x,b);
  }
  function postView(x,warning='',temporary=null){
    const number=x.courseId.match(/^ku\/(\d+)$/)?.[1];
    if(!number||x.kind!=='board'||!x.ku)throw Error('수업 정보를 다시 확인해 주세요.');
    reader=KuAlerts.keyOf(x);
    const content=temporary||x.kuBody;
    const files=content?.files||[];
    const waiting=request?.key===reader;
    const action=waiting?'<div class="kuWait" role="status">LMS에서 본문을 불러오고 있어요…</div>':
      batch?.running?'<div class="kuWait">본문을 순서대로 가져오고 있어요.</div>':
      linked()?button('kuRead',content?'본문 다시 불러오기':'본문 불러오기','refresh',content?'wide':'wide primary'):
      button('kuGuide','고대 LMS 연결 방법','','wide');
    const tip=linked()?'불러올 때만 LMS에서 글을 열어요. 조회수가 오르거나 읽음 처리될 수 있어요.':
      '새 본문은 LMS에서 v4 북마크를 실행하고 ‘수업 알림에서 확인’으로 열린 탭에서 읽을 수 있어요.';
    dialog('강의자료실',`<div class="kuArticle">
      <div class="kuByline">${esc(x.course)} · ${esc(KuAlerts.formatTime(x.posted))}</div>
      <h3>${esc(x.title)}</h3>
      ${x.kuBody?button('kuDigest','자료실 요약 모아보기'):''}
      ${content?.text?.trim()?brief.inline(x,content.text):''}
      ${content?`<div class="kuText">${esc(content.text||(files.length?'글 내용 없이 첨부파일만 있어요.':content.images?'이미지나 영상은 LMS에서 확인해 주세요.':'표시할 본문이 없어요.'))}</div>
        ${files.length?`<section class="kuFiles"><b>첨부파일 ${files.length}개</b><ul>${files.map(s=>'<li>'+esc(s)+'</li>').join('')}</ul><span>다운로드는 LMS 강의자료실에서 할 수 있어요.</span></section>`:''}
        ${content.images||content.shortened?'<p class="fine">미디어나 생략된 내용은 LMS에서 확인해 주세요.</p>':''}
        <span class="fine">${temporary?'이번 탭에서만 표시':'저장된 본문'} · ${esc(KuAlerts.formatTime(content.at))} 확인</span>`:
        '<p class="kuText">본문을 불러오면 글 내용과 첨부파일 이름을 이 브라우저에서 다시 볼 수 있어요.</p>'}
      ${warning?'<p class="warn" role="alert">'+esc(warning)+'</p>':''}
      ${action}
      <p class="fine">${tip}</p>
      <div class="kuLinks"><a class="kuLogin" href="${school}/courses/${number}/external_tools/5" target="_blank" rel="noopener noreferrer">LMS 강의자료실 열기 ↗</a>
      ${button('edit','일정 편집','','quiet','data-i="'+get().items.indexOf(x)+'"')}</div>
    </div>`);
  }
  function finishRequest(error,detail,stopReason=''){
    if(!request)return;
    const {timer,key,bulk,title,posted}=request;
    clearTimeout(timer);request=null;
    const x=get().items.find(x=>KuAlerts.keyOf(x)===key);
    if(!x||x.title!==title||x.posted!==posted)error='목록이 변경됐어요.';
    let temp=null;
    if(!error){
      if(typeof detail?.text!=='string'||!Array.isArray(detail.files))error='본문을 확인할 수 없어요.';
      else{
        const old=x.kuBody;
        x.kuBody={text:detail.text.slice(0,40000),files:detail.files.filter(f=>typeof f==='string').slice(0,60).map(f=>f.slice(0,180)),images:!!detail.images,shortened:!!detail.shortened,at:Date.now()};
        if(!persist()){temp=x.kuBody;x.kuBody=old;stopReason='저장 공간 부족';error=bulk?'저장 공간이 부족해요.':'저장 공간이 부족해요. 이 창에서만 본문을 볼 수 있어요.'}
        if(!bulk)render();
      }
    }
    if(bulk&&bulk===batch){
      const job=bulk.queue[bulk.index++];
      if(error)bulk.failed.push({...job,error});
      else bulk.saved++;
      if(stopReason){bulk.stop=true;bulk.reason=stopReason}
      if(bulk.stop||bulk.index===bulk.queue.length)advance(bulk);
      else{paint();setTimeout(()=>advance(bulk),400)}
    }
    if(x&&reader===key&&modal.open&&modal.querySelector('.kuArticle')&&(!bulk||!modal.querySelector('.briefReview input')))postView(x,error,temp);
  }
  function link(port,source){
    if(!port)return;
    originWindow=source;
    channel=port;
    port.onmessage=({data:d})=>{
      if(channel!==port)return;
      if(d?.type==='closed'){
        channel=null;port.close();
        finishRequest('LMS 창이 닫혔어요. 다시 연결해 주세요.',null,'LMS 연결 끊김');
        render();
      }else if(d?.type==='post'&&request&&d.n===request.n){
        finishRequest(typeof d.error==='string'?d.error:'',d.detail);
      }
    };
  }
  function loadPost(){
    if(request||batch?.running)throw Error('앞선 본문을 불러오는 중이에요.');
    const x=get().items.find(x=>KuAlerts.keyOf(x)===reader);
    if(!x||!modal.querySelector('.kuArticle'))return;
    if(!linked()){postView(x,'LMS를 다시 연결해 주세요.');return}
    sendPost(x,null);postView(x);
  }
  function sendPost(x,bulk){
    const n=++seq;
    request={key:KuAlerts.keyOf(x),title:x.title,posted:x.posted,bulk,n,
      timer:setTimeout(()=>finishRequest('응답 시간이 지났어요. LMS 로그인과 연결 창을 확인하세요.',null,'LMS 응답 지연'),35000)};
    try{channel.postMessage({type:'post',n,course:x.courseId.slice(3),title:x.title,time:x.posted})}
    catch{finishRequest('LMS를 다시 연결해 주세요.',null,'LMS 연결 끊김')}
  }
  const fileBox='<label class="kuFile">수업 알림 파일 불러오기<input type="file" accept=".json,application/json" id="kuFile"></label>';
  function guide(){
    const checked=get().kuLast;
    dialog('고려대 LMS 가져오기',`<p class="helper">PC에서 처음 한 번만 즐겨찾기를 추가하세요. 그다음부터는 고대 LMS에서 즐겨찾기를 누르면 수강 과목을 한 번에 확인해요.</p>
      <div class="kuBox"><b>아래 버튼을 북마크바로 끌어 놓으세요.</b>
      <a id="kuMark" draggable="true" title="고대 수업 확인 v4">고대 수업 확인 v4</a>
      <span class="fine" id="kuHint">Chrome에서 북마크바가 안 보이면 Ctrl + Shift + B</span></div>
      <p class="fine">본문 읽기는 v4부터 지원해요. 기존 북마크는 위 버튼으로 새로 저장하세요.</p>
      <ol><li><a class="kuLogin" href="https://lms.korea.ac.kr/" target="_blank" rel="noopener noreferrer">고대 LMS 열기 ↗</a>에서 로그인 후 <b>내 강의실</b>로 이동하세요.</li>
      <li>주소가 <b>mylms.korea.ac.kr</b>인 화면에서 <b>고대 수업 확인 v4</b>를 누르세요.</li>
      <li><b>수업 알림에서 확인</b>을 누르고 열린 탭에서 과목을 선택하세요.</li>
      <li><b>반영하고 본문 요약</b>을 누르면 자료실 글을 한 건씩 열어요. 두 탭을 열어 둔 채 <b>내 일정 → 강의자료실 요약</b>에서 확인하세요. 조회수가 오르거나 읽음 처리될 수 있어요.</li></ol>
      <p class="fine">과제·퀴즈, 최근 30일 공지, 주차학습 영상, 강의자료실 첫 페이지를 확인해요. 실행한 시점에만 갱신해요. 과목 구성과 브라우저 정책에 따라 일부 목록이 열리지 않을 수 있어요.</p>
      <p class="fine">즐겨찾기는 로그인된 LMS에서 실행되는 스크립트예요. 비밀번호를 입력받지 않으며 선택한 자료는 브라우저에만 저장해요. <a href="./ku-reader.js" target="_blank" rel="noopener noreferrer" class="kuLogin">코드 확인 ↗</a></p>
      ${checked?'<p class="fine">마지막 반영 · '+KuAlerts.formatTime(checked)+'</p>':''}
      ${get().items.some(x=>x.ku)?button('kuBoard','강의자료실 목록만 보완하기','','wide'):''}
      <details><summary>창 연결이 안 되거나 파일을 저장했다면</summary>${fileBox}</details>`);
    const mark=$('kuMark');
    const source=fn=>fn.toString().replace(/^[ \t]+/gm,'');
    mark.href='javascript:'+encodeURIComponent('void ('+source(readKoreaCourses)+')('+source(readKuMaterials)+')');
    mark.addEventListener('click',e=>{e.preventDefault();$('kuHint').textContent='여기서는 버튼을 북마크바에 끌어 놓고, LMS 내 강의실에서 저장한 북마크를 누르세요.'});
  }
  const selection=()=>Array.from(modal.querySelectorAll('[data-course]:checked'),el=>pending.courses[Number(el.dataset.course)]);
  function choices(){
    const options=$('kuOptions');
    if(!options)return;
    const refresh=!!$('kuRefresh')?.checked;
    const {queue,cached}=planPosts(get().items,selection().flatMap(c=>c.items),refresh);
    const available=linked()&&(queue.length||cached);
    $('kuCommit').textContent=available&&queue.length?'목록만 반영':'선택한 과목 반영';
    $('kuCommit').className=available&&queue.length?'quiet':'wide primary';
    $('kuAuto').hidden=!available||!queue.length;
    $('kuAuto').textContent='반영하고 본문 '+queue.length+'건 요약';
    $('kuRefreshLabel').hidden=!available||!cached;
    $('kuCount').textContent=available&&cached?'저장된 본문 '+cached+'건도 다시 읽기':'';
    $('kuWarning').hidden=!available;
    $('kuWarning').textContent=queue.length?'자료실 글을 열면 읽음 처리되거나 조회수가 올라갈 수 있어요. 완료될 때까지 LMS와 이 탭을 열어 두세요.':'모든 본문이 저장돼 있어요. 목록만 반영해도 요약을 볼 수 있어요.';
  }
  function review(packet,live=false){
    pending=parse(packet);
    pending.live=live;
    const {courses,at}=pending;
    const count=courses.reduce((n,c)=>n+c.items.length,0);
    const groups=courses.map((c,i)=>{
      const summary=Object.entries(names).map(([k,name])=>[name,c.items.filter(x=>x.kind===k).length]).filter(t=>t[1]).map(([name,n])=>name+' '+n).join(' · ');
      const entries=c.items.map(x=>`<li>${esc(names[x.kind])} · ${esc(x.title)}<span class="meta">${esc(KuAlerts.detail(x))}${x.done?' · 완료':x.required===false?' · 출결 제외':''}</span></li>`).join('');
      return `<section class="kuCourse"><label class="enable"><input type="checkbox" data-course="${i}" ${c.items.length||c.covered.length?'checked':'disabled'}>${esc(c.course)}</label>
        ${c.notes.length?'<div class="fine">'+esc(c.notes.join(' · '))+'</div>':''}
        ${c.issues.length?'<div class="fine warn">'+esc(c.issues.join(' · '))+'</div>':''}
        ${entries?'<details><summary>'+esc(summary)+'</summary><ul>'+entries+'</ul></details>':'<div class="fine">확인한 항목이 없어요.</div>'}</section>`;
    }).join('');
    dialog('고대 수업 '+count+'건 확인',`<p class="helper">${KuAlerts.formatTime(at)} · ${courses.length}과목<br>선택한 과목을 이 브라우저에 저장해요. 목록에 없거나 확인하지 못한 항목은 기존 기록을 유지해요.</p>
    ${at<get().kuLast?'<p class="warn">이전 조회 결과예요. 더 최근에 확인한 항목은 덮어쓰지 않아요.</p>':''}
    ${pending.reader<4||!pending.reader?'<p class="warn">이전 북마크예요. 본문을 읽으려면 고대 LMS 가져오기에서 v4를 새로 저장해 주세요.</p>':''}
    ${live?'<p class="fine">선택한 과목의 강의자료실 첫 페이지에서 저장하지 않은 글을 최신순으로 요약할 수 있어요.</p>':'<p class="fine">파일과 붙여넣기는 목록만 반영해요.</p>'}
    ${groups}<div class="savebar kuBar">
      ${live?'<div id="kuOptions"><label class="enable" id="kuRefreshLabel" hidden><input type="checkbox" id="kuRefresh"><span id="kuCount"></span></label><p class="fine" id="kuWarning"></p></div>':''}
      <div>${button('kuCommit','선택한 과목 반영','','wide primary','id="kuCommit"')}${live?button('kuAuto','반영하고 본문 요약','','wide primary','id="kuAuto" hidden'):''}</div></div>`);
    choices();
  }
  function showReview(packet,live=false){
    try{review(packet,live)}catch(err){dialog('수업 정보를 읽지 못했어요','<p>'+esc(err.message)+'</p>'+fileBox)}
  }
  modal.addEventListener('change',async e=>{
    if(e.target.matches('[data-course],#kuRefresh')){choices();return}
    if(e.target.id!=='kuFile')return;
    const file=e.target.files[0];
    if(!file)return;
    if(file.size>4000000){$('error').textContent='4MB 이하의 파일을 선택하세요.';return}
    try{const obj=JSON.parse(await file.text());if(e.target.isConnected)showReview(obj)}
    catch{if($('error'))$('error').textContent='수업 알림에서 저장한 JSON 파일을 선택해 주세요.'}
  });
  modal.addEventListener('close',()=>{pending=null});
  function start(){
    if(location.hash!=='#ku-review')return;
    const from=window.opener;
    history.replaceState(null,'',location.pathname+location.search);
    dialog('고대 수업 연결 중','<p>연결이 되지 않으면 LMS에서 파일로 저장한 뒤 여기에서 열어 주세요.</p>'+fileBox);
    if(!from)return;
    const stop=()=>{window.removeEventListener('message',accept);window.opener=null};
    function accept(e){
      if(e.source!==from||e.origin!==school||e.data?.type!=='ku-reader-1')return;
      if(e.data.reader===4)link(e.ports?.[0],from);
      stop();showReview(e.data,linked());
    }
    window.addEventListener('message',accept);
    modal.addEventListener('close',stop,{once:true});
    setTimeout(stop,30000);
    from.postMessage('ku-ready-1',school);
  }
  function action(act,i){
    if(act==='kuStop'){if(batch){batch.stop=true;paint()}return true}
    if(act==='kuRetry'){
      if(!batch||batch.running||!linked())throw Error('LMS를 다시 연결해 주세요.');
      runBatch([...batch.failed,...batch.queue.slice(batch.index)]);
      return true;
    }
    if(act==='kuDismiss'){if(!batch?.running){batch=null;render()}return true}
    if(act==='kuDigest'){digest();return true}
    if(act==='kuDigestPost'){postView(get().items[+i]);return true}
    if(act==='kuRead'){loadPost();return true}
    if(act==='kuGuide'){guide();return true}
    if(act==='kuBoard'){
      const choices=new Map(get().items.filter(x=>x.ku).map(x=>[x.courseId,x.course]));
      dialog('강의자료실 목록 보완',`<p class="helper">조회하지 못한 과목의 자료실만 추가해요. 기존 과제와 영상은 유지돼요.</p>
        <label>수강 과목<select id="kuBoardCourse"><option value="">과목 선택</option>${[...choices].map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join('')}</select></label>
        <label>강의자료실 표<textarea id="kuBoardText" rows="6" maxlength="200000" autocomplete="off" spellcheck="false" placeholder="게시글 제목&#9;2026-03-02 10:00"></textarea></label>
        <p class="fine">PC에서 복사한 표 또는 제목과 등록일시를 탭으로 구분한 목록을 붙여 넣으세요. 제목과 시각만 이 브라우저에 저장해요.</p>
        ${button('kuBoardRead','목록 확인','','wide primary')}`);
      return true;
    }
    if(act==='kuBoardRead'){
      const x=get().items.find(row=>row.ku&&row.courseId===$('kuBoardCourse').value);
      if(!x)throw Error('수강 과목을 선택해 주세요.');
      const {items,missed,problem}=readKuMaterials($('kuBoardText').value);
      if(missed||!items.length)throw Error(problem?'다시 확인해 주세요. '+problem:'제목과 등록일시가 포함된 목록을 넣어 주세요.');
      review({type:'ku-reader-1',reader:4,at:Date.now(),courses:[{id:x.courseId.slice(3),course:x.course,items,covered:['board']}]});
      return true;
    }
    if(act!=='kuCommit'&&act!=='kuAuto')return false;
    if(!pending)throw Error('가져올 수업 정보를 다시 확인해 주세요.');
    const selected=selection();
    if(!selected.length)throw Error('가져올 과목을 선택하세요.');
    if(request||batch?.running)throw Error('진행 중인 본문 조회를 마치거나 중지해 주세요.');
    const rows=selected.flatMap(c=>c.items),at=pending.at;
    if(act==='kuAuto'&&(!pending.live||!linked()))throw Error('LMS 연결이 끊겼어요. 다시 연결하거나 목록만 반영하세요.');
    const result=merge(get(),rows,at,selected);
    const queue=act==='kuAuto'?planPosts(get().items,rows,!!$('kuRefresh')?.checked).queue:[];
    commit(result);
    if(queue.length)runBatch(queue);
    return true;
  }
  function reset(){
    batch=null;pending=null;reader=null;
    if(request)clearTimeout(request.timer);
    request=null;channel?.close();channel=null;originWindow=null;
    $('kuHub').replaceChildren();$('kuHub').hidden=true;
  }
  return {action,start,postView,linked,paint,preview,reset};
}
root.KuLink={parse,merge,planPosts,install};
})(globalThis);
