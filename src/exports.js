import html2canvas from 'html2canvas';
import { csvText, safeFilename } from './export-data.js';
export function downloadBlob(blob,filename) {
  const url = URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download=safeFilename(filename); a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function downloadCsv(rows,filename='학생_결과물.csv') {
  downloadBlob(new Blob([csvText(rows)],{type:'text/csv;charset=utf-8;'}),filename);
}
export function downloadJson(value,filename='학습_제출_파일.json') {
  downloadBlob(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}),filename.endsWith('.json')?filename:`${filename}.json`);
}
export async function copyText(text) {
  if(navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const el=document.createElement('textarea'); el.value=text; el.style.position='fixed';el.style.opacity='0';document.body.appendChild(el);el.select();
  const copied=document.execCommand('copy');el.remove();
  if(!copied) throw new Error('복사를 지원하지 않는 브라우저입니다. 텍스트를 길게 눌러 복사해 주세요.');
}
export async function downloadStagePng(element,filename='학습_기록.png') {
  if(!element) throw new Error('저장할 화면을 찾을 수 없습니다.');
  await document.fonts.ready;
  const clone=element.cloneNode(true);
  const width=Math.max(300,Math.ceil(element.getBoundingClientRect().width));
  clone.style.cssText+=`;position:absolute;left:-100000px;top:0;width:${width}px;max-width:none;height:auto;max-height:none;overflow:visible;box-sizing:border-box;background:white;`;
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
  clone.querySelectorAll('[data-no-export],button:not([data-keep-export])').forEach(el=>el.remove());
  clone.querySelectorAll('details').forEach(el=>el.open=true);
  const originals=element.querySelectorAll('textarea,input,select');
  // Controls are replaced in the same order before adding the clone to the document.
  clone.querySelectorAll('textarea,input,select').forEach((el,i)=>{
    if(['password','hidden'].includes(el.type)){el.remove();return;}
    if(['checkbox','radio'].includes(el.type)){el.checked=originals[i]?.checked;return;}
    const block=document.createElement('div');
    block.textContent=originals[i]?.value || el.getAttribute('placeholder') || '';
    block.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid #e7e1ef;border-radius:12px;padding:14px;margin:6px 0;color:#30263f;background:white;min-height:24px;';
    el.replaceWith(block);
  });
  clone.querySelectorAll('.chat-log,.chat-messages,.chat-thread,.table-wrap,.lyrics-preview,.scroll-area').forEach(el=>{el.style.overflow='visible';el.style.maxHeight='none';el.style.height='auto';});
  document.body.appendChild(clone);
  const links=[];
  try {
    const totalHeight=Math.ceil(clone.getBoundingClientRect().height);
    const pageHeight=Math.min(3600,Math.floor(4500000/(width*1.5*1.5)));
    const stride=Math.max(500,pageHeight-50);
    const pages=totalHeight<=pageHeight?1:Math.ceil((totalHeight-50)/stride);
    const base=safeFilename(filename.replace(/\.png$/i,''));
    for(let page=0;page<pages;page++) {
      const offset=page*stride;
      const canvas=await html2canvas(clone,{backgroundColor:'#ffffff',scale:1.5,useCORS:true,logging:false,width,height:Math.min(pageHeight,totalHeight-offset),y:offset,windowWidth:document.documentElement.clientWidth});
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob) throw new Error('이미지를 만들지 못했습니다. 브라우저를 새로 열어 다시 시도해 주세요.');
      canvas.width=0;canvas.height=0;
      const name=pages===1?`${base}.png`:`${base}_${String(page+1).padStart(2,'0')}.png`;
      if(pages===1) downloadBlob(blob,name);
      else links.push({url:URL.createObjectURL(blob),name});
    }
    if(links.length) {
      const dialog=document.createElement('dialog');dialog.className='png-download-dialog';
      const title=document.createElement('h2');title.textContent=`PNG ${links.length}장을 만들었어요`;
      const description=document.createElement('p');description.textContent='긴 활동지를 나누어 담았어요. 아래 파일을 하나씩 눌러 저장하세요.';
      dialog.append(title,description);
      for(const item of links){const a=document.createElement('a');a.href=item.url;a.download=item.name;a.className='btn';a.textContent=item.name;dialog.appendChild(a);}
      const close=document.createElement('button');close.className='btn primary';close.textContent='닫기';close.onclick=()=>dialog.close();dialog.appendChild(close);
      dialog.addEventListener('close',()=>{links.forEach(item=>URL.revokeObjectURL(item.url));dialog.remove();},{once:true});
      document.body.appendChild(dialog);dialog.showModal();close.focus();
    }
  } catch(error) {links.forEach(item=>URL.revokeObjectURL(item.url));throw error;}
  finally {clone.remove();}
}
