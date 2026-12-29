// Browser-only renderer for the 840px before/after posts. Dependencies in
// codecs.js: gifenc 1.0.3 and gifuct-js 2.1.2 (see LICENSES.txt).
import {GIFEncoder, parseGIF, decompressFrames} from './codecs.js';

function context(size) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingEnabled=false;
  return ctx;
}

async function font(name,file) {
  if(document.fonts.check('32px '+name) && [...document.fonts].some(f=>f.family===name))return;
  const face=new FontFace(name,'url(/share/'+file+'.woff)');
  document.fonts.add(await face.load());
}

async function animation(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Animation unavailable');
  const gif=parseGIF(await response.arrayBuffer());
  if(gif.lsd.width!==64 || gif.lsd.height!==64)throw Error('Unexpected layer size');
  const frames=decompressFrames(gif,true);
  const ctx=context(64),patch=context(64);
  let duration=0;
  const poses=frames.map(frame=>{
    const {left,top,width,height}=frame.dims;
    const previous=frame.disposalType===3?ctx.getImageData(0,0,64,64):null;
    patch.putImageData(new ImageData(frame.patch,width,height),0,0);
    ctx.drawImage(patch.canvas,0,0,width,height,left,top,width,height);
    const image=ctx.getImageData(0,0,64,64);
    if(previous)ctx.putImageData(previous,0,0);
    else if(frame.disposalType===2)ctx.clearRect(left,top,width,height);
    duration+=frame.delay;
    return {image,end:duration};
  });
  return {duration,draw(ms){
    const pose=poses.find(p=>p.end>ms%duration);
    ctx.putImageData(pose.image,0,0);
    return ctx.canvas;
  }};
}

// Index pixel art exactly. Reserve 0 for unchanged pixels between frames.
// Smooth text edges use the nearest palette entry after the table fills.
function makePalette() {
  const palette=[[0,0,0]],colors=new Map();
  function index(pixel) {
    const known=colors.get(pixel);
    if(known!==undefined)return known;
    const r=pixel&255,g=(pixel>>>8)&255,b=(pixel>>>16)&255;
    let slot=palette.length;
    if(slot<256)palette.push([r,g,b]);
    else {
      let min=Infinity;
      for(let i=1;i<256;i++){
        const p=palette[i],d=(r-p[0])**2+(g-p[1])**2+(b-p[2])**2;
        if(d<min){min=d;slot=i}
      }
    }
    colors.set(pixel,slot);
    return slot;
  }
  function sample(ctx) {
    const data=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height);
    for(const p of new Uint32Array(data.data.buffer))if(p>>>24===255)index(p);
  }
  return {palette,index,sample};
}

export async function render({base,donor,original,partner,sources,progress}) {
  const logo=new Image();
  logo.src='/share/emblem.png';
  const [layers]=await Promise.all([
    Promise.all(sources.map(s=>s.gif?animation(s.gif):{duration:0,draw:()=>s.image})),
    logo.decode(),font('FrogPost','text'),font('FrogNumber','id')
  ]);
  const ctx=context(840),small=context(64),palette=makePalette();
  const count=Math.ceil(Math.max(2400,...layers.map(l=>l.duration))/80);
  small.drawImage(original,0,0,64,64);
  const src=small.getImageData(0,0,64,64),pixels=new Uint32Array(src.data.buffer);
  const bg='rgb('+src.data.slice(0,3).join(',')+')';
  let top=64,bottom=0;
  function bounds(image,empty) {
    for(let i=0;i<4096;i++)if(image[i]!==empty){
      top=Math.min(top,i>>6);bottom=Math.max(bottom,1+(i>>6));
    }
  }
  bounds(pixels,pixels[0]);palette.sample(small);
  small.drawImage(partner,0,0,64,64);palette.sample(small);
  function pose(t) {
    small.clearRect(0,0,64,64);
    for(const layer of layers)small.drawImage(layer.draw(t),0,0,64,64);
  }
  for(let i=0;i<count;i++){
    pose(i*80);palette.sample(small);
    bounds(new Uint32Array(small.getImageData(0,0,64,64).data.buffer),0);
  }
  const z=Math.min(bottom>50?15:16,Math.floor(579/(bottom-top))),x=420-32*z,y=420-Math.round((top+bottom)/2)*z;
  function text(str,x,y,size,align='center',face='FrogPost'){
    ctx.fillStyle='#241e20';ctx.font=size+'px '+face;ctx.textAlign=align;ctx.fillText(str,x,y);
  }
  function draw(f) {
    const w=f<0?Math.max(0,(f+6)*140):f>=count?(count+5-f)*140:840;
    ctx.fillStyle=bg;ctx.fillRect(0,0,840,840);
    ctx.drawImage(original,x,y,64*z,64*z);
    if(w){
      pose(Math.max(0,f)*80);
      ctx.save();ctx.beginPath();ctx.rect(0,0,w,840);ctx.clip();
      ctx.fillRect(0,0,840,840);ctx.drawImage(small.canvas,x,y,64*z,64*z);ctx.restore();
      if(w<840){ctx.fillStyle='#fff7ec';ctx.fillRect(w-2,118,4,606);ctx.fillRect(w-6,401,12,38)}
    }
    ctx.save();ctx.beginPath();ctx.arc(65,61,29,0,2*Math.PI);ctx.clip();ctx.drawImage(logo,36,32,58,58);ctx.restore();
    text('Fresh Frogs',108,73,34,'left');text('#'+base,801,73,34,'right','FrogNumber');
    if(w>=420){
      text('Morphed with #'+donor,380,795,33);
      ctx.save();ctx.beginPath();ctx.roundRect(565,745,76,76,9);ctx.clip();ctx.drawImage(partner,565,745,76,76);ctx.restore();
      ctx.strokeStyle='#241e20';ctx.lineWidth=2;ctx.stroke();
    }else text('Original',420,795,33);
  }
  draw(-3);palette.sample(ctx);draw(-6);palette.sample(ctx);
  while(palette.palette.length<256)palette.palette.push([0,0,0]);
  const gif=GIFEncoder();
  let previous=null,indices,delay=0;
  function flush(){
    gif.writeFrame(indices,840,840,{palette:firstFrame?palette.palette:null,delay,repeat:0,dispose:1,transparent:!firstFrame,transparentIndex:0});
    firstFrame=false;
  }
  let firstFrame=true,stamp=performance.now();
  for(let f=-6;f<count+6;f++){
    draw(f);
    const next=new Uint32Array(ctx.getImageData(0,0,840,840).data.buffer);
    let changed=false;
    const diff=new Uint8Array(next.length);
    for(let i=0;i<next.length;i++){
      if(previous&&previous[i]===next[i])continue;
      diff[i]=palette.index(next[i]);changed=true;
    }
    if(changed){
      if(previous)flush();
      indices=diff;delay=0;previous=next;
    }
    delay+=f===-6?1520:80;
    if(performance.now()-stamp>30){
      progress(Math.floor((f+7)*100/(count+12)));
      await new Promise(r=>setTimeout(r,0));stamp=performance.now();
    }
  }
  flush();gif.finish();
  return new Blob([gif.bytes()],{type:'image/gif'});
}
