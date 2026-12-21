import JSZip from 'jszip';

const fields=['Role','Category','Permission','Saved','Effective','Proposed','Notes','Role ID','Permission key','Revision'];
export async function parseWorkbook(file: File) {
  if (!/\.xlsx$/i.test(file.name) || file.size>8*1024*1024) throw Error('Choose the exported .xlsx file (maximum 8 MB).');
  const zip=await JSZip.loadAsync(await file.arrayBuffer());
  if (Object.keys(zip.files).some(k=>/vbaProject|externalLinks/i.test(k))) throw Error('Use a workbook without macros or external links.');
  const xml=async(path:string)=>{
    const source=zip.file(path);
    if(!source)throw Error('Missing '+path+'. Use the original workbook.');
    const bytes=await new Promise<string>((resolve,reject)=>{
      let text='',done=false;
      const stream=(source as JSZip.JSZipObject & {internalStream(type:'string'):JSZip.JSZipStreamHelper<string>}).internalStream('string');
      stream.on('data',part=>{
        if(done)return;
        if(text.length+part.length>24*1024*1024){done=true;stream.pause();reject(Error('Worksheet is too large.'));return;}
        text+=part;
      }).on('error',reject).on('end',()=>resolve(text)).resume();
    });
    if(/<!DOCTYPE|<!ENTITY/i.test(bytes))throw Error('Unsupported workbook structure.');
    const doc=new DOMParser().parseFromString(bytes,'application/xml');
    if(doc.querySelector('parsererror'))throw Error('Invalid worksheet format.');
    return doc;
  };
  const book=await xml('xl/workbook.xml');
  const sheet=Array.from(book.getElementsByTagNameNS('*','sheet')).find(n=>n.getAttribute('name')==='Permissions');
  const id=sheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  const rels=await xml('xl/_rels/workbook.xml.rels');
  const path=Array.from(rels.getElementsByTagNameNS('*','Relationship')).find(r=>id&&r.getAttribute('Id')===id)?.getAttribute('Target');
  if(!path||! /^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(path))throw Error('Keep the original Permissions worksheet.');
  const table=await xml(path.startsWith('/')?path.slice(1):'xl/'+path);
  const shared=zip.file('xl/sharedStrings.xml')?Array.from((await xml('xl/sharedStrings.xml')).getElementsByTagNameNS('*','si'),s=>s.textContent||''):[];
  const seen=new Set<string>();
  const changes=[];
  let first=true;
  for(const row of Array.from(table.getElementsByTagNameNS('*','row'))){
    const line=row.getAttribute('r');
    const cells:string[]=Array(10).fill('');
    for(const c of Array.from(row.getElementsByTagNameNS('*','c'))){
      const col=c.getAttribute('r')?.match(/^([A-J])\d+$/)?.[1];
      if(!col)continue;
      if(c.getElementsByTagNameNS('*','f').length)throw Error('Row '+line+' contains a formula. Use values only.');
      const v=c.getElementsByTagNameNS('*','v')[0]?.textContent||'';
      cells[col.charCodeAt(0)-65]=c.getAttribute('t')==='s'?(shared[Number(v)]||''):c.getAttribute('t')==='inlineStr'?c.textContent||'':v;
    }
    if(first){
      if(fields.some((v,i)=>v!==cells[i]))throw Error('Use the role workbook. Individual workbooks cannot be imported here.');
      first=false;continue;
    }
    if(!cells.some(Boolean))continue;
    const [role,,label,from,,to,,uid,key,revision]=cells;
    if(!uid||!key||!revision||!role||!label||!from||!to)throw Error('Incomplete row '+line+'. Choose Allow or No grant.');
    const ref=uid+'|'+key.toLowerCase();
    if(seen.has(ref))throw Error('Duplicate permission on row '+line+'.');
    seen.add(ref);
    if(from===to)continue;
    if(!['Allow','No grant'].includes(to))throw Error('Invalid choice on row '+line+'.');
    changes.push({id:uid,key,revision,from,to,role,label});
  }
  if(first||!seen.size)throw Error('No permission records found.');
  return changes;
}
