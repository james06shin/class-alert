(function(root){
'use strict';
const names = {ku:'고려대',hy:'한양대',kh:'경희대'};
const domains = {ku:'www.korea.ac.kr',hy:'sc.hanyang.ac.kr',kh:'www.khu.ac.kr'};
const boardsBySchool = {ku:['ku-study','ku-grant'],hy:['hy-grant'],kh:['kh-study','kh-grant','kh-general']};
const endpoint = 'https://raw.githubusercontent.com/james06shin/class-alert/refs/heads/feeds/notices.json';
function valid(url,school){
  try {
    const u=new URL(url);
    return u.protocol==='https:'&&domains[school]===u.hostname&&!u.port&&!u.username&&!u.password;
  } catch { return false }
}
const normal=s=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const matches=(p,words)=>words.some(word=>normal(p.title).includes(normal(word)));
// Earlier snapshots and other open tabs may still contain departmental feeds.
function pruneRetired(data){
  const seen=data.campus?.seen;
  for(const key of ['ku-cs','ku-cs-grant','hy-cs'])if(seen)delete seen[key];
  data.events=data.events.filter(({row})=>!(row?.school&&/^(ku|hy)-cs-/.test(row.id)));
  return data;
}
function extract(feed,school){
  const boards=Object.entries(feed.boards).filter(([id,b])=>boardsBySchool[school].includes(id)&&b.school===school&&valid(b.url,school));
  const posts=boards.flatMap(([id,b])=>b.posts.filter(p=>valid(p.url,school)&&typeof p.title==='string'&&/^\d{4}-\d\d-\d\d$/.test(p.date))
    .map(p=>({...p,board:id,label:b.label}))).sort((a,b)=>b.date.localeCompare(a.date));
  return {posts,boards};
}
// The first visit to a board establishes a baseline. An inaccessible board
// doesn't erase it, and later list reordering doesn't count as publication.
function detect(state,boards,posts,words){
  const fresh=[];
  for(const [id,b] of boards){
    const list=posts.filter(p=>p.board===id);
    if(!list.length||!b.checked)continue;
    const prev=state[id];
    if(prev&&b.checked<=prev.checked)continue;
    const known=new Set(prev?.ids||[]);
    if(prev)fresh.push(...list.filter(p=>!known.has(p.id)&&(!words.length||matches(p,words))));
    state[id]={checked:b.checked,ids:[...new Set([...list.map(p=>p.id),...known])].slice(0,250)};
  }
  return fresh;
}
function install({$,esc,icon,get,persist,toast,receive}){
  let feed=null,failed=false,busy=false,board='all',only=false,limit=12;
  const state=()=>get().campus??={school:'ku',words:{},seen:{}};
  const keywords=()=>state().words[state().school]??=[];
  const asTime=s=>s?KuAlerts.formatTime(Date.parse(s)):'확인 대기';
  const btn=(act,label,value='',on=false)=>'<button data-act="'+act+'" data-k="'+esc(value)+'" aria-pressed="'+on+'" class="'+(on?'active':'')+'">'+label+'</button>';
  function scan(){
    if(!feed)return;
    const {school,seen}=state();
    const {posts,boards}=extract(feed,school);
    const fresh=detect(seen,boards,posts,keywords());
    persist();
    if(fresh.length)receive(fresh.map(p=>({...Plan.row(p.title,names[school]+' · '+p.label,'notice',Date.parse(p.date+'T00:00:00+09:00')),
      title:p.title,id:p.id,school,url:p.url,board:p.label})));
  }
  function paint(){
    const {school}=state(),words=keywords();
    $('schools').innerHTML=Object.entries(names).map(([k,name])=>btn('school',name,k,school===k)).join('');
    $('watchSchool').textContent=names[school];
    $('wordList').innerHTML=words.map((word,i)=>'<button data-act="dropWord" data-i="'+i+'" aria-label="'+esc(word)+' 삭제">'+esc(word)+' ×</button>').join('');
    $('campusNotify').innerHTML=icon('chat')+(get().notify?'브라우저 알림 끄기':'브라우저 알림 켜기');
    $('watchHint').textContent=words.length?'첫 방문 이후 새로 수집한 글부터 알려드려요.':'추천 키워드  ·  장학, 수강신청, 인턴';
    $('matches').disabled=!words.length;
    $('matches').textContent='관심 공지만 보기';
    if(!feed){
      if(failed)$('posts').innerHTML='<div class="blank">공지 목록을 불러오지 못했어요. 네트워크를 확인하고 새로고침해 주세요.</div>';
      return;
    }
    const {posts,boards}=extract(feed,school);
    const scope=posts.filter(p=>board==='all'||p.board===board);
    const hits=scope.filter(p=>matches(p,words));
    const list=only?hits:scope;
    const unseen=new Map(get().events.filter(e=>!e.read&&e.row.school===school).map(e=>[e.row.id,e]));
    $('matches').textContent=only?'전체 공지 보기':'관심 공지만 보기'+(words.length?' · '+hits.length:'');
    $('matches').setAttribute('aria-pressed',only);
    $('boards').innerHTML=boards.length===1?'<span class="pill dim">'+esc(boards[0][1].label)+'</span>':[['all',{label:'전체'}],...boards].map(([id,b])=>btn('board',esc(b.label),id,id===board)).join('');
    $('postCount').textContent=list.length+'건';
    const delayed=failed||Date.now()-Date.parse(feed.updated)>3*3600000||boards.some(([,b])=>b.stale);
    $('feedTime').textContent=busy?'확인 중…':(delayed?'일부 자료 갱신 지연 · ':'')+asTime(feed.updated)+' 기준';
    $('sources').innerHTML='<h2>수집 중인 게시판</h2>'+boards.map(([,b])=>
      '<a class="source" href="'+esc(b.url)+'" target="_blank" rel="noopener noreferrer"><span>'+esc(b.label)+icon('up')+'</span><small class="'+(b.stale?'warn':'')+'">'+(b.stale?'이전 자료 · ':'')+asTime(b.checked)+'</small></a>').join('')+
      '<p class="fine">공개 목록 첫 페이지를 약 30분마다 확인해요. 탭을 열어 두거나 다시 방문하면 새 글이 표시돼요. 수집은 늦어질 수 있어요.</p>';
    $('posts').innerHTML=list.slice(0,limit).map(p=>{
      const fresh=unseen.has(p.id),hit=matches(p,words);
      return '<a href="'+esc(p.url)+'" target="_blank" rel="noopener noreferrer" class="postLink" data-post="'+esc(p.id)+'">'+
        '<span class="content"><span class="postMeta">'+esc(p.label)+'<span>·</span><time>'+esc(p.date.replaceAll('-','.'))+'</time>'+
        (fresh?'<b class="pill new">새 글</b>':'')+(hit?'<b class="pill">관심</b>':'')+'</span><strong>'+esc(p.title)+'</strong></span>'+icon('up')+'</a>';
    }).join('')+(list.length>limit?'<button data-act="morePosts" class="older">공지 더 보기 · '+(list.length-limit)+'건 남음</button>':'')||
      '<div class="blank">'+(only?'일치하는 공지가 없어요. 다른 키워드를 추가해 보세요.':'표시할 공지가 없어요.')+'</div>';
  }
  async function sync(manual=false){
    if(busy)return;
    busy=true;
    if(manual)paint();
    failed=false;
    for(const url of [endpoint,'./notices.json']){
      try{
        const signal=typeof AbortSignal.timeout==='function'?AbortSignal.timeout(8500):undefined;
        const res=await fetch(url,{credentials:'omit',cache:'no-cache',referrerPolicy:'no-referrer',signal});
        if(!res.ok)throw Error();
        const body=await res.json();
        if(!body.boards||!Number.isFinite(Date.parse(body.updated))||!Object.keys(names).every(k=>extract(body,k).boards.length===boardsBySchool[k].length))throw Error();
        if(!feed||feed.updated<=body.updated)feed=body;
        break;
      }catch{failed=true}
    }
    busy=false;
    scan();paint();
    if(manual)toast(failed?'실시간 갱신이 지연되고 있어요.':'가장 최근에 수집된 목록을 확인했어요.');
  }
  $('wordForm').addEventListener('submit',e=>{
    e.preventDefault();
    const words=keywords();
    const input=$('word');
    const newWords=input.value.split(/[,，\n]/).map(w=>w.trim()).filter(Boolean);
    if(!newWords.length){input.focus();return}
    if(newWords.some(w=>w.length>30)||newWords.length+words.length>10){toast('키워드는 30자 이내로 최대 10개까지 등록할 수 있어요.');return}
    for(const w of newWords)if(!words.some(v=>normal(v)===normal(w)))words.push(w);
    input.value='';only=true;limit=12;board='all';persist();paint();
  });
  $('posts').addEventListener('click',e=>{
    const link=e.target.closest('[data-post]');if(!link)return;
    for(const ev of get().events)if(ev.row.id===link.dataset.post)ev.read=true;
    persist();$('unread').textContent=get().events.filter(ev=>!ev.read).length||'';
    link.querySelector('.new')?.remove();
  });
  function action(act,k,i){
    switch(act){
      case 'school':
        state().school=k;board='all';only=false;$('word').value='';persist();scan();break;
      case 'board':board=k;break;
      case 'refreshFeed':sync(true);return true;
      case 'matches':only=!only;break;
      case 'morePosts':limit+=15;paint();return true;
      case 'dropWord':keywords().splice(+i,1);if(!keywords().length)only=false;persist();break;
      default:return false;
    }
    limit=12;paint();return true;
  }
  const reset=()=>{board='all';only=false;limit=12};
  return {paint,action,sync,reset};
}
root.Campus={install,valid,extract,detect,matches,pruneRetired};
})(globalThis);
