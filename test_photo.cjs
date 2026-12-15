const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:"chrome"});
 try{
  const p=await browser.newPage();
  p.setDefaultTimeout(120000);
  p.on('pageerror',e=>console.log(e.message));
  p.on('console',m=>{if(m.type()==="error")console.log(m.text().slice(0,200));});
  if(process.env.GUVET_URL){
    await p.goto(process.env.GUVET_URL);
    await p.fill('#user','admin');
    await p.fill('#pass',fs.readFileSync(process.env.GUVET_PASSWORD_FILE,'utf8').trim());
    await Promise.all([p.waitForURL(process.env.GUVET_URL),p.click('button')]);
  }else{
    await p.route('https://local.test/**',route=>{
      const path=new URL(route.request().url()).pathname;
      return route.fulfill({path:path==='/'?'index.html':path.slice(1)});
    });
    await p.goto('https://local.test/');
  }
  await p.waitForLoadState('load');
  const sent=[];
  p.on('request',r=>{if(r.method()!=='GET')sent.push(r.method());});
  await p.evaluate(data=>{
    const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],"table.png",{type:'image/png'});
    const dt=new DataTransfer();dt.items.add(file);
    document.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt}));
  },fs.readFileSync(process.argv[2]).toString("base64"));
  await p.waitForSelector('#shots img');
  await p.locator('#shots img').evaluate(img=>img.decode());
  assert.equal(await p.isVisible('#review'),false);
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').some(x=>x.name.includes('/static/ocr/'))),false);
  await p.click('#start');
  await p.waitForFunction(()=>!document.getElementById("start").disabled);
  console.log(await p.textContent("#ocrmsg"));
  assert.ok(await p.isVisible('#review'));
  const rows=await p.evaluate(()=>[...document.querySelectorAll('#proof tr')].map(r=>[...r.cells].map(c=>c.firstChild.value)));
  fs.writeFileSync(process.argv[3]+'.json',JSON.stringify(rows));
  assert.equal(rows.length,47);
  const cell=p.locator('#proof table').first().locator('tr').nth(1).locator('input').nth(10);
  const original=await cell.inputValue();
  await cell.fill('#####');
  await p.click('#analyse');
  assert.match(await p.textContent('#ocrmsg'),/无法读取/);
  await cell.fill(original);
  await p.click('#analyse');
  await p.waitForTimeout(600);
  console.log(await p.textContent('#status'),await p.textContent('#preview'));
  assert.equal(await p.locator('#preview b').count(),6);
  const save=p.waitForEvent("download");
  await p.click("#save");
  await (await save).saveAs(process.argv[3]+".xlsx");
  for(const name of ["机能","先锋"]){
    await p.selectOption("#product",name);
    assert.equal(await p.inputValue('#heading'),'种草');
    assert.ok(!(await p.textContent('#note')).includes('截图分析'));
    await p.waitForSelector('#png:visible');
    assert.equal(await p.getAttribute('#png','download'),'种草 · '+name+'.png');
    const png=p.waitForEvent("download");
    await p.click("#png");await (await png).saveAs(process.argv[3]+name+".png");
  }
  assert.deepEqual(sent,[]);
  const extra=await p.evaluate(async()=>{
    const base=verified()[0];
    const cases=["三级场景","四级场景","第5级场景","十一级场景"];
    const workbook=await imageWorkbook(cases.map(key=>({...base,key,header:["SPU",key,...base.header.slice(2)]})));
    const book=await openBook(workbook);
    const results=book.groups.flatMap(fn=>fn([[30,30,20,20],[70,30]]));
    return results.map(r=>[r.scene,r.label,r.names]);
  });
  assert.equal(extra.length,8);
  assert.ok(extra.every(([scene,label,names])=>scene&&label.startsWith("场景表现")&&names==="社交 > 职场 > 户外"));
  console.log("PASS scene-only levels 3, 4, 5 and 11");
  await p.click('#discard');
  assert.equal(await p.isVisible('#save'),false);
  assert.equal(await p.isVisible('#images'),false);
  if(process.env.GUVET_URL)await p.click('nav button');
  console.log('PASS paste, edit, validation, ranks, Excel, PNG, privacy');
 }finally{await browser.close();}
})()
