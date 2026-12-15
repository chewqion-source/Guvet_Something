"use strict";
const asset = "/static/ocr/";
let engine;
async function loadOCR(){
  await new Promise((ok,bad)=>{
    const s=document.createElement("script");
    s.src=asset+"ort.wasm.min.js";
    s.onload=ok;
    s.onerror=()=>bad(Error("识别组件加载失败，请重试。"));
    document.head.append(s);
  });
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths=location.origin+asset;
  const [session,keys]=await Promise.all([
    ort.InferenceSession.create(asset+"rec.onnx",{executionProviders:["wasm"]}),
    fetch(asset+"keys.txt").then(r=>r.text())
  ]);
  return {session,chars:["",...keys.split(/\r?\n/)," "]};
}

function runs(counts,limit,gap){
  const bands=[];
  counts.forEach((n,i)=>{
    if(n<limit)return;
    if(!bands.length||i-bands.at(-1)[1]>gap)bands.push([i,i]);
    else bands.at(-1)[1]=i;
  });
  return bands;
}
function splitTable(image){
  const w=image.width,h=image.height;
  if(w*h>24000000) fail("截图过大，请裁剪后分段粘贴。");
  const c=document.createElement("canvas");
  c.width=w;c.height=h;
  const cx=c.getContext("2d",{willReadFrequently:true});
  cx.fillStyle="white";cx.fillRect(0,0,w,h);cx.drawImage(image,0,0);
  const pixels=cx.getImageData(0,0,w,h);
  const fine=document.createElement("canvas");
  fine.width=w*3;fine.height=h;
  const fc=fine.getContext("2d"),fp=fc.createImageData(w*3,h);
  const p=pixels.data, dark=new Uint32Array(h), grid=new Uint32Array(w);
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4,r=p[i],g=p[i+1],b=p[i+2];
      const gray=Math.max(r,g,b)-Math.min(r,g,b)<42;
      for(let k=0;k<3;k++){
        const o=i*3+k*4;
        fp.data[o]=fp.data[o+1]=fp.data[o+2]=p[i+k];
        fp.data[o+3]=255;
      }
      const v=g;
      const ink=v<174&&!(b>140&&b-r>100&&g>65&&r<80)&&!(r>200&&g<130);
      if(ink) dark[y]++;
      if(gray&&r<239&&r>155)grid[x]++;
      p[i]=p[i+1]=p[i+2]=ink?v:255;
    }
    if(dark[y]>w*.72)dark[y]=0;
  }
  cx.putImageData(pixels,0,0);
  const bands=runs(dark,Math.max(4,w*.003),4).filter(([a,b])=>b-a>=6);
  const edges=runs(grid,h*.43,3).map(([a,b])=>Math.round((a+b)/2));
  if(!bands.length)fail("没有识别到表格行，请使用浅底深色文字的清晰截图。");
  const ht=bands.map(([a,b])=>b-a+1).sort((a,b)=>a-b)[Math.floor(bands.length/2)];
  if(edges[0]>ht) edges.unshift(0);
  if(edges.at(-1)<w-ht) edges.push(w);
  const rows=[];
  for(const [a,b] of bands){
    const boxes=[];
    for(let i=1;i<edges.length;i++){
      let l=edges[i-1]+1,r=edges[i]-1;
      const ink=x=>{
        for(let y=a;y<=b;y++)if(p[(y*w+x)*4]<145)return true;
        return false;
      };
      while(l<=r&&!ink(l))l++;
      while(r>l&&!ink(r))r--;
      let top=a,bottom=b;
      const line=y=>{for(let x=l;x<=r;x++)if(p[(y*w+x)*4]<145)return true;return false;};
      while(top<bottom&&!line(top))top++;
      while(bottom>top&&!line(bottom))bottom--;
      boxes.push(l<=r?[l,top,r-l+1,bottom-top+1]:null);
    }
    while(boxes.length&&!boxes.at(-1))boxes.pop();
    if(boxes.length>=5)rows.push(boxes);
  }
  if(!rows.length||rows.length>160||edges.length>16)
    fail("未识别到标准网格，请保留完整列和浅色网格线，每张不超过 160 行。");
  fc.putImageData(fp,0,0); return {c,rows,fine};
}

