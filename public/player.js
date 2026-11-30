(function(){
var ESC={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return ESC[c];});}
function fmt(s){return esc(s).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/\n/g,'<br>');}
function lum(hex){var m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return 1;var n=parseInt(m[1],16);var ch=[n>>16&255,n>>8&255,n&255].map(function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});return 0.2126*ch[0]+0.7152*ch[1]+0.0722*ch[2];}
function h(tag,cls,html){var e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;}
function safeUrl(u){try{var x=new URL(u);return /^https?:$/.test(x.protocol)?x.href:null;}catch(e){return null;}}

/* ---- lesson variables ----
   defs: [{id,name,type:'text'|'number'|'boolean',initial}]
   rules: {match:'all'|'any',rules:[{v,op,value}]}   actions: [{v,op,value}] */
var VAR_RE=/\$\{\s*([A-Za-z0-9_]+)\s*\}/g;
function Vars(defs,saved,mode){ // mode: falsy = live, 'edit' = show all + badges, 'static' = show all
  var editing=!!mode;
  defs=Array.isArray(defs)?defs.filter(function(d){return d&&d.id;}):[];
  var byId={},byName={},vals={},items=[];
  defs.forEach(function(d){byId[d.id]=d;if(d.name&&!byName[String(d.name).toLowerCase()])byName[String(d.name).toLowerCase()]=d;});
  function coerce(d,v){
    if(d.type==='number'){v=Number(v);return isFinite(v)?v:0;}
    if(d.type==='boolean')return v===true||v==='true'||v===1||v==='1';
    return v==null?'':String(v).slice(0,500);
  }
  function reset(){vals={};defs.forEach(function(d){vals[d.id]=coerce(d,d.initial);});}
  reset();
  if(saved&&typeof saved==='object')Object.keys(saved).forEach(function(k){if(byId[k])vals[k]=coerce(byId[k],saved[k]);});
  function show(v){return typeof v==='number'?String(Math.round(v*1e6)/1e6):String(v);}
  function interp(s){
    s=s==null?'':String(s);
    if(s.indexOf('${')<0)return s;
    return s.replace(VAR_RE,function(m,n){var d=byName[n.toLowerCase()];return d?show(vals[d.id]):m;});
  }
  function rule(r){
    var d=byId[r.v],a=vals[r.v],b=r.vs?vals[r.vs]:r.value; // compare to another variable, or a typed value
    if(d.type==='number'){b=Number(b);if(!isFinite(b))b=0;
      switch(r.op){case 'ne':return a!==b;case 'lt':return a<b;case 'le':return a<=b;case 'gt':return a>b;case 'ge':return a>=b;default:return a===b;}}
    if(d.type==='boolean')return r.op==='false'?!a:!!a;
    a=String(a).toLowerCase();b=String(b==null?'':b).toLowerCase();
    switch(r.op){case 'not':return a!==b;case 'has':return a.indexOf(b)>=0;case 'empty':return !a.trim();case 'filled':return !!a.trim();default:return a===b;}
  }
  function test(sh){
    if(editing||!sh||!Array.isArray(sh.rules))return true;
    var rs=sh.rules.filter(function(r){return r&&byId[r.v]&&(!r.vs||byId[r.vs]);});
    if(!rs.length)return true;
    return sh.match==='any'?rs.some(rule):rs.every(rule);
  }
  function apply(acts){
    (Array.isArray(acts)?acts:[]).forEach(function(a){
      var d=a&&byId[a.v];if(!d)return;
      if(d.type==='number'){var n=Number(a.value);if(!isFinite(n))n=0;
        vals[d.id]=a.op==='add'?vals[d.id]+n:a.op==='sub'?vals[d.id]-n:n;}
      else if(d.type==='boolean')vals[d.id]=a.op==='toggle'?!vals[d.id]:a.op==='true';
      else vals[d.id]=interp(a.value).slice(0,500);
    });
  }
  // reverse what apply() did: add<->subtract, toggle again (set/true/false can't be undone)
  function undo(acts){
    apply((Array.isArray(acts)?acts:[]).map(function(a){
      if(!a)return null;
      if(a.op==='add')return {v:a.v,op:'sub',value:a.value};
      if(a.op==='sub')return {v:a.v,op:'add',value:a.value};
      if(a.op==='toggle')return a;
      return null;
    }).filter(Boolean));
  }
  // set an element's content from a template, and keep it updated if it uses variables
  function fill(el,src,f,prefix){
    src=src==null?'':String(src);
    var paint=function(){el.innerHTML=(prefix||'')+f(interp(src));};
    paint();
    if(src.indexOf('${')>=0)items.push({fn:paint});
    return el;
  }
  function cond(el,sh,also){
    if(!sh||!Array.isArray(sh.rules)||!sh.rules.length)return;
    if(editing){if(mode==='edit')el.classList.add('tp-cond');return;}
    var it={el:el,show:sh,also:also||[]};items.push(it);paintCond(it);
  }
  function paintCond(it){var on=test(it.show);it.el.hidden=!on;it.also.forEach(function(x){x.hidden=!on;});}
  function refresh(){items.forEach(function(it){if(it.fn)it.fn();else paintCond(it);});}
  function values(){var o={};Object.keys(vals).forEach(function(k){o[k]=vals[k];});return o;}
  return {interp:interp,test:test,apply:apply,undo:undo,fill:fill,cond:cond,refresh:refresh,reset:reset,values:values};
}

