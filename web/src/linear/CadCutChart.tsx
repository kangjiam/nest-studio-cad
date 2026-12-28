import {Fragment,useLayoutEffect,useRef,useState} from 'react';
import {mm,segments} from './model';
import {CutTable,Missing,type Layout} from './Results';

export const cutColor=(i:number)=>['#204e94','#317abe','#188ea7','#228a77','#626db0','#a96729'][i]||
  'hsl('+((i*137.508)%360)+',55%,39%)';
export const dec=(v:number|string,digits=2)=>v===''?'—':Number(v).toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:3});
export const fmt=(v:number,digits=2)=>dec(v/1000,digits);
export function Profile({i,len}:{i:number;len:number}){
  const l=Math.min(40,19+len/108);
  return <svg width="50" height="46" viewBox="0 0 52 46" aria-hidden="true">
    <g transform={'translate('+(50-l)/2+' 25) rotate(-23)'} strokeLinejoin="round">
      <path d={'M-3 1 2-5H'+l+'V5l-5 6H-3Z'} fill={cutColor(i)} stroke="#334c65" strokeWidth=".75"/>
      <path d={'M-3 1 2-5H'+l+'l-5 6Z'} fill="#fff" opacity=".38"/>
      <path d={'M8 1l5-6M8 6H'+(l-5)} fill="none" stroke="#eff7ff" strokeWidth=".85" opacity=".47"/>
      <path d="M-3 1H8v10H-3Z" fill={cutColor(i)} stroke="#334c65" strokeWidth=".75"/>
      <path d="M-1 3h7v6h-7Z" fill="#f8fbfc" stroke="#122e52" strokeWidth=".9"/>
      <path d={'M8 1H'+(l-5)+'l5-6'} fill="none" stroke="#fff" strokeWidth=".9"/>
    </g>
  </svg>;
}