async function recognize(image,progress){
  const {c,rows,fine}=splitTable(image);
  const {session,chars}=await(engine??=loadOCR().catch(e=>{engine=null;throw e;}));
  const boxes=rows.flat().filter(Boolean);
  const tile=document.createElement("canvas");
  tile.height=48;
  const ctx=tile.getContext("2d",{willReadFrequently:true});
  for(let start=0;start<boxes.length;start+=8){
    progress(start,boxes.length);
    const batch=boxes.slice(start,start+8);
    const width=tile.width= Math.min(640,Math.max(128,...batch.map(([x,y,w,h])=>Math.ceil((w*34/h+16)/32)*32)));
    const size=width*48;
    const input=new Float32Array(size*3*batch.length);
    batch.forEach(([x,y,w,h],n)=>{
      ctx.fillStyle="#808080";ctx.fillRect(0,0,width,48);
      const length=Math.min(width-14,Math.round(w*34/h));
      ctx.fillStyle="white";ctx.fillRect(0,0,length+14,48);
      if(h<24&&x<c.width*.18)ctx.drawImage(fine,x*3,y,w*3,h,7,7,length,34);
      else ctx.drawImage(c,x,y,w,h,7,7,length,34);
      const data=ctx.getImageData(0,0,width,48).data;
      for(let j=0;j<size;j++)for(let k=0;k<3;k++)
        input[(n*3+k)*size+j]=data[j*4+2-k]/127.5-1;
    });
    const out=(await session.run({[session.inputNames[0]]:new ort.Tensor("float32",input,[batch.length,3,48,width])}))[session.outputNames[0]];
    const [,steps,classes]=out.dims;
    batch.forEach((box,n)=>{
      let last=0,s="",conf=1;
      for(let t=0;t<steps;t++){
        const base=(n*steps+t)*classes;
        let id=0;
        for(let k=1;k<classes;k++)if(out.data[base+k]>out.data[base+id])id=k;
        if(id&&id!==last){s+=chars[id];conf=Math.min(conf,out.data[base+id]);}
        last=id;
      }
      box.text=s.trim();box.conf=conf;
    });
    out.dispose();
  }
  return rows.map(row=>{
    const cells=row.map(box=>box?.text||"");
    cells.flags=row.map(box=>box&&box.conf<.87);
    return cells;
  });
}


const sceneFields=["消费","消费占比","i+TI","i+TI占比","外溢UV","外溢UV占比","CPTI","CPUV","淘宝星河GMV","淘宝星河ROI"];
const contentFields=["消费","CPTI","CPUV","淘宝星河GMV","淘宝星河ROI"];
function numeric(text,field){
  let value=clean(text).replace(/^[¥￥]/,"");
  if(field.endsWith("占比")&&!value.endsWith("%"))return null;
  if(!field.endsWith("占比")&&value.endsWith("%"))return null;
  if(/^(I\+TI|外溢UV)$/i.test(field)){
    if(!/^(?:\d+|\d{1,3}([.,]\d{3})+)$/.test(value))return null;
    return Number(value.replace(/[.,]/g,""));
  }
  if(/^\d{1,3}([,.]\d{3})+\.\d{2}$/.test(value))
    value=value.slice(0,-3).replace(/\./g,",")+value.slice(-3);
  if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%?$/.test(value))return null;
  const n=Number(value.replace(/[,%]/g,""))/(value.endsWith("%")?100:1);
  return Number.isFinite(n)?n:null;
}
function escapeText(value){
  return String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}