function block(b,media,opt){
  opt=opt||{};
  var vx=opt.vx;
  switch(b.type){
    case 'heading': return vx.fill(h('h2','tp-h'),b.text,fmt);
    case 'text': return vx.fill(h('div','tp-t'),b.text,fmt);
    case 'image': {
      var f=h('figure','tp-img');
      if(b.asset){var i=document.createElement('img');i.src=media(b.asset);i.alt=vx.interp(b.caption||'');i.draggable=false;f.appendChild(i);}
      else f.appendChild(h('div','tp-ph','Image'));
      if(b.caption)f.appendChild(vx.fill(h('figcaption',''),b.caption,esc));
      return f;
    }
    case 'video': {
      var g=h('figure','tp-vid');
      if(b.asset){var v=document.createElement('video');v.src=media(b.asset);v.controls=true;v.playsInline=true;v.setAttribute('playsinline','');v.preload='metadata';g.appendChild(v);}
      else g.appendChild(h('div','tp-ph','Video'));
      if(b.caption)g.appendChild(vx.fill(h('figcaption',''),b.caption,esc));
      return g;
    }
    case 'button': {
      var ab=vx.fill(h('button','tp-link tp-action'),b.label||'Continue',esc);ab.type='button';
      ab.addEventListener('click',function(){if(opt.onAction)opt.onAction(b);});
      return ab;
    }
    case 'quiz': {
      var w=h('div','tp-quiz'),opts=b.options||[],fb=h('div','tp-fb'),answered=false,current=-1,btns=[];
      var change=!!b.allowChange;
      if(b.required)w.setAttribute('data-required','1');
      w.appendChild(vx.fill(h('div','tp-q'),b.question,fmt));
      if(b.required)w.appendChild(h('div','tp-req','Answer to continue'));
      var hasAns=typeof b.correct==='number'&&b.correct>=0&&b.correct<opts.length;
      function mark(k,silent){
        var prev=answered?current:-1;
        answered=true;current=k;
        if(!silent&&opt.onChoice)opt.onChoice(b,prev,k); // answer actions (restored answers don't re-run them)
        w.classList.add('answered');w.classList.toggle('changeable',change);
        btns.forEach(function(x){x.classList.remove('right','wrong','picked');});
        var result;
        if(hasAns){
          if(k===b.correct){btns[k].classList.add('right');result='right';}
          else{btns[k].classList.add('wrong');if(!change)btns[b.correct].classList.add('right');result='wrong';}
        }else{btns[k].classList.add('picked');result='poll';}
        try{w.dispatchEvent(new CustomEvent('tp-answered',{bubbles:true}));}catch(_){}
        if(silent)return;
        var retry=change&&result==='wrong';
        var detail={result:result,picked:vx.interp(opts[k]),answer:hasAns&&!retry?vx.interp(opts[b.correct]):null,explain:retry?'':vx.interp(b.explain||''),retry:retry,canChange:change};
        var ev;
        try{ev=new CustomEvent('tp-feedback',{bubbles:true,cancelable:true,detail:detail});}catch(_){ev=null;}
        if(ev&&!b.noSheet)btns[k].dispatchEvent(ev); // noSheet: author turned the pop-up off
        if(!ev||!ev.defaultPrevented){
          var ex=vx.interp(b.explain||'');
          if(hasAns)fb.innerHTML=(result==='right'?'<b>Correct!</b> ':'<b>Not quite.</b> ')+(retry?'Have another go.':fmt(ex));
          else fb.innerHTML=fmt(ex||(b.noSheet?'':'Thanks for answering.'));
          fb.classList.toggle('show',!!fb.innerHTML);
        }
        if(opt.onAnswer&&b.id)opt.onAnswer(b.id,k);
      }
      opts.forEach(function(o,k){
        var btn=vx.fill(h('button','tp-opt'),o,esc);btn.type='button';
        btn.addEventListener('click',function(){
          if(answered&&(!change||k===current))return;
          if(answered&&hasAns&&change&&current===b.correct)return; // already right
          mark(k,false);
        });
        btns.push(btn);w.appendChild(btn);
      });
      w.appendChild(fb);
      // quizzes whose answers change variables are un-answered when the learner starts again
      if(Array.isArray(b.optActions)&&b.optActions.some(function(x){return Array.isArray(x)&&x.length;})){
        w.setAttribute('data-scored','1');w.setAttribute('data-bid',b.id||'');
        w._unanswer=function(){answered=false;current=-1;w.classList.remove('answered','changeable');btns.forEach(function(x){x.classList.remove('right','wrong','picked');});fb.classList.remove('show');fb.innerHTML='';};
      }
      if(opt.answers&&b.id&&typeof opt.answers[b.id]==='number'&&opt.answers[b.id]<opts.length)mark(opt.answers[b.id],true);
      return w;
    }
    case 'audio': {
      var A=h('div','tp-aud');
      if(!b.asset){A.appendChild(h('div','tp-ph','Audio not generated yet'));return A;}
      var PLAY='<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>';
      var PAUSE='<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>';
      A.innerHTML='<button type="button" class="tp-aud-btn" aria-label="Play">'+PLAY+'</button><div class="tp-aud-main"><div class="tp-aud-title"></div><div class="tp-aud-bar" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0"><i></i></div><div class="tp-aud-time"><span>0:00</span><span>\u2013:\u2013\u2013</span></div></div>';
      vx.fill(A.querySelector('.tp-aud-title'),b.title||'Listen',esc);
      var au=document.createElement('audio');au.src=media(b.asset);au.preload='metadata';A.appendChild(au);
      if(b.autoplay)A.setAttribute('data-autoplay','1');
      var btn=A.querySelector('.tp-aud-btn'),bar=A.querySelector('.tp-aud-bar'),fill=bar.firstChild,tm=A.querySelectorAll('.tp-aud-time span');
      function mmss(t){if(!isFinite(t))return '\u2013:\u2013\u2013';t=Math.max(0,Math.round(t));return Math.floor(t/60)+':'+('0'+t%60).slice(-2);}
      var maxPct=0,sent=0;
      function upd(){
        var d=au.duration,c=au.currentTime,p=d?c/d:0;
        fill.style.width=(p*100)+'%';bar.setAttribute('aria-valuenow',Math.round(p*100));
        tm[0].textContent=mmss(c);tm[1].textContent=mmss(d);
        var pc=Math.round(p*100);if(pc>maxPct)maxPct=pc;
        var step=maxPct>=98?100:Math.floor(maxPct/25)*25;
        if(step>sent&&opt.onListen&&b.id){sent=step;opt.onListen(b.id,step);}
      }
      au.addEventListener('timeupdate',upd);au.addEventListener('loadedmetadata',upd);
      au.addEventListener('play',function(){btn.innerHTML=PAUSE;btn.setAttribute('aria-label','Pause');A.classList.add('playing');});
      au.addEventListener('pause',function(){btn.innerHTML=PLAY;btn.setAttribute('aria-label','Play');A.classList.remove('playing');});
      au.addEventListener('ended',function(){maxPct=100;upd();});
      btn.addEventListener('click',function(){if(au.paused){var pr=au.play();if(pr&&pr.catch)pr.catch(function(){});}else au.pause();});
      function seek(e){var r=bar.getBoundingClientRect();var x=(e.touches?e.touches[0].clientX:e.clientX);var p=Math.max(0,Math.min(1,(x-r.left)/r.width));if(isFinite(au.duration))au.currentTime=p*au.duration;}
      bar.addEventListener('click',seek);
      bar.addEventListener('keydown',function(e){if(!isFinite(au.duration))return;if(e.key==='ArrowRight'){au.currentTime=Math.min(au.duration,au.currentTime+5);e.stopPropagation();e.preventDefault();}else if(e.key==='ArrowLeft'){au.currentTime=Math.max(0,au.currentTime-5);e.stopPropagation();e.preventDefault();}});
      if(b.transcript&&b.script){
        var tb=h('button','tp-aud-tx','Show transcript');tb.type='button';
        var tx=vx.fill(h('div','tp-aud-script'),b.script,fmt);tx.hidden=true;
        tb.addEventListener('click',function(){tx.hidden=!tx.hidden;tb.textContent=tx.hidden?'Show transcript':'Hide transcript';});
        var wrap=h('div','tp-aud-wrap');wrap.appendChild(A);wrap.appendChild(tb);wrap.appendChild(tx);return wrap;
      }
      return A;
    }
    case 'link': {
      var u=safeUrl(b.url),a=vx.fill(h('a','tp-link'),(b.label||'Open link')+' ↗',esc);
      if(u){a.href=u;a.target='_blank';a.rel='noopener noreferrer';}
      return a;
    }
  }
  return h('div');
}

