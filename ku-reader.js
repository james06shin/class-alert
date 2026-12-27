// The same board parser runs in the bookmark and in the local table importer.
// Never take a whole row as the title; it could include the author and views.
function readKuMaterials(source,onRow){
  const clean=s=>String(s??'').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g,'').replace(/\s+/g,' ').trim();
  const text=e=>clean(e?.textContent)||clean(e?.innerText);
  function postedAt(raw){
    const m=clean(raw).match(/(?:^|[^\d])(\d{4})\s*[./년-]\s*(\d\d?)\s*[./월-]\s*(\d\d?)(?!\d)(?:[일.]?)(?:[\sT]*(?:\([^)]+\)\s*)?(오전|오후)?\s*(\d\d?)\s*:\s*(\d\d)(?::\d\d)?\s*(AM|PM)?)?/i);
    if(!m)return null;
    const [,y,month,d,am,h='0',min='0',suffix]=m;
    const meridian=(am||suffix||'').toUpperCase();
    if(+min>=60||+h>23||meridian&&+h>12)return null;
    const hour=meridian?+h%12+(/오후|PM/.test(meridian)?12:0):+h;
    const t=Date.UTC(+y,+month-1,+d,hour-9,+min);
    const check=new Date(t+32400000);
    return check.getUTCFullYear()===+y&&check.getUTCMonth()===+month-1&&check.getUTCDate()===+d?t:null;
  }
  const raw=typeof source==='string';
  let headers,rows;
  if(raw){
    rows=source.split(/\r?\n/).filter(s=>s.trim()).map(s=>s.split('\t'));
    headers=rows.length&&rows[0].some(v=>/^(제목|title|subject)/i.test(clean(v)))&&rows[0].some(v=>/등록일|작성일|createddate|posteddate/i.test(clean(v).replace(/\s/g,'')))?rows.shift():[];
  }else{
    headers=Array.from(source.querySelectorAll('thead th,thead td'),text);
    rows=Array.from(source.querySelectorAll('tbody tr'),tr=>Array.from(tr.cells));
  }
  const cols=headers.map(h=>clean(h).replace(/\s+/g,''));
  const title=cols.findIndex(h=>/제목|^title|^subject/i.test(h));
  const date=cols.findIndex(h=>/등록일|작성일|createddate|posteddate/i.test(h));
  const items=[],fail={title:0,date:0,shape:0};
  for(const cells of rows){
    let name='',time=null,target=null;
    if(!raw&&cells.length===1){
      const cell=cells[0];
      if(cell.colSpan>1){fail.shape++;continue}
      const blocks=Array.from(cell.children);
      target=blocks[0]?.querySelector('span,a')||blocks[0];
      name=text(target)||text(blocks[0]);
      for(const info of blocks.slice(1)){
        for(const el of info.querySelectorAll('time,span')){
          time=postedAt(text(el));
          if(time)break;
        }
        if(time)break;
      }
    }else{
      const simple=raw&&cells.length===2;
      // LearningX desktop has No, title, bookmark, author, created, views.
      const col=title>=0?title:simple?0:cells.length===6?1:-1;
      const stamp=date>=0?date:simple?1:cells.length===6?4:-1;
      if(col<0||stamp<0||col>=cells.length||stamp>=cells.length){fail.shape++;continue}
      name=raw?clean(cells[col]):clean(cells[col].innerText)||text(cells[col]);
      if(!raw&&onRow)target=cells[col].querySelector('div > span, a, span')||cells[col];
      time=raw?postedAt(cells[stamp]):postedAt(text(cells[stamp]))||postedAt(cells[stamp].innerText);
    }
    if(!name){fail.title++;continue}
    if(!time){fail.date++;continue}
    const item={kind:'board',title:name.slice(0,180),time};
    items.push(item);
    if(target&&onRow)onRow(item,target);
  }
  const problem=[['열 구분',fail.shape],['제목',fail.title],['등록일',fail.date]].filter(p=>p[1]).map(([name,n])=>name+' '+n+'건').join(', ');
  return {items,missed:fail.title+fail.date+fail.shape,problem};
}
// Both functions are included in the bookmark. No remote script or stored login data.
async function readKoreaCourses(materials){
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
  let child=null,timer,port,busy=false;
  function disconnect(){
    if(port){port.postMessage({type:'closed'});port.close();port=null}
  }
  window.addEventListener('pagehide',disconnect,{signal:abort.signal});
  abort.signal.addEventListener('abort',disconnect,{once:true});
  panel.addEventListener('close',()=>{abort.abort();clearTimeout(timer);panel.remove()});
  control('닫기',()=>panel.close()).style.float='right';
  make('div','고려대 · 수업 알림 v4','color:#971838;font-weight:700;font-size:13px');
  const heading=make('h2','수강 과목을 확인하고 있어요','margin:8px 0;font-size:21px;line-height:1.4');
  const note=make('div','과제와 공지, 영상 출석 마감, 강의자료실 첫 페이지를 확인해요. 영상과 게시글은 열지 않아요.','color:#585c69;font-size:14px');
  const details=make('div','','max-height:27vh;overflow:auto;margin:14px 0');
  const stage=make('div','','overflow:hidden');
  document.body.append(panel);panel.showModal();
  const bundle={type:'ku-reader-1',reader:4,at:Date.now(),courses:[]};
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const date=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))?Date.parse(s):null;
  const label=t=>String(t||'').replace(/\s+/g,' ').trim().slice(0,180);
  const kst=t=>new Date(t+32400000);
  function clock(s,reference){
    const eng=String(s).match(/([a-z]{3,})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\s+(?:at\s+)?(\d{1,2}):(\d\d)\s*(AM|PM)/i);
    const month=eng&&'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(eng[1].slice(0,3).toLowerCase())+1;
    const m=month?[null,eng[3],month,eng[2],eng[6].toUpperCase()==='PM'?'오후':'오전',eng[4],eng[5]]:
      String(s).match(/(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일(?:\s*\(.\))?\s*(오전|오후)?\s*(\d{1,2}):(\d\d)/);
    if(!m)return null;
    const hh=m[4]?Number(m[5])%12+(m[4]==='오후'?12:0):Number(m[5]);
    if(hh>23||+m[6]>59)return null;
    const year=kst(reference).getUTCFullYear();
    const years=m[1]?[+m[1]]:[year,year-1,year+1];
    return years.map(y=>Date.UTC(y,+m[2]-1,+m[3],hh-9,+m[6]))
      .filter(t=>kst(t).getUTCMonth()===+m[2]-1&&kst(t).getUTCDate()===+m[3])
      .sort((a,b)=>Math.abs(a-reference)-Math.abs(b-reference))[0]??null;
  }
  const problem=reason=>Object.assign(Error(),{reason});
  async function list(path){
    const c=new AbortController(),stop=()=>c.abort(),timeout=setTimeout(stop,15000);
    abort.signal.addEventListener('abort',stop,{once:true});
    try{
      const res=await fetch('/api/v1/'+path,{mode:'same-origin',credentials:'same-origin',redirect:'error',signal:c.signal,headers:{Accept:'application/json'}});
      if(!res.ok)throw problem(res.status===401?'로그인 필요':res.status===403?'접근 권한 없음':res.status===429?'요청이 많아요. 잠시 후 재시도':'응답 오류 '+res.status);
      const arr=await res.json();
      if(!Array.isArray(arr))throw problem('목록 형식 미지원');
      return arr;
    }finally{clearTimeout(timeout);abort.signal.removeEventListener('abort',stop)}
  }
  function videos(doc,ref,entry){
    const items=[],other=[];
    let missing=0;
    for(const row of doc.querySelectorAll('.xnmb-module_item-wrapper')){
      const period=row.querySelector('.xnlal-attendance-list-item-meta_data-lecture_periods');
      const title=row.querySelector('.xnmb-module_item-left-title');
      const id=title?.getAttribute('href')?.match(/\/modules\/items\/(\d+)/)?.[1];
      if(row.querySelector('.xnmb-module_item-icon.video_conference,.xnmb-module_item-icon.offline_attendance')){
        other.push(id);continue;
      }
      if(!period||!title?.innerText.trim()){
        if(row.querySelector('.xnmb-module_item-icon.mp4'))missing++;
        continue;
      }
      const end=period.querySelector('.xnlal-attendance-list-item-meta_data-lecture_periods-due_at')?.innerText||
        period.innerText.replace(/\u00a0/g,' ').split(/(?:출석\s*)?마감|Due\s*Date/i)[1];
      const time=clock(end,ref);
      const duration=Array.from(period.querySelectorAll('span')).map(el=>el.innerText.trim()).find(s=>/^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(s));
      const required=!row.querySelector('.xnmb-module_item-meta_data-not_attendance')&&!/출결\s*대상\s*아님|not (?:subject to|for) attendance/i.test(row.innerText);
      const done=!!row.querySelector('.xnmb-module_item-completed.completed,.xnmb-module_item-meta_data-attendance_status.attendance');
      items.push({kind:'video',id:id||'',title:label(title.innerText),time,done,required,duration});
    }
    if(missing)entry.issues.push('영상 '+missing+'건 정보 미확인');
    if(other.length){
      entry.nonVideos=other.filter(Boolean);
      entry.notes.push('실시간·오프라인 출석 '+other.length+'건 제외');
    }
    return items;
  }
  async function openPost(doc,table,post,channel){
    const matches=[];
    materials(table,(row,target)=>{
      if(row.title===post.title&&row.time===post.time)matches.push(target);
    });
    const target=matches[0];
    if(matches.length!==1||!target?.isConnected||target.closest('a,button')||channel!==port||abort.signal.aborted)
      throw problem('글을 정확히 찾지 못했어요. 목록을 다시 가져와 주세요.');
    target.click();
    const until=Date.now()+12000;
    let previous='',stable=0;
    while(Date.now()<until&&!abort.signal.aborted&&channel===port){
      await delay(300);
      const editor=doc.querySelector('.k-editor-content .ProseMirror[contenteditable="false"]');
      if(!editor||(target.isConnected&&target.getClientRects().length))continue;
      const before=Array.from(doc.querySelectorAll('span,div,h1,h2,h3')).filter(e=>e.compareDocumentPosition(editor)&4&&!e.contains(editor));
      if(!before.some(e=>label(e.innerText)===post.title))continue;
      const files=before.find(e=>!e.children.length&&/^(첨부파일|attachments?)$/i.test(label(e.innerText)))?.nextElementSibling;
      const names=Array.from(files?.children||[],el=>label(el.querySelector('span')?.innerText)).filter(Boolean);
      const body=editor.innerText.replace(/\r/g,'').replace(/\n{4,}/g,'\n\n\n').trim();
      const images=editor.querySelectorAll('img,video,iframe,object').length;
      const result={text:body.slice(0,40000),files:names.slice(0,60),images,shortened:body.length>40000||names.length>60};
      const sig=JSON.stringify(result);
      stable=sig===previous?stable+1:0;previous=sig;
      if(stable>=(body||images?2:5))return result;
    }
    throw problem('본문을 확인하지 못했어요. LMS에서 확인해 주세요.');
  }
  async function learning(course,tool,entry,ref,post,channel){
    const scale=Math.min(1,stage.clientWidth/1280);
    stage.style.height='150px';
    const frame=make('iframe','','display:block;border:0;width:1280px;max-width:none;height:420px;transform-origin:top left;transform:scale('+scale+')',stage);
    frame.title=tool===1?'주차학습 목록':'강의자료실 목록';
    frame.src='/courses/'+course+'/external_tools/'+tool;
    let clicked=false,stable=0,last=-1,reason='도구 화면을 열지 못함';
    const until=Date.now()+16000;
    let prior='',best=null;
    try{
      while(Date.now()<until&&!abort.signal.aborted&&(!post||channel===port)){
        await delay(320);
        const outer=frame.contentDocument;
        const doc=outer?.querySelector('iframe#tool_content')?.contentDocument;
        if(!doc?.body)continue;
        const body=doc.body.innerText;
        if(tool===1){
          reason='주차 목록 로딩 시간 초과';
          const n=doc.querySelectorAll('.xnmb-module_item-wrapper').length;
          const empty=!n&&doc.querySelector('.xnmb-module-wrapper')&&/모두\s*접기|collapse all/i.test(body)&&!doc.querySelector('[aria-busy=true]');
          if((n||empty)&&n===last)stable++;else stable=0;
          last=n;
          if(stable>=(n?3:7))return videos(doc,ref,entry);
          if(/학습\s*(요소|콘텐츠)[이가] 없습니다|no learning (?:items|content)/i.test(body))return [];
        }else if(!clicked){
          reason='게시판 메뉴 로딩 시간 초과';
          const link=Array.from(doc.querySelectorAll('li span,li a')).find(el=>/^(강의자료실|coursematerials|lecturematerials)$/i.test(el.innerText?.replace(/\s/g,'')));
          if(link){clicked=true;link.click();stable=0}
          else if(/생성된 게시판이 없습니다|no boards (?:have been created|available)/i.test(body))return null;
          else if(doc.querySelector('li')&&/전체 게시판|All Boards/i.test(body)){
            if(++stable>3)return null;
          }
        }else{
          reason='글 목록 로딩 시간 초과';
          const empty=/^(?:(?:등록된 )?게시(?:글|물)이 없습니다|There are no posts|No posts found)\.?$/im.test(body);
          let current=null,board=null;
          for(const table of doc.querySelectorAll('table')){
            if(!table.querySelector('tbody tr'))continue;
            const result=materials(table);
            if(!current||result.items.length>current.items.length){current=result;board=table}
          }
          if(current?.items.length){
            const key=JSON.stringify(current.items);
            stable=prior===key?stable+1:0;prior=key;
            best=current;
            if((!current.missed||post)&&stable>=2){
              if(post)return await openPost(doc,board,post,channel);
              return current.items;
            }
          }else if(empty&&!best){
            if(++stable>=3)return [];
          }else{
            stable=0;prior='';
            if(current?.missed)reason='읽지 못한 항목 · '+current.problem;
          }
        }
      }
      if(best&&!post){
        if(best.missed)entry.issues.push('자료실 미확인 · '+best.problem);
        return best.items;
      }
      throw problem(reason);
    }finally{frame.remove();stage.style.height=''}
  }
  function connect(remote){
    disconnect();
    const pipe=new MessageChannel(),channel=port=pipe.port1;
    channel.onmessage=async({data:q})=>{
      if(channel!==port||q?.type!=='post'||!Number.isSafeInteger(q.n))return;
      const reply=result=>channel.postMessage({type:'post',n:q.n,...result});
      const course=bundle.courses.find(c=>c.id===q.course);
      const post=course?.items.find(r=>r.kind==='board'&&r.title===q.title&&r.time===q.time);
      if(!post||busy)return reply({error:busy?'앞선 글을 확인 중이에요.':'최근 조회 목록에 없는 글이에요.'});
      busy=true;
      const status=note.textContent;
      note.textContent='선택한 게시글 한 건을 확인하고 있어요.';
      try{
        const detail=await learning(course.id,5,null,null,post,channel);
        if(typeof detail?.text!=='string')throw problem('현재 첫 페이지에서 글을 찾지 못했어요.');
        reply({detail});
      }catch(e){reply({error:e.reason||'LMS에서 글을 열 수 없어요.'})}
      finally{busy=false;if(port===channel)note.textContent=status}
    };
    remote.postMessage(bundle,portal,[pipe.port2]);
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
      const entry={id:String(c.id),course:label(c.name),items:[],issues:[],notes:[],covered:[]};
      bundle.courses.push(entry);
      const line=make('div',entry.course,'padding:8px 0;border-top:1px solid #eee;font-weight:600;font-size:13px',details);
      details.scrollTop=details.scrollHeight;
      async function read(name,kinds,fn){
        if(abort.signal.aborted)return;
        heading.textContent=(index+1)+' / '+courses.length+' 과목 · '+name+' 확인 중';
        try{
          const rows=await fn();
          if(rows===null){entry.notes.push(name+' 없음');return}
          entry.covered.push(...kinds);
          if(!rows.length&&name==='주차학습')entry.notes.push('영상 0건');
          if(!rows.length&&name==='강의자료실')entry.notes.push('자료실 글 0건');
          if(rows.length>=100)entry.issues.push(name+' 최대 100건');
          const unknown=rows.filter(r=>!r.time&&r.kind==='video'&&r.required).length;
          if(unknown)entry.issues.push('영상 마감 '+unknown+'건 미확인');
          if(rows.some(r=>!r.title))entry.issues.push(name+' 제목 일부 미확인');
          entry.items.push(...rows.filter(r=>r.title));
        }catch(e){entry.issues.push(name+' · '+(e.reason||(e.name==='AbortError'?'응답 시간 초과':'응답을 읽지 못함')))}
      }
      await read('과제',['assignment','quiz'],async()=>(await list('courses/'+c.id+'/assignments?include[]=submission&per_page=100')).map(x=>({
        kind:x.quiz_id?'quiz':'assignment',id:String(x.id),title:label(x.name),time:date(x.due_at),
        done:x.submission?!!(x.submission.excused||(!x.submission.missing&&(x.submission.submitted_at||['submitted','graded','pending_review'].includes(x.submission.workflow_state)))):null
      })));
      const end=new Date().toISOString(),start=new Date(Date.now()-30*86400000).toISOString();
      await read('공지',['notice'],async()=>(await list('announcements?context_codes[]=course_'+c.id+'&start_date='+start+'&end_date='+end+'&per_page=100')).map(x=>({
        kind:'notice',id:String(x.id),title:label(x.title),time:date(x.posted_at||x.created_at)
      })).filter(x=>x.time));
      const ref=date(c.term?.start_at)||date(c.start_at);
      await read('주차학습',['video'],()=>learning(c.id,1,entry,ref?ref+60*86400000:Date.now()));
      await read('강의자료실',['board'],()=>learning(c.id,5,entry));
      const summary=['과제·퀴즈','공지','영상','자료실'].map((name,i)=>{
        const kinds=[['assignment','quiz'],['notice'],['video'],['board']][i];
        const n=entry.items.filter(r=>kinds.includes(r.kind)).length;
        return n?name+' '+n:null;
      }).filter(Boolean);
      make('div',[entry.items.length+'건',...summary].join(' · '),'color:#177355;font-weight:400',line);
      if(entry.notes.length)make('div',entry.notes.join(' · '),'color:#686a77;font-weight:400',line);
      if(entry.issues.length)make('div',entry.issues.join(' · '),'color:#9a4120;font-weight:500',line);
    }
    if(abort.signal.aborted)return;
    const total=bundle.courses.reduce((n,c)=>n+c.items.length,0);
    heading.textContent=courses.length+'과목에서 '+total+'건 확인';
    const warnings=bundle.courses.filter(c=>c.issues.length).length;
    if(warnings)make('div',warnings+'과목에 확인할 항목이 있어요. 위 목록을 확인하세요.','color:#9a4120;font-size:13px;margin-bottom:8px');
    note.textContent='과목명, 항목 번호, 제목·시각·상태를 수업 알림 탭으로 보내요. 본문을 읽으려면 이 창을 유지하세요. 요청한 글만 열어 본문과 첨부 이름을 전달하며 조회수가 오를 수 있어요.';
    if(!total)return;
    window.addEventListener('message',e=>{
      if(!child||e.source!==child||e.origin!==portal||e.data!=='ku-ready-1')return;
      clearTimeout(timer);
      connect(child);child=null;
      note.textContent='본문을 읽으려면 이 창을 열어 두세요. 수업 알림에서 요청한 글만 열고 본문과 첨부 이름을 전달해요. 글을 열면 조회수가 오를 수 있어요.';
    },{signal:abort.signal});
    control('수업 알림에서 확인',openReview,true);
    control('파일로 저장',saveFile);
    make('div','파일에는 개인 수업 정보가 포함돼요. 다른 사람과 공유하지 마세요.','font-size:12px;color:#676b77;margin-top:5px');
  }
  await collect();
}
