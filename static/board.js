"use strict";
let imageURL, drawVersion = 0;
function clearBoard() {
  drawVersion++;
  if (imageURL) URL.revokeObjectURL(imageURL);
  document.getElementById("chart").hidden = true;
  document.getElementById("png").hidden = true;
}

function cardData(group, items, scene) {
  const fields = {
    cost:["消费","消耗","花费"], cpti:["CPTI"], cpuv:["CPUV"],
    gmv:["淘宝星河GMV","GMV"], roi:["淘宝星河ROI","ROI"]
  };
  if (scene) Object.assign(fields, {
    share:["消费占比","消耗占比","花费占比"], ti:["I+TI"],
    tiShare:["I+TI占比","I+I占比"], uv:["外溢UV"], uvShare:["外溢UV占比"]
  });
  const keys = Object.entries(fields).map(([key, aliases]) => {
    const col = aliases.map(a => group.columns.find(([,h]) => h === a)).find(Boolean);
    if (!col) throw Error(group.label + "缺少「" + aliases[0] + "」列");
    return [key, col[0]];
  });
  return items.map(({name,row}) => {
    const data = {name};
    for (const [key,col] of keys) {
      const raw = clean(row.cells.get(col)?.value || "").replace(/[,¥]/g,"");
      const percent = raw.endsWith("%");
      const number = percent ? raw.slice(0,-1) : raw;
      if (!number || !Number.isFinite(Number(number)))
        throw Error(col + row.num + " 缺少有效数值，请在 Excel 中检查并重算");
      data[key] = Number(number)/(percent ? 100 : 1);
    }
    return data;
  });
}

function drawBoard() {
  clearBoard();
  const stamp = drawVersion;
  const canvas = el("board"), link = el("png"), note = el("note");
  el("chart").hidden = false;
  canvas.style.display = "none";
  try {
    const product = el("product").value;
    const results = current.results.filter(r=>r.product===product);
    const bottom = results.find(r=>!r.scene);
    const levels = results.filter(r=>r.scene).map(r=>({key:r.key, cards:cardData(r,r.ranked,true)}));
    if (!levels.length) throw Error("此 SPU 缺少场景分组");
    el("order").parentElement.hidden = !bottom;
    const scenes = levels[0].cards;
    const source = el("order").value === "source";
    const types = bottom ? cardData(bottom, source ? bottom.items : bottom.ranked, false) : [];
    const title = (el("heading").value.trim() || (current.fromImage ? "种草" : current.sheet)) + (product ? " · "+product : "");
    const foot = (current.fromImage ? "" : "数据来源：" + current.sheet + "　|　") + levels.map(l=>l.key+" "+l.cards.length+" 项").join("、") + "按加权排名" + (bottom ? "　|　" +
      types.length + " 类内容按" + (source ? "原表顺序" : "加权排名") + "排列" : "");
    note.textContent = foot + "。红星标记综合得分第一的场景。";
    const rows = levels.reduce((n,l)=>n+Math.ceil(l.cards.length/3),0);
    const start = 603 + (rows-1)*416;
    const end = start + Math.ceil(types.length/4)*221 - 16;
    if (end > 16000) throw Error("内容过多，请分批生成图片");
    canvas.width = 1800;
    canvas.height = end + 37;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = "#171717";
    function text(value,x,y,size,width,color="#111",weight=700) {
      ctx.font = weight + " " + size + 'px Calibri, "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(value,x,y,width);
    }
    function polygon(points, color) {
      ctx.beginPath();
      points.forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      ctx.closePath();
      ctx.fillStyle=color;
      ctx.fill();
      ctx.stroke();
    }
    function box(x,y,w,h,fill="#e6f4ff") {
      ctx.beginPath();
      ctx.roundRect(x,y,w,h,9);
      ctx.fillStyle=fill;
      ctx.fill();
      ctx.stroke();
    }
    function side(y,h,label) {
      box(26,y,64,h,"#2577b9");
      [...label].forEach((c,i)=>text(c,58,y+38+i*Math.min(37,(h-70)/label.length),31,54,"white"));
    }
    polygon([[26,145],[900,8],[1774,145]],"#ffd6d6");
    text(title,900,91,54,920);

    if(bottom) side(start,end-start,"内容类型效率");
    const fmt = (n,d=2) => n.toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
    const money = n => "¥"+fmt(n);
    const pct = n => fmt(n*100)+"%";
    const costs = d => "CPTI："+money(d.cpti)+"   CPUV："+money(d.cpuv);
    let offset = 161;
    for (const {key,cards} of levels) {
      const h = Math.ceil(cards.length/3)*416;
      side(offset,h-17,"场景表现"+(key==="场景"?"":key.replace("场景","")));
      cards.forEach((d,i)=>{
        const count = Math.min(3,cards.length);
        const step = 1682/count, x = 109+i%count*step, y = offset+416*Math.floor(i/count);
        box(x,y,step-17,399);
        const center = x+(step-17)/2;
        text("【"+d.name+"】",center,y+39,34,step-220);
        const lines = ["花费："+money(d.cost),"消耗占比："+pct(d.share),"i+TI："+fmt(d.ti,0),
          "i+TI占比："+pct(d.tiShare),"外溢UV："+fmt(d.uv,0),"外溢UV占比："+pct(d.uvShare),
          costs(d),"淘宝星河GMV："+money(d.gmv),"淘宝星河ROI："+fmt(d.roi)];
        lines.forEach((line,j)=>text(line,center,y+91+32*j,24,step-40));
      });
      offset += h;
    }
    types.forEach((d,i)=>{
      const x = 109+i%4*420, y = start+221*Math.floor(i/4);
      box(x,y,404,205);
      text("【"+d.name+"】",x+202,y+28,24,382);
      const lines = ["花费："+money(d.cost),costs(d),"淘宝星河GMV：",money(d.gmv),"淘宝星河ROI："+fmt(d.roi)];
      lines.forEach((line,j)=>text(line,x+202,y+60+26*j,22,382));
    });
    polygon([[126,73],[148,121],[200,125],[160,161],[171,214],[126,187],[80,214],[91,161],[51,125],[104,121]],"#ff1717");
    text(scenes[0].name,126,131,19,72,"white");
    text("综合",126,154,18,68,"white");
    text("第一",126,177,19,60,"white");
    text(foot,900,end+19,19,1700,"#555",400);
    canvas.style.display = "block";
    canvas.toBlob(blob=>{
      if (stamp !== drawVersion) return;
      if (!blob) {note.textContent="浏览器无法生成图片，请减少行数。"; return;}
      link.href = imageURL = URL.createObjectURL(blob);
      link.download = title.replace(/[\\/:*?"<>|]/g,"-") + ".png";
      link.hidden = false;
    },"image/png");
  } catch (error) {
    note.textContent = "无法生成看板：" + error.message + "。仍可下载排名表。";
  }
}
document.getElementById("product").onchange = drawBoard;
document.getElementById("order").onchange = drawBoard;
document.getElementById("heading").oninput = drawBoard;
