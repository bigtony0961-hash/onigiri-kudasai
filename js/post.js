// 3단계 후처리: 따뜻한 색 → 밝은 곳의 은은한 빛 번짐 → 수채화와 종이 질감
// 분위기: 채도, 밝기, 대비, [곱하는 색], [그림자에 더하는 색]
const moods={none:[1,1,1,[1,1,1],[0,0,0]],summer:[1.35,1.08,1.04,[1,1.02,1.03],[4,10,14]],sunset:[1.08,.97,1.02,[1.08,.97,.84],[18,4,16]],rain:[.8,.66,1.08,[.78,.95,1.12],[4,14,26]],forest:[1.2,.96,1.03,[.92,1.08,.9],[2,14,8]]};
// '따뜻한 동화' 색 변환: [1,r,g,b,rr,gg,bb,rg,rb,gb] 의 계수
const tone=[[0.0337,0.8861,-0.0662,0.1573,0.0237,0.0496,0.2081,-0.0416,-0.1851,0.0368],[0.0376,0.0337,1.0118,0.0219,-0.0055,-0.0453,0.1034,-0.0592,-0.0657,0.0226],[0.0295,0.056,0.1294,0.8945,-0.003,0.041,-0.058,0.0331,-0.0729,-0.0519]];

// 맑은 애니메이션 배경 같은 색: 그늘은 밝고 푸르게, 풀은 싱그러운 초록, 하늘은 청록, 밝은 곳은 크림색
function fresh(c,l){
  const t=l/255,lift=26*(1-t)*(1-t)*Math.min(1,t*6),hi=Math.max(c[0],c[1],c[2]),lo=Math.min(c[0],c[1],c[2]),s=hi?(hi-lo)/hi:0;
  const vivid=1.16+.3*(1-s)*Math.min(1,s*5),green=Math.max(0,Math.min(1,(c[1]-Math.max(c[0]*.94,c[2]*1.05))/28)),blue=Math.max(0,Math.min(1,(c[2]-c[0]-14)/50));
  const m=[l+(c[0]-l)*vivid,l+(c[1]-l)*vivid,l+(c[2]-l)*vivid];
  c[0]=m[0]*(1.03-.06*green-.1*blue)+lift*.75;c[1]=m[1]*(1.02+.09*green+.05*blue)+lift;c[2]=m[2]*(.97-.1*green+.03*blue)+lift*.95;
}

function tint(p,mood){
  const tale=mood==='tale',[sat,br,con,mul,add]=moods[tale?'none':mood];
  for(let i=0;i<p.length;i+=4){
    if(tale){
      const r=p[i]/255,g=p[i+1]/255,b=p[i+2]/255,f=[1,r,g,b,r*r,g*g,b*b,r*g,r*b,g*b],c=[0,0,0];
      for(let k=0;k<3;k++){let v=0;for(let j=0;j<10;j++)v+=tone[k][j]*f[j];c[k]=Math.max(0,Math.min(1,v))*255}
      const l=.3*c[0]+.59*c[1]+.11*c[2];fresh(c,l);for(let k=0;k<3;k++)p[i+k]=c[k];
    }else{
      const l=.3*p[i]+.59*p[i+1]+.11*p[i+2],sh=1-l/255;
      const v=[0,1,2].map(k=>((l+(p[i+k]-l)*sat)*br*mul[k]+add[k]*sh-128)*con+128);for(let k=0;k<3;k++)p[i+k]=v[k];
    }
  }
}

// 밝은 부분만 작게 줄였다가 다시 키우면 부드럽게 번진 빛이 된다
function glow(c,x,amount){
  const w=Math.max(8,c.width>>4),h=Math.max(8,c.height>>4),s=document.createElement('canvas');s.width=w;s.height=h;
  const y=s.getContext('2d',{willReadFrequently:true});y.imageSmoothingQuality='high';y.drawImage(c,0,0,w,h);
  const d=y.getImageData(0,0,w,h),p=d.data;
  for(let i=0;i<p.length;i+=4){const l=.3*p[i]+.59*p[i+1]+.11*p[i+2],m=Math.max(0,Math.min(1,(l-165)/75));p[i]*=m;p[i+1]*=m*.94;p[i+2]*=m*.8}
  y.putImageData(d,0,0);x.save();x.globalCompositeOperation='screen';x.globalAlpha=amount;x.imageSmoothingQuality='high';x.drawImage(s,0,0,c.width,c.height);x.restore();
}

// 물감이 고인 듯한 넓은 얼룩과 종이의 고운 결. 매번 같은 무늬가 나온다
function paper(c,x){
  let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
  const layer=(w,h,lo,op,alpha)=>{
    const s=document.createElement('canvas');s.width=w;s.height=h;const y=s.getContext('2d'),d=y.createImageData(w,h);
    for(let i=0;i<d.data.length;i+=4){const v=lo+rnd()*(255-lo);d.data[i]=v;d.data[i+1]=v;d.data[i+2]=v-3;d.data[i+3]=255}
    y.putImageData(d,0,0);x.save();x.globalCompositeOperation=op;x.globalAlpha=alpha;x.imageSmoothingQuality='high';x.drawImage(s,0,0,c.width,c.height);x.restore();
  };
  layer(c.width>>6||1,c.height>>6||1,120,'soft-light',.13);
  layer(c.width>>1,c.height>>1,190,'multiply',.06);
}

function finish(img,mood){
  const o=new ImageData(new Uint8ClampedArray(img.data),img.width,img.height),c=document.createElement('canvas'),x=c.getContext('2d');
  c.width=o.width;c.height=o.height;tint(o.data,mood);x.putImageData(o,0,0);
  glow(c,x,mood==='rain'?.6:.3);paper(c,x);
  return c;
}
