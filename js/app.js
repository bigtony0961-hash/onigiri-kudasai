// 화면: 촬영, 갤러리, 비교, 강도, 저장
{
const $=i=>document.getElementById(i),art=$('art'),photo=$('photo'),split=$('split');
const sets={
  face:[['big','눈 크게'],['char','눈 아주 크게'],['plain','원래 비율']],
  body:[['slim','날씬하게'],['same','그대로']],
  mood:[['tale','따뜻한 동화'],['none','그대로'],['summer','맑은 여름'],['sunset','노을'],['rain','비 오는 밤'],['forest','숲속']],
  size:[['640','빠르게'],['1024','선명하게'],['1280','아주 선명하게']]
};
const pick={face:'big',body:'slim',mood:'tale',size:'1024'};
let worker,src=null,raw=null,count=0,engine='model',urls=[],tick,run=0;

// a: 그림이 보이는 비율. 왼쪽은 원본, 오른쪽은 그림
const show=a=>{const x=100-a;split.value=x;art.style.clipPath=`inset(0 0 0 ${x}%)`;$('edge').style.left=x+'%';$('edge').hidden=x<1||x>99;$('tagL').hidden=x<15;$('tagR').hidden=x>85};
split.oninput=()=>show(100-split.value);show(50);

for(const k in sets){
  $(k).innerHTML=sets[k].map(([v,t])=>`<button id="${k}-${v}" data-v="${v}" aria-pressed="${pick[k]===v}">${t}</button>`).join('');
  $(k).onclick=e=>{const b=e.target.closest('button');if(!b||pick[k]===b.dataset.v)return;
    pick[k]=b.dataset.v;for(const o of $(k).children)o.setAttribute('aria-pressed',o===b);
    if(k==='mood'&&raw)grade();else if(src&&!((k==='face'||k==='body')&&raw&&!count))convert();else if(!src)sample()};
}
const toUrl=(c,q)=>new Promise(r=>c.toBlob(b=>{const u=URL.createObjectURL(b);urls.push(u);r(u)},'image/jpeg',q));
function idle(){clearInterval(tick);$('busy').hidden=true}
function fail(t){idle();$('msg').textContent=t}

async function open(file){
  if(!file)return;
  const u=URL.createObjectURL(file),im=new Image();im.src=u;
  try{await im.decode()}catch{URL.revokeObjectURL(u);return fail('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.')}
  src=im;convert();
}
async function sample(){const im=new Image();im.src='assets/cafe.jpg';await im.decode();src=im;convert()}
for(const i of ['cam','album'])$(i).onchange=e=>{open(e.target.files[0]);e.target.value=''};

function make(){
  worker=new Worker('js/worker.js');
  worker.onerror=()=>{worker=null;fail('변환을 시작하지 못했어요. 새로고침한 뒤 다시 해 주세요.')};
  worker.onmessage=({data:d})=>{
    const bar=$('bar').firstChild;
    if(d.type==='ready')return console.info('ready',d.error||d.threads);
    if(d.type==='load'){if(!$('busy').hidden){$('step').textContent='그림 도구 받는 중';$('sec').textContent=(d.got/1e6).toFixed(1)+' / 7.0MB';bar.style.width=Math.min(100,d.got/69716)+'%'}return}
    if(d.type==='error'){console.error(d.message);if(d.id===run)fail('변환하지 못했어요. ‘빠르게’로 바꿔 다시 해 주세요.');return}
    if(d.id!==run)return;
    if(d.type==='draw'){const t=Date.now();$('step').textContent='그리는 중';bar.style.width='0';clearInterval(tick);tick=setInterval(()=>{const e=(Date.now()-t)/1000;$('sec').textContent=Math.round(e)+'초';bar.style.width=95*(1-Math.exp(-e/6))+'%'},250)}
    if(d.type==='faces'&&d.n)$('step').textContent='얼굴 '+d.n+'명을 찾아 그리는 중';
    if(d.type==='done'){console.info('ms',d.ms,'faces',d.n,d.engine);count=d.n;engine=d.engine;if(d.reason)console.warn('fallback:',d.reason);raw=new ImageData(d.out,size.w,size.h);idle();grade()}
  };
}
let size;
async function convert(){
  const id=++run,L=Math.max(src.naturalWidth,src.naturalHeight),k=Math.min(1,1600/L),W=Math.round(src.naturalWidth*k),H=Math.round(src.naturalHeight*k),q=Math.min(1.25,pick.size/Math.max(W,H));
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(src,0,0,W,H);
  const old=urls;urls=[];photo.src=await toUrl(c,.92);if(id!==run)return;
  const r=v=>Math.max(256,Math.round(v*q/32)*32);size={w:r(W),h:r(H)};
  raw=null;show(0);old.forEach(URL.revokeObjectURL);$('out').hidden=true;$('msg').textContent='';
  $('busy').hidden=false;$('step').textContent='준비하는 중';$('sec').textContent='';$('bar').firstChild.style.width='0';clearInterval(tick);
  if(!worker)make();
  const px=x.getImageData(0,0,W,H).data;worker.postMessage({id,px,W,H,...size,look:pick.face,body:pick.body},[px.buffer]);
}

async function grade(){
  const from=raw,u=await toUrl(finish(raw,pick.mood),.95);if(raw!==from)return;
  art.src=u;show(100);$('out').hidden=false;$('hold').textContent='';
  $('msg').textContent=engine==='model'?'완성됐어요. 막대를 움직여 원본과 비교해 보세요.':'AI 모델을 쓸 수 없어 기본 필터로 그렸어요.';
}

// 변환 강도: 화면에서는 투명도로 섞고, 저장할 때 같은 비율로 합친다
$('power').oninput=()=>{const v=$('power').value;art.style.opacity=v/100;$('powerv').textContent=v+'%'};
async function merged(){
  await art.decode();const c=document.createElement('canvas');c.width=art.naturalWidth;c.height=art.naturalHeight;
  const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(photo,0,0,c.width,c.height);x.globalAlpha=$('power').value/100;x.drawImage(art,0,0);
  return new Promise(r=>c.toBlob(r,'image/jpeg',.95));
}

// 저장과 공유
const fileName=()=>{const d=new Date(),z=n=>String(n).padStart(2,'0');return `그림카메라_${d.getFullYear()}${z(d.getMonth()+1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.jpg`};
$('save').onclick=async()=>{const a=document.createElement('a'),u=URL.createObjectURL(await merged());setTimeout(()=>URL.revokeObjectURL(u),60000);a.href=u;a.download=fileName();document.body.append(a);a.click();a.remove();$('hold').textContent='저장했어요. 갤러리나 다운로드 폴더에서 확인하세요.'};
$('share').hidden=!navigator.canShare?.({files:[new File([''],'a.jpg',{type:'image/jpeg'})]});
$('share').onclick=async()=>{try{await navigator.share({files:[new File([await merged()],fileName(),{type:'image/jpeg'})]})}catch(e){if(e.name!=='AbortError')$('hold').textContent='공유하지 못했어요. 저장한 뒤 갤러리에서 공유해 주세요.'}};

// 앱을 기기에 저장하고, AI를 미리 준비해 둔다
(async()=>{
  try{
    await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;
    $('off').textContent='이제 인터넷 없이도 쓸 수 있어요.';
    if(!self.crossOriginIsolated&&!sessionStorage.getItem('iso10')&&!src){sessionStorage.setItem('iso10','1');return location.reload()}
  }catch(e){console.warn(String(e));$('off').textContent=navigator.onLine?'이 브라우저에서는 오프라인 저장이 안 돼요. 크롬에서 열어 주세요.':'지금은 오프라인이에요.'}
  if(!worker){make();worker.postMessage({warm:1})}
})();
}
