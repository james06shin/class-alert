(function(root){
  const KST=9*3600000;
  const day=(t=Date.now())=>new Date(t+KST).toISOString().slice(0,10);
  const minute=t=>new Date(t+KST).toISOString().slice(0,16);
  const fromInput=str=>Date.parse(str+':00+09:00');
  function digest(s){
    let a=1597334677,b=2971215073;
    for(const c of s){a=Math.imul(a^c.codePointAt(0),16777619);b=Math.imul(b^c.codePointAt(0),2654435761)}
    return (a>>>0).toString(36)+'-'+(b>>>0).toString(36);
  }
  function classify(s){
    if(/강의자료|자료실|게시판|수업자료/.test(s))return 'board';
    if(/공지|휴강|보강|notice/i.test(s))return 'notice';
    if(/퀴즈|시험|quiz|exam/i.test(s))return 'quiz';
    if(/동영상|강의\s*영상|주차학습|시청|video|출석\s*마감/i.test(s))return 'video';
    return 'assignment';
  }
  const post=k=>k==='notice'||k==='board';
  function row(title,course,kind,ts,more={}){
    course=course.trim().slice(0,80)||'내 수업';
    title=title.trim().slice(0,180);
    const id=digest((kind+'|'+course+'|'+title).toLowerCase().replace(/\s/g,''));
    return {id,course,courseId:digest(course),kind,title,done:post(kind)?null:false,
      ...(kind==='board'?{board:'강의자료실',boardId:'자료실'}:{}),
      ...(post(kind)?{posted:ts}:kind==='video'?{attendanceDue:ts,required:true}:{due:ts}),...more};
  }
  const pattern=/(?<![\d\-/.])(?:(\d{4}|\d{2})\s*(?:년|[.\/-])\s*)?(\d{1,2})\s*(?:월|[.\/-])\s*(\d{1,2})(?!\d)\s*(?:일|\.)?(?:\s*\([월화수목금토일](?:요일)?\))?|오늘|내일|모레/g;
  function findDate(s,now){
    const m=[...s.matchAll(pattern)];
    if(!m.length)return null;
    const date=m.find(d=>/(?:출석\s*)?마감(?:일|일시)?[\s:：]*$/.test(s.slice(0,d.index))&&!/지각\s*마감(?:일)?[\s:：]*$/.test(s.slice(0,d.index)))||m[0];
    let ds,guess='';
    if(date[2]){
      const yr=date[1]?date[1].padStart(4,'20'):day(now).slice(0,4);
      ds=[yr,date[2].padStart(2,'0'),date[3].padStart(2,'0')].join('-');
      if(!Number.isFinite(Date.parse(ds))||new Date(ds).toISOString().slice(0,10)!==ds)return null;
      if(!date[1])guess='연도 확인';
    }else ds=day(now+['오늘','내일','모레'].indexOf(date[0])*86400000);
    const start=date.index+date[0].length;
    const clock=s.slice(start).match(/^\s*(?:T|\(?(?:월|화|수|목|금|토|일)요일\)?)?\s*(오전|오후|AM|PM)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})분|\s*(반))?)(?:\s*(AM|PM))?/i);
    let h=23,min=59;
    if(clock){
      h=+clock[2];min=clock[5]?30:Number(clock[3]||clock[4]||0);
      const half=clock[1]||clock[6];
      if(h>23||min>59||(half&&h>12))return null;
      if(half)h=h%12+(/오후|pm/i.test(half)?12:0);
    }else guess='시간 없음 · 23:59로 설정';
    if(m.length>1&&!s.includes('마감'))guess='날짜가 여러 개예요';
    return {ts:Date.parse(ds+'T00:00:00+09:00')+(60*h+min)*60000,guess,rest:(s.slice(0,date.index)+' '+s.slice(start+(clock?.[0].length||0))).trim()};
  }
  function parseText(raw,course='',override='auto',now=Date.now()){
    const result=[];let skipped=0;
    const lines=raw.replace(/\u00a0/g,' ').replace(/(시작[^\r\n]+)\r?\n\s*(?:-\s*)?(마감(?:일)?\s*[:：]?\s*\d)/g,'$1 - $2').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    let previous='';
    for(let i=0;i<lines.length;i++){
      const s=lines[i];
      if(/^(?:시청 완료|제출 완료|미?완료|미시청|미출석|출석|출결 대상 아님|마감됨|미제출|닫힘|열림|[0-9]+점|과제|시작|마감|마감일|등록일시|게시판|강의자료실|주차학습|공지사항)$/.test(s))continue;
      const cells=s.split(/\t+/).map(x=>x.trim());
      const table=cells.length>=4&&/^(?:공지|[0-9]+)$/.test(cells[0]);
      const d=findDate(s,now);
      const kind=override!=='auto'?override:table?'board':classify(s+' '+(d&&/^(?:시작|마감|기한)/.test(s)?previous:''));
      if(!d&&!table&&!post(kind)){
        if(!/^([\d:]+|D[-+]\d+|\d+주차\s*\d+차시.*)$/.test(s))previous=s;
        if(!findDate(lines.slice(i+1,i+4).join(' '),now))skipped++;
        continue;
      }
      let label=table?cells[1]:(d?d.rest:s).replace(/^[-•*·\s]+/,'').replace(/(?:제출\s*기한|마감(?:일)?|등록일|까지|오전|오후|시작|완료|제출 완료|시청 완료|접수기간|제출일|기한)\s*[:：-]*$/g,'').replace(/^[\-·\s:|,]+|[\-·\s:|,]+$/g,'').trim();
      const week=/시작.+마감/.test(s);
      if(week)label=s.split('시작')[0].trim();
      if(!label||/^(?:마감|제출|까지|출석|기한|완료)$/.test(label))label=previous;
      const group=label.match(/^\[([^\]]{1,50})\]\s*(.+)/);
      const autoGroup=group&&!/^(공지|과제|퀴즈|영상|주차학습|강의자료실|게시판)$/.test(group[1]);
      if(autoGroup)label=group[2];
      if(!label){skipped++;continue}
      const tail=[];
      for(const extra of lines.slice(i+1,i+5)){
        if(!/^(?:\d+주차\s*\d+차시.*|(?:\d{1,2}:)?\d\d:\d\d|출결 대상 아님|출석|미출석|시청 완료|제출 완료|미시청|미?완료|미제출|응시 완료)$/.test(extra))break;
        tail.push(extra);
      }
      const following=tail.join(' ');
      const dur=week?s.match(/\d{1,2}:\d{2}\s*((?:\d{1,2}:)?\d{2}:\d{2})$/)?.[1]||tail.find(v=>/^\d+:\d+/.test(v)):null;
      const video=week&&override==='auto'&&(dur||/차시|출결 대상/.test(following));
      const item=row(label,autoGroup?group[1]:course,video?'video':kind,d?.ts??now,{guess:d?.guess??'등록일 없음 · 현재 시각'});
      if(item.kind==='video'){
        if(dur)item.duration=dur;
        item.required=!/출결\s*대상\s*아님/.test(s+' '+following);
        item.done=/(?:^|\s)(?:시청\s*)?완료(?:\s|$)/.test(s+' '+following);
      }else if(!post(kind))item.done=/제출\s*완료|응시\s*완료/.test(s+' '+following);
      result.push(item);previous='';
    }
    return {rows:result,skipped};
  }
  function parseICS(raw,course='',override='auto'){
    const a=new root.ICAL.Component(root.ICAL.parse(raw));
    if(a.name!=='vcalendar')throw Error('캘린더가 아니에요.');
    const rows=[];let skipped=0;
    for(const e of [...a.getAllSubcomponents('vevent'),...a.getAllSubcomponents('vtodo')]){
      const val=k=>e.getFirstPropertyValue(k);
      const title=String(val('summary')||'').trim();
      const when=val('due')||val('dtstart');
      if(!title||!when||val('status')==='CANCELLED'){skipped++;continue}
      let guess='';
      let ts;
      const zone=when.zone?.tzid;
      if(when.isDate||zone==='floating'||zone==='Asia/Seoul'){
        ts=Date.UTC(when.year,when.month-1,when.day,when.isDate?23:when.hour,when.isDate?59:when.minute)-KST;
        if(when.isDate)guess='종일 일정 · 23:59로 설정';
      }else ts=when.toJSDate().getTime();
      if(val('rrule'))guess='반복 일정 · 첫 회만 추가';
      const group=title.match(/^(.+?)\s*\[([^\]]+)\]$/);
      const prefix=title.match(/^\[([^\]]+)\]\s*(.+)$/);
      const klass=course||group?.[2]||prefix?.[1]||'내 캘린더';
      const name=group?.[1]||prefix?.[2]||title;
      const x=row(name,klass,override==='auto'?classify(name):override,ts,{guess,calendar:true});
      if(val('uid'))x.id=digest(String(val('uid'))+'|'+(val('recurrence-id')||''));
      rows.push(x);
    }
    return {rows,skipped};
  }
  function exportICS(items,now=Date.now()){
    const I=root.ICAL, cal=new I.Component('vcalendar');
    cal.addPropertyWithValue('prodid','-//ClassAlerts//Campus Planner//KO');
    cal.addPropertyWithValue('version','2.0');
    for(const x of items){
      const due=x.kind==='video'?x.attendanceDue:x.due;
      if(post(x.kind)||x.required===false||x.done||!(due>now))continue;
      const ev=new I.Component('vevent'), name='['+x.course+'] '+x.title;
      ev.addPropertyWithValue('uid',digest(x.courseId+'|'+x.id+'|'+x.kind)+'@class-alert.local');
      ev.addPropertyWithValue('summary',name);
      ev.addPropertyWithValue('dtstamp',I.Time.fromJSDate(new Date(now),true));
      ev.addPropertyWithValue('dtstart',I.Time.fromJSDate(new Date(due),true));
      ev.addPropertyWithValue('duration',I.Duration.fromString('PT1M'));
      for(const hours of [24,3])if(due-now>hours*3600000){
        const alarm=new I.Component('valarm');
        alarm.addPropertyWithValue('action','DISPLAY');
        alarm.addPropertyWithValue('description',name+(x.kind==='event'?' · 일정 ':' · 마감 ')+hours+'시간 전');
        alarm.addPropertyWithValue('trigger',I.Duration.fromString('-PT'+hours+'H'));
        ev.addSubcomponent(alarm);
      }
      cal.addSubcomponent(ev);
    }
    return cal.toString()+'\r\n';
  }
  root.Plan={day,minute,fromInput,post,row,parseICS,parseText,findDate,exportICS};
})(globalThis);