function renderCard(card,opt){
  opt=opt||{};
  if(!opt.vx){opt=Object.assign({},opt,{vx:Vars(opt.variables,null,opt.editing?'edit':'static')});}
  var vx=opt.vx;
  var media=opt.media||function(){return '';};
  var blocks=card.blocks||[];
  // background image: card.image, or (older lessons) an image block marked 'fill'
  var fill=card.image?{asset:card.image}:null;
  if(!fill)for(var k=0;k<blocks.length;k++){if(blocks[k].type==='image'&&blocks[k].fill&&blocks[k].asset){fill=blocks[k];break;}}
  var bg=card.bg||'#ffffff';
  var overlay=fill?(card.overlay||'auto'):'none';
  var tone=card.text||'auto';
  var dark=tone==='light'?true:tone==='dark'?false:(fill?overlay!=='light':lum(bg)<0.4);
  var c=h('div','tp-card '+(dark?'tp-dark':'tp-light')+(fill?' tp-has-bg':'')+(card.shadow?' tp-shadow':''));
  c.style.background=bg;
  c.style.setProperty('--tp-accent',opt.accent||'#ff5a36');
  if(fill){
    var bgEl=h('div','tp-bg');bgEl.style.backgroundImage='url("'+media(fill.asset)+'")';c.appendChild(bgEl);
    var shade=overlay!=='none'?h('div','tp-shade tp-shade-'+overlay):null;if(shade)c.appendChild(shade);
    vx.cond(bgEl,fill.show,shade?[shade]:[]);
  }
  var sc=h('div','tp-scroll'),inner=h('div','tp-inner');sc.appendChild(inner);c.appendChild(sc);
  blocks.forEach(function(b){if(b===fill)return;var el=block(b,media,opt);vx.cond(el,b.show);inner.appendChild(el);});
  if(!inner.children.length&&opt.editing)inner.appendChild(h('div','tp-empty','Empty card — add blocks from the panel'));
  return c;
}

