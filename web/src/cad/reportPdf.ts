import {jsPDF} from 'jspdf';
import {renderReportPages} from './reportImages';

// The web edition produces the same A4 page images as the preview. Keeping
// conversion on-device also preserves locally installed CJK fonts.
export async function downloadReportPdf(paper:HTMLElement,geometry:{w:number;h:number;pages:number},
  title:string,project:string|undefined,signal:AbortSignal){
  signal.throwIfAborted();
  const pdf=new jsPDF({format:'a4',unit:'mm',compress:true,putOnlyUsedFonts:true});
  pdf.setProperties({title,creator:'Nest Studio'});
  await renderReportPages(paper,geometry,signal,async(canvas,n)=>{
    if(n>1)pdf.addPage();
    const image=await new Promise<Blob>((resolve,reject)=>{
      canvas.toBlob(data=>data?resolve(data):reject(new Error('图像生成失败，请使用浏览器的打印功能。')),'image/jpeg',.97);
    });
    signal.throwIfAborted();
    pdf.addImage(new Uint8Array(await image.arrayBuffer()),'JPEG',0,0,210,297,'page'+n,'FAST');
  });
  if(signal.aborted)return;
  const file=pdf.output('blob');
  const name=['Nest Studio',title,project].filter(Boolean).join('_')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100).replace(/[. ]+$/,'');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download=name+'.pdf';
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