function Dim({x,b,y,label,top=false}:{x:number;b:number;y:number;label:string;top?:boolean}){
  const gap=label.length*(top?4.6:4)+5,m=(x+b)/2,a=top?10:7,w=top?3.5:2.5;
  if(b-x<gap*2)return null;
  return <g fill="var(--lc-line)">
    {b-x>2*(gap+a)&&<>
      <path d={'M'+x+' '+y+'H'+(m-gap)+'M'+(m+gap)+' '+y+'H'+b} stroke="currentColor" strokeWidth=".8"/>
      <path d={'M'+x+' '+y+'l'+a+' -'+w+'v'+2*w+'Z M'+b+' '+y+'l-'+a+' -'+w+'v'+2*w+'Z'}/>
    </>}
    <text x={m} y={y+5} fill="var(--ink)" fontSize={top?16:14} fontWeight={top?550:450}>{label}</text>
  </g>;
}
function shorten(text:string,width:number,size:number){
  const max=Math.floor(width/size);
  if(max<1)return '';
  if(text.length<=max)return text;
  return max<2?'':text.slice(0,max-1)+'…';
}
export type CutView={ruler:boolean;dims:boolean;lines:boolean;cuts:boolean;legend:boolean;zoom:number};
export const initialCutView:CutView={ruler:true,dims:true,lines:true,cuts:true,legend:true,zoom:100};
type CutProps={layout:Layout;view:CutView;selected:number;pick:(i:number)=>void};
export function CadCutChart({layout,view,selected,pick}:CutProps){
  const {plan,input,labels}=layout;
  const ref=useRef<HTMLDivElement>(null),[box,setBox]=useState([1000,560]);
  const [page,setPage]=useState(0),[open,setOpen]=useState(-1);
  const detail=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{setPage(0);setOpen(-1);ref.current?.scrollTo(0,0);},[plan]);
  useLayoutEffect(()=>{
    const host=ref.current!;
    const measure=()=>{
      const {clientWidth:w,clientHeight:h}=host;
      if(w&&h)setBox(old=>old[0]===w&&old[1]===h?old:[w,h]);
    };
    measure();
    const watcher=new ResizeObserver(measure);
    watcher.observe(host);
    return ()=>watcher.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(open>=0&&detail.current)detail.current.scrollIntoView({block:'nearest'});
  },[open]);
  const perPage=40,begin=page*perPage,bars=plan.bars.slice(begin,begin+perPage);
  const max=Math.max(1,...plan.bars.map(bar=>input.stocks[bar.stock].length));
  const cols=Math.min(8,Math.max(4,Math.floor(box[0]/102)));
  const legend=[...labels,...(input.kerf>0?['锯缝']:[]),'余料'];
  const top=(view.dims?46:2)+(view.ruler?44:0);
  const base=top+(view.dims?36:14);
  const legendH=view.legend?18+34*Math.ceil(legend.length/cols):0;
  const minimum=view.dims?88:72;
  const step=Math.max(minimum,Math.min(view.dims?104:82,((box[1]-12)/.78-base-80-legendH)/Math.max(1,bars.length-1)));
  const foot=base+step*Math.max(0,bars.length-1)+80;
  const height=foot+legendH;
  const available=box[0]-(box[0]>1100?66:20);
  const scale=Math.max(.78,Math.min(1.65,available/1210,(box[1]-32)/height));
  const width=Math.max(640,Math.min(1670,available/scale));
  const left=70+Math.min(16,(width-640)*.03),right=width-(max>=1e9?122:90);
  const cx=right-left,unit=cx/max,zoom=scale*view.zoom/100;
  const major=max>1e8||width<820?4:6;
  const openBar=(i:number)=>setOpen(i===open?-1:i);
  return <div ref={ref} className="lca-plot">
    <Missing {...layout}/>
    {bars.length===0?<p className="lc-nodata">当前原料无法切出所需零件，请添加更长的原料。</p>:
    <div className="lca-graphic" style={{width:width*zoom,height:height*zoom}}>
      <svg viewBox={'0 0 '+width+' '+height} width="100%" height="100%" textAnchor="middle"
        fontSize="14" fill="var(--ink)" aria-label="一维下料结果，长度单位为毫米">
        <defs><pattern id="lca-scrap" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(39)">
          <rect width="8" height="8" fill="var(--page)"/><path d="M0 0V8" stroke="var(--lc-line)" strokeWidth="2"/>
        </pattern></defs>
        {view.dims&&<>
          <Dim x={left} b={right} y={18} label={fmt(max)} top/>
          <path d={'M'+left+' 12V43M'+right+' 12V43'} stroke="var(--lc-line)"/>
        </>}
        {view.ruler&&<g fill="var(--muted)">
          <text x="32" y={top-23}>料号</text>
          <text x={(right+width)/2} y={top-23}>余料 (mm)</text>
          <path d={'M'+left+' '+(top-6)+'H'+right} stroke="var(--lc-line)"/>
          {Array.from({length:major*10+1},(_,i)=>{
            const x=left+i*cx/(major*10),tick=i%10===0;
            return <Fragment key={i}>
              <path d={'M'+x+' '+(top-6)+'v-'+(tick?13:i%5?5:9)} stroke="var(--lc-line)" strokeWidth={tick?1.3:.85}/>
              {tick&&<text x={x} y={top-25} textAnchor={!i?'start':i===major*10?'end':'middle'}>{fmt(Math.round(max*i/(10*major)),0)}</text>}
            </Fragment>;
          })}
        </g>}
        {view.lines&&Array.from({length:major+1},(_,i)=><line key={i} x1={left+i*cx/major} x2={left+i*cx/major}
          y1={top-2} y2={foot-12} stroke="var(--border)" strokeDasharray="4 5"/>)}
        {bars.map((bar,r)=>{
          const idx=begin+r,y=base+r*step,h=53,size=input.stocks[bar.stock].length;
          const restX=left+unit*(size-input.trimEnd-bar.remainder),tailX=left+unit*(size-input.trimEnd);
          const title='第 '+(idx+1)+' 根，原料 '+mm(size)+' mm，'+bar.pieces.length+' 件，'+bar.cuts+' 刀，余料 '+mm(bar.remainder)+' mm';
          return <g className="linear-bar" key={idx}>
            <title>{title}</title>
            <g role="button" tabIndex={0} className="lca-index" aria-label={(open===idx?'收起':'展开')+'第 '+(idx+1)+' 根切割明细'}
              aria-expanded={open===idx} onClick={()=>openBar(idx)}
              onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();openBar(idx);}}}>
              <rect x="2" y={y} width={left-10} height={h} fill="transparent"/>
              <text x="32" y={y+32} fontSize="17" fontWeight="600">{String(idx+1).padStart(2,'0')}</text>
            </g>
            <text x={(width+right)/2} y={y+32} fontSize={fmt(bar.remainder,0).length>9?13:16} fontWeight="550">{fmt(bar.remainder,0)}</text>
            <rect x={left} y={y} width={size*unit} height={h} fill="var(--panel)"/>
            {input.trimStart>0&&<rect x={left} y={y} width={input.trimStart*unit} height={h} fill="#657585"><title>料头预留 {mm(input.trimStart)} mm</title></rect>}
            {segments(input,bar).map((s,j)=>{
              const x=left+s.start*unit,l=s.length*unit,end=left+s.end*unit;
              const saw=end+s.loss*unit,gap=Math.min(.55,l*.04),fill=cutColor(s.part);
              return <g key={j}>
                {view.dims&&<>
                  <path d={'M'+x+' '+(y-24)+'v21M'+end+' '+(y-24)+'v21'} stroke="var(--lc-line)" strokeWidth=".88"/>
                  <Dim x={x} b={end} y={y-17} label={fmt(s.length,0)}/>
                </>}
                <g className="lca-piece" onClick={()=>pick(s.part)} opacity={selected<0||selected===s.part?1:.32}>
                  <title>{labels[s.part]} · {mm(s.length)} mm　起点 {mm(s.start)} → 终点 {mm(s.end)} mm　{!s.cut?'末刀免切':'随后锯缝 '+mm(s.loss)+' mm'}</title>
                  <rect x={x+gap} y={y} width={l-gap*2} height={h} fill={fill} stroke={selected===s.part?'#e48a13':'none'} strokeWidth="2"/>
                  {l>2&&<><line x1={x+1} x2={end-1} y1={y+.9} y2={y+.9} stroke="#cde1f8" opacity=".46"/>
                    <line x1={x+1} x2={end-1} y1={y+h-1.1} y2={y+h-1.1} stroke="#062e62" opacity=".34"/></>}
                  {l>18&&<text x={x+l/2} y={y+32} fontSize="16" fontWeight="500" fill="white">{shorten(labels[s.part],l-6,16)}</text>}
                </g>
                {s.cut&&view.cuts&&<g>
                  <rect x={end-.5} y={y} width={Math.max(1.7,s.loss*unit+.5)} height={h} fill="#f8ce7b"/>
                  {l>=7&&<path d={'M'+saw+' '+(y+h+2)+'l-3.8 6.5h7.6z'} fill="#ce8623"/>}
                </g>}
              </g>;
            })}
            {bar.remainder>0&&<>
              <rect x={restX} y={y} width={bar.remainder*unit} height={h} fill="url(#lca-scrap)"><title>余料 {mm(bar.remainder)} mm</title></rect>
              {bar.remainder*unit>60&&<text x={(tailX+restX)/2} y={y+32} fontSize="15" fontWeight="600">余料</text>}
            </>}
            {input.trimEnd>0&&<rect x={tailX} y={y} width={input.trimEnd*unit} height={h} fill="#657585"><title>料尾预留 {mm(input.trimEnd)} mm</title></rect>}
            <rect x={left} y={y} width={size*unit} height={h} fill="none" stroke="var(--lc-frame)" strokeWidth="1.04"/>
          </g>;
        })}
        {view.legend&&<>
          <path d={'M5 '+foot+'H'+(width-5)} stroke="var(--border)"/>
          {legend.map((name,i)=>{
            const pitch=(width-146)/cols,x=left+15+(i%cols)*pitch,y=foot+22+34*Math.floor(i/cols);
            const part=i<labels.length,saw=!part&&name==='锯缝';
            return <g key={i} onClick={part?()=>pick(i):undefined} className={part?'lca-piece':''} opacity={part&&selected>=0&&selected!==i ? .45 : 1}>
              <title>{name}</title>
              {saw?<path d={'M'+(x+10)+' '+(y+5)+'l-4-6h8l-4 6v10'} stroke="#df9630" strokeWidth="2" fill="#d58a27"/>:
                <rect x={x} y={y} width="25" height="13" fill={part?cutColor(i):'url(#lca-scrap)'} stroke="var(--lc-frame)" strokeWidth=".45"/>}
              <text x={x+(saw?24:34)} y={y+12} textAnchor="start">{shorten(name,pitch-37,14)}</text>
            </g>;
          })}
        </>}
      </svg>
    </div>}
    {open>=0&&plan.bars[open]&&<div ref={detail} className="lca-expanded">
      <button type="button" onClick={()=>setOpen(-1)}>第 {open+1} 根切割明细 · 收起</button>
      <CutTable bar={plan.bars[open]} labels={labels} input={input} palette={cutColor}/>
    </div>}
    {plan.bars.length>perPage&&<div className="lc-pager">
      <button disabled={!page} onClick={()=>{setOpen(-1);setPage(page-1);ref.current?.scrollTo(0,0);}}>上一页</button>
      第 {page+1} / {Math.ceil(plan.bars.length/perPage)} 页
      <button disabled={begin+perPage>=plan.bars.length} onClick={()=>{setOpen(-1);setPage(page+1);ref.current?.scrollTo(0,0);}}>下一页</button>
    </div>}
  </div>;
}