function play(root,course,opt){
  opt=opt||{};
  var accent=course.accent||'#ff5a36';
  root.innerHTML='';root.classList.add('tp-root');root.style.setProperty('--tp-accent',accent);
  var cards=course.cards||[];
  var frame=h('div','tp-frame'),clip=h('div','tp-clip'),track=h('div','tp-track');
  clip.appendChild(track);frame.appendChild(clip);frame.appendChild(h('div','tp-island'));
  var answers=opt.answers||{};
  var vx=Vars(course.variables,opt.vars,false);
  function varsChanged(){vx.refresh();layout(false);paintNav();if(opt.onVars)opt.onVars(vx.values());}
  // button: run variable changes first, then the (last) jump: 'next', 'end' or a card id
  function onAction(b){
    vx.apply(b.actions);varsChanged();
    var g=null;(Array.isArray(b.actions)?b.actions:[]).forEach(function(a){if(a&&a.go)g=String(a.go);});
    if(!g&&b.next)g='next'; // older lessons
    if(!g)return;
    var n=g==='next'?nextVis(i):g==='end'?N-1:(idx[g]!=null?idx[g]:-1);
    if(n>=0&&n!==i)go(n,'button'); // an explicit jump may land on a hidden card
  }
  // quiz/poll answer actions: undo the previous answer's amounts, then apply the new answer's
  function onChoice(b,prev,k){
    var oa=Array.isArray(b.optActions)?b.optActions:[];
    if(!oa.some(function(x){return Array.isArray(x)&&x.length;}))return;
    if(prev>=0&&prev!==k)vx.undo(oa[prev]);
    vx.apply(oa[k]);varsChanged();
  }
  var els=cards.map(function(c){return renderCard(c,{media:opt.media,accent:accent,vx:vx,onAction:onAction,onChoice:onChoice,answers:answers,onAnswer:function(id,k){answers[id]=k;if(opt.onAnswer)opt.onAnswer(id,k);},onListen:opt.onListen});});
  var end=h('div','tp-card tp-dark tp-end');end.style.background='#16151a';
  end.innerHTML='<div class="tp-scroll"><div class="tp-inner"><div class="tp-done">✓</div><h2 class="tp-h">You’re done</h2><div class="tp-t">'+esc(course.title||'')+'</div><button type="button" class="tp-again">Start again</button></div></div>';
  els.push(end);
  els.forEach(function(e){track.appendChild(e);});
  var prog=h('div','tp-progress');
  cards.forEach(function(_,k){var sg=h('div','tp-seg','<i></i>');sg.title='Card '+(k+1);sg.addEventListener('click',function(){if(sg.classList.contains('reach'))go(k);});prog.appendChild(sg);});
  clip.appendChild(prog);
  if(opt.onExit){var x=h('button','tp-close','×');x.type='button';x.setAttribute('aria-label','Close');x.addEventListener('click',opt.onExit);clip.appendChild(x);}
  var hint=h('div','tp-hint','Swipe to continue');clip.appendChild(hint);
  var sheetWrap=h('div','tp-sheet-wrap','<div class="tp-sheet-bg"></div><div class="tp-sheet" role="dialog" aria-modal="true" aria-labelledby="tp-sheet-title"><div class="tp-sheet-head"><div class="tp-sheet-ic"></div><div class="tp-sheet-title" id="tp-sheet-title"></div></div><div class="tp-sheet-body"></div><div class="tp-sheet-acts"><button type="button" class="tp-sheet-close">Close</button><button type="button" class="tp-sheet-next">Continue \u203a</button></div></div>');
  clip.appendChild(sheetWrap);
  var sheetOpen=false;
  function openSheet(d){
    var sh=sheetWrap.querySelector('.tp-sheet'),ic=sheetWrap.querySelector('.tp-sheet-ic'),t=sheetWrap.querySelector('.tp-sheet-title'),body=sheetWrap.querySelector('.tp-sheet-body');
    sh.className='tp-sheet tp-'+d.result;
    ic.textContent=d.result==='wrong'?'\u2715':'\u2713';
    t.textContent=d.result==='right'?'Correct!':d.result==='wrong'?'Not quite':'Thanks for answering';
    var html='';
    if(d.result==='wrong'&&d.answer!=null)html+='<p class="tp-sheet-ans">The answer is <b>'+esc(d.answer)+'</b>.</p>';
    if(d.retry)html+='<p class="tp-sheet-ans">Have another go \u2014 pick a different answer.</p>';
    if(d.result==='poll')html+='<p class="tp-sheet-ans">You chose <b>'+esc(d.picked)+'</b>.</p>';
    if(d.explain)html+='<p>'+fmt(d.explain)+'</p>';
    if(d.canChange&&d.result==='poll')html+='<p class="tp-sheet-small">You can change your answer at any time.</p>';
    body.innerHTML=html;
    sheetWrap.querySelector('.tp-sheet-close').textContent=d.retry?'Try again':'Close';
    var sn=sheetWrap.querySelector('.tp-sheet-next');
    sn.textContent=nextVis(i)===N-1?'Finish \u203a':'Continue \u203a';
    sn.style.display=lockedAt(i)?'none':''; // this card moves on by its buttons only
    sheetWrap.classList.add('open');sheetOpen=true;
    setTimeout(function(){try{sheetWrap.querySelector('.tp-sheet-next').focus({preventScroll:true});}catch(_){}},50);
  }
  function closeSheet(){if(!sheetOpen)return;sheetWrap.classList.remove('open');sheetOpen=false;}
  track.addEventListener('tp-feedback',function(e){e.preventDefault();openSheet(e.detail);});
  sheetWrap.querySelector('.tp-sheet-bg').addEventListener('click',closeSheet);
  sheetWrap.querySelector('.tp-sheet-close').addEventListener('click',closeSheet);
  sheetWrap.querySelector('.tp-sheet-next').addEventListener('click',function(){closeSheet();go(nextVis(i));});
  var nav=h('div','tp-nav'),prev=h('button','tp-btn','‹'),count=h('div','tp-count'),next=h('button','tp-btn tp-next','›');
  prev.type=next.type='button';prev.setAttribute('aria-label','Previous');next.setAttribute('aria-label','Next');
  nav.appendChild(prev);nav.appendChild(count);nav.appendChild(next);clip.appendChild(nav);
  root.appendChild(frame);
  root.appendChild(h('div','tp-caption','Drag the card or use ← → keys'));
  var i=0,N=els.length;
  var idx=Object.create(null);cards.forEach(function(c,k){if(c&&c.id)idx[c.id]=k;});
  var cid=function(k){return k<cards.length&&cards[k]?cards[k].id:null;};
  // cards this browser has seen (progress-bar segments you can click)
  var seen={};
  if(Array.isArray(opt.seen))opt.seen.forEach(function(id){if(idx[id]!=null)seen[idx[id]]=1;});
  else{var f0=Math.max(0,Math.min(N-1,opt.furthest||0));for(var k0=0;k0<=f0;k0++)seen[k0]=1;}
  // the learner's route, so Back retraces jumps (card indices, oldest first)
  var path=[];
  if(Array.isArray(opt.path))opt.path.forEach(function(id){if(idx[id]!=null)path.push(idx[id]);});
  var toast=h('div','tp-toast');clip.appendChild(toast);var toastT=0;
  function blockedAt(k){return !!els[k].querySelector('.tp-quiz[data-required]:not(.answered):not([hidden])');}
  // card set to 'learners must tap a button to move on'
  function lockedAt(k){return k<cards.length&&!!(cards[k]&&cards[k].lock);}
  // card display conditions: the current card and the end card always count as visible
  function ruleOK(k){return k>=cards.length||vx.test(cards[k]&&cards[k].show);}
  function visible(k){return k===i||ruleOK(k);}
  function nextVis(k){for(var m=k+1;m<N-1;m++)if(visible(m))return m;return N-1;}
  function prevVis(k){for(var m=k-1;m>=0;m--)if(visible(m))return m;return -1;}
  function slot(k){var n=0;for(var m=0;m<k;m++)if(els[m].style.display!=='none')n++;return n;} // position in the strip
  // hide cards whose rules don't match and slide the strip to the current card
  function layout(anim){
    cards.forEach(function(_,k){var on=visible(k);els[k].style.display=on?'':'none';prog.children[k].style.display=on?'':'none';});
    track.style.transition=anim?'transform .38s cubic-bezier(.2,.8,.2,1)':'none';
    track.style.transform='translateX('+(-100*slot(i))+'%)';
    var vis=0,at=0;for(var m=0;m<cards.length;m++)if(visible(m)){vis++;if(m<=i)at++;}
    count.textContent=i<cards.length?at+' / '+vis:'';
    prev.disabled=(prevVis(i)<0&&!path.length)||i===N-1;next.disabled=i===N-1;
  }
  function nudge(why){
    toast.textContent=why==='lock'?'Choose an option to continue':'Answer the question to continue';toast.classList.add('show');
    clearTimeout(toastT);toastT=setTimeout(function(){toast.classList.remove('show');},2200);
    var q=why==='lock'?els[i].querySelector('.tp-inner'):els[i].querySelector('.tp-quiz[data-required]:not(.answered):not([hidden])');
    if(q){q.classList.remove('tp-shake');void q.offsetWidth;q.classList.add('tp-shake');}
  }
  function paintNav(){
    var locked=i<N-1&&(blockedAt(i)||lockedAt(i));
    next.classList.toggle('tp-locked',locked);
    hint.style.visibility=locked?'hidden':'';
    Array.prototype.forEach.call(prog.children,function(s,k){
      s.classList.toggle('on',k<=i);
      s.classList.toggle('reach',!!seen[k]&&k!==i);
    });
  }
  track.addEventListener('tp-answered',paintNav);
  // how: undefined = swipe/next/progress bar, 'button' = a button's jump, 'back' = retracing (path already popped), 'reset', 'init'
  function go(n,how){
    n=Math.max(0,Math.min(N-1,n));
    var anim=how!=='init',fwd=!how||how==='button';
    if(fwd&&n!==i&&path.indexOf(n)<0){
      if(blockedAt(i)){nudge();n=i;} // required question on this card
      else if(!how&&lockedAt(i)){nudge('lock');n=i;} // buttons only
    }
    if(fwd&&n!==i&&i<N-1){var at=path.indexOf(n);if(at>=0)path=path.slice(0,at);else path.push(i);}
    closeSheet();
    if(n>0)hint.classList.add('gone');
    i=n;
    layout(anim);
    els.forEach(function(e,k){
      if(k!==i)e.querySelectorAll('video,audio').forEach(function(v){try{v.pause();}catch(_){}});
      e.setAttribute('aria-hidden',k!==i?'true':'false');
      e.inert=k!==i;
    });
    if(i<cards.length)seen[i]=1;
    paintNav();
    frame.classList.toggle('tp-on-light',els[i].classList.contains('tp-light'));
    var ap=els[i].querySelector('.tp-aud[data-autoplay] audio');
    if(ap&&ap.paused&&anim!==false){try{var pr=ap.play();if(pr&&pr.catch)pr.catch(function(){});}catch(_){}}
    if(opt.onChange)opt.onChange(i,cards.length,i===N-1,{cardId:cid(i),path:path.map(cid).filter(Boolean),seen:Object.keys(seen).map(Number).sort(function(a,b){return a-b;}).map(cid).filter(Boolean)});
  }
  function back(){
    if(i===N-1)return;
    if(path.length)go(path.pop(),'back');
    else if(prevVis(i)>=0)go(prevVis(i),'back');
    else go(i,'back');
  }
  prev.addEventListener('click',back);
  next.addEventListener('click',function(){go(nextVis(i));});
  // back to the first card with starting values and an empty route
  function reset(){
    var cleared=[];
    track.querySelectorAll('.tp-quiz[data-scored]').forEach(function(q){q._unanswer();var id=q.getAttribute('data-bid');if(id){delete answers[id];cleared.push(id);}});
    if(cleared.length&&opt.onUnanswer)opt.onUnanswer(cleared);
    vx.reset();path=[];vx.refresh();go(ruleOK(0)?0:nextVis(0),'reset');if(opt.onVars)opt.onVars(vx.values());}
  end.querySelector('.tp-again').addEventListener('click',reset);

  /* ---- drag / swipe: touch events for fingers, pointer events for mouse & pen ---- */
  var sx=0,sy=0,st=0,dx=0,down=false,drag=false,moved=false;
  function dStart(x,y,target){
    if(target&&target.closest&&target.closest('video,input,textarea,select,.tp-aud-bar'))return;
    down=true;drag=false;moved=false;sx=x;sy=y;st=Date.now();dx=0;
  }
  function dMove(x,y){
    if(!down)return false;
    var mx=x-sx,my=y-sy;
    if(!drag){
      if(Math.abs(mx)>8&&Math.abs(mx)>Math.abs(my)*1.1){drag=true;moved=true;track.style.transition='none';}
      else{if(Math.abs(my)>14)down=false;return false;}
    }
    dx=mx;
    if((dx>0&&prevVis(i)<0&&!path.length)||(dx<0&&(i===N-1||lockedAt(i))))dx*=0.3;
    track.style.transform='translateX(calc('+(-100*slot(i))+'% + '+dx+'px))';
    return true;
  }
  function dEnd(){
    if(!down)return;down=false;if(!drag)return;drag=false;
    var w=clip.clientWidth,v=dx/Math.max(1,Date.now()-st);
    if(dx<-w*0.18||(v<-0.35&&dx<-25))go(nextVis(i));
    else if(dx>w*0.18||(v>0.35&&dx>25))back();
    else go(i);
  }
  track.addEventListener('touchstart',function(e){
    if(e.touches.length!==1){down=false;if(drag){drag=false;go(i);}return;}
    var t=e.touches[0];dStart(t.clientX,t.clientY,e.target);
  },{passive:true});
  track.addEventListener('touchmove',function(e){
    if(!down)return;var t=e.touches[0];
    if(dMove(t.clientX,t.clientY)&&e.cancelable)e.preventDefault();
  },{passive:false});
  track.addEventListener('touchend',dEnd);
  track.addEventListener('touchcancel',dEnd);
  var pid=null;
  track.addEventListener('pointerdown',function(e){
    if(e.pointerType==='touch')return;
    if(e.pointerType==='mouse'&&e.button!==0)return;
    pid=e.pointerId;dStart(e.clientX,e.clientY,e.target);
  });
  track.addEventListener('pointermove',function(e){
    if(e.pointerType==='touch'||e.pointerId!==pid)return;
    var was=drag;
    if(dMove(e.clientX,e.clientY)&&!was){try{track.setPointerCapture(pid);}catch(_){}}
  });
  function pUp(e){if(e.pointerType==='touch'||e.pointerId!==pid)return;pid=null;dEnd();}
  track.addEventListener('pointerup',pUp);track.addEventListener('pointercancel',pUp);
  track.addEventListener('click',function(e){if(moved){e.stopPropagation();e.preventDefault();moved=false;}},true);
  track.addEventListener('dragstart',function(e){e.preventDefault();});

  function key(e){
    var t=e.target;if(t&&t.closest&&t.closest('input,textarea'))return;
    if(e.key==='ArrowRight'||e.key==='PageDown'){go(nextVis(i));}
    else if(e.key==='ArrowLeft'||e.key==='PageUp'){back();}
    else if(e.key==='Escape'&&sheetOpen){closeSheet();}
    else if(e.key==='Escape'&&opt.onExit){opt.onExit();}
  }
  window.addEventListener('keydown',key);
  var s0=Math.min(opt.start||0,N-1);
  go(s0===0&&!ruleOK(0)?nextVis(0):s0,'init');
  return {go:function(n){go(n);},reset:reset,destroy:function(){window.removeEventListener('keydown',key);root.innerHTML='';root.classList.remove('tp-root');}};
}
window.TapPlayer={renderCard:renderCard,play:play,esc:esc};
})();
