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
function install({$,esc,dialog,button,modal,commit,get}){
  let pending=null;
  const fileBox='<label class="kuFile">수업 알림 파일 불러오기<input type="file" accept=".json,application/json" id="kuFile"></label>';
  function guide(){
    const checked=get().kuLast;
    dialog('고려대 LMS 가져오기',`<p class="helper">PC에서 처음 한 번만 즐겨찾기를 추가하세요. 그다음부터는 고대 LMS에서 즐겨찾기를 누르면 수강 과목을 한 번에 확인해요.</p>
      <div class="kuBox"><b>아래 버튼을 북마크바로 끌어 놓으세요.</b>
      <a id="kuMark" draggable="true" title="고대 수업 확인 v2">고대 수업 확인 v2</a>
      <span class="fine" id="kuHint">Chrome에서 북마크바가 안 보이면 Ctrl + Shift + B</span></div>
      <p class="fine">기존 북마크는 자동으로 바뀌지 않아요. 자료실과 영어 마감일 수정본은 v2를 새로 저장해 실행하세요.</p>
      <ol><li><a class="kuLogin" href="https://lms.korea.ac.kr/" target="_blank" rel="noopener noreferrer">고대 LMS 열기 ↗</a>에서 로그인 후 <b>내 강의실</b>로 이동하세요.</li>
      <li>주소가 <b>mylms.korea.ac.kr</b>인 화면에서 저장한 <b>고대 수업 확인</b>을 누르세요.</li>
      <li>조회가 끝나면 <b>수업 알림에서 확인</b>을 눌러 과목별 결과를 검토하고 저장하세요.</li></ol>
      <p class="fine">과제·퀴즈, 최근 30일 공지, 주차학습 영상, 강의자료실 첫 페이지를 확인해요. 실행한 시점에만 갱신해요. 과목 구성과 브라우저 정책에 따라 일부 목록이 열리지 않을 수 있어요.</p>
      <p class="fine">즐겨찾기는 로그인된 LMS에서 실행되는 스크립트예요. 비밀번호를 입력받지 않으며 선택한 자료는 브라우저에만 저장해요. <a href="./ku-reader.js" target="_blank" rel="noopener noreferrer" class="kuLogin">코드 확인 ↗</a></p>
      ${checked?'<p class="fine">마지막 반영 · '+KuAlerts.formatTime(checked)+'</p>':''}
      <details><summary>창 연결이 안 되거나 파일을 저장했다면</summary>${fileBox}</details>`);
    const mark=$('kuMark');
    mark.href='javascript:'+encodeURIComponent('void ('+readKoreaCourses.toString()+')()');
    mark.addEventListener('click',e=>{e.preventDefault();$('kuHint').textContent='여기서는 버튼을 북마크바에 끌어 놓고, LMS 내 강의실에서 저장한 북마크를 누르세요.'});
  }
  function review(packet){
    pending=parse(packet);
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
    ${pending.reader!==2?'<p class="warn">이전 북마크로 조회했어요. 고대 LMS 가져오기에서 v2를 새로 저장하면 자료실과 영어 날짜를 더 정확히 읽어요.</p>':''}
    ${groups}<div class="savebar">${button('kuCommit','선택한 과목 반영','','wide primary')}</div>`);
  }
  function showReview(packet){
    try{review(packet)}catch(err){dialog('수업 정보를 읽지 못했어요','<p>'+esc(err.message)+'</p>'+fileBox)}
  }
  modal.addEventListener('change',async e=>{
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
      stop();showReview(e.data);
    }
    window.addEventListener('message',accept);
    modal.addEventListener('close',stop,{once:true});
    setTimeout(stop,30000);
    from.postMessage('ku-ready-1',school);
  }
  function action(act){
    if(act==='kuGuide'){guide();return true}
    if(act!=='kuCommit')return false;
    if(!pending)throw Error('가져올 수업 정보를 다시 확인해 주세요.');
    const selected=Array.from(modal.querySelectorAll('[data-course]:checked'),el=>pending.courses[Number(el.dataset.course)]);
    if(!selected.length)throw Error('가져올 과목을 선택하세요.');
    commit(merge(get(),selected.flatMap(c=>c.items),pending.at,selected));
    return true;
  }
  return {action,start};
}
root.KuLink={parse,merge,install};
})(globalThis);