async function imageWorkbook(blocks){
  const zip=new JSZip();
  const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const kind="application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const relations=parts=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+parts.map(([type,path],n)=>'<Relationship Id="rId'+(n+1)+'" Type="'+rel+'/'+type+'" Target="'+path+'"/>').join("")+'</Relationships>';
  zip.file("_rels/.rels",relations([["officeDocument","xl/workbook.xml"]]));
  zip.file("xl/_rels/workbook.xml.rels",relations([["worksheet","worksheets/sheet1.xml"],["styles","styles.xml"]]));
  zip.file("[Content_Types].xml",'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+["workbook","worksheets/sheet1","styles"].map((p,i)=>'<Override PartName="/xl/'+p+'.xml" ContentType="'+kind+["sheet.main","worksheet","styles"][i]+'+xml"/>').join("")+'</Types>');
  zip.file("xl/workbook.xml",'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="表格数据" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file("xl/styles.xml",'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="微软雅黑"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="微软雅黑"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+["FF3061BF","FFE5EDF9"].map(rgb=>'<fill><patternFill patternType="solid"><fgColor rgb="'+rgb+'"/></patternFill></fill>').join("")+'</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">'+[0,0,0,10,4].map((n,i)=>'<xf xfId="0" numFmtId="'+n+'" fontId="'+(i===1?1:0)+'" fillId="'+(i===1?2:i===2?3:0)+'" borderId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" wrapText="'+(i===1?1:0)+'"/></xf>').join("")+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  const rows=[],merges=[];
  const letter=i=>String.fromCharCode(65+i);
  function add(values,styles,height){
    const n=rows.length+1;
    rows.push('<row r="'+n+'" ht="'+height+'" customHeight="1">'+values.map((v,i)=>'<c r="'+letter(i)+n+'" s="'+styles[i]+'" '+(typeof v==="number"?'t="n"><v>'+v+'</v>':'t="inlineStr"><is><t>'+escapeText(v)+'</t></is>')+'</c>').join("")+'</row>');
  }
  blocks.forEach(({key,header,body},i)=>{
    const n=rows.length+1;
    merges.push('<mergeCell ref="A'+n+':'+letter(header.length-1)+n+'"/>');
    add([(i<20?String.fromCodePoint(9312+i):(i+1)+"、")+" "+(sceneKey(key)?sceneLabel(key):"内容类型表现")+"："],[1],42);
    add(header,header.map(()=>2),24);
    body.forEach(row=>add(row,header.map((h,j)=>typeof row[j]!=="number"?0:h.endsWith("占比")?3:4),21));
  });
  zip.file("xl/worksheets/sheet1.xml",'<worksheet xmlns="'+ns+'"><cols><col min="1" max="2" width="29" customWidth="1"/><col min="3" max="12" width="21" customWidth="1"/></cols><sheetData>'+rows.join("")+'</sheetData><mergeCells count="'+merges.length+'">'+merges.join("")+'</mergeCells></worksheet>');
  return new File([await zip.generateAsync({type:"blob"})],"表格数据.xlsx");
}

let photoId=0;
const pending=[];
function invalidate(){
  current=null;
  version++;
  clearResult();
}
function resetImages(){
  photoId++;
  pending.length=0;
  el("images").hidden=true;
  el("start").disabled=false;
  for(const img of el("shots").children)URL.revokeObjectURL(img.src);
  el("shots").replaceChildren();
  el("proof").replaceChildren();
  el("review").hidden=true;
  el("ocrmsg").textContent="";
  el("analyse").disabled=false;
}
function renderProof(rows){
  let table;
  const fragment=document.createDocumentFragment();
  let sceneCount=Array.from(el("proof").querySelectorAll("table")).filter(t=>t.rows[0].cells.length>=11).length;
  for(const row of rows){
    const spu=row.length===12||row.length===7;
    const label=row[spu?1:0]||"";
    const header=/场景|内容类型/.test(label)||(/GMV/i.test(row.at(-2))&&/CP/i.test(row.at(-3)));
    let values=row;
    if(header){
      const scene=row.length>=11;
      if(![6,7,11,12].includes(row.length))fail("请保留原模板的列和完整表头。");
      const fallback="一二三四五六七八九十"[sceneCount]||String(sceneCount+1);
      const key=scene?(sceneKey(label)?clean(label):fallback+"级场景"):"内容类型";
      if(scene)sceneCount++;
      for(const [i,h] of row.entries()){
        const recognized=clean(h);
        const expected=[...(spu?["SPU"]:[]),key,...(scene?sceneFields:contentFields)];
        if(expected.map(clean).includes(recognized)&&recognized!==clean(expected[i]))
          fail("列顺序与标准模板不符，请使用原顺序截图或直接导入 Excel。");
      }
      values=[...(spu?["SPU"]:[]),key,...(scene?sceneFields:contentFields)];
      table=document.createElement("table");
      fragment.append(table);
    }
    if(!table)fail("请保留各级场景或内容类型的表头。");
    const tr=table.insertRow();
    const cols=table.rows[0].cells;
    if(!header&&values.length>cols.length)fail("列数不一致，请检查网格线和截图范围。");
    const size=header?values.length:cols.length;
    const start=size===12||size===7?2:1;
    for(let i=0;i<size;i++){
      const input=document.createElement("input");
      const v=values[i]??"";
      input.value=header||i<start?v.trim().replace(/\s*\(/g,"（").replace(/\)/g,"）"):v.replace(/\s+/g,"").replace(/^[¥￥]/,"");
      if(header)input.readOnly=i!==start-1;
      const field=header?v:cols[i].firstChild.value;
      const warn=header ? (i===start-1&&clean(label)!==clean(v)) :
        i>=start ? numeric(input.value,field)===null || /^[f/]/.test(v) || (v.match(/\./g)||[]).length>1 :
        !v&&i===start-1;
      if(warn||(!header&&row.flags?.[i]))input.className="warn";
      input.setAttribute("aria-label",field+" 第"+tr.rowIndex+"行");
      input.oninput=()=>{invalidate();input.className="";};
      tr.insertCell().append(input);
    }
  }
  el("proof").append(fragment);
}
function verified(){
  const blocks=new Map();
  for(const table of el("proof").querySelectorAll("table")){
    const [header,...data]=Array.from(table.rows,r=>Array.from(r.cells,c=>c.firstChild.value.trim()));
    const start=header[0]==="SPU"?2:1,key=header[start-1];
    if(header.length>=11 ? !sceneKey(key) : key!=="内容类型")fail("请检查场景层级或内容类型表头。");
    if(!blocks.has(key))blocks.set(key,{key,header,body:[]});
    const block=blocks.get(key);
    if(header.length!==block.header.length)fail(key+"分组的列数不一致。");
    data.forEach((row,n)=>{
      const invalid=(i)=>{
        const cell=table.rows[n+1].cells[i].firstChild;
        cell.className="warn";cell.focus();
        fail(key+" 第"+(n+1)+"行「"+header[i]+"」无法读取，请核对后修改。");
      };
      if(!row[start-1])invalid(start-1);
      for(let i=start;i<row.length;i++){
        const value=numeric(row[i],header[i]);
        if(value===null)invalid(i);
        row[i]=value;
      }
      block.body.push(row);
    });
  }
  const scenes=[...blocks.values()].filter(block=>sceneKey(block.key));
  if(!scenes.length)fail("请继续粘贴包含场景表头的截图。");
  return scenes.concat(blocks.get("内容类型")||[]);
}
function pastePhoto(file){
  if(el("start").disabled)return;
  invalidate();
  photoId++;
  pending.push(file);
  const preview=new Image();
  preview.src=URL.createObjectURL(file);
  preview.alt="表格截图 "+(el("shots").childElementCount+1);
  preview.onclick=()=>preview.classList.toggle("full");
  el("shots").append(preview);
  el("images").hidden=el("start").hidden=false;
  el("shots").scrollLeft=el("shots").scrollWidth;
  preview.onload=()=>{el("shots").scrollLeft=el("shots").scrollWidth;};
  el("review").hidden=true;
  el("name").textContent="点击选择或拖入 Excel 文件";
  el("ocrmsg").textContent="待分析 "+pending.length+" 张。点击图片可放大，确认后点击「开始分析」。";
}
el("start").onclick=async()=>{
  if(!pending.length||el("start").disabled)return;
  const stamp=++photoId,totalFiles=pending.length;
  el("start").disabled=true;
  el("ocrmsg").textContent="正在准备本地识别，首次加载约 22 MB…";
  try{
    while(pending.length){
      const img=await createImageBitmap(pending[0]);
      try{
        if(stamp!==photoId)return;
        const rows=await recognize(img,(n,total)=>{
          if(stamp!==photoId)throw Error("已取消");
          el("ocrmsg").textContent="正在识别第 "+(totalFiles-pending.length+1)+" / "+totalFiles+" 张 · "+Math.round(n/total*100)+"%";
        });
        if(stamp!==photoId)return;
        renderProof(rows);
        pending.shift();
      }finally{img.close();}
    }
    el("start").hidden=true;
    el("review").hidden=false;
    el("ocrmsg").textContent="已识别 "+el("proof").querySelectorAll("table").length+" 个区块，共 "+
      el("proof").querySelectorAll("tr:not(:first-child)").length+" 行明细。按标准模板列序读取，请核对表头与原图。";
  }catch(e){if(stamp===photoId)el("ocrmsg").textContent="识别失败："+e.message;}
  finally{if(stamp===photoId)el("start").disabled=false;}
};
document.addEventListener("paste",event=>{
  const file=Array.from(event.clipboardData.files).find(f=>f.type.startsWith("image/"));
  if(file){event.preventDefault();pastePhoto(file);}
});
el("clip").onclick=async()=>{
  try{
    for(const item of await navigator.clipboard.read()){
      const type=item.types.find(t=>t.startsWith("image/"));
      if(type)return pastePhoto(await item.getType(type));
    }
  }catch{}
  el("ocrmsg").textContent="请复制表格截图，在本页按 Ctrl + V 或 ⌘ + V 粘贴。";
};
el("discard").onclick=()=>{resetImages();invalidate();el("name").textContent="点击选择或拖入 Excel 文件";};
el("analyse").onclick=async()=>{
  try{
    const stamp=photoId;
    const file=await imageWorkbook(verified());
    if(stamp===photoId){
      el("ocrmsg").textContent="已确认截图数据，修改后请重新确认。";
      await select(file,true);
    }
  }catch(e){el("ocrmsg").textContent=e.message;}
};
