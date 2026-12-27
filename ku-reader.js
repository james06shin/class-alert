// This entire function is the bookmark. No remote script or stored login data.
async function readKoreaCourses(){
  'use strict';
  if(location.origin!=='https://mylms.korea.ac.kr'||window!==top){
    alert('고려대 LMS에 로그인하고 내 강의실(대시보드)에서 이 즐겨찾기를 눌러 주세요.');
    return;
  }
  if(document.getElementById('ku-course-reader'))return;
  const portal='https://james06shin.github.io';
  const panel=document.createElement('dialog');
  panel.id='ku-course-reader';
  panel.style.cssText='box-sizing:border-box;padding:24px;width:min(94vw,550px);max-height:88vh;border:1px solid #ddd;border-radius:18px;background:white;color:#23232b;box-shadow:0 12px 48px #0003;line-height:1.6;font:15px/1.65 system-ui,sans-serif;overflow:auto';
  const make=(tag,text='',style='',parent=panel)=>{
    const el=document.createElement(tag);
    el.textContent=text;el.style.cssText=style;parent.append(el);return el;
  };
  const control=(text,fn,main=false)=>{
    const b=make('button',text,'margin:4px 6px 4px 0;padding:9px 13px;border:0;border-radius:9px;cursor:pointer;font-weight:700;background:'+(main?'#971838;color:white':'#f1f2f6;color:#42434d'));
    b.type='button';b.onclick=fn;return b;
  };
  const abort=new AbortController();
  let child=null,timer;
  panel.addEventListener('close',()=>{abort.abort();clearTimeout(timer);panel.remove()});
  control('닫기',()=>panel.close()).style.float='right';
  make('div','고려대 · 수업 알림','color:#971838;font-weight:700;font-size:13px');
  const heading=make('h2','수강 과목을 확인하고 있어요','margin:8px 0;font-size:21px;line-height:1.4');
  const note=make('div','과제와 공지, 영상 출석 마감, 강의자료실 첫 페이지를 확인해요. 영상과 게시글은 열지 않아요.','color:#585c69;font-size:14px');
  const details=make('div','','max-height:27vh;overflow:auto;margin:14px 0');
  const stage=make('div');
  document.body.append(panel);panel.showModal();
  const bundle={type:'ku-reader-1',at:Date.now(),courses:[]};
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const date=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))?Date.parse(s):null;
  const label=t=>String(t||'').replace(/\s+/g,' ').trim().slice(0,180);
  const kst=t=>new Date(t+32400000);
  function clock(s,reference){
    const m=String(s).match(/(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일(?:\s*\(.\))?\s*(오전|오후)?\s*(\d{1,2}):(\d\d)/);
    if(!m)return null;
    const hh=m[4]?Number(m[5])%12+(m[4]==='오후'?12:0):Number(m[5]);
    if(hh>23||+m[6]>59)return null;
    const year=kst(reference).getUTCFullYear();
    const years=m[1]?[+m[1]]:[year,year-1,year+1];
    return years.map(y=>Date.UTC(y,+m[2]-1,+m[3],hh-9,+m[6]))
      .filter(t=>kst(t).getUTCMonth()===+m[2]-1&&kst(t).getUTCDate()===+m[3])
      .sort((a,b)=>Math.abs(a-reference)-Math.abs(b-reference))[0]??null;
  }
  async function list(path){
    const c=new AbortController(),stop=()=>c.abort(),timeout=setTimeout(stop,15000);
    abort.signal.addEventListener('abort',stop,{once:true});
    try{
      const res=await fetch('/api/v1/'+path,{mode:'same-origin',credentials:'same-origin',redirect:'error',signal:c.signal,headers:{Accept:'application/json'}});
      if(!res.ok)throw Error();
      const arr=await res.json();
      if(!Array.isArray(arr))throw Error();
      return arr;
    }finally{clearTimeout(timeout);abort.signal.removeEventListener('abort',stop)}
  }
  function videos(doc,ref){
    const items=[];
    for(const row of doc.querySelectorAll('.xnmb-module_item-wrapper')){
      const period=row.querySelector('.xnlal-attendance-list-item-meta_data-lecture_periods');
      const title=row.querySelector('.xnmb-module_item-left-title');
      if(!period||!title)continue;
      const end=period.innerText.replace(/\u00a0/g,' ').match(/(?:출석\s*)?마감\s*[:：]?\s*([^종]+)/)?.[1];
      const time=clock(end,ref);
      const duration=Array.from(period.querySelectorAll('span')).map(el=>el.innerText.trim()).find(s=>/^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(s));
      const required=!row.querySelector('.xnmb-module_item-meta_data-not_attendance')&&!/출결\s*대상\s*아님/.test(row.innerText);
      const done=!!row.querySelector('.xnmb-module_item-completed.completed,.xnmb-module_item-meta_data-attendance_status.attendance');
      const id=title.getAttribute('href')?.match(/\/modules\/items\/(\d+)/)?.[1];
      items.push({kind:'video',id:id||'',title:label(title.innerText),time,done,required,duration});
    }
    return items;
  }
  function materials(table){
    const headers=Array.from(table.querySelectorAll('thead th'),e=>e.innerText.trim());
    const title=headers.indexOf('제목'),posted=headers.findIndex(t=>/등록일|작성일/.test(t));
    if(title<0||posted<0)throw Error();
    const items=[];
    for(const row of table.querySelectorAll('tbody tr')){
      const cells=row.querySelectorAll('td');
      if(!cells[title]||!cells[posted])continue;
      const v=cells[posted].innerText.trim().match(/(\d{4})[.-](\d{2})[.-](\d{2})(?:\s+(\d\d:\d\d))?/);
      if(!v)continue;
      items.push({kind:'board',title:label(cells[title].innerText),time:date(v[1]+'-'+v[2]+'-'+v[3]+'T'+(v[4]||'00:00')+':00+09:00')});
    }
    return items;
  }
  async function learning(course,tool,ref){
    const frame=make('iframe','','display:block;border:1px solid #e5e6eb;width:100%;height:135px;border-radius:8px',stage);
    frame.title=tool===1?'주차학습 목록':'강의자료실 목록';
    frame.src='/courses/'+course+'/external_tools/'+tool;
    let clicked=false,stable=0,last=-1;
    const until=Date.now()+16000;
    try{
      while(Date.now()<until&&!abort.signal.aborted){
        await delay(320);
        const outer=frame.contentDocument;
        const doc=outer?.querySelector('iframe#tool_content')?.contentDocument;
        if(!doc?.body)continue;
        if(tool===1){
          const n=doc.querySelectorAll('.xnmb-module_item-wrapper').length;
          if(n&&n===last)stable++;else stable=0;
          last=n;
          if(stable>=2){
            const rows=videos(doc,ref);
            if(doc.querySelectorAll('.xnmb-module_item-icon.mp4').length>rows.length)throw Error();
            return rows;
          }
          if(/학습(요소| 콘텐츠)가 없습니다/.test(doc.body.innerText))return [];
        }else if(!clicked){
          const link=Array.from(doc.querySelectorAll('li span,li a')).find(el=>el.innerText?.replace(/\s/g,'')==='강의자료실');
          if(link){clicked=true;link.click()}
          else if(doc.querySelector('li')&&doc.body.innerText.includes('전체 게시판')){
            if(++stable>3)return null;
          }
        }else{
          const table=Array.from(doc.querySelectorAll('table')).find(t=>t.querySelector('thead')?.innerText.includes('제목'));
          if(table?.querySelector('tbody tr')){
            const rows=materials(table);
            if(rows.length)return rows;
          }
          if(/게시(글|물)이 없습니다/.test(doc.body.innerText))return [];
        }
      }
      throw Error();
    }finally{frame.remove()}
  }
  function openReview(){
    const warning=()=>{note.textContent='창 연결이 안 되면 파일을 저장한 후 수업 알림의 고대 LMS 메뉴에서 불러오세요.'};
    clearTimeout(timer);
    child=window.open(portal+'/class-alert/#ku-review','_blank');
    if(!child){warning();return}
    timer=setTimeout(warning,10000);
  }
  function saveFile(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(bundle)],{type:'application/json'}));
    const a=make('a');a.href=url;a.download='ku-classes.json';a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),15000);
  }
  async function collect(){
    let courses;
    try{
      courses=(await list('courses?enrollment_state=active&enrollment_type=student&include[]=term&per_page=100')).filter(c=>/^\d+$/.test(c.id)&&c.name);
      if(!courses.length)throw Error();
    }catch{
      heading.textContent='수강 과목을 확인하지 못했어요';
      note.textContent='내 강의실에서 로그인 상태와 수강 과목을 확인한 다음 다시 눌러 주세요. 접근이 제한된 환경에서는 동작하지 않을 수 있어요.';
      return;
    }
    for(const [index,c] of courses.entries()){
      if(abort.signal.aborted)return;
      const entry={id:String(c.id),course:label(c.name),items:[],issues:[]};
      bundle.courses.push(entry);
      const line=make('div',entry.course,'padding:8px 0;border-top:1px solid #eee;font-weight:600;font-size:13px',details);
      details.scrollTop=details.scrollHeight;
      async function read(name,fn){
        if(abort.signal.aborted)return;
        heading.textContent=(index+1)+' / '+courses.length+' 과목 · '+name+' 확인 중';
        try{
          const rows=await fn();
          if(rows===null){entry.issues.push(name+' 없음');return}
          if(rows.length>=100)entry.issues.push(name+' 최대 100건');
          if(rows.some(r=>!r.title||(!r.time&&r.kind==='video'&&r.required)))entry.issues.push(name+' 일부 정보 미확인');
          entry.items.push(...rows.filter(r=>r.title));
        }catch{entry.issues.push(name+' 확인 실패')}
      }
      await read('과제',async()=>(await list('courses/'+c.id+'/assignments?include[]=submission&per_page=100')).map(x=>({
        kind:x.quiz_id?'quiz':'assignment',id:String(x.id),title:label(x.name),time:date(x.due_at),
        done:x.submission?!!(x.submission.excused||(!x.submission.missing&&(x.submission.submitted_at||['submitted','graded','pending_review'].includes(x.submission.workflow_state)))):null
      })));
      const end=new Date().toISOString(),start=new Date(Date.now()-30*86400000).toISOString();
      await read('공지',async()=>(await list('announcements?context_codes[]=course_'+c.id+'&start_date='+start+'&end_date='+end+'&per_page=100')).map(x=>({
        kind:'notice',id:String(x.id),title:label(x.title),time:date(x.posted_at||x.created_at)
      })).filter(x=>x.time));
      const ref=date(c.term?.start_at)||date(c.start_at);
      await read('주차학습',()=>learning(c.id,1,ref?ref+60*86400000:Date.now()));
      await read('강의자료실',()=>learning(c.id,5));
      make('div',entry.items.length+'건'+(entry.issues.length?' · '+entry.issues.join(' · '):''),'color:'+(entry.issues.length?'#9a4120':'#177355')+';font-weight:400',line);
    }
    if(abort.signal.aborted)return;
    const total=bundle.courses.reduce((n,c)=>n+c.items.length,0);
    heading.textContent=courses.length+'과목에서 '+total+'건 확인';
    note.textContent='과제·퀴즈, 최근 30일 공지, 영상, 강의자료실 첫 페이지 기준이에요. 과목명, 항목 번호와 제목·시각·상태를 수업 알림 탭으로 보낼 수 있어요. 서버에는 저장하지 않아요.';
    if(!total)return;
    window.addEventListener('message',e=>{
      if(!child||e.source!==child||e.origin!==portal||e.data!=='ku-ready-1')return;
      clearTimeout(timer);
      child.postMessage(bundle,portal);child=null;
      note.textContent='수업 알림 탭에서 확인 후 저장하세요. 이 창은 닫아도 돼요.';
    },{signal:abort.signal});
    control('수업 알림에서 확인',openReview,true);
    control('파일로 저장',saveFile);
    make('div','파일에는 개인 수업 정보가 포함돼요. 다른 사람과 공유하지 마세요.','font-size:12px;color:#676b77;margin-top:5px');
  }
  await collect();
}
