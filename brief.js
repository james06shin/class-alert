(function(root){
'use strict';
// Dates are interpreted in Korea, relative to the publication date of the post.
const dates=/(?<![\d./-])(?<!\d:)(?:(\d{4}|\d{2})\s*(?:년|[./-])\s*)?(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})(?!\d)\s*일?|(?:이번|다음|금|차)\s*주\s*[월화수목금토일]요일|오늘|금일|내일|익일|모레/g;
const clocks=/(?<!\d)(?:(오전|오후|아침|저녁|밤|낮|am|pm)\s*)?(\d{1,2})\s*(?::\s*(\d{2})(?!\d)|시(?!간)(?:\s*(\d{1,2})\s*분|\s*(반))?)\s*(am|pm)?|정오/gi;
const pad=n=>String(n).padStart(2,'0');
const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
function dateValue(m,base){
  if(!m[2]){
    const s=m[0].replace(/\s/g,'');
    if(s.endsWith('요일')){
      const monday=(new Date(base).getUTCDay()+6)%7;
      return shift(base,'월화수목금토일'.indexOf(s.at(-3))-monday+(/^(다음|차)/.test(s)?7:0));
    }
    return shift(base,({오늘:0,금일:0,내일:1,익일:1,모레:2})[s]);
  }
  const year=+base.slice(0,4);
  const years=m[1]?[Number(m[1].padStart(4,'20'))]:[year,year+1,year-1];
  const distance=d=>Math.abs(Date.parse(d)-Date.parse(base));
  const ds=years.map(y=>[y,pad(m[2]),pad(m[3])].join('-')).sort((a,b)=>distance(a)-distance(b))[0];
  return Number.isFinite(Date.parse(ds))&&shift(ds,0)===ds?ds:'';
}
function clockValue(m){
  if(m[0]==='정오')return '12:00';
  let hour=+m[2];
  const min=m[5]?30:+(m[3]||m[4]||0),part=m[1]||m[6];
  if(min>59||hour>24||hour===24&&min||part&&(hour>12||hour<1))return '';
  if(!part&&hour>=1&&hour<=12&&m[0].includes('시'))return '';
  if(part)hour=hour%12+(/오후|저녁|밤|낮|pm/i.test(part)?12:0);
  return pad(hour)+':'+pad(min);
}
function schedule(line,base,deadline){
  let ds=[...line.matchAll(dates)],ts=[...line.matchAll(clocks)];
  const notes=[];
  if(ds.length===2&&ds[1][2]&&!ds[0][2]&&dateValue(ds[0],base)===dateValue(ds[1],base))ds=ds.slice(1);
  const ambiguous={day:'',time:'',note:'여러 시점이 있어요. 원문 확인'};
  if(!deadline&&ds.length<=1&&ts.length===2&&/^\s*(?:[~～–-]|부터)\s*$/.test(line.slice(ts[0].index+ts[0][0].length,ts[1].index))){
    ts=ts.slice(0,1);
    notes.push('시작 시각');
  }
  // Only prefer the destination when the wording identifies an explicit change or range.
  if(ds.length>1||ts.length>1){
    const list=ds.length>1?ds:ts;
    const between=line.slice(list[0].index+list[0][0].length,list[1].index);
    const change=/→|⇒|->|에서|변경\s*후/.test(between)&&/변경|연장|연기|조정|→|⇒|->/.test(line);
    const range=deadline&&/부터|[~～]/.test(between)&&/까지|마감|기한|기간/.test(line);
    if(list.length>2||!(change||range))return ambiguous;
    if(ds.length>1)ts=ts.filter(m=>m.index>ds[1].index);
    ds=ds.slice(-1);ts=ts.slice(-1);
  }
  const d=ds[0];
  let day=d?dateValue(d,base):'',time=ts[0]?clockValue(ts[0]):'';
  if(d?.[2]&&!d[1]&&day)notes.push('연도 추정');
  if(d&&!d[2])notes.push('게시일 기준');
  if(time==='24:00'){
    if(day){day=shift(day,1);time='00:00';notes.push('다음 날 0시')}
    else time='';
  }
  if(!day)notes.push('날짜 확인');
  if(!time)notes.push(ts[0]?'시간·오전/오후 확인':'시간 확인');
  return {day,time,note:notes.join(' · ')};
}
const assignment=/과제|레포트|리포트|보고서|제출|숙제|과업|프로젝트|포트폴리오|에세이|(?:초고|초안|완성본)\s*마감/;
const video=/동영상|영상|녹화|시청|수강\s*기간|출석\s*인정/;
const exam=/중간\s*(?:고사|시험)|기말\s*(?:고사|시험)|시험|퀴즈/;
const deadline=/마감|제출|기한|기일|까지|연장|기간|시청\s*완료/;
const room=/강의실|수업\s*(?:장소|강의실)|강의\s*장소|시험장/;
const negation=/않|아닙|아님|아니|아닌|없|취소|잘못|정상\s*(?:수업|진행)|철회|불가|미정|미확정|여부|검토\s*중|[?？]/;
function classify(line,heading){
  const result=[];
  const add=(label,kind='event',detail='')=>result.push({label,kind,detail});
  const timed=!!line.match(dates)||!!line.match(clocks);
  // A post title can mention several unrelated dates. Inherit a single topic
  // only for short field values, never all the keywords from the post title.
  const own=/휴강|보강|시청|출석|영상|강의실/.test(line)||assignment.test(line)||exam.test(line);
  const field=/^\s*[-•▶*]?\s*(?:일시|일정|날짜|시간|일자|변경\s*후)\s*[:：]/.test(line)||
    /^(?:\d|내일|오늘|모레|이번\s*주|다음\s*주)/.test(line)&&line.length<=38&&!/[가-힣]{2}/.test(line.replace(/오전|오후|까지|내일|오늘|모레|요일/g,''));
  let s=line;
  if(!own&&!negation.test(heading)){
    if(room.test(heading)&&/→|\d{2,4}호/.test(line))s='강의실 변경 '+line;
    else if(assignment.test(heading)&&/기한|마감|제출일|연장/.test(line))s='과제 '+line;
    else if(video.test(heading)&&deadline.test(line))s='영상 '+line;
    else if(timed&&field){
      const topics=[heading.match(exam)?.[0],/휴강/.test(heading)&&'휴강',/보강/.test(heading)&&'보강',
        assignment.test(heading)&&!/(강의|수업)\s*시간|모둠\s*활동/.test(line)&&'과제 마감',video.test(heading)&&'영상 마감'].filter(Boolean);
      if(topics.length===1)s=topics[0]+' '+line;
    }
  }
  if(negation.test(s))return result;
  const online=/비대면|온라인|원격|zoom|줌/i.test(s);
  const mode=/영상|동영상|녹화/.test(s)?'온라인 영상':/zoom|줌/i.test(s)?'Zoom':online?'비대면':/대면|오프라인/.test(s)?'대면':'';
  if(/휴강|수업\s*(?:을\s*)?쉽니다/.test(s))add('휴강');
  if(/보강|대체\s*강의/.test(s))add('보강','event',mode);
  if(mode&&!result.length&&/변경|전환|대체|진행/.test(s)&&/강의|수업|전환/.test(s))add(mode+' 수업');
  if(room.test(s)&&/변경|이동|바뀌|새\s*강의실|→/.test(s)){
    const rooms=s.match(/(?:[가-힣A-Za-z0-9]+(?:관|동|센터)\s*)?[A-Za-z]?\d{2,4}\s*호(?:실)?/g);
    add(/시험장/.test(s)?'시험장 변경':'강의실 변경','event',rooms?.at(-1)||'');
  }
  if(timed&&(exam.test(s)||/고사장/.test(s)&&/입실|퇴실/.test(s))&&!/(?:시험|고사)\s*(?:범위|문제|대비|성적|결과|해설)|시험지|유의사항|신분증|배정\s*명단/.test(s)&&!assignment.test(s)&&!result.length){
    const label=/입실/.test(s)?'시험장 입실':/퇴실/.test(s)?'시험장 퇴실':/중간/.test(s)?'중간고사':/기말/.test(s)?'기말고사':/퀴즈/.test(s)?'퀴즈':'시험';
    add(label,label==='퀴즈'?'quiz':'event');
  }
  if(!result.length&&timed&&(deadline.test(s)||/과제\s*[:：]/.test(s))&&!/권장|추천|제출\s*여부|제출한\s*(?:분|학생)|제출\s*완료한|발표합니다|설문\s*조사.{0,14}종료|선택자\s*수/.test(s)){
    if(assignment.test(s)){
      const subject=line.match(/(?:^|[-•\s])(초고|초안|완성본|최종본|수정본|개요|최종\s*보고서)\s*제출/)?.[1]||'';
      add(/연장/.test(s)?'과제 기한 연장':/변경|연기|조정|→|⇒|->/.test(s)?'과제 기한 변경':'과제 마감','assignment',subject);
    }else if(video.test(s)&&/시청|출석|수강|기한|마감|까지/.test(s)){
      add('출석 인정 기한','video');
    }
  }
  return result;
}
function analyze({text,title='',posted=Date.now()}){
  const base=Plan.day(posted),findings=[],seen=new Set();
  let heading=title.slice(0,180);
  const lines=text.slice(0,40000).trim().replace(/\r/g,'')
    .replace(/^[ \t]*\d{1,2}\.[ \t]+(?=\d{1,2}\s*(?:월|[/-])\s*\d)/gm,'')
    .replace(/\([ \t]{0,3}[※*]?([^()\n]{0,25}(?:\([월화수목금토일]\))?[^()\n]{0,10}휴강[^()\n]{0,6})\)/g,'\n$1\n')
    .replace(/([:：])\s*\n\s*/g,'$1 ')
    .split(/\n+|(?<=[!?。])\s+|(?<!\d)\.\s+|[;；]|\s+\/\s+(?=[가-힣]{2})|(?<=하며|하고|이고|이며|되며|합니다|입니다)\s+(?=\S)/)
    .flatMap(s=>/휴강(?:일)?\s*[:：]/.test(s)&&!assignment.test(s)?[s]:s.split(/[,，]\s*/));
  for(const raw of lines){
    const line=raw.trim();
    if(!line)continue;
    const last=findings.at(-1);
    if(last&&/^(?:[-•]\s*)?(?:시험\s*)?장소\s*[:：]/.test(line)&&exam.test(last.label)&&!negation.test(line)){
      last.detail=line.split(/[:：]/).slice(1).join(':').trim().slice(0,60);
      last.evidence+='\n'+line;
      continue;
    }
    if(lines.length>1&&line.length<60&&!line.match(dates)&&!negation.test(line)&&
       /(?:안내|공지|일시|기한|일정|마감|연장|변경|휴강|보강|제출|시험|고사|\])$/.test(line)){
      if(/휴강|보강/.test(line)||assignment.test(line)||exam.test(line)||video.test(line)||room.test(line))heading=line;
      continue;
    }
    const kinds=classify(line,heading);
    if(!kinds.length)continue;
    const timing=schedule(line,base,kinds.some(x=>x.kind==='assignment'||x.kind==='video'||x.kind==='quiz'&&deadline.test(line)));
    if(kinds.length>1&&timing.day){
      timing.day=timing.time='';timing.note='일정별 날짜 확인';
    }
    const days=kinds.length===1&&kinds[0].label==='휴강'?[...line.matchAll(dates)]:[];
    const listed=days.length>=2&&days.length<=6&&!line.match(clocks)&&days.every((d,i)=>!i||
      /^\s*(?:\([월화수목금토일](?:요일)?\))?\s*(?:\/|,|·|및|와|과)\s*$/.test(line.slice(days[i-1].index+days[i-1][0].length,d.index)));
    const times=listed?days.map(d=>schedule(d[0],base,false)):[timing];
    for(const item of kinds)for(const when of times){
      const key=[item.label,item.detail,when.day,when.time,when.day&&when.time?'':line].join('|');
      if(seen.has(key))continue;
      seen.add(key);
      findings.push({...item,...when,evidence:line});
      if(findings.length===12)return findings;
    }
  }
  // Some notices put the only deadline in the title. Avoid reviving a date
  // superseded or explicitly withdrawn in the body.
  if(title&&assignment.test(title)&&/기한|마감/.test(title)&&!negation.test(title)&&
    !findings.some(it=>it.kind==='assignment')&&!/(?:제출|과제|마감|기한).{0,25}(?:폐지|취소|연장|변경|필요.{0,4}없)|(?:기한|마감).{0,6}없/.test(text)){
    const when=schedule(title,base,true);
    if(when.day&&when.time)findings.push({kind:'assignment',label:'과제 마감',detail:'',...when,evidence:'제목 · '+title});
  }
  return findings.filter(it=>!(it.kind==='assignment'&&it.day&&!it.time&&/과제\s*[:：]/.test(it.evidence)&&
    findings.some(other=>other.kind===it.kind&&other.day===it.day&&other.time)));
}
function install({$,button,dialog,esc,modal,get,save,showTasks}){
  let source=null,items=[];
  modal.addEventListener('close',()=>{source=null;items=[]});
  function open(){
    dialog('공지 요약',`<div id="briefInput"><p class="helper">공지에서 과제 기한, 휴강·보강, 시험과 강의실 변경을 찾아요. 글은 이 브라우저에서만 분석해요.</p>
      <div class="boxhead"><b>공지 본문</b>${button('briefDemo','예시로 보기','copy')}</div>
      <textarea id="briefText" aria-label="공지 본문" rows="5" maxlength="40000" placeholder="여기에 공지를 붙여 넣으세요.&#10;예) 내일 수업은 휴강합니다. 과제는 모레 오후 6시까지 제출해 주세요."></textarea>
      <div class="pair"><label>과목명 <small>선택</small><input id="briefCourse" placeholder="내 수업" maxlength="80"></label>
      <label>게시일<input id="briefPosted" type="date" min="2000-01-01" max="2099-12-31" value="${Plan.day()}" required></label></div>
      <span class="fine">‘내일’과 ‘다음 주’는 게시일을 기준으로 계산해요.</span>
      ${button('briefRun','요약하기','','wide primary')}</div>
      <div id="briefResult" aria-live="polite" tabindex="-1"></div>`);
    for(const id of ['briefText','briefCourse','briefPosted'])$(id).oninput=()=>{
      $('briefResult').replaceChildren();$('error').textContent='';
      delete $('briefText').dataset.demo;
    };
  }
  function run(demo){
    if(demo){
      $('briefCourse').value='자료구조';
      $('briefPosted').value=Plan.day();
      $('briefText').value='내일 오전 10시 수업은 휴강합니다.\n보강은 온라인 영상으로 대체합니다.\n기존 과제 제출 기한은 다음 주 금요일 오후 11시 59분까지로 연장합니다.';
      $('briefText').dataset.demo='1';
    }
    const text=$('briefText').value.trim();
    if(!text){$('briefText').focus();throw Error('요약할 공지를 붙여 넣어 주세요.')}
    if(!$('briefPosted').reportValidity())return;
    $('error').textContent='';
    const result=$('briefResult');
    result.innerHTML=inline({course:$('briefCourse').value.trim(),posted:Plan.fromInput($('briefPosted').value+'T00:00'),sample:!!$('briefText').dataset.demo},text);
    $('briefInput').hidden=true;
    modal.scrollTop=0;
    result.focus({preventScroll:true});
  }
  function inline(x,text){
    source=x;
    items=analyze({title:x.title,text,posted:x.posted});
    const back=x.ku?'':button('briefBack','원문 보기·수정','','wide');
    if(!items.length)return '<p class="briefEmpty">수업 일정이나 변경 사항을 찾지 못했어요. 원문도 확인해 주세요.</p>'+back;
    const note=x.sample?'예시 공지예요. 저장한 예시는 내 일정에서 지울 수 있어요.':'원문과 대조해 주세요. 저장해도 기존 일정은 바뀌지 않아요.';
    return `<section class="brief"><div class="boxhead"><b>${x.ku?'공지 요약':esc(x.course||'내 수업')} · ${items.length}건</b>${x.ku?button('briefOriginal','본문 보기 ↓'):button('briefBack','원문 보기·수정','assignment')}</div>
      <p class="fine">${note}${items.length===12?' 최대 12건까지 표시해요.':''}</p>
      ${items.map((it,i)=>`<article class="insight" id="brief-${i}">
        <div class="boxhead"><strong>${esc(it.label)}</strong>${button('briefEdit','일정 추가','','briefAdd',`data-i="${i}" aria-expanded="false"`)}</div>
        <div class="briefDate">${esc([it.detail,it.day?.replaceAll('-','.'),it.time].filter(Boolean).join(' · '))}</div>
        ${it.note?`<span class="briefNote">${esc(it.note)}</span>`:''}
        <blockquote>${esc(it.evidence.slice(0,200))}${it.evidence.length>200?'…':''}</blockquote>
        <div class="briefReview"></div>
      </article>`).join('')}
      <div id="briefSaved" hidden>${button('briefTasks','내 일정 보기 →','','wide')}</div></section>`;
  }
  function review(i){
    const it=items[i],box=$('brief-'+i),area=box.querySelector('.briefReview'),toggle=box.querySelector('.briefAdd');
    const expanded=!!area.querySelector('input');
    toggle.setAttribute('aria-expanded',String(!expanded));
    toggle.textContent=expanded?'일정 추가':'접기';
    if(expanded){area.replaceChildren();return}
    const title=[it.label,it.detail||source.title].filter(Boolean).join(' · ').slice(0,180);
    area.innerHTML=`<label>일정 제목<input data-name maxlength="180" required value="${esc(title)}"></label>
      <label>과목명<input data-course maxlength="80" placeholder="내 수업" value="${esc(source.course)}"></label>
      <div class="pair"><label>날짜<input type="date" min="2000-01-01" max="2099-12-31" required value="${it.day}"></label>
      <label>시간 (한국)<input type="time" required value="${it.time}"></label></div>
      <span class="fine">${KuAlerts.types[it.kind]} 일정으로 추가해요. 원문의 날짜와 시간을 확인하세요.</span>
      ${button('briefSave','확인하고 저장','','wide primary',`data-i="${i}"`)}<div role="status"></div>`;
    area.scrollIntoView({block:'nearest'});
  }
  function confirm(i){
    const it=items[i],box=$('brief-'+i),area=box.querySelector('.briefReview');
    const [name,course,date,time]=area.querySelectorAll('input');
    name.value=name.value.trim();
    for(const f of [name,date,time])if(!f.reportValidity())return;
    const ts=Plan.fromInput(date.value+'T'+time.value);
    if(!Number.isFinite(ts))throw Error('날짜와 시간을 다시 확인하세요.');
    const x=Plan.row(name.value,course.value,it.kind,ts);
    if(source.sample)x.sample=true;
    x.id=(x.sample?'example-':'')+'brief-'+x.id+'-'+ts;
    const duplicate=get().items.some(y=>y.kind===x.kind&&y.course===x.course&&y.title===x.title&&KuAlerts.dueOf(y)===ts);
    if(!duplicate)save(x);
    box.querySelector('.briefAdd').remove();
    area.innerHTML=`<div class="briefSuccess" role="status">${duplicate?'이미 등록된 일정이에요':'내 일정에 추가했어요'} · ${esc(KuAlerts.formatTime(ts))}</div>`;
    $('briefSaved').hidden=false;
  }
  function action(act,i){
    switch(act){
      case 'brief':open();break;
      case 'briefDemo':run(true);break;
      case 'briefRun':run(false);break;
      case 'briefBack':$('briefResult').replaceChildren();$('briefInput').hidden=false;modal.scrollTop=0;$('briefText').focus();break;
      case 'briefEdit':review(i);break;
      case 'briefSave':confirm(i);break;
      case 'briefTasks':showTasks();break;
      case 'briefOriginal':modal.querySelector('.kuText').scrollIntoView({block:'start'});break;
      default:return false;
    }
    return true;
  }
  return {inline,action};
}
root.Brief={analyze,install};
})(globalThis);
